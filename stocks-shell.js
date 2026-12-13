/* ==========================================================================
   Workspace Tab Switcher & Live HKEX / US Stock Monitor Engine
   ========================================================================== */
(() => {
  "use strict";

  const CUSTOM_STOCKS_KEY = "hsbc_workspace_custom_stocks_v2";
  const STOCK_TARGETS_KEY = "hsbc_workspace_stock_targets_v2";

  const state = {
    activeTab: "fx",
    data: null,
    indices: [],
    stocks: [],
    bySymbol: {},
    customStocks: [], // user-added { symbol, market, nameZh, ccy }
    targets: {}, // symbol -> number
    marketFilter: "ALL", // 'ALL' | 'HKEX' | 'US'
    searchQuery: "",
    activeSymbol: "0005.HK",
    chartRange: "3M", // '1M' | '3M' | '6M' | '1Y'
    hoverIndex: null,
    chartPoints: [],
  };

  function loadLocalPrefs() {
    try {
      const cRaw = localStorage.getItem(CUSTOM_STOCKS_KEY);
      if (cRaw) {
        const parsed = JSON.parse(cRaw);
        if (Array.isArray(parsed)) {
          state.customStocks = parsed.filter((s) => s.market === "HKEX" || s.market === "US");
        }
      }
      const tRaw = localStorage.getItem(STOCK_TARGETS_KEY);
      if (tRaw) {
        const parsedT = JSON.parse(tRaw);
        if (parsedT && typeof parsedT === "object") state.targets = parsedT;
      } else {
        // Sensible starter targets for HKEX & US flagship names
        state.targets = {
          "0005.HK": 120.0,
          "0700.HK": 400.0,
          "NVDA": 125.0,
          "AAPL": 215.0,
        };
      }
    } catch {
      // ignore storage errors
    }
  }

  function saveLocalPrefs() {
    try {
      localStorage.setItem(CUSTOM_STOCKS_KEY, JSON.stringify(state.customStocks));
      localStorage.setItem(STOCK_TARGETS_KEY, JSON.stringify(state.targets));
    } catch {
      // ignore storage errors
    }
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function formatNum(val, decimals = 2) {
    if (val == null || !Number.isFinite(Number(val))) return "—";
    return Number(val).toLocaleString("en-US", {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    });
  }

  function formatPct(val) {
    if (val == null || !Number.isFinite(Number(val))) return "—";
    const n = Number(val);
    return `${n > 0 ? "+" : ""}${n.toFixed(2)}%`;
  }

  function formatVolume(v) {
    if (!v || !Number.isFinite(v)) return "—";
    if (v >= 1e9) return `${(v / 1e9).toFixed(2)}B`;
    if (v >= 1e6) return `${(v / 1e6).toFixed(2)}M`;
    if (v >= 1e3) return `${(v / 1e3).toFixed(1)}K`;
    return String(v);
  }

  function normalizeTicker(raw) {
    const clean = String(raw || "").trim().toUpperCase();
    if (!clean) return { symbol: "", market: "US", ccy: "USD" };
    // Auto-pad 1-4 digit HKEX stock codes like "5" or "0700" -> "0005.HK" / "0700.HK"
    if (/^\d{1,5}$/.test(clean)) {
      const padded = clean.padStart(4, "0");
      return { symbol: `${padded}.HK`, market: "HKEX", ccy: "HKD" };
    }
    if (clean.endsWith(".HK")) {
      return { symbol: clean, market: "HKEX", ccy: "HKD" };
    }
    return { symbol: clean, market: "US", ccy: "USD" };
  }

  function buildSparkline(series) {
    if (!series || series.length < 2) return '<span class="rate-na">—</span>';
    const slice = series.slice(-22);
    const vals = slice.map((p) => p.c);
    const w = 66;
    const h = 22;
    const pad = 2;
    const min = Math.min(...vals);
    const max = Math.max(...vals);
    const span = max - min || 1;
    const pts = vals.map((v, i) => {
      const x = pad + (i / (vals.length - 1)) * (w - pad * 2);
      const y = h - pad - ((v - min) / span) * (h - pad * 2);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    });
    const up = vals[vals.length - 1] >= vals[0];
    const stroke = up ? "var(--positive)" : "var(--negative)";
    return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" aria-hidden="true">
      <polyline fill="none" stroke="${stroke}" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" points="${pts.join(" ")}" />
    </svg>`;
  }

  function switchWorkspaceTab(tabName) {
    state.activeTab = tabName === "stocks" ? "stocks" : "fx";
    const fxPane = document.getElementById("tab-panel-fx");
    const stockPane = document.getElementById("tab-panel-stocks");

    if (fxPane) fxPane.hidden = state.activeTab !== "fx";
    if (stockPane) stockPane.hidden = state.activeTab !== "stocks";

    document.querySelectorAll(".workspace-tab").forEach((btn) => {
      const isMatch = btn.dataset.workspaceTab === state.activeTab;
      btn.classList.toggle("is-active", isMatch);
      btn.setAttribute("aria-selected", String(isMatch));
    });

    // Redraw whichever chart canvas is now visible
    requestAnimationFrame(() => {
      if (state.activeTab === "stocks") {
        drawStockChart();
      } else {
        window.dispatchEvent(new Event("resize"));
      }
    });

    try {
      history.replaceState(null, "", state.activeTab === "stocks" ? "#stocks" : "#fx");
    } catch {
      // ignore history errors
    }
  }

  async function loadStockData() {
    try {
      const resp = await fetch(`./data/stocks-data.json?t=${Date.now()}`);
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const payload = await resp.json();
      state.data = payload;
      state.indices = payload.indices || [];
      state.stocks = payload.stocks || [];
      state.bySymbol = {};
      for (const item of [...state.indices, ...state.stocks]) {
        state.bySymbol[item.symbol] = item;
      }
      renderAllStocks();
    } catch (err) {
      const statusEl = document.getElementById("stock-update-time");
      if (statusEl) statusEl.textContent = `載入失敗 (${err.message})`;
    }
  }

  function renderIndices() {
    const grid = document.getElementById("stock-indices-grid");
    if (!grid) return;

    const timeEl = document.getElementById("stock-update-time");
    if (timeEl && state.data?.meta) {
      timeEl.textContent = state.data.meta.generatedAtHkt || state.data.meta.generatedAtUtc || "—";
    }

    if (!state.indices.length) return;

    grid.innerHTML = state.indices
      .map((idx) => {
        const up = idx.changePct >= 0;
        const badgeCls = up ? "badge-pos" : "badge-neg";
        const isSelected = state.activeSymbol === idx.symbol;
        const mktCls = idx.market === "HKEX" ? "market-pill-hk" : "market-pill-us";
        return `<div class="kpi-tile ${isSelected ? "is-selected-tile" : ""}" role="button" tabindex="0" data-select-stock="${escapeHtml(idx.symbol)}">
          <div class="kpi-top">
            <span class="kpi-pair">
              <span class="market-pill ${mktCls}">${escapeHtml(idx.market)}</span>
              ${escapeHtml(idx.short)} · ${escapeHtml(idx.nameZh)}
            </span>
            <span class="badge mono ${badgeCls}">${formatPct(idx.changePct)}</span>
          </div>
          <div class="kpi-main mono">${formatNum(idx.price, 2)}</div>
          <div class="kpi-sub">
            <span class="mono">${idx.change >= 0 ? "+" : ""}${formatNum(idx.change, 2)}</span>
            <span class="mono">52W ${formatNum(idx.low52w, 0)}–${formatNum(idx.high52w, 0)}</span>
          </div>
        </div>`;
      })
      .join("");
  }

  function getMergedStocks() {
    const list = [...state.stocks];
    const seen = new Set(list.map((s) => s.symbol));
    for (const c of state.customStocks) {
      if (!seen.has(c.symbol)) {
        list.unshift({
          symbol: c.symbol,
          market: c.market,
          nameZh: c.nameZh || c.symbol,
          nameEn: c.nameZh || c.symbol,
          ccy: c.ccy || (c.market === "HKEX" ? "HKD" : "USD"),
          sector: "自訂",
          price: null,
          prevClose: null,
          change: null,
          changePct: null,
          high52w: null,
          low52w: null,
          ma20: null,
          series: [],
          isCustomOnly: true,
        });
      }
    }
    return list;
  }

  function renderWatchlist() {
    const tbody = document.getElementById("stock-watchlist-body");
    const countEl = document.getElementById("stock-watchlist-count");
    if (!tbody) return;

    const q = state.searchQuery.trim().toLowerCase();
    let rows = getMergedStocks();

    if (state.marketFilter !== "ALL") {
      rows = rows.filter((s) => s.market === state.marketFilter);
    }
    if (q) {
      rows = rows.filter(
        (s) =>
          s.symbol.toLowerCase().includes(q) ||
          (s.nameZh || "").toLowerCase().includes(q) ||
          (s.nameEn || "").toLowerCase().includes(q) ||
          (s.sector || "").toLowerCase().includes(q)
      );
    }

    if (countEl) {
      countEl.textContent = `${rows.length} 隻港美股`;
    }

    if (!rows.length) {
      tbody.innerHTML = `<tr><td colspan="8" style="text-align:center; padding:26px; color:var(--text-muted);">暫無符合條件嘅港股或美股。</td></tr>`;
      return;
    }

    tbody.innerHTML = rows
      .map((s) => {
        const up = (s.changePct ?? 0) >= 0;
        const chgCls = s.changePct == null ? "badge-neutral" : up ? "badge-pos" : "badge-neg";
        const mktCls = s.market === "HKEX" ? "is-hkex" : "is-us";
        const isSelected = state.activeSymbol === s.symbol;

        let rsiHtml = '<span class="rate-na">—</span>';
        if (s.rsi14 != null && Number.isFinite(Number(s.rsi14))) {
          const rVal = Number(s.rsi14);
          const rCls = rVal >= 70 ? "badge-neg" : rVal <= 30 ? "badge-pos" : "badge-neutral";
          rsiHtml = `<span class="badge mono ${rCls}">${rVal.toFixed(1)}</span>`;
        }

        const target = state.targets[s.symbol];
        let targetCell = '<span class="rate-na">未設定</span>';
        if (target != null && Number.isFinite(Number(target))) {
          const tVal = Number(target);
          const hit = s.price != null && s.price <= tVal;
          const dist = s.price != null ? ((s.price - tVal) / tVal) * 100 : null;
          targetCell = hit
            ? `<span class="badge badge-pos mono">≤ ${formatNum(tVal)} 已到價</span>`
            : `<span class="mono">${formatNum(tVal)}</span>${
                dist != null ? ` <span class="stat-sub mono">(${formatPct(dist)})</span>` : ""
              }`;
        }

        // 52W position bar
        let rangeHtml = '<span class="rate-na">—</span>';
        if (s.price != null && s.low52w != null && s.high52w != null && s.high52w > s.low52w) {
          const pct = Math.min(100, Math.max(0, ((s.price - s.low52w) / (s.high52w - s.low52w)) * 100));
          rangeHtml = `<div class="range-bar-wrap" title="52週範圍: ${formatNum(s.low52w)} - ${formatNum(s.high52w)}">
            <div class="range-bar-track"><span class="range-bar-dot" style="left:${pct.toFixed(0)}%"></span></div>
            <span class="stat-sub mono">${Math.round(pct)}%</span>
          </div>`;
        }

        return `<tr class="${isSelected ? "is-highlighted" : ""}" data-stock-row="${escapeHtml(s.symbol)}">
          <td>
            <div class="ccy-cell">
              <span class="ccy-badge ${mktCls}">${escapeHtml(s.market)}</span>
              <div class="ccy-names">
                <span class="ccy-name-primary mono">${escapeHtml(s.symbol)} <span class="sector-tag">${escapeHtml(s.sector || "")}</span></span>
                <span class="ccy-name-secondary">${escapeHtml(s.nameZh)} · ${escapeHtml(s.nameEn)}</span>
              </div>
            </div>
          </td>
          <td class="mono rate-strong">${s.price != null ? `${formatNum(s.price)} <span class="stat-sub">${escapeHtml(s.ccy)}</span>` : '<span class="rate-na">待更新</span>'}</td>
          <td><span class="badge mono ${chgCls}">${formatPct(s.changePct)}</span></td>
          <td>${rsiHtml}</td>
          <td>${rangeHtml}</td>
          <td>${targetCell}</td>
          <td>${buildSparkline(s.series)}</td>
          <td>
            <div class="row-actions">
              <button type="button" class="btn btn-sm js-stock-chart" data-symbol="${escapeHtml(s.symbol)}">走勢</button>
              ${
                s.isCustomOnly
                  ? `<button type="button" class="btn btn-sm js-stock-remove" data-symbol="${escapeHtml(s.symbol)}" aria-label="移除">✕</button>`
                  : `<button type="button" class="btn btn-sm js-stock-target" data-symbol="${escapeHtml(s.symbol)}">目標</button>`
              }
            </div>
          </td>
        </tr>`;
      })
      .join("");
  }

  function renderFearAndGreed() {
    const fg = state.data?.fearAndGreed;
    const scoreEl = document.getElementById("cnn-fg-score");
    const badgeEl = document.getElementById("cnn-fg-rating-badge");
    const markerEl = document.getElementById("cnn-fg-marker");
    if (!scoreEl || !badgeEl || !markerEl) return;

    if (!fg || fg.score == null) {
      scoreEl.textContent = "—";
      badgeEl.textContent = "暫無數據";
      return;
    }

    const score = Number(fg.score);
    const clamped = Math.min(100, Math.max(0, score));
    scoreEl.textContent = score.toFixed(1);
    markerEl.style.left = `${clamped.toFixed(1)}%`;

    let labelZh = "中性 Neutral";
    let badgeCls = "badge-warn";
    if (score < 25) {
      labelZh = "極度恐懼 Extreme Fear";
      badgeCls = "badge-neg";
    } else if (score < 45) {
      labelZh = "恐懼 Fear";
      badgeCls = "badge-neg";
    } else if (score < 56) {
      labelZh = "中性 Neutral";
      badgeCls = "badge-warn";
    } else if (score < 75) {
      labelZh = "貪婪 Greed";
      badgeCls = "badge-pos";
    } else {
      labelZh = "極度貪婪 Extreme Greed";
      badgeCls = "badge-pos";
    }

    badgeEl.textContent = labelZh;
    badgeEl.className = `badge mono ${badgeCls}`;

    const setHist = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.textContent = val != null ? Number(val).toFixed(1) : "—";
    };
    setHist("cnn-fg-prev", fg.previousClose);
    setHist("cnn-fg-1w", fg.previous1Week);
    setHist("cnn-fg-1m", fg.previous1Month);
    setHist("cnn-fg-1y", fg.previous1Year);
  }

  function computeWilderRsiArray(allSeries, period = 14) {
    const out = new Array(allSeries.length).fill(null);
    if (allSeries.length <= period) return out;
    let gainSum = 0;
    let lossSum = 0;
    for (let i = 1; i <= period; i++) {
      const diff = allSeries[i].c - allSeries[i - 1].c;
      if (diff > 0) gainSum += diff;
      else lossSum += -diff;
    }
    let avgGain = gainSum / period;
    let avgLoss = lossSum / period;
    out[period] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);

    for (let i = period + 1; i < allSeries.length; i++) {
      const diff = allSeries[i].c - allSeries[i - 1].c;
      const g = diff > 0 ? diff : 0;
      const l = diff < 0 ? -diff : 0;
      avgGain = (avgGain * (period - 1) + g) / period;
      avgLoss = (avgLoss * (period - 1) + l) / period;
      out[i] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
    }
    return out;
  }

  function getStockSeriesForRange(item, rangeKey) {
    if (rangeKey === "1H" || rangeKey === "1D" || rangeKey === "1W") {
      const intra = item?.intraday || [];
      if (intra.length >= 2) {
        const rsiIntra = computeWilderRsiArray(intra, 14);
        const enrichedIntra = intra.map((p, idx) => ({ ...p, rsi: rsiIntra[idx] }));
        if (rangeKey === "1W") return enrichedIntra;

        const last = enrichedIntra[enrichedIntra.length - 1];
        if (rangeKey === "1D") {
          const lastDay = last.d.slice(0, 5); // "MM-DD"
          const dayPts = enrichedIntra.filter((p) => p.d.slice(0, 5) === lastDay);
          return dayPts.length >= 2 ? dayPts : enrichedIntra.slice(-24);
        }
        // 1H: last 65 minutes of 5-minute intraday bars
        const cutoffTs = (last.t || 0) - 65 * 60;
        const hrPts = last.t
          ? enrichedIntra.filter((p) => p.t >= cutoffTs)
          : enrichedIntra.slice(-13);
        return hrPts.length >= 2 ? hrPts : enrichedIntra.slice(-13);
      }
    }

    const all = item?.series || [];
    if (!all.length) return [];
    const rsiFull = computeWilderRsiArray(all, 14);
    const enriched = all.map((p, idx) => ({ ...p, rsi: rsiFull[idx] }));

    if (rangeKey === "1W") {
      return enriched.slice(-6);
    }
    if (rangeKey === "YTD") {
      const yr = all[all.length - 1].d.slice(0, 4);
      const ytdStart = `${yr}-01-01`;
      const filtered = enriched.filter((p) => p.d >= ytdStart);
      return filtered.length >= 2 ? filtered : enriched.slice(-10);
    }

    const daysMap = { "1M": 31, "3M": 92, "6M": 184, "1Y": 366, "3Y": 1096, "5Y": 1830 };
    const days = daysMap[rangeKey] || 92;
    const endMs = Date.parse(`${all[all.length - 1].d}T00:00:00Z`);
    const cutMs = endMs - days * 86400 * 1000;
    const filtered = enriched.filter((p) => Date.parse(`${p.d}T00:00:00Z`) >= cutMs);
    return filtered.length >= 2 ? filtered : enriched.slice(-10);
  }

  function updateStockChartHeader() {
    const item = state.bySymbol[state.activeSymbol] || state.stocks[0] || state.indices[0];
    if (!item) return;
    state.activeSymbol = item.symbol;
    state.chartPoints = getStockSeriesForRange(item, state.chartRange);

    const symEl = document.getElementById("stock-chart-active-symbol");
    const nameEl = document.getElementById("stock-chart-active-name");
    const priceEl = document.getElementById("stock-chart-price");
    const chgEl = document.getElementById("stock-chart-change-badge");
    const rsiBadgeEl = document.getElementById("stock-chart-rsi-badge");
    const rangeLbl = document.getElementById("stock-chart-range-label");

    if (symEl) symEl.textContent = item.symbol;
    if (nameEl) nameEl.textContent = `${item.nameZh} · ${item.nameEn} (${item.market})`;
    if (priceEl) priceEl.textContent = `${formatNum(item.price)} ${item.ccy}`;
    if (chgEl) {
      chgEl.textContent = `${item.change >= 0 ? "+" : ""}${formatNum(item.change)} (${formatPct(item.changePct)})`;
      chgEl.className = `badge mono ${item.changePct >= 0 ? "badge-pos" : "badge-neg"}`;
    }
    if (rangeLbl) rangeLbl.textContent = state.chartRange;

    const latestRsi = item.rsi14 ?? state.chartPoints[state.chartPoints.length - 1]?.rsi;
    if (rsiBadgeEl) {
      if (latestRsi != null && Number.isFinite(latestRsi)) {
        const tag = latestRsi >= 70 ? "超買" : latestRsi <= 30 ? "超賣" : "中性";
        const cls = latestRsi >= 70 ? "badge-neg" : latestRsi <= 30 ? "badge-pos" : "badge-neutral";
        rsiBadgeEl.textContent = `RSI(14) ${latestRsi.toFixed(1)} · ${tag}`;
        rsiBadgeEl.className = `badge mono ${cls}`;
      } else {
        rsiBadgeEl.textContent = "RSI(14) —";
        rsiBadgeEl.className = "badge mono badge-neutral";
      }
    }

    const pts = state.chartPoints;
    const periodChg =
      pts.length >= 2 ? ((pts[pts.length - 1].c - pts[0].c) / pts[0].c) * 100 : null;

    document.getElementById("stock-stat-prev").textContent = formatNum(item.prevClose);
    document.getElementById("stock-stat-52w").textContent = `${formatNum(item.low52w)} – ${formatNum(item.high52w)}`;
    document.getElementById("stock-stat-ma20").textContent =
      `${formatNum(item.ma20)} / ${latestRsi != null ? latestRsi.toFixed(1) : "—"}`;
    const pEl = document.getElementById("stock-stat-period");
    if (pEl) {
      pEl.textContent = `${formatPct(periodChg)} · Vol ${formatVolume(item.volume)}`;
      pEl.style.color = (periodChg ?? 0) >= 0 ? "var(--positive)" : "var(--negative)";
    }
  }

  function drawStockRsiChart(padL, padR) {
    const canvas = document.getElementById("stock-rsi-canvas");
    if (!canvas) return;
    const rect = canvas.parentElement.getBoundingClientRect();
    if (!rect.width || !rect.height) return;

    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);
    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, rect.width, rect.height);

    const pts = state.chartPoints;
    if (!pts || pts.length < 2) return;

    const styles = getComputedStyle(document.documentElement);
    const colGrid = styles.getPropertyValue("--chart-grid").trim();
    const colMuted = styles.getPropertyValue("--text-muted").trim();
    const colBorder = styles.getPropertyValue("--border-strong").trim();
    const colNeg = styles.getPropertyValue("--negative").trim();
    const colPos = styles.getPropertyValue("--positive").trim();
    const colSurface = styles.getPropertyValue("--bg-elevated").trim();

    const padT = 8;
    const padB = 10;
    const plotW = Math.max(40, rect.width - padL - padR);
    const plotH = Math.max(30, rect.height - padT - padB);

    const xOf = (i) => padL + (i / (pts.length - 1)) * plotW;
    const yOf = (v) => padT + (1 - Math.min(100, Math.max(0, v)) / 100) * plotH;

    // 70 / 50 / 30 reference bands
    ctx.font = "500 9px 'JetBrains Mono', monospace";
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    for (const lvl of [70, 50, 30]) {
      const y = yOf(lvl);
      ctx.save();
      ctx.strokeStyle = lvl === 70 ? colNeg : lvl === 30 ? colPos : colGrid;
      ctx.globalAlpha = lvl === 50 ? 0.6 : 0.45;
      ctx.setLineDash(lvl === 50 ? [2, 3] : [4, 3]);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(rect.width - padR, y);
      ctx.stroke();
      ctx.restore();

      ctx.fillStyle = colMuted;
      ctx.fillText(String(lvl), padL - 6, y);
    }

    // RSI line
    ctx.beginPath();
    let started = false;
    pts.forEach((p, i) => {
      if (p.rsi == null || !Number.isFinite(p.rsi)) return;
      const x = xOf(i);
      const y = yOf(p.rsi);
      if (!started) {
        ctx.moveTo(x, y);
        started = true;
      } else {
        ctx.lineTo(x, y);
      }
    });
    ctx.strokeStyle = "#d97706";
    ctx.lineWidth = 1.6;
    ctx.lineJoin = "round";
    ctx.stroke();

    // Synced hover crosshair
    const rsiReadout = document.getElementById("stock-rsi-readout");
    if (state.hoverIndex != null && pts[state.hoverIndex]) {
      const pt = pts[state.hoverIndex];
      const hx = xOf(state.hoverIndex);
      ctx.save();
      ctx.strokeStyle = colBorder;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(hx, padT);
      ctx.lineTo(hx, padT + plotH);
      ctx.stroke();
      ctx.restore();

      if (pt.rsi != null && Number.isFinite(pt.rsi)) {
        const hy = yOf(pt.rsi);
        ctx.beginPath();
        ctx.arc(hx, hy, 3.5, 0, Math.PI * 2);
        ctx.fillStyle = "#d97706";
        ctx.fill();
        ctx.strokeStyle = colSurface;
        ctx.lineWidth = 1.5;
        ctx.stroke();
        if (rsiReadout) {
          const st = pt.rsi >= 70 ? "超買" : pt.rsi <= 30 ? "超賣" : "中性";
          rsiReadout.textContent = `${pt.d} · RSI(14) = ${pt.rsi.toFixed(1)} (${st})`;
        }
      }
    } else if (rsiReadout) {
      const lastPt = pts[pts.length - 1];
      rsiReadout.textContent =
        lastPt?.rsi != null
          ? `現時 RSI(14): ${lastPt.rsi.toFixed(1)} · 70 超買 / 30 超賣`
          : "70 超買 · 30 超賣";
    }
  }

  function drawStockChart() {
    const canvas = document.getElementById("stock-trend-canvas");
    if (!canvas) return;
    const rect = canvas.parentElement.getBoundingClientRect();
    if (!rect.width || !rect.height) return;

    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);
    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, rect.width, rect.height);

    const pts = state.chartPoints;
    if (!pts || pts.length < 2) return;

    const item = state.bySymbol[state.activeSymbol];
    const targetVal = state.targets[state.activeSymbol];

    const styles = getComputedStyle(document.documentElement);
    const colLine = styles.getPropertyValue("--chart-line").trim();
    const colAreaTop = styles.getPropertyValue("--chart-area-top").trim();
    const colAreaBot = styles.getPropertyValue("--chart-area-bottom").trim();
    const colGrid = styles.getPropertyValue("--chart-grid").trim();
    const colMuted = styles.getPropertyValue("--text-muted").trim();
    const colSurface = styles.getPropertyValue("--bg-elevated").trim();
    const colBorder = styles.getPropertyValue("--border-strong").trim();
    const colMa20 = styles.getPropertyValue("--info").trim();
    const colTarget = styles.getPropertyValue("--positive").trim();

    let minVal = Math.min(...pts.map((p) => p.c));
    let maxVal = Math.max(...pts.map((p) => p.c));
    if (item?.ma20 != null && ["5D", "1M", "3M", "6M", "YTD"].includes(state.chartRange)) {
      minVal = Math.min(minVal, item.ma20);
      maxVal = Math.max(maxVal, item.ma20);
    }
    if (targetVal != null && Number.isFinite(Number(targetVal))) {
      const tv = Number(targetVal);
      if (tv >= minVal * 0.7 && tv <= maxVal * 1.3) {
        minVal = Math.min(minVal, tv);
        maxVal = Math.max(maxVal, tv);
      }
    }

    const span = maxVal - minVal || 1;
    const yMin = minVal - span * 0.1;
    const yMax = maxVal + span * 0.1;
    const ySpan = yMax - yMin;

    // Match FX chart exact typography, padding, and stroke proportions
    const isCompact = rect.width < 460;
    const axisFont = isCompact ? "500 10px 'JetBrains Mono', monospace" : "500 11px 'JetBrains Mono', monospace";
    const gridSteps = rect.height < 210 ? 3 : 4;

    ctx.font = axisFont;
    let maxLabelW = 0;
    for (let i = 0; i <= gridSteps; i++) {
      const val = yMax - (i / gridSteps) * ySpan;
      const lbl = formatNum(val, val >= 1000 ? 0 : 2);
      const w = ctx.measureText(lbl).width;
      if (w > maxLabelW) maxLabelW = w;
    }

    const padL = Math.ceil(maxLabelW) + 12;
    const padR = isCompact ? 10 : 16;
    const padT = 12;
    const padB = 26;
    const plotW = Math.max(40, rect.width - padL - padR);
    const plotH = Math.max(40, rect.height - padT - padB);

    const xOf = (i) => padL + (i / (pts.length - 1)) * plotW;
    const yOf = (v) => padT + (1 - (v - yMin) / ySpan) * plotH;

    // Grid & Y labels
    ctx.font = axisFont;
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    for (let i = 0; i <= gridSteps; i++) {
      const r = i / gridSteps;
      const val = yMax - r * ySpan;
      const y = padT + r * plotH;
      ctx.strokeStyle = colGrid;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(rect.width - padR, y);
      ctx.stroke();

      ctx.fillStyle = colMuted;
      ctx.fillText(formatNum(val, val >= 1000 ? 0 : 2), padL - 6, y);
    }

    // X date/time ticks (HH:MM for 1H/1D, MM-DD for 1W..1Y, YY-MM for 3Y/5Y)
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    const isIntradayShort = state.chartRange === "1H" || state.chartRange === "1D";
    const isIntradayWeek = state.chartRange === "1W";
    const showYear = state.chartRange === "3Y" || state.chartRange === "5Y";
    const maxTicks = Math.max(2, Math.min(6, Math.floor(plotW / (isCompact ? 64 : 78))));
    const ticks = Math.min(maxTicks, pts.length);
    for (let i = 0; i < ticks; i++) {
      const idx = Math.round((i / (ticks - 1)) * (pts.length - 1));
      ctx.fillStyle = colMuted;
      const rawD = pts[idx].d;
      let dStr = rawD.slice(5);
      if (isIntradayShort && rawD.includes(" ")) dStr = rawD.split(" ")[1];
      else if (isIntradayWeek && rawD.includes(" ")) dStr = rawD.split(" ")[0];
      else if (showYear) dStr = rawD.slice(2, 7);
      ctx.fillText(dStr, xOf(idx), padT + plotH + 7);
    }

    // MA20 & Target reference lines
    ctx.save();
    ctx.setLineDash([5, 4]);
    ctx.lineWidth = 1.3;
    if (item?.ma20 != null && item.ma20 >= yMin && item.ma20 <= yMax) {
      const yMa = yOf(item.ma20);
      ctx.strokeStyle = colMa20;
      ctx.beginPath();
      ctx.moveTo(padL, yMa);
      ctx.lineTo(rect.width - padR, yMa);
      ctx.stroke();
    }
    if (targetVal != null && Number.isFinite(Number(targetVal))) {
      const tv = Number(targetVal);
      if (tv >= yMin && tv <= yMax) {
        const yT = yOf(tv);
        ctx.strokeStyle = colTarget;
        ctx.beginPath();
        ctx.moveTo(padL, yT);
        ctx.lineTo(rect.width - padR, yT);
        ctx.stroke();
      }
    }
    ctx.restore();

    // Area fill
    const grad = ctx.createLinearGradient(0, padT, 0, padT + plotH);
    grad.addColorStop(0, colAreaTop);
    grad.addColorStop(1, colAreaBot);
    ctx.beginPath();
    pts.forEach((p, i) => {
      const x = xOf(i);
      const y = yOf(p.c);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.lineTo(xOf(pts.length - 1), padT + plotH);
    ctx.lineTo(xOf(0), padT + plotH);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();

    // Closing price line (exact same 2.2px weight as FX chart)
    ctx.beginPath();
    pts.forEach((p, i) => {
      const x = xOf(i);
      const y = yOf(p.c);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.strokeStyle = colLine;
    ctx.lineWidth = 2.2;
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.stroke();

    canvas.dataset.padL = String(padL);
    canvas.dataset.padR = String(padR);

    // Clean crosshair (no floating box covering the line — readout displays cleanly in header bar!)
    const hoverEl = document.getElementById("stock-chart-hover");
    if (state.hoverIndex != null && pts[state.hoverIndex]) {
      const pt = pts[state.hoverIndex];
      const hx = xOf(state.hoverIndex);
      const hy = yOf(pt.c);
      ctx.save();
      ctx.strokeStyle = colBorder;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(hx, padT);
      ctx.lineTo(hx, padT + plotH);
      ctx.stroke();
      ctx.restore();

      ctx.beginPath();
      ctx.arc(hx, hy, 4, 0, Math.PI * 2);
      ctx.fillStyle = colLine;
      ctx.fill();
      ctx.strokeStyle = colSurface;
      ctx.lineWidth = 1.8;
      ctx.stroke();

      const vsStart = ((pt.c - pts[0].c) / pts[0].c) * 100;
      const rsiTxt = pt.rsi != null ? ` · RSI ${pt.rsi.toFixed(1)}` : "";
      if (hoverEl) {
        hoverEl.textContent = `${pt.d} · ${formatNum(pt.c)} (${formatPct(vsStart)})${rsiTxt}`;
      }
    } else if (hoverEl) {
      hoverEl.textContent = "輕觸或滑動圖表查價（數值顯示於此，唔會遮線）";
    }

    // Draw synchronized RSI(14) sub-chart using the exact same padL / padR alignment
    drawStockRsiChart(padL, padR);
  }

  const QUICK_STOCK_SYMBOLS = [
    "^HSI",
    "^GSPC",
    "0005.HK",
    "0700.HK",
    "9988.HK",
    "1810.HK",
    "2800.HK",
    "NVDA",
    "AAPL",
    "TSLA",
    "SPY",
    "QQQ",
  ];

  function switchFxSubTab(subtab) {
    const valid = ["rates", "chart", "converter", "alerts"].includes(subtab) ? subtab : "rates";
    document.querySelectorAll("[data-fx-subtab]").forEach((btn) => {
      const active = btn.dataset.fxSubtab === valid;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-selected", String(active));
    });
    document.querySelectorAll("[data-fx-pane]").forEach((pane) => {
      pane.hidden = pane.dataset.fxPane !== valid;
    });
    const analyticsWrap = document.getElementById("section-analytics");
    if (analyticsWrap) {
      analyticsWrap.hidden = valid !== "chart" && valid !== "converter";
    }
    if (valid === "chart") {
      requestAnimationFrame(() => window.dispatchEvent(new Event("resize")));
    }
  }

  function switchStockSubTab(subtab) {
    const valid = ["market", "chart", "targets"].includes(subtab) ? subtab : "market";
    document.querySelectorAll("[data-stock-subtab]").forEach((btn) => {
      const active = btn.dataset.stockSubtab === valid;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-selected", String(active));
    });
    document.querySelectorAll("[data-stock-pane]").forEach((pane) => {
      pane.hidden = pane.dataset.stockPane !== valid;
    });
    if (valid === "chart") {
      requestAnimationFrame(() => drawStockChart());
    }
  }

  function renderQuickStockChips() {
    const wrap = document.getElementById("stock-quick-chips");
    if (!wrap) return;
    wrap.innerHTML = QUICK_STOCK_SYMBOLS.filter((s) => state.bySymbol[s])
      .map((sym) => {
        const item = state.bySymbol[sym];
        const active = state.activeSymbol === sym;
        const label = item.short || item.symbol;
        return `<button type="button" class="chip mono ${active ? "is-active" : ""}" data-quick-stock="${escapeHtml(sym)}">${escapeHtml(label)} ${escapeHtml(item.nameZh || "")}</button>`;
      })
      .join("");
  }

  function renderTargetsSummary() {
    const grid = document.getElementById("stock-targets-summary");
    if (!grid) return;
    const entries = Object.entries(state.targets).filter(([, v]) => Number.isFinite(Number(v)) && Number(v) > 0);
    if (!entries.length) {
      grid.innerHTML = `<div class="empty-state" style="grid-column:1/-1;">尚未設定任何股票目標買入價，可於上方表單或自選清單點按「目標」新增。</div>`;
      return;
    }
    grid.innerHTML = entries
      .map(([sym, tVal]) => {
        const info = state.bySymbol[sym];
        const price = info?.price ?? null;
        const hit = price != null && price <= Number(tVal);
        const dist = price != null ? ((price - Number(tVal)) / Number(tVal)) * 100 : null;
        return `<div class="target-mini-card ${hit ? "is-hit" : ""}">
          <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
            <strong class="mono">${escapeHtml(sym)} · ${escapeHtml(info?.nameZh || "自訂")}</strong>
            ${hit ? '<span class="badge badge-pos">已到價</span>' : '<span class="badge badge-neutral">監察中</span>'}
          </div>
          <div style="display:flex; justify-content:space-between; font-size:0.82rem;">
            <span>現價：<strong class="mono">${price != null ? formatNum(price) : "—"}</strong></span>
            <span>目標：<strong class="mono">≤ ${formatNum(tVal)}</strong></span>
          </div>
          <div style="display:flex; justify-content:space-between; align-items:center; margin-top:2px;">
            <span class="stat-sub mono">${dist != null ? `距離目標 ${formatPct(dist)}` : "等待數據"}</span>
            <div class="row-actions">
              ${info ? `<button type="button" class="btn btn-sm js-target-chart" data-symbol="${escapeHtml(sym)}">看圖</button>` : ""}
              <button type="button" class="btn btn-sm js-target-del" data-symbol="${escapeHtml(sym)}">移除</button>
            </div>
          </div>
        </div>`;
      })
      .join("");
  }

  function renderAllStocks() {
    renderFearAndGreed();
    renderIndices();
    renderWatchlist();
    renderQuickStockChips();
    renderTargetsSummary();
    updateStockChartHeader();
    if (state.activeTab === "stocks") {
      drawStockChart();
    }
  }

  function selectStock(symbol, openChartTab = false) {
    if (!state.bySymbol[symbol]) return;
    state.activeSymbol = symbol;
    state.hoverIndex = null;
    renderAllStocks();
    if (openChartTab) {
      switchStockSubTab("chart");
    }
  }

  function wireEvents() {
    document.querySelectorAll(".workspace-tab").forEach((btn) => {
      btn.addEventListener("click", () => switchWorkspaceTab(btn.dataset.workspaceTab));
    });

    // FX Sub-Tabs
    document.querySelectorAll("[data-fx-subtab]").forEach((btn) => {
      btn.addEventListener("click", () => switchFxSubTab(btn.dataset.fxSubtab));
    });

    // Auto-switch FX sub-tabs when user clicks cross-section actions
    document.getElementById("kpi-usd-hkd")?.addEventListener("click", () => switchFxSubTab("chart"));
    document.getElementById("kpi-nzd-hkd")?.addEventListener("click", () => switchFxSubTab("chart"));
    document.getElementById("kpi-nzd-usd")?.addEventListener("click", () => switchFxSubTab("chart"));
    document.getElementById("kpi-alerts-card")?.addEventListener("click", () => switchFxSubTab("alerts"));
    document.getElementById("btn-conv-view-chart")?.addEventListener("click", () => switchFxSubTab("chart"));
    document.getElementById("btn-conv-add-alert")?.addEventListener("click", () => switchFxSubTab("alerts"));
    document.getElementById("btn-chart-to-alert")?.addEventListener("click", () => switchFxSubTab("alerts"));
    document.getElementById("alerts-list-container")?.addEventListener("click", (e) => {
      if (e.target.closest(".js-alert-chart")) switchFxSubTab("chart");
    });

    const wireFxTableSubtabJump = (e) => {
      if (e.target.closest(".js-row-chart")) switchFxSubTab("chart");
      else if (e.target.closest(".js-row-conv")) switchFxSubTab("converter");
      else if (e.target.closest(".js-row-alert")) switchFxSubTab("alerts");
    };
    document.getElementById("hkd-table-body")?.addEventListener("click", wireFxTableSubtabJump);
    document.getElementById("nzd-table-body")?.addEventListener("click", wireFxTableSubtabJump);

    // Stock Sub-Tabs
    document.querySelectorAll("[data-stock-subtab]").forEach((btn) => {
      btn.addEventListener("click", () => switchStockSubTab(btn.dataset.stockSubtab));
    });

    document.getElementById("stock-indices-grid")?.addEventListener("click", (e) => {
      const tile = e.target.closest("[data-select-stock]");
      if (tile) selectStock(tile.dataset.selectStock, true);
    });

    document.getElementById("stock-quick-chips")?.addEventListener("click", (e) => {
      const chip = e.target.closest("[data-quick-stock]");
      if (chip) selectStock(chip.dataset.quickStock, false);
    });

    document.getElementById("stock-targets-summary")?.addEventListener("click", (e) => {
      const ch = e.target.closest(".js-target-chart");
      if (ch) {
        selectStock(ch.dataset.symbol, true);
        return;
      }
      const del = e.target.closest(".js-target-del");
      if (del) {
        delete state.targets[del.dataset.symbol];
        saveLocalPrefs();
        renderAllStocks();
      }
    });

    document.querySelectorAll("[data-stock-market]").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("[data-stock-market]").forEach((b) => b.classList.remove("is-active"));
        btn.classList.add("is-active");
        state.marketFilter = btn.dataset.stockMarket;
        renderWatchlist();
      });
    });

    document.getElementById("stock-search-input")?.addEventListener("input", (e) => {
      state.searchQuery = e.target.value;
      renderWatchlist();
    });

    document.querySelectorAll("[data-stock-range]").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("[data-stock-range]").forEach((b) => b.classList.remove("is-active"));
        btn.classList.add("is-active");
        state.chartRange = btn.dataset.stockRange;
        state.hoverIndex = null;
        updateStockChartHeader();
        drawStockChart();
      });
    });

    document.getElementById("stock-add-form")?.addEventListener("submit", (e) => {
      e.preventDefault();
      const symInput = document.getElementById("stock-symbol-input");
      const nameInput = document.getElementById("stock-name-input");
      const targetInput = document.getElementById("stock-target-input");

      const { symbol, market, ccy } = normalizeTicker(symInput?.value);
      if (!symbol) return;

      const targetVal = Number(targetInput?.value);
      if (Number.isFinite(targetVal) && targetVal > 0) {
        state.targets[symbol] = targetVal;
      }

      if (!state.bySymbol[symbol]) {
        const nameZh = (nameInput?.value || "").trim() || symbol;
        state.customStocks = [
          { symbol, market, nameZh, ccy },
          ...state.customStocks.filter((s) => s.symbol !== symbol),
        ];
      }

      saveLocalPrefs();
      if (symInput) symInput.value = "";
      if (nameInput) nameInput.value = "";
      if (targetInput) targetInput.value = "";
      renderAllStocks();
    });

    document.getElementById("stock-watchlist-body")?.addEventListener("click", (e) => {
      const chartBtn = e.target.closest(".js-stock-chart");
      if (chartBtn) {
        selectStock(chartBtn.dataset.symbol, true);
        return;
      }
      const rmBtn = e.target.closest(".js-stock-remove");
      if (rmBtn) {
        const sym = rmBtn.dataset.symbol;
        state.customStocks = state.customStocks.filter((s) => s.symbol !== sym);
        delete state.targets[sym];
        saveLocalPrefs();
        renderAllStocks();
        return;
      }
      const tgtBtn = e.target.closest(".js-stock-target");
      if (tgtBtn) {
        const sym = tgtBtn.dataset.symbol;
        const cur = state.bySymbol[sym]?.price;
        const suggested = cur ? (cur * 0.95).toFixed(2) : "";
        const entered = window.prompt(`設定 ${sym} 目標買入價（留空則清除目標價）：`, state.targets[sym] ?? suggested);
        if (entered === null) return;
        const num = Number(entered.trim());
        if (!entered.trim() || !Number.isFinite(num) || num <= 0) {
          delete state.targets[sym];
        } else {
          state.targets[sym] = num;
        }
        saveLocalPrefs();
        renderAllStocks();
      }
    });

    // Canvas hover/touch with dynamic padding & ResizeObserver for any aspect ratio
    const canvas = document.getElementById("stock-trend-canvas");
    if (canvas) {
      const onMove = (clientX) => {
        const pts = state.chartPoints;
        if (!pts.length) return;
        const rect = canvas.getBoundingClientRect();
        const padL = Number(canvas.dataset.padL || 56);
        const padR = Number(canvas.dataset.padR || 12);
        const plotW = Math.max(40, rect.width - padL - padR);
        const rel = Math.min(Math.max(clientX - rect.left - padL, 0), plotW);
        const idx = Math.round((rel / plotW) * (pts.length - 1));
        if (state.hoverIndex !== idx) {
          state.hoverIndex = idx;
          drawStockChart();
        }
      };
      canvas.addEventListener("mousemove", (e) => onMove(e.clientX));
      canvas.addEventListener("touchstart", (e) => { if (e.touches.length) onMove(e.touches[0].clientX); }, { passive: true });
      canvas.addEventListener("touchmove", (e) => { if (e.touches.length) onMove(e.touches[0].clientX); }, { passive: true });
      canvas.addEventListener("mouseleave", () => { state.hoverIndex = null; drawStockChart(); });

      const rsiCanvas = document.getElementById("stock-rsi-canvas");
      if (rsiCanvas) {
        rsiCanvas.addEventListener("mousemove", (e) => onMove(e.clientX));
        rsiCanvas.addEventListener("touchstart", (e) => { if (e.touches.length) onMove(e.touches[0].clientX); }, { passive: true });
        rsiCanvas.addEventListener("touchmove", (e) => { if (e.touches.length) onMove(e.touches[0].clientX); }, { passive: true });
        rsiCanvas.addEventListener("mouseleave", () => { state.hoverIndex = null; drawStockChart(); });
      }

      if (typeof ResizeObserver !== "undefined" && canvas.parentElement) {
        const ro = new ResizeObserver(() => {
          if (state.activeTab === "stocks") drawStockChart();
        });
        ro.observe(canvas.parentElement);
      }
    }

    // Also observe FX chart container so rotating phone/tablet immediately redraws FX chart
    const fxCanvas = document.getElementById("trend-canvas");
    if (fxCanvas && typeof ResizeObserver !== "undefined" && fxCanvas.parentElement) {
      const fxRo = new ResizeObserver(() => {
        if (state.activeTab === "fx") window.dispatchEvent(new Event("resize"));
      });
      fxRo.observe(fxCanvas.parentElement);
    }

    // Re-draw stock chart on theme toggle, orientation change, or window resize
    document.getElementById("btn-theme-toggle")?.addEventListener("click", () => {
      setTimeout(() => { if (state.activeTab === "stocks") drawStockChart(); }, 20);
    });
    window.addEventListener("resize", () => {
      if (state.activeTab === "stocks") drawStockChart();
    });
    window.addEventListener("orientationchange", () => {
      setTimeout(() => {
        if (state.activeTab === "stocks") drawStockChart();
        else window.dispatchEvent(new Event("resize"));
      }, 150);
    });
  }

  function setupSecondsLivePolling() {
    const sel = document.getElementById("live-poll-select");
    const cdEl = document.getElementById("live-poll-countdown");
    if (!sel || !cdEl) return;

    const POLL_KEY = "hsbc_fx_live_poll_sec_v1";
    const saved = localStorage.getItem(POLL_KEY);
    let intervalSec = saved !== null ? Number(saved) : 10;
    if (![0, 5, 10, 30, 60].includes(intervalSec)) intervalSec = 10;
    sel.value = String(intervalSec);

    let remaining = intervalSec;
    let tickTimer = null;

    const updateBadge = () => {
      if (intervalSec <= 0) {
        cdEl.textContent = "OFF";
        cdEl.classList.add("is-paused");
      } else {
        cdEl.textContent = `${remaining}s`;
        cdEl.classList.remove("is-paused");
      }
    };

    const triggerSync = () => {
      // Silent live HSBC FX API pull + refresh latest stocks snapshot (no toast spam)
      if (document.visibilityState === "hidden") return;
      if (typeof window.hsbcFxRefreshSilent === "function") {
        window.hsbcFxRefreshSilent();
      }
      loadStockData();
    };

    const restart = () => {
      if (tickTimer) {
        clearInterval(tickTimer);
        tickTimer = null;
      }
      remaining = intervalSec;
      updateBadge();
      if (intervalSec <= 0) return;

      tickTimer = setInterval(() => {
        if (document.visibilityState === "hidden") return;
        remaining -= 1;
        if (remaining <= 0) {
          remaining = intervalSec;
          updateBadge();
          triggerSync();
        } else {
          updateBadge();
        }
      }, 1000);
    };

    sel.addEventListener("change", () => {
      intervalSec = Number(sel.value) || 0;
      try {
        localStorage.setItem(POLL_KEY, String(intervalSec));
      } catch {
        // ignore storage error
      }
      restart();
      if (intervalSec > 0) triggerSync();
    });

    // Reset countdown whenever user manually clicks refresh
    document.getElementById("btn-live-refresh")?.addEventListener("click", () => {
      if (intervalSec > 0) {
        remaining = intervalSec;
        updateBadge();
      }
    });

    restart();
  }

  function setupTwelveDataLiveLookup() {
    const TD_KEY_STORAGE = "hsbc_fx_twelvedata_apikey_v1";
    const form = document.getElementById("stock-live-lookup-form");
    const symInput = document.getElementById("stock-live-symbol-input");
    const btnLookup = document.getElementById("btn-stock-live-lookup");
    const btnToggleKey = document.getElementById("btn-toggle-td-key");
    const drawer = document.getElementById("td-key-drawer");
    const keyInput = document.getElementById("td-api-key-input");
    const btnSaveKey = document.getElementById("btn-save-td-key");
    const btnClearKey = document.getElementById("btn-clear-td-key");
    const statusEl = document.getElementById("stock-lookup-status");
    if (!form || !symInput) return;

    const getKey = () => (localStorage.getItem(TD_KEY_STORAGE) || "").trim();

    const updateKeyButton = () => {
      const hasKey = Boolean(getKey());
      if (btnToggleKey) {
        btnToggleKey.textContent = hasKey ? "🔑 API Key (已設)" : "🔑 API Key";
        btnToggleKey.classList.toggle("btn-active", hasKey);
      }
      if (keyInput && hasKey) keyInput.value = getKey();
    };

    const setStatus = (msg, isError = false) => {
      if (!statusEl) return;
      statusEl.hidden = !msg;
      statusEl.textContent = msg;
      statusEl.style.color = isError ? "var(--negative)" : "var(--positive)";
    };

    btnToggleKey?.addEventListener("click", () => {
      if (drawer) drawer.hidden = !drawer.hidden;
    });

    btnSaveKey?.addEventListener("click", () => {
      const val = (keyInput?.value || "").trim();
      if (!val) {
        setStatus("請貼上有效嘅 Twelve Data API Key", true);
        return;
      }
      localStorage.setItem(TD_KEY_STORAGE, val);
      updateKeyButton();
      if (drawer) drawer.hidden = true;
      setStatus("已儲存 Twelve Data API Key（只存於你本機瀏覽器），而家可以自由查任何港美股！");
    });

    btnClearKey?.addEventListener("click", () => {
      localStorage.removeItem(TD_KEY_STORAGE);
      if (keyInput) keyInput.value = "";
      updateKeyButton();
      setStatus("已清除本機 API Key");
    });

    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const { symbol, market, ccy } = normalizeTicker(symInput.value);
      if (!symbol) return;

      // If already in our 28-stock + 4-index snapshot, open chart immediately!
      if (state.bySymbol[symbol]) {
        setStatus(`已即時載入 ${symbol} 走勢與 RSI(14)`);
        selectStock(symbol, true);
        return;
      }

      const apiKey = getKey();
      if (!apiKey) {
        if (drawer) drawer.hidden = false;
        setStatus(`「${symbol}」唔喺預設 28 隻名單內，請先貼上免費 Twelve Data API Key 即可即時查詢任何港美股！`, true);
        return;
      }

      // Convert symbol to Twelve Data format (HKEX: 0011:HKEX, US: DIS)
      const tdSymbol = market === "HKEX" ? `${symbol.replace(".HK", "")}:HKEX` : symbol;
      if (btnLookup) btnLookup.disabled = true;
      setStatus(`正在即時向 Twelve Data 查詢 ${symbol} (${tdSymbol})...`);

      try {
        const dailyUrl = `https://api.twelvedata.com/time_series?symbol=${encodeURIComponent(tdSymbol)}&interval=1day&outputsize=260&apikey=${encodeURIComponent(apiKey)}`;
        const intraUrl = `https://api.twelvedata.com/time_series?symbol=${encodeURIComponent(tdSymbol)}&interval=5min&outputsize=90&apikey=${encodeURIComponent(apiKey)}`;

        const [dailyRes, intraRes] = await Promise.all([
          fetch(dailyUrl, { cache: "no-store" }),
          fetch(intraUrl, { cache: "no-store" }).catch(() => null),
        ]);

        const dailyJson = await dailyRes.json();
        if (dailyJson.status === "error" || !Array.isArray(dailyJson.values) || !dailyJson.values.length) {
          throw new Error(dailyJson.message || `搵唔到股票代號 ${symbol}`);
        }

        // Twelve Data returns newest first -> reverse to chronological order
        const vals = [...dailyJson.values].reverse();
        const series = vals
          .map((v) => ({
            d: String(v.datetime || "").slice(0, 10),
            c: Number(v.close),
            v: Number(v.volume || 0),
          }))
          .filter((p) => Number.isFinite(p.c));

        if (series.length < 2) throw new Error("歷史數據不足");

        let intraday = [];
        if (intraRes && intraRes.ok) {
          const intraJson = await intraRes.json().catch(() => null);
          if (intraJson && Array.isArray(intraJson.values)) {
            intraday = [...intraJson.values]
              .reverse()
              .map((v) => {
                const dtStr = String(v.datetime || "");
                const ts = Math.floor(Date.parse(dtStr.replace(" ", "T")) / 1000) || 0;
                return {
                  t: ts,
                  d: dtStr.slice(5, 16), // "MM-DD HH:MM"
                  c: Number(v.close),
                };
              })
              .filter((p) => Number.isFinite(p.c));
          }
        }

        const latest = series[series.length - 1];
        const prev = series[series.length - 2];
        const price = latest.c;
        const prevClose = prev.c;
        const change = price - prevClose;
        const changePct = prevClose ? (change / prevClose) * 100 : 0;

        const closes = series.map((p) => p.c);
        const high52w = Math.max(...closes);
        const low52w = Math.min(...closes);
        const recent20 = closes.slice(-20);
        const ma20 = recent20.reduce((a, b) => a + b, 0) / recent20.length;
        const rsiArr = computeWilderRsiArray(series, 14);
        const rsi14 = rsiArr[rsiArr.length - 1];

        const meta = dailyJson.meta || {};
        const stockObj = {
          symbol,
          market,
          nameZh: meta.symbol || symbol,
          nameEn: `${meta.exchange || market} · Live`,
          ccy: meta.currency || ccy,
          sector: "即時查詢",
          price,
          prevClose,
          change,
          changePct,
          high52w,
          low52w,
          ma20,
          rsi14,
          volume: latest.v || 0,
          quoteTimeUtc: latest.d,
          series: series.map((p) => ({ d: p.d, c: p.c })),
          intraday,
        };

        // Insert into live state & watchlist
        state.bySymbol[symbol] = stockObj;
        state.stocks = [stockObj, ...state.stocks.filter((s) => s.symbol !== symbol)];
        symInput.value = "";
        setStatus(`成功拉取 ${symbol} 最新報價 ${formatNum(price)} ${stockObj.ccy}，已加入清單並打開走勢圖！`);
        selectStock(symbol, true);
      } catch (err) {
        setStatus(`查詢失敗：${err.message}`, true);
      } finally {
        if (btnLookup) btnLookup.disabled = false;
      }
    });

    updateKeyButton();
  }

  function init() {
    loadLocalPrefs();
    wireEvents();
    switchFxSubTab("rates");
    switchStockSubTab("market");
    loadStockData();
    setupSecondsLivePolling();
    setupTwelveDataLiveLookup();

    // On tablet & mobile widths, default FX rates sub-tab to HKD single table to keep viewport clean
    if (window.innerWidth <= 1080) {
      document.getElementById("view-hkd-only")?.click();
    }

    if (window.location.hash === "#stocks") {
      switchWorkspaceTab("stocks");
    }
  }

  document.addEventListener("DOMContentLoaded", init);
})();

