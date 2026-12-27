import { Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import puppeteer, { type Browser } from 'rebrowser-puppeteer';
import { BROWSER_USER_AGENT } from '../utils/scraping';
import { sleep } from '../utils/sleep';
import { fetchEscalating } from './escalating-fetch';
import { fetchViaFreeProxy } from './free-proxies';
import { ScrapingClient } from './scraping-client.service';

/** Chrome flags that keep a headless browser from advertising itself. */
const BROWSER_ARGS = [
  '--no-sandbox',
  '--disable-setuid-sandbox',
  '--disable-dev-shm-usage',
  '--disable-blink-features=AutomationControlled',
];

/** Settle time after load so a JS challenge can clear before the DOM is captured (ms). */
const BROWSER_SETTLE_MS = 8_000;

/**
 * Waits before repeating a plain request answered with 429 (ms). The site is reachable and only
 * wants a pause: kufar does this several times a run, and escalating instead lost the rest of a
 * feed whenever the browser was refused too (25-27.12.2026).
 */
const RATE_LIMIT_WAITS_MS = [15_000, 30_000];

export interface EscalatingHtmlOptions {
  /** Shown in log lines — usually the feed key. */
  label: string;
  /**
   * Whether a body is the page we wanted rather than a challenge or error shell. Without this
   * a Cloudflare interstitial counts as success and the ladder never escalates.
   */
  isUsable: (html: string) => boolean;
  timeoutMs: number;
  maxBytes: number;
  /** Proxy country for the free-proxy and paid rungs, when the site is geo-restricted. */
  country?: string;
  /** Free-proxy races per page (see free-proxies.ts); 1 for a site they rarely open. */
  races?: number;
  /**
   * Ask the paid rung to render the page in a real browser. Rendering is billed on top of the
   * anti-bot tier, so it is opt-in: only sites whose content is behind a JS gate need it
   * (idriver.by reloads itself from a script and serves a 713-byte stub without it).
   */
  renderJs?: boolean;
  /** Settle time after render (ms) — implies renderJs on every provider. */
  renderWaitMs?: number;
  /**
   * User-Agent for the plain rung. Defaults to a desktop Chrome string; override for a site that
   * rejects it (razborf.by answers 403 to that exact string but 200 to a bare `Mozilla/5.0`).
   */
  userAgent?: string;
}

/**
 * Fetches a page over the full escalation ladder: plain request, a local browser, free proxies of
 * `country` (when set), then the managed provider chain.
 *
 * Every HTML-parsing module used to own a private `fetchHtml` that stopped at the first rung, so
 * a site adding protection meant a silent break — which is exactly how bamper went months
 * without producing data. Sharing the ladder means the free rungs are always attempted and the
 * paid one is always available, without each module implementing it.
 *
 * The browser is launched lazily and reused, so modules whose plain request keeps working never
 * pay for one.
 */
@Injectable()
export class EscalatingHtmlFetcher implements OnModuleDestroy {
  private readonly logger = new Logger(EscalatingHtmlFetcher.name);
  private browser: Browser | null = null;

  constructor(private readonly scraping: ScrapingClient) {}

  async onModuleDestroy(): Promise<void> {
    await this.browser?.close();
    this.browser = null;
  }

  /** Returns the page body, or null when every rung failed. */
  async fetch(url: string, options: EscalatingHtmlOptions): Promise<string | null> {
    const { country } = options;
    return fetchEscalating<string>({
      logger: this.logger,
      label: options.label,
      attemptPlain: () => this.plain(url, options),
      attemptBrowser: () => this.viaBrowser(url, options),
      ...(country
        ? {
            attemptFreeProxy: () =>
              fetchViaFreeProxy(url, { ...options, country, logger: this.logger }),
          }
        : {}),
      attemptPaid: async () => {
        const { content, provider } = await this.scraping.scrape(url, {
          ...(country ? { country } : {}),
          ...(options.renderJs ? { renderJs: true } : {}),
          ...(options.renderWaitMs ? { renderWaitMs: options.renderWaitMs } : {}),
          asp: true,
          timeoutMs: options.timeoutMs,
          isUsable: options.isUsable,
        });
        return { value: content, provider };
      },
      paidAvailable: this.scraping.isAvailable(),
      // A browser that just failed will fail again on the same address; the paid rung is the
      // escape, so there is nothing to gain from repeating rung 2 here.
      retries: 0,
      retryDelayMs: 0,
    });
  }

  /** Rung 1 — plain request, repeated after a pause while the site answers 429. */
  private async plain(url: string, o: EscalatingHtmlOptions): Promise<string | null> {
    for (const waitMs of RATE_LIMIT_WAITS_MS) {
      const result = await this.plainOnce(url, o);
      if (result !== 'rate-limited') return result.html;
      this.logger.warn(`${o.label}: rate limited — repeating in ${waitMs / 1000}s`);
      await sleep(waitMs);
    }
    const last = await this.plainOnce(url, o);
    return last === 'rate-limited' ? null : last.html;
  }

  private async plainOnce(
    url: string,
    o: EscalatingHtmlOptions,
  ): Promise<{ html: string | null } | 'rate-limited'> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), o.timeoutMs);
    try {
      const res = await fetch(url, {
        signal: controller.signal,
        headers: {
          'User-Agent': o.userAgent ?? BROWSER_USER_AGENT,
          'Accept-Language': 'ru-RU,ru;q=0.9',
        },
      });
      if (!res.ok) {
        this.logger.warn(`${o.label}: HTTP ${res.status} for ${url}`);
        return res.status === 429 ? 'rate-limited' : { html: null };
      }
      // Cheap early exit before buffering the body.
      const contentLength = Number(res.headers.get('content-length'));
      if (contentLength > o.maxBytes) {
        this.logger.warn(`${o.label}: Content-Length ${contentLength} exceeds limit — skipping`);
        return { html: null };
      }
      const html = await res.text();
      if (html.length > o.maxBytes) {
        this.logger.warn(`${o.label}: response too large (${html.length} bytes) — skipping`);
        return { html: null };
      }
      return { html: o.isUsable(html) ? html : null };
    } catch (err) {
      this.logger.error(`${o.label}: failed to fetch ${url}`, err);
      return { html: null };
    } finally {
      clearTimeout(timer);
    }
  }

  /** Rung 2 — local browser, launched on first use and reused afterwards. */
  private async viaBrowser(url: string, o: EscalatingHtmlOptions): Promise<string | null> {
    try {
      const browser = await this.getBrowser();
      const page = await browser.newPage();
      try {
        await page.setUserAgent(BROWSER_USER_AGENT);
        await page.goto(url, { waitUntil: 'domcontentloaded', timeout: o.timeoutMs });
        await new Promise(resolve => setTimeout(resolve, BROWSER_SETTLE_MS));
        const html = await page.content();
        if (html.length > o.maxBytes) {
          this.logger.warn(`${o.label}: browser body too large (${html.length} bytes)`);
          return null;
        }
        return o.isUsable(html) ? html : null;
      } finally {
        await page.close();
      }
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      this.logger.warn(`${o.label}: browser attempt failed (${reason})`);
      // Recycle: a crashed browser would fail every later call too.
      await this.browser?.close().catch(() => undefined);
      this.browser = null;
      return null;
    }
  }

  private async getBrowser(): Promise<Browser> {
    if (!this.browser?.connected) {
      this.logger.log('Launching browser');
      this.browser = await puppeteer.launch({ headless: true, args: BROWSER_ARGS });
    }
    return this.browser;
  }
}
