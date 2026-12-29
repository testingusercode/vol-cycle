# Run Vol Cycle on Cloudflare Pages

The app is a server, not a folder of HTML. Cloudflare Pages runs that server as a Function. The tape is one row in D1, Cloudflare’s SQL database. The same page refreshes every 5 minutes.

## 1. Put the code on GitHub

Upload this project, without `node_modules`.

## 2. Create the database

```bash
npx wrangler login
npx wrangler d1 create vol-cycle
```

Copy the `database_id` into `wrangler.json`, replacing `REPLACE_AFTER_wrangler_d1_create`.

```bash
npx wrangler d1 execute vol-cycle --remote --file=migrations/0001_cycle_store.sql
```

## 3. Build

```bash
npm install
npm run build:cf
```

## 4. Deploy

In the Cloudflare dashboard: **Workers & Pages → Create → Pages → Connect to Git**.

- Build command: `npm run build:cf`
- Output directory: `.output/public`
- Bind the D1 database as `DB` under **Settings → Functions → D1 database bindings**

Or from this folder, after the id is filled in:

```bash
npx wrangler pages deploy .output/public --project-name vol-cycle
```

The free address looks like `vol-cycle.pages.dev`. A custom domain is added in the same Pages project.

## What will not work

Do not use the local `.data/pglite` folder on Cloudflare. The disk is wiped. D1 is the database.

The first visit after a deploy rebuilds the whole history. Later visits read the saved row. If that first visit is cut off, the Workers CPU limit was too small. A paid Workers plan raises it. After one successful save, ordinary visits are a single database read plus the 4-minute refresh.

This is a research page, not a commercial product. Cloudflare’s free plan is for that kind of use.
