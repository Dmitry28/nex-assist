export const DATA_FILE = './data/flats_sale_all.json';

/** Room counts worth reporting. Kufar filters by URL, realt in code. */
export const ROOMS: readonly number[] = [2, 3];

export const SOURCE_NAMES = { kufar: 'Kufar', realt: 'Realt' } as const;

export const HEADERS = {
  new: '🆕 Новая квартира',
  priceChange: '💸 Изменение цены',
} as const;

/** Kufar's market labels, reworded for the reader. */
export const MARKET_LABELS: Record<string, string> = {
  Новое: 'новостройка',
  Вторичное: 'вторичка',
};
