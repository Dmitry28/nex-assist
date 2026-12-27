# flats-sale Module

Watches 2-3 room flats for sale in Grodno — new builds and resale — on kufar and realt.
Sends new listings and price changes to `TELEGRAM_FLATS_SALE_CHAT_ID`; without it the module
is skipped.

- **Rooms**: Kufar filters by URL, realt in code (its `?rooms=` redirects to the whole country).
- **First run**: each source is stored silently on its first complete fetch; only the summary is
  sent. A partial first fetch is discarded, otherwise the rest would flood the chat next day.
- **Duplicates**: a flat on both sites is announced once, matched by price and area
  (`common/utils/dedupe-listings.ts`). Sellers quoting different figures still produce two messages.
- **Delivery**: an undelivered message is not saved, so the next run retries it.
- **Not covered**: developers' own sites. New builds appear only if listed on kufar or realt.

Snapshot: `data/flats_sale_all.json`. Run locally: `npm run scrape:flats-sale`.
