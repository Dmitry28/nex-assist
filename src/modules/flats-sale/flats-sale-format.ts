import { LOCALE } from '../../common/utils/locale';
import { escapeHtml } from '../../common/utils/telegram';
import { FLATS_SALE_DEFAULTS } from '../../config/constants';
import { HEADERS, MARKET_LABELS, SOURCE_NAMES } from './constants';
import type { FlatListing, FlatPriceChange, FlatsSaleResult } from './dto/flat-listing.dto';

const SEARCH_URLS = { kufar: FLATS_SALE_DEFAULTS.KUFAR_URL, realt: FLATS_SALE_DEFAULTS.REALT_URL };

const formatPrice = (price: { priceUsd?: number; priceByn?: number }): string => {
  const parts: string[] = [];
  if (price.priceUsd) parts.push(`${price.priceUsd.toLocaleString(LOCALE)} $`);
  if (price.priceByn) parts.push(`${price.priceByn.toLocaleString(LOCALE)} BYN`);
  return parts.join(' · ') || 'Договорная';
};

const buildCaption = (header: string, listing: FlatListing, price: string): string => {
  const { title, rooms, area, condition, address, source, link } = listing;
  const facts = [
    rooms && `${rooms} комн.`,
    area && `${area} м²`,
    condition && escapeHtml(MARKET_LABELS[condition] ?? condition),
  ].filter(Boolean);

  const lines = [`<b>${header}</b>`, '', `🏠 <b>${escapeHtml(title)}</b>`, `💰 ${price}`];
  if (facts.length > 0) lines.push(`📐 ${facts.join(' · ')}`);
  if (address) lines.push(`📍 ${escapeHtml(address)}`);
  lines.push('', `<a href="${link}">🔗 Открыть на ${SOURCE_NAMES[source]}</a>`);
  return lines.join('\n');
};

export const buildNewCaption = (listing: FlatListing): string =>
  buildCaption(HEADERS.new, listing, formatPrice(listing));

export const buildPriceChangeCaption = (change: FlatPriceChange): string => {
  const { listing, oldPriceByn, oldPriceUsd } = change;
  const before = formatPrice({ priceUsd: oldPriceUsd, priceByn: oldPriceByn });
  return buildCaption(HEADERS.priceChange, listing, `${before} → <b>${formatPrice(listing)}</b>`);
};

export const buildSummary = ({ sources, newListings, priceChanges }: FlatsSaleResult): string => {
  const lines = ['<b>🏢 Квартиры в Гродно, 2–3 комнаты</b>', ''];

  for (const { source, total, failed, isBaseline } of sources) {
    const name = `<a href="${escapeHtml(SEARCH_URLS[source])}">${SOURCE_NAMES[source]}</a>`;
    if (failed) lines.push(`⚠️ ${name}: сайт недоступен или ответил не полностью`);
    else lines.push(`• ${name}: ${total}${isBaseline ? ' — начинаю следить' : ''}`);
  }

  lines.push('', `Новых: ${newListings.length}, изменений цены: ${priceChanges.length}`);
  return lines.join('\n');
};
