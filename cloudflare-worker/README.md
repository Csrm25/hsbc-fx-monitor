# Cloudflare Worker Live Proxy (`hsbc-fx-monitor-proxy`)

A lightweight **Cloudflare Workers Free tier** proxy that serves near-real-time HSBC HK exchange rates and stock/index quotes with short-TTL edge caching via the **Cache API** (`caches.default`, no Workers KV writes).

GitHub Actions remains responsible for heavy/low-frequency data (90-day Frankfurter FX history, RSI(14), 52-week range, CNN Fear & Greed, and static JSON fallback).

## Endpoints

- `GET /fx?locale=zh_HK|en_HK` — Proxies HSBC HK exchange rate API (cached `15s` by default).
- `GET /stocks?symbols=^HSI,0700.HK,AAPL` — Proxies Yahoo Finance v8 chart endpoint (cached `30s` by default, capped at `40` symbols per request to stay under the 50 subrequest limit).
- `GET /health` — Health check.

On upstream errors or HTTP `429`, the Worker returns the last cached response with `X-Cache-Status: STALE`.

## Deploy

### Option A: Wrangler CLI (Recommended)

```bash
cd cloudflare-worker
npx wrangler login
npx wrangler deploy
```

Copy the deployed URL (e.g. `https://hsbc-fx-monitor-proxy.<your-subdomain>.workers.dev`).

### Option B: Cloudflare Dashboard

1. Log in to [Cloudflare Dashboard](https://dash.cloudflare.com/) → **Workers & Pages** → **Create** → **Create Worker**.
2. Name it `hsbc-fx-monitor-proxy` and click **Deploy**.
3. Click **Edit code**, replace the default script with the contents of `cloudflare-worker/worker.js`, and click **Deploy**.
4. (Optional) Under **Settings → Variables**, add `FX_CACHE_TTL_SEC = 15` and `STOCKS_CACHE_TTL_SEC = 30`.

## Connect to Frontend

Open `app.js` and `stocks-shell.js` (or set `window.LIVE_API_BASE_URL` before them) and paste your Worker URL into:

```js
const LIVE_API_BASE_URL = "https://hsbc-fx-monitor-proxy.<your-subdomain>.workers.dev";
```

When `LIVE_API_BASE_URL` is blank or unreachable, the app automatically falls back to the static hourly JSON files (`./data/fx-data.json` and `./data/stocks-data.json`).
