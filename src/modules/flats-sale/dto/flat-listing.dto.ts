import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export type FlatSource = 'kufar' | 'realt';

/** One flat for sale, normalised across both sites. */
export class FlatListing {
  /** `"<source>:<native id>"` — native ids of the two sites can collide. */
  @ApiProperty() uid!: string;
  @ApiProperty() source!: FlatSource;
  @ApiProperty() link!: string;
  @ApiProperty() title!: string;
  @ApiPropertyOptional() priceByn?: number;
  @ApiPropertyOptional() priceUsd?: number;
  @ApiPropertyOptional() area?: number;
  @ApiPropertyOptional() rooms?: number;
  @ApiPropertyOptional() address?: string;
  /** New build or resale — Kufar only, realt does not say. */
  @ApiPropertyOptional() condition?: string;
  @ApiProperty({ type: [String] }) images!: string[];
}

export interface FlatPriceChange {
  listing: FlatListing;
  oldPriceByn?: number;
  oldPriceUsd?: number;
}

export class FlatSourceResult {
  @ApiProperty() source!: FlatSource;
  @ApiProperty() total!: number;
  /** The site was unreachable or returned only part of its listings. */
  @ApiProperty() failed!: boolean;
  /** First complete fetch: listings are stored without a message for each. */
  @ApiProperty() isBaseline!: boolean;
}

export class FlatsSaleResult {
  @ApiProperty({ type: () => FlatSourceResult, isArray: true }) sources!: FlatSourceResult[];
  @ApiProperty({ type: () => FlatListing, isArray: true }) newListings!: FlatListing[];
  @ApiProperty({ type: () => Object, isArray: true }) priceChanges!: FlatPriceChange[];
}

/** Persisted in ./data/flats_sale_all.json */
export interface FlatSnapshotEntry extends FlatListing {
  firstSeenAt: string;
  lastSeenAt: string;
}

export const isFlatSnapshotEntry = (item: unknown): item is FlatSnapshotEntry => {
  if (typeof item !== 'object' || item === null) return false;
  const e = item as Record<string, unknown>;
  return (
    typeof e.uid === 'string' &&
    typeof e.source === 'string' &&
    typeof e.firstSeenAt === 'string' &&
    typeof e.lastSeenAt === 'string'
  );
};
