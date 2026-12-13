#!/usr/bin/env python3
"""Fetch official HSBC HK TT & Notes exchange rates (zh_HK + en_HK) and 90-day
Frankfurter historical daily rates, outputting a unified JSON dataset for
GitHub Pages.
"""

from __future__ import annotations

import datetime as dt
import json
import pathlib
import sys
import time
import urllib.error
import urllib.request
from typing import Any

HSBC_API_BASE = (
    "https://rbwm-api.hsbc.com.hk/"
    "digital-pws-tools-investments-eapi-prod-proxy/"
    "v1/investments/exchange-rate"
)
FRANKFURTER_API_BASE = "https://api.frankfurter.dev/v1"

EXPECTED_FOREIGN_CCYS = [
    "USD",
    "AUD",
    "CAD",
    "EUR",
    "JPY",
    "MYR",
    "NZD",
    "PHP",
    "GBP",
    "CNY",
    "SGD",
    "CHF",
    "THB",
]

MAX_SNAPSHOTS = 168  # Keep up to 7 days of hourly HSBC snapshots


def fetch_json(url: str, retries: int = 3, timeout: int = 20) -> dict[str, Any]:
    headers = {
        "Accept": "application/json",
        "User-Agent": "HSBC-FX-Monitor-GitHubActions/1.0",
    }
    last_err: Exception | None = None
    for attempt in range(1, retries + 1):
        try:
            req = urllib.request.Request(url, headers=headers)
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                raw = resp.read().decode("utf-8")
                return json.loads(raw)
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as exc:
            last_err = exc
            if attempt < retries:
                wait_sec = 2 * attempt
                print(
                    f"[warn] Attempt {attempt}/{retries} failed for {url}: {exc}. "
                    f"Retrying in {wait_sec}s...",
                    file=sys.stderr,
                )
                time.sleep(wait_sec)
    raise RuntimeError(f"Failed to fetch {url} after {retries} attempts: {last_err}")


def parse_rate(val: Any) -> float | None:
    if val is None:
        return None
    s = str(val).strip()
    if not s:
        return None
    try:
        num = float(s)
        return num if num > 0 else None
    except ValueError:
        return None


def round_sig(val: float | None, digits: int = 6) -> float | None:
    if val is None:
        return None
    return round(val, digits)


def build_hsbc_rates() -> tuple[list[dict[str, Any]], str]:
    zh_payload = fetch_json(f"{HSBC_API_BASE}?locale=zh_HK")
    en_payload = fetch_json(f"{HSBC_API_BASE}?locale=en_HK")

    zh_list = zh_payload.get("detailRates") or []
    en_list = en_payload.get("detailRates") or []
    if not zh_list:
        raise RuntimeError("HSBC zh_HK response contained no detailRates")

    en_by_ccy = {item.get("ccy"): item for item in en_list if item.get("ccy")}

    merged: list[dict[str, Any]] = []
    latest_quote_time = ""

    for item in zh_list:
        ccy = (item.get("ccy") or "").strip().upper()
        if not ccy:
            continue
        en_item = en_by_ccy.get(ccy, {})

        tt_buy = parse_rate(item.get("ttBuyRt"))
        tt_sell = parse_rate(item.get("ttSelRt"))
        notes_buy = parse_rate(item.get("bankBuyRt"))
        notes_sell = parse_rate(item.get("bankSellRt"))
        last_update = (item.get("lastUpdateDate") or "").strip()

        if last_update > latest_quote_time:
            latest_quote_time = last_update

        tt_mid = (
            round_sig((tt_buy + tt_sell) / 2.0, 6)
            if (tt_buy is not None and tt_sell is not None)
            else None
        )
        tt_spread = (
            round_sig(tt_sell - tt_buy, 6)
            if (tt_buy is not None and tt_sell is not None)
            else None
        )
        tt_spread_pct = (
            round_sig(((tt_sell - tt_buy) / tt_mid) * 100.0, 4)
            if (tt_mid and tt_spread is not None)
            else None
        )

        notes_mid = (
            round_sig((notes_buy + notes_sell) / 2.0, 6)
            if (notes_buy is not None and notes_sell is not None)
            else None
        )
        notes_spread = (
            round_sig(notes_sell - notes_buy, 6)
            if (notes_buy is not None and notes_sell is not None)
            else None
        )
        notes_spread_pct = (
            round_sig(((notes_sell - notes_buy) / notes_mid) * 100.0, 4)
            if (notes_mid and notes_spread is not None)
            else None
        )

        merged.append(
            {
                "ccy": ccy,
                "nameZh": (item.get("ccyName") or ccy).strip(),
                "nameEn": (en_item.get("ccyName") or ccy).strip(),
                "lastUpdateDate": last_update,
                "ttBuy": tt_buy,
                "ttSell": tt_sell,
                "ttMid": tt_mid,
                "ttSpread": tt_spread,
                "ttSpreadPct": tt_spread_pct,
                "notesBuy": notes_buy,
                "notesSell": notes_sell,
                "notesMid": notes_mid,
                "notesSpread": notes_spread,
                "notesSpreadPct": notes_spread_pct,
            }
        )

    # Sort according to HSBC's canonical order, keeping any newly added currencies at the end
    order_map = {code: idx for idx, code in enumerate(EXPECTED_FOREIGN_CCYS)}
    merged.sort(key=lambda r: order_map.get(r["ccy"], 999))
    return merged, latest_quote_time


def build_frankfurter_history(ccy_codes: list[str]) -> dict[str, Any]:
    today_utc = dt.datetime.now(dt.timezone.utc).date()
    # Fetch 105 calendar days so a full 90-calendar-day chart always has boundary anchor points
    start_date = today_utc - dt.timedelta(days=105)
    symbols = ",".join(sorted(set(ccy_codes)))
    timeseries_url = (
        f"{FRANKFURTER_API_BASE}/{start_date.isoformat()}..{today_utc.isoformat()}"
        f"?base=HKD&symbols={symbols}"
    )
    latest_url = f"{FRANKFURTER_API_BASE}/latest?base=HKD&symbols={symbols}"

    ts_data = fetch_json(timeseries_url)
    latest_data = fetch_json(latest_url)

    rates_by_date: dict[str, dict[str, float]] = ts_data.get("rates") or {}
    latest_date = latest_data.get("date")
    latest_rates = latest_data.get("rates") or {}
    if latest_date and latest_rates:
        rates_by_date[latest_date] = latest_rates

    sorted_dates = sorted(rates_by_date.keys())
    series = []
    for d in sorted_dates:
        day_rates = {"HKD": 1.0}
        for k, v in rates_by_date[d].items():
            day_rates[k] = float(v)
        series.append({"date": d, "ratesFromHkd": day_rates})

    return {
        "base": "HKD",
        "startDate": sorted_dates[0] if sorted_dates else start_date.isoformat(),
        "endDate": sorted_dates[-1] if sorted_dates else today_utc.isoformat(),
        "tradingDaysCount": len(sorted_dates),
        "series": series,
    }


def load_existing_snapshots(output_path: pathlib.Path) -> list[dict[str, Any]]:
    if not output_path.exists():
        return []
    try:
        existing = json.loads(output_path.read_text(encoding="utf-8"))
        snaps = existing.get("hsbcSnapshots")
        if isinstance(snaps, list):
            return snaps
    except Exception:
        pass
    return []


def main() -> int:
    repo_root = pathlib.Path(__file__).resolve().parent.parent
    output_path = repo_root / "data" / "fx-data.json"
    output_path.parent.mkdir(parents=True, exist_ok=True)

    now_utc = dt.datetime.now(dt.timezone.utc)
    hkt_tz = dt.timezone(dt.timedelta(hours=8))
    now_hkt = now_utc.astimezone(hkt_tz)

    print("[info] Fetching official HSBC HK rates (zh_HK & en_HK)...")
    hsbc_rates, latest_hsbc_quote = build_hsbc_rates()
    ccy_codes = [r["ccy"] for r in hsbc_rates]
    print(f"[info] Loaded {len(hsbc_rates)} HSBC HK foreign currencies: {', '.join(ccy_codes)}")

    print("[info] Fetching 90+ day Frankfurter historical daily rates...")
    history = build_frankfurter_history(ccy_codes)
    print(
        f"[info] Loaded {history['tradingDaysCount']} daily points "
        f"({history['startDate']} .. {history['endDate']})"
    )

    # Enrich HSBC currencies with Frankfurter market mid (HKD per 1 CCY) & 7d / 30d / 90d % changes
    series = history["series"]
    latest_point = series[-1]["ratesFromHkd"] if series else {"HKD": 1.0}

    def find_point_days_ago(days: int) -> dict[str, float]:
        if not series:
            return {"HKD": 1.0}
        end_dt = dt.date.fromisoformat(series[-1]["date"])
        target_dt = (end_dt - dt.timedelta(days=days)).isoformat()
        candidate = series[0]["ratesFromHkd"]
        for entry in series:
            if entry["date"] <= target_dt:
                candidate = entry["ratesFromHkd"]
            else:
                break
        return candidate

    pt_7d = find_point_days_ago(7)
    pt_30d = find_point_days_ago(30)
    pt_90d = find_point_days_ago(90)

    for item in hsbc_rates:
        code = item["ccy"]
        r_now = latest_point.get(code)
        market_hkd = round_sig(1.0 / r_now, 6) if r_now else None
        item["marketMidHkd"] = market_hkd

        for label, ref_pt in (("change7dPct", pt_7d), ("change30dPct", pt_30d), ("change90dPct", pt_90d)):
            r_prev = ref_pt.get(code)
            if r_now and r_prev:
                hkd_now = 1.0 / r_now
                hkd_prev = 1.0 / r_prev
                item[label] = round_sig(((hkd_now - hkd_prev) / hkd_prev) * 100.0, 3)
            else:
                item[label] = None

    # Append compact hourly HSBC snapshot if quote time or hour changed
    snapshots = load_existing_snapshots(output_path)
    hour_bucket = now_utc.strftime("%Y-%m-%dT%H:00:00Z")
    snap_entry = {
        "capturedAtUtc": now_utc.strftime("%Y-%m-%dT%H:%M:%SZ"),
        "hourBucket": hour_bucket,
        "hsbcQuoteTime": latest_hsbc_quote,
        "tt": {
            r["ccy"]: {"b": r["ttBuy"], "s": r["ttSell"]}
            for r in hsbc_rates
        },
    }
    if snapshots and snapshots[-1].get("hourBucket") == hour_bucket:
        snapshots[-1] = snap_entry
    else:
        snapshots.append(snap_entry)
    snapshots = snapshots[-MAX_SNAPSHOTS:]

    payload = {
        "meta": {
            "generatedAtUtc": now_utc.strftime("%Y-%m-%dT%H:%M:%SZ"),
            "generatedAtHkt": now_hkt.strftime("%Y-%m-%d %H:%M:%S HKT"),
            "hsbcLatestUpdate": latest_hsbc_quote,
            "sources": {
                "hsbcZhHk": f"{HSBC_API_BASE}?locale=zh_HK",
                "hsbcEnHk": f"{HSBC_API_BASE}?locale=en_HK",
                "frankfurter": f"{FRANKFURTER_API_BASE}/",
            },
            "currencyCount": len(hsbc_rates) + 1,  # 13 foreign + HKD = 14
            "foreignCurrencies": ccy_codes,
        },
        "baseCurrency": {
            "ccy": "HKD",
            "nameZh": "港元",
            "nameEn": "Hong Kong Dollar",
        },
        "hsbcRates": hsbc_rates,
        "history": history,
        "hsbcSnapshots": snapshots,
    }

    output_path.write_text(
        json.dumps(payload, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    print(f"[ok] Wrote {output_path} ({output_path.stat().st_size:,} bytes)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
