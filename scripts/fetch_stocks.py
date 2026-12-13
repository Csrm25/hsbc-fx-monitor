#!/usr/bin/env python3
"""Fetch HKEX & US stock quotes (4 indices + 28 stocks, 5Y history + RSI-14)
from Yahoo Finance and CNN Fear & Greed Index, outputting data/stocks-data.json.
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
from zoneinfo import ZoneInfo

HKT = ZoneInfo("Asia/Hong_Kong")
NY_TZ = ZoneInfo("America/New_York")

YAHOO_CHART_BASE = "https://query1.finance.yahoo.com/v8/finance/chart"
CNN_FG_URL = "https://production.dataviz.cnn.io/index/fearandgreed/graphdata"

INDICES = [
    {"symbol": "^HSI", "short": "HSI", "market": "HKEX", "nameZh": "恆生指數", "nameEn": "Hang Seng Index", "ccy": "HKD"},
    {"symbol": "^GSPC", "short": "SPX", "market": "US", "nameZh": "標普 500", "nameEn": "S&P 500", "ccy": "USD"},
    {"symbol": "^IXIC", "short": "IXIC", "market": "US", "nameZh": "納斯達克", "nameEn": "NASDAQ Composite", "ccy": "USD"},
    {"symbol": "^DJI", "short": "DJI", "market": "US", "nameZh": "道瓊斯工業", "nameEn": "Dow Jones", "ccy": "USD"},
]

def load_watchlist(repo_root: pathlib.Path) -> tuple[list[dict[str, Any]], list[str]]:
    wl_path = repo_root / "watchlist.json"
    if not wl_path.exists():
        return [], []
    raw = json.loads(wl_path.read_text(encoding="utf-8"))
    if isinstance(raw, dict) and ("defaults" in raw or "catalog" in raw):
        default_items = raw.get("defaults") or []
        catalog_items = raw.get("catalog") or []
        items = list(default_items) + list(catalog_items)
    else:
        items = raw.get("stocks") if isinstance(raw, dict) else (raw or [])
        default_items = items

    def normalize_entry(entry: Any) -> dict[str, Any] | None:
        if isinstance(entry, str):
            sym = entry.strip().upper()
            name_zh, name_en, sector = sym, sym, "自選"
        elif isinstance(entry, dict) and entry.get("symbol"):
            sym = str(entry["symbol"]).strip().upper()
            name_zh = str(entry.get("nameZh") or sym).strip()
            name_en = str(entry.get("nameEn") or sym).strip()
            sector = str(entry.get("sector") or "自選").strip()
        else:
            return None
        if not sym:
            return None
        is_hk = sym.endswith(".HK") or sym.isdigit()
        if sym.isdigit():
            sym = f"{sym.zfill(4)}.HK"
        return {
            "symbol": sym,
            "market": "HKEX" if is_hk else "US",
            "nameZh": name_zh,
            "nameEn": name_en,
            "ccy": "HKD" if is_hk else "USD",
            "sector": sector,
        }

    default_syms: list[str] = []
    for e in default_items:
        norm = normalize_entry(e)
        if norm and norm["symbol"] not in default_syms:
            default_syms.append(norm["symbol"])

    result: list[dict[str, Any]] = []
    seen: set[str] = set()
    for e in items:
        norm = normalize_entry(e)
        if norm and norm["symbol"] not in seen:
            seen.add(norm["symbol"])
            result.append(norm)
    return result, default_syms


def compute_wilder_rsi(closes: list[float], period: int = 14) -> float | None:
    if len(closes) <= period:
        return None
    gains = []
    losses = []
    for i in range(1, period + 1):
        diff = closes[i] - closes[i - 1]
        gains.append(max(diff, 0.0))
        losses.append(max(-diff, 0.0))
    avg_gain = sum(gains) / period
    avg_loss = sum(losses) / period

    for i in range(period + 1, len(closes)):
        diff = closes[i] - closes[i - 1]
        gain = max(diff, 0.0)
        loss = max(-diff, 0.0)
        avg_gain = (avg_gain * (period - 1) + gain) / period
        avg_loss = (avg_loss * (period - 1) + loss) / period

    if avg_loss == 0:
        return 100.0
    rs = avg_gain / avg_loss
    return round(100.0 - (100.0 / (1.0 + rs)), 2)


def fetch_cnn_fear_and_greed() -> dict[str, Any] | None:
    headers = {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
        "Accept": "application/json, text/plain, */*",
        "Referer": "https://edition.cnn.com/markets/fear-and-greed",
        "Origin": "https://edition.cnn.com",
    }
    try:
        req = urllib.request.Request(CNN_FG_URL, headers=headers)
        with urllib.request.urlopen(req, timeout=12) as resp:
            raw = json.loads(resp.read().decode("utf-8"))
        fg = raw.get("fear_and_greed") or {}
        score = fg.get("score")
        if score is None:
            return None
        return {
            "score": round(float(score), 1),
            "rating": str(fg.get("rating") or "").strip().lower(),
            "timestamp": str(fg.get("timestamp") or ""),
            "previousClose": round(float(fg["previous_close"]), 1) if fg.get("previous_close") is not None else None,
            "previous1Week": round(float(fg["previous_1_week"]), 1) if fg.get("previous_1_week") is not None else None,
            "previous1Month": round(float(fg["previous_1_month"]), 1) if fg.get("previous_1_month") is not None else None,
            "previous1Year": round(float(fg["previous_1_year"]), 1) if fg.get("previous_1_year") is not None else None,
        }
    except Exception as exc:
        print(f"[warn] Failed to fetch CNN Fear & Greed Index: {exc}", file=sys.stderr)
        return None


def fetch_symbol(entry: dict[str, Any], retries: int = 2) -> dict[str, Any] | None:
    sym = entry["symbol"]
    url = f"{YAHOO_CHART_BASE}/{urllib.parse.quote(sym)}?range=5y&interval=1d"
    headers = {
        "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36",
        "Accept": "application/json",
    }
    last_err: Exception | None = None
    for attempt in range(1, retries + 1):
        try:
            req = urllib.request.Request(url, headers=headers)
            with urllib.request.urlopen(req, timeout=14) as resp:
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

            full_daily = []
            for ts, cl, vol in zip(timestamps, closes, volumes):
                if cl is None:
                    continue
                d_str = dt.datetime.fromtimestamp(ts, tz=dt.timezone.utc).strftime("%Y-%m-%d")
                full_daily.append({
                    "d": d_str,
                    "c": round(float(cl), 4),
                    "v": int(vol) if vol is not None else 0,
                })

            if not full_daily:
                return None

            price = meta.get("regularMarketPrice")
            price = round(float(price), 4) if price is not None else full_daily[-1]["c"]

            prev_close = full_daily[-2]["c"] if len(full_daily) >= 2 else full_daily[-1]["c"]
            change = round(price - prev_close, 4)
            change_pct = round((change / prev_close) * 100.0, 2) if prev_close else 0.0

            recent_1y = full_daily[-252:]
            high_52w = meta.get("fiftyTwoWeekHigh") or max(p["c"] for p in recent_1y)
            low_52w = meta.get("fiftyTwoWeekLow") or min(p["c"] for p in recent_1y)

            recent_20 = [p["c"] for p in full_daily[-20:]]
            ma20 = round(sum(recent_20) / len(recent_20), 4) if recent_20 else None

            # Compute exact 14-day Wilder RSI from full daily closes
            rsi14 = compute_wilder_rsi([p["c"] for p in full_daily[-120:]], 14)

            # Compact 5Y series: weekly (every 5th day) for years 2-5 + full daily for recent 265 trading days
            if len(full_daily) > 265:
                older = full_daily[:-265:5]
                recent = full_daily[-265:]
                compact_series = older + recent
            else:
                compact_series = full_daily

            # Strip volume from older points to keep JSON lightweight on mobile
            slim_series = [{"d": p["d"], "c": p["c"]} for p in compact_series]

            # Fetch 5-minute intraday data (5 trading days) for 1H / 1D / 1W charts
            intraday = fetch_intraday(sym, entry["market"])

            market_time = meta.get("regularMarketTime")
            quote_time_utc = (
                dt.datetime.fromtimestamp(market_time, tz=dt.timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
                if market_time
                else full_daily[-1]["d"]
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
                "rsi14": rsi14,
                "volume": full_daily[-1]["v"],
                "quoteTimeUtc": quote_time_utc,
                "series": slim_series,
                "intraday": intraday,
            }
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError, KeyError) as exc:
            last_err = exc
            if attempt < retries:
                time.sleep(1.5)
    print(f"[warn] Failed to fetch {sym}: {last_err}", file=sys.stderr)
    return None


def fetch_intraday(sym: str, market: str) -> list[dict[str, Any]]:
    url = f"{YAHOO_CHART_BASE}/{urllib.parse.quote(sym)}?range=5d&interval=5m"
    headers = {
        "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36",
        "Accept": "application/json",
    }
    tz = HKT if market == "HKEX" else NY_TZ
    try:
        req = urllib.request.Request(url, headers=headers)
        with urllib.request.urlopen(req, timeout=10) as resp:
            raw = json.loads(resp.read().decode("utf-8"))
        result = (raw.get("chart") or {}).get("result")
        if not result:
            return []
        r0 = result[0]
        timestamps = r0.get("timestamp") or []
        closes = ((r0.get("indicators") or {}).get("quote") or [{}])[0].get("close") or []

        pts = []
        for ts, cl in zip(timestamps, closes):
            if cl is None:
                continue
            local_dt = dt.datetime.fromtimestamp(ts, tz=tz)
            pts.append({
                "t": int(ts),
                "d": local_dt.strftime("%m-%d %H:%M"),
                "c": round(float(cl), 4),
            })

        if not pts:
            return []

        # Keep full 5-min bars for the latest trading day, and 15-min (every 3rd bar) for earlier days
        last_day = pts[-1]["d"][:5]
        earlier = [p for p in pts if p["d"][:5] != last_day][::3]
        latest_day = [p for p in pts if p["d"][:5] == last_day]
        return earlier + latest_day
    except Exception:
        return []


def load_existing(path: pathlib.Path) -> tuple[dict[str, Any], dict[str, Any], dict[str, Any] | None]:
    if not path.exists():
        return {}, {}, None
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
        idx_map = {item["symbol"]: item for item in raw.get("indices", []) if item.get("symbol")}
        stk_map = {item["symbol"]: item for item in raw.get("stocks", []) if item.get("symbol")}
        fg = raw.get("fearAndGreed")
        return idx_map, stk_map, fg
    except Exception:
        return {}, {}, None


def main() -> int:
    repo_root = pathlib.Path(__file__).resolve().parent.parent
    out_path = repo_root / "data" / "stocks-data.json"
    out_path.parent.mkdir(parents=True, exist_ok=True)

    target_markets = {"HKEX", "US"}
    for i, arg in enumerate(sys.argv[1:]):
        if arg == "--markets" and i + 2 <= len(sys.argv[1:]):
            raw_m = sys.argv[i + 2].strip()
            if raw_m:
                target_markets = {m.strip().upper() for m in raw_m.split(",") if m.strip()}
        elif arg.startswith("--markets="):
            raw_m = arg.split("=", 1)[1].strip()
            if raw_m:
                target_markets = {m.strip().upper() for m in raw_m.split(",") if m.strip()}

    now_utc = dt.datetime.now(dt.timezone.utc)
    now_hkt = now_utc.astimezone(dt.timezone(dt.timedelta(hours=8)))
    existing_idx, existing_stk, existing_fg = load_existing(out_path)

    print("[info] Fetching CNN Fear & Greed Index...")
    fear_and_greed = fetch_cnn_fear_and_greed() or existing_fg

    print(f"[info] Updating markets (5Y history + RSI-14): {', '.join(sorted(target_markets))}")

    indices_data = []
    for item in INDICES:
        sym = item["symbol"]
        if item["market"] in target_markets or sym not in existing_idx:
            res = fetch_symbol(item)
            if res:
                indices_data.append(res)
            elif sym in existing_idx:
                indices_data.append(existing_idx[sym])
            time.sleep(0.12)
        else:
            indices_data.append(existing_idx[sym])

    watchlist_stocks, default_syms = load_watchlist(repo_root)
    stocks_data = []
    for item in watchlist_stocks:
        sym = item["symbol"]
        if item["market"] in target_markets or sym not in existing_stk:
            res = fetch_symbol(item)
            if res:
                stocks_data.append(res)
            elif sym in existing_stk:
                stocks_data.append(existing_stk[sym])
            time.sleep(0.12)
        else:
            stocks_data.append(existing_stk[sym])

    if not indices_data and not stocks_data:
        print("[error] No stock data fetched; keeping existing file if present.", file=sys.stderr)
        return 0 if out_path.exists() else 1

    payload = {
        "meta": {
            "generatedAtUtc": now_utc.strftime("%Y-%m-%dT%H:%M:%SZ"),
            "generatedAtHkt": now_hkt.strftime("%Y-%m-%d %H:%M:%S HKT"),
            "source": "Yahoo Finance (5Y) + CNN Fear & Greed Index",
            "markets": ["HKEX", "US"],
            "updatedMarkets": sorted(target_markets),
            "indicesCount": len(indices_data),
            "stocksCount": len(stocks_data),
        },
        "defaultSymbols": default_syms,
        "fearAndGreed": fear_and_greed,
        "indices": indices_data,
        "stocks": stocks_data,
    }

    out_path.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    print(
        f"[ok] Wrote {out_path} ({out_path.stat().st_size:,} bytes) — "
        f"{len(indices_data)} indices, {len(stocks_data)} stocks, CNN F&G={fear_and_greed.get('score') if fear_and_greed else None}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
