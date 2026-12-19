# 102 課程第七組 ＆ 全組別 PK 投資戰情室（互動簡報與神龍擺尾回測系統）

🌐 **線上互動展示網址（GitHub Pages）**：**[https://weichen5700.github.io/course102-group7-strategy-lab/](https://weichen5700.github.io/course102-group7-strategy-lab/)**

本專案為 **102 投資策略課程分組 PK 競賽（第七組主場：`2020/01 – 2026/11`，初始本金 100 萬美金）** 之完整量化查核、跨資產動態移轉（神龍擺尾）回測與上台互動式簡報系統。除了完成第七組主場任務外，亦同步涵蓋第 1～9 組全部四種課堂競賽區間與 2000–2026（27 年）全歷史壓力測試。

---

## ✨ 系統三大展示模式

1. **🎬 上台 PPT（PowerPoint，簡報投影片模式）互動播放（含重點聚焦動畫）**
   - 內建 **8 張高對比課堂競賽投影片**，支援全螢幕投影與鍵盤 `空白鍵` / `→` 逐步推進**聚光燈高亮（Spotlight Highlight）動畫**。
   - **第 6 頁內建現場挑戰面板**：可於簡報現場即時切換「書上經典 `-38%`」vs「現代救市甜蜜點 `-28% / -30%`」、「台美雙引擎各自觸發」與「轉買 `QQQ`（Invesco QQQ Trust，那斯達克 100 科技成長指數股票型基金）或 `SPMO`（Invesco S&P 500 Momentum ETF，標普 500 動能因子指數股票型基金）」，即時展示期末美金與觸發次數變化。

2. **🧪 全組別互動戰情回測實驗室（支線一 ＆ 支線二全題庫）**
   - **五種歷史情境自由切換**：
     - **支線一（第七組主場）**：`2020/01 – 2026/11`（涵蓋新冠肺炎熔斷、俄烏戰爭、暴力升息、關稅戰、AI（Artificial Intelligence，人工智慧）狂潮）
     - **支線二（第 1、2 組）**：`2015/05 – 2023/01`（2016 股市修正至 2022 股債雙殺末期）
     - **支線二（第 3、4 組）**：`2018/01 – 2023/01`（涵蓋美中貿易戰、新冠肺炎、暴力升息）
     - **支線二（第 8、9 組）**：`2015/05 – 2026/11`（11.5 年完整跨週期長跑）
     - **支線三（27 年全歷史）**：`2000/01 – 2026/11`（涵蓋 2000 網路泡沫 `-47%` 與 2008 金融海嘯 `-55%`）
   - **九大跨學派資產自由配比**：`SPY`（SPDR S&P 500 ETF Trust，美國標普 500 ETF）、`0050`（元大台灣卓越 50 ETF，支援 USD（United States Dollar，美元）真實換匯與 TWD（New Taiwan Dollar，新臺幣）原幣雙口徑）、`QQQ`（科技攻擊箭頭）、`SPMO`（動能學派）、`SPLV`（Invesco S&P 500 Low Volatility ETF，低波學派）、`1-3月 T-Bill`（US Treasury Bill，美國短期國庫券，對應 `BIL`）、`IEF`（iShares 7-10 Year Treasury Bond ETF，7-10 年期美國中期公債 ETF）、`GLD`（SPDR Gold Shares，黃金現貨 ETF）、`PDBC`（Invesco Optimum Yield Diversified Commodity Strategy No K-1 ETF，多元大宗商品策略 ETF）。
   - **直覺化「發動攻擊（神龍擺尾）」設定器與契約自動生成**：自由調整觸發跌幅、防禦資產割倉比例（25%～100%）、攻擊箭頭與收割歸隊條件，自動翻譯為可寫入報告的白話策略條文，並同步繪製**淨值曲線、CAGR（Compound Annual Growth Rate，年均複合成長率）對 MDD（Maximum Drawdown，最大回撤）雙贏落點圖、逐年實拿美金結算表與逐筆攻擊戰報**。

3. **📚 2000–2026（27 年）歷史報酬總表 ＆ 學派實戰體會圖鑑（支線三）**
   - 完整保留課堂整理之 2000–2026 六大商品年度報酬表（含資料來源考古查核說明），並排擴充 `0050 (USD)`、`QQQ`、`SPMO`、`SPLV` 共 10 欄 × 27 年色階熱力表。
   - 支援一鍵匯出 **當前題目完整競賽報告（`.md`）**、**回測績效與逐年資產 CSV（Comma-Separated Values，逗號分隔值檔案）** 及 **自訂策略配置 JSON（JavaScript Object Notation，輕量級資料交換格式）**。

---

## 📂 專案目錄結構

```text
├── index.html                                      # GitHub Pages 線上互動展示入口
├── 102課程_全組PK戰情與簡報系統_單檔離線版.html     # 單一檔案隨身離線版（免網路雙擊即開）
├── site/                                           # 前端模組化原始碼
│   ├── index.html                                  # 語意化介面結構
│   ├── styles.css                                  # 響應式戰情室與 PPT 聚光燈動畫樣式
│   ├── engine.js                                   # 前端毫秒級逐日回測與神龍攻擊模擬引擎
│   ├── charts.js                                   # 高解析 Canvas 圖表、直接標示、跑分排行與簡報圖表引擎
│   ├── app.js                                      # 互動圖例、簡報控制、JSON 預覽與報告匯出邏輯
│   └── data.js                                     # 經交叉查核之 1999-12-31 至 2026-12-11 日線資料集
├── src/                                            # Python 資料查核與回測驗證管線
│   ├── 01_fetch_and_audit_data.py                  # 歷史行情抓取與課堂財表逐年查核腳本
│   ├── 02_backtest_strategies.py                   # 第七組 23 組策略基準與雙引擎神龍回測
│   ├── 03_generate_svg_charts.py                   # 靜態向量圖表生成腳本
│   ├── 04_build_full_dataset.py                    # 九大資產與五大情境前端資料集建置腳本
│   └── 05_bundle_and_verify.py                     # 單檔封裝與自動化完整性驗證腳本
├── data/                                           # 查核比對表與回測輸出 CSV / JSON
└── reports/                                        # 第七組完整競賽書面研究報告與 SVG 圖表
    └── 第七組_102課程PK作業完整研究報告.md
```

---

## 🚀 本機執行與重新建置方式

- **直接開啟展示**：直接以瀏覽器開啟 `102課程_全組PK戰情與簡報系統_單檔離線版.html`，或透過靜態伺服器瀏覽 `index.html`。
- **重新執行資料查核與打包**（需 Python 3.11+、`pandas`、`numpy`）：
  ```bash
  python src/01_fetch_and_audit_data.py
  python src/02_backtest_strategies.py
  python src/04_build_full_dataset.py
  python src/05_bundle_and_verify.py
  ```
