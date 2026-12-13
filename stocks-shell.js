/* ==========================================================================
   Workspace Tab Switcher & Stock Monitor Shell (Modular Extension)
   ========================================================================== */
(() => {
  "use strict";

  const STOCK_STORAGE_KEY = "hsbc_workspace_stock_watchlist_v1";

  const DEFAULT_WATCHLIST = [
    { symbol: "0005.HK", market: "HKEX", name: "滙豐控股 HSBC", target: "75.00", note: "收息核心股（待接駁實時報價）" },
    { symbol: "0700.HK", market: "HKEX", name: "騰訊控股 Tencent", target: "420.00", note: "港股科技龍頭" },
    { symbol: "AAPL", market: "US", name: "Apple Inc.", target: "220.00", note: "美股觀察名單" },
    { symbol: "NVDA", market: "US", name: "NVIDIA Corp.", target: "130.00", note: "AI 晶片焦點" },
    { symbol: "AIR.NZ", market: "NZX", name: "Air New Zealand", target: "0.60", note: "紐股觀察（配合 NZD 監察）" },
  ];

  let activeTab = "fx";
  let activeMarketFilter = "ALL";
  let watchlist = [];

  function loadWatchlist() {
    try {
      const raw = localStorage.getItem(STOCK_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          watchlist = parsed;
          return;
        }
      }
    } catch {
      // ignore storage error
    }
    watchlist = [...DEFAULT_WATCHLIST];
    saveWatchlist();
  }

  function saveWatchlist() {
    try {
      localStorage.setItem(STOCK_STORAGE_KEY, JSON.stringify(watchlist));
    } catch {
      // ignore storage error
    }
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function detectMarket(symbol) {
    const s = symbol.toUpperCase();
    if (s.endsWith(".HK") || /^\d{4,5}$/.test(s)) return "HKEX";
    if (s.endsWith(".NZ")) return "NZX";
    return "US";
  }

  function switchWorkspaceTab(tabName) {
    activeTab = tabName === "stocks" ? "stocks" : "fx";
    const fxPane = document.getElementById("tab-panel-fx");
    const stockPane = document.getElementById("tab-panel-stocks");

    if (fxPane) fxPane.hidden = activeTab !== "fx";
    if (stockPane) stockPane.hidden = activeTab !== "stocks";

    document.querySelectorAll(".workspace-tab").forEach((btn) => {
      const isMatch = btn.dataset.workspaceTab === activeTab;
      btn.classList.toggle("is-active", isMatch);
      btn.setAttribute("aria-selected", String(isMatch));
    });

    if (activeTab === "fx") {
      // Trigger canvas redraw when returning to FX tab
      window.dispatchEvent(new Event("resize"));
    }

    try {
      history.replaceState(null, "", activeTab === "stocks" ? "#stocks" : "#fx");
    } catch {
      // ignore history errors
    }
  }

  function renderWatchlist() {
    const tbody = document.getElementById("stock-watchlist-body");
    const countEl = document.getElementById("stock-watchlist-count");
    if (!tbody) return;

    const filtered =
      activeMarketFilter === "ALL"
        ? watchlist
        : watchlist.filter((item) => item.market === activeMarketFilter);

    if (countEl) {
      countEl.textContent = `${filtered.length} 隻自選股`;
    }

    if (!filtered.length) {
      tbody.innerHTML = `<tr><td colspan="7" style="text-align:center; padding:26px; color:var(--text-muted);">暫無此市場嘅自選股，可於上方輸入股票代號新增。</td></tr>`;
      return;
    }

    tbody.innerHTML = filtered
      .map(
        (item) => `<tr>
        <td>
          <div class="ccy-cell">
            <span class="ccy-badge">${escapeHtml(item.market)}</span>
            <div class="ccy-names">
              <span class="ccy-name-primary mono">${escapeHtml(item.symbol)}</span>
              <span class="ccy-name-secondary">${escapeHtml(item.name || "自訂股票")}</span>
            </div>
          </div>
        </td>
        <td class="mono rate-na">待接駁 API</td>
        <td class="mono rate-na">—</td>
        <td class="mono">${item.target ? escapeHtml(item.target) : "—"}</td>
        <td><span class="badge badge-neutral">外殼預備中</span></td>
        <td style="text-align:left; color:var(--text-secondary);">${escapeHtml(item.note || "—")}</td>
        <td>
          <div class="row-actions">
            <button type="button" class="btn btn-sm js-stock-select" data-symbol="${escapeHtml(item.symbol)}">圖表</button>
            <button type="button" class="btn btn-sm js-stock-remove" data-symbol="${escapeHtml(item.symbol)}" aria-label="移除">✕</button>
          </div>
        </td>
      </tr>`
      )
      .join("");
  }

  function init() {
    loadWatchlist();

    document.querySelectorAll(".workspace-tab").forEach((btn) => {
      btn.addEventListener("click", () => switchWorkspaceTab(btn.dataset.workspaceTab));
    });

    document.querySelectorAll("[data-stock-market]").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("[data-stock-market]").forEach((b) => b.classList.remove("is-active"));
        btn.classList.add("is-active");
        activeMarketFilter = btn.dataset.stockMarket;
        renderWatchlist();
      });
    });

    document.querySelectorAll("[data-stock-range]").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("[data-stock-range]").forEach((b) => b.classList.remove("is-active"));
        btn.classList.add("is-active");
        const rangeLbl = document.getElementById("stock-chart-range-label");
        if (rangeLbl) rangeLbl.textContent = btn.dataset.stockRange;
      });
    });

    document.getElementById("stock-add-form")?.addEventListener("submit", (e) => {
      e.preventDefault();
      const symInput = document.getElementById("stock-symbol-input");
      const nameInput = document.getElementById("stock-name-input");
      const targetInput = document.getElementById("stock-target-input");

      const symbol = (symInput?.value || "").trim().toUpperCase();
      if (!symbol) return;

      const market = detectMarket(symbol);
      const name = (nameInput?.value || "").trim() || symbol;
      const target = (targetInput?.value || "").trim();

      watchlist = [
        { symbol, market, name, target, note: "已儲存於本地清單" },
        ...watchlist.filter((w) => w.symbol !== symbol),
      ];
      saveWatchlist();
      if (symInput) symInput.value = "";
      if (nameInput) nameInput.value = "";
      if (targetInput) targetInput.value = "";
      renderWatchlist();
    });

    document.getElementById("stock-watchlist-body")?.addEventListener("click", (e) => {
      const rm = e.target.closest(".js-stock-remove");
      if (rm) {
        watchlist = watchlist.filter((w) => w.symbol !== rm.dataset.symbol);
        saveWatchlist();
        renderWatchlist();
        return;
      }
      const sel = e.target.closest(".js-stock-select");
      if (sel) {
        const title = document.getElementById("stock-chart-active-symbol");
        if (title) title.textContent = sel.dataset.symbol;
      }
    });

    renderWatchlist();

    if (window.location.hash === "#stocks") {
      switchWorkspaceTab("stocks");
    }
  }

  document.addEventListener("DOMContentLoaded", init);
})();
