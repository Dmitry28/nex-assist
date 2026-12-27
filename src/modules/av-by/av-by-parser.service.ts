import { Injectable } from '@nestjs/common';
import { EscalatingHtmlFetcher } from '../../common/scraping/escalating-html-fetcher';
import type { AvByListing } from './dto/av-by-listing.dto';
import { SCRAPFLY_TIMEOUT_MS } from './constants';

/** Reject absurd bodies before buffering them — av.by pages run ~450 KB. */
const MAX_HTML_SIZE_BYTES = 8 * 1024 * 1024;

/** Shape of the slice of __NEXT_DATA__ we actually read. */
interface RawNextDataAdvert {
  id: number;
  publicUrl: string;
  publishedAt?: string;
  renewedAt?: string;
  year?: number;
  sellerName?: string;
  locationName?: string;
  price?: {
    usd?: { amount?: number };
    byn?: { amount?: number };
  };
  metadata?: {
    vinInfo?: { vin?: string };
  };
  photos?: Array<{ main?: boolean; medium?: { url?: string }; big?: { url?: string } }>;
  properties?: Array<{ name: string; value: string | number }>;
}

interface RawNextData {
  props?: {
    initialState?: {
      filter?: {
        main?: {
          count?: number;
          adverts?: RawNextDataAdvert[];
        };
      };
    };
  };
}

/**
 * Fetches cars.av.by search pages via ScrapFly (residential BY proxy, ASP bypass).
 *
 * av.by SSRs Next.js pages — every filter response embeds the full listing
 * data as JSON in a `<script id="__NEXT_DATA__">` blob. We extract that blob
 * and read `props.initialState.filter.main.adverts` directly, so there is no
 * HTML card parsing.
 *
 * The site is fronted by the SafeLine WAF, which serves a JS challenge before
 * the real page. We therefore request `render_js=true` so ScrapFly executes the
 * challenge; the SSR'd __NEXT_DATA__ is present once it resolves.
 */
@Injectable()
export class AvByParserService {
  constructor(private readonly html: EscalatingHtmlFetcher) {}

  async fetchFeed(url: string): Promise<{ listings: AvByListing[]; total: number }> {
    // Same ladder as every other module: plain request, then a browser, then the providers.
    // av.by is fronted by the SafeLine WAF, so today the first two rungs are refused and a
    // provider serves it — but both free rungs are still attempted, because the moment the WAF
    // relaxes this feed stops costing anything and nobody has to notice.
    const html = await this.html.fetch(url, {
      label: 'av.by',
      // Without the Next.js payload the body is a challenge page, not the listing feed.
      isUsable: body => body.includes('__NEXT_DATA__'),
      timeoutMs: SCRAPFLY_TIMEOUT_MS,
      maxBytes: MAX_HTML_SIZE_BYTES,
      country: 'by',
      // Free proxies did not open av.by when measured (15.10.2026) — one race, not three.
      races: 1,
    });

    if (html === null) throw new Error('av.by: every fetch rung failed');
    return parseFeed(html);
  }
}

/** Turns a page body into the feed shape the caller expects. */
const parseFeed = (html: string): { listings: AvByListing[]; total: number } => {
  const main = extractNextData(html).props?.initialState?.filter?.main;
  const raw = main?.adverts ?? [];
  return { listings: raw.map(mapAdvert), total: main?.count ?? raw.length };
};

const extractNextData = (html: string): RawNextData => {
  const match = html.match(/<script id="__NEXT_DATA__"[^>]*>(.+?)<\/script>/s);
  if (!match) {
    // SafeLine WAF challenge page uses `slg-`-prefixed element ids.
    if (html.includes('slg-box')) {
      throw new Error('av.by blocked by SafeLine WAF — challenge not solved');
    }
    throw new Error('__NEXT_DATA__ script not found in av.by response — page structure changed');
  }
  return JSON.parse(match[1]) as RawNextData;
};

const propValue = (props: RawNextDataAdvert['properties'], name: string): string | undefined => {
  const v = props?.find(p => p.name === name)?.value;
  return v === undefined || v === null ? undefined : String(v);
};

const propNumber = (props: RawNextDataAdvert['properties'], name: string): number | undefined => {
  const v = props?.find(p => p.name === name)?.value;
  if (v === undefined || v === null) return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
};

const mapAdvert = (a: RawNextDataAdvert): AvByListing => {
  const brand = propValue(a.properties, 'brand');
  const model = propValue(a.properties, 'model');
  const year = propNumber(a.properties, 'year') ?? a.year;
  const titleParts = [brand, model, year ? String(year) : undefined].filter(Boolean);
  const mainPhoto = a.photos?.find(p => p.main) ?? a.photos?.[0];
  return {
    id: a.id,
    url: a.publicUrl,
    title: titleParts.join(' ') || `Объявление ${a.id}`,
    priceUsd: a.price?.usd?.amount ?? 0,
    priceByn: a.price?.byn?.amount ?? 0,
    brand,
    model,
    year,
    mileageKm: propNumber(a.properties, 'mileage_km'),
    engineCapacity: propValue(a.properties, 'engine_capacity'),
    engineType: propValue(a.properties, 'engine_type'),
    transmission: propValue(a.properties, 'transmission_type'),
    bodyType: propValue(a.properties, 'body_type'),
    driveType: propValue(a.properties, 'drive_type'),
    color: propValue(a.properties, 'color'),
    vinPartial: a.metadata?.vinInfo?.vin,
    location: a.locationName,
    sellerName: a.sellerName,
    publishedAt: a.publishedAt,
    renewedAt: a.renewedAt,
    photoUrl: mainPhoto?.medium?.url ?? mainPhoto?.big?.url,
  };
};
