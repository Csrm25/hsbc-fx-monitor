#!/usr/bin/env python3
"""Smart Market Hours & Public Holiday Guard for HSBC FX, HKEX, and US Markets.

Determines which markets are currently open (respecting HKT and America/New_York
DST transitions plus 2026-2027 HK & US public holidays) and outputs GitHub Actions
step outputs so closed/holiday markets are skipped cleanly.
"""

from __future__ import annotations

import datetime as dt
import os
import sys
from zoneinfo import ZoneInfo

HKT = ZoneInfo("Asia/Hong_Kong")
NY_TZ = ZoneInfo("America/New_York")

# Hong Kong General / HKEX Public Holidays (2026 & 2027)
HK_HOLIDAYS = {
    # 2026
    "2026-01-01",  # New Year's Day
    "2026-02-17",  # Lunar New Year's Day
    "2026-02-18",  # 2nd day of LNY
    "2026-02-19",  # 3rd day of LNY
    "2026-04-03",  # Good Friday
    "2026-04-04",  # Day following Good Friday
    "2026-04-06",  # Day following Ching Ming Festival
    "2026-04-07",  # Day following Easter Monday
    "2026-05-01",  # Labour Day
    "2026-05-25",  # Day following Buddha's Birthday
    "2026-06-19",  # Tuen Ng Festival
    "2026-07-01",  # HKSAR Establishment Day
    "2026-09-26",  # Day following Mid-Autumn Festival
    "2026-10-01",  # National Day
    "2026-10-19",  # Day following Chung Yeung Festival
    "2026-12-25",  # Christmas Day
    "2026-12-26",  # First weekday after Christmas
    # 2027
    "2027-01-01",  # New Year's Day
    "2027-02-06",  # Lunar New Year's Day
    "2027-02-08",  # 3rd day of LNY
    "2027-02-09",  # 4th day of LNY
    "2027-03-26",  # Good Friday
    "2027-03-29",  # Easter Monday
    "2027-04-05",  # Ching Ming Festival
    "2027-05-01",  # Labour Day
    "2027-05-13",  # Buddha's Birthday
    "2027-06-09",  # Tuen Ng Festival
    "2027-07-01",  # HKSAR Establishment Day
    "2027-09-16",  # Day following Mid-Autumn Festival
    "2027-10-01",  # National Day
    "2027-10-08",  # Chung Yeung Festival
    "2027-12-25",  # Christmas Day
    "2027-12-27",  # First weekday after Christmas
}

# Major Global FX Full-Closure Holidays
GLOBAL_FX_HOLIDAYS = {
    "2026-01-01",
    "2026-12-25",
    "2027-01-01",
    "2027-12-25",
}

# US Stock Market (NYSE / NASDAQ) Holidays (2026 & 2027)
US_HOLIDAYS = {
    # 2026
    "2026-01-01",  # New Year's Day
    "2026-01-19",  # MLK Jr. Day
    "2026-02-16",  # Presidents' Day
    "2026-04-03",  # Good Friday
    "2026-05-25",  # Memorial Day
    "2026-06-19",  # Juneteenth
    "2026-07-03",  # Independence Day (observed)
    "2026-09-07",  # Labor Day
    "2026-11-26",  # Thanksgiving
    "2026-12-25",  # Christmas Day
    # 2027
    "2027-01-01",  # New Year's Day
    "2027-01-18",  # MLK Jr. Day
    "2027-02-15",  # Presidents' Day
    "2027-03-26",  # Good Friday
    "2027-05-31",  # Memorial Day
    "2027-06-18",  # Juneteenth (observed)
    "2027-07-05",  # Independence Day (observed)
    "2027-09-06",  # Labor Day
    "2027-11-25",  # Thanksgiving
    "2027-12-24",  # Christmas (observed)
}


def check_markets(now_utc: dt.datetime | None = None) -> dict[str, bool | str]:
    now_utc = now_utc or dt.datetime.now(dt.timezone.utc)
    now_hk = now_utc.astimezone(HKT)
    now_ny = now_utc.astimezone(NY_TZ)

    hk_date = now_hk.strftime("%Y-%m-%d")
    ny_date = now_ny.strftime("%Y-%m-%d")
    hk_wd = now_hk.weekday()  # 0=Mon .. 5=Sat, 6=Sun
    ny_wd = now_ny.weekday()

    hk_mins = now_hk.hour * 60 + now_hk.minute
    ny_mins = now_ny.hour * 60 + now_ny.minute

    # 1. HSBC HK FX trading window: Mon 06:00 HKT -> Sat 06:00 HKT (excluding global FX holidays)
    fx_open = False
    if hk_date not in GLOBAL_FX_HOLIDAYS:
        if hk_wd == 0 and hk_mins >= 6 * 60:
            fx_open = True
        elif hk_wd in (1, 2, 3, 4):
            fx_open = True
        elif hk_wd == 5 and hk_mins <= 6 * 60 + 15:
            fx_open = True

    # 2. HKEX trading window: Mon-Fri (non-HK-holiday), 09:00-12:15 & 13:00-16:25 HKT
    hkex_open = (
        hk_wd < 5
        and hk_date not in HK_HOLIDAYS
        and ((9 * 60 <= hk_mins <= 12 * 60 + 15) or (13 * 60 <= hk_mins <= 16 * 60 + 25))
    )

    # 3. US (NYSE/NASDAQ) window: Mon-Fri (non-US-holiday), 08:30-16:30 America/New_York
    us_open = (
        ny_wd < 5
        and ny_date not in US_HOLIDAYS
        and (8 * 60 + 30 <= ny_mins <= 16 * 60 + 30)
    )

    return {
        "fx_open": fx_open,
        "hkex_open": hkex_open,
        "us_open": us_open,
        "any_open": fx_open or hkex_open or us_open,
        "hk_time": now_hk.strftime("%Y-%m-%d %H:%M HKT (%a)"),
        "ny_time": now_ny.strftime("%Y-%m-%d %H:%M %Z (%a)"),
    }


def main() -> int:
    force = "--force" in sys.argv
    status = check_markets()

    fetch_fx = True if force else bool(status["fx_open"])
    fetch_hkex = True if force else bool(status["hkex_open"])
    fetch_us = True if force else bool(status["us_open"])

    stock_markets = []
    if fetch_hkex:
        stock_markets.append("HKEX")
    if fetch_us:
        stock_markets.append("US")
    stock_markets_csv = ",".join(stock_markets)
    any_work = fetch_fx or bool(stock_markets)

    print(
        f"[schedule] HK: {status['hk_time']} | NY: {status['ny_time']} | "
        f"force={force} -> fx={fetch_fx}, hkex={fetch_hkex}, us={fetch_us}"
    )
    if not any_work:
        print("[schedule] All markets closed (weekend / public holiday / off-hours). Skipping fetch.")

    gh_out = os.environ.get("GITHUB_OUTPUT")
    if gh_out:
        with open(gh_out, "a", encoding="utf-8") as fh:
            fh.write(f"any_work={'true' if any_work else 'false'}\n")
            fh.write(f"fetch_fx={'true' if fetch_fx else 'false'}\n")
            fh.write(f"fetch_stocks={'true' if bool(stock_markets) else 'false'}\n")
            fh.write(f"stock_markets={stock_markets_csv}\n")

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
