# HSBC 匯率監察空間 (HSBC HK FX Rate Monitor)

實時監察香港滙豐（HSBC HK）**全部 13 種外幣兌港元（HKD）** 及 **紐西蘭元（NZD）兌其他全部 13 種 HSBC 貨幣** 的電匯（TT）與現鈔（Notes）牌價，配備 **14 貨幣換算器（含 HSBC Forex Club 滙豐尊尚兌匯差價折扣）**、**目標價到價監察** 及 **7 / 30 / 90 日互動歷史走勢圖**。

---

## 官方數據源

1. **HSBC HK 官方牌價 API（繁體中文及英文雙語）**
   - `https://rbwm-api.hsbc.com.hk/digital-pws-tools-investments-eapi-prod-proxy/v1/investments/exchange-rate?locale=zh_HK`
   - `https://rbwm-api.hsbc.com.hk/digital-pws-tools-investments-eapi-prod-proxy/v1/investments/exchange-rate?locale=en_HK`
   - 抓取全部 13 種外幣（`USD`, `AUD`, `CAD`, `EUR`, `JPY`, `MYR`, `NZD`, `PHP`, `GBP`, `CNY`, `SGD`, `CHF`, `THB`）之電匯買入（`ttBuyRt`）、電匯賣出（`ttSelRt`）、現鈔買入（`bankBuyRt`）及現鈔賣出（`bankSellRt`）牌價。
2. **Frankfurter 歷史匯率 API（ECB 每日參考匯率）**
   - `https://api.frankfurter.dev/v1/`
   - 抓取近 90+ 日每日收市匯率序列，支援全部 14 種貨幣（`HKD` + 13 種外幣）任意交叉歷史走勢與分位數分析。

---

## 核心功能

- **HKD 基準牌價表**：列出港元兌全部 13 種 HSBC HK 外幣之電匯買賣、電匯差價 %、現鈔買賣、國際市場中間價及 7 日迷你走勢圖（支援 `每 1 單位` 與 `JPY/PHP/THB 每 100 單位` 切換，以及同步預覽 Forex Club 折後電匯牌價）。
- **NZD 基準交叉匯率表**：列出紐西蘭元（`NZD`）兌其他全部 13 種 HSBC 貨幣（`HKD` + 其餘 12 種外幣）之雙腿實際電匯交叉成交價、現鈔交叉價、交叉差價 % 及 7 日交叉走勢，並支援 `1 NZD = X 貨幣` ⇄ `1 貨幣 = X NZD` 一鍵切換報價方向。
- **14 貨幣智能換算器（含 HSBC Forex Club 差價折扣）**：
  - 支援全部 14 種貨幣雙向正算／反算（輸入賣出金額或期望實收金額均可即時折算）。
  - 內建 HSBC Forex Club 等級（青綠 `0%`、青銅 `5%`、白銀 `10%`、黃金 `15%`、白金 `30%`、推廣折扣券 `50%`）及 `0%–100%` 自訂差價折扣滑桿，即時計算多換／節省金額。
- **7 / 30 / 90 日互動走勢圖**：支援全部 14×14 貨幣對、滑鼠／觸控十字準線查價、HSBC 即時電匯買賣走廊虛線對照、區間高低位及近 90 日分位數評估。
- **目標價到價監察**：支援設定任意貨幣對與牌價類型之 `≤` / `≥` 到價條件，儲存在本地 `localStorage`，支援瀏覽器桌面 `Notification` 通知、提示音及 `60 秒自動監察` 即時拉取官方 API。

---

## 自動更新架構（GitHub Actions + GitHub Pages）

- 工作流程：`.github/workflows/update-fx-pages.yml`
- 排程：`cron: "0 * * * *"`（每小時整點自動執行），亦支援 `workflow_dispatch` 手動觸發及 `main` 分支推送觸發。
- 本地測試更新數據：
  ```bash
  python3 scripts/fetch_rates.py
  python3 -m http.server 8080
  ```
