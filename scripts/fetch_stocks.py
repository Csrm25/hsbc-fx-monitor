#!/usr/bin/env python3
"""Fetch HKEX & US stock quotes, 4 major indices, and 1-year daily closing history
from Yahoo Finance public chart API, outputting data/stocks-data.json.
"""

from __future__ import annotations

import datetime as dt
import json
import pathlib
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from typing import Any

YAHOO_CHART_BASE = "https://query1.finance.yahoo.com/v8/finance/chart"

INDICES = [
    {"symbol": "^HSI", "short": "HSI", "market": "HKEX", "nameZh": "恆生指數", "nameEn": "Hang Seng Index", "ccy": "HKD"},
    {"symbol": "^GSPC", "short": "SPX", "market": "US", "nameZh": "標普 500", "nameEn": "S&P 500", "ccy": "USD"},
    {"symbol": "^IXIC", "short": "IXIC", "market": "US", "nameZh": "納斯達克", "nameEn": "NASDAQ Composite", "ccy": "USD"},
    {"symbol": "^DJI", "short": "DJI", "market": "US", "nameZh": "道瓊斯工業", "nameEn": "Dow Jones", "ccy": "USD"},
]

STOCKS = [
    # HKEX (Hong Kong)
    {"symbol": "0005.HK", "market": "HKEX", "nameZh": "滙豐控股", "nameEn": "HSBC Holdings", "ccy": "HKD", "sector": "金融"},
    {"symbol": "0700.HK", "market": "HKEX", "nameZh": "騰訊控股", "nameEn": "Tencent", "ccy": "HKD", "sector": "科技"},
    {"symbol": "9988.HK", "market": "HKEX", "nameZh": "阿里巴巴-W", "nameEn": "Alibaba", "ccy": "HKD", "sector": "電商"},
    {"symbol": "1299.HK", "market": "HKEX", "nameZh": "友邦保險", "nameEn": "AIA Group", "ccy": "HKD", "sector": "保險"},
    {"symbol": "3690.HK", "market": "HKEX", "nameZh": "美團-W", "nameEn": "Meituan", "ccy": "HKD", "sector": "消費"},
    {"symbol": "0941.HK", "market": "HKEX", "nameZh": "中國移動", "nameEn": "China Mobile", "ccy": "HKD", "sector": "電訊"},
    {"symbol": "0388.HK", "market": "HKEX", "nameZh": "香港交易所", "nameEn": "HKEX", "ccy": "HKD", "sector": "金融"},
    {"symbol": "2800.HK", "market": "HKEX", "nameZh": "盈富基金", "nameEn": "Tracker Fund ETF", "ccy": "HKD", "sector": "ETF"},
    # US (United States)
    {"symbol": "AAPL", "market": "US", "nameZh": "蘋果", "nameEn": "Apple Inc.", "ccy": "USD", "sector": "科技"},
    {"symbol": "NVDA", "market": "US", "nameZh": "輝達", "nameEn": "NVIDIA Corp.", "ccy": "USD", "sector": "AI晶片"},
    {"symbol": "MSFT", "market": "US", "nameZh": "微軟", "nameEn": "Microsoft", "ccy": "USD", "sector": "科技"},
    {"symbol": "TSLA", "market": "US", "nameZh": "特斯拉", "nameEn": "Tesla Inc.", "ccy": "USD", "sector": "電車"},
    {"symbol": "AMZN", "market": "US", "nameZh": "亞馬遜", "nameEn": "Amazon", "ccy": "USD", "sector": "雲端"},
    {"symbol": "GOOGL", "market": "US", "nameZh": "Alphabet", "nameEn": "Alphabet (Google)", "ccy": "USD", "sector": "科技"},
    {"symbol": "SPY", "market": "US", "nameZh": "標普500 ETF", "nameEn": "SPDR S&P 500 ETF", "ccy": "USD", "sector": "ETF"},
    {"symbol": "QQQ", "market": "US", "nameZh": "納指100 ETF", "nameEn": "Invesco QQQ ETF", "ccy": "USD", "sector": "ETF"},
]


def fetch_symbol(entry: dict[str, Any], retries: int = 2) -> dict[str, Any] | None:
    sym = entry["symbol"]
    url = f"{YAHOO_CHART_BASE}/{urllib.parse.quote(sym)}?range=1y&interval=1d"
    headers = {
        "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36",
        "Accept": "application/json",
    }
    last_err: Exception | None = None
    for attempt in range(1, retries + 1):
        try:
            req = urllib.request.Request(url, headers=headers)
            with urllib.request.urlopen(req, timeout=12) as resp:
                raw = json.loads(resp.read().decode("utf-8"))
            result = (raw.get("chart") or {}).get("result")
            if not result:
                return None
            r0 = result[0]
            meta = r0.get("meta") or {}
            timestamps = r0.get("timestamp") or []
            quotes = ((r0.get("indicators") or {}).get("quote") or [{}])[0]
            closes = quotes.get("close") or []
            volumes = quotes.get("volume") or []

            series = []
            for ts, cl, vol in zip(timestamps, closes, volumes):
                if cl is None:
                    continue
                d_str = dt.datetime.fromtimestamp(ts, tz=dt.timezone.utc).strftime("%Y-%m-%d")
                series.append({
                    "d": d_str,
                    "c": round(float(cl), 4),
                    "v": int(vol) if vol is not None else 0,
                })

            if not series:
                return None

            price = meta.get("regularMarketPrice")
            price = round(float(price), 4) if price is not None else series[-1]["c"]

            # Determine previous trading day's close accurately
            prev_close = series[-2]["c"] if len(series) >= 2 else series[-1]["c"]
            change = round(price - prev_close, 4)
            change_pct = round((change / prev_close) * 100.0, 2) if prev_close else 0.0

            high_52w = meta.get("fiftyTwoWeekHigh")
            low_52w = meta.get("fiftyTwoWeekLow")
            if high_52w is None:
                high_52w = max(p["c"] for p in series)
            if low_52w is None:
                low_52w = min(p["c"] for p in series)

            recent_20 = [p["c"] for p in series[-20:]]
            ma20 = round(sum(recent_20) / len(recent_20), 4) if recent_20 else None

            market_time = meta.get("regularMarketTime")
            quote_time_utc = (
                dt.datetime.fromtimestamp(market_time, tz=dt.timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
                if market_time
                else series[-1]["d"]
            )

            return {
                **entry,
                "price": price,
                "prevClose": round(float(prev_close), 4),
                "change": change,
                "changePct": change_pct,
                "high52w": round(float(high_52w), 4),
                "low52w": round(float(low_52w), 4),
                "ma20": ma20,
                "volume": series[-1]["v"],
                "quoteTimeUtc": quote_time_utc,
                "series": series,
            }
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError, KeyError) as exc:
            last_err = exc
            if attempt < retries:
                time.sleep(1.5)
    print(f"[warn] Failed to fetch {sym}: {last_err}", file=sys.stderr)
    return None


def main() -> int:
    repo_root = pathlib.Path(__file__).resolve().parent.parent
    out_path = repo_root / "data" / "stocks-data.json"
    out_path.parent.mkdir(parents=True, exist_ok=True)

    now_utc = dt.datetime.now(dt.timezone.utc)
    now_hkt = now_utc.astimezone(dt.timezone(dt.timedelta(hours=8)))

    print("[info] Fetching HKEX & US major indices...")
    indices_data = []
    for item in INDICES:
        res = fetch_symbol(item)
        if res:
            indices_data.append(res)
        time.sleep(0.15)

    print("[info] Fetching HKEX & US core stocks...")
    stocks_data = []
    for item in STOCKS:
        res = fetch_symbol(item)
        if res:
            stocks_data.append(res)
        time.sleep(0.15)

    if not indices_data and not stocks_data:
        print("[error] No stock data fetched; keeping existing file if present.", file=sys.stderr)
        return 0 if out_path.exists() else 1

    payload = {
        "meta": {
            "generatedAtUtc": now_utc.strftime("%Y-%m-%dT%H:%M:%SZ"),
            "generatedAtHkt": now_hkt.strftime("%Y-%m-%d %H:%M:%S HKT"),
            "source": "Yahoo Finance Chart API (HKEX & US)",
            "markets": ["HKEX", "US"],
            "indicesCount": len(indices_data),
            "stocksCount": len(stocks_data),
        },
        "indices": indices_data,
        "stocks": stocks_data,
    }

    out_path.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    print(
        f"[ok] Wrote {out_path} ({out_path.stat().st_size:,} bytes) — "
        f"{len(indices_data)} indices, {len(stocks_data)} stocks"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
