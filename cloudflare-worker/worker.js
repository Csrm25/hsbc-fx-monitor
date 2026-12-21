/**
 * Cloudflare Worker — Free-Tier Live Proxy for HSBC FX Monitor
 *
 * Routes:
 *   GET /fx?locale=zh_HK|en_HK
 *     Proxies HSBC HK Exchange Rate API with short Cache API TTL (default 15s).
 *   GET /stocks?symbols=^HSI,0700.HK,AAPL
 *     Proxies Yahoo Finance v8 chart endpoint (1d/5m) for active symbols
 *     with short Cache API TTL (default 30s). Capped at MAX_STOCK_SYMBOLS
 *     to stay well under Cloudflare Workers Free's 50 subrequest limit.
 *
 * Notes:
 *   - Uses `caches.default` (Cache API), NOT Workers KV.
 *   - Falls back to the last cached response (with `X-Cache-Status: STALE`)
 *     if upstream returns an error or HTTP 429.
 *   - Minimal JSON handling to stay well within the 10 ms CPU time limit.
 */

const HSBC_UPSTREAM =
  "https://rbwm-api.hsbc.com.hk/digital-pws-tools-investments-eapi-prod-proxy/v1/investments/exchange-rate";
const YAHOO_CHART_BASE = "https://query1.finance.yahoo.com/v8/finance/chart";

const DEFAULT_FX_TTL_SEC = 15;
const DEFAULT_STOCKS_TTL_SEC = 30;
const STALE_TTL_SEC = 3600; // Keep last-good copy for up to 1h for stale fallback
const MAX_STOCK_SYMBOLS = 40; // Stay well under 50 subrequests/invocation limit

function getAllowedOrigin(request) {
  const origin = request.headers.get("Origin") || "";
  if (origin === "https://csrm25.github.io") return origin;
  if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return origin;
  return "";
}

function buildCorsHeaders(request) {
  const allowedOrigin = getAllowedOrigin(request);
  const headers = {
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Access-Control-Allow-Headers": "Accept, Cache-Control, Pragma",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin",
  };
  if (allowedOrigin) {
    headers["Access-Control-Allow-Origin"] = allowedOrigin;
  }
  return headers;
}

function parseTtl(raw, fallback) {
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
}

function jsonResponse(body, status, extraHeaders = {}) {
  return new Response(typeof body === "string" ? body : JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...extraHeaders,
    },
  });
}

async function withStaleCache(request, ctx, cacheKeyUrl, ttlSec, fetchFreshFn) {
  const cache = caches.default;
  const freshKey = new Request(cacheKeyUrl, { method: "GET" });
  const staleKey = new Request(`${cacheKeyUrl}&__stale=1`, { method: "GET" });
  const corsHeaders = buildCorsHeaders(request);

  // 1. Check fresh cache
  const cached = await cache.match(freshKey);
  if (cached) {
    const respHeaders = new Headers(cached.headers);
    for (const [k, v] of Object.entries(corsHeaders)) respHeaders.set(k, v);
    respHeaders.set("X-Cache-Status", "HIT");
    return new Response(cached.body, { status: cached.status, headers: respHeaders });
  }

  // 2. Fetch upstream
  try {
    const bodyText = await fetchFreshFn();
    const freshResp = new Response(bodyText, {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": `public, max-age=${ttlSec}`,
      },
    });
    const staleResp = new Response(bodyText, {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": `public, max-age=${STALE_TTL_SEC}`,
      },
    });
    ctx.waitUntil(cache.put(freshKey, freshResp.clone()));
    ctx.waitUntil(cache.put(staleKey, staleResp));

    return new Response(bodyText, {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": `public, max-age=${ttlSec}`,
        "X-Cache-Status": "MISS",
        ...corsHeaders,
      },
    });
  } catch (err) {
    // 3. Fallback to stale cache on upstream error / 429
    const stale = await cache.match(staleKey);
    if (stale) {
      const respHeaders = new Headers(stale.headers);
      for (const [k, v] of Object.entries(corsHeaders)) respHeaders.set(k, v);
      respHeaders.set("Cache-Control", "no-store");
      respHeaders.set("X-Cache-Status", "STALE");
      return new Response(stale.body, { status: 200, headers: respHeaders });
    }
    return jsonResponse(
      { error: err && err.message ? err.message : "Upstream fetch failed" },
      502,
      { "Cache-Control": "no-store", "X-Cache-Status": "ERROR", ...corsHeaders }
    );
  }
}

async function handleFx(request, env, ctx, reqUrl) {
  const locale = reqUrl.searchParams.get("locale") === "en_HK" ? "en_HK" : "zh_HK";
  const ttlSec = parseTtl(env.FX_CACHE_TTL_SEC, DEFAULT_FX_TTL_SEC);
  const cacheKeyUrl = `https://cache.internal/fx?locale=${locale}`;

  return withStaleCache(request, ctx, cacheKeyUrl, ttlSec, async () => {
    const upstreamUrl = `${HSBC_UPSTREAM}?locale=${locale}`;
    const resp = await fetch(upstreamUrl, {
      method: "GET",
      headers: {
        "Accept": "application/json",
        "User-Agent": "HSBC-FX-Monitor-Worker/1.0",
      },
    });
    if (!resp.ok) {
      throw new Error(`HSBC upstream HTTP ${resp.status}`);
    }
    return await resp.text();
  });
}

async function fetchYahooQuote(symbol) {
  const url = `${YAHOO_CHART_BASE}/${encodeURIComponent(symbol)}?range=1d&interval=5m`;
  const resp = await fetch(url, {
    method: "GET",
    headers: {
      "Accept": "application/json",
      "User-Agent": "Mozilla/5.0 (compatible; HSBC-FX-Monitor-Worker/1.0)",
    },
  });
  if (!resp.ok) {
    throw new Error(`Yahoo HTTP ${resp.status} for ${symbol}`);
  }
  const data = await resp.json();
  const meta = data?.chart?.result?.[0]?.meta;
  if (!meta) return null;

  const price = meta.regularMarketPrice;
  const prevClose = meta.chartPreviousClose ?? meta.previousClose;
  if (typeof price !== "number" || !Number.isFinite(price)) return null;

  const change =
    typeof prevClose === "number" && Number.isFinite(prevClose) && prevClose > 0
      ? Number((price - prevClose).toFixed(4))
      : null;
  const changePct =
    change !== null && prevClose > 0
      ? Number(((change / prevClose) * 100).toFixed(2))
      : null;

  return {
    symbol,
    price,
    prevClose: typeof prevClose === "number" ? prevClose : null,
    change,
    changePct,
    currency: meta.currency || null,
    marketState: meta.marketState || null,
    regularMarketTime: meta.regularMarketTime || null,
  };
}

async function handleStocks(request, env, ctx, reqUrl) {
  const rawSymbols = reqUrl.searchParams.get("symbols") || "";
  const symbols = [
    ...new Set(
      rawSymbols
        .split(",")
        .map((s) => s.trim().toUpperCase())
        .filter((s) => s && /^[A-Z0-9^.\-=]{1,20}$/.test(s))
    ),
  ].slice(0, MAX_STOCK_SYMBOLS);

  if (!symbols.length) {
    return jsonResponse(
      { error: "Missing or invalid 'symbols' query parameter" },
      400,
      buildCorsHeaders(request)
    );
  }

  symbols.sort();
  const ttlSec = parseTtl(env.STOCKS_CACHE_TTL_SEC, DEFAULT_STOCKS_TTL_SEC);
  const cacheKeyUrl = `https://cache.internal/stocks?symbols=${encodeURIComponent(symbols.join(","))}`;

  return withStaleCache(request, ctx, cacheKeyUrl, ttlSec, async () => {
    const results = await Promise.allSettled(symbols.map((sym) => fetchYahooQuote(sym)));
    const quotes = {};
    let succeeded = 0;

    for (let i = 0; i < symbols.length; i++) {
      const r = results[i];
      if (r.status === "fulfilled" && r.value) {
        quotes[symbols[i]] = r.value;
        succeeded++;
      }
    }

    if (succeeded === 0) {
      throw new Error("All Yahoo Finance quote requests failed");
    }

    return JSON.stringify({
      updatedAt: new Date().toISOString(),
      quotes,
    });
  });
}

export default {
  async fetch(request, env, ctx) {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: buildCorsHeaders(request) });
    }
    if (request.method !== "GET") {
      return jsonResponse({ error: "Method not allowed" }, 405, buildCorsHeaders(request));
    }

    const reqUrl = new URL(request.url);
    const path = reqUrl.pathname.replace(/\/+$/, "") || "/";

    if (path === "/fx") {
      return handleFx(request, env, ctx, reqUrl);
    }
    if (path === "/stocks") {
      return handleStocks(request, env, ctx, reqUrl);
    }
    if (path === "/") {
      const accept = request.headers.get("Accept") || "";
      if (accept.includes("text/html")) {
        return Response.redirect("https://csrm25.github.io/hsbc-fx-monitor/", 302);
      }
      return jsonResponse(
        {
          ok: true,
          service: "hsbc-fx-monitor-proxy",
          ui: "https://csrm25.github.io/hsbc-fx-monitor/",
          routes: ["/fx?locale=zh_HK|en_HK", "/stocks?symbols=^HSI,0700.HK,AAPL", "/health"],
        },
        200,
        buildCorsHeaders(request)
      );
    }
    if (path === "/health") {
      return jsonResponse(
        {
          ok: true,
          service: "hsbc-fx-monitor-proxy",
          routes: ["/fx?locale=zh_HK|en_HK", "/stocks?symbols=^HSI,0700.HK,AAPL"],
        },
        200,
        buildCorsHeaders(request)
      );
    }

    return jsonResponse({ error: "Not found" }, 404, buildCorsHeaders(request));
  },
};
