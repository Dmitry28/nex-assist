/** Puppeteer navigation timeout (ms). */
export const PAGE_TIMEOUT_MS = 30_000;

/**
 * Pause after navigation to let the Cloudflare JS challenge solve and reload into the
 * real page before we read the DOM. Waiting on a selector instead does not work: the
 * challenge reload destroys the execution context and the wait times out even though
 * the listings are present in the settled document.
 */
export const CLOUDFLARE_SETTLE_MS = 8_000;

/**
 * Retry attempts when a Cloudflare challenge is detected (not counting the initial try).
 * Each retry relaunches the browser after CLOUDFLARE_RETRY_DELAY_MS. Same approach as BidCars.
 */
export const CLOUDFLARE_RETRY_ATTEMPTS = 2;

/** Delay between Cloudflare retries (ms). 30s gives CF time to settle. */
export const CLOUDFLARE_RETRY_DELAY_MS = 30_000;

/**
 * Max wall-clock time for a full scrape cycle — watchdog resets isRunning if exceeded.
 * 10 min fired mid-run on 26.12 and 27.12. Same as the per-module cap in `scripts/scrape.ts`:
 * past that the daily run has moved on, so a higher value would mean nothing.
 */
export const RUN_TIMEOUT_MS = 20 * 60 * 1000;

/**
 * No new feed starts after this long. The summary and snapshots are written at the end, so the
 * run must finish inside RUN_TIMEOUT_MS or lose what it has already found.
 */
export const FEED_START_DEADLINE_MS = 12 * 60 * 1000;

/** Delay between feeds to avoid overlapping Puppeteer navigations (ms). */
export const INTER_FEED_DELAY_MS = 1_000;

/**
 * Feeds that may fail in a row before the rest of the run is skipped. A feed that fails has
 * already burned the whole ladder (browser, free proxies, every paid provider, two 30s browser
 * retries) — about 3-5 min. When the cause is shared (Cloudflare, spent provider credits) the
 * next feeds fail the same way: on 28.11 all 12 did, and the run spent 42 minutes finding out.
 */
export const MAX_CONSECUTIVE_FEED_FAILURES = 3;

/** Per-feed snapshot file path, e.g. ./data/bamper_rear-bumper_all.json. */
export const dataFile = (feedKey: string): string => `./data/bamper_${feedKey}_all.json`;
