import type { SnapshotService } from '../../../common/snapshot.service';
import type { KufarParserService } from '../../kufar/kufar-parser.service';
import type { RealtParserService } from '../../realt/realt-parser.service';
import type { FlatSnapshotEntry } from '../dto/flat-listing.dto';
import { buildNewCaption } from '../flats-sale-format';
import type { FlatsSaleNotifierService } from '../flats-sale-notifier.service';
import { FlatsSaleService } from '../flats-sale.service';

const SEEN = '2026-12-01T00:00:00.000Z';

const ad = (adId: number, extra: object = {}) => ({
  adId,
  link: `https://example.com/${adId}`,
  title: `Flat ${adId}`,
  rooms: 2,
  priceUsd: 50_000 + adId * 5_000,
  priceByn: 150_000 + adId * 15_000,
  area: 50,
  images: [],
  ...extra,
});

const stored = (source: 'kufar' | 'realt', adId: number): FlatSnapshotEntry => {
  const { adId: _, ...rest } = ad(adId);
  return { ...rest, uid: `${source}:${adId}`, source, firstSeenAt: SEEN, lastSeenAt: SEEN };
};

const setup = ({
  kufar = [ad(1)],
  realt = [ad(2)],
  snapshot = [stored('kufar', 1), stored('realt', 2)],
  isRealtTruncated = false,
  isEnabled = true,
  notify = (uids: string[]): Set<string> | null => new Set(uids),
}: {
  kufar?: object[];
  realt?: object[];
  snapshot?: FlatSnapshotEntry[];
  isRealtTruncated?: boolean;
  isEnabled?: boolean;
  notify?: (uids: string[]) => Set<string> | null;
} = {}) => {
  const write = jest.fn<Promise<void>, [string, FlatSnapshotEntry[]]>().mockResolvedValue();
  const service = new FlatsSaleService(
    {
      fetchFeed: jest.fn().mockResolvedValue({ listings: kufar, truncated: false }),
    } as unknown as KufarParserService,
    {
      fetchFeed: jest.fn().mockResolvedValue({ listings: realt, truncated: isRealtTruncated }),
    } as unknown as RealtParserService,
    { read: jest.fn().mockResolvedValue(snapshot), write } as unknown as SnapshotService,
    {
      isEnabled,
      notifyError: jest.fn(),
      notify: jest.fn((r: Awaited<ReturnType<FlatsSaleService['run']>>) =>
        Promise.resolve(
          notify([...r.newListings, ...r.priceChanges.map(c => c.listing)].map(l => l.uid)),
        ),
      ),
    } as unknown as FlatsSaleNotifierService,
  );
  const saved = () => new Map((write.mock.calls[0]?.[1] ?? []).map(e => [e.uid, e]));
  return { service, write, saved };
};

describe('FlatsSaleService', () => {
  it('stores the first run without announcing listings', async () => {
    const { service, saved } = setup({ snapshot: [] });
    const result = await service.run();
    expect(result.newListings).toEqual([]);
    expect(result.sources.every(s => s.isBaseline)).toBe(true);
    expect([...saved().keys()]).toEqual(['kufar:1', 'realt:2']);
  });

  it('discards a partial first fetch so the rest does not look new the next day', async () => {
    const { service, saved } = setup({ snapshot: [], isRealtTruncated: true });
    const result = await service.run();
    expect(result.sources[1]).toMatchObject({ failed: true, isBaseline: false });
    expect([...saved().keys()]).toEqual(['kufar:1']);
  });

  it('announces a new flat once even when pages repeat it, and skips other room counts', async () => {
    const { service } = setup({ realt: [ad(2), ad(3), ad(3), ad(4, { rooms: 1 })] });
    const result = await service.run();
    expect(result.newListings.map(l => l.uid)).toEqual(['realt:3']);
  });

  it('announces a flat listed on both sites once and stores both copies', async () => {
    const { service, saved } = setup({ kufar: [ad(1), ad(3)], realt: [ad(2), ad(3)] });
    const result = await service.run();
    expect(result.newListings.map(l => l.uid)).toEqual(['kufar:3']);
    expect(saved().has('realt:3')).toBe(true);
  });

  it('reports a price change with the old price', async () => {
    const { service } = setup({ kufar: [ad(1, { priceUsd: 50_000, priceByn: 150_000 })] });
    const result = await service.run();
    expect(result.priceChanges).toMatchObject([{ oldPriceUsd: 55_000, oldPriceByn: 165_000 }]);
  });

  it('keeps undelivered listings and prices for a retry', async () => {
    const { service, saved } = setup({
      kufar: [ad(1, { priceUsd: 50_000, priceByn: 150_000 }), ad(3)],
      notify: () => new Set(),
    });
    await service.run();
    expect(saved().get('kufar:1')?.priceUsd).toBe(55_000);
    expect(saved().has('kufar:3')).toBe(false);
  });

  it.each([
    ['the summary was not delivered', { notify: () => null }],
    ['no chat is configured', { isEnabled: false }],
  ])('saves nothing when %s', async (_, options) => {
    const { service, write } = setup({ snapshot: [], ...options });
    await service.run();
    expect(write).not.toHaveBeenCalled();
  });
});

describe('buildNewCaption', () => {
  it('escapes scraped text and names the market', () => {
    const caption = buildNewCaption({
      ...stored('kufar', 1),
      title: '2к <центр> & парк',
      condition: 'Новое',
    });
    expect(caption).toContain('2к &lt;центр&gt; &amp; парк');
    expect(caption).toContain('2 комн. · 50 м² · новостройка');
  });
});
