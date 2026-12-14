/**
 * Cloudflare Worker — Zero-Cache Pass-Through Proxy for HSBC HK Exchange Rate API
 *
 * Deploy to Cloudflare Workers (free tier: 100,000 req/day) if you ever want to
 * route HSBC API requests through your own edge proxy with strict no-cache headers.
 *
 * Usage:
 *   https://<your-worker>.workers.dev/?locale=zh_HK&_t=1700000000000
 */

const HSBC_UPSTREAM =
  "https://rbwm-api.hsbc.com.hk/digital-pws-tools-investments-eapi-prod-proxy/v1/investments/exchange-rate";

export default {
  async fetch(request) {
    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: {
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Methods": "GET, OPTIONS",
          "Access-Control-Allow-Headers": "Cache-Control, Pragma",
          "Access-Control-Max-Age": "86400",
        },
      });
    }

    const reqUrl = new URL(request.url);
    const locale = reqUrl.searchParams.get("locale") === "en_HK" ? "en_HK" : "zh_HK";
    const upstreamUrl = `${HSBC_UPSTREAM}?locale=${locale}&_t=${Date.now()}`;

    const upstreamResp = await fetch(upstreamUrl, {
      method: "GET",
      headers: {
        "Accept": "application/json",
        "Cache-Control": "no-cache, no-store, must-revalidate",
        "Pragma": "no-cache",
      },
      cf: {
        cacheTtl: 0,
        cacheEverything: false,
      },
    });

    const body = await upstreamResp.text();
    return new Response(body, {
      status: upstreamResp.status,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Access-Control-Allow-Origin": "*",
        "Cache-Control": "no-cache, no-store, must-revalidate, max-age=0",
        "Pragma": "no-cache",
        "Expires": "0",
      },
    });
  },
};
