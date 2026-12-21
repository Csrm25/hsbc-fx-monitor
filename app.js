/* ==========================================================================
   HSBC FX Monitor — Core Application Engine (Vanilla JS)
   Official Sources:
   1. HSBC HK Exchange Rate API (zh_HK & en_HK) — TT & Notes
   2. Frankfurter API (v1) — 90-Day Daily Historical Series
   ========================================================================== */

(() => {
  "use strict";

  // Single config constant: paste your deployed Cloudflare Worker URL here (no trailing slash).
  // Example: "https://hsbc-fx-monitor-proxy.<your-subdomain>.workers.dev"
  const LIVE_API_BASE_URL = "https://rate.csrm25.workers.dev";
  window.LIVE_API_BASE_URL = window.LIVE_API_BASE_URL || LIVE_API_BASE_URL;

  const HSBC_API_BASE =
    "https://rbwm-api.hsbc.com.hk/digital-pws-tools-investments-eapi-prod-proxy/v1/investments/exchange-rate";
  const FRANKFURTER_API_BASE = "https://api.frankfurter.dev/v1";

  const CANONICAL_ORDER = [
    "HKD",
    "NZD",
    "USD",
    "AUD",
    "CAD",
    "EUR",
    "GBP",
    "JPY",
    "CNY",
    "SGD",
    "CHF",
    "THB",
    "PHP",
    "MYR",
  ];

  const HSBC_TABLE_ORDER = [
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
  ];

  const NZD_CROSS_ORDER = [
    "HKD",
    "USD",
    "AUD",
    "EUR",
    "GBP",
    "JPY",
    "CAD",
    "CNY",
    "SGD",
    "CHF",
    "THB",
    "PHP",
    "MYR",
  ];

  const SMALL_UNIT_CCYS = new Set(["JPY", "PHP", "THB"]);

  const QUICK_CHART_PAIRS = [
    ["NZD", "HKD"],
    ["USD", "HKD"],
    ["JPY", "HKD"],
    ["GBP", "HKD"],
    ["EUR", "HKD"],
    ["AUD", "HKD"],
    ["NZD", "USD"],
    ["NZD", "AUD"],
    ["NZD", "JPY"],
    ["NZD", "CNY"],
  ];

  const STORAGE_KEYS = {
    theme: "hsbc_fx_theme_v1",
    lang: "hsbc_fx_lang_v1",
    discount: "hsbc_fx_discount_v1",
    alerts: "hsbc_fx_alerts_v1",
    sound: "hsbc_fx_sound_v1",
  };

  const I18N = {
    zh: {
      appTitle: "HSBC 匯率監察空間",
      btnLiveRefresh: "即時拉取牌價",
      btnAutoPollOff: "60秒自動監察：關",
      btnAutoPollOn: "60秒自動監察：開",
      navChartConv: "走勢圖與 14 貨幣換算",
      navHkdTable: "HKD 基準牌價表 (13 幣)",
      navNzdTable: "NZD 交叉匯率表 (13 幣)",
      navAlerts: "目標價到價監察",
      lblHsbcTime: "HSBC 牌價時間：",
      lblSnapshotTime: "每小時快照：",
      kpiTtBuySell: "電匯買入 / 電匯賣出",
      kpiCrossOutIn: "賣 NZD 實得 / 買 NZD 成本",
      kpiAlertTitle: "目標價到價監察",
      chartTitle: "7 / 30 / 90 日互動匯率走勢圖",
      chartSubtitle: "Frankfurter 歷史日線結合即時 HSBC 電匯買賣走廊對照（支援全部 14 種貨幣交叉）",
      lblBase: "基準",
      lblQuote: "報價",
      btnShowHsbcBand: "顯示 HSBC 電匯買賣線",
      btnSetAlertFromChart: "+ 設為監察",
      legendMarketMid: "Frankfurter 每日市場中間價",
      statPeriodChange: "區間升跌",
      statHigh: "區間最高",
      statLow: "區間最低",
      statPercentile: "區間平均 / 分位位置",
      convTitle: "14 貨幣換算器（含 Forex Club 折扣）",
      convSubtitle: "支援港元及 13 種外幣雙向電匯 / 現鈔試算與滙豐尊尚兌匯差價減免",
      modeTT: "電匯 TT",
      modeNotes: "現鈔 Notes",
      fcBoxTitle: "HSBC Forex Club（滙豐尊尚兌匯）差價折扣",
      fcCustomLabel: "自訂折扣",
      lblYouSell: "你賣出（兌出貨幣）",
      lblYouReceive: "你實收（兌入貨幣 · 可直接反算）",
      btnSwapCcy: "互換貨幣",
      convEffectiveRate: "折後實際成交匯率",
      convInverseRate: "反向折算匯率",
      convStandardRate: "HSBC 標準無折扣牌價",
      convMarketMid: "Frankfurter 國際市場中間價",
      convSpreadCost: "隱含買賣差價成本",
      convSavedLabel: "Forex Club 差價折扣已多換／節省",
      btnViewPairChart: "查看此貨幣對走勢",
      btnAlertThisPair: "+ 建立此貨幣對到價監察",
      viewBoth: "雙表同屏顯示",
      viewHkdOnly: "只看 HKD 基準表",
      viewNzdOnly: "只看 NZD 交叉表",
      unitPer1: "每 1 單位官方原值",
      unitSmart100: "JPY/PHP/THB 以 100 單位顯示",
      hkdTableTitle: "HKD 基準牌價表 — 港元兌全部 13 種 HSBC HK 外幣",
      hkdTableDesc: "官方每單位外幣折合港元 (1 外幣 = X HKD) 之電匯 (TT) 與現鈔 (Notes) 銀行買入／賣出牌價",
      hkdFootnote1: "註：牌價以銀行角度報價 — 客戶用 HKD 買外幣看「賣出 (Sell)」，客戶賣外幣換回 HKD 看「買入 (Buy)」。MYR 官方僅提供電匯賣出價。",
      nzdTableTitle: "NZD 基準交叉匯率表 — 紐西蘭元兌其他全部 13 種 HSBC 貨幣",
      nzdTableDesc: "涵蓋港元 (HKD) 及另外 12 種外幣之 HSBC 雙腿電匯／現鈔實際交叉成交價與國際中間價對照",
      nzdDirFrom: "1 NZD = X 貨幣",
      nzdDirTo: "1 貨幣 = X NZD",
      period7d: "7日",
      period30d: "30日",
      period90d: "90日",
      thCcy: "貨幣 (CCY) ↕",
      thTtBuy: "電匯買入 (TT Buy) ↕",
      thTtSell: "電匯賣出 (TT Sell) ↕",
      thTtSpread: "電匯差價 ↕",
      thNotesBuy: "現鈔買入 (Notes) ↕",
      thNotesSell: "現鈔賣出 (Notes) ↕",
      thMarketMid: "國際中間價 ↕",
      th7dTrend: "7日走勢 ↕",
      thTargetCcy: "目標貨幣 (13 幣) ↕",
      thCrossSpread: "交叉差價 ↕",
      thCrossMid: "國際交叉中間價 ↕",
      thCross7d: "7日交叉走勢 ↕",
      thActions: "快捷操作",
      alertsTitle: "目標價到價監察（Price Target Watchlist）",
      alertsSubtitle: "支援全部 14 種貨幣對（HKD 直盤及 NZD 交叉盤），儲存在本地瀏覽器並支援桌面通知與提示音",
      btnResetSamples: "載入常用範例",
      alertFormPair: "監察貨幣對（1 基準貨幣 = X 報價貨幣）",
      alertFormType: "監察牌價類型",
      alertFormCond: "觸發條件",
      alertFormTarget: "目標匯率",
      alertFormNote: "備註（選填）",
      btnAddAlert: "+ 新增到價監察",
    },
    en: {
      appTitle: "HSBC HK FX Rate Monitor",
      btnLiveRefresh: "Live Refresh",
      btnAutoPollOff: "60s Auto-Watch: Off",
      btnAutoPollOn: "60s Auto-Watch: On",
      navChartConv: "Trends & 14-CCY Converter",
      navHkdTable: "HKD Base Table (13 CCYs)",
      navNzdTable: "NZD Cross Table (13 CCYs)",
      navAlerts: "Target Price Alerts",
      lblHsbcTime: "HSBC Quote: ",
      lblSnapshotTime: "Hourly Snapshot: ",
      kpiTtBuySell: "Bank TT Buy / TT Sell",
      kpiCrossOutIn: "Sell NZD Out / Buy NZD Cost",
      kpiAlertTitle: "Target Rate Alerts",
      chartTitle: "7 / 30 / 90-Day Interactive Trend Chart",
      chartSubtitle: "Frankfurter daily history paired with live HSBC TT Buy/Sell corridor across all 14 currencies",
      lblBase: "Base",
      lblQuote: "Quote",
      btnShowHsbcBand: "HSBC TT Corridor",
      btnSetAlertFromChart: "+ Set Alert",
      legendMarketMid: "Frankfurter Daily Mid",
      statPeriodChange: "Period Change",
      statHigh: "Period High",
      statLow: "Period Low",
      statPercentile: "Average / Range Position",
      convTitle: "14-Currency Converter (with Forex Club)",
      convSubtitle: "Two-way TT & Notes calculator across HKD + 13 currencies with HSBC Forex Club spread discounts",
      modeTT: "TT Wire",
      modeNotes: "Banknotes",
      fcBoxTitle: "HSBC Forex Club Spread Discount",
      fcCustomLabel: "Custom",
      lblYouSell: "You Sell (Source Currency)",
      lblYouReceive: "You Receive (Editable Reverse Calc)",
      btnSwapCcy: "Swap",
      convEffectiveRate: "Effective Execution Rate",
      convInverseRate: "Inverse Rate",
      convStandardRate: "Standard HSBC Board Rate",
      convMarketMid: "Frankfurter Mid-Market Rate",
      convSpreadCost: "Implied Spread Cost",
      convSavedLabel: "Extra Received via Forex Club",
      btnViewPairChart: "View Pair Trend",
      btnAlertThisPair: "+ Watch This Pair",
      viewBoth: "Show Both Tables",
      viewHkdOnly: "HKD Base Only",
      viewNzdOnly: "NZD Cross Only",
      unitPer1: "Per 1 Unit (Official)",
      unitSmart100: "Per 100 for JPY/PHP/THB",
      hkdTableTitle: "HKD Base Rate Table — HKD vs All 13 HSBC HK Foreign Currencies",
      hkdTableDesc: "Official HSBC HK Bank Buy & Sell quotes in HKD per unit of foreign currency (TT & Notes)",
      hkdFootnote1: "Note: Bank perspective — Customer buying FCY with HKD pays 'Sell'; selling FCY for HKD receives 'Buy'. MYR is TT Sell only.",
      nzdTableTitle: "NZD Cross-Rate Table — NZD vs All Other 13 HSBC Currencies",
      nzdTableDesc: "HSBC two-leg TT & Notes cross execution rates vs Frankfurter mid-market across HKD + 12 foreign currencies",
      nzdDirFrom: "1 NZD = X CCY",
      nzdDirTo: "1 CCY = X NZD",
      period7d: "7D",
      period30d: "30D",
      period90d: "90D",
      thCcy: "Currency ↕",
      thTtBuy: "TT Buy ↕",
      thTtSell: "TT Sell ↕",
      thTtSpread: "TT Spread ↕",
      thNotesBuy: "Notes Buy ↕",
      thNotesSell: "Notes Sell ↕",
      thMarketMid: "Market Mid ↕",
      th7dTrend: "7D Trend ↕",
      thTargetCcy: "Target (13 CCYs) ↕",
      thCrossSpread: "Cross Spread ↕",
      thCrossMid: "Market Mid ↕",
      thCross7d: "7D Trend ↕",
      thActions: "Actions",
      alertsTitle: "Target Rate Watchlist & Alerts",
      alertsSubtitle: "Monitor any 14×14 HKD or NZD cross pair locally with optional desktop notifications & chime",
      btnResetSamples: "Load Sample Alerts",
      alertFormPair: "Currency Pair (1 Base = X Quote)",
      alertFormType: "Monitored Quote Type",
      alertFormCond: "Trigger Condition",
      alertFormTarget: "Target Rate",
      alertFormNote: "Note (Optional)",
      btnAddAlert: "+ Add Price Alert",
    },
  };

  const state = {
    data: null,
    currencies: {}, // code -> { ccy, nameZh, nameEn, ... }
    latestFromHkd: { HKD: 1.0 },
    lang: localStorage.getItem(STORAGE_KEYS.lang) || "zh",
    theme:
      localStorage.getItem(STORAGE_KEYS.theme) ||
      (window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"),
    discountPct: Number(localStorage.getItem(STORAGE_KEYS.discount) || 0),
    tableApplyFc: true,
    unitMode: 1, // 1 or 100 (smart 100 for JPY/PHP/THB)
    tableView: "both", // 'both' | 'hkd' | 'nzd'
    searchQuery: "",
    hkdSort: { key: "default", asc: true },
    nzdSort: { key: "default", asc: true },
    nzdDirection: "nzd_base", // 'nzd_base' (1 NZD = X CCY) | 'ccy_base' (1 CCY = X NZD)
    convMode: "tt", // 'tt' | 'notes'
    convFrom: "HKD",
    convTo: "NZD",
    convLastEdited: "from", // 'from' | 'to'
    chartBase: "NZD",
    chartQuote: "HKD",
    chartDays: 30,
    chartShowHsbcBand: true,
    chartHoverIndex: null,
    chartPointsCache: [],
    autoPollTimer: null,
    soundEnabled: localStorage.getItem(STORAGE_KEYS.sound) !== "false",
    alerts: [],
  };

  /* ------------------------------------------------------------------------
     Formatting & Math Utilities
     ------------------------------------------------------------------------ */
  function clamp(num, min, max) {
    return Math.min(Math.max(num, min), max);
  }

  function formatRate(val, exactFiveForHkd = false) {
    if (val === null || val === undefined || !Number.isFinite(val)) return "—";
    if (exactFiveForHkd) {
      return val >= 100 ? val.toFixed(4) : val.toFixed(5);
    }
    const abs = Math.abs(val);
    if (abs >= 1000) return val.toFixed(2);
    if (abs >= 100) return val.toFixed(3);
    if (abs >= 10) return val.toFixed(4);
    if (abs >= 0.1) return val.toFixed(5);
    return val.toFixed(6);
  }

  function formatMoney(val, ccy = "") {
    if (val === null || val === undefined || !Number.isFinite(val)) return "—";
    const digits = ccy === "JPY" ? 0 : 2;
    return val.toLocaleString("en-US", {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    });
  }

  function formatPct(val, showPlus = true) {
    if (val === null || val === undefined || !Number.isFinite(val)) return "—";
    const sign = showPlus && val > 0 ? "+" : "";
    return `${sign}${val.toFixed(2)}%`;
  }

  function getCcyLabel(code) {
    const info = state.currencies[code];
    if (!info) return code;
    return state.lang === "en" ? info.nameEn : info.nameZh;
  }

  function getCcySecondaryLabel(code) {
    const info = state.currencies[code];
    if (!info) return "";
    return state.lang === "en" ? info.nameZh : info.nameEn;
  }

  /**
   * Returns HKD per 1 unit of `ccy` from the Bank's perspective:
   * buyHkd  = Bank buys 1 ccy from customer (customer sells ccy -> gets buyHkd HKD)
   * sellHkd = Bank sells 1 ccy to customer (customer pays sellHkd HKD -> gets 1 ccy)
   */
  function getHkdLeg(ccy, mode = "tt", discountPct = 0) {
    if (ccy === "HKD") {
      return {
        buyHkd: 1,
        sellHkd: 1,
        stdBuyHkd: 1,
        stdSellHkd: 1,
        partialSellOnly: false,
        estimatedDiscount: false,
      };
    }
    const row = state.currencies[ccy];
    if (!row) {
      return {
        buyHkd: null,
        sellHkd: null,
        stdBuyHkd: null,
        stdSellHkd: null,
        partialSellOnly: false,
        estimatedDiscount: false,
      };
    }

    if (mode === "notes") {
      return {
        buyHkd: row.notesBuy,
        sellHkd: row.notesSell,
        stdBuyHkd: row.notesBuy,
        stdSellHkd: row.notesSell,
        partialSellOnly: row.notesBuy == null && row.notesSell != null,
        estimatedDiscount: false,
      };
    }

    const stdBuy = row.ttBuy;
    const stdSell = row.ttSell;
    const d = clamp(Number(discountPct) || 0, 0, 100) / 100;

    if (stdBuy != null && stdSell != null) {
      const mid = (stdBuy + stdSell) / 2;
      const half = (stdSell - stdBuy) / 2;
      return {
        buyHkd: mid - half * (1 - d),
        sellHkd: mid + half * (1 - d),
        stdBuyHkd: stdBuy,
        stdSellHkd: stdSell,
        partialSellOnly: false,
        estimatedDiscount: false,
      };
    }

    // Special case like MYR: HSBC HK provides ttSell only (no ttBuy)
    if (stdBuy == null && stdSell != null) {
      let sellHkd = stdSell;
      let estimated = false;
      if (d > 0 && row.marketMidHkd && row.marketMidHkd < stdSell) {
        sellHkd = stdSell - (stdSell - row.marketMidHkd) * d;
        estimated = true;
      }
      return {
        buyHkd: null,
        sellHkd,
        stdBuyHkd: null,
        stdSellHkd: stdSell,
        partialSellOnly: true,
        estimatedDiscount: estimated,
      };
    }

    return {
      buyHkd: null,
      sellHkd: null,
      stdBuyHkd: null,
      stdSellHkd: null,
      partialSellOnly: false,
      estimatedDiscount: false,
    };
  }

  /**
   * Computes 1 baseCcy expressed in quoteCcy:
   * - sellBaseOut: Customer sells 1 baseCcy -> receives X quoteCcy
   * - buyBaseCost: Customer buys 1 baseCcy  -> pays X quoteCcy
   * - stdSellBaseOut / stdBuyBaseCost: Without Forex Club discount (0%)
   * - marketMid: Frankfurter market mid (1 baseCcy = X quoteCcy)
   */
  function computePairQuote(baseCcy, quoteCcy, mode = "tt", discountPct = 0) {
    if (baseCcy === quoteCcy) {
      return {
        sellBaseOut: 1,
        buyBaseCost: 1,
        stdSellBaseOut: 1,
        stdBuyBaseCost: 1,
        spreadPct: 0,
        marketMid: 1,
        estimatedDiscount: false,
      };
    }

    const effDiscount = mode === "tt" ? discountPct : 0;
    const legBase = getHkdLeg(baseCcy, mode, effDiscount);
    const legQuote = getHkdLeg(quoteCcy, mode, effDiscount);

    const sellBaseOut =
      legBase.buyHkd != null && legQuote.sellHkd != null
        ? legBase.buyHkd / legQuote.sellHkd
        : null;

    const buyBaseCost =
      legBase.sellHkd != null && legQuote.buyHkd != null
        ? legBase.sellHkd / legQuote.buyHkd
        : null;

    const stdSellBaseOut =
      legBase.stdBuyHkd != null && legQuote.stdSellHkd != null
        ? legBase.stdBuyHkd / legQuote.stdSellHkd
        : null;

    const stdBuyBaseCost =
      legBase.stdSellHkd != null && legQuote.stdBuyHkd != null
        ? legBase.stdSellHkd / legQuote.stdBuyHkd
        : null;

    let spreadPct = null;
    if (sellBaseOut != null && buyBaseCost != null) {
      const mid = (sellBaseOut + buyBaseCost) / 2;
      if (mid > 0) {
        spreadPct = ((buyBaseCost - sellBaseOut) / mid) * 100;
      }
    }

    const rBase = state.latestFromHkd[baseCcy];
    const rQuote = state.latestFromHkd[quoteCcy];
    const marketMid = rBase && rQuote ? rQuote / rBase : null;

    return {
      sellBaseOut,
      buyBaseCost,
      stdSellBaseOut,
      stdBuyBaseCost,
      spreadPct,
      marketMid,
      estimatedDiscount: legBase.estimatedDiscount || legQuote.estimatedDiscount,
    };
  }

  /**
   * Returns historical daily series for 1 baseCcy = X quoteCcy over last `days` calendar days
   */
  function getHistoricalPairSeries(baseCcy, quoteCcy, calendarDays = 30) {
    const series = state.data?.history?.series || [];
    if (!series.length) return [];

    const lastDateStr = series[series.length - 1].date;
    const endMs = Date.parse(`${lastDateStr}T00:00:00Z`);
    const cutoffMs = endMs - calendarDays * 86400 * 1000;

    const pts = [];
    for (const item of series) {
      const t = Date.parse(`${item.date}T00:00:00Z`);
      if (t < cutoffMs) continue;
      const rBase = item.ratesFromHkd[baseCcy];
      const rQuote = item.ratesFromHkd[quoteCcy];
      if (rBase && rQuote) {
        pts.push({
          date: item.date,
          value: baseCcy === quoteCcy ? 1 : rQuote / rBase,
        });
      }
    }
    return pts;
  }

  function buildSparklineSvg(values) {
    if (!values || values.length < 2) {
      return '<span class="rate-na">—</span>';
    }
    const w = 68;
    const h = 22;
    const pad = 2;
    let min = Infinity;
    let max = -Infinity;
    for (const v of values) {
      if (v < min) min = v;
      if (v > max) max = v;
    }
    const span = max - min || 1;
    const coords = values.map((v, idx) => {
      const x = pad + (idx / (values.length - 1)) * (w - pad * 2);
      const y = h - pad - ((v - min) / span) * (h - pad * 2);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    });
    const up = values[values.length - 1] >= values[0];
    const strokeVar = up ? "var(--positive)" : "var(--negative)";
    return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" aria-hidden="true">
      <polyline fill="none" stroke="${strokeVar}" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" points="${coords.join(" ")}" />
    </svg>`;
  }

  /* ------------------------------------------------------------------------
     Data Loading & Live Direct API Refresh
     ------------------------------------------------------------------------ */
  function ingestPayload(payload) {
    state.data = payload;
    const map = {
      HKD: {
        ccy: "HKD",
        nameZh: payload.baseCurrency?.nameZh || "港元",
        nameEn: payload.baseCurrency?.nameEn || "Hong Kong Dollar",
        ttBuy: 1,
        ttSell: 1,
        notesBuy: 1,
        notesSell: 1,
        marketMidHkd: 1,
      },
    };

    for (const r of payload.hsbcRates || []) {
      map[r.ccy] = { ...r };
    }
    state.currencies = map;

    const series = payload.history?.series || [];
    if (series.length) {
      state.latestFromHkd = { HKD: 1.0, ...series[series.length - 1].ratesFromHkd };
    }
  }

  async function loadInitialSnapshot() {
    const resp = await fetch(`./data/fx-data.json?t=${Date.now()}`);
    if (!resp.ok) {
      throw new Error(`HTTP ${resp.status} loading data/fx-data.json`);
    }
    const payload = await resp.json();
    ingestPayload(payload);
  }

  function parseNullableRate(raw) {
    if (raw === null || raw === undefined) return null;
    const s = String(raw).trim();
    if (!s) return null;
    const n = Number(s);
    return Number.isFinite(n) && n > 0 ? n : null;
  }

  async function refreshLiveFromOfficialApis(silent = false) {
    const btn = document.getElementById("btn-live-refresh");
    const icon = document.getElementById("refresh-icon");
    if (btn) btn.disabled = true;
    if (icon) icon.textContent = "⟳";

    const ts = Date.now();
    const customProxy = (localStorage.getItem("hsbc_custom_proxy_url") || "").trim().replace(/\/+$/, "");
    const workerBase = (window.LIVE_API_BASE_URL || customProxy || "").trim().replace(/\/+$/, "");
    const noCacheOpts = {
      cache: "no-store",
      headers: {
        "Cache-Control": "no-cache, no-store, must-revalidate",
      },
    };

    // If LIVE_API_BASE_URL is blank, fall back to static hourly JSON snapshot.
    if (!workerBase) {
      try {
        await loadInitialSnapshot();
        renderAll(true);
        if (!silent) {
          showToast(
            state.lang === "en"
              ? "LIVE_API_BASE_URL is not set — showing hourly snapshot"
              : "未設定 LIVE_API_BASE_URL，已顯示每小時快照數據"
          );
        }
      } catch (err) {
        if (!silent) {
          showToast(
            state.lang === "en"
              ? `Snapshot reload failed (${err.message})`
              : `快照重新載入失敗（${err.message}）`
          );
        }
      } finally {
        if (btn) btn.disabled = false;
        if (icon) icon.textContent = "↻";
      }
      return;
    }

    const fxEndpoint = `${workerBase}/fx`;

    try {
      const [zhRes, enRes, latestFfRes] = await Promise.all([
        fetch(`${fxEndpoint}?locale=zh_HK&_t=${ts}`, noCacheOpts),
        fetch(`${fxEndpoint}?locale=en_HK&_t=${ts}`, noCacheOpts),
        fetch(`${FRANKFURTER_API_BASE}/latest?base=HKD&_t=${ts}`, { cache: "no-store" }).catch(() => null),
      ]);

      if (!zhRes.ok || !enRes.ok) {
        throw new Error(`Worker FX HTTP ${zhRes.status}/${enRes.status}`);
      }

      const zhJson = await zhRes.json();
      const enJson = await enRes.json();
      const ffJson = latestFfRes && latestFfRes.ok ? await latestFfRes.json() : null;

      // Record exact local browser timestamp of this live HSBC API pull
      const nowLocal = new Date();
      state.lastFetchLocalTime = nowLocal.toLocaleTimeString([], {
        hour12: false,
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      });
      state.lastFetchFullLocal = nowLocal.toLocaleString([], { hour12: false });

      const enByCcy = {};
      for (const item of enJson.detailRates || []) {
        if (item.ccy) enByCcy[item.ccy] = item;
      }

      if (ffJson && ffJson.rates && state.data?.history?.series) {
        const latestRates = { HKD: 1.0, ...ffJson.rates };
        state.latestFromHkd = latestRates;
        const series = state.data.history.series;
        if (ffJson.date) {
          if (series.length && series[series.length - 1].date === ffJson.date) {
            series[series.length - 1].ratesFromHkd = latestRates;
          } else {
            series.push({ date: ffJson.date, ratesFromHkd: latestRates });
          }
        }
      }

      let latestQuoteTime = "";
      const updatedList = [];

      for (const item of zhJson.detailRates || []) {
        const ccy = String(item.ccy || "").trim().toUpperCase();
        if (!ccy) continue;
        const enItem = enByCcy[ccy] || {};
        const prev = state.currencies[ccy] || {};

        const ttBuy = parseNullableRate(item.ttBuyRt);
        const ttSell = parseNullableRate(item.ttSelRt);
        const notesBuy = parseNullableRate(item.bankBuyRt);
        const notesSell = parseNullableRate(item.bankSellRt);
        const lastUpdateDate = String(item.lastUpdateDate || "").trim();
        if (lastUpdateDate > latestQuoteTime) latestQuoteTime = lastUpdateDate;

        const ttMid = ttBuy != null && ttSell != null ? (ttBuy + ttSell) / 2 : null;
        const ttSpread = ttBuy != null && ttSell != null ? ttSell - ttBuy : null;
        const ttSpreadPct = ttMid ? (ttSpread / ttMid) * 100 : null;

        const notesMid = notesBuy != null && notesSell != null ? (notesBuy + notesSell) / 2 : null;
        const notesSpread = notesBuy != null && notesSell != null ? notesSell - notesBuy : null;
        const notesSpreadPct = notesMid ? (notesSpread / notesMid) * 100 : null;

        const rNow = state.latestFromHkd[ccy];
        const marketMidHkd = rNow ? 1 / rNow : prev.marketMidHkd || null;

        updatedList.push({
          ...prev,
          ccy,
          nameZh: String(item.ccyName || prev.nameZh || ccy).trim(),
          nameEn: String(enItem.ccyName || prev.nameEn || ccy).trim(),
          lastUpdateDate,
          ttBuy,
          ttSell,
          ttMid,
          ttSpread,
          ttSpreadPct,
          notesBuy,
          notesSell,
          notesMid,
          notesSpread,
          notesSpreadPct,
          marketMidHkd,
        });
      }

      if (updatedList.length) {
        const orderMap = Object.fromEntries(HSBC_TABLE_ORDER.map((c, i) => [c, i]));
        updatedList.sort((a, b) => (orderMap[a.ccy] ?? 999) - (orderMap[b.ccy] ?? 999));
        state.data.hsbcRates = updatedList;
        state.data.meta.hsbcLatestUpdate = latestQuoteTime || state.data.meta.hsbcLatestUpdate;
        ingestPayload(state.data);
        renderAll(true);
        if (!silent) {
          showToast(
            state.lang === "en"
              ? `Synced live HSBC HK quotes (${latestQuoteTime})`
              : `已即時同步 HSBC HK 最新官方牌價（${latestQuoteTime}）`,
            "success"
          );
        }
      }
    } catch (err) {
      try {
        await loadInitialSnapshot();
        renderAll(true);
      } catch {
        // Keep currently rendered state if static fallback also fails
      }
      if (!silent) {
        showToast(
          state.lang === "en"
            ? `Live sync unavailable, showing hourly snapshot (${err.message})`
            : `即時連線受阻，目前顯示每小時快照數據（${err.message}）`
        );
      }
    } finally {
      if (btn) btn.disabled = false;
      if (icon) icon.textContent = "↻";
    }
  }

  /* ------------------------------------------------------------------------
     Theme, Language & Toast UI
     ------------------------------------------------------------------------ */
  function applyTheme() {
    document.documentElement.setAttribute("data-theme", state.theme);
    localStorage.setItem(STORAGE_KEYS.theme, state.theme);
    const lbl = document.getElementById("theme-label");
    if (lbl) {
      if (state.lang === "en") {
        lbl.textContent = state.theme === "dark" ? "Light" : "Dark";
      } else {
        lbl.textContent = state.theme === "dark" ? "淺色" : "深色";
      }
    }
    drawTrendChart();
  }

  function applyLanguage() {
    document.documentElement.lang = state.lang === "en" ? "en" : "zh-HK";
    localStorage.setItem(STORAGE_KEYS.lang, state.lang);
    const dict = I18N[state.lang];
    document.querySelectorAll("[data-i18n]").forEach((el) => {
      const key = el.getAttribute("data-i18n");
      if (dict[key]) el.textContent = dict[key];
    });
    const langBtnLbl = document.getElementById("lang-label");
    if (langBtnLbl) langBtnLbl.textContent = state.lang === "en" ? "繁中" : "EN";

    const autoBtn = document.getElementById("btn-auto-poll");
    if (autoBtn) {
      autoBtn.textContent = state.autoPollTimer ? dict.btnAutoPollOn : dict.btnAutoPollOff;
    }

    const searchInput = document.getElementById("table-search-input");
    if (searchInput) {
      searchInput.placeholder =
        state.lang === "en"
          ? "Filter currency (e.g. NZD, JPY, Euro...)"
          : "搜尋貨幣 (例: NZD, JPY, 日圓, 英鎊...)";
    }

    applyTheme();
    populateCurrencyDropdowns();
    renderAll(false);
  }

  function showToast(message, type = "info") {
    const container = document.getElementById("toast-container");
    if (!container) return;
    const div = document.createElement("div");
    div.className = `toast ${type === "success" ? "toast-success" : ""}`;
    div.textContent = message;
    container.appendChild(div);
    setTimeout(() => {
      div.remove();
    }, 4500);
  }

  /* ------------------------------------------------------------------------
     Populate 14-Currency Dropdowns
     ------------------------------------------------------------------------ */
  function populateCurrencyDropdowns() {
    const available = CANONICAL_ORDER.filter((c) => state.currencies[c]);
    const selectIds = [
      ["conv-from-ccy", state.convFrom],
      ["conv-to-ccy", state.convTo],
      ["chart-base-select", state.chartBase],
      ["chart-quote-select", state.chartQuote],
      ["alert-base-ccy", document.getElementById("alert-base-ccy")?.value || "NZD"],
      ["alert-quote-ccy", document.getElementById("alert-quote-ccy")?.value || "HKD"],
    ];

    for (const [id, selectedVal] of selectIds) {
      const sel = document.getElementById(id);
      if (!sel) continue;
      sel.innerHTML = "";
      for (const code of available) {
        const opt = document.createElement("option");
        opt.value = code;
        opt.textContent = `${code} · ${getCcyLabel(code)}`;
        if (code === selectedVal) opt.selected = true;
        sel.appendChild(opt);
      }
    }
  }

  /* ------------------------------------------------------------------------
     Top Metadata & 4 KPI Anchor Cards
     ------------------------------------------------------------------------ */
  function renderHeaderAndKpis() {
    const meta = state.data?.meta || {};
    const hsbcTimeEl = document.getElementById("hsbc-quote-time");
    const localFetchEl = document.getElementById("last-fetch-local-time");
    if (hsbcTimeEl) hsbcTimeEl.textContent = meta.hsbcLatestUpdate || "—";
    if (localFetchEl) {
      localFetchEl.textContent = state.lastFetchLocalTime || (state.lang === "en" ? "Connecting..." : "連線中...");
      if (state.lastFetchFullLocal) {
        localFetchEl.title = state.lastFetchFullLocal;
      }
    }

    const disc = state.tableApplyFc ? state.discountPct : 0;

    // 1. USD / HKD
    const usd = state.currencies.USD;
    const usdLeg = getHkdLeg("USD", "tt", disc);
    if (usd) {
      document.getElementById("kpi-usd-rate").textContent = `${formatRate(usdLeg.buyHkd, true)} / ${formatRate(usdLeg.sellHkd, true)}`;
      const usdSpread =
        usdLeg.buyHkd && usdLeg.sellHkd
          ? (((usdLeg.sellHkd - usdLeg.buyHkd) / ((usdLeg.sellHkd + usdLeg.buyHkd) / 2)) * 100).toFixed(2)
          : "—";
      document.getElementById("kpi-usd-spread").textContent =
        state.lang === "en" ? `Spread ${usdSpread}%` : `差價 ${usdSpread}%`;
      document.getElementById("kpi-usd-mid").textContent =
        state.lang === "en"
          ? `Mid ${formatRate(usd.marketMidHkd, true)}`
          : `市場 ${formatRate(usd.marketMidHkd, true)}`;
    }

    // 2. NZD / HKD
    const nzd = state.currencies.NZD;
    const nzdLeg = getHkdLeg("NZD", "tt", disc);
    if (nzd) {
      document.getElementById("kpi-nzd-rate").textContent = `${formatRate(nzdLeg.buyHkd, true)} / ${formatRate(nzdLeg.sellHkd, true)}`;
      const badge7d = document.getElementById("kpi-nzd-7d");
      const chg = nzd.change7dPct;
      badge7d.textContent = `7D ${formatPct(chg)}`;
      badge7d.className = `badge mono ${chg >= 0 ? "badge-pos" : "badge-neg"}`;
      document.getElementById("kpi-nzd-notes").textContent =
        state.lang === "en"
          ? `Notes ${formatRate(nzd.notesBuy, true)}/${formatRate(nzd.notesSell, true)}`
          : `現鈔 ${formatRate(nzd.notesBuy, true)}/${formatRate(nzd.notesSell, true)}`;
    }

    // 3. NZD / USD Cross
    const nzdUsd = computePairQuote("NZD", "USD", "tt", disc);
    document.getElementById("kpi-nzdusd-rate").textContent = `${formatRate(nzdUsd.sellBaseOut)} / ${formatRate(nzdUsd.buyBaseCost)}`;
    document.getElementById("kpi-nzdusd-mid").textContent =
      state.lang === "en"
        ? `Mid ${formatRate(nzdUsd.marketMid)}`
        : `中間價 ${formatRate(nzdUsd.marketMid)}`;
    const pts7 = getHistoricalPairSeries("NZD", "USD", 7);
    const nzdUsdBadge = document.getElementById("kpi-nzdusd-7d");
    if (pts7.length >= 2) {
      const c7 = ((pts7[pts7.length - 1].value - pts7[0].value) / pts7[0].value) * 100;
      nzdUsdBadge.textContent = `7D ${formatPct(c7)}`;
      nzdUsdBadge.className = `badge mono ${c7 >= 0 ? "badge-pos" : "badge-neg"}`;
    }

    // 4. Alerts Summary
    const triggeredCount = state.alerts.filter((a) => a.isTriggered).length;
    const totalAlerts = state.alerts.length;
    document.getElementById("kpi-alert-counts").textContent =
      state.lang === "en"
        ? `${triggeredCount} Hit / ${totalAlerts} Active`
        : `${triggeredCount} 已到價 / ${totalAlerts} 監察`;
    const alertBadge = document.getElementById("kpi-alert-badge");
    if (triggeredCount > 0) {
      alertBadge.textContent = state.lang === "en" ? `${triggeredCount} Triggered!` : `${triggeredCount} 項已到價`;
      alertBadge.className = "badge badge-pos";
    } else {
      alertBadge.textContent = state.lang === "en" ? "Watching" : "監察中";
      alertBadge.className = "badge badge-info";
    }
    document.getElementById("kpi-fc-active").textContent =
      state.discountPct > 0
        ? `Forex Club -${state.discountPct}%`
        : state.lang === "en"
        ? "Standard 0%"
        : "標準牌價 0%";
  }

  /* ------------------------------------------------------------------------
     Table 1: HKD Base Rate Table (HKD vs All 13 HSBC HK Currencies)
     ------------------------------------------------------------------------ */
  function renderHkdTable() {
    const tbody = document.getElementById("hkd-table-body");
    if (!tbody || !state.data) return;

    const disc = state.tableApplyFc ? state.discountPct : 0;
    const q = state.searchQuery.trim().toLowerCase();

    let rows = (state.data.hsbcRates || []).map((r, idx) => {
      const leg = getHkdLeg(r.ccy, "tt", disc);
      const mult = state.unitMode === 100 && SMALL_UNIT_CCYS.has(r.ccy) ? 100 : 1;
      const effSpreadPct =
        leg.buyHkd != null && leg.sellHkd != null
          ? ((leg.sellHkd - leg.buyHkd) / ((leg.sellHkd + leg.buyHkd) / 2)) * 100
          : null;
      return {
        ...r,
        defaultIdx: idx,
        mult,
        effTtBuy: leg.buyHkd != null ? leg.buyHkd * mult : null,
        effTtSell: leg.sellHkd != null ? leg.sellHkd * mult : null,
        effSpreadPct,
        dispNotesBuy: r.notesBuy != null ? r.notesBuy * mult : null,
        dispNotesSell: r.notesSell != null ? r.notesSell * mult : null,
        dispMarketMid: r.marketMidHkd != null ? r.marketMidHkd * mult : null,
        estimatedDiscount: leg.estimatedDiscount,
      };
    });

    if (q) {
      rows = rows.filter(
        (r) =>
          r.ccy.toLowerCase().includes(q) ||
          r.nameZh.toLowerCase().includes(q) ||
          r.nameEn.toLowerCase().includes(q)
      );
    }

    if (state.hkdSort.key !== "default") {
      const k = state.hkdSort.key;
      const dir = state.hkdSort.asc ? 1 : -1;
      rows.sort((a, b) => {
        if (k === "ccy") return a.ccy.localeCompare(b.ccy) * dir;
        const mapKey =
          k === "ttBuy"
            ? "effTtBuy"
            : k === "ttSell"
            ? "effTtSell"
            : k === "ttSpreadPct"
            ? "effSpreadPct"
            : k === "notesBuy"
            ? "dispNotesBuy"
            : k === "notesSell"
            ? "dispNotesSell"
            : k === "marketMidHkd"
            ? "dispMarketMid"
            : k;
        const va = a[mapKey] ?? -Infinity;
        const vb = b[mapKey] ?? -Infinity;
        return (va - vb) * dir;
      });
    }

    document.getElementById("hkd-table-count").textContent =
      state.lang === "en" ? `${rows.length} / 13 Currencies` : `${rows.length} / 13 種外幣`;
    document.getElementById("hkd-footnote-fc").textContent =
      disc > 0
        ? `Forex Club 折扣預覽：已套用 -${disc}% 電匯差價折扣`
        : "Forex Club 折扣預覽：標準牌價 (0%)";

    tbody.innerHTML = rows
      .map((r) => {
        const pts7 = getHistoricalPairSeries(r.ccy, "HKD", 7).map((p) => p.value);
        const spark = buildSparklineSvg(pts7);
        const chgClass =
          r.change7dPct == null ? "badge-neutral" : r.change7dPct >= 0 ? "badge-pos" : "badge-neg";
        const rateCls = disc > 0 ? "rate-discounted" : "rate-strong";
        const unitTag = r.mult === 100 ? '<span class="unit-tag">每100</span>' : "";
        const isChartSelected =
          (state.chartBase === r.ccy && state.chartQuote === "HKD") ||
          (state.chartBase === "HKD" && state.chartQuote === r.ccy);

        const ttBuyCell =
          r.effTtBuy != null
            ? `<span class="mono ${rateCls}">${formatRate(r.effTtBuy, true)}</span>`
            : `<span class="badge badge-warn">${state.lang === "en" ? "TT Sell Only" : "僅電匯賣出"}</span>`;

        const ttSellCell =
          r.effTtSell != null
            ? `<span class="mono ${rateCls}">${formatRate(r.effTtSell, true)}${r.estimatedDiscount ? "*" : ""}</span>`
            : '<span class="rate-na">—</span>';

        return `<tr class="${isChartSelected ? "is-highlighted" : ""}" data-ccy="${r.ccy}">
          <td>
            <div class="ccy-cell">
              <span class="ccy-badge ${r.ccy === "NZD" ? "is-nzd" : ""}">${r.ccy}</span>
              <div class="ccy-names">
                <span class="ccy-name-primary">${getCcyLabel(r.ccy)}${unitTag}</span>
                <span class="ccy-name-secondary">${getCcySecondaryLabel(r.ccy)}</span>
              </div>
            </div>
          </td>
          <td>${ttBuyCell}</td>
          <td>${ttSellCell}</td>
          <td class="mono">${r.effSpreadPct != null ? `${r.effSpreadPct.toFixed(2)}%` : '<span class="rate-na">—</span>'}</td>
          <td class="mono">${r.dispNotesBuy != null ? formatRate(r.dispNotesBuy, true) : '<span class="rate-na">—</span>'}</td>
          <td class="mono">${r.dispNotesSell != null ? formatRate(r.dispNotesSell, true) : '<span class="rate-na">—</span>'}</td>
          <td class="mono">${r.dispMarketMid != null ? formatRate(r.dispMarketMid, true) : '<span class="rate-na">—</span>'}</td>
          <td>
            <div class="sparkline-wrap">
              ${spark}
              <span class="badge mono ${chgClass}">${formatPct(r.change7dPct)}</span>
            </div>
          </td>
          <td>
            <div class="row-actions">
              <button type="button" class="btn btn-sm js-row-chart" data-base="${r.ccy}" data-quote="HKD">${state.lang === "en" ? "Chart" : "走勢"}</button>
              <button type="button" class="btn btn-sm js-row-conv" data-from="HKD" data-to="${r.ccy}">${state.lang === "en" ? "Convert" : "換算"}</button>
              <button type="button" class="btn btn-sm js-row-alert" data-base="${r.ccy}" data-quote="HKD">${state.lang === "en" ? "Alert" : "監察"}</button>
            </div>
          </td>
        </tr>`;
      })
      .join("");
  }

  /* ------------------------------------------------------------------------
     Table 2: NZD Base Cross-Rate Table (NZD vs All Other 13 HSBC Currencies)
     ------------------------------------------------------------------------ */
  function renderNzdCrossTable() {
    const tbody = document.getElementById("nzd-table-body");
    if (!tbody || !state.data) return;

    const disc = state.tableApplyFc ? state.discountPct : 0;
    const isNzdBase = state.nzdDirection === "nzd_base";
    const q = state.searchQuery.trim().toLowerCase();

    // Update dynamic headers depending on quote direction
    document.getElementById("th-nzd-tt-out").textContent = isNzdBase
      ? state.lang === "en"
        ? "TT: Sell 1 NZD Gets ↕"
        : "電匯：賣 1 NZD 實得 ↕"
      : state.lang === "en"
      ? "TT: Sell 1 CCY Gets NZD ↕"
      : "電匯：賣出外幣實得 NZD ↕";

    document.getElementById("th-nzd-tt-in").textContent = isNzdBase
      ? state.lang === "en"
        ? "TT: Buy 1 NZD Cost ↕"
        : "電匯：買 1 NZD 成本 ↕"
      : state.lang === "en"
      ? "TT: Buy 1 CCY Cost (NZD) ↕"
      : "電匯：買入外幣所需 NZD ↕";

    document.getElementById("th-nzd-notes-out").textContent = isNzdBase
      ? state.lang === "en"
        ? "Notes: Sell NZD ↕"
        : "現鈔：賣 NZD 實得 ↕"
      : state.lang === "en"
      ? "Notes: Sell CCY (NZD) ↕"
      : "現鈔：賣外幣實得 NZD ↕";

    document.getElementById("th-nzd-notes-in").textContent = isNzdBase
      ? state.lang === "en"
        ? "Notes: Buy NZD ↕"
        : "現鈔：買 NZD 成本 ↕"
      : state.lang === "en"
      ? "Notes: Buy CCY (NZD) ↕"
      : "現鈔：買外幣所需 NZD ↕";

    const nzdLeg = getHkdLeg("NZD", "tt", disc);
    const nzdAnchorEl = document.getElementById("nzd-anchor-ref");
    if (nzdAnchorEl && nzdLeg.buyHkd) {
      nzdAnchorEl.textContent = `NZD/HKD TT: ${formatRate(nzdLeg.buyHkd, true)} / ${formatRate(nzdLeg.sellHkd, true)}`;
    }

    let rows = NZD_CROSS_ORDER.filter((code) => state.currencies[code]).map((code, idx) => {
      const base = isNzdBase ? "NZD" : code;
      const quote = isNzdBase ? code : "NZD";
      const mult = !isNzdBase && state.unitMode === 100 && SMALL_UNIT_CCYS.has(code) ? 100 : 1;

      const ttPair = computePairQuote(base, quote, "tt", disc);
      const notesPair = computePairQuote(base, quote, "notes", 0);

      const pts7 = getHistoricalPairSeries(base, quote, 7);
      const vals7 = pts7.map((p) => p.value * mult);
      const change7dPct =
        vals7.length >= 2 ? ((vals7[vals7.length - 1] - vals7[0]) / vals7[0]) * 100 : null;

      return {
        ccy: code,
        defaultIdx: idx,
        base,
        quote,
        mult,
        nameZh: state.currencies[code].nameZh,
        nameEn: state.currencies[code].nameEn,
        ttOut: ttPair.sellBaseOut != null ? ttPair.sellBaseOut * mult : null,
        ttIn: ttPair.buyBaseCost != null ? ttPair.buyBaseCost * mult : null,
        ttSpreadPct: ttPair.spreadPct,
        notesOut: notesPair.sellBaseOut != null ? notesPair.sellBaseOut * mult : null,
        notesIn: notesPair.buyBaseCost != null ? notesPair.buyBaseCost * mult : null,
        marketMid: ttPair.marketMid != null ? ttPair.marketMid * mult : null,
        change7dPct,
        vals7,
      };
    });

    if (q) {
      rows = rows.filter(
        (r) =>
          r.ccy.toLowerCase().includes(q) ||
          r.nameZh.toLowerCase().includes(q) ||
          r.nameEn.toLowerCase().includes(q)
      );
    }

    if (state.nzdSort.key !== "default") {
      const k = state.nzdSort.key;
      const dir = state.nzdSort.asc ? 1 : -1;
      rows.sort((a, b) => {
        if (k === "ccy") return a.ccy.localeCompare(b.ccy) * dir;
        const va = a[k] ?? -Infinity;
        const vb = b[k] ?? -Infinity;
        return (va - vb) * dir;
      });
    }

    const rateCls = disc > 0 ? "rate-discounted" : "rate-strong";

    tbody.innerHTML = rows
      .map((r) => {
        const spark = buildSparklineSvg(r.vals7);
        const chgClass =
          r.change7dPct == null ? "badge-neutral" : r.change7dPct >= 0 ? "badge-pos" : "badge-neg";
        const unitTag = r.mult === 100 ? '<span class="unit-tag">每100</span>' : "";
        const isHighlighted =
          (state.chartBase === r.base && state.chartQuote === r.quote) ||
          (state.chartBase === r.quote && state.chartQuote === r.base);

        return `<tr class="${isHighlighted ? "is-highlighted" : ""}" data-ccy="${r.ccy}">
          <td>
            <div class="ccy-cell">
              <span class="ccy-badge ${r.ccy === "HKD" ? "is-nzd" : ""}">${r.ccy}</span>
              <div class="ccy-names">
                <span class="ccy-name-primary">${getCcyLabel(r.ccy)}${unitTag}</span>
                <span class="ccy-name-secondary">${isNzdBase ? `NZD → ${r.ccy}` : `${r.ccy} → NZD`} · ${getCcySecondaryLabel(r.ccy)}</span>
              </div>
            </div>
          </td>
          <td class="mono ${rateCls}">${r.ttOut != null ? formatRate(r.ttOut) : '<span class="rate-na">—</span>'}</td>
          <td class="mono ${rateCls}">${r.ttIn != null ? formatRate(r.ttIn) : '<span class="rate-na">無買入牌價</span>'}</td>
          <td class="mono">${r.ttSpreadPct != null ? `${r.ttSpreadPct.toFixed(2)}%` : '<span class="rate-na">—</span>'}</td>
          <td class="mono">${r.notesOut != null ? formatRate(r.notesOut) : '<span class="rate-na">—</span>'}</td>
          <td class="mono">${r.notesIn != null ? formatRate(r.notesIn) : '<span class="rate-na">—</span>'}</td>
          <td class="mono">${r.marketMid != null ? formatRate(r.marketMid) : '<span class="rate-na">—</span>'}</td>
          <td>
            <div class="sparkline-wrap">
              ${spark}
              <span class="badge mono ${chgClass}">${formatPct(r.change7dPct)}</span>
            </div>
          </td>
          <td>
            <div class="row-actions">
              <button type="button" class="btn btn-sm js-row-chart" data-base="${r.base}" data-quote="${r.quote}">${state.lang === "en" ? "Chart" : "走勢"}</button>
              <button type="button" class="btn btn-sm js-row-conv" data-from="${r.base}" data-to="${r.quote}">${state.lang === "en" ? "Convert" : "換算"}</button>
              <button type="button" class="btn btn-sm js-row-alert" data-base="${r.base}" data-quote="${r.quote}">${state.lang === "en" ? "Alert" : "監察"}</button>
            </div>
          </td>
        </tr>`;
      })
      .join("");
  }

  /* ------------------------------------------------------------------------
     Module 3: 14-Currency Converter with HSBC Forex Club Spread Discount
     ------------------------------------------------------------------------ */
  function renderConverter() {
    const fromCcy = state.convFrom;
    const toCcy = state.convTo;
    const mode = state.convMode;
    const effDiscount = mode === "tt" ? state.discountPct : 0;

    document.getElementById("conv-from-name").textContent = `${getCcyLabel(fromCcy)} · ${getCcySecondaryLabel(fromCcy)}`;
    document.getElementById("conv-to-name").textContent = `${getCcyLabel(toCcy)} · ${getCcySecondaryLabel(toCcy)}`;

    const badge = document.getElementById("fc-current-badge");
    if (mode === "notes") {
      badge.textContent = state.lang === "en" ? "Notes (0% Club Discount)" : "現鈔不適用尊尚折扣";
      badge.className = "badge badge-warn mono";
    } else if (state.discountPct === 0) {
      badge.textContent = state.lang === "en" ? "Standard 0%" : "標準牌價 0%";
      badge.className = "badge badge-neutral mono";
    } else {
      badge.textContent = state.lang === "en" ? `-${state.discountPct}% Spread Off` : `差價減免 -${state.discountPct}%`;
      badge.className = "badge badge-pos mono";
    }

    // Highlight matching preset tier button
    document.querySelectorAll("#fc-tier-buttons .tier-btn").forEach((btn) => {
      btn.classList.toggle("is-active", Number(btn.dataset.discount) === state.discountPct);
    });
    document.getElementById("fc-discount-slider").value = String(state.discountPct);
    document.getElementById("fc-discount-input").value = String(state.discountPct);

    const quote = computePairQuote(fromCcy, toCcy, mode, effDiscount);
    const fromInput = document.getElementById("conv-from-amount");
    const toInput = document.getElementById("conv-to-amount");
    const warnBox = document.getElementById("conv-warning-box");
    const saveBanner = document.getElementById("conv-savings-banner");

    // Customer sells `fromCcy` and buys `toCcy`: execution rate is `quote.sellBaseOut` (1 fromCcy = X toCcy)
    const rate = quote.sellBaseOut;
    const stdRate = quote.stdSellBaseOut;

    if (rate == null) {
      warnBox.hidden = false;
      const fallbackMid = quote.marketMid;
      warnBox.textContent =
        mode === "notes"
          ? `HSBC HK 未有提供 ${fromCcy} → ${toCcy} 之現鈔買賣牌價（例如 MYR 無現鈔報價）。已改以國際市場中間價 ${formatRate(fallbackMid)} 作參考估算。`
          : `HSBC HK 未有提供賣出 ${fromCcy} 之電匯買入牌價（MYR 僅提供電匯賣出）。已改以國際市場中間價 ${formatRate(fallbackMid)} 作參考估算。`;

      if (fallbackMid != null) {
        if (state.convLastEdited === "from") {
          const amt = Math.max(0, Number(fromInput.value) || 0);
          toInput.value = Number((amt * fallbackMid).toFixed(toCcy === "JPY" ? 0 : 2));
        } else {
          const outAmt = Math.max(0, Number(toInput.value) || 0);
          fromInput.value = Number((outAmt / fallbackMid).toFixed(fromCcy === "JPY" ? 0 : 2));
        }
      }
      document.getElementById("conv-effective-rate").textContent = "— (無官方買入牌價)";
      document.getElementById("conv-inverse-rate").textContent = "—";
      document.getElementById("conv-standard-rate").textContent = "—";
      document.getElementById("conv-market-rate").textContent =
        fallbackMid != null ? `1 ${fromCcy} = ${formatRate(fallbackMid)} ${toCcy}` : "—";
      document.getElementById("conv-spread-cost").textContent = "—";
      saveBanner.hidden = true;
      return;
    }

    if (quote.estimatedDiscount) {
      warnBox.hidden = false;
      warnBox.textContent =
        "提示：MYR 官方僅公佈電匯賣出價（無電匯買入價），Forex Club 差價折扣已按國際市場中間價估算半差價減免。";
    } else {
      warnBox.hidden = true;
    }

    let sellAmt = 0;
    let receiveAmt = 0;
    if (state.convLastEdited === "from") {
      sellAmt = Math.max(0, Number(fromInput.value) || 0);
      receiveAmt = sellAmt * rate;
      if (document.activeElement !== toInput) {
        toInput.value = receiveAmt ? Number(receiveAmt.toFixed(toCcy === "JPY" ? 0 : 2)) : 0;
      }
    } else {
      receiveAmt = Math.max(0, Number(toInput.value) || 0);
      sellAmt = rate > 0 ? receiveAmt / rate : 0;
      if (document.activeElement !== fromInput) {
        fromInput.value = sellAmt ? Number(sellAmt.toFixed(fromCcy === "JPY" ? 0 : 2)) : 0;
      }
    }

    document.getElementById("conv-effective-rate").textContent = `1 ${fromCcy} = ${formatRate(rate)} ${toCcy}`;
    document.getElementById("conv-inverse-rate").textContent = `1 ${toCcy} = ${formatRate(1 / rate)} ${fromCcy}`;
    document.getElementById("conv-standard-rate").textContent =
      stdRate != null ? `1 ${fromCcy} = ${formatRate(stdRate)} ${toCcy}` : "—";
    document.getElementById("conv-market-rate").textContent =
      quote.marketMid != null ? `1 ${fromCcy} = ${formatRate(quote.marketMid)} ${toCcy}` : "—";

    if (quote.marketMid != null && quote.marketMid > 0) {
      const diffPct = ((quote.marketMid - rate) / quote.marketMid) * 100;
      document.getElementById("conv-spread-cost").textContent =
        fromCcy === toCcy ? "0.00%" : `${Math.max(0, diffPct).toFixed(2)}%`;
    } else {
      document.getElementById("conv-spread-cost").textContent = "—";
    }

    if (effDiscount > 0 && stdRate != null && sellAmt > 0 && fromCcy !== toCcy) {
      const stdReceive = sellAmt * stdRate;
      const extraTo = receiveAmt - stdReceive;
      const rToHkd = state.latestFromHkd[toCcy] ? 1 / state.latestFromHkd[toCcy] : null;
      const extraHkd = rToHkd ? extraTo * rToHkd : null;
      if (extraTo > 0) {
        saveBanner.hidden = false;
        document.getElementById("conv-saved-amount").textContent =
          toCcy === "HKD" || !extraHkd
            ? `+${formatMoney(extraTo, toCcy)} ${toCcy}`
            : `+${formatMoney(extraTo, toCcy)} ${toCcy} (≈ HK$${formatMoney(extraHkd, "HKD")})`;
      } else {
        saveBanner.hidden = true;
      }
    } else {
      saveBanner.hidden = true;
    }
  }

  /* ------------------------------------------------------------------------
     Module 4: 7 / 30 / 90-Day Interactive Trend Chart (<canvas>)
     ------------------------------------------------------------------------ */
  function renderQuickPairChips() {
    const wrap = document.getElementById("chart-quick-pairs");
    if (!wrap) return;
    wrap.innerHTML = QUICK_CHART_PAIRS.map(([b, q]) => {
      const active = state.chartBase === b && state.chartQuote === q;
      return `<button type="button" class="chip mono ${active ? "is-active" : ""}" data-base="${b}" data-quote="${q}">${b}/${q}</button>`;
    }).join("");
  }

  function updateChartStatsAndHeader() {
    const base = state.chartBase;
    const quote = state.chartQuote;
    const pts = getHistoricalPairSeries(base, quote, state.chartDays);
    const pts90 = getHistoricalPairSeries(base, quote, 90);
    state.chartPointsCache = pts;

    document.getElementById("chart-base-select").value = base;
    document.getElementById("chart-quote-select").value = quote;
    renderQuickPairChips();

    document.getElementById("chart-pair-heading").textContent =
      state.lang === "en"
        ? `1 ${base} (${getCcyLabel(base)}) in ${quote} (${getCcyLabel(quote)})`
        : `1 ${base}（${getCcyLabel(base)}）兌 ${quote}（${getCcyLabel(quote)}）`;

    if (!pts.length) {
      document.getElementById("chart-latest-value").textContent = "—";
      return;
    }

    const latest = pts[pts.length - 1];
    const first = pts[0];
    document.getElementById("chart-latest-value").textContent = `${formatRate(latest.value)} ${quote}`;

    let highPt = pts[0];
    let lowPt = pts[0];
    let sum = 0;
    for (const p of pts) {
      if (p.value > highPt.value) highPt = p;
      if (p.value < lowPt.value) lowPt = p;
      sum += p.value;
    }
    const avg = sum / pts.length;
    const pctChange = first.value ? ((latest.value - first.value) / first.value) * 100 : 0;

    const chgEl = document.getElementById("chart-stat-change");
    chgEl.textContent = formatPct(pctChange);
    chgEl.style.color = pctChange >= 0 ? "var(--positive)" : "var(--negative)";
    document.getElementById("chart-stat-range-dates").textContent = `${first.date.slice(5)} → ${latest.date.slice(5)}`;

    document.getElementById("chart-stat-high").textContent = formatRate(highPt.value);
    document.getElementById("chart-stat-high-date").textContent = highPt.date;

    document.getElementById("chart-stat-low").textContent = formatRate(lowPt.value);
    document.getElementById("chart-stat-low-date").textContent = lowPt.date;

    document.getElementById("chart-stat-avg").textContent = formatRate(avg);

    // 90D percentile evaluation
    if (pts90.length >= 2) {
      let min90 = Infinity;
      let max90 = -Infinity;
      for (const p of pts90) {
        if (p.value < min90) min90 = p.value;
        if (p.value > max90) max90 = p.value;
      }
      const pos = max90 > min90 ? Math.round(((latest.value - min90) / (max90 - min90)) * 100) : 50;
      let zoneText = "";
      if (state.lang === "en") {
        zoneText = pos <= 25 ? `90D Low Zone (${pos}%)` : pos >= 75 ? `90D High Zone (${pos}%)` : `90D Mid Range (${pos}%)`;
      } else {
        zoneText = pos <= 25 ? `近90日低位區 (${pos}%)` : pos >= 75 ? `近90日高位區 (${pos}%)` : `近90日中位區 (${pos}%)`;
      }
      document.getElementById("chart-stat-percentile").textContent = zoneText;
    }
  }

  function drawTrendChart() {
    const canvas = document.getElementById("trend-canvas");
    if (!canvas) return;
    const pts = state.chartPointsCache;
    const rect = canvas.parentElement.getBoundingClientRect();
    if (!rect.width || !rect.height) return;

    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);

    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, rect.width, rect.height);

    if (!pts || pts.length < 2) return;

    const styles = getComputedStyle(document.documentElement);
    const colLine = styles.getPropertyValue("--chart-line").trim();
    const colAreaTop = styles.getPropertyValue("--chart-area-top").trim();
    const colAreaBot = styles.getPropertyValue("--chart-area-bottom").trim();
    const colGrid = styles.getPropertyValue("--chart-grid").trim();
    const colMuted = styles.getPropertyValue("--text-muted").trim();
    const colPrimary = styles.getPropertyValue("--text-primary").trim();
    const colSurface = styles.getPropertyValue("--bg-elevated").trim();
    const colBorder = styles.getPropertyValue("--border-strong").trim();
    const colSell = styles.getPropertyValue("--chart-sell-line").trim();
    const colBuy = styles.getPropertyValue("--chart-buy-line").trim();

    const disc = state.tableApplyFc ? state.discountPct : 0;
    const hsbcPair = computePairQuote(state.chartBase, state.chartQuote, "tt", disc);

    document.getElementById("legend-hsbc-sell").style.display =
      state.chartShowHsbcBand && hsbcPair.buyBaseCost != null ? "inline-flex" : "none";
    document.getElementById("legend-hsbc-buy").style.display =
      state.chartShowHsbcBand && hsbcPair.sellBaseOut != null ? "inline-flex" : "none";

    let minVal = Infinity;
    let maxVal = -Infinity;
    for (const p of pts) {
      if (p.value < minVal) minVal = p.value;
      if (p.value > maxVal) maxVal = p.value;
    }

    if (state.chartShowHsbcBand && state.chartBase !== state.chartQuote) {
      if (hsbcPair.buyBaseCost != null) {
        minVal = Math.min(minVal, hsbcPair.buyBaseCost);
        maxVal = Math.max(maxVal, hsbcPair.buyBaseCost);
      }
      if (hsbcPair.sellBaseOut != null) {
        minVal = Math.min(minVal, hsbcPair.sellBaseOut);
        maxVal = Math.max(maxVal, hsbcPair.sellBaseOut);
      }
    }

    const rawSpan = maxVal - minVal || minVal * 0.01 || 1;
    const yMin = minVal - rawSpan * 0.1;
    const yMax = maxVal + rawSpan * 0.1;
    const ySpan = yMax - yMin;

    const isCompact = rect.width < 460;
    const axisFont = isCompact ? "500 10px 'JetBrains Mono', monospace" : "500 11px 'JetBrains Mono', monospace";
    const gridSteps = rect.height < 210 ? 3 : 4;

    ctx.font = axisFont;
    let maxLabelW = 0;
    for (let i = 0; i <= gridSteps; i++) {
      const val = yMax - (i / gridSteps) * ySpan;
      const w = ctx.measureText(formatRate(val)).width;
      if (w > maxLabelW) maxLabelW = w;
    }

    const padL = Math.ceil(maxLabelW) + 12;
    const padR = isCompact ? 10 : 16;
    const padT = 12;
    const padB = 26;
    const plotW = Math.max(40, rect.width - padL - padR);
    const plotH = Math.max(40, rect.height - padT - padB);
    canvas.dataset.padL = String(padL);
    canvas.dataset.padR = String(padR);

    const xOf = (idx) => padL + (idx / (pts.length - 1)) * plotW;
    const yOf = (val) => padT + (1 - (val - yMin) / ySpan) * plotH;

    // Horizontal gridlines & Y-axis labels
    ctx.font = axisFont;
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    for (let i = 0; i <= gridSteps; i++) {
      const ratio = i / gridSteps;
      const val = yMax - ratio * ySpan;
      const y = padT + ratio * plotH;

      ctx.strokeStyle = colGrid;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(rect.width - padR, y);
      ctx.stroke();

      ctx.fillStyle = colMuted;
      ctx.fillText(formatRate(val), padL - 6, y);
    }

    // X-axis date ticks (adapt dynamically to plot width)
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    const maxTicks = Math.max(2, Math.min(6, Math.floor(plotW / (isCompact ? 64 : 78))));
    const tickCount = Math.min(maxTicks, pts.length);
    for (let i = 0; i < tickCount; i++) {
      const idx = Math.round((i / (tickCount - 1)) * (pts.length - 1));
      const x = xOf(idx);
      ctx.fillStyle = colMuted;
      ctx.fillText(pts[idx].date.slice(5), x, padT + plotH + 7);
    }

    // Optional HSBC TT Buy / Sell reference lines
    if (state.chartShowHsbcBand && state.chartBase !== state.chartQuote) {
      ctx.save();
      ctx.setLineDash([5, 4]);
      ctx.lineWidth = 1.3;
      if (hsbcPair.buyBaseCost != null) {
        const ySell = yOf(hsbcPair.buyBaseCost);
        ctx.strokeStyle = colSell;
        ctx.beginPath();
        ctx.moveTo(padL, ySell);
        ctx.lineTo(rect.width - padR, ySell);
        ctx.stroke();
      }
      if (hsbcPair.sellBaseOut != null) {
        const yBuy = yOf(hsbcPair.sellBaseOut);
        ctx.strokeStyle = colBuy;
        ctx.beginPath();
        ctx.moveTo(padL, yBuy);
        ctx.lineTo(rect.width - padR, yBuy);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Area fill under historical line
    const grad = ctx.createLinearGradient(0, padT, 0, padT + plotH);
    grad.addColorStop(0, colAreaTop);
    grad.addColorStop(1, colAreaBot);

    ctx.beginPath();
    pts.forEach((p, idx) => {
      const x = xOf(idx);
      const y = yOf(p.value);
      if (idx === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.lineTo(xOf(pts.length - 1), padT + plotH);
    ctx.lineTo(xOf(0), padT + plotH);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();

    // Historical line
    ctx.beginPath();
    pts.forEach((p, idx) => {
      const x = xOf(idx);
      const y = yOf(p.value);
      if (idx === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.strokeStyle = colLine;
    ctx.lineWidth = 2.2;
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.stroke();

    // Hover crosshair & tooltip
    const hoverReadout = document.getElementById("chart-hover-readout");
    if (state.chartHoverIndex != null && pts[state.chartHoverIndex]) {
      const idx = state.chartHoverIndex;
      const pt = pts[idx];
      const hx = xOf(idx);
      const hy = yOf(pt.value);

      ctx.save();
      ctx.strokeStyle = colBorder;
      ctx.setLineDash([3, 3]);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(hx, padT);
      ctx.lineTo(hx, padT + plotH);
      ctx.stroke();
      ctx.restore();

      ctx.beginPath();
      ctx.arc(hx, hy, 4.5, 0, Math.PI * 2);
      ctx.fillStyle = colLine;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = colSurface;
      ctx.stroke();

      const vsStart = ((pt.value - pts[0].value) / pts[0].value) * 100;
      const label = `${pt.date} · ${formatRate(pt.value)} ${state.chartQuote} (${formatPct(vsStart)})`;
      if (hoverReadout) hoverReadout.textContent = label;

      // Floating pill on canvas
      ctx.font = "600 11.5px 'JetBrains Mono', monospace";
      const tw = ctx.measureText(label).width + 16;
      const th = 24;
      let tx = hx - tw / 2;
      tx = clamp(tx, padL + 2, rect.width - padR - tw - 2);
      const ty = hy > padT + 38 ? hy - 32 : hy + 10;

      ctx.fillStyle = colSurface;
      ctx.strokeStyle = colBorder;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(tx, ty, tw, th, 5);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = colPrimary;
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(label, tx + 8, ty + th / 2);
    } else if (hoverReadout) {
      hoverReadout.textContent =
        state.lang === "en"
          ? "Hover or touch chart to inspect daily closing rate"
          : "移動滑鼠或輕觸圖表查看每日收市價與升跌幅";
    }
  }

  /* ------------------------------------------------------------------------
     Module 5: Target Rate Alert & Price Watchlist
     ------------------------------------------------------------------------ */
  function getDefaultSampleAlerts() {
    const nzdPair = computePairQuote("NZD", "HKD", "tt", 0);
    const jpyPair = computePairQuote("JPY", "HKD", "tt", 0);
    const nzdUsd = computePairQuote("NZD", "USD", "tt", 0);

    return [
      {
        id: "sample-nzd-hkd",
        base: "NZD",
        quote: "HKD",
        rateType: "tt_buy_base",
        condition: "lte",
        target: Number(((nzdPair.buyBaseCost || 4.27) * 0.995).toFixed(4)),
        note: "低位買入紐元儲備",
        createdAt: new Date().toISOString(),
        notified: false,
      },
      {
        id: "sample-jpy-hkd",
        base: "JPY",
        quote: "HKD",
        rateType: "tt_buy_base",
        condition: "lte",
        target: Number(((jpyPair.buyBaseCost || 0.049) * 0.995).toFixed(5)),
        note: "日本旅遊電匯唱 Yen",
        createdAt: new Date().toISOString(),
        notified: false,
      },
      {
        id: "sample-nzd-usd",
        base: "NZD",
        quote: "USD",
        rateType: "tt_sell_base",
        condition: "gte",
        target: Number(((nzdUsd.sellBaseOut || 0.528) * 1.005).toFixed(5)),
        note: "NZD 交叉轉出 USD 目標",
        createdAt: new Date().toISOString(),
        notified: false,
      },
    ];
  }

  function loadAlertsFromStorage() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.alerts);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          state.alerts = parsed;
          return;
        }
      }
    } catch {
      // ignore corrupted storage
    }
    state.alerts = getDefaultSampleAlerts();
    saveAlertsToStorage();
  }

  function saveAlertsToStorage() {
    try {
      localStorage.setItem(STORAGE_KEYS.alerts, JSON.stringify(state.alerts));
    } catch {
      // ignore quota errors
    }
  }

  function getMonitoredRateValue(base, quote, rateType) {
    if (rateType === "tt_buy_base") {
      return computePairQuote(base, quote, "tt", 0).buyBaseCost;
    }
    if (rateType === "tt_sell_base") {
      return computePairQuote(base, quote, "tt", 0).sellBaseOut;
    }
    if (rateType === "fc_buy_base") {
      return computePairQuote(base, quote, "tt", state.discountPct).buyBaseCost;
    }
    if (rateType === "fc_sell_base") {
      return computePairQuote(base, quote, "tt", state.discountPct).sellBaseOut;
    }
    if (rateType === "notes_buy_base") {
      return computePairQuote(base, quote, "notes", 0).buyBaseCost;
    }
    return computePairQuote(base, quote, "tt", 0).marketMid;
  }

  function getRateTypeLabel(rateType) {
    const labelsZh = {
      tt_buy_base: "HSBC 電匯賣出 (買入成本)",
      tt_sell_base: "HSBC 電匯買入 (賣出實得)",
      fc_buy_base: `Forex Club -${state.discountPct}% 買入成本`,
      fc_sell_base: `Forex Club -${state.discountPct}% 賣出實得`,
      notes_buy_base: "HSBC 現鈔賣出 (買入成本)",
      market_mid: "國際市場中間價",
    };
    const labelsEn = {
      tt_buy_base: "HSBC TT Sell (Buy Cost)",
      tt_sell_base: "HSBC TT Buy (Sell Proceeds)",
      fc_buy_base: `Forex Club -${state.discountPct}% Buy Cost`,
      fc_sell_base: `Forex Club -${state.discountPct}% Sell Out`,
      notes_buy_base: "HSBC Notes Sell",
      market_mid: "Market Mid",
    };
    return (state.lang === "en" ? labelsEn : labelsZh)[rateType] || rateType;
  }

  function playAlertChime() {
    if (!state.soundEnabled) return;
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(880, ctx.currentTime);
      osc.frequency.setValueAtTime(1174.66, ctx.currentTime + 0.11);
      gain.gain.setValueAtTime(0.08, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.36);
    } catch {
      // AudioContext blocked prior to user gesture
    }
  }

  function evaluateAndRenderAlerts(allowNotify = false) {
    const container = document.getElementById("alerts-list-container");
    if (!container) return;

    let newlyTriggered = 0;

    for (const alert of state.alerts) {
      const current = getMonitoredRateValue(alert.base, alert.quote, alert.rateType);
      alert.currentVal = current;
      if (current != null) {
        const hit =
          alert.condition === "lte" ? current <= alert.target : current >= alert.target;
        if (hit && !alert.notified && allowNotify) {
          newlyTriggered++;
          alert.notified = true;
          sendSystemNotification(
            `HSBC 匯率到價提醒：${alert.base}/${alert.quote}`,
            `現價 ${formatRate(current)} 已達目標 ${alert.condition === "lte" ? "≤" : "≥"} ${formatRate(alert.target)}`
          );
        }
        if (!hit) {
          alert.notified = false;
        }
        alert.isTriggered = hit;
      } else {
        alert.isTriggered = false;
      }
    }

    if (newlyTriggered > 0) {
      playAlertChime();
      saveAlertsToStorage();
      showToast(
        state.lang === "en"
          ? `${newlyTriggered} price target(s) reached!`
          : `有 ${newlyTriggered} 項匯率目標已到價！`,
        "success"
      );
    }

    updateAlertFormPreview();

    if (!state.alerts.length) {
      container.innerHTML = `<div class="empty-state">${
        state.lang === "en"
          ? "No price alerts configured yet. Use the form on the left to add a target rate."
          : "目前尚未設定任何到價監察，可於左側表單新增目標匯率或點擊「載入常用範例」。"
      }</div>`;
      return;
    }

    container.innerHTML = state.alerts
      .map((a) => {
        const cur = a.currentVal;
        const diffPct = cur != null && a.target ? ((cur - a.target) / a.target) * 100 : null;
        const condSym = a.condition === "lte" ? "≤" : "≥";
        const statusBadge = a.isTriggered
          ? `<span class="badge badge-pos">${state.lang === "en" ? "Triggered" : "已到價"}</span>`
          : `<span class="badge badge-neutral">${state.lang === "en" ? "Watching" : "監察中"}</span>`;

        return `<div class="alert-item ${a.isTriggered ? "is-triggered" : ""}" data-id="${a.id}">
          <div class="alert-info">
            <div class="alert-pair-line">
              <span class="mono">${a.base} / ${a.quote}</span>
              ${statusBadge}
            </div>
            <div class="alert-meta-line">
              ${getRateTypeLabel(a.rateType)}${a.note ? ` · <strong>${escapeHtml(a.note)}</strong>` : ""}
            </div>
          </div>

          <div class="alert-metrics">
            <div class="alert-num-col">
              <span class="alert-num-label">${state.lang === "en" ? "Current" : "現時匯率"}</span>
              <span class="alert-num-val mono">${cur != null ? formatRate(cur) : "—"}</span>
            </div>
            <div class="alert-num-col">
              <span class="alert-num-label">${state.lang === "en" ? "Target" : "目標條件"}</span>
              <span class="alert-num-val mono">${condSym} ${formatRate(a.target)}</span>
            </div>
            <div class="alert-num-col">
              <span class="alert-num-label">${state.lang === "en" ? "Distance" : "距離目標"}</span>
              <span class="alert-num-val mono">${a.isTriggered ? "0.00%" : formatPct(diffPct)}</span>
            </div>
            <div class="row-actions">
              <button type="button" class="btn btn-sm js-alert-chart" data-base="${a.base}" data-quote="${a.quote}">${state.lang === "en" ? "Chart" : "走勢"}</button>
              <button type="button" class="btn btn-sm js-alert-delete" data-id="${a.id}" aria-label="刪除監察">✕</button>
            </div>
          </div>
        </div>`;
      })
      .join("");
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function updateAlertFormPreview() {
    const base = document.getElementById("alert-base-ccy")?.value || "NZD";
    const quote = document.getElementById("alert-quote-ccy")?.value || "HKD";
    const rateType = document.getElementById("alert-rate-type")?.value || "tt_buy_base";
    const val = getMonitoredRateValue(base, quote, rateType);
    const previewEl = document.getElementById("alert-current-preview");
    if (previewEl) {
      previewEl.textContent =
        state.lang === "en" ? `Current: ${formatRate(val)}` : `現價：${formatRate(val)}`;
    }
    return val;
  }

  function prefillAlertForm(base, quote) {
    if (base === quote) {
      quote = base === "HKD" ? "NZD" : "HKD";
    }
    const baseSel = document.getElementById("alert-base-ccy");
    const quoteSel = document.getElementById("alert-quote-ccy");
    if (baseSel) baseSel.value = base;
    if (quoteSel) quoteSel.value = quote;
    const cur = updateAlertFormPreview();
    const targetInput = document.getElementById("alert-target-input");
    if (targetInput && cur != null) {
      targetInput.value = Number((cur * 0.995).toFixed(6));
    }
    document.getElementById("section-alerts")?.scrollIntoView({ behavior: "smooth" });
  }

  /* ------------------------------------------------------------------------
     Master Render & Event Wiring
     ------------------------------------------------------------------------ */
  function renderAll(allowNotify = false) {
    if (!state.data) return;
    evaluateAndRenderAlerts(allowNotify);
    renderHeaderAndKpis();
    renderConverter();
    updateChartStatsAndHeader();
    drawTrendChart();
    renderHkdTable();
    renderNzdCrossTable();

    document.getElementById("section-hkd-table").hidden = state.tableView === "nzd";
    document.getElementById("section-nzd-table").hidden = state.tableView === "hkd";
  }

  function setDiscountPct(val) {
    state.discountPct = clamp(Math.round(Number(val) || 0), 0, 100);
    localStorage.setItem(STORAGE_KEYS.discount, String(state.discountPct));
    renderAll(false);
  }

  function selectChartPair(base, quote) {
    if (base === quote) {
      quote = base === "HKD" ? "NZD" : "HKD";
    }
    state.chartBase = base;
    state.chartQuote = quote;
    state.chartHoverIndex = null;
    updateChartStatsAndHeader();
    drawTrendChart();
    renderHkdTable();
    renderNzdCrossTable();
  }

  function wireEvents() {
    // Live Refresh
    document.getElementById("btn-live-refresh")?.addEventListener("click", () => {
      refreshLiveFromOfficialApis(false);
    });

    // 60s Auto Poll
    document.getElementById("btn-auto-poll")?.addEventListener("click", (e) => {
      const btn = e.currentTarget;
      const dict = I18N[state.lang];
      if (state.autoPollTimer) {
        clearInterval(state.autoPollTimer);
        state.autoPollTimer = null;
        btn.classList.remove("btn-active");
        btn.setAttribute("aria-pressed", "false");
        btn.textContent = dict.btnAutoPollOff;
      } else {
        refreshLiveFromOfficialApis(true);
        state.autoPollTimer = setInterval(() => refreshLiveFromOfficialApis(true), 60000);
        btn.classList.add("btn-active");
        btn.setAttribute("aria-pressed", "true");
        btn.textContent = dict.btnAutoPollOn;
        showToast(
          state.lang === "en"
            ? "Auto-watch enabled: polling official HSBC HK API every 60s"
            : "已開啟 60 秒自動監察：每分鐘自動向 HSBC HK 檢查最新牌價及到價條件",
          "success"
        );
      }
    });

    // Theme & Language Toggles
    document.getElementById("btn-theme-toggle")?.addEventListener("click", () => {
      state.theme = state.theme === "dark" ? "light" : "dark";
      applyTheme();
    });

    document.getElementById("btn-lang-toggle")?.addEventListener("click", () => {
      state.lang = state.lang === "zh" ? "en" : "zh";
      applyLanguage();
    });

    // KPI Card clicks
    document.getElementById("kpi-usd-hkd")?.addEventListener("click", () => selectChartPair("USD", "HKD"));
    document.getElementById("kpi-nzd-hkd")?.addEventListener("click", () => selectChartPair("NZD", "HKD"));
    document.getElementById("kpi-nzd-usd")?.addEventListener("click", () => selectChartPair("NZD", "USD"));
    document.getElementById("kpi-alerts-card")?.addEventListener("click", () => {
      document.getElementById("section-alerts")?.scrollIntoView({ behavior: "smooth" });
    });

    // Chart Period Buttons (7 / 30 / 90)
    document.querySelectorAll("[data-days]").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("[data-days]").forEach((b) => b.classList.remove("is-active"));
        btn.classList.add("is-active");
        state.chartDays = Number(btn.dataset.days);
        state.chartHoverIndex = null;
        updateChartStatsAndHeader();
        drawTrendChart();
      });
    });

    // Chart Quick Pair Chips
    document.getElementById("chart-quick-pairs")?.addEventListener("click", (e) => {
      const chip = e.target.closest("[data-base]");
      if (!chip) return;
      selectChartPair(chip.dataset.base, chip.dataset.quote);
    });

    // Chart Base / Quote selects & Invert
    document.getElementById("chart-base-select")?.addEventListener("change", (e) => {
      selectChartPair(e.target.value, state.chartQuote);
    });
    document.getElementById("chart-quote-select")?.addEventListener("change", (e) => {
      selectChartPair(state.chartBase, e.target.value);
    });
    document.getElementById("btn-chart-invert")?.addEventListener("click", () => {
      selectChartPair(state.chartQuote, state.chartBase);
    });
    document.getElementById("btn-toggle-hsbc-band")?.addEventListener("click", (e) => {
      const btn = e.currentTarget;
      state.chartShowHsbcBand = !state.chartShowHsbcBand;
      btn.classList.toggle("btn-active", state.chartShowHsbcBand);
      btn.setAttribute("aria-pressed", String(state.chartShowHsbcBand));
      drawTrendChart();
    });
    document.getElementById("btn-chart-to-alert")?.addEventListener("click", () => {
      prefillAlertForm(state.chartBase, state.chartQuote);
    });

    // Canvas Pointer Hover / Touch Crosshair
    const canvas = document.getElementById("trend-canvas");
    if (canvas) {
      const handlePointer = (clientX) => {
        const pts = state.chartPointsCache;
        if (!pts.length) return;
        const rect = canvas.getBoundingClientRect();
        const padL = Number(canvas.dataset.padL || 58);
        const padR = Number(canvas.dataset.padR || 12);
        const plotW = Math.max(40, rect.width - padL - padR);
        const relX = clamp(clientX - rect.left - padL, 0, plotW);
        const idx = Math.round((relX / plotW) * (pts.length - 1));
        if (state.chartHoverIndex !== idx) {
          state.chartHoverIndex = idx;
          drawTrendChart();
        }
      };
      canvas.addEventListener("mousemove", (e) => handlePointer(e.clientX));
      canvas.addEventListener(
        "touchmove",
        (e) => {
          if (e.touches.length) handlePointer(e.touches[0].clientX);
        },
        { passive: true }
      );
      canvas.addEventListener("mouseleave", () => {
        state.chartHoverIndex = null;
        drawTrendChart();
      });
    }
    window.addEventListener("resize", () => drawTrendChart());

    // Converter Channel TT / Notes
    document.querySelectorAll("[data-mode]").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("[data-mode]").forEach((b) => b.classList.remove("is-active"));
        btn.classList.add("is-active");
        state.convMode = btn.dataset.mode;
        renderConverter();
      });
    });

    // Forex Club Tier Buttons, Slider & Input
    document.getElementById("fc-tier-buttons")?.addEventListener("click", (e) => {
      const btn = e.target.closest(".tier-btn");
      if (!btn) return;
      setDiscountPct(Number(btn.dataset.discount));
    });
    document.getElementById("fc-discount-slider")?.addEventListener("input", (e) => {
      setDiscountPct(Number(e.target.value));
    });
    document.getElementById("fc-discount-input")?.addEventListener("input", (e) => {
      setDiscountPct(Number(e.target.value));
    });

    // Converter Currencies & Bidirectional Amounts
    document.getElementById("conv-from-ccy")?.addEventListener("change", (e) => {
      state.convFrom = e.target.value;
      renderConverter();
    });
    document.getElementById("conv-to-ccy")?.addEventListener("change", (e) => {
      state.convTo = e.target.value;
      renderConverter();
    });
    document.getElementById("conv-from-amount")?.addEventListener("input", () => {
      state.convLastEdited = "from";
      renderConverter();
    });
    document.getElementById("conv-to-amount")?.addEventListener("input", () => {
      state.convLastEdited = "to";
      renderConverter();
    });
    document.getElementById("btn-conv-swap")?.addEventListener("click", () => {
      const tmp = state.convFrom;
      state.convFrom = state.convTo;
      state.convTo = tmp;
      document.getElementById("conv-from-ccy").value = state.convFrom;
      document.getElementById("conv-to-ccy").value = state.convTo;
      state.convLastEdited = "from";
      renderConverter();
    });
    document.getElementById("conv-quick-amounts")?.addEventListener("click", (e) => {
      const chip = e.target.closest("[data-amt]");
      if (!chip) return;
      document.getElementById("conv-from-amount").value = chip.dataset.amt;
      state.convLastEdited = "from";
      renderConverter();
    });
    document.getElementById("btn-conv-view-chart")?.addEventListener("click", () => {
      selectChartPair(state.convFrom, state.convTo);
      document.getElementById("section-chart")?.scrollIntoView({ behavior: "smooth" });
    });
    document.getElementById("btn-conv-add-alert")?.addEventListener("click", () => {
      prefillAlertForm(state.convFrom, state.convTo);
    });

    // Table Controls: View Mode, Search, Unit Mode, Forex Club Sync, Sorting
    document.querySelectorAll("[data-view]").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("[data-view]").forEach((b) => b.classList.remove("is-active"));
        btn.classList.add("is-active");
        state.tableView = btn.dataset.view;
        document.getElementById("section-hkd-table").hidden = state.tableView === "nzd";
        document.getElementById("section-nzd-table").hidden = state.tableView === "hkd";
      });
    });

    document.getElementById("table-search-input")?.addEventListener("input", (e) => {
      state.searchQuery = e.target.value;
      renderHkdTable();
      renderNzdCrossTable();
    });

    document.querySelectorAll("[data-unit]").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("[data-unit]").forEach((b) => b.classList.remove("is-active"));
        btn.classList.add("is-active");
        state.unitMode = Number(btn.dataset.unit);
        renderHkdTable();
        renderNzdCrossTable();
      });
    });

    document.getElementById("btn-apply-fc-tables")?.addEventListener("click", (e) => {
      state.tableApplyFc = !state.tableApplyFc;
      const btn = e.currentTarget;
      btn.setAttribute("aria-pressed", String(state.tableApplyFc));
      document.getElementById("lbl-table-fc-sync").textContent = state.tableApplyFc
        ? "表格同步 Forex Club 折扣：開"
        : "表格同步 Forex Club 折扣：關";
      renderAll(false);
    });

    document.querySelectorAll("[data-dir]").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("[data-dir]").forEach((b) => b.classList.remove("is-active"));
        btn.classList.add("is-active");
        state.nzdDirection = btn.dataset.dir;
        renderNzdCrossTable();
      });
    });

    document.querySelectorAll("th.sortable").forEach((th) => {
      th.addEventListener("click", () => {
        const tbl = th.dataset.table;
        const key = th.dataset.sort;
        const sortObj = tbl === "hkd" ? state.hkdSort : state.nzdSort;
        if (sortObj.key === key) {
          sortObj.asc = !sortObj.asc;
        } else {
          sortObj.key = key;
          sortObj.asc = key === "ccy";
        }
        if (tbl === "hkd") renderHkdTable();
        else renderNzdCrossTable();
      });
    });

    // Delegated Row Actions in HKD & NZD Tables
    const handleTableAction = (e) => {
      const chartBtn = e.target.closest(".js-row-chart");
      if (chartBtn) {
        selectChartPair(chartBtn.dataset.base, chartBtn.dataset.quote);
        document.getElementById("section-chart")?.scrollIntoView({ behavior: "smooth" });
        return;
      }
      const convBtn = e.target.closest(".js-row-conv");
      if (convBtn) {
        state.convFrom = convBtn.dataset.from;
        state.convTo = convBtn.dataset.to;
        document.getElementById("conv-from-ccy").value = state.convFrom;
        document.getElementById("conv-to-ccy").value = state.convTo;
        state.convLastEdited = "from";
        renderConverter();
        document.getElementById("section-converter")?.scrollIntoView({ behavior: "smooth" });
        return;
      }
      const alertBtn = e.target.closest(".js-row-alert");
      if (alertBtn) {
        prefillAlertForm(alertBtn.dataset.base, alertBtn.dataset.quote);
      }
    };
    document.getElementById("hkd-table-body")?.addEventListener("click", handleTableAction);
    document.getElementById("nzd-table-body")?.addEventListener("click", handleTableAction);

    // Target Price Alert Form & Controls
    ["alert-base-ccy", "alert-quote-ccy", "alert-rate-type"].forEach((id) => {
      document.getElementById(id)?.addEventListener("change", () => updateAlertFormPreview());
    });

    document.getElementById("btn-alert-swap")?.addEventListener("click", () => {
      const b = document.getElementById("alert-base-ccy");
      const q = document.getElementById("alert-quote-ccy");
      const tmp = b.value;
      b.value = q.value;
      q.value = tmp;
      updateAlertFormPreview();
    });

    document.getElementById("alert-preset-btns")?.addEventListener("click", (e) => {
      const chip = e.target.closest(".chip");
      if (!chip) return;
      const base = document.getElementById("alert-base-ccy").value;
      const quote = document.getElementById("alert-quote-ccy").value;
      const cur = updateAlertFormPreview();
      const input = document.getElementById("alert-target-input");
      if (chip.dataset.offset !== undefined && cur != null) {
        const off = Number(chip.dataset.offset);
        input.value = Number((cur * (1 + off)).toFixed(6));
        document.getElementById("alert-condition").value = off <= 0 ? "lte" : "gte";
      } else if (chip.dataset.special) {
        const pts30 = getHistoricalPairSeries(base, quote, 30);
        if (pts30.length) {
          const vals = pts30.map((p) => p.value);
          const v = chip.dataset.special === "low30" ? Math.min(...vals) : Math.max(...vals);
          input.value = Number(v.toFixed(6));
          document.getElementById("alert-condition").value =
            chip.dataset.special === "low30" ? "lte" : "gte";
        }
      }
    });

    document.getElementById("alert-create-form")?.addEventListener("submit", (e) => {
      e.preventDefault();
      const base = document.getElementById("alert-base-ccy").value;
      const quote = document.getElementById("alert-quote-ccy").value;
      if (base === quote) {
        showToast("基準貨幣與報價貨幣不能相同");
        return;
      }
      const rateType = document.getElementById("alert-rate-type").value;
      const condition = document.getElementById("alert-condition").value;
      const target = Number(document.getElementById("alert-target-input").value);
      const note = document.getElementById("alert-note-input").value.trim();

      if (!Number.isFinite(target) || target <= 0) {
        showToast("請輸入大於 0 的有效目標匯率");
        return;
      }

      state.alerts.unshift({
        id: `al-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        base,
        quote,
        rateType,
        condition,
        target,
        note,
        createdAt: new Date().toISOString(),
        notified: false,
      });
      saveAlertsToStorage();
      document.getElementById("alert-note-input").value = "";
      evaluateAndRenderAlerts(false);
      renderHeaderAndKpis();
      showToast(`已新增 ${base}/${quote} 到價監察`, "success");
    });

    document.getElementById("alerts-list-container")?.addEventListener("click", (e) => {
      const del = e.target.closest(".js-alert-delete");
      if (del) {
        state.alerts = state.alerts.filter((a) => a.id !== del.dataset.id);
        saveAlertsToStorage();
        evaluateAndRenderAlerts(false);
        renderHeaderAndKpis();
        return;
      }
      const ch = e.target.closest(".js-alert-chart");
      if (ch) {
        selectChartPair(ch.dataset.base, ch.dataset.quote);
        document.getElementById("section-chart")?.scrollIntoView({ behavior: "smooth" });
      }
    });

    document.getElementById("btn-reset-sample-alerts")?.addEventListener("click", () => {
      state.alerts = getDefaultSampleAlerts();
      saveAlertsToStorage();
      evaluateAndRenderAlerts(false);
      renderHeaderAndKpis();
      showToast("已載入常用匯率到價監察範例", "success");
    });

    document.getElementById("btn-toggle-sound")?.addEventListener("click", (e) => {
      state.soundEnabled = !state.soundEnabled;
      localStorage.setItem(STORAGE_KEYS.sound, String(state.soundEnabled));
      const btn = e.currentTarget;
      btn.classList.toggle("btn-active", state.soundEnabled);
      btn.setAttribute("aria-pressed", String(state.soundEnabled));
      document.getElementById("lbl-sound-toggle").textContent = state.soundEnabled
        ? "到價提示音：開"
        : "到價提示音：關";
      if (state.soundEnabled) playAlertChime();
    });

    document.getElementById("btn-enable-notify")?.addEventListener("click", async () => {
      if (!("Notification" in window)) {
        if (isIosDevice() && !isStandalonePwa()) {
          showToast(
            "iPhone 啟用通知步驟：請喺 Safari 撳底部「分享 (⎋)」→「加入主畫面」，再由主畫面圖示打開 App，就可以啟用到價通知！",
            "info"
          );
        } else {
          showToast("此瀏覽器暫不支援系統通知（建議使用 Safari 主畫面 App 或 Chrome / Edge）");
        }
        return;
      }

      if (Notification.permission === "granted") {
        await sendSystemNotification("HSBC 匯率監察空間", "系統到價通知運作正常！");
        showToast("已發送測試通知", "success");
        return;
      }

      try {
        const perm = await Notification.requestPermission();
        updateNotifyButtonState();
        if (perm === "granted") {
          await sendSystemNotification("HSBC 匯率監察空間", "已成功啟用到價通知！");
          showToast("已啟用系統到價通知", "success");
        } else if (perm === "denied") {
          showToast("通知權限已被封鎖，請喺手機／瀏覽器設定重新開啟通知權限");
        }
      } catch (err) {
        showToast(`未能啟用通知：${err.message}`);
      }
    });
  }

  function isIosDevice() {
    const ua = navigator.userAgent || "";
    return /iP(hone|ad|od)/i.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  }

  function isStandalonePwa() {
    return (
      window.matchMedia?.("(display-mode: standalone)")?.matches ||
      window.navigator.standalone === true
    );
  }

  async function registerServiceWorker() {
    if (!("serviceWorker" in navigator)) return null;
    try {
      return await navigator.serviceWorker.register("./sw.js", { scope: "./" });
    } catch {
      return null;
    }
  }

  async function sendSystemNotification(title, body) {
    if (!("Notification" in window) || Notification.permission !== "granted") return;
    const options = {
      body,
      icon: "./favicon.svg",
      badge: "./favicon.svg",
      tag: "hsbc-fx-alert",
    };
    try {
      if ("serviceWorker" in navigator) {
        const reg = await navigator.serviceWorker.ready;
        if (reg && typeof reg.showNotification === "function") {
          await reg.showNotification(title, options);
          return;
        }
      }
      new Notification(title, options);
    } catch {
      // ignore notification constructor restriction
    }
  }

  function updateNotifyButtonState() {
    const lbl = document.getElementById("lbl-notify-perm");
    const btn = document.getElementById("btn-enable-notify");
    if (!lbl || !btn) return;

    if (!("Notification" in window)) {
      if (isIosDevice() && !isStandalonePwa()) {
        lbl.textContent = "iPhone 啟用通知（需加入主畫面）";
      } else {
        lbl.textContent = "此瀏覽器不支援通知";
      }
      return;
    }

    if (Notification.permission === "granted") {
      lbl.textContent = "通知已啟用（按此測試）";
      btn.classList.add("btn-active");
    } else if (Notification.permission === "denied") {
      lbl.textContent = "瀏覽器通知：已封鎖";
    }
  }

  /* ------------------------------------------------------------------------
     Bootstrap
     ------------------------------------------------------------------------ */
  async function init() {
    window.hsbcFxRefreshSilent = () => refreshLiveFromOfficialApis(true);
    applyTheme();
    registerServiceWorker();
    updateNotifyButtonState();
    wireEvents();

    try {
      await loadInitialSnapshot();
      populateCurrencyDropdowns();
      document.getElementById("conv-from-ccy").value = state.convFrom;
      document.getElementById("conv-to-ccy").value = state.convTo;
      document.getElementById("alert-base-ccy").value = "NZD";
      document.getElementById("alert-quote-ccy").value = "HKD";
      loadAlertsFromStorage();
      applyLanguage();
      // Prefill alert target input with sensible initial value
      const cur = updateAlertFormPreview();
      if (cur != null) {
        document.getElementById("alert-target-input").value = Number((cur * 0.995).toFixed(5));
      }
      // Also quietly attempt a fresh live pull in background on startup
      refreshLiveFromOfficialApis(true);
    } catch (err) {
      showToast(`載入初始數據失敗：${err.message}`);
    }
  }

  document.addEventListener("DOMContentLoaded", init);
})();
