import { ConflictException, Injectable, Logger } from '@nestjs/common';
import { SnapshotService } from '../../common/snapshot.service';
import { dedupe } from '../../common/utils/dedupe-listings';
import { hasPriceChanged } from '../../common/utils/price-change';
import { pruneStale } from '../../common/utils/prune-stale';
import { FLATS_SALE_DEFAULTS } from '../../config/constants';
import type { KufarListing } from '../kufar/dto/kufar-listing.dto';
import { KufarParserService } from '../kufar/kufar-parser.service';
import type { RealtListing } from '../realt/dto/realt-listing.dto';
import { RealtParserService } from '../realt/realt-parser.service';
import { DATA_FILE, ROOMS } from './constants';
import {
  isFlatSnapshotEntry,
  type FlatListing,
  type FlatPriceChange,
  type FlatSnapshotEntry,
  type FlatSource,
  type FlatSourceResult,
  type FlatsSaleResult,
} from './dto/flat-listing.dto';
import { FlatsSaleNotifierService } from './flats-sale-notifier.service';

/** Watches 2-3 room flats for sale in Grodno on kufar and realt. See _DOC.md. */
@Injectable()
export class FlatsSaleService {
  private readonly logger = new Logger(FlatsSaleService.name);
  private isRunning = false;

  constructor(
    private readonly kufar: KufarParserService,
    private readonly realt: RealtParserService,
    private readonly snapshot: SnapshotService,
    private readonly notifier: FlatsSaleNotifierService,
  ) {}

  async run(): Promise<FlatsSaleResult> {
    if (this.isRunning) throw new ConflictException('Scrape already in progress');
    this.isRunning = true;
    try {
      return await this.scrape();
    } catch (error) {
      this.logger.error('Scrape failed', error);
      await this.notifier.notifyError(error instanceof Error ? error.message : String(error));
      throw error;
    } finally {
      this.isRunning = false;
    }
  }

  private async scrape(): Promise<FlatsSaleResult> {
    const result: FlatsSaleResult = { sources: [], newListings: [], priceChanges: [] };
    if (!this.notifier.isEnabled) {
      this.logger.warn('TELEGRAM_FLATS_SALE_CHAT_ID is not set — skipping');
      return result;
    }

    const entries = await this.snapshot.read(DATA_FILE, isFlatSnapshotEntry);
    const previous = new Map(entries.map(e => [e.uid, e]));
    const listings: FlatListing[] = [];

    for (const source of ['kufar', 'realt'] as const) {
      const fetched = await this.fetchSource(source);
      const isKnown = entries.some(e => e.source === source);
      const isBaseline = !isKnown && !fetched.failed;
      result.sources.push({
        source,
        total: fetched.listings.length,
        failed: fetched.failed,
        isBaseline,
      });
      // A partial first fetch is dropped: storing it would make the rest look new tomorrow.
      if (isKnown || isBaseline) listings.push(...fetched.listings);
    }

    Object.assign(result, diff({ listings, previous, sources: result.sources }));
    this.logger.log(
      `Collected ${listings.length}, new: ${result.newListings.length}, ` +
        `price changes: ${result.priceChanges.length}`,
    );

    const notified = await this.notifier.notify(result);
    if (notified) await this.save({ listings, previous, result, notified });
    return result;
  }

  private async fetchSource(
    source: FlatSource,
  ): Promise<{ listings: FlatListing[]; failed: boolean }> {
    try {
      const { listings, truncated } =
        source === 'kufar'
          ? await this.kufar.fetchFeed(FLATS_SALE_DEFAULTS.KUFAR_URL)
          : await this.realt.fetchFeed(FLATS_SALE_DEFAULTS.REALT_URL, 'sale-flats');
      // Pages overlap when ads move mid-walk, so the same ad can arrive twice.
      const unique = new Map(listings.map(l => [l.adId, l]));
      const flats = [...unique.values()]
        .filter(l => l.rooms !== undefined && ROOMS.includes(l.rooms))
        .map(l => toFlat(source, l));
      // Grodno always has flats on sale: an empty feed means the page layout changed.
      return { listings: flats, failed: truncated || flats.length === 0 };
    } catch (error) {
      // One dead site must not stop the other; the summary names it as failed.
      this.logger.error(`Source ${source} failed`, error);
      return { listings: [], failed: true };
    }
  }

  private async save({
    listings,
    previous,
    result,
    notified,
  }: {
    listings: FlatListing[];
    previous: Map<string, FlatSnapshotEntry>;
    result: FlatsSaleResult;
    notified: Set<string>;
  }): Promise<void> {
    const announced = [...result.newListings, ...result.priceChanges.map(c => c.listing)];
    const undelivered = new Set(announced.map(l => l.uid).filter(uid => !notified.has(uid)));
    const now = new Date().toISOString();
    const updated = new Map(previous);

    for (const listing of listings) {
      const prev = previous.get(listing.uid);
      if (!undelivered.has(listing.uid)) {
        const firstSeenAt = prev?.firstSeenAt ?? now;
        updated.set(listing.uid, { ...listing, firstSeenAt, lastSeenAt: now });
      } else if (prev) {
        // Keep the old price so the next run reports the change again.
        updated.set(listing.uid, { ...prev, lastSeenAt: now });
      }
    }

    // A failed source hides its listings, which is not the same as them being withdrawn.
    const all = [...updated.values()];
    const hasFailure = result.sources.some(s => s.failed);
    await this.snapshot.write(DATA_FILE, hasFailure ? all : pruneStale(all, new Date()).kept);
  }
}

const toFlat = (source: FlatSource, l: KufarListing | RealtListing): FlatListing => ({
  uid: `${source}:${l.adId}`,
  source,
  link: l.link,
  title: l.title,
  priceByn: l.priceByn,
  priceUsd: l.priceUsd,
  area: l.area,
  rooms: l.rooms,
  address: l.address,
  condition: 'condition' in l ? l.condition : undefined,
  images: l.images,
});

/** What to announce. A flat listed on both sites is announced once; both copies are stored. */
const diff = ({
  listings,
  previous,
  sources,
}: {
  listings: FlatListing[];
  previous: Map<string, FlatSnapshotEntry>;
  sources: FlatSourceResult[];
}): { newListings: FlatListing[]; priceChanges: FlatPriceChange[] } => {
  const baseline = new Set(sources.filter(s => s.isBaseline).map(s => s.source));
  const newListings: FlatListing[] = [];
  const priceChanges: FlatPriceChange[] = [];

  for (const listing of dedupe(listings)) {
    if (baseline.has(listing.source)) continue;
    const prev = previous.get(listing.uid);
    if (!prev) newListings.push(listing);
    else if (hasPriceChanged(prev, listing))
      priceChanges.push({ listing, oldPriceByn: prev.priceByn, oldPriceUsd: prev.priceUsd });
  }
  return { newListings, priceChanges };
};
