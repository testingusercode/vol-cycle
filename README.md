# Vol Cycle

Open-source Bitcoin and Bitcoin Cash price-to-volatility desk. Same charts as the live site: percentile tape, cycle timing, halving candles, and MVRV. The page refreshes itself, and the latest tape is stored in Postgres.

MIT licensed. Market data belongs to the sources below. This is a research tool, not a forecast or a recommendation.

## What it does

- Bitcoin uses the published price-to-volatility score. Bitcoin Cash uses the volatility score that keeps its cycle highs in the 99th percentile.
- The browser asks for a new tape every 5 minutes, and again when you open the tab.
- The server reuses a tape for 4 minutes, then fetches again.
- Each successful fetch is written to `cycle_store` (one row, replaced on every refresh). If a source is down, the last stored tape is served.

## Run it

```bash
npm install
npm run dev
```

Open http://127.0.0.1:8080

No database setup is required. With `DATABASE_URL` unset, the app uses embedded Postgres (PGLite) and applies `migrations/` on startup.

To keep the tape in your own Postgres or Neon, set:

```bash
DATABASE_URL=postgres://user:pass@host:5432/volcycle
```

`npm run build` applies the migrations to that database.

## Cloudflare Pages

The same server and database run on Cloudflare. Steps are in [CLOUDFLARE.md](CLOUDFLARE.md). `npm run build:cf` is the Pages build. The tape is stored in D1, not in the local `.data` folder.

Prices: Yahoo Finance daily and weekly candles, Coin Metrics for the long Bitcoin history, CoinMarketCap for early Bitcoin Cash. Chain tips: mempool.space and Blockchair. MVRV inputs: Coin Metrics community API. Nothing here is a paid key.

## Layout

- `src/routes/index.tsx` — page
- `src/components/` — charts
- `src/lib/cycle.functions.ts` — fetch, score, refresh, database
- `src/lib/p2v.ts` and `src/lib/vol-model.ts` — the scores
- `migrations/0001_cycle_store.sql` — the tape table
