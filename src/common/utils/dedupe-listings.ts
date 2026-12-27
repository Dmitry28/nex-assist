/** The fields cross-site matching needs. */
interface DedupableListing {
  /** `"<source>:<native id>"` */
  uid: string;
  source: string;
  priceUsd?: number;
  area?: number;
}

/**
 * Same property on two sites → one entry. Prefers whichever source was collected first.
 *
 * Matching is deliberately restricted to *different* sources. Price plus area is a decent
 * cross-site fingerprint but not a unique key — within one feed, unrelated units routinely
 * share both (identical layouts in the same development), and collapsing those would silently
 * hide real listings.
 */
export const dedupe = <T extends DedupableListing>(listings: T[]): T[] => {
  const byUid = new Map<string, T>();
  const seenBySource = new Map<string, string>();
  for (const l of listings) {
    if (byUid.has(l.uid)) continue;
    // Bucket the price: the sites recompute USD from BYN, so the same unit differs by a few
    // hundred between fetches. Same area to 0.1 m² and price within ~1k is one property.
    const key =
      l.priceUsd && l.area ? `${Math.round(l.priceUsd / 1000)}|${l.area.toFixed(1)}` : null;
    if (key !== null) {
      const owner = seenBySource.get(key);
      if (owner !== undefined && owner !== l.source) continue;
      if (owner === undefined) seenBySource.set(key, l.source);
    }
    byUid.set(l.uid, l);
  }
  return [...byUid.values()];
};
