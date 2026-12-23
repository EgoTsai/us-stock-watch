(() => {
  "use strict";

  const FAST_QUOTE_INTERVAL_SEC = 8;
  const FULL_SYNC_INTERVAL_SEC = 60;
  const LIVE_DATA_SYNC_TICKS = 3; // every 3 × 8s = 24s also check fresh live-data (for US Overnight & TW TWSE 5s)
  const LIVE_REPO = "EgoTsai/us-stock-watch";
  const LIVE_BRANCH = "live-data";

  const urlParams = new URLSearchParams(window.location.search);
  const initialMarket =
    urlParams.get("market") === "tw" || window.location.hash === "#tw"
      ? "tw"
      : urlParams.get("market") === "us" || window.location.hash === "#us"
      ? "us"
      : localStorage.getItem("stock_watch_market") || "us";

  const TW_CUSTOM_WL_KEY = "tw_custom_watchlist_v1";
  const US_CUSTOM_WL_KEY = "us_custom_watchlist_v1";
  const TW_STOCK_DIR_KEY = "tw_stock_dir_v1";
  const TW_STOCK_DIR_TTL_MS = 7 * 86400 * 1000;
  const TW_CHINESE_ALIASES = {
    "台積": "2330",
    "護國神山": "2330",
    "發哥": "2454",
    "海公公": "2317",
    "正二": "00631L",
    "正2": "00631L",
    "台股正二": "00631L",
    "台股正2": "00631L",
    "台灣50正二": "00631L",
    "台灣50正2": "00631L",
    "元大台灣50正二": "00631L",
    "小台積": "0052",
    "台灣50": "0050",
    "台50": "006208",
  };
  const TW_QUICK_PRESETS = [
    { code: "00631L", name: "元大台灣50正2" },
    { code: "0050", name: "元大台灣50" },
    { code: "006208", name: "富邦台50" },
    { code: "0056", name: "元大高股息" },
    { code: "00919", name: "群益台灣精選高息" },
    { code: "2330", name: "台積電" },
    { code: "2454", name: "聯發科" },
    { code: "2317", name: "鴻海" },
    { code: "2881", name: "富邦金" },
    { code: "2303", name: "聯電" },
    { code: "2603", name: "長榮" },
    { code: "2412", name: "中華電" },
  ];

  const US_BUILTIN_NAMES = {
    AAPL: "蘋果",
    AMZN: "亞馬遜",
    MSFT: "微軟",
    GOOG: "Alphabet (Google)",
    GOOGL: "Alphabet A (Google)",
    NVDA: "輝達",
    META: "Meta 平台",
    TSLA: "特斯拉",
    TSM: "台積電 ADR",
    AVGO: "博通",
    AMD: "超微半導體 (AMD)",
    MU: "美光科技",
    INTC: "英特爾",
    SPCX: "太空探索技術 (SpaceX)",
    PLTR: "Palantir (帕蘭泰爾)",
    ORCL: "甲骨文",
    NFLX: "Netflix (網飛)",
    CRM: "Salesforce (賽富時)",
    CSCO: "思科",
    QCOM: "高通",
    ASML: "艾司摩爾 (ASML)",
    ARM: "安謀 (Arm)",
    AMAT: "應用材料",
    LRCX: "科林研發",
    KLAC: "科磊",
    TXN: "德州儀器",
    CRWD: "CrowdStrike 資安",
    PANW: "Palo Alto 資安",
    UBER: "優步 (Uber)",
    ABNB: "Airbnb",
    "BRK.B": "波克夏 B",
    COST: "好市多",
    WMT: "沃爾瑪",
    JPM: "摩根大通",
    GS: "高盛",
    V: "Visa",
    MA: "萬事達卡",
    LLY: "禮來製藥",
    UNH: "聯合健康",
    KO: "可口可樂",
    MCD: "麥當勞",
    DIS: "迪士尼",
    NKE: "耐吉 (Nike)",
    SBUX: "星巴克",
    MSTR: "Strategy (微策略)",
    COIN: "Coinbase",
    HOOD: "Robinhood",
    SMCI: "美超微電腦",
    APP: "AppLovin",
    VOO: "Vanguard 標普500 ETF",
    SPY: "SPDR 標普500 ETF",
    QQQ: "Invesco 納指100 ETF",
    QQQM: "Invesco 迷你納指100",
    VTI: "Vanguard 全美股市 ETF",
    VT: "Vanguard 全世界股票 ETF",
    XLV: "SPDR 醫療保健龍頭 ETF",
    VHT: "Vanguard 全美醫療 ETF",
    IHI: "iShares 醫療器材／手術機器人 ETF",
    GRID: "First Trust 智慧電網基建 ETF",
    BOTZ: "Global X 機器人與物理AI ETF",
    IBB: "iShares 生技龍頭 ETF",
    XBI: "SPDR 生技等權重 ETF",
    CEG: "Constellation 核能電力",
    ANT: "Anthropic (AI 模型)",
    TMO: "賽默飛世爾 (生命科學工具)",
    DHR: "丹納赫 (生技工具)",
    CRL: "查爾斯河實驗室 (CRO)",
    IQV: "IQVIA (臨床試驗 CRO)",
    SMH: "VanEck 半導體龍頭 ETF",
    SOXX: "iShares 費城半導體 ETF",
    SCHD: "Schwab 美國高股息 ETF",
    TLT: "iShares 20年美債 ETF",
    SGOV: "iShares 0-3月短債 ETF",
    TQQQ: "ProShares 納指3倍做多",
    SOXL: "Direxion 半導體3倍做多",
    BOXX: "Alpha Architect 箱型套利現金池",
    IAU: "iShares 黃金信託 ETF",
    GLD: "SPDR 黃金 ETF",
    IBIT: "iShares 比特幣信託 ETF",
    UCO: "ProShares 兩倍做多原油",
    "CL=F": "NYMEX WTI 輕原油期貨",
    "^VIX": "CBOE 波動率恐慌指數",
  };

  const US_CHINESE_ALIASES = {
    "蘋果": "AAPL",
    "亞馬遜": "AMZN",
    "微軟": "MSFT",
    "谷歌": "GOOG",
    "GOOGLE": "GOOG",
    "輝達": "NVDA",
    "英偉達": "NVDA",
    "臉書": "META",
    "特斯拉": "TSLA",
    "台積電": "TSM",
    "台積": "TSM",
    "台積電ADR": "TSM",
    "博通": "AVGO",
    "超微": "AMD",
    "美光": "MU",
    "英特爾": "INTC",
    "太空": "SPCX",
    "星鏈": "SPCX",
    "SPACEX": "SPCX",
    "帕蘭泰爾": "PLTR",
    "甲骨文": "ORCL",
    "網飛": "NFLX",
    "賽富時": "CRM",
    "思科": "CSCO",
    "高通": "QCOM",
    "艾司摩爾": "ASML",
    "安謀": "ARM",
    "應材": "AMAT",
    "應用材料": "AMAT",
    "科林": "LRCX",
    "科磊": "KLAC",
    "德儀": "TXN",
    "波克夏": "BRK.B",
    "巴菲特": "BRK.B",
    "好市多": "COST",
    "沃爾瑪": "WMT",
    "摩根大通": "JPM",
    "高盛": "GS",
    "禮來": "LLY",
    "可口可樂": "KO",
    "麥當勞": "MCD",
    "迪士尼": "DIS",
    "優步": "UBER",
    "微策略": "MSTR",
    "美超微": "SMCI",
    "標普": "VOO",
    "標普500": "VOO",
    "那指": "QQQ",
    "納指": "QQQ",
    "那指100": "QQQ",
    "納指100": "QQQ",
    "那指正三": "TQQQ",
    "三倍那指": "TQQQ",
    "費半正三": "SOXL",
    "半導體正三": "SOXL",
    "半導體": "SMH",
    "半導體ETF": "SMH",
    "醫療": "XLV",
    "醫療保健": "XLV",
    "醫材": "IHI",
    "手術機器人": "IHI",
    "電網": "GRID",
    "電力": "GRID",
    "核電": "CEG",
    "機器人": "BOTZ",
    "全世界": "VT",
    "全球": "VT",
    "生技": "IBB",
    "費半": "SOXX",
    "高股息": "SCHD",
    "美債": "TLT",
    "長債": "TLT",
    "20年美債": "TLT",
    "短債": "SGOV",
    "現金池": "BOXX",
    "黃金": "IAU",
    "比特幣": "IBIT",
    "原油": "CL=F",
    "油價": "CL=F",
    "恐慌": "^VIX",
    "波動率": "^VIX",
    "VIX": "^VIX",
  };

  const US_QUICK_PRESETS = [
    { code: "AAPL", name: "蘋果" },
    { code: "AMZN", name: "亞馬遜" },
    { code: "NVDA", name: "輝達" },
    { code: "GOOG", name: "Alphabet" },
    { code: "MSFT", name: "微軟" },
    { code: "TSM", name: "台積電 ADR" },
    { code: "TSLA", name: "特斯拉" },
    { code: "PLTR", name: "Palantir" },
    { code: "SMH", name: "半導體 ETF" },
    { code: "VOO", name: "標普500 ETF" },
    { code: "QQQ", name: "納指100 ETF" },
    { code: "XLV", name: "醫療保健 ETF" },
    { code: "IHI", name: "醫材機器人 ETF" },
    { code: "GRID", name: "智慧電網 ETF" },
    { code: "BOTZ", name: "物理AI機器人" },
    { code: "VT", name: "全世界 ETF" },
    { code: "TLT", name: "20年美債" },
  ];

  const RECOMMENDED_US_ETFS = [
    { code: "XLV", symbol: "XLV", name: "SPDR 醫療保健龍頭 ETF", enName: "HEALTH CARE SELECT SECTOR SPDR", marketType: "us" },
    { code: "IHI", symbol: "IHI", name: "iShares 醫療器材／手術機器人 ETF", enName: "ISHARES U.S. MEDICAL DEVICES ETF", marketType: "us" },
    { code: "GRID", symbol: "GRID", name: "First Trust 智慧電網基建 ETF", enName: "FIRST TRUST SMART GRID INFRA ETF", marketType: "us" },
    { code: "BOTZ", symbol: "BOTZ", name: "Global X 機器人與物理AI ETF", enName: "GLOBAL X ROBOTICS & AI ETF", marketType: "us" },
    { code: "VT", symbol: "VT", name: "Vanguard 全世界股票 ETF", enName: "VANGUARD TOTAL WORLD STOCK ETF", marketType: "us" },
    { code: "SMH", symbol: "SMH", name: "VanEck 半導體龍頭 ETF", enName: "VANECK SEMICONDUCTOR ETF", marketType: "us" },
  ];
  const US_ETF_SYNC_FLAG = "us_rec_etf_sync_20261223";
  const BUYZONE_NOTIFY_KEY = "stock_watch_bz_notify_v1";
  const BUYZONE_NOTIFIED_DAY_KEY = "stock_watch_bz_notified_day_v1";

  function loadSavedTwCustomList() {
    try {
      const raw = localStorage.getItem(TW_CUSTOM_WL_KEY);
      if (!raw) return null;
      const arr = JSON.parse(raw);
      if (!Array.isArray(arr)) return null;
      return arr
        .filter((x) => x && x.code)
        .map((x) => {
          const code = String(x.code).trim().toUpperCase().replace(/\.(TW|TWO)$/i, "");
          const mType = x.marketType === "tpex" ? "tpex" : "twse";
          return {
            code,
            symbol: x.symbol || `${code}.${mType === "tpex" ? "TWO" : "TW"}`,
            name: String(x.name || code),
            enName: String(x.enName || x.name || code),
            marketType: mType,
          };
        });
    } catch {
      return null;
    }
  }

  function loadSavedUsCustomList() {
    try {
      const raw = localStorage.getItem(US_CUSTOM_WL_KEY);
      if (!raw) return null;
      const arr = JSON.parse(raw);
      if (!Array.isArray(arr)) return null;
      const list = arr
        .filter((x) => x && (x.symbol || x.code))
        .map((x) => {
          const sym = String(x.symbol || x.code).trim().toUpperCase();
          const code = String(x.code || (sym === "^VIX" ? "VIX" : sym === "CL=F" ? "CL @NYMEX" : sym)).trim();
          return {
            code,
            symbol: sym,
            name: String(x.name || US_BUILTIN_NAMES[sym] || code),
            enName: String(x.enName || x.name || sym),
            marketType: "us",
          };
        });
      // One-time merge of newly added recommended ETFs into existing saved custom US watchlist
      if (!localStorage.getItem(US_ETF_SYNC_FLAG)) {
        const existingSyms = new Set(list.map((x) => x.symbol));
        for (const item of list) {
          const rec = RECOMMENDED_US_ETFS.find((r) => r.symbol === item.symbol);
          if (rec && !/[\u4e00-\u9fff]/.test(item.name)) {
            item.name = rec.name;
          }
        }
        const toInsert = RECOMMENDED_US_ETFS.filter((r) => !existingSyms.has(r.symbol)).map((r) => ({ ...r }));
        if (toInsert.length) {
          const qqqIdx = list.findIndex((x) => x.symbol === "QQQ");
          if (qqqIdx >= 0) list.splice(qqqIdx + 1, 0, ...toInsert);
          else list.push(...toInsert);
        }
        localStorage.setItem(US_CUSTOM_WL_KEY, JSON.stringify(list));
        localStorage.setItem(US_ETF_SYNC_FLAG, "1");
      }
      return list;
    } catch {
      return null;
    }
  }

  const state = {
    market: initialMarket === "tw" ? "tw" : "us",
    cache: {
      us: { baseQuotes: null, quotes: null, insights: null, flash: null, realtime: false },
      tw: { baseQuotes: null, quotes: null, insights: null, flash: null, realtime: false },
    },
    customTwList: loadSavedTwCustomList(),
    customTwData: new Map(),
    customUsList: loadSavedUsCustomList(),
    customUsData: new Map(),
    customHydrating: new Set(),
    twStockDirectory: null,
    twDirPromise: null,
    twSuggestItems: [],
    twSuggestActiveIdx: -1,
    twEditingCode: null,
    usSuggestTimer: null,
    usSuggestSeq: 0,
    baseQuotesData: null,
    quotesData: null,
    insightsData: null,
    flashData: null,
    flashPaused: false,
    flashDrawerOpen: false,
    flashFilter: "all",
    indexDetailsOpen: false,
    forecastDrawerOpen: false,
    forecastActiveSymbol: "",
    activeFilter: "all",
    searchQuery: "",
    sortBy: "default",
    expandAll: false,
    expandedSymbols: new Set(),
    theme: localStorage.getItem("us_watch_theme") || "light",
    secondsLeft: FAST_QUOTE_INTERVAL_SEC,
    fullSyncSecondsLeft: FULL_SYNC_INTERVAL_SEC,
    fastTickCount: 0,
    isRefreshing: false,
    pendingMarketReload: false,
    isFastTicking: false,
    realtimeActive: false,
    buyZoneNotifyEnabled: localStorage.getItem(BUYZONE_NOTIFY_KEY) === "1",
  };

  // DOM Elements
  const elBrandTitle = document.getElementById("brand-title-text");
  const elBtnMarketUs = document.getElementById("btn-market-us");
  const elBtnMarketTw = document.getElementById("btn-market-tw");
  const elBtnQuickSwitch = document.getElementById("btn-quick-switch-market");
  const elStatusPill = document.getElementById("market-status-pill");
  const elStatusDot = document.getElementById("market-status-dot");
  const elStatusText = document.getElementById("market-status-text");
  const elQuotesUpdated = document.getElementById("quotes-updated-label");
  const elInsightsUpdated = document.getElementById("insights-updated-label");
  const elBtnRefresh = document.getElementById("btn-refresh-now");
  const elLiveSyncDot = document.getElementById("live-sync-dot");
  const elRefreshText = document.getElementById("refresh-btn-text");
  const elBtnToggleIndexDetails = document.getElementById("btn-toggle-index-details");
  const elBtnExpandAll = document.getElementById("btn-expand-all");
  const elBtnTheme = document.getElementById("btn-theme-toggle");
  const elFlashLabelTitle = document.getElementById("flash-label-title");
  const elFlashTrack = document.getElementById("flash-marquee-track");
  const elBtnFlashPause = document.getElementById("btn-flash-pause");
  const elBtnFlashDrawer = document.getElementById("btn-flash-drawer");
  const elFlashDrawerBtnText = document.getElementById("flash-drawer-btn-text");
  const elFlashDrawer = document.getElementById("flash-wire-drawer");
  const elFlashPillUrgent = document.getElementById("flash-pill-urgent");
  const elFlashPillHoldings = document.getElementById("flash-pill-holdings");
  const elFlashUpdatedNote = document.getElementById("flash-updated-note");
  const elFlashTimeline = document.getElementById("flash-timeline-list");
  const flashFilterButtons = Array.from(document.querySelectorAll(".flash-filter-pill"));
  const elThermometerCard = document.getElementById("market-thermometer-card");
  const elForecastCard = document.getElementById("market-forecast-card");
  const elHeadingIndices = document.getElementById("heading-indices");
  const elCnnFgPill = document.getElementById("cnn-fg-pill");
  const elUsErpPill = document.getElementById("us-erp-pill");
  const elIndicesSubtitle = document.getElementById("indices-subtitle");
  const elIndicesContainer = document.getElementById("indices-container");
  const elHeadingHeadlines = document.getElementById("heading-headlines");
  const elMarketHeadlines = document.getElementById("market-headlines-list");
  const elHeadingWatchlist = document.getElementById("heading-watchlist");
  const elWatchlistSubtitle = document.getElementById("watchlist-subtitle");
  const elWatchlistFilterTabs = document.getElementById("watchlist-filter-tabs");
  const elBuyZoneAlertBar = document.getElementById("buyzone-alert-bar");
  const elWatchlistRows = document.getElementById("watchlist-rows-container");
  const elHeadingCio = document.getElementById("heading-cio");
  const elCioSubtitle = document.getElementById("cio-subtitle");
  const elCioContainer = document.getElementById("cio-advisory-container");
  const elFooterColorRule = document.getElementById("footer-color-rule");
  const elFooterScheduleNote = document.getElementById("footer-schedule-note");
  const elSearchInput = document.getElementById("search-ticker-input");
  const elSortSelect = document.getElementById("sort-watchlist-select");
  const elColHeader = document.getElementById("moomoo-col-header");
  const colSortHeaders = Array.from(document.querySelectorAll(".col-sortable"));
  const elTwModal = document.getElementById("tw-watchlist-modal");
  const elTwModalTitle = document.getElementById("tw-modal-title");
  const elBtnCloseTwModal = document.getElementById("btn-close-tw-modal");
  const elBtnDoneTwModal = document.getElementById("btn-tw-modal-done");
  const elTwAddForm = document.getElementById("tw-add-ticker-form");
  const elTwAddInput = document.getElementById("tw-add-ticker-input");
  const elTwSuggestMenu = document.getElementById("tw-suggest-menu");
  const elBtnTwAddSubmit = document.getElementById("btn-tw-add-submit");
  const elTwAddStatus = document.getElementById("tw-add-status");
  const elTwQuickChips = document.getElementById("tw-quick-chips");
  const elTwModalCount = document.getElementById("tw-modal-count");
  const elTwManageList = document.getElementById("tw-manage-list");
  const elBtnTwResetDefault = document.getElementById("btn-tw-reset-default");
  const elBtnTwCopyCodes = document.getElementById("btn-tw-copy-codes");

  function formatNumber(num, decimals = 2) {
    if (num === null || num === undefined || Number.isNaN(Number(num))) return "--";
    return Number(num).toLocaleString("en-US", {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    });
  }

  function formatSignedPct(pct) {
    if (pct === null || pct === undefined || Number.isNaN(Number(pct))) return "0.00%";
    const n = Number(pct);
    return `${n >= 0 ? "+" : ""}${n.toFixed(2)}%`;
  }

  function formatSignedNum(val) {
    if (val === null || val === undefined || Number.isNaN(Number(val))) return "0.00";
    const n = Number(val);
    return `${n >= 0 ? "+" : ""}${formatNumber(n, 2)}`;
  }

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function getUpDownStroke(isUp) {
    const isTw = state.market === "tw";
    if (isTw) {
      return isUp ? "#ef4444" : "#10b981";
    }
    return isUp ? "#10b981" : "#ef4444";
  }

  function getUpDownRgba(isUp, alpha) {
    const isTw = state.market === "tw";
    const useRed = isTw ? isUp : !isUp;
    return useRed ? `rgba(239, 68, 68, ${alpha})` : `rgba(16, 185, 129, ${alpha})`;
  }

  function applyTheme(theme) {
    state.theme = theme;
    document.documentElement.setAttribute("data-theme", theme);
    localStorage.setItem("us_watch_theme", theme);
    if (elBtnTheme) elBtnTheme.textContent = theme === "dark" ? "淺色" : "深色";
    if (state.quotesData?.indices) {
      requestAnimationFrame(() => drawAllIndexCharts(getOrderedIndices(state.quotesData.indices)));
    }
  }

  function isPinnedRow() {
    return false;
  }

  function syncSortOptionsForMarket() {
    if (!elSortSelect) return;
    const opts = [
      { value: "default", label: "排序：預設順序" },
      { value: "change-desc", label: "漲跌幅：漲 ➔ 跌" },
      { value: "change-asc", label: "漲跌幅：跌 ➔ 漲" },
      { value: "price-desc", label: "最新價：高 ➔ 低" },
      { value: "price-asc", label: "最新價：低 ➔ 高" },
      { value: "buy-desc", label: "投資長星級：高星低接優先 ➔ 低星" },
      { value: "sell-desc", label: "投資長星級：低星警戒優先 ➔ 高星" },
      { value: "symbol-asc", label: "代號：A ➔ Z" },
      { value: "symbol-desc", label: "代號：Z ➔ A" },
    ];
    if (state.sortBy.startsWith("all-")) {
      state.sortBy = state.sortBy.replace("all-", "");
    }
    elSortSelect.innerHTML = opts
      .map((o) => `<option value="${o.value}">${escapeHtml(o.label)}</option>`)
      .join("");
    elSortSelect.value = state.sortBy;
  }

  function renderFilterTabsForMarket() {
    if (!elWatchlistFilterTabs) return;
    const rawList = state.quotesData?.watchlist || [];
    const total = rawList.length;
    const isTw = state.market === "tw";
    state.activeFilter = "all";
    const customList = isTw ? state.customTwList : state.customUsList;
    const cnt = Array.isArray(customList) ? customList.length : total || (isTw ? 16 : 21);
    elWatchlistFilterTabs.innerHTML = `<button type="button" class="btn btn-manage-wl" id="btn-manage-watchlist">✏️ 新增修改觀察名單 (${cnt})</button>`;
  }

  function applyMarketStaticLabels() {
    const isTw = state.market === "tw";
    document.documentElement.setAttribute("data-market", state.market);
    localStorage.setItem("stock_watch_market", state.market);

    if (elBrandTitle) {
      elBrandTitle.textContent = isTw ? "台股即時觀察站" : "美股即時觀察站";
    }
    document.title = isTw
      ? "台股即時觀察站 — 大盤10年/5年/3年TTM本益比估值・投資長左側低接評級與價位區間"
      : "美股即時觀察站 — 大盤10年/5年/3年TTM本益比估值・投資長左側低接評級與價位區間";

    if (elBtnMarketUs) elBtnMarketUs.classList.toggle("active", !isTw);
    if (elBtnMarketTw) elBtnMarketTw.classList.toggle("active", isTw);
    if (elBtnQuickSwitch) {
      elBtnQuickSwitch.textContent = isTw ? "⇄ 切換至美股即時觀察站" : "⇄ 切換至台股即時觀察站";
      elBtnQuickSwitch.title = isTw
        ? "一鍵切換回美股即時觀察站（漲綠跌紅）"
        : "一鍵切換至台股即時觀察站（漲紅跌綠）";
    }

    if (elFlashLabelTitle) {
      elFlashLabelTitle.textContent = isTw ? "台股AI・重磅快報" : "科技30・重磅快報";
    }
    if (elFlashPillUrgent) {
      elFlashPillUrgent.textContent = isTw ? "重磅・法說・法人" : "重磅・升降息・當機";
    }
    if (elFlashPillHoldings) {
      elFlashPillHoldings.textContent = isTw ? "關聯AI核心股" : "關聯觀察名單";
    }
    if (elHeadingIndices) {
      elHeadingIndices.textContent = isTw
        ? "台股・日股・韓股大盤走勢與估值"
        : "美股三大市場走勢與估值";
    }
    if (elHeadingHeadlines) {
      elHeadingHeadlines.textContent = isTw ? "台股頭條重點整理" : "美股頭條重點整理";
    }
    if (elHeadingWatchlist) {
      elHeadingWatchlist.textContent = isTw ? "台股自選觀察名單" : "美股自選觀察名單";
    }
    if (elWatchlistSubtitle) {
      elWatchlistSubtitle.textContent = isTw
        ? "每 8 秒自動即時同步台股盤中報價（證交所官方源 45 秒極速校正，按「立即更新」秒級直連） · 點擊橫列展開 6H 頭條"
        : "每 8 秒自動即時同步盤前 / 盤中 / 盤後價（夜盤 45 秒極速同步，按「立即更新」秒級直連） · 點擊橫列展開 6H 頭條";
    }
    if (elHeadingCio) {
      elHeadingCio.textContent = isTw
        ? "投資長 (CIO & CRO) 台股觀察名單動態操作建議"
        : "投資長 (CIO & CRO) 美股觀察名單動態操作建議";
    }
    if (elCioSubtitle) {
      elCioSubtitle.textContent = isTw
        ? "依據你目前的台股自選觀察名單、加權10年/5年TTM PE、台股情緒溫度、技術位階與低接區間即時動態調整"
        : "依據你目前的美股自選觀察名單、標普10年/5年TTM PE、美債ERP、CNN恐懼貪婪與低接區間即時動態調整";
    }
    if (elFooterColorRule) {
      elFooterColorRule.innerHTML = isTw
        ? `台股規範：<strong style="color: var(--up-text)">紅色＝上漲</strong> · <strong style="color: var(--down-text)">綠色＝下跌</strong> ｜ 估值／評級：<strong style="color: var(--val-bargain-text)">綠燈＝偏低可低接</strong> · <strong style="color: var(--val-expensive-text)">紅燈＝偏高勿追</strong>`
        : `美股規範：<strong style="color: var(--up-text)">綠色＝上漲</strong> · <strong style="color: var(--down-text)">紅色＝下跌</strong> ｜ 估值／評級：<strong style="color: var(--val-bargain-text)">綠燈＝偏低可低接</strong> · <strong style="color: var(--val-expensive-text)">紅燈＝偏高勿追</strong>`;
    }
    if (elFooterScheduleNote) {
      elFooterScheduleNote.textContent = isTw
        ? "排程：瀏覽器每 8 秒即時跳價 · 後台每 45 秒同步台股證交所官方行情 · 10Y/5Y/3Y TTM PE 估值與投資長評級每 6 小時更新"
        : "排程：瀏覽器每 8 秒即時跳價 · 後台每 45 秒同步美股夜盤與盤前/盤後 · 10Y/5Y/3Y TTM PE 估值與投資長評級定時更新";
    }
    syncSortOptionsForMarket();
  }

  async function switchMarket(targetMarket) {
    const next = targetMarket === "tw" ? "tw" : "us";
    if (state.market === next && state.quotesData) return;

    state.market = next;
    state.activeFilter = "all";
    state.forecastActiveSymbol = "";
    state.expandedSymbols.clear();
    closeTwWatchlistModal();
    applyMarketStaticLabels();

    const cached = state.cache[next];
    if (cached && cached.quotes) {
      state.baseQuotesData = cached.baseQuotes;
      state.quotesData = cached.quotes;
      state.insightsData = cached.insights;
      state.flashData = cached.flash;
      state.realtimeActive = cached.realtime;
      applyCustomWatchlist(state.quotesData, next);
      syncCustomInsightsIntoState();
      renderFilterTabsForMarket();
      renderHeaderMeta();
      renderFlashWire();
      renderIndices();
      renderMarketHeadlines();
      renderWatchlist();
      renderCioAdvisory();
      hydrateMissingCustomTickers();
      await hydrateUntranslatedDom();
      if (state.isRefreshing) {
        state.pendingMarketReload = true;
      } else {
        loadAllData(false);
      }
    } else if (state.isRefreshing) {
      state.pendingMarketReload = true;
    } else {
      await loadAllData(false);
    }
  }

  function sessionBadgeClass(sessionStr) {
    if (!sessionStr) return "post";
    if (sessionStr.includes("夜盤")) return "overnight";
    if (sessionStr.includes("盤前") || sessionStr.includes("試撮")) return "pre";
    if (sessionStr.includes("盤中")) return "regular";
    return "post";
  }

  function computeLiveMarketStatus() {
    if (state.market === "tw") {
      try {
        const now = new Date();
        const parts = new Intl.DateTimeFormat("en-US", {
          timeZone: "Asia/Taipei",
          weekday: "short",
          hour: "2-digit",
          minute: "2-digit",
          hour12: false,
        }).formatToParts(now);
        const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
        const wd = map.weekday;
        const hm = parseInt(map.hour, 10) * 60 + parseInt(map.minute, 10);

        if (wd === "Sat" || wd === "Sun") {
          return { text: "台股休市", detail: "台股週末休市 · 顯示最新收盤報價", active: false };
        }
        if (hm >= 510 && hm < 540) {
          return { text: "台股盤前", detail: "台股盤前試撮合中 (08:30–09:00 TW)", active: true };
        }
        if (hm >= 540 && hm < 810) {
          return { text: "台股盤中", detail: "台股正規盤交易中 (09:00–13:30 TW)", active: true };
        }
        if (hm >= 810 && hm < 870) {
          return { text: "台股盤後", detail: "台股盤後定價交易中 (13:30–14:30 TW)", active: false };
        }
        return { text: "台股收盤", detail: "台股已收盤 · 顯示最新收盤與美股ADR連動", active: false };
      } catch {
        return {
          text: "台股監控中",
          detail: state.quotesData?.marketSession?.statusText || "台股市場監控中",
          active: false,
        };
      }
    }

    try {
      const now = new Date();
      const parts = new Intl.DateTimeFormat("en-US", {
        timeZone: "America/New_York",
        weekday: "short",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      }).formatToParts(now);
      const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
      const wd = map.weekday;
      const hm = parseInt(map.hour, 10) * 60 + parseInt(map.minute, 10);

      if (wd === "Sat") return { text: "美股休市", detail: "美股週末休市 · 顯示最新盤後價", active: false };
      if (wd === "Sun") {
        return hm >= 1200
          ? { text: "美股夜盤中", detail: "美股夜盤交易中 (Overnight)", active: true }
          : { text: "美股休市", detail: "美股週末休市 · 週日 20:00 ET 夜盤開盤", active: false };
      }
      if (hm < 240) return { text: "美股夜盤中", detail: "美股夜盤交易中 (Overnight)", active: true };
      if (hm < 570) return { text: "美股盤前中", detail: "美股盤前交易中 (Pre-Market)", active: true };
      if (hm < 960) return { text: "美股正規盤", detail: "美股正規盤交易中 (09:30–16:00 ET)", active: true };
      if (hm < 1200) return { text: "美股盤後中", detail: "美股盤後交易中 (After-Hours)", active: true };
      if (wd === "Fri") return { text: "美股休市", detail: "美股週末休市 · 顯示週五盤後價", active: false };
      return { text: "美股夜盤中", detail: "美股夜盤交易中 (Overnight)", active: true };
    } catch {
      return {
        text: "美股監控中",
        detail: state.quotesData?.marketSession?.statusText || "美股市場監控中",
        active: false,
      };
    }
  }

  function extractShortClockHm(str) {
    const m = String(str || "").match(/(\d{2}:\d{2})/);
    return m ? m[1] : "--:--";
  }

  function renderHeaderMeta() {
    const status = computeLiveMarketStatus();
    if (elStatusText) elStatusText.textContent = status.text;
    if (elStatusDot) elStatusDot.classList.toggle("active", status.active);
    if (elStatusPill) elStatusPill.title = status.detail || status.text;

    const modeTag = state.realtimeActive ? "8秒即時直連" : "45秒背景同步";
    const qUpd = state.quotesData?.updatedAtTW || "--";
    const iUpd = state.insightsData?.updatedAtTW || "--";
    const hm = extractShortClockHm(qUpd);
    const isLiveAny = status.active || state.realtimeActive;

    if (elLiveSyncDot) elLiveSyncDot.classList.toggle("live", isLiveAny);
    if (elRefreshText && !state.isRefreshing) {
      elRefreshText.textContent = `${hm} ${isLiveAny ? "即時" : "收盤"}`;
    }
    if (elBtnRefresh) {
      const indices = getOrderedIndices(state.quotesData?.indices || []);
      const sessionDate = indices.reduce((mx, x) => ((x.sessionDate || "") > mx ? x.sessionDate : mx), "");
      const futSess = state.market !== "tw" ? getUsFuturesSessionStatus() : null;
      const futTime = state.market !== "tw" ? indices.find((x) => x.futures?.lastTimeET)?.futures?.lastTimeET : "";
      const sessLine = sessionDate
        ? `交易日：${sessionDate}${futSess?.isLive && futTime ? ` · ${futSess.fullLabel}即時 (${futTime} ET)` : ""}`
        : "";
      const secLeft = String(Math.max(0, state.secondsLeft)).padStart(2, "0");
      elBtnRefresh.title = [
        `股價更新：${qUpd}（${modeTag}）`,
        `頭條 / 情緒：${iUpd}（6H 同步）`,
        sessLine,
        `自動刷新倒數 ${secLeft}s · 點擊立即手動更新`,
      ]
        .filter(Boolean)
        .join("\n");
    }

    if (elQuotesUpdated && state.quotesData?.updatedAtTW) {
      elQuotesUpdated.textContent = `股價更新：${state.quotesData.updatedAtTW} (${modeTag})`;
    }
    if (elInsightsUpdated && state.insightsData?.updatedAtTW) {
      elInsightsUpdated.textContent =
        state.market === "tw"
          ? `頭條/情緒：${state.insightsData.updatedAtTW} (6H同步)`
          : `頭條/情緒：${state.insightsData.updatedAtTW} (6H/開盤前10分)`;
    }
  }

  function hmToMinutes(hmStr) {
    if (!hmStr || typeof hmStr !== "string" || !hmStr.includes(":")) return null;
    const [hh, mm] = hmStr.split(":").map((n) => parseInt(n, 10));
    if (Number.isNaN(hh) || Number.isNaN(mm)) return null;
    return hh * 60 + mm;
  }

  function parseSessionMinutesFromOpen(hmStr, openHm = "09:30", closeHm = "16:00") {
    const cur = hmToMinutes(hmStr);
    const openM = hmToMinutes(openHm);
    const closeM = hmToMinutes(closeHm);
    if (cur === null || openM === null || closeM === null || closeM <= openM) return null;
    return Math.max(0, Math.min(closeM - openM, cur - openM));
  }

  function getAsianIndexSessionState(sym) {
    try {
      const parts = new Intl.DateTimeFormat("en-US", {
        timeZone: "Asia/Taipei",
        weekday: "short",
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      }).formatToParts(new Date());
      const m = Object.fromEntries(parts.map((p) => [p.type, p.value]));
      if (m.weekday === "Sat" || m.weekday === "Sun") return { isLive: false, inLunch: false };
      const hm = parseInt(m.hour, 10) * 60 + parseInt(m.minute, 10);
      if (sym === "^N225") {
        if (hm >= 632 && hm < 690) return { isLive: false, inLunch: true };
        return { isLive: (hm >= 480 && hm < 632) || (hm >= 690 && hm < 872), inLunch: false };
      }
      if (sym === "^KS11") {
        return { isLive: hm >= 480 && hm < 872, inLunch: false };
      }
      return { isLive: hm >= 540 && hm < 812, inLunch: false };
    } catch {
      return { isLive: false, inLunch: false };
    }
  }

  function computeTwMarketSentiment() {
    const indices = state.quotesData?.indices || [];
    const taiex = indices.find((x) => x.symbol === "^TWII") || {};
    const taiexChg = Number(taiex.changePct) || 0;
    const twPe = state.insightsData?.indexValuations?.["^TWII"] || {};
    const peDiff = Number(twPe.diffPct) || 0;

    // Market breadth from full TW base watchlist (or current watchlist)
    const refList =
      state.quotesData?.watchlist ||
      state.cache.tw.baseQuotes?.watchlist ||
      [];
    const valid = refList.filter((s) => Number(s.price) > 0);
    const upCnt = valid.filter((s) => Number(s.changePct) > 0).length;
    const flatCnt = valid.filter((s) => Math.abs(Number(s.changePct) || 0) < 0.005).length;
    const breadthPct = valid.length ? ((upCnt + flatCnt * 0.5) / valid.length) * 100 : 50;

    // Average RSI across TW stocks (if available)
    const insStocks = state.insightsData?.stocks || {};
    const rsis = Object.values(insStocks)
      .map((x) => Number(x?.cioSignal?.rsi14))
      .filter((v) => Number.isFinite(v) && v > 0);
    const avgRsi = rsis.length ? rsis.reduce((a, b) => a + b, 0) / rsis.length : 50;

    // Composite 0-100 Taiwan Market Sentiment (higher = hotter/greedier, lower = more fearful/bargain)
    const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
    const peSub = clamp(50 + peDiff * 1.15, 10, 92);
    const chgSub = clamp(50 + taiexChg * 11.5, 8, 94);
    const breadthSub = clamp(breadthPct, 5, 95);
    const rsiSub = clamp(avgRsi, 15, 85);

    const score = clamp(
      peSub * 0.34 + chgSub * 0.28 + breadthSub * 0.22 + rsiSub * 0.16,
      5,
      95
    );

    let ratingZh = "中性";
    let tone = "neutral";
    if (score <= 25) {
      ratingZh = "極度恐懼";
      tone = "fear-extreme";
    } else if (score <= 43) {
      ratingZh = "恐懼";
      tone = "fear";
    } else if (score <= 57) {
      ratingZh = "中性";
      tone = "neutral";
    } else if (score <= 74) {
      ratingZh = "貪婪偏熱";
      tone = "high";
    } else {
      ratingZh = "極度貪婪";
      tone = "expensive";
    }

    const peStr = twPe.currentPe
      ? `大盤PE ${Number(twPe.currentPe).toFixed(1)}x(${peDiff >= 0 ? "+" : ""}${peDiff.toFixed(1)}%)`
      : "大盤PE --";
    const summary = `台股專屬情緒溫度（非美股CNN）｜加權 ${formatSignedPct(taiexChg)} · ${peStr} · 盤面寬度 ${Math.round(breadthPct)}%偏多 · 均RSI ${Math.round(avgRsi)}`;
    return { score: Math.round(score), ratingZh, tone, summary };
  }

  function renderCnnFearGreedPill() {
    if (!elCnnFgPill) return;
    const isTw = state.market === "tw";
    if (isTw) {
      if (elUsErpPill) elUsErpPill.hidden = true;
      if (!state.quotesData?.indices?.length) {
        elCnnFgPill.hidden = true;
        return;
      }
      const twSent = computeTwMarketSentiment();
      elCnnFgPill.className = `cnn-fg-pill ${twSent.tone}`;
      elCnnFgPill.innerHTML = `<span class="cnn-fg-dot"></span><span>台股情緒溫度：<strong>${twSent.score}</strong> ${escapeHtml(twSent.ratingZh)}</span>`;
      elCnnFgPill.title = twSent.summary;
      elCnnFgPill.hidden = false;
      return;
    }

    const fg = state.insightsData?.cnnFearGreed;
    if (!fg || fg.score === undefined || fg.score === null) {
      elCnnFgPill.hidden = true;
    } else {
      const scoreNum = Number(fg.score);
      // Map Fear -> warning red/amber (avoid painting Extreme Fear bright green!), Neutral -> slate, Greed -> teal/red-hot
      const tone =
        scoreNum <= 25
          ? "fear-extreme"
          : scoreNum <= 44
          ? "fear"
          : scoreNum <= 55
          ? "neutral"
          : scoreNum <= 74
          ? "greed"
          : "greed-extreme";
      const scoreTxt = Math.round(scoreNum);
      elCnnFgPill.className = `cnn-fg-pill ${tone}`;
      elCnnFgPill.innerHTML = `<span class="cnn-fg-dot"></span><span>CNN 恐懼貪婪：<strong>${scoreTxt}</strong> ${escapeHtml(fg.ratingZh || "")}</span>`;
      elCnnFgPill.title = `美股 CNN Fear & Greed Index：${scoreNum.toFixed(1)} (${fg.ratingZh || ""})｜前日 ${fg.prevClose ?? "--"}｜一週前 ${fg.prev1Week ?? "--"}｜更新：${fg.updatedDate || "--"} (${fg.source || "CNN"})`;
      elCnnFgPill.hidden = false;
    }

    if (elUsErpPill) {
      const spxVal = state.insightsData?.indexValuations?.["^GSPC"];
      if (spxVal && Number.isFinite(Number(spxVal.us10yYield)) && Number.isFinite(Number(spxVal.erpPct))) {
        const y10 = Number(spxVal.us10yYield);
        const erp = Number(spxVal.erpPct);
        const ey = spxVal.currentPe > 0 ? 100 / Number(spxVal.currentPe) : 0;
        const erpTone = erp >= 2.0 ? "bargain" : erp >= 0 ? "neutral" : "caution";
        const erpSign = erp >= 0 ? "+" : "";
        elUsErpPill.className = `macro-erp-pill ${erpTone}`;
        elUsErpPill.innerHTML = `<span>10Y美債 ${y10.toFixed(2)}% · ERP <strong>${erpSign}${erp.toFixed(1)}%</strong></span>`;
        elUsErpPill.title = `股權風險溢價 (ERP) = 標普 TTM 盈餘殖利率 ${ey.toFixed(2)}% − 10年期美債 ${y10.toFixed(2)}% = ${erpSign}${erp.toFixed(2)}%｜ERP < 0 代表美股盈餘殖利率低於無風險美債，系統將壓抑「低接區」綠燈以免高利率估值陷阱。`;
        elUsErpPill.hidden = false;
      } else {
        elUsErpPill.hidden = true;
      }
    }
  }

  function resolvePeValuationStatus(primaryDiff, diff5y, dd52w, erpPct) {
    const hasErp = Number.isFinite(erpPct);
    const hasDd = Number.isFinite(dd52w);
    const deepDd = hasDd && dd52w <= -10.0;

    // ERP-aware institutional guardrail: never flash green "低接區" when ERP < 0 or ultra-thin!
    if (hasErp && erpPct < 0.0) {
      if (primaryDiff >= 15.0) return { status: "估值偏高・ERP為負", tone: "expensive" };
      if (primaryDiff >= 5.0) return { status: "略偏高・高息壓抑", tone: "high" };
      if (primaryDiff <= -5.0) return { status: "較10Y回落・高息壓抑", tone: "neutral" };
      return { status: "合理偏緊・高息壓抑", tone: "neutral" };
    }
    if (hasErp && erpPct < 1.5) {
      if (primaryDiff >= 15.0) return { status: "估值偏高・勿追價", tone: "expensive" };
      if (primaryDiff >= 5.0) return { status: "略偏高・等拉回", tone: "high" };
      if (primaryDiff <= -8.0 && deepDd) return { status: "較10Y回落・ERP偏薄", tone: "neutral" };
      if (primaryDiff <= -5.0) return { status: "略低・ERP偏薄", tone: "neutral" };
      return { status: "合理區間・ERP偏薄", tone: "neutral" };
    }

    if (primaryDiff <= -12.0) {
      return !hasDd || deepDd
        ? { status: "明顯偏低・低接區", tone: "bargain" }
        : { status: "偏低・回撤不足", tone: "low" };
    }
    if (primaryDiff <= -5.0) {
      return deepDd
        ? { status: "偏低・可分批", tone: "low" }
        : { status: "略偏低・觀察分批", tone: "low" };
    }
    if (primaryDiff < 5.0) return { status: "合理區間", tone: "neutral" };
    if (primaryDiff < 15.0) return { status: "略偏高・等拉回", tone: "high" };
    return hasDd && dd52w <= -15.0
      ? { status: "估值偏高・勿急抄", tone: "expensive" }
      : { status: "偏高・勿追價", tone: "expensive" };
  }

  function mapCompactCardState(statusText, rawTone) {
    const s = String(statusText || "");
    if (s.includes("明顯偏低")) return { label: "超跌低接", tone: "bargain" };
    if (s.includes("較10Y回落") || s.includes("略低・ERP")) return { label: "偏涼回落", tone: "cool" };
    if (s.includes("偏低")) return { label: "偏涼觀察", tone: "cool" };
    if (s.includes("合理偏緊") || s.includes("ERP偏薄")) return { label: "中性偏緊", tone: "cool" };
    if (s.includes("合理區間")) return { label: "中性合理", tone: "neutral" };
    if (s.includes("略偏高")) return { label: "偏熱警戒", tone: "warm" };
    if (s.includes("偏高")) return { label: "過熱勿追", tone: "hot" };
    if (rawTone === "bargain") return { label: "超跌低接", tone: "bargain" };
    if (rawTone === "low") return { label: "偏涼觀察", tone: "cool" };
    if (rawTone === "high") return { label: "偏熱警戒", tone: "warm" };
    if (rawTone === "expensive") return { label: "過熱勿追", tone: "hot" };
    return { label: "中性觀察", tone: "neutral" };
  }

  function computeIndexValuationMeta(idx) {
    const valMap = state.insightsData?.indexValuations || {};
    const v = valMap[idx.symbol] || (idx.symbol === "^NDX" ? valMap["^IXIC"] : null);
    if (!v || !Number.isFinite(Number(v.currentPe)) || !Number.isFinite(Number(v.avg3yPe))) {
      return null;
    }
    const cur = Number(v.currentPe);
    const avg3 = Number(v.avg3yPe);
    const has5y = Number.isFinite(Number(v.avg5yPe)) && Number(v.avg5yPe) > 0;
    const avg5 = has5y ? Number(v.avg5yPe) : avg3;
    const has10y = Number.isFinite(Number(v.avg10yPe)) && Number(v.avg10yPe) > 0;
    const avg10 = has10y ? Number(v.avg10yPe) : avg5;

    const diff10 = has10y
      ? Number.isFinite(Number(v.diff10yPct))
        ? Number(v.diff10yPct)
        : ((cur - avg10) / avg10) * 100
      : null;
    const diff5 = has5y && Number.isFinite(Number(v.diff5yPct))
      ? Number(v.diff5yPct)
      : avg5 > 0
      ? ((cur - avg5) / avg5) * 100
      : 0;
    const diff3 = Number.isFinite(Number(v.diff3yPct))
      ? Number(v.diff3yPct)
      : avg3 > 0
      ? ((cur - avg3) / avg3) * 100
      : 0;
    const primaryDiff = diff10 !== null ? diff10 : diff5;

    let dd52w = Number.isFinite(Number(v.drawdown52wPct)) ? Number(v.drawdown52wPct) : null;
    if (Number.isFinite(Number(v.high52w)) && Number(v.high52w) > 0 && Number(idx.close) > 0) {
      const effHigh = Math.max(Number(v.high52w), Number(idx.close));
      dd52w = ((Number(idx.close) / effHigh) - 1) * 100;
    }

    const erpVal = Number.isFinite(Number(v.erpPct)) ? Number(v.erpPct) : null;
    const us10y = Number.isFinite(Number(v.us10yYield)) ? Number(v.us10yYield) : null;
    const verdict = resolvePeValuationStatus(primaryDiff, diff5, dd52w, erpVal);
    const compactState = mapCompactCardState(verdict.status, verdict.tone);

    const minR = Number.isFinite(Number(v.min10yPe))
      ? Number(v.min10yPe)
      : Number.isFinite(Number(v.min5yPe))
      ? Number(v.min5yPe)
      : Math.min(cur, avg10, avg5, avg3) * 0.85;
    const maxR = Number.isFinite(Number(v.max10yPe))
      ? Number(v.max10yPe)
      : Number.isFinite(Number(v.max5yPe))
      ? Number(v.max5yPe)
      : Math.max(cur, avg10, avg5, avg3) * 1.15;
    const scaleMin = Math.min(minR, cur, avg10, avg5, avg3);
    const scaleMax = Math.max(maxR, cur, avg10, avg5, avg3);
    const span = Math.max(scaleMax - scaleMin, 1.0);
    const clampPct = (p, lo, hi) => Math.max(lo, Math.min(hi, p));

    const avg10Pct = clampPct(((avg10 - scaleMin) / span) * 100, 8, 92);
    const curPct = clampPct(((cur - scaleMin) / span) * 100, 4, 96);
    const pct10 = Number.isFinite(Number(v.percentile10y))
      ? Number(v.percentile10y)
      : clampPct(((cur - scaleMin) / span) * 100, 0, 100);

    const fmtDiff = (d) => `${d >= 0 ? "+" : ""}${d.toFixed(1)}%`;
    const diff10Txt = diff10 !== null ? fmtDiff(diff10) : fmtDiff(diff5);
    const diff5Txt = fmtDiff(diff5);
    const diff3Txt = fmtDiff(diff3);
    const ddTip = dd52w !== null ? `｜距52週高點 ${dd52w.toFixed(1)}%` : "";
    const erpTip = erpVal !== null && us10y !== null ? `｜10Y美債 ${us10y.toFixed(2)}% / ERP ${erpVal >= 0 ? "+" : ""}${erpVal.toFixed(2)}%` : "";
    const tooltip = `${v.basis || "10年/5年/3年 TTM 本益比"}｜口徑：ETF TTM｜現 ${cur.toFixed(2)}x (P${Math.round(pct10)})｜10Y均 ${avg10.toFixed(2)}x (${diff10Txt})｜5Y均 ${avg5.toFixed(2)}x (${diff5Txt})｜3Y均 ${avg3.toFixed(2)}x (${diff3Txt})${ddTip}${erpTip}｜10Y區間 ${scaleMin.toFixed(1)}x–${scaleMax.toFixed(1)}x｜點擊展開或收合詳情`;

    return {
      v,
      cur,
      avg10,
      avg5,
      avg3,
      diff10Txt,
      diff5Txt,
      diff3Txt,
      dd52w,
      erpVal,
      us10y,
      verdict,
      compactState,
      scaleMin,
      scaleMax,
      avg10Pct,
      curPct,
      pct10,
      tooltip,
    };
  }

  function resolveThermometerBand(score) {
    if (score <= 25) {
      return { title: "超跌・低接區", pill: "安全邊際浮現，可分批進場", tone: "bargain" };
    }
    if (score <= 45) {
      return { title: "偏涼・觀察區", pill: "分批觀察，未到全面超跌", tone: "cool" };
    }
    if (score <= 65) {
      return { title: "中性・觀望區", pill: "估值與情緒平衡，不追不殺", tone: "neutral" };
    }
    if (score <= 80) {
      return { title: "偏熱・警戒區", pill: "估值偏高，嚴守紀律勿追高", tone: "warm" };
    }
    return { title: "過熱・風險區", pill: "情緒與估值雙高，控管部位風險", tone: "hot" };
  }

  function computeMarketThermometer() {
    const isTw = state.market === "tw";
    const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
    const indices = getOrderedIndices(state.quotesData?.indices || []);
    const bySym = new Map(indices.map((x) => [x.symbol, x]));

    if (isTw) {
      const twIdx = bySym.get("^TWII") || indices[0];
      const twMeta = twIdx ? computeIndexValuationMeta(twIdx) : null;
      const twSent = computeTwMarketSentiment();
      const pePct = twMeta ? twMeta.pct10 : 50;
      const dd = twMeta && twMeta.dd52w !== null ? twMeta.dd52w : 0;
      const valSub = clamp(pePct, 0, 100);
      const ddSub = clamp(100 + dd * 4, 0, 100);
      const sentSub = clamp(Number(twSent.score) || 50, 0, 100);
      const score = Math.round(0.4 * valSub + 0.3 * ddSub + 0.3 * sentSub);
      const band = resolveThermometerBand(score);

      const ddAbs = Math.abs(dd).toFixed(0);
      let desc = "";
      if (dd <= -15 && pePct >= 75) {
        desc = `加權已回撤 ${ddAbs}%，但台股 10Y PE 仍處高檔（P${Math.round(pePct)}）且情緒${twSent.ratingZh}（${twSent.score}），多空拉鋸宜精選支撐股。`;
      } else if (score <= 25) {
        desc = `加權回撤 ${ddAbs}%、估值落至 P${Math.round(pePct)} 且情緒轉冷（${twSent.score}），左側安全邊際浮現。`;
      } else if (score >= 66) {
        desc = `台股 10Y PE 達 P${Math.round(pePct)}、情緒${twSent.ratingZh}（${twSent.score}），追價勝率偏低宜等拉回。`;
      } else {
        desc = `台股 10Y PE 處 P${Math.round(pePct)}、加權距 52W 高點 ${dd.toFixed(1)}%、情緒${twSent.ratingZh}（${twSent.score}），依個股支撐紀律操作。`;
      }

      const metrics = [
        { label: "台股情緒", value: `${twSent.score}` },
        { label: "台股PE", value: `P${Math.round(pePct)}` },
        { label: "加權52W", value: `${dd.toFixed(1)}%` },
      ];
      const breakdown = `台股 0–100 綜合溫度計＝40% 估值(${Math.round(valSub)}) ＋ 30% 52W位階(${Math.round(ddSub)}) ＋ 30% 台股情緒(${Math.round(sentSub)}) ＝ ${score}`;
      return { score, band, desc, metrics, breakdown };
    }

    const spxIdx = bySym.get("^GSPC");
    const ndxIdx = bySym.get("^NDX");
    const spxMeta = spxIdx ? computeIndexValuationMeta(spxIdx) : null;
    const ndxMeta = ndxIdx ? computeIndexValuationMeta(ndxIdx) : null;
    const fg = state.insightsData?.cnnFearGreed || {};
    const cnnScore = Number.isFinite(Number(fg.score)) ? Number(fg.score) : 50;
    const cnnZh = fg.ratingZh || (cnnScore <= 25 ? "極度恐懼" : cnnScore <= 44 ? "恐懼" : cnnScore <= 55 ? "中性" : cnnScore <= 74 ? "貪婪" : "極度貪婪");

    const peList = [spxMeta?.pct10, ndxMeta?.pct10].filter((x) => Number.isFinite(x));
    const pePctAvg = peList.length ? peList.reduce((a, b) => a + b, 0) / peList.length : 50;
    const erp = spxMeta?.erpVal ?? null;
    const us10y = spxMeta?.us10y ?? null;
    const erpPenalty = erp !== null ? (erp <= -0.5 ? 15 : erp < 0 ? 10 : erp < 1.0 ? 5 : 0) : 0;
    const valSub = clamp(pePctAvg + erpPenalty, 0, 100);

    const ddList = [spxMeta?.dd52w, ndxMeta?.dd52w].filter((x) => Number.isFinite(x));
    const ddAvg = ddList.length ? ddList.reduce((a, b) => a + b, 0) / ddList.length : 0;
    const ddSub = clamp(100 + ddAvg * 4, 0, 100);
    const sentSub = clamp(cnnScore, 0, 100);
    const score = Math.round(0.4 * valSub + 0.3 * ddSub + 0.3 * sentSub);
    const band = resolveThermometerBand(score);

    const ndxDdAbs = ndxMeta?.dd52w != null ? Math.abs(ndxMeta.dd52w).toFixed(0) : Math.abs(ddAvg).toFixed(0);
    const cnnRound = Math.round(cnnScore);
    let desc = "";
    if (erp !== null && erp < 0 && us10y !== null) {
      if (cnnScore <= 35) {
        desc = `情緒已${cnnZh}（${cnnRound}）、那指回撤 ${ndxDdAbs}%，但 10Y 美債 ${us10y.toFixed(2)}% 讓 ERP 轉負（${erp >= 0 ? "+" : ""}${erp.toFixed(1)}%），高息仍壓抑估值。`;
      } else {
        desc = `標普與那指平均處 10Y P${Math.round(pePctAvg)}、10Y 美債 ${us10y.toFixed(2)}% 使 ERP 為負（${erp.toFixed(1)}%），高息環境壓抑估值彈性。`;
      }
    } else if (score <= 25) {
      desc = `情緒達${cnnZh}（${cnnRound}）、那指自高點回撤 ${ndxDdAbs}%，估值與恐慌同步落底，具備左側分批條件。`;
    } else if (score >= 66) {
      desc = `情緒升溫至${cnnZh}（${cnnRound}）、雙指數 10Y PE 平均 P${Math.round(pePctAvg)}，追高風險上升宜嚴守紀律。`;
    } else {
      desc = `CNN 恐懼貪婪 ${cnnRound}（${cnnZh}）、那指回撤 ${ndxDdAbs}%、雙指數 10Y PE 平均 P${Math.round(pePctAvg)}，依個股支撐區間分批觀察。`;
    }

    const metrics = [
      { label: "恐懼貪婪", value: `${cnnRound}` },
      ...(us10y !== null ? [{ label: "10Y美債", value: `${us10y.toFixed(2)}%` }] : []),
      ...(erp !== null ? [{ label: "ERP", value: `${erp >= 0 ? "+" : ""}${erp.toFixed(1)}%` }] : []),
    ];
    const erpNote = erpPenalty > 0 ? `（含低ERP警示 +${erpPenalty}）` : "";
    const breakdown = `美股 0–100 綜合溫度計＝40% 估值(${Math.round(valSub)}${erpNote}) ＋ 30% 52W位階(${Math.round(ddSub)}) ＋ 30% CNN情緒(${Math.round(sentSub)}) ＝ ${score}`;
    return { score, band, desc, metrics, breakdown };
  }

  function renderMarketThermometer() {
    if (!elThermometerCard) return;
    if (!state.quotesData?.indices?.length) return;
    const t = computeMarketThermometer();
    const pos = Math.max(2, Math.min(98, t.score));
    const metricsHtml = t.metrics
      .map((m) => `<span class="thermo-metric-item">${escapeHtml(m.label)} <strong>${escapeHtml(m.value)}</strong></span>`)
      .join("");

    elThermometerCard.innerHTML = `
      <div class="thermo-top">
        <div class="thermo-left">
          <div class="thermo-score-box ${t.band.tone}" title="${escapeHtml(t.breakdown)}">${t.score}</div>
          <div class="thermo-copy">
            <div class="thermo-head">
              <span class="thermo-title">${escapeHtml(t.band.title)}</span>
              <span class="thermo-pill ${t.band.tone}">${escapeHtml(t.band.pill)}</span>
            </div>
            <p class="thermo-desc">${escapeHtml(t.desc)}</p>
          </div>
        </div>
        <div class="thermo-metrics">${metricsHtml}</div>
      </div>
      <div class="thermo-bar-block" title="${escapeHtml(t.breakdown)}">
        <div class="thermo-bar-track">
          <span class="thermo-bar-thumb" style="left: ${pos}%"></span>
        </div>
        <div class="thermo-scale">
          <span class="thermo-scale-tick t0">0 超跌</span>
          <span class="thermo-scale-tick t30">30 偏涼</span>
          <span class="thermo-scale-tick t50">50 中性</span>
          <span class="thermo-scale-tick t70">70 偏熱</span>
          <span class="thermo-scale-tick t100">100 過熱</span>
        </div>
      </div>
    `;
  }

  function getUsFuturesSessionStatus() {
    try {
      const parts = new Intl.DateTimeFormat("en-US", {
        timeZone: "America/New_York",
        weekday: "short",
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      }).formatToParts(new Date());
      const m = Object.fromEntries(parts.map((p) => [p.type, p.value]));
      const wd = m.weekday;
      const hm = parseInt(m.hour, 10) * 60 + parseInt(m.minute, 10);
      if (wd === "Sat") return { label: "休市", fullLabel: "期貨休市", isLive: false, cls: "closed" };
      if (wd === "Sun" && hm < 1080) return { label: "休市", fullLabel: "期貨休市", isLive: false, cls: "closed" };
      if (wd === "Fri" && hm >= 1020) return { label: "休市", fullLabel: "期貨休市", isLive: false, cls: "closed" };
      if (hm >= 1020 && hm < 1080) return { label: "休市", fullLabel: "期貨休市", isLive: false, cls: "closed" };
      if (wd !== "Sun" && hm >= 570 && hm < 960) return { label: "盤中", fullLabel: "期貨盤中", isLive: true, cls: "regular" };
      if (wd !== "Sun" && hm >= 240 && hm < 570) return { label: "盤前", fullLabel: "期貨盤前", isLive: true, cls: "pre" };
      if (wd !== "Sun" && hm >= 960 && hm < 1020) return { label: "盤後", fullLabel: "期貨盤後", isLive: true, cls: "" };
      return { label: "夜盤", fullLabel: "期貨夜盤", isLive: true, cls: "" };
    } catch {
      return { label: "期貨", fullLabel: "期貨", isLive: false, cls: "closed" };
    }
  }

  function isIndexEarlyClose(idx, isTw, idxIsLive) {
    if (isTw || idxIsLive) return false;
    if (idx?.isEarlyClose) return true;
    const pts = idx?.points || [];
    return pts.length >= 10 && String(pts[pts.length - 1]?.et || "") <= "13:15";
  }

  function getCmeFrontContractLabel() {
    try {
      const now = new Date();
      const parts = new Intl.DateTimeFormat("en-US", {
        timeZone: "America/New_York",
        year: "numeric",
        month: "numeric",
        day: "numeric",
      }).formatToParts(now);
      const pm = Object.fromEntries(parts.map((p) => [p.type, parseInt(p.value, 10)]));
      const curUtc = Date.UTC(pm.year, pm.month - 1, pm.day);
      const mNames = { 3: "Mar", 6: "Jun", 9: "Sep", 12: "Dec" };
      for (const yr of [pm.year, pm.year + 1]) {
        for (const qm of [3, 6, 9, 12]) {
          const firstDow = new Date(Date.UTC(yr, qm - 1, 1)).getUTCDay();
          const firstFri = 1 + ((5 - firstDow + 7) % 7);
          const rollUtc = Date.UTC(yr, qm - 1, firstFri + 14 - 8);
          if (curUtc < rollUtc) {
            return `${mNames[qm]}'${String(yr).slice(-2)}`;
          }
        }
      }
    } catch {
      // ignore
    }
    return "";
  }

  function buildIndexFuturesBarHtml(idx, spotIsLive) {
    const fut = idx?.futures;
    if (!fut || !Number.isFinite(Number(fut.price)) || Number(fut.price) <= 0) return "";
    const fSess = getUsFuturesSessionStatus();
    const isLive = fSess.isLive;
    const label = fSess.label;
    const badgeCls = fSess.cls;
    const dirCls = Number(fut.change) >= 0 ? "up" : "down";
    const isPrimary = isLive && !spotIsLive;
    const fullFutName = CNBC_FUTURES_MAP[idx?.symbol]?.fullName || fut.name;
    const contractTag = fut.contract || getCmeFrontContractLabel();
    const contractHtml = contractTag ? ` <span class="index-futures-contract">(${escapeHtml(contractTag)})</span>` : "";
    const tip = `${fullFutName} ${contractTag ? `(${contractTag}) ` : ""}(${fut.symbol})｜現價 ${formatNumber(fut.price)}｜漲跌 ${formatSignedNum(fut.change)} (${formatSignedPct(fut.changePct)})｜昨結 ${formatNumber(fut.prevClose)}｜區間 ${formatNumber(fut.low)}–${formatNumber(fut.high)}${fut.lastTimeET ? `｜更新 ${fut.lastTimeET} ET` : ""}｜註：近遠月季度換倉期間期貨與現貨具正常正價差基差`;
    return `
      <div class="index-futures-bar ${isPrimary ? "is-primary-live" : ""}" title="${escapeHtml(tip)}">
        <div class="index-futures-left">
          <span class="index-futures-dot ${isLive ? "live" : ""}" aria-hidden="true"></span>
          <span class="index-futures-badge ${badgeCls}">${escapeHtml(label)}</span>
          <span class="index-futures-name">${escapeHtml(fut.name)} ${escapeHtml(fut.code || "")}${contractHtml}</span>
        </div>
        <div class="index-futures-right">
          <span class="index-futures-price">${formatNumber(fut.price)}</span>
          <span class="index-futures-delta ${dirCls}">${formatSignedNum(fut.change)} (${formatSignedPct(fut.changePct)})</span>
        </div>
      </div>
    `;
  }

  const INDEX_SHORT_EN = {
    "^GSPC": "SPX",
    "^NDX": "NDX",
    "^DJI": "DJI",
    "^TWII": "TAIEX",
    "^N225": "N225",
    "^KS11": "KOSPI",
  };

  const INDEX_SHORT_ZH = {
    "^GSPC": "標普 500",
    "^NDX": "納指 100",
    "^DJI": "道瓊工業",
    "^TWII": "台股加權",
    "^N225": "日經 225",
    "^KS11": "韓國綜合",
  };

  const US_INDEX_ORDER = { "^GSPC": 0, "^NDX": 1, "^DJI": 2 };

  function getOrderedIndices(rawList) {
    const arr = Array.isArray(rawList) ? rawList.slice() : [];
    if (state.market !== "tw") {
      arr.sort((a, b) => (US_INDEX_ORDER[a?.symbol] ?? 99) - (US_INDEX_ORDER[b?.symbol] ?? 99));
    }
    return arr;
  }

  function getIndexShortEn(idx) {
    return INDEX_SHORT_EN[idx?.symbol] || idx?.displaySymbol || idx?.enName || "";
  }

  function getIndexShortZh(idx) {
    return INDEX_SHORT_ZH[idx?.symbol] || idx?.name || "";
  }

  function buildIndexDetailsHtml(idx, meta, idxIsLive, isTw, tzTag, iSess) {
    const earlyClose = isIndexEarlyClose(idx, isTw, idxIsLive);
    const sessTxt = idxIsLive
      ? `盤中即時 ${idx.lastTimeET || ""} ${tzTag}`
      : iSess?.inLunch
      ? "午休 (11:30 TW 復盤)"
      : earlyClose
      ? `${idx.sessionDate} 提早收盤`
      : `${idx.sessionDate} 收盤`;

    const peLines = meta
      ? `
        <div class="index-detail-row">
          <span>TTM <strong>10Y ${meta.avg10.toFixed(1)}x</strong> (${meta.diff10Txt})</span>
          <span>5Y ${meta.avg5.toFixed(1)}x · 3Y ${meta.avg3.toFixed(1)}x</span>
        </div>
        <div class="index-detail-row">
          <span>10Y區間 ${meta.scaleMin.toFixed(1)}x–${meta.scaleMax.toFixed(1)}x${meta.erpVal !== null ? ` · ERP ${meta.erpVal >= 0 ? "+" : ""}${meta.erpVal.toFixed(1)}%` : ""}</span>
          <span>${escapeHtml(meta.verdict.status)}</span>
        </div>
      `
      : "";

    const futuresBarHtml = !isTw ? buildIndexFuturesBarHtml(idx, idxIsLive) : "";
    return `
      <div class="index-details-panel" ${state.indexDetailsOpen ? "" : "hidden"}>
        ${peLines}
        <div class="index-detail-row index-detail-session">
          <span>${escapeHtml(sessTxt)} · 漲跌 ${formatSignedNum(idx.change)}</span>
          <span>昨收 ${formatNumber(idx.prevClose)} · 區間 ${formatNumber(idx.low)}–${formatNumber(idx.high)}</span>
        </div>
        ${futuresBarHtml}
      </div>
    `;
  }

  function getMarketTodayIso(isTw) {
    try {
      const parts = new Intl.DateTimeFormat("en-US", {
        timeZone: isTw ? "Asia/Taipei" : "America/New_York",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).formatToParts(new Date());
      const m = Object.fromEntries(parts.map((p) => [p.type, p.value]));
      return `${m.year}-${m.month}-${m.day}`;
    } catch {
      return "";
    }
  }

  function getForecastHeadlineTitle(targetDate, isTw) {
    if (!targetDate) return "大盤點位預測";
    const todayIso = getMarketTodayIso(isTw);
    if (!todayIso) return "明日大盤點位預測";
    if (targetDate === todayIso) {
      if (isTw) return "今日收盤點位預測";
      return getEtSessionCodeNow() === "REGULAR" ? "今日收盤點位預測" : "今晚收盤點位預測";
    }
    if (targetDate > todayIso) {
      const tMs = Date.parse(`${targetDate}T00:00:00Z`);
      const cMs = Date.parse(`${todayIso}T00:00:00Z`);
      const diffDays = Number.isFinite(tMs) && Number.isFinite(cMs) ? Math.round((tMs - cMs) / 86400000) : 1;
      return diffDays <= 1 ? "明日大盤點位預測" : "下個交易日點位預測";
    }
    return "最新目標日點位預測";
  }

  function buildForecastLiveState(item, liveIdx, isTw, fSess) {
    const lo = Number(item.rangeLow) || 0;
    const hi = Number(item.rangeHigh) || 1;
    const span = Math.max(hi - lo, 0.01);
    const clampP = (v) => Math.max(3, Math.min(97, v));
    const baseClose = Number(item.baseClose) || 0;
    const onTargetDay = Boolean(liveIdx?.sessionDate) && liveIdx.sessionDate === item.targetDate && Number(liveIdx.close) > 0;
    const asianSt = isTw ? getAsianIndexSessionState(item.symbol) : null;
    const idxLiveNow = onTargetDay && Boolean(liveIdx.isLive) && (isTw ? Boolean(asianSt?.isLive || asianSt?.inLunch) : getEtSessionCodeNow() === "REGULAR");

    // A. Target session already closed -> verify the published forecast against the real close
    if (onTargetDay && !idxLiveNow && baseClose > 0) {
      const act = Number(liveIdx.close);
      const actPct = (act / baseClose - 1) * 100;
      const aCls = actPct >= 0 ? "up" : "down";
      const dirOk = (Number(item.predictedChangePct) >= 0) === (actPct >= 0);
      const bandOk = act >= lo && act <= hi;
      return {
        refHtml: `已收盤 <strong class="${aCls}">${formatNumber(act)} (${formatSignedPct(actPct)})</strong> · 方向${dirOk ? "✓" : "✗"} 區間${bandOk ? "✓" : "✗"}`,
        livePosPct: clampP(((act - lo) / span) * 100),
        liveTitle: `目標日實際收盤 ${formatNumber(act)}（方向${dirOk ? "命中" : "未中"}、區間${bandOk ? "命中" : "未中"}）`,
        liveCls: aCls,
        verified: true,
      };
    }

    // B. US regular session: the cash index itself is live (more accurate than futures)
    if (!isTw && idxLiveNow && baseClose > 0) {
      const cur = Number(liveIdx.close);
      const curPct = (cur / baseClose - 1) * 100;
      const cCls = curPct >= 0 ? "up" : "down";
      const outTag = cur > hi ? " · 超越上緣" : cur < lo ? " · 跌破下緣" : "";
      return {
        refHtml: `昨收 ${formatNumber(baseClose)} · 盤中 <strong class="${cCls}">${formatNumber(cur)} (${formatSignedPct(curPct)})</strong>${outTag}`,
        livePosPct: clampP(((cur - lo) / span) * 100),
        liveTitle: `盤中即時 ${formatNumber(cur)} (${formatSignedPct(curPct)})`,
        liveCls: cCls,
        verified: false,
      };
    }

    if (!isTw && fSess?.isLive && liveIdx?.futures?.price > 0) {
      const futPct = Number(liveIdx.futures.changePct) || 0;
      const fCls = futPct >= 0 ? "up" : "down";
      const impliedSpot = Number(item.baseClose) * (1 + futPct / 100);
      const posPct = clampP(((impliedSpot - lo) / span) * 100);
      const outTag = impliedSpot > hi ? " · 破上緣" : impliedSpot < lo ? " · 破下緣" : "";
      return {
        refHtml: `收盤 ${formatNumber(item.baseClose)} · ${escapeHtml(fSess.label)} <strong class="${fCls}">${formatSignedPct(futPct)}</strong>${outTag}`,
        livePosPct: posPct,
        liveTitle: `${fSess.fullLabel}隱含現貨約 ${formatNumber(impliedSpot)} (${formatSignedPct(futPct)})，期貨含基差僅供參考`,
        liveCls: fCls,
        verified: false,
      };
    }

    if (isTw && idxLiveNow) {
      const liveClose = Number(liveIdx.close);
      const lPct = baseClose > 0 ? (liveClose / baseClose - 1) * 100 : Number(liveIdx.changePct) || 0;
      const lCls = lPct >= 0 ? "up" : "down";
      const posPct = clampP(((liveClose - lo) / span) * 100);
      const outTag = liveClose > hi ? " · 超越上緣" : liveClose < lo ? " · 跌破下緣" : "";
      return {
        refHtml: `昨收 ${formatNumber(item.baseClose)} · 盤中 <strong class="${lCls}">${formatNumber(liveClose)} (${formatSignedPct(lPct)})</strong>${outTag}`,
        livePosPct: posPct,
        liveTitle: `盤中即時 ${formatNumber(liveClose)} (${formatSignedPct(lPct)})`,
        liveCls: lCls,
        verified: false,
      };
    }

    const usTag =
      isTw && item.overnightUsFresh && item.overnightUsDate
        ? ` · 含美股 ${escapeHtml(String(item.overnightUsDate).slice(5))}`
        : isTw && item.overnightUsDate
        ? " · 待今晚美股更新"
        : "";
    return {
      refHtml: `基準 ${escapeHtml(item.baseDate)} 收盤 ${formatNumber(item.baseClose)}${usTag}`,
      livePosPct: null,
      liveTitle: "",
      liveCls: "",
      verified: false,
    };
  }

  function patchForecastLiveRefDom() {
    if (!elForecastCard || elForecastCard.hidden) return;
    const fc = state.insightsData?.marketForecast;
    const items = Array.isArray(fc?.indices) ? fc.indices : [];
    if (!items.length) return;
    const isTw = state.market === "tw";
    const liveIdxMap = new Map((state.quotesData?.indices || []).map((x) => [x.symbol, x]));
    const fSess = !isTw ? getUsFuturesSessionStatus() : null;

    items.forEach((item) => {
      const box = elForecastCard.querySelector(`.fc-index-box[data-fc-select="${CSS.escape(item.symbol)}"]`);
      if (!box) return;
      const liveSt = buildForecastLiveState(item, liveIdxMap.get(item.symbol), isTw, fSess);
      const refEl = box.querySelector(".fc-base-ref");
      if (refEl) refEl.innerHTML = liveSt.refHtml;
      const track = box.querySelector(".fc-range-track");
      if (track) {
        let dot = track.querySelector(".fc-range-live-dot");
        if (liveSt.livePosPct !== null) {
          if (!dot) {
            dot = document.createElement("span");
            dot.className = "fc-range-live-dot";
            track.appendChild(dot);
          }
          dot.className = `fc-range-live-dot ${liveSt.liveCls}`.trim();
          dot.style.left = `${liveSt.livePosPct.toFixed(1)}%`;
          dot.title = liveSt.liveTitle;
        } else if (dot) {
          dot.remove();
        }
      }
    });
  }

  function renderMarketForecast() {
    if (!elForecastCard) return;
    const fc = state.insightsData?.marketForecast;
    const items = Array.isArray(fc?.indices) ? fc.indices : [];
    if (!items.length) {
      elForecastCard.hidden = true;
      return;
    }

    elForecastCard.hidden = false;
    const isTw = state.market === "tw";
    const liveIdxMap = new Map((state.quotesData?.indices || []).map((x) => [x.symbol, x]));
    const fSess = !isTw ? getUsFuturesSessionStatus() : null;
    const sum = fc.summary || {};
    const allVerified = items.every((it) => buildForecastLiveState(it, liveIdxMap.get(it.symbol), isTw, fSess).verified);
    const titleText = allVerified ? "今日預測・收盤對帳" : getForecastHeadlineTitle(fc.targetDate, isTw);

    if (!state.forecastActiveSymbol || !items.some((x) => x.symbol === state.forecastActiveSymbol)) {
      state.forecastActiveSymbol = items[0].symbol;
    }
    const activeItem = items.find((x) => x.symbol === state.forecastActiveSymbol) || items[0];

    const stratToneMap = {
      bargain: "bargain",
      warm: "warm",
      bull: "low",
      caution: "expensive",
      neutral: "neutral",
    };

    const cardsHtml = items
      .map((item) => {
        const isUp = Number(item.predictedChangePct) >= 0;
        const dirCls = Math.abs(Number(item.predictedChangePct)) < 0.08 ? "flat" : isUp ? "up" : "down";
        const sTone = stratToneMap[item.strategyTone] || "neutral";
        const bt = item.backtest3m || {};

        const lo = Number(item.rangeLow) || 0;
        const hi = Number(item.rangeHigh) || 1;
        const span = Math.max(hi - lo, 0.01);
        const clampP = (v) => Math.max(4, Math.min(96, v));
        const basePctPos = clampP(((Number(item.baseClose) - lo) / span) * 100);
        const predPctPos = clampP(((Number(item.predictedClose) - lo) / span) * 100);

        const liveSt = buildForecastLiveState(item, liveIdxMap.get(item.symbol), isTw, fSess);
        const liveRefHtml = `<span class="fc-base-ref">${liveSt.refHtml}</span>`;
        const liveMarkerHtml =
          liveSt.livePosPct !== null
            ? `<span class="fc-range-live-dot ${liveSt.liveCls}" style="left: ${liveSt.livePosPct.toFixed(1)}%" title="${escapeHtml(liveSt.liveTitle)}"></span>`
            : "";

        const dirProb = Math.max(50, Number(item.directionProbPct) || 50);
        const rngProb = Number(item.rangeProbPct) || 68;
        const confLabel = item.confidenceLabel || (dirProb >= 62 ? "高信心" : dirProb >= 55 ? "中信心" : "五五波");
        const dirTone = item.confidenceTone || (dirProb >= 62 ? "bargain" : dirProb >= 55 ? "low" : "neutral");
        const rngTone = rngProb >= 70 ? "bargain" : "low";
        const gainVal = Number(bt.selfAdjustGainPct) || 0;
        const gainStr = `${gainVal >= 0 ? "+" : ""}${gainVal.toFixed(1)}%`;
        const hiConfInfo = bt.highConfSamples ? `｜強訊號 ${bt.highConfHitPct}% (${bt.highConfSamples}日)` : "";
        const brierInfo = bt.brierScore !== undefined ? `｜Brier ${bt.brierScore}` : "";

        const dirTip = `目標日方向正確機率（訊號分層貝氏校準）${dirProb.toFixed(1)}% (${confLabel})｜近3個月(${bt.windowDays || 63}日)嚴格同向實測 ${bt.directionHits}/${bt.windowDays} (${bt.directionHitPct}%)｜固定原始 ${bt.baselineDirHitPct}% → 自調 ${bt.directionHitPct}% (${gainStr})｜近20日 ${bt.recent20DirHitPct}%${hiConfInfo}${brierInfo}`;
        const rngTip = `目標日收盤落於預測區間 [${formatNumber(lo, 1)}～${formatNumber(hi, 1)}] 的校準機率 ${rngProb.toFixed(1)}%｜近3個月實測命中 ${bt.rangeHits}/${bt.windowDays} (${bt.rangeHitPct}%)｜平均絕對誤差 MAE ±${bt.maePct}%`;

        return `
          <div class="fc-index-box ${item.symbol === state.forecastActiveSymbol && state.forecastDrawerOpen ? "is-selected" : ""}" data-fc-select="${escapeHtml(item.symbol)}">
            <div class="fc-item-head">
              <div class="fc-item-ident">
                <span class="fc-item-name">${escapeHtml(item.name)}</span>
                <span class="fc-item-code">${escapeHtml(item.code)}</span>
              </div>
              <span class="fc-strat-pill ${sTone}" title="${escapeHtml(item.rationale || "")}">${escapeHtml(item.strategyTag || "")}</span>
            </div>

            <div class="fc-target-row">
              <div class="fc-target-val">${formatNumber(item.predictedClose)}</div>
              <span class="fc-target-delta ${dirCls}" title="相對基準收盤 ${formatNumber(item.baseClose)} 預期變動 ${formatSignedNum(item.predictedChange)} (${formatSignedPct(item.predictedChangePct)})">
                ${formatSignedPct(item.predictedChangePct)} <em>(${formatSignedNum(item.predictedChange)})</em>
              </span>
            </div>
            ${liveRefHtml}

            <div class="fc-range-wrap" title="${escapeHtml(rngTip)}">
              <div class="fc-range-meta">
                <span>1σ 區間 <strong>${formatNumber(lo, 1)}</strong> – <strong>${formatNumber(hi, 1)}</strong></span>
                <span class="fc-band-half">±${Number(item.bandHalfPct || 0).toFixed(1)}%</span>
              </div>
              <div class="fc-range-track">
                <span class="fc-range-base-tick" style="left: ${basePctPos.toFixed(1)}%" title="基準收盤 ${formatNumber(item.baseClose)}"></span>
                <span class="fc-range-pred-dot ${dirCls}" style="left: ${predPctPos.toFixed(1)}%" title="預期點位 ${formatNumber(item.predictedClose)}"></span>
                ${liveMarkerHtml}
              </div>
            </div>

            <div class="fc-prob-row">
              <span class="fc-prob-badge ${dirTone}" title="${escapeHtml(dirTip)}">
                方向 <strong>${dirProb.toFixed(1)}%</strong> <em class="fc-conf-tag">${escapeHtml(confLabel)}</em>
              </span>
              <span class="fc-prob-badge ${rngTone}" title="${escapeHtml(rngTip)}">
                區間 <strong>${rngProb.toFixed(1)}%</strong>
              </span>
            </div>

            <p class="fc-rationale" title="${escapeHtml(item.rationale || "")}">${escapeHtml(item.rationale || "")}</p>
          </div>
        `;
      })
      .join("");

    // Expandable drawer: self-adjusted factor weights + recent 12-day actual vs predicted ledger
    let drawerHtml = "";
    if (state.forecastDrawerOpen && activeItem) {
      const bt = activeItem.backtest3m || {};
      const snap = activeItem.snapshot || {};
      const tabsHtml = items
        .map(
          (it) =>
            `<button type="button" class="fc-tab-btn ${it.symbol === activeItem.symbol ? "active" : ""}" data-fc-tab="${escapeHtml(it.symbol)}">${escapeHtml(it.name)} (${escapeHtml(it.code)})</button>`
        )
        .join("");

      const weightsHtml = (activeItem.factorWeights || [])
        .map((fw) => {
          const dVal = Number(fw.deltaWeightPct) || 0;
          const dStr = `${dVal >= 0 ? "+" : ""}${dVal.toFixed(1)}%`;
          const dCls = dVal > 0.2 ? "up" : dVal < -0.2 ? "down" : "flat";
          const sigCls = fw.signalLabel === "偏多" ? "up" : fw.signalLabel === "偏空" ? "down" : "flat";
          const invBadge = fw.inverted ? `<em class="fc-inv-tag" title="近3個月該因子呈現逆向有效，模型已自動翻轉為反向權重">反向</em>` : "";
          const barW = Math.max(6, Math.min(100, Number(fw.weightPct) * 1.45));
          return `
            <div class="fc-weight-row" title="${escapeHtml(fw.desc || "")}">
              <div class="fc-weight-top">
                <span class="fc-weight-name">${escapeHtml(fw.label)}${invBadge} <em class="fc-sig-tag ${sigCls}">${escapeHtml(fw.signalLabel || "中性")}</em></span>
                <span class="fc-weight-nums">
                  ${Number(fw.initWeightPct).toFixed(0)}% → <strong>${Number(fw.weightPct).toFixed(1)}%</strong>
                  <em class="fc-delta-tag ${dCls}">(${dStr})</em> · 3M勝率 ${Number(fw.hitRate3mPct).toFixed(0)}%
                </span>
              </div>
              <div class="fc-weight-track">
                <span class="fc-weight-fill ${fw.inverted ? "is-inv" : ""}" style="width: ${barW.toFixed(1)}%"></span>
              </div>
            </div>
          `;
        })
        .join("");

      const ledgerRowsHtml = (activeItem.recentLedger || [])
        .slice(0, 12)
        .map((row) => {
          const pCls = Number(row.predPct) >= 0 ? "up" : "down";
          const aCls = Number(row.actualPct) >= 0 ? "up" : "down";
          const dMark = row.dirHit
            ? `<span class="fc-hit ok" title="嚴格方向命中">✓</span>`
            : `<span class="fc-hit miss" title="方向未中">✗</span>`;
          const bMark = row.bandHit
            ? `<span class="fc-hit ok" title="落於預測區間內">✓</span>`
            : `<span class="fc-hit miss" title="超出預測區間">✗</span>`;
          return `
            <tr>
              <td class="mono">${escapeHtml(String(row.targetDate || "").slice(5))}</td>
              <td class="mono">${formatNumber(row.predClose)} <span class="${pCls}">(${formatSignedPct(row.predPct)})</span></td>
              <td class="mono">${formatNumber(row.actualClose)} <span class="${aCls}">(${formatSignedPct(row.actualPct)})</span></td>
              <td class="mono">${Number(row.errPct) >= 0 ? "+" : ""}${Number(row.errPct).toFixed(2)}%</td>
              <td class="fc-hit-cell">${dMark} / ${bMark}</td>
            </tr>
          `;
        })
        .join("");

      const adjDiff = Number(bt.selfAdjustGainPct) || 0;
      const adjStr = `${adjDiff >= 0 ? "+" : ""}${adjDiff.toFixed(1)}%`;
      const ciStr = Array.isArray(bt.dirHitCi95) ? ` · 95%CI ${bt.dirHitCi95[0]}～${bt.dirHitCi95[1]}%` : "";
      const alwaysUpSpan = bt.alwaysUpPct !== undefined ? ` · 盲猜漲 ${bt.alwaysUpPct}%` : "";
      const oos = activeItem.backtestOos || null;
      const live = activeItem.liveRecord || null;
      let oosHtml = "";
      if (oos && oos.windowDays) {
        const edge = Number(oos.edgeVsAlwaysUpPct) || 0;
        const edgeCls = edge >= 2 ? "up" : edge <= -1 ? "down" : "flat";
        const verdict = edge >= 2 && oos.dirHitCi95?.[0] > 50 ? "具統計優勢" : edge > -1 ? "與盲猜相當" : "未勝過盲猜漲";
        const strongStr = oos.highConfSamples ? ` · 強訊號 ${oos.highConfHitPct}% (${oos.highConfSamples}日)` : "";
        oosHtml = `<span>近2年全樣本外 ${oos.windowDays}日 <strong>${oos.directionHitPct}%</strong> (95%CI ${oos.dirHitCi95?.[0]}～${oos.dirHitCi95?.[1]}%) vs 盲猜漲 ${oos.alwaysUpPct}% → <em class="fc-delta-tag ${edgeCls}">${edge >= 0 ? "+" : ""}${edge.toFixed(1)}% ${verdict}</em>${strongStr} · 區間 ${oos.rangeHitPct}% · Brier ${oos.brierScore}</span>`;
      }
      const liveHtml = live
        ? live.samples > 0
          ? `<span>🔒 實盤鎖定對帳 <strong>${live.samples}</strong> 筆：方向 <strong>${live.dirHitPct}%</strong> · 區間 ${live.bandHitPct}%${live.pending ? ` · 待對帳 ${live.pending}` : ""}（自 ${escapeHtml(live.since || "--")} 起，開盤前鎖定不可修改）</span>`
          : `<span>🔒 實盤鎖定對帳累積中（自 ${escapeHtml(live.since || "--")} 起，待對帳 ${live.pending} 筆）</span>`
        : "";
      const hiConfSpan = bt.highConfSamples ? ` · 強訊號 <strong>${bt.highConfHitPct}%</strong> (${bt.highConfSamples}日)` : "";
      const brierSpan = bt.brierScore !== undefined ? ` · Brier <strong>${bt.brierScore}</strong>` : "";

      drawerHtml = `
        <div class="fc-drawer">
          <div class="fc-drawer-tabs">${tabsHtml}</div>
          <div class="fc-bt-strip">
            <span>回測期間 <strong>${escapeHtml(bt.dateFrom || "--")} ～ ${escapeHtml(bt.dateTo || "--")}</strong> (${bt.windowDays || 63}日)</span>
            <span>3M 嚴格方向勝率 <strong>${bt.directionHitPct}%</strong>${ciStr} (固定先驗 ${bt.baselineDirHitPct}% → 自調 ${adjStr}${alwaysUpSpan} · 近20日 ${bt.recent20DirHitPct}%${hiConfSpan})</span>
            <span>區間命中 <strong>${bt.rangeHitPct}%</strong> · MAE <strong>±${bt.maePct}%</strong>${brierSpan} · 區間係數 <strong>${snap.bandQuantile ?? snap.volMultiplier ?? "--"}σ</strong></span>
            ${oosHtml}
            ${liveHtml}
          </div>
          <div class="fc-drawer-grid">
            <div class="fc-drawer-col">
              <div class="fc-col-title">五因子 63 日貝氏滾動自調權重（Bayesian Ridge）</div>
              <div class="fc-weights-list">${weightsHtml}</div>
            </div>
            <div class="fc-drawer-col">
              <div class="fc-col-title">近 12 個交易日預測 vs 實際收盤驗證（嚴格方向 / 區間）</div>
              <div class="fc-ledger-wrap">
                <table class="fc-ledger-table">
                  <thead>
                    <tr>
                      <th>日期</th>
                      <th>模型預測</th>
                      <th>實際收盤</th>
                      <th>誤差</th>
                      <th>方向/區間</th>
                    </tr>
                  </thead>
                  <tbody>${ledgerRowsHtml}</tbody>
                </table>
              </div>
            </div>
          </div>
          <div class="fc-disclaimer">
            ${escapeHtml(fc.methodology || "")}。${escapeHtml(fc.disclaimer || "")}
          </div>
        </div>
      `;
    }

    elForecastCard.innerHTML = `
      <div class="fc-header">
        <div class="fc-header-left">
          <div class="fc-title-row">
            <span class="fc-title">${escapeHtml(titleText)}</span>
            <span class="fc-model-pill">策略 2.0 貝氏自調</span>
            <span class="fc-date-pill">目標日 ${escapeHtml(fc.targetDate || "--")}</span>
          </div>
          <div class="fc-sub">
            每日收盤更新樣本 · ${sum.windowDays || 63}日（3個月）無未來函數滾動貝氏嶺回歸自調權重 · 嚴格同向回測僅供參考
          </div>
        </div>
        <div class="fc-header-right">
          <div class="fc-summary-metrics">
            <span class="fc-metric">3M均方向 <strong>${sum.avgDirectionHitPct ?? "--"}%</strong></span>
            <span class="fc-metric">區間命中 <strong>${sum.avgRangeHitPct ?? "--"}%</strong></span>
            <span class="fc-metric">均誤差 <strong>±${sum.avgMaePct ?? "--"}%</strong></span>
          </div>
          <button type="button" class="btn fc-toggle-btn ${state.forecastDrawerOpen ? "btn-active" : ""}" id="btn-toggle-forecast-drawer" aria-expanded="${state.forecastDrawerOpen}">
            ${state.forecastDrawerOpen ? "收合回測明細" : "展開 3M 回測與權重"}
          </button>
        </div>
      </div>
      <div class="fc-grid">${cardsHtml}</div>
      ${drawerHtml}
    `;
  }

  // 1. Three Major Indices (Minimalist 4-element cards + Progressive Disclosure)
  function renderIndices() {
    renderCnnFearGreedPill();
    renderMarketThermometer();
    renderMarketForecast();
    const indices = getOrderedIndices(state.quotesData?.indices || []);
    if (!indices.length) return;

    const isTw = state.market === "tw";
    const tzTag = isTw ? "TW" : "ET";
    const usInRegWindow = !isTw && getEtSessionCodeNow() === "REGULAR";
    const getIdxSess = (idx) => {
      if (isTw) {
        const st = getAsianIndexSessionState(idx.symbol);
        return { isLive: Boolean(idx.isLive) && st.isLive, inLunch: st.inLunch };
      }
      return { isLive: Boolean(idx.isLive) && usInRegWindow, inLunch: false };
    };

    elIndicesContainer.innerHTML = indices
      .map((idx, i) => {
        const dirClass = idx.isUp ? "up" : "down";
        const shortZh = getIndexShortZh(idx);
        const shortCode = getIndexShortEn(idx);
        const iSess = getIdxSess(idx);
        const idxIsLive = iSess.isLive;
        const meta = computeIndexValuationMeta(idx);
        const statePillHtml = meta
          ? `<span class="index-state-pill ${meta.compactState.tone}" title="${escapeHtml(meta.verdict.status)}">${escapeHtml(meta.compactState.label)}</span>`
          : "";
        const peMiniHtml = meta
          ? `
            <div class="index-pe-mini-wrap" title="${escapeHtml(meta.tooltip)}">
              <div class="pe-mini-meta">
                <span>PE <strong>${meta.cur.toFixed(1)}x</strong> <em>(P${Math.round(meta.pct10)})</em></span>
                <span>${meta.dd52w !== null ? `距52W高 <strong>${meta.dd52w.toFixed(1)}%</strong>` : `較10Y <strong>${meta.diff10Txt}</strong>`}</span>
              </div>
              <div class="pe-mini-track">
                <span class="pe-mini-mid-tick" style="left: ${meta.avg10Pct.toFixed(1)}%"></span>
                <span class="pe-mini-cur-dot ${meta.compactState.tone}" style="left: ${meta.curPct.toFixed(1)}%"></span>
              </div>
            </div>
          `
          : "";
        const detailsHtml = buildIndexDetailsHtml(idx, meta, idxIsLive, isTw, tzTag, iSess);

        return `
          <article class="index-card" data-idx-symbol="${escapeHtml(idx.symbol)}">
            <div class="index-card-head">
              <div class="index-card-ident">
                <span class="index-card-title">${escapeHtml(shortZh)}</span>
                <span class="index-card-code">${escapeHtml(shortCode)}</span>
              </div>
              ${statePillHtml}
            </div>
            <div class="index-price-row">
              <div class="index-close">${formatNumber(idx.close)}</div>
              <span class="index-pct-change ${dirClass}" title="漲跌 ${formatSignedNum(idx.change)} (${formatSignedPct(idx.changePct)})">${formatSignedPct(idx.changePct)}</span>
            </div>
            ${peMiniHtml}
            <div class="chart-wrap">
              <canvas class="index-canvas" id="index-canvas-${i}" data-idx="${i}"></canvas>
              <div class="chart-tooltip" id="index-tooltip-${i}"></div>
            </div>
            ${detailsHtml}
          </article>
        `;
      })
      .join("");

    requestAnimationFrame(() => drawAllIndexCharts(indices));
  }

  function drawAllIndexCharts(indices) {
    indices.forEach((idx, i) => {
      const canvas = document.getElementById(`index-canvas-${i}`);
      const tooltip = document.getElementById(`index-tooltip-${i}`);
      if (canvas) drawSingleIndexChart(canvas, tooltip, idx);
    });
  }

  function sanitizeIndexChartPoints(rawPts, isTw, openHm, closeHm) {
    if (!Array.isArray(rawPts) || rawPts.length === 0) return [];
    const valid = [];
    for (const p of rawPts) {
      if (!p || !Number.isFinite(Number(p.p)) || Number(p.p) <= 0) continue;
      const t = Number(p.t) || 0;
      const et = String(p.et || "").trim();
      const dateStr = t > 1e8 ? (isTw ? formatTwDateStr(t * 1000) : formatEtDateStr(t * 1000)) : "";
      valid.push({ t, et, p: Number(p.p), dateStr });
    }
    if (valid.length === 0) return [];

    // Keep strictly the latest trading date so previous day's full curve NEVER mixes with today's open!
    let latestDate = "";
    for (const v of valid) {
      if (v.dateStr && v.dateStr > latestDate) latestDate = v.dateStr;
    }
    const dayPts = latestDate ? valid.filter((v) => !v.dateStr || v.dateStr === latestDate) : valid;

    dayPts.sort((a, b) => {
      if (a.t && b.t && a.t !== b.t) return a.t - b.t;
      const ma = hmToMinutes(a.et) ?? 0;
      const mb = hmToMinutes(b.et) ?? 0;
      return ma - mb;
    });

    // Enforce monotonically non-decreasing session minutes so X never slashes backwards
    const clean = [];
    let lastMin = -1;
    for (const pt of dayPts) {
      const m = parseSessionMinutesFromOpen(pt.et, openHm, closeHm);
      if (m !== null) {
        if (m < lastMin) continue;
        if (m === lastMin && clean.length > 0) {
          clean[clean.length - 1] = { t: pt.t, et: pt.et, p: pt.p };
          continue;
        }
        lastMin = m;
      }
      clean.push({ t: pt.t, et: pt.et, p: pt.p });
    }
    return clean;
  }

  function drawSingleIndexChart(canvas, tooltip, idxData, hoverIndex = null) {
    const rawPts = idxData.points || [];
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height || rawPts.length < 2) return;

    const isTw = state.market === "tw" || idxData.tzLabel === "TW";
    const asianSess = isTw ? getAsianIndexSessionState(idxData.symbol) : null;
    const inRegWin = isTw ? Boolean(asianSess?.isLive) : getEtSessionCodeNow() === "REGULAR";
    const chartIsLive = Boolean(idxData.isLive) && inRegWin;
    const chartInLunch = Boolean(asianSess?.inLunch);
    const chartEarlyClose = isIndexEarlyClose(idxData, isTw, chartIsLive);
    const defaultOpen = isTw ? (idxData.symbol === "^TWII" ? "09:00" : "08:00") : "09:30";
    const defaultClose = isTw ? (idxData.symbol === "^TWII" ? "13:30" : "14:30") : chartEarlyClose ? "13:00" : "16:00";
    const openHm = idxData.openHm || defaultOpen;
    const closeHm = idxData.closeHm || defaultClose;
    const openMins = hmToMinutes(openHm) ?? (isTw ? 540 : 570);
    const closeMins = hmToMinutes(closeHm) ?? (isTw ? 810 : 960);
    const totalSessionMins = Math.max(60, closeMins - openMins);

    const pts = sanitizeIndexChartPoints(rawPts, isTw, openHm, closeHm);
    if (pts.length < 2) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);

    const ctx = canvas.getContext("2d");
    ctx.scale(dpr, dpr);

    const w = rect.width;
    const h = rect.height;
    const padTop = 6;
    const padBottom = 6;
    const padX = 2;
    const plotW = w - padX * 2;
    const plotH = h - padTop - padBottom;

    const values = pts.map((p) => p.p);
    if (state.indexDetailsOpen && idxData.prevClose) values.push(idxData.prevClose);
    let minVal = Math.min(...values);
    let maxVal = Math.max(...values);
    if (maxVal - minVal < 0.01) {
      maxVal += 1;
      minVal -= 1;
    }
    const range = maxVal - minVal;

    const xAt = (i) => {
      if (chartIsLive || chartInLunch) {
        const m = parseSessionMinutesFromOpen(pts[i]?.et, openHm, closeHm);
        if (m !== null) {
          return padX + (m / totalSessionMins) * plotW;
        }
      }
      return padX + (i / (pts.length - 1)) * plotW;
    };
    const yAt = (v) => padTop + (1 - (v - minVal) / range) * plotH;

    const isDark = state.theme === "dark";
    const lineColor = getUpDownStroke(idxData.isUp);
    const fillTop = getUpDownRgba(idxData.isUp, isDark ? 0.16 : 0.11);

    ctx.clearRect(0, 0, w, h);

    // Subtle previous close line only when details are expanded
    if (state.indexDetailsOpen && idxData.prevClose) {
      const yPrev = yAt(idxData.prevClose);
      ctx.save();
      ctx.strokeStyle = isDark ? "rgba(148, 163, 184, 0.28)" : "rgba(100, 116, 139, 0.28)";
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(padX, yPrev);
      ctx.lineTo(w - padX, yPrev);
      ctx.stroke();
      ctx.restore();
    }

    const grad = ctx.createLinearGradient(0, padTop, 0, padTop + plotH);
    grad.addColorStop(0, fillTop);
    grad.addColorStop(1, "rgba(0, 0, 0, 0)");

    ctx.beginPath();
    pts.forEach((pt, i) => {
      const x = xAt(i);
      const y = yAt(pt.p);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.lineTo(xAt(pts.length - 1), padTop + plotH);
    ctx.lineTo(xAt(0), padTop + plotH);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();

    ctx.beginPath();
    pts.forEach((pt, i) => {
      const x = xAt(i);
      const y = yAt(pt.p);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.strokeStyle = lineColor;
    ctx.lineWidth = 1.85;
    ctx.lineJoin = "round";
    ctx.stroke();

    // Live pulsing tip dot during regular session
    if (chartIsLive && pts.length > 0) {
      const lx = xAt(pts.length - 1);
      const ly = yAt(pts[pts.length - 1].p);
      ctx.save();
      ctx.fillStyle = getUpDownRgba(idxData.isUp, 0.25);
      ctx.beginPath();
      ctx.arc(lx, ly, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = lineColor;
      ctx.beginPath();
      ctx.arc(lx, ly, 2.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Clean sparkline: omit bottom 09:30 / 12:45 / 16:00 axis ticks
    if (hoverIndex !== null && pts[hoverIndex]) {
      const hp = pts[hoverIndex];
      const hx = xAt(hoverIndex);
      const hy = yAt(hp.p);

      ctx.save();
      ctx.strokeStyle = isDark ? "rgba(226, 232, 240, 0.4)" : "rgba(15, 23, 42, 0.25)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(hx, padTop);
      ctx.lineTo(hx, padTop + plotH);
      ctx.stroke();

      ctx.fillStyle = lineColor;
      ctx.beginPath();
      ctx.arc(hx, hy, 3.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      if (tooltip) {
        const pct = idxData.prevClose ? ((hp.p - idxData.prevClose) / idxData.prevClose) * 100 : 0;
        const tz = isTw ? "TW" : "ET";
        tooltip.textContent = `${hp.et} ${tz} · ${formatNumber(hp.p)} (${formatSignedPct(pct)})`;
        tooltip.style.opacity = "1";
      }
    } else if (tooltip) {
      tooltip.style.opacity = "0";
    }

    canvas.__chartState = { pts, xAt, idxData, tooltip };
    if (!canvas.dataset.bound) {
      canvas.dataset.bound = "1";
      const handleMove = (clientX) => {
        const st = canvas.__chartState;
        if (!st || !st.pts.length) return;
        const r = canvas.getBoundingClientRect();
        const relX = Math.max(0, Math.min(r.width, clientX - r.left));
        let bestIdx = 0;
        let bestDist = Infinity;
        for (let k = 0; k < st.pts.length; k++) {
          const d = Math.abs(st.xAt(k) - relX);
          if (d < bestDist) {
            bestDist = d;
            bestIdx = k;
          }
        }
        drawSingleIndexChart(canvas, st.tooltip, st.idxData, bestIdx);
      };
      canvas.addEventListener("mousemove", (e) => handleMove(e.clientX));
      canvas.addEventListener("mouseleave", () => {
        const st = canvas.__chartState;
        if (st) drawSingleIndexChart(canvas, st.tooltip, st.idxData, null);
      });
      canvas.addEventListener(
        "touchmove",
        (e) => {
          if (e.touches[0]) handleMove(e.touches[0].clientX);
        },
        { passive: true }
      );
      canvas.addEventListener("touchend", () => {
        const st = canvas.__chartState;
        if (st) drawSingleIndexChart(canvas, st.tooltip, st.idxData, null);
      });
    }
  }

  // 2. Market Headlines
  function renderMarketHeadlines() {
    const items = state.insightsData?.marketHeadlines || [];
    if (!items.length) {
      elMarketHeadlines.innerHTML = `<li class="quiet-note">目前暫無頭條資料。</li>`;
      return;
    }

    elMarketHeadlines.innerHTML = items
      .map(
        (h) => `
        <li class="market-headline-item">
          <span class="bullet-dot"></span>
          <div class="headline-body">
            <span class="js-zh-guard">${escapeHtml(h.title)}</span>
            <span class="headline-age">(${escapeHtml(h.age)})</span>
            <a class="source-link" href="${escapeHtml(h.url)}" target="_blank" rel="noopener noreferrer">
              [${escapeHtml(h.source)} ↗]
            </a>
          </div>
        </li>
      `
      )
      .join("");
  }

  function buildSparklineSvg(points, isUp) {
    if (!points || points.length < 2) return "";
    const w = 82;
    const h = 30;
    const min = Math.min(...points);
    const max = Math.max(...points);
    const span = max - min || 1;
    const coords = points
      .map((v, i) => {
        const x = ((i / (points.length - 1)) * (w - 4) + 2).toFixed(1);
        const y = (h - 4 - ((v - min) / span) * (h - 8)).toFixed(1);
        return `${x},${y}`;
      })
      .join(" ");
    const firstY = (h - 4 - ((points[0] - min) / span) * (h - 8)).toFixed(1);
    const stroke = getUpDownStroke(isUp);
    return `
      <svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" aria-hidden="true">
        <line x1="2" y1="${firstY}" x2="${w - 2}" y2="${firstY}" stroke="rgba(148,163,184,0.35)" stroke-width="1" stroke-dasharray="2,2" />
        <polyline
          fill="none"
          stroke="${stroke}"
          stroke-width="1.65"
          stroke-linecap="round"
          stroke-linejoin="round"
          points="${coords}"
        />
      </svg>
    `;
  }

  function sortItemsWithinGroup(arr) {
    const copy = [...arr];
    const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
    if (state.sortBy === "change-desc" || state.sortBy === "all-change-desc") {
      copy.sort((a, b) => num(b.changePct) - num(a.changePct));
    } else if (state.sortBy === "change-asc" || state.sortBy === "all-change-asc") {
      copy.sort((a, b) => num(a.changePct) - num(b.changePct));
    } else if (state.sortBy === "price-desc") {
      copy.sort((a, b) => num(b.price) - num(a.price));
    } else if (state.sortBy === "price-asc") {
      copy.sort((a, b) => num(a.price) - num(b.price));
    } else if (state.sortBy === "buy-desc") {
      const isTw = state.market === "tw";
      copy.sort((a, b) => {
        const aBench = a.cioSignal?.isBenchmark ? 1 : 0;
        const bBench = b.cioSignal?.isBenchmark ? 1 : 0;
        if (aBench !== bBench) return aBench - bBench;
        const aScore = resolveLiveCioDisplay(a.cioSignal, a.price, a.changePct, a.symbol, isTw).score;
        const bScore = resolveLiveCioDisplay(b.cioSignal, b.price, b.changePct, b.symbol, isTw).score;
        return num(bScore) - num(aScore);
      });
    } else if (state.sortBy === "sell-desc") {
      const isTw = state.market === "tw";
      copy.sort((a, b) => {
        const aBench = a.cioSignal?.isBenchmark ? 1 : 0;
        const bBench = b.cioSignal?.isBenchmark ? 1 : 0;
        if (aBench !== bBench) return aBench - bBench;
        const aScore = resolveLiveCioDisplay(a.cioSignal, a.price, a.changePct, a.symbol, isTw).score;
        const bScore = resolveLiveCioDisplay(b.cioSignal, b.price, b.changePct, b.symbol, isTw).score;
        return num(aScore) - num(bScore);
      });
    } else if (state.sortBy === "symbol-asc") {
      copy.sort((a, b) =>
        String(a.displaySymbol || a.symbol).localeCompare(String(b.displaySymbol || b.symbol))
      );
    } else if (state.sortBy === "symbol-desc") {
      copy.sort((a, b) =>
        String(b.displaySymbol || b.symbol).localeCompare(String(a.displaySymbol || a.symbol))
      );
    } else {
      copy.sort((a, b) => a.originalIdx - b.originalIdx);
    }
    return copy;
  }

  function syncSortUiIndicators() {
    if (elSortSelect && elSortSelect.value !== state.sortBy) {
      elSortSelect.value = state.sortBy;
    }

    const colDirMap = {
      symbol:
        state.sortBy === "symbol-asc" ? "asc" : state.sortBy === "symbol-desc" ? "desc" : null,
      price:
        state.sortBy === "price-desc" ? "desc" : state.sortBy === "price-asc" ? "asc" : null,
      change:
        state.sortBy === "change-desc" || state.sortBy === "all-change-desc"
          ? "desc"
          : state.sortBy === "change-asc" || state.sortBy === "all-change-asc"
          ? "asc"
          : null,
      sentiment:
        state.sortBy === "buy-desc" ? "desc" : state.sortBy === "sell-desc" ? "asc" : null,
    };

    colSortHeaders.forEach((hdr) => {
      const col = hdr.dataset.sortCol;
      const dir = colDirMap[col] || null;
      hdr.classList.toggle("sort-asc", dir === "asc");
      hdr.classList.toggle("sort-desc", dir === "desc");
    });
  }

  function isPriceInBuyZone(sig, price) {
    if (!sig || sig.isBenchmark) return false;
    const hi = Number(sig.buyHigh);
    const px = Number(price);
    return Number.isFinite(hi) && hi > 0 && Number.isFinite(px) && px > 0 && px <= hi * 1.005;
  }

  function isLeveragedTicker(symbol, name = "") {
    const sym = String(symbol || "").toUpperCase();
    const nm = String(name || "");
    return (
      /^(TQQQ|SOXL|UCO|UPRO|SQQQ|SOXS|UDOW|SDOW|LABU|FNGU|TECL|NVDL|NVDX|TSLL|MSTU|MSTX|CONL)$/i.test(sym) ||
      /L\.TW$/i.test(sym) ||
      /R\.TW$/i.test(sym) ||
      nm.includes("正2") ||
      nm.includes("反1") ||
      nm.includes("3倍") ||
      nm.includes("兩倍") ||
      nm.includes("2X") ||
      nm.includes("3X")
    );
  }

  function scoreToStars(score) {
    const s = Number(score);
    if (!Number.isFinite(s)) return 2.5;
    if (s >= 88) return 5.0;
    if (s >= 80) return 4.5;
    if (s >= 72) return 4.0;
    if (s >= 64) return 3.5;
    if (s >= 55) return 3.0;
    if (s >= 45) return 2.5;
    if (s >= 36) return 2.0;
    if (s >= 26) return 1.5;
    if (s >= 18) return 1.0;
    return 0.5;
  }

  const LIVE_SHOCK_NEG_KW = [
    "當機", "癱瘓", "故障", "辭職", "卸任", "換帥", "讓出執行長", "執行長下台",
    "封殺", "禁令", "出口管制", "反壟斷", "訴訟", "怒告", "調查", "清查",
    "下修", "降評", "暴雷", "會計風暴", "財報重述", "虧損擴大", "警鐘", "危機",
    "outage", "resign", "ban", "antitrust", "downgrade", "probe", "lawsuit", "sec ", "doj ",
  ];

  function getLiveVixPrice() {
    const wl = state.quotesData?.watchlist || state.cache.us.baseQuotes?.watchlist || [];
    const vq = wl.find((s) => s.symbol === "^VIX");
    return Number(vq?.price) || 19.0;
  }

  function isHeadlineNoisyForSym(sym, title) {
    const low = String(title || "").toLowerCase();
    if (sym === "AMD") {
      const hasSmci = ["美超微", "梁見後", "smci", "supermicro", "super micro"].some((b) => low.includes(b));
      if (hasSmci && !low.includes("amd") && !low.includes("蘇姿丰")) return true;
    }
    return false;
  }

  function formatStarsText(stars) {
    const n = Number(stars);
    if (!Number.isFinite(n)) return "--";
    return `${Number.isInteger(n) ? n.toFixed(0) : n.toFixed(1)}★`;
  }

  function buildCioStarsHtml(stars, isCompact = false) {
    const val = Math.max(0.5, Math.min(5, Math.round((Number(stars) || 0) * 2) / 2));
    const sz = isCompact ? 11 : 13;
    const fullPath =
      "M12 2.2l2.92 5.92 6.53.95-4.72 4.6 1.11 6.5L12 17.1l-5.84 3.07 1.11-6.5-4.72-4.6 6.53-.95L12 2.2z";
    const halfPath = "M12 2.2L9.08 8.12L2.55 9.07L7.27 13.67L6.16 20.17L12 17.1Z";
    let svgs = "";
    for (let i = 1; i <= 5; i++) {
      if (val >= i) {
        svgs += `<svg class="cio-star-svg full" viewBox="0 0 24 24" width="${sz}" height="${sz}" aria-hidden="true"><path d="${fullPath}" fill="var(--star-fill)"/></svg>`;
      } else if (val >= i - 0.5) {
        svgs += `<svg class="cio-star-svg half" viewBox="0 0 24 24" width="${sz}" height="${sz}" aria-hidden="true"><path d="${fullPath}" fill="var(--star-empty)"/><path d="${halfPath}" fill="var(--star-fill)"/></svg>`;
      } else {
        svgs += `<svg class="cio-star-svg empty" viewBox="0 0 24 24" width="${sz}" height="${sz}" aria-hidden="true"><path d="${fullPath}" fill="var(--star-empty)"/></svg>`;
      }
    }
    return `<span class="cio-stars-row" title="${formatStarsText(val)} / 5★（星數越高越適合左側低接）">${svgs}</span>`;
  }

  // Canonical intraday CIO display resolver shared by table rows, 8s DOM patches, and bottom CIO cards
  function resolveLiveCioDisplay(sig, livePrice, liveChgPct, symbol, isTw, name = "") {
    const px = Number(livePrice) || 0;
    const chg = Number(liveChgPct) || 0;
    const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

    if (!sig) {
      return {
        isBenchmark: false,
        score: 50,
        stars: 2.5,
        action: "載入中",
        tone: "neutral",
        inBuyZone: false,
        showInZoneBadge: false,
        zoneText: "--",
        isLeveraged: isLeveragedTicker(symbol, name),
      };
    }

    if (sig.isBenchmark) {
      if (symbol === "^VIX" && px > 0) {
        if (px >= 23) {
          return { isBenchmark: true, score: 28, stars: 1.0, action: "高波警戒", tone: "alert", inBuyZone: false, showInZoneBadge: false, zoneText: ">23 嚴控槓桿・分批慢接", isLeveraged: false };
        }
        if (px >= 18) {
          return { isBenchmark: true, score: 50, stars: 2.5, action: "震盪升溫", tone: "watch", inBuyZone: false, showInZoneBadge: false, zoneText: "18–23 精選支撐・勿追高", isLeveraged: false };
        }
        return { isBenchmark: true, score: 72, stars: 4.0, action: "低波平靜", tone: "bull", inBuyZone: false, showInZoneBadge: false, zoneText: "<18 風險偏好健康", isLeveraged: false };
      }
      const benchScore = Number(sig.score ?? 50);
      return {
        isBenchmark: true,
        score: benchScore,
        stars: symbol === "BOXX" ? null : scoreToStars(benchScore),
        action: sig.action || "現金彈藥池",
        tone: sig.tone || "neutral",
        inBuyZone: false,
        showInZoneBadge: false,
        zoneText: sig.zoneText || "--",
        isLeveraged: false,
      };
    }

    const isLev = isLeveragedTicker(symbol, name);
    const symUp = String(symbol || "").toUpperCase();
    const isBroadEtf = isTw
      ? /^(0050|006208|0052)(\.TW)?$/.test(symUp)
      : /^(VOO|SPY|IVV|VTI|VT|QQQ|QQQM|DIA)$/.test(symUp);
    const isCommodity = symUp === "CL=F";
    const isCrypto = /^(IBIT|MSTR|COIN)$/.test(symUp);
    const liveVix = !isTw ? getLiveVixPrice() : 19.0;

    const buyHi = Number(sig.buyHigh);
    const inBuyZone = isPriceInBuyZone(sig, px);
    let score = Number(sig.score ?? 50);

    // Live structural trend & 52W drawdown check
    const ma20 = Number(sig.ma20) || 0;
    const ma60 = Number(sig.ma60) || 0;
    const ma200 = Number(sig.ma200) || 0;
    const vsMa200 = ma200 > 0 && px > 0 ? ((px - ma200) / ma200) * 100 : 0;
    const wlQuote = (state.quotesData?.watchlist || []).find((s) => s.symbol === symbol);
    const high52 = Math.max(Number(wlQuote?.high52w) || px, px);
    const dd52w = high52 > 0 && px > 0 ? ((px - high52) / high52) * 100 : 0;
    const brokenTrend = Boolean(sig.brokenTrend) || (!isBroadEtf && ma200 > 0 && vsMa200 <= -15 && (ma20 === 0 || ma20 < ma60));
    const severeKnife = Boolean(sig.severeKnife) || (!isBroadEtf && ((ma200 > 0 && vsMa200 <= -25) || dd52w <= -40));

    // Live event-shock detection using cleaned headlines
    const stockHls = (state.insightsData?.stocks?.[symbol]?.headlines || [])
      .slice(0, 3)
      .filter((h) => !isHeadlineNoisyForSym(symUp, h?.title));
    const hlLow = stockHls.map((h) => String(h?.title || "")).join(" ").toLowerCase();
    const hasNegShock = LIVE_SHOCK_NEG_KW.some((k) => hlLow.includes(k));
    const liveEventRisk =
      Boolean(sig.eventRisk) ||
      (hasNegShock && (chg <= -2.5 || (dd52w <= -25 && vsMa200 <= -15)));

    // Adjust score dynamically when live intraday price diverges from snapshot price
    // (cap upward dip boost to +5 and disable boost during active -3.5%+ waterfall crashes!)
    if (Number.isFinite(buyHi) && buyHi > 0 && px > 0) {
      const origDist = Number.isFinite(Number(sig.distToBuyPct)) ? Number(sig.distToBuyPct) : 0;
      const liveDist = ((px - buyHi) / buyHi) * 100;
      const deltaDist = liveDist - origDist;
      if (Math.abs(deltaDist) >= 0.4) {
        let adj = -clamp(deltaDist * 1.35, -5, 14);
        if (adj > 0 && !isBroadEtf && (chg <= -3.5 || severeKnife)) adj = 0;
        score = clamp(score + adj, 12, 92);
      }
      if (!inBuyZone && liveDist > 0.5) {
        score = Math.min(score, 69);
      }
    }

    // Intraday chase ("買黑不買紅") & active waterfall guardrails
    const chaseAlert = !isLev && !isBroadEtf && !isCommodity && chg >= 4.0;
    if (chaseAlert) {
      score = Math.min(score - clamp((chg - 3.0) * 2.0, 4, 14), 60);
    } else if (!isBroadEtf && !isLev && chg <= -4.0) {
      score -= clamp((-chg - 3.0) * 1.4, 2, 7);
    }

    const rsi = Number.isFinite(Number(sig.rsi14)) ? Number(sig.rsi14) : 50;
    const liveDistPct = Number.isFinite(buyHi) && buyHi > 0 && px > 0 ? ((px - buyHi) / buyHi) * 100 : 0;
    let action = "區間觀望";
    let tone = "neutral";

    if (isLev) {
      if (chg >= 3.5) {
        score = Math.min(score, 32);
        action = "急彈調節";
        tone = "watch";
      } else if (inBuyZone && liveVix < 23 && chg > -3.5) {
        score = Math.min(score, 56);
        action = "極深試釣";
        tone = "watch";
      } else {
        score = Math.min(score, liveVix >= 23 || chg <= -3.5 ? 36 : 42);
        action = isTw ? "槓桿忌追高" : "高波禁追刀";
        tone = "alert";
      }
    } else if (liveEventRisk) {
      score = Math.min(score, 40);
      action = "利空等止跌";
      tone = "alert";
    } else if (isCommodity) {
      score = Math.min(score, 58);
      if (chg >= 2.0) {
        score = Math.min(score, 38);
        action = "油價衝高";
        tone = "alert";
      } else {
        action = chg <= -1.5 ? "油價回落" : "通膨觀察";
        tone = chg <= -1.5 ? "low" : "neutral";
      }
    } else if (severeKnife && (chg <= -2.5 || rsi < 25)) {
      score = Math.min(score, 52);
      action = "深跌等止跌";
      tone = "watch";
    } else if (isCrypto && dd52w <= -35) {
      score = Math.min(score, 56);
      action = "深跌觀察";
      tone = "watch";
    } else if (chaseAlert) {
      action = "急漲勿追";
      tone = "watch";
    } else {
      if (severeKnife) score = Math.min(score, 66);
      else if (brokenTrend) score = Math.min(score, 75);
      if (!isBroadEtf && chg <= -3.5) score = Math.min(score, 75);
      if (!isBroadEtf && chg <= -5.0) score = Math.min(score, 68);

      const trulyOverheated = rsi >= 65 || liveDistPct >= 10;
      if (!trulyOverheated && score < 35) score = 35;

      const sChk = Math.round(clamp(score, 12, 92));
      if (sChk >= 78 && inBuyZone) {
        action = "左側低接";
        tone = "bargain";
      } else if (sChk >= 66) {
        action = inBuyZone ? "分批佈局" : "拉回待接";
        tone = "low";
      } else if (sChk >= 55) {
        action = inBuyZone ? "支撐觀察" : "區間觀望";
        tone = "neutral";
      } else if (sChk >= 44) {
        action = "區間觀望";
        tone = "neutral";
      } else if (sChk >= 34) {
        action = "偏高・等回";
        tone = "high";
      } else {
        action = "過熱警戒";
        tone = "expensive";
      }
    }

    const finalScore = Math.round(clamp(score, 12, 92));
    // Only show green "入區" badge when price is inside buy zone AND stance supports buying (not alert / knife / chase)
    const showInZoneBadge =
      inBuyZone &&
      !liveEventRisk &&
      !chaseAlert &&
      tone !== "alert" &&
      action !== "深跌等止跌" &&
      (finalScore >= 64 || (isLev && action === "極深試釣"));

    return {
      isBenchmark: false,
      score: finalScore,
      stars: scoreToStars(finalScore),
      action,
      tone,
      inBuyZone,
      showInZoneBadge,
      zoneText: sig.zoneText || "--",
      isLeveraged: isLev,
      eventRisk: liveEventRisk,
      brokenTrend,
      severeKnife,
      chaseAlert,
    };
  }

  function buildSingleRowHtml(item) {
    const dirClass = item.isUp ? "up" : "down";
    const sBadge = sessionBadgeClass(item.session);
    const sent = item.sentiment;
    const sig = item.cioSignal;
    const isTw = state.market === "tw";
    const liveCio = resolveLiveCioDisplay(sig, item.price, item.changePct, item.symbol, isTw, item.name);
    const sigStars = liveCio.stars;
    const isBoxxBench = Boolean(sig && sig.isBenchmark && item.symbol === "BOXX");
    const starsText = isBoxxBench ? "現金基準" : formatStarsText(sigStars);
    const sigTone = escapeHtml(liveCio.tone || "neutral");
    const sigAction = escapeHtml(liveCio.action || "區間觀望");
    const sigZoneText = liveCio.zoneText || `6H網友 想買 ${sent.buyPct}% / 賣 ${sent.sellPct}%`;
    const sigTitle = sig?.factorsSummary
      ? `投資長左側星級 ${starsText}${isBoxxBench ? "" : "（滿分 5★，星數越高＝越便宜越適合左側低接）"}｜${sigZoneText}｜${sig.factorsSummary}`
      : `想買 ${sent.buyPct}% / 想賣 ${sent.sellPct}%`;
    const inZoneChipHtml = liveCio.showInZoneBadge ? `<span class="cio-inzone-chip">入區</span>` : "";
    const starsDisplayHtml = isBoxxBench
      ? `<span class="cio-bench-tag">現金基準</span>`
      : buildCioStarsHtml(sigStars, false);
    const barPct = isBoxxBench ? 50 : Math.max(10, Math.min(100, (Number(sigStars || 2.5) / 5) * 100));

    const isExpanded = state.expandAll || state.expandedSymbols.has(item.symbol);
    const pinned = isPinnedRow(item);
    const holdingBadgeHtml = pinned
      ? `<span class="holding-tag">${escapeHtml(item.holdingBadge || "核心")}</span>`
      : "";

    let priceSubText = "";
    if (item.extChangePct !== null && item.extChangePct !== undefined) {
      priceSubText = `收盤 ${formatNumber(item.regularPrice)} · ${item.session} ${formatSignedPct(item.extChangePct)}`;
    } else {
      priceSubText = `高 ${formatNumber(item.dayHigh)} · 低 ${formatNumber(item.dayLow)}`;
    }

    const topHl = item.headlines[0];
    const inlineHeadlineHtml = topHl
      ? `<div class="inline-hl-wrap">
          <span class="js-zh-guard">${escapeHtml(topHl.title)}</span>
          <span class="headline-age">(${escapeHtml(topHl.age)})</span>
          <a class="source-link" href="${escapeHtml(topHl.url)}" target="_blank" rel="noopener noreferrer">[${escapeHtml(topHl.source)} ↗]</a>
        </div>`
      : `<span class="quiet-note" style="padding:0">${item.category === "custom" ? "近 7 日無相關新聞" : "近 6 小時暫無重大新聞"}</span>`;

    const drawerCioHtml = sig?.factorsSummary
      ? `<div class="drawer-cio-bar"><strong>投資長左側判讀 (${escapeHtml(starsText)} · ${sigAction})：</strong>${escapeHtml(sig.factorsSummary)}</div>`
      : "";

    const drawerHeadlinesHtml = item.headlines.length
      ? `<ul class="drawer-news-list">
          ${item.headlines
            .map(
              (hl) => `
              <li class="drawer-news-item">
                <span class="bullet-dot"></span>
                <div class="headline-body">
                  <div>
                    <span class="js-zh-guard">${escapeHtml(hl.title)}</span>
                    <span class="headline-age">(${escapeHtml(hl.age)})</span>
                    <a class="source-link" href="${escapeHtml(hl.url)}" target="_blank" rel="noopener noreferrer">[${escapeHtml(hl.source)} ↗]</a>
                  </div>
                  ${hl.summary ? `<div class="drawer-news-summary js-zh-guard">${escapeHtml(hl.summary)}</div>` : ""}
                </div>
              </li>
            `
            )
            .join("")}
        </ul>`
      : `<div class="quiet-note" style="padding:0">近 6 小時無突發新聞</div>`;

    return `
      <div class="moomoo-row ${pinned ? "is-holding" : ""} ${isExpanded ? "expanded" : ""}" data-symbol="${escapeHtml(item.symbol)}">
        <div class="moomoo-row-main" role="button" tabindex="0" aria-expanded="${isExpanded}">
          <div class="cell-symbol">
            <div class="symbol-line">
              <span class="ticker-code">${escapeHtml(item.displaySymbol)}</span>
              ${holdingBadgeHtml}
              <span class="session-badge ${sBadge}">${escapeHtml(item.session)}</span>
            </div>
            <div class="company-cn" title="${escapeHtml(item.enName)}">${escapeHtml(item.name)}</div>
          </div>

          <div class="cell-spark">
            ${buildSparklineSvg(item.sparkline, item.isUp)}
          </div>

          <div class="cell-price">
            <div class="price-main">${formatNumber(item.price)}</div>
            <div class="price-sub">${escapeHtml(priceSubText)}</div>
          </div>

          <div class="cell-change">
            <span class="moomoo-chg-badge ${dirClass}">${formatSignedPct(item.changePct)}</span>
            <span class="chg-amt-sub ${dirClass}">${formatSignedNum(item.change)}</span>
          </div>

          <div class="cell-cio" title="${escapeHtml(sigTitle)}">
            <div class="cio-cell-top">
              <div class="cio-cell-left">
                <span class="cio-action-pill ${sigTone}">${sigAction}</span>
                <span class="cio-stars-wrap" aria-label="${escapeHtml(starsText)}">${starsDisplayHtml}</span>
                ${inZoneChipHtml}
              </div>
            </div>
            <div class="cio-score-track">
              <div class="cio-score-fill ${sigTone}" style="width: ${barPct}%"></div>
            </div>
            <div class="cio-zone-line ${liveCio.showInZoneBadge ? "in-zone" : ""}">${escapeHtml(sigZoneText)}</div>
          </div>

          <div class="cell-headline">
            ${inlineHeadlineHtml}
          </div>

          <div class="cell-expand">
            <span class="expand-pill">${isExpanded ? "▴" : "▾"} ${item.headlines.length}則</span>
          </div>
        </div>

        <div class="moomoo-row-drawer">
          ${drawerCioHtml}
          <div class="drawer-meta-bar">
            <span>正規收盤：<strong>${formatNumber(item.regularPrice)}</strong> (${formatSignedPct(item.regularChangePct)})</span>
            <span>當日區間：<strong>${formatNumber(item.dayLow)} – ${formatNumber(item.dayHigh)}</strong></span>
            <span>52週高點：<strong>${formatNumber(item.high52w)}</strong></span>
            <span>6H網友情緒：<strong>買${sent.buyPct}% / 賣${sent.sellPct}%</strong> (${escapeHtml(sent.summary || "綜合買賣力道")})</span>
          </div>
          ${drawerHeadlinesHtml}
        </div>
      </div>
    `;
  }

  function collectBuyZoneAlerts() {
    const rawList = state.quotesData?.watchlist || [];
    const insightsMap = state.insightsData?.stocks || {};
    const isTw = state.market === "tw";
    const oversold = [];
    const inZone = [];
    const near = [];

    for (const item of rawList) {
      const px = Number(item.price);
      if (!Number.isFinite(px) || px <= 0) continue;
      const sig = insightsMap[item.symbol]?.cioSignal;
      if (!sig || sig.isBenchmark) continue;
      const liveCio = resolveLiveCioDisplay(sig, px, item.changePct, item.symbol, isTw, item.name);
      if (liveCio.isBenchmark) continue;
      const rsi = Number(sig.rsi14);
      const buyHi = Number(sig.buyHigh);
      const buyLo = Number(sig.buyLow);
      const distPct = Number.isFinite(buyHi) && buyHi > 0 ? ((px - buyHi) / buyHi) * 100 : null;
      const isOversold = (Number.isFinite(rsi) && rsi <= 34) || (liveCio.inBuyZone && liveCio.score >= 70);

      if (isOversold) {
        oversold.push({
          symbol: item.symbol,
          code: item.displaySymbol || item.symbol,
          name: item.name,
          price: px,
          rsi: Number.isFinite(rsi) ? Math.round(rsi) : null,
          buyLo,
          buyHi,
          score: liveCio.score,
          tag: Number.isFinite(rsi) && rsi <= 34 ? `超跌 RSI ${Math.round(rsi)}` : `強低接 ${liveCio.stars.toFixed(1)}★`,
        });
      } else if (liveCio.showInZoneBadge) {
        inZone.push({
          symbol: item.symbol,
          code: item.displaySymbol || item.symbol,
          name: item.name,
          price: px,
          buyLo,
          buyHi,
          score: liveCio.score,
          tag: `入低接區 ${liveCio.stars.toFixed(1)}★`,
        });
      } else if (distPct !== null && distPct > 0 && distPct <= 2.5 && liveCio.score >= 52) {
        near.push({
          symbol: item.symbol,
          code: item.displaySymbol || item.symbol,
          name: item.name,
          price: px,
          distPct,
          buyHi,
          tag: `距低接區 +${distPct.toFixed(1)}%`,
        });
      }
    }
    oversold.sort((a, b) => b.score - a.score);
    inZone.sort((a, b) => b.score - a.score);
    near.sort((a, b) => a.distPct - b.distPct);
    return { oversold, inZone, near };
  }

  function fireBuyZoneDesktopNotifications(alerts) {
    if (!state.buyZoneNotifyEnabled) return;
    if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
    const hitItems = [...alerts.oversold, ...alerts.inZone];
    if (!hitItems.length) return;
    const today = new Date().toISOString().slice(0, 10);
    let sentMap = {};
    try {
      const saved = JSON.parse(localStorage.getItem(BUYZONE_NOTIFIED_DAY_KEY) || "{}");
      if (saved && saved.day === today && saved.sent) sentMap = saved.sent;
    } catch {
      sentMap = {};
    }
    const fresh = hitItems.filter((x) => !sentMap[x.symbol]);
    if (!fresh.length) return;
    fresh.forEach((x) => {
      sentMap[x.symbol] = 1;
    });
    try {
      localStorage.setItem(BUYZONE_NOTIFIED_DAY_KEY, JSON.stringify({ day: today, sent: sentMap }));
    } catch {
      // ignore storage errors
    }
    const body = fresh
      .slice(0, 4)
      .map((x) => `${x.code} ($${formatNumber(x.price)}) ${x.tag}`)
      .join(" ｜ ");
    try {
      new Notification("🔔 觀察名單進入超跌／建議低接區", { body, tag: `bz-${today}` });
    } catch {
      // ignore browser notification restrictions
    }
  }

  function renderBuyZoneAlertBar() {
    if (!elBuyZoneAlertBar) return;
    const rawList = state.quotesData?.watchlist || [];
    if (!rawList.length) {
      elBuyZoneAlertBar.hidden = true;
      return;
    }
    const alerts = collectBuyZoneAlerts();
    const isTw = state.market === "tw";
    const curPrefix = isTw ? "" : "$";
    const hasActive = alerts.oversold.length > 0 || alerts.inZone.length > 0;
    elBuyZoneAlertBar.hidden = false;
    elBuyZoneAlertBar.classList.toggle("is-quiet", !hasActive);

    const chips = [
      ...alerts.oversold.map(
        (x) =>
          `<button type="button" class="bz-chip oversold" data-bz-jump="${escapeHtml(x.symbol)}" title="${escapeHtml(x.name)} 現價 ${curPrefix}${formatNumber(x.price)}，建議區間 ${curPrefix}${formatNumber(x.buyLo, 0)}–${formatNumber(x.buyHi, 0)}（點擊跳至該列）">🔥 <strong>${escapeHtml(x.code)}</strong> ${curPrefix}${formatNumber(x.price)} <em>${escapeHtml(x.tag)}</em></button>`
      ),
      ...alerts.inZone.map(
        (x) =>
          `<button type="button" class="bz-chip inzone" data-bz-jump="${escapeHtml(x.symbol)}" title="${escapeHtml(x.name)} 現價 ${curPrefix}${formatNumber(x.price)}，已進入低接區 ${curPrefix}${formatNumber(x.buyLo, 0)}–${formatNumber(x.buyHi, 0)}（點擊跳至該列）">✅ <strong>${escapeHtml(x.code)}</strong> ${curPrefix}${formatNumber(x.price)} <em>${escapeHtml(x.tag)}</em></button>`
      ),
      ...alerts.near.slice(0, 4).map(
        (x) =>
          `<button type="button" class="bz-chip near" data-bz-jump="${escapeHtml(x.symbol)}" title="${escapeHtml(x.name)} 逼近建議低接區上緣 ${curPrefix}${formatNumber(x.buyHi, 0)}（點擊跳至該列）">👀 <strong>${escapeHtml(x.code)}</strong> ${curPrefix}${formatNumber(x.price)} <em>${escapeHtml(x.tag)}</em></button>`
      ),
    ];

    const notifySupported = typeof Notification !== "undefined";
    const notifyOn = state.buyZoneNotifyEnabled && notifySupported && Notification.permission === "granted";
    const notifyBtnHtml = notifySupported
      ? `<button type="button" class="btn bz-notify-btn ${notifyOn ? "btn-active" : ""}" id="btn-toggle-bz-notify" title="開啟瀏覽器桌面通知：開著網頁時，一旦有標的進入超跌或低接區立即跳通知">${notifyOn ? "🔔 提醒已開啟" : "🔕 開啟低接提醒"}</button>`
      : "";

    elBuyZoneAlertBar.innerHTML = `
      <div class="bz-left">
        <span class="bz-title">${hasActive ? "🚨 超跌／低接雷達命中" : "📡 低接點位雷達"}</span>
        ${
          chips.length
            ? `<div class="bz-chips">${chips.join("")}</div>`
            : `<span class="bz-quiet-text">目前無標的進入超跌或建議低接區，持續每 8 秒監控中。</span>`
        }
      </div>
      ${notifyBtnHtml}
    `;

    fireBuyZoneDesktopNotifications(alerts);
  }

  // 3, 4, 5. Render Firstrade / Futu Moomoo Horizontal Watchlist
  function renderWatchlist() {
    renderBuyZoneAlertBar();
    const rawList = state.quotesData?.watchlist || [];
    const insightsMap = state.insightsData?.stocks || {};

    let list = rawList.map((item, originalIdx) => {
      const ins = insightsMap[item.symbol] || {};
      const sentiment = ins.sentiment || { buyPct: 50, sellPct: 50, dominant: "buy", summary: "" };
      const cioSignal = ins.cioSignal || null;
      const headlines = ins.headlines || [];
      return { ...item, originalIdx, sentiment, cioSignal, headlines };
    });

    if (state.activeFilter === "holdings" && state.market === "tw") {
      list = list.filter((it) => isPinnedRow(it));
    } else if (state.activeFilter !== "all" && state.activeFilter !== "holdings") {
      list = list.filter((it) => it.category === state.activeFilter);
    }

    if (state.searchQuery.trim()) {
      const q = state.searchQuery.trim().toLowerCase();
      list = list.filter(
        (it) =>
          it.symbol.toLowerCase().includes(q) ||
          it.displaySymbol.toLowerCase().includes(q) ||
          it.name.toLowerCase().includes(q) ||
          it.enName.toLowerCase().includes(q)
      );
    }

    syncSortUiIndicators();

    if (!list.length) {
      elWatchlistRows.innerHTML = state.searchQuery.trim()
        ? `<div class="quiet-note">找不到符合「${escapeHtml(state.searchQuery.trim())}」的觀察標的。</div>`
        : `<div class="quiet-note">目前觀察名單為空，請點擊上方「✏️ 新增修改觀察名單」加入標的。</div>`;
      return;
    }

    const sortedAll = sortItemsWithinGroup(list);
    elWatchlistRows.innerHTML = sortedAll.map(buildSingleRowHtml).join("");
    hydrateUntranslatedDom();
  }

  const WATCHLIST_CIO_PROFILES = {
    VOO: {
      role: "S&P 500 大盤核心",
      style: "index",
      pairGroup: "us_index",
      thesis: "美國前 500 大龍頭市值加權基準，拉回即為中長線定期與分批建倉首選。",
    },
    QQQ: {
      role: "那指 100 成長基準",
      style: "index",
      pairGroup: "us_index",
      thesis: "大型科技與 AI 權值指標，適合順勢配置或大盤明顯回檔時分批承接。",
    },
    VT: {
      role: "全世界股票分散底盤",
      style: "index",
      pairGroup: null,
      thesis: "涵蓋全球逾 9,000 檔股票，有效降低單一美國市場與科技權值集中風險，適合作為長期退休核心。",
    },
    XLV: {
      role: "醫療保健防禦＋生技龍頭",
      style: "index",
      pairGroup: null,
      thesis: "兼具高齡長照剛需、大型製藥現金流與生命科學工具龍頭(TMO/DHR)，與科技股低相關且具防禦韌性。",
    },
    IHI: {
      role: "美國醫材與手術機器人",
      style: "thematic",
      pairGroup: null,
      thesis: "聚焦手術機器人(直覺外科)與高階醫療器材，兼具物理 AI 落地與少子高齡化剛性需求。",
    },
    GRID: {
      role: "AI 電力電網基礎建設",
      style: "thematic",
      pairGroup: null,
      thesis: "資料中心擴建帶動全球電網升級、變壓器與配電設備多年期剛性資本開支，屬 AI 實體基建賣鏟子。",
    },
    BOTZ: {
      role: "機器人與物理 AI 自動化",
      style: "thematic",
      pairGroup: null,
      thesis: "佈局工業、物流與醫療機器人自動化供應鏈，受惠 AI 從軟體走向實體世界，波動較大宜逢回分批。",
    },
    SMH: {
      role: "半導體全產業龍頭 ETF",
      style: "core_semi",
      pairGroup: null,
      thesis: "一籃子涵蓋輝達、台積電、博通與設備商，可平滑單一晶片股財報與競爭波動風險。",
    },
    TQQQ: {
      role: "那指 3 倍做多槓桿",
      style: "leveraged",
      pairGroup: "leveraged",
      thesis: "日內 3 倍複利槓桿具高波動耗損（Volatility Decay），僅宜極短線順勢或止穩後小倉波段。",
    },
    SOXL: {
      role: "費半 3 倍做多槓桿",
      style: "leveraged",
      pairGroup: "leveraged",
      thesis: "半導體 3 倍槓桿日內劇烈震盪，急跌切忌盲目接刀，務必等費半權值止穩再觀察。",
    },
    UCO: {
      role: "原油 2 倍做多槓桿",
      style: "leveraged",
      pairGroup: "oil",
      thesis: "追蹤兩倍原油槓桿與期貨正逆價差損耗，僅適合作為短線事件型通膨避險工具。",
    },
    GOOG: {
      role: "AI 搜尋・雲端 ＆ TPU 核心",
      style: "core_tech",
      pairGroup: null,
      thesis: "自研 TPU 晶片降低外購 GPU 依賴、雲端與搜尋現金流護城河深厚，估值相對具防禦支撐。",
    },
    MSFT: {
      role: "企業雲端與 AI 軟體龍頭",
      style: "core_tech",
      pairGroup: null,
      thesis: "Azure 與企業訂閱現金流穩健，非基本面短期利空引發之急跌往往提供中長線折價買點。",
    },
    META: {
      role: "AI 廣告變現與開源生態",
      style: "core_tech",
      pairGroup: null,
      thesis: "AI 精準廣告推升利潤率與自由現金流，震盪期高 Beta 屬性常創造波段承接與收租空間。",
    },
    TSLA: {
      role: "實體 AI・Robotaxi 高波標的",
      style: "high_beta_tech",
      pairGroup: null,
      thesis: "高隱含波動率 (IV) 與情緒擺盪劇烈，適合紀律區間操作或賣方收租策略，忌追高殺低。",
    },
    SPCX: {
      role: "SpaceX 太空探索主題",
      style: "thematic",
      pairGroup: null,
      thesis: "星鏈與航太龍頭題材彈性極高、同步伴隨估值與融資波動，適合右側順勢小倉參與。",
    },
    TSM: {
      role: "先進製程與 CoWoS 獨佔樞紐",
      style: "core_semi",
      pairGroup: null,
      thesis: "無論 GPU 或雲端巨頭自研 ASIC 誰勝出，3/2 奈米與先進封裝訂單皆由台積電獨攬。",
    },
    NVDA: {
      role: "AI 算力晶片霸主",
      style: "high_beta_semi",
      pairGroup: null,
      thesis: "資料中心算力市佔核心，惟高基期與財測/治理訊息易放大單日振幅，宜等站穩均價再行動。",
    },
    AVGO: {
      role: "客製化 AI ASIC ＆ 網通龍頭",
      style: "core_semi",
      pairGroup: null,
      thesis: "雲端大廠擴大自研 ASIC 與高速光網升級之核心贏家，兼具網通現金流與高韌性。",
    },
    AMD: {
      role: "資料中心 GPU 第二供應商",
      style: "high_beta_semi",
      pairGroup: null,
      thesis: "受惠雲端分散算力採購，但估值對毛利率與伺服器成長預期敏感，宜等均線止穩介入。",
    },
    MU: {
      role: "HBM 高頻寬記憶體循環龍頭",
      style: "high_beta_semi",
      pairGroup: null,
      thesis: "HBM 需求帶動獲利循環同時具高振幅特性，急漲急跌時務必分批節奏操作。",
    },
    INTC: {
      role: "晶圓代工轉型觀察股",
      style: "turnaround",
      pairGroup: null,
      thesis: "先進代工轉型仍處良率與現金流驗證期，波動劇烈且缺乏趨勢護城河，維持低權重追蹤。",
    },
    IAU: {
      role: "實體黃金通膨與避險資產",
      style: "hedge",
      pairGroup: null,
      thesis: "與科技權值相關性低，適合作為實質利率波動與股市震盪期間的資產配置穩定器。",
    },
    IBIT: {
      role: "比特幣現貨 ETF",
      style: "crypto",
      pairGroup: null,
      thesis: "全球美元流動性與風險偏好放大器，振幅遠超納指，宜嚴設部位上限並追蹤 ETF 資金流向。",
    },
    "CL=F": {
      role: "WTI 輕原油宏觀通膨指標",
      style: "commodity",
      pairGroup: "oil",
      thesis: "能源價格直接牽動通膨黏著度與聯準會政策路徑，急漲易壓抑科技成長股估值倍數。",
    },
  };

  const CIO_CATALYST_KEYWORDS = [
    "當機", "癱瘓", "故障", "辭職", "卸任", "換帥", "拒絕", "封殺", "禁令", "出口",
    "關稅", "反壟斷", "訴訟", "調查", "財報", "財測", "上修", "下修", "調升", "降評",
    "融資", "擴建", "13f", "勞資", "暴跌", "飆漲", "風波", "警鐘", "危機", "outage",
    "resign", "ban", "export", "antitrust", "earnings", "guidance", "downgrade", "upgrade", "tariff",
  ];

  const CIO_HEADLINE_NOISE = [
    "油菜籽", "中油", "92無鉛", "95無鉛", "印度 vix", "台股盤中", "連接器大廠", "概念股",
  ];

  function pickCleanCioHeadline(sym, headlines, usedTitles = null) {
    for (const h of headlines || []) {
      const t = String(h?.title || "").trim();
      if (!t) continue;
      if (usedTitles && usedTitles.has(t)) continue;
      const low = t.toLowerCase();
      if (CIO_HEADLINE_NOISE.some((bad) => low.includes(bad))) continue;
      if (isHeadlineNoisyForSym(String(sym || "").toUpperCase(), t)) continue;
      if (
        (sym === "CL=F" || sym === "UCO") &&
        !["原油", "油價", "wti", "opec", "crude", "oil", "brent"].some((k) => low.includes(k))
      ) {
        continue;
      }
      return h;
    }
    return null;
  }

  function getUsCioProfile(sq) {
    const sym = String(sq.symbol || "").toUpperCase();
    if (WATCHLIST_CIO_PROFILES[sym]) return WATCHLIST_CIO_PROFILES[sym];
    const extras = {
      AAPL: { role: "消費生態系與現金流龍頭", style: "core_tech", pairGroup: null, thesis: "全球硬體生態與服務訂閱護城河穩固，拉回均線支撐帶適合左側分批承接。" },
      AMZN: { role: "雲端 AWS ＆ 電商龍頭", style: "core_tech", pairGroup: null, thesis: "AWS 雲端與廣告高毛利引擎驅動自由現金流成長，回檔即具中長線低接價值。" },
      PLTR: { role: "AI 企業與國防軟體高波股", style: "high_beta_tech", pairGroup: null, thesis: "商業 AI 平台動能強但估值與振幅皆高，左側嚴守不追高、僅等深回支撐帶分批。" },
      ORCL: { role: "企業資料庫與 AI 雲端基建", style: "core_tech", pairGroup: null, thesis: "受惠雲端算力租賃與企業資料庫鎖定效應，回測季年線支撐帶勝率佳。" },
      NFLX: { role: "串流媒體與廣告變現龍頭", style: "core_tech", pairGroup: null, thesis: "訂戶現金流與定價權強，財報後劇烈回吐常帶來波段低接機會。" },
      ASML: { role: "極紫外光 (EUV) 獨佔設備商", style: "core_semi", pairGroup: null, thesis: "掌握先進製程唯一 EUV 光刻機技術護城河，景氣回調區間具備長期配置價值。" },
      ARM: { role: "AI 晶片架構授權核心", style: "high_beta_semi", pairGroup: null, thesis: "高毛利權利金商業模式惟估值彈性大，宜等回測均線支撐帶再分批布局。" },
      SMH: { role: "美國半導體核心 ETF", style: "core_semi", pairGroup: null, thesis: "涵蓋輝達、台積電與博通等半導體龍頭，拉回低接區適合分散單一個股風險。" },
      SOXX: { role: "費城半導體追蹤 ETF", style: "core_semi", pairGroup: null, thesis: "分散布局全球晶片設計與設備廠，回檔區間適合分批承接。" },
      SPY: { role: "S&P 500 大盤核心", style: "index", pairGroup: "us_index", thesis: "美國前 500 大企業市值基準，拉回低接帶即為中長線分批首選。" },
      QQQM: { role: "那指 100 低費率核心", style: "index", pairGroup: "us_index", thesis: "低內扣追蹤那斯達克 100 科技權值，回檔支撐區適合長期分批。" },
      VTI: { role: "全美股市總市場 ETF", style: "index", pairGroup: "us_index", thesis: "完整覆蓋美國大型與中小型股，逢大盤回檔分批建倉最穩健。" },
      SCHD: { role: "美股高股息品質防禦", style: "hedge", pairGroup: null, thesis: "篩選高配息與強現金流價值股，適合作為震盪期的防禦型低接配置。" },
      TLT: { role: "20 年期美國公債 ETF", style: "hedge", pairGroup: null, thesis: "長債利率敏感度高，殖利率急彈拉回至低檔區間可作為股市避險對沖。" },
      "BRK.B": { role: "波克夏多元防禦核心", style: "hedge", pairGroup: null, thesis: "龐大現金水位與保險實業護城河，大盤震盪期具優異下檔抗跌能力。" },
      MSTR: { role: "高槓桿比特幣代理股", style: "crypto", pairGroup: null, thesis: "波動遠超比特幣現貨，務必嚴設倉位上限並嚴守低接紀律、忌追高。" },
      COIN: { role: "美國合規加密交易所", style: "crypto", pairGroup: null, thesis: "高度連動加密市場成交量與幣價循環，宜採寬區間分批操作。" },
    };
    if (extras[sym]) return extras[sym];
    if (isLeveragedTicker(sym, sq.name)) {
      return {
        role: "槓桿型 ETF",
        style: "leveraged",
        pairGroup: "leveraged",
        thesis: "多倍槓桿複利波動耗損高，急跌嚴禁盲目接刀，急漲宜分批鎖利調節。",
      };
    }
    if (/ETF/i.test(String(sq.name || "")) || /ETF/i.test(String(sq.enName || ""))) {
      return {
        role: "自選美股 ETF",
        style: "index",
        pairGroup: null,
        thesis: "一籃子分散單一個股波動，對照左側低接區間於回檔時分批佈局最穩健。",
      };
    }
    return {
      role: "自選美股標的",
      style: "core_tech",
      pairGroup: null,
      thesis: "依即時均線位階、RSI 與 52 週回撤幅度執行左側分批，不追盤中高乖離。",
    };
  }

  function buildLiveUsCioAdvisory() {
    const stocksQuotes = state.quotesData?.watchlist || [];
    const indicesData = state.quotesData?.indices || [];
    const stockInsights = state.insightsData?.stocks || {};
    if (!stocksQuotes.length) {
      return {
        regimeTag: "目前美股自選名單為空",
        regimeTone: "neutral",
        regimeSummary:
          "請點擊上方「✏️ 新增修改觀察名單」加入想追蹤的美股或 ETF（支援中文如「蘋果」「亞馬遜」或英文代號），投資長將立即動態產出左側操作建議。",
        cards: [],
        scannerBullets: [],
      };
    }

    const sMap = new Map(stocksQuotes.map((s) => [s.symbol, s]));
    const iMap = new Map(indicesData.map((x) => [x.symbol, x]));
    const baseUsMap = new Map((state.cache.us.baseQuotes?.watchlist || []).map((s) => [s.symbol, s]));

    const vixQ = sMap.get("^VIX") || baseUsMap.get("^VIX") || {};
    const vix = Number(vixQ.price) || 18.0;
    const vixChg = Number(vixQ.changePct) || 0.0;
    const spxChg = Number(iMap.get("^GSPC")?.changePct) || 0.0;
    const ixicChg = Number((iMap.get("^NDX") || iMap.get("^IXIC"))?.changePct) || 0.0;
    const boxxP = Number((sMap.get("BOXX") || baseUsMap.get("BOXX"))?.price) || 119.0;
    const oilQ = sMap.get("CL=F") || baseUsMap.get("CL=F") || {};
    const oilP = Number(oilQ.price) || 0.0;
    const oilChg = Number(oilQ.changePct) || 0.0;
    const cnnFg = state.insightsData?.cnnFearGreed || {};
    const spxPe = state.insightsData?.indexValuations?.["^GSPC"] || {};
    let macroTag = "";
    if (cnnFg.score !== undefined && cnnFg.score !== null) {
      macroTag += `CNN 恐懼貪婪指數報 ${Math.round(Number(cnnFg.score))}（${cnnFg.ratingZh || ""}）`;
    }
    if (spxPe.currentPe && (spxPe.avg10yPe || spxPe.avg5yPe || spxPe.avg3yPe)) {
      const a10 = spxPe.avg10yPe ? Number(spxPe.avg10yPe) : null;
      const a5 = Number(spxPe.avg5yPe || spxPe.avg3yPe);
      const erpStr = Number.isFinite(Number(spxPe.erpPct))
        ? `、ERP ${Number(spxPe.erpPct) >= 0 ? "+" : ""}${Number(spxPe.erpPct).toFixed(1)}%`
        : "";
      const refStr = a10 ? `10年均 ${a10.toFixed(1)}x / 5年均 ${a5.toFixed(1)}x` : `5年均 ${a5.toFixed(1)}x`;
      macroTag += `${macroTag ? "、" : ""}標普 TTM PE ${Number(spxPe.currentPe).toFixed(1)}x（${refStr}${erpStr}，${spxPe.status || ""}）`;
    }
    const macroPrefix = macroTag ? `${macroTag}。` : "";

    let regimeTag = "";
    let regimeTone = "neutral";
    let regimeSummary = "";

    if (vix >= 23) {
      regimeTag = `高波動謹慎期 (VIX ${vix.toFixed(2)})`;
      regimeTone = "caution";
      regimeSummary =
        `${macroPrefix}VIX 處於 ${vix.toFixed(2)} (${formatSignedPct(vixChg)}) 高波動區，標普 ${formatSignedPct(spxChg)}、那指 ${formatSignedPct(ixicChg)}。` +
        `以下依你目前的 ${stocksQuotes.length} 檔美股自選名單動態篩選：高 IV 環境嚴禁追價 3 倍槓桿 ETF，資金宜以短債現金池作緩衝，嚴守左側紀律分批低接已落入支撐區之優質標的。`;
    } else if (vix >= 18) {
      regimeTag = `震盪分歧・精選標的期 (VIX ${vix.toFixed(2)})`;
      regimeTone = "neutral";
      regimeSummary =
        `${macroPrefix}VIX 位於 ${vix.toFixed(2)} (${formatSignedPct(vixChg)})，標普 ${formatSignedPct(spxChg)}、那指 ${formatSignedPct(ixicChg)}，市場呈現板塊輪動與事件分化。` +
        `${oilP > 0 ? `WTI 原油報 $${oilP.toFixed(2)} (${formatSignedPct(oilChg)})；` : ""}以下完全依你目前的 ${stocksQuotes.length} 檔美股自選名單即時位階、左側星級與低接區間動態排序。`;
    } else {
      regimeTag = `低波動順風期 (VIX ${vix.toFixed(2)})`;
      regimeTone = "bull";
      regimeSummary =
        `${macroPrefix}VIX 回落至 ${vix.toFixed(2)} (${formatSignedPct(vixChg)}) 穩定區間，標普 ${formatSignedPct(spxChg)}、那指 ${formatSignedPct(ixicChg)} 風險偏好健康。` +
        `以下依你目前的 ${stocksQuotes.length} 檔美股自選名單動態評比：順勢抱牢核心部位，左側買盤耐心等待回測支撐區再行加碼，槓桿型 ETF 遇急漲宜紀律調節。`;
    }

    const scored = [];
    for (const sq of stocksQuotes) {
      const sym = sq.symbol;
      if (sym === "^VIX" || sym === "BOXX") continue;
      const price = Number(sq.price) || 0;
      if (price <= 0) continue;

      const prof = getUsCioProfile(sq);
      const prevC = Number(sq.prevClose) || price;
      const chg = Number(sq.changePct) || 0;
      const dayHi = Number(sq.dayHigh) || price;
      const dayLo = Number(sq.dayLow) || price;
      const high52 = Math.max(Number(sq.high52w) || price, price);

      const dd52w = high52 > 0 ? ((price - high52) / high52) * 100.0 : 0.0;
      const rangePct = prevC > 0 && dayHi > dayLo ? ((dayHi - dayLo) / prevC) * 100.0 : 0.0;
      const posInDay = dayHi > dayLo ? (price - dayLo) / (dayHi - dayLo) : 0.5;
      const alphaSpx = chg - spxChg;

      const ins = stockInsights[sym] || {};
      const sig = ins.cioSignal || {};
      const liveCio = resolveLiveCioDisplay(sig, price, chg, sym, false, sq.name);
      const cioScore = liveCio.score;
      const cioStars = liveCio.stars;
      const cioStarsTxt = formatStarsText(cioStars);
      const inZone = liveCio.inBuyZone;
      const zoneText = liveCio.zoneText !== "--" ? liveCio.zoneText : "";
      const rsi14 = sig.rsi14;
      const sent = ins.sentiment || {};
      const buyPct = Number(sent.buyPct ?? 50);
      const sellPct = Number(sent.sellPct ?? 50);
      const allHeadlines = ins.headlines || [];
      const topHl = pickCleanCioHeadline(sym, allHeadlines);

      const style = prof.style;
      // Left-side priority score combining dip-buy opportunity, CRO warnings, and live catalysts
      let score = 0.0;
      if (inZone && cioScore >= 72) score += 26 + (cioScore - 68) * 0.9;
      else if (inZone && cioScore >= 62) score += 18 + (cioScore - 60) * 0.65;
      else if (cioScore <= 38) score += 17 + (42 - cioScore) * 0.7;
      else score += cioScore * 0.24;

      score += Math.min(24.0, Math.abs(chg) * 4.0);
      const isIntradayFade =
        rangePct >= 3.2 && posInDay <= 0.25 && dayHi >= prevC * 1.012 && chg > -4.5;
      const isIntradayRebound =
        rangePct >= 3.2 && posInDay >= 0.75 && dayLo <= prevC * 0.988 && chg < 4.5;
      if (rangePct >= 3.2) score += Math.min(10.0, (rangePct - 2.2) * 2.4);
      if (isIntradayFade || isIntradayRebound) score += 6.0;
      if (Math.abs(alphaSpx) >= 1.5) score += Math.min(10.0, Math.abs(alphaSpx) * 2.0);

      let hasUrgentNews = false;
      if (topHl) {
        const hlLow = String(topHl.title || "").toLowerCase();
        hasUrgentNews = CIO_CATALYST_KEYWORDS.some((k) => hlLow.includes(k));
        if (style === "turnaround" && hlLow.includes("輝達") && Math.abs(chg) < 4.0) {
          hasUrgentNews = false;
        }
        if (hasUrgentNews) score += 12.0;
        else if (topHl.within6h) score += 4.0;
      }

      if (sig.eventRisk) score += 16.0;
      if (style === "index" && (inZone || dd52w <= -5.0 || vix >= 22)) score += 10.0;
      else if (style === "core_tech" || style === "core_semi") score += 6.0;
      else if (style === "turnaround") score -= 8.0;
      else if (style === "leveraged") {
        if (Math.abs(chg) >= 3.5 || rangePct >= 7.0) score += 10.0;
        else score -= 8.0;
      } else if (style === "commodity" && Math.abs(chg) < 2.0) {
        score -= 6.0;
      }

      const rsiTxt = Number.isFinite(Number(rsi14)) ? `RSI ${Math.round(Number(rsi14))}，` : "";
      const zoneHint = zoneText ? `建議對照參考區間「${zoneText}」。` : "";
      let action = liveCio.action || "區間觀望";
      let actionType = "hold";
      let focusTag = "自選焦點";
      let detail = "";
      let isRiskAlert = false;

      if (liveCio.eventRisk) {
        action = "利空衝擊・等止跌";
        actionType = "alert";
        focusTag = "事件風控警戒";
        isRiskAlert = true;
        detail = `受消息面與破線修正牽動（現報 $${price.toFixed(2)}，${formatSignedPct(chg)}，${rsiTxt}距 52 週高點 ${dd52w.toFixed(1)}%，左側評級 ${cioStarsTxt}）。${prof.thesis}事件發酵期嚴禁左側接飛刀，待量縮止跌站穩均價再評估。`;
      } else if (style === "leveraged") {
        isRiskAlert = true;
        if (chg >= 3.5) {
          action = "急彈調節・落袋減碼";
          actionType = "watch";
          focusTag = "槓桿獲利管理";
          detail = `單日強彈 ${formatSignedPct(chg)}（現報 $${price.toFixed(2)}，區間 $${dayLo.toFixed(2)}–$${dayHi.toFixed(2)}，左側評級 ${cioStarsTxt}）。槓桿 ETF 不宜長抱吃震盪耗損，建議逢急漲分批鎖利調節。${zoneHint}`;
        } else if (liveCio.tone === "alert" || chg <= -3.5 || vix >= 23 || (isIntradayFade && rangePct >= 6.0)) {
          action = "高波動警戒・禁追刀";
          actionType = "alert";
          focusTag = "槓桿風控警示";
          detail = `單日波幅達 ${rangePct.toFixed(1)}%（現報 $${price.toFixed(2)}，距 52 週高點 ${dd52w.toFixed(1)}%，左側評級 ${cioStarsTxt}）。在 VIX ${vix.toFixed(2)} 環境下多倍槓桿耗損驚人，嚴禁盤中急跌盲目攤平。${zoneHint}`;
        } else {
          action = inZone ? "極深支撐・輕倉試釣" : "高波禁追刀";
          actionType = inZone ? "watch" : "alert";
          focusTag = "槓桿紀律提示";
          detail = `現報 $${price.toFixed(2)}（${formatSignedPct(chg)}，${rsiTxt}距 52 週高點 ${dd52w.toFixed(1)}%，左側評級 ${cioStarsTxt}）。${prof.thesis}${zoneHint}`;
        }
      } else if (style === "commodity") {
        if (chg >= 2.0) {
          action = "油價衝高・警覺通膨回溫";
          actionType = "alert";
          focusTag = "宏觀通膨警訊";
          isRiskAlert = true;
          detail = `WTI 原油強升 ${formatSignedPct(chg)} 至 $${price.toFixed(2)}，能源漲勢恐推升通膨預期並壓抑科技股估值倍數。${zoneHint}`;
        } else {
          action = chg <= -1.5 ? "油價回落・通膨壓力緩解" : "能源通膨觀察";
          actionType = chg <= -1.5 ? "bull" : "hold";
          focusTag = "宏觀通膨訊號";
          detail = `WTI 原油報 $${price.toFixed(2)}（${formatSignedPct(chg)}，距 52 週高點 ${dd52w.toFixed(1)}%），${prof.thesis}${zoneHint}`;
        }
      } else if (liveCio.action === "深跌等止跌") {
        action = "深跌破線・等止跌";
        actionType = "alert";
        focusTag = "破線風控警戒";
        isRiskAlert = true;
        detail = `現報 $${price.toFixed(2)}（${formatSignedPct(chg)}，${rsiTxt}距 52 週高點 ${dd52w.toFixed(1)}%，左側評級 ${cioStarsTxt}）。雖已深跌但處於破年線空頭排列，嚴禁一次重壓接刀，待量縮築底再分批試單。${zoneHint}`;
      } else if (liveCio.chaseAlert) {
        action = "急漲勿追・等回測";
        actionType = "watch";
        focusTag = "買黑不買紅提醒";
        isRiskAlert = true;
        detail = `單日急拉 ${formatSignedPct(chg)} 至 $${price.toFixed(2)}（${rsiTxt}左側評級降至 ${cioStarsTxt}）。左側交易嚴守「買黑不買紅」，切忌盤中追高，耐心等回測支撐區再介入。${zoneHint}`;
      } else if (inZone && cioScore >= 78) {
        action = "左側低接・分批進場";
        actionType = "bull";
        focusTag = style === "index" ? "指數低接首選" : "左側低接首選";
        detail = `現報 $${price.toFixed(2)}（${formatSignedPct(chg)}，${rsiTxt}距 52 週高點 ${dd52w.toFixed(1)}%）已落入左側低接區且綜合星級達 ${cioStarsTxt}。${prof.thesis}${zoneHint}`;
      } else if (inZone && cioScore >= 66) {
        action = chg <= -3.5 ? "急殺控速・小批分接" : "分批佈局・已入低接帶";
        actionType = "bull";
        focusTag = style === "index" ? "指數核心低接" : "低接帶分批";
        detail = `現報 $${price.toFixed(2)}（${formatSignedPct(chg)}，${rsiTxt}距 52 週高點 ${dd52w.toFixed(1)}%），位階處於低接參考帶內（左側評級 ${cioStarsTxt}）。${prof.thesis}${zoneHint}`;
      } else if (isIntradayFade && cioScore < 64) {
        action = "開高殺低・嚴禁接刀";
        actionType = "alert";
        focusTag = "盤中反轉警示";
        isRiskAlert = true;
        detail = `盤中自高點 $${dayHi.toFixed(2)} 回吐至 $${price.toFixed(2)}（日內振幅 ${rangePct.toFixed(1)}%，左側評級 ${cioStarsTxt}）。${prof.thesis}賣壓尚未宣洩完畢，${zoneHint}`;
      } else if (cioScore <= 43 || (!inZone && chg >= 3.5)) {
        action = cioScore < 34 ? "過熱警戒・耐心等回" : "偏高・耐心等拉回";
        actionType = cioScore < 34 ? "alert" : "watch";
        focusTag = "防追高提醒";
        isRiskAlert = cioScore < 34;
        detail = `現報 $${price.toFixed(2)}（${formatSignedPct(chg)}，${rsiTxt}高於低接支撐帶），左側風險報酬比偏弱（評級 ${cioStarsTxt}）。${prof.thesis}切忌追高，${zoneHint}`;
      } else if (chg <= -3.5) {
        action = "急跌回測・盯支撐承接";
        actionType = "watch";
        focusTag = "急跌折價掃描";
        detail = `單日拉回 ${formatSignedPct(chg)}（振幅 ${rangePct.toFixed(1)}%，${rsiTxt}距 52 週高點 ${dd52w.toFixed(1)}%，左側評級 ${cioStarsTxt}）。${prof.thesis}待確認不再破低再按階梯分批，${zoneHint}`;
      } else {
        action = inZone ? "支撐觀察・逢黑小批" : "區間觀望・待拉回";
        actionType = "hold";
        focusTag = "自選位階追蹤";
        detail = `現報 $${price.toFixed(2)}（${formatSignedPct(chg)}，${rsiTxt}距 52 週高點 ${dd52w.toFixed(1)}%，左側評級 ${cioStarsTxt}）。${prof.thesis}${zoneHint}`;
      }

      scored.push({
        symbol: sym,
        displaySymbol: sq.displaySymbol || sym,
        name: sq.name || sym,
        category: sq.category || "tech",
        price: round2(price),
        changePct: round2(chg),
        dd52w: Number(dd52w.toFixed(1)),
        rangePct: Number(rangePct.toFixed(1)),
        buyPct,
        sellPct,
        cioScore,
        cioStars,
        cioAction: liveCio.action,
        zoneText,
        inBuyZone: inZone,
        role: prof.role,
        pairGroup: prof.pairGroup,
        style,
        focusTag,
        score,
        isRiskAlert,
        action,
        actionType,
        detail,
        allHeadlines,
      });
    }

    // Separate Left-Side Opportunity Picks (sorted strictly by Star Rating / CIO Score desc)
    // from CRO Risk Alerts (placed AFTER picks with explicit red "風控警戒" badge!)
    const oppPool = scored
      .filter((it) => !it.isRiskAlert && it.style !== "leveraged" && it.style !== "commodity")
      .sort((a, b) => {
        if (b.cioScore !== a.cioScore) return b.cioScore - a.cioScore;
        if (b.inBuyZone !== a.inBuyZone) return (b.inBuyZone ? 1 : 0) - (a.inBuyZone ? 1 : 0);
        return b.score - a.score;
      });
    const riskPool = scored
      .filter((it) => it.isRiskAlert || it.actionType === "alert")
      .sort((a, b) => {
        const aUrg = (a.actionType === "alert" ? 40 : 15) + Math.abs(a.changePct) * 3 + (a.style === "leveraged" ? 10 : 0);
        const bUrg = (b.actionType === "alert" ? 40 : 15) + Math.abs(b.changePct) * 3 + (b.style === "leveraged" ? 10 : 0);
        return bUrg - aUrg;
      });

    const selectedOpps = [];
    const pairCounts = {};
    let semiCount = 0;
    const canPickOpp = (it) => {
      if (it.pairGroup && (pairCounts[it.pairGroup] || 0) >= 1) return false;
      if (it.category === "semi" && semiCount >= 2) return false;
      return true;
    };
    const commitOpp = (it) => {
      selectedOpps.push(it);
      if (it.pairGroup) pairCounts[it.pairGroup] = (pairCounts[it.pairGroup] || 0) + 1;
      if (it.category === "semi") semiCount += 1;
    };

    const targetOppCount = riskPool.length > 0 ? 4 : 6;
    for (const item of oppPool) {
      if (selectedOpps.length >= targetOppCount) break;
      if (!canPickOpp(item)) continue;
      commitOpp(item);
    }
    if (selectedOpps.length < targetOppCount) {
      for (const item of oppPool) {
        if (selectedOpps.length >= targetOppCount) break;
        if (!selectedOpps.some((x) => x.symbol === item.symbol)) commitOpp(item);
      }
    }

    const selectedRisks = [];
    let riskLevCnt = 0;
    for (const item of riskPool) {
      if (selectedRisks.length >= Math.max(0, 6 - selectedOpps.length)) break;
      if (selectedOpps.some((x) => x.symbol === item.symbol)) continue;
      if (item.style === "leveraged" && riskLevCnt >= 1) continue;
      selectedRisks.push(item);
      if (item.style === "leveraged") riskLevCnt += 1;
    }

    const combined = [...selectedOpps, ...selectedRisks].slice(0, 6);

    const usedTitles = new Set();
    let oppRank = 0;
    const cards = combined.map((it) => {
      const hl = pickCleanCioHeadline(it.symbol, it.allHeadlines, usedTitles);
      if (hl?.title) usedTitles.add(hl.title);
      const isRiskCard = Boolean(it.isRiskAlert || it.actionType === "alert");
      if (!isRiskCard) oppRank += 1;
      return {
        rank: isRiskCard ? null : oppRank,
        isRiskCard,
        symbol: it.symbol,
        displaySymbol: it.displaySymbol,
        name: it.name,
        price: it.price,
        changePct: it.changePct,
        dd52w: it.dd52w,
        rangePct: it.rangePct,
        buyPct: it.buyPct,
        sellPct: it.sellPct,
        cioScore: it.cioScore,
        cioStars: it.cioStars,
        cioAction: it.cioAction,
        zoneText: it.zoneText,
        inBuyZone: it.inBuyZone,
        role: it.role,
        focusTag: it.focusTag,
        title: `${it.displaySymbol} ${it.name} ($${it.price.toFixed(2)})`,
        action: it.action,
        actionType: it.actionType,
        detail: it.detail,
        headlineTitle: hl?.title || "",
        headlineSource: hl?.source || "",
        headlineUrl: hl?.url || "",
      };
    });

    const tradable = stocksQuotes.filter((s) => s.symbol !== "^VIX" && s.symbol !== "BOXX" && Number(s.price) > 0);
    const upCnt = tradable.filter((s) => Number(s.changePct) > 0).length;
    const downCnt = tradable.filter((s) => Number(s.changePct) < 0).length;
    const bestS = [...tradable].sort((a, b) => Number(b.changePct) - Number(a.changePct))[0];
    const worstS = [...tradable].sort((a, b) => Number(a.changePct) - Number(b.changePct))[0];
    const inZoneList = oppPool.filter((x) => x.inBuyZone && x.cioScore >= 64);

    const scannerBullets = [];
    if (bestS && worstS) {
      scannerBullets.push(
        `觀察名單廣度：可交易標的 ${tradable.length} 檔中 ${upCnt} 檔上漲 / ${downCnt} 檔下跌` +
          `（最強：${bestS.displaySymbol} ${formatSignedPct(bestS.changePct)} ｜ 最弱：${worstS.displaySymbol} ${formatSignedPct(worstS.changePct)}）。`
      );
    }
    if (inZoneList.length) {
      const topNames = inZoneList
        .slice(0, 4)
        .map((x) => `${x.displaySymbol}(${formatStarsText(x.cioStars)})`)
        .join("、");
      scannerBullets.push(
        `左側低接雷達：目前名單共有 ${inZoneList.length} 檔落入低接參考帶（優先關注：${topNames}）；VIX 報 ${vix.toFixed(2)} (${formatSignedPct(vixChg)})、停泊基準 BOXX 報 $${boxxP.toFixed(2)}，修改自選名單將立即重算建議。`
      );
    } else {
      scannerBullets.push(
        `波動與低接雷達：VIX 報 ${vix.toFixed(2)} (${formatSignedPct(vixChg)})、停泊基準 BOXX 報 $${boxxP.toFixed(2)}；目前自選名單暫無高勝率入區標的，宜保留現金耐心等拉回。`
      );
    }

    return {
      regimeTag,
      regimeTone,
      regimeSummary,
      cards,
      scannerBullets,
    };
  }

  const TW_CIO_PROFILES = {
    "2330.TW": { role: "先進製程與 CoWoS 獨佔龍頭", style: "core_semi", thesis: "2/3 奈米與先進封裝訂單能見度高，拉回支撐帶皆為中長線左側分批首選。" },
    "2454.TW": { role: "AI 邊緣晶片 ＆ 雲端 ASIC", style: "core_semi", thesis: "受惠旗艦手機與雲端大廠自研 ASIC 專案放量，回測均線具波段承接價值。" },
    "2317.TW": { role: "AI 伺服器整機櫃龍頭", style: "core_ai", thesis: "掌握輝達整機櫃主力份額且具估值保護，適合沿支撐帶左側分批佈局。" },
    "2382.TW": { role: "CSP AI 伺服器主力", style: "core_ai", thesis: "雲端大廠伺服器出貨穩定，震盪回檔時留意季線與殖利率雙重支撐。" },
    "3017.TW": { role: "AI 液冷散熱龍頭", style: "high_beta", thesis: "水冷板市佔高但股性活潑，左側買盤嚴守回檔支撐帶、忌盤中追高。" },
    "6669.TW": { role: "純 CSP AI 伺服器", style: "high_beta", thesis: "深度綁定美系雲端大廠自研伺服器，高價高波動宜分批低接控管部位。" },
    "2308.TW": { role: "AI 電源與液冷樞紐", style: "core_ai", thesis: "資料中心電源與散熱護城河穩固，深跌至年線附近常提供優質折價買點。" },
    "3711.TW": { role: "先進封測龍頭", style: "core_semi", thesis: "承接 CoWoS 外溢與高階封測需求，拉回支撐帶分批佈局勝率佳。" },
    "3661.TW": { role: "高階 ASIC 矽智財", style: "high_beta", thesis: "高彈性 IP 股受美股科技情緒牽動大，僅宜等回測支撐確認止穩後小倉分批。" },
    "3443.TW": { role: "台積電生態系 ASIC", style: "high_beta", thesis: "與先進製程緊密連動，高本益比標的務必嚴格照低接區間分批操作。" },
    "3231.TW": { role: "AI 伺服器組裝核心", style: "core_ai", thesis: "估值相對親民且受惠 GPU 基板與機櫃放量，拉回區間具防禦承接力。" },
    "2345.TW": { role: "800G AI 交換器龍頭", style: "high_beta", thesis: "雲端高速網通升級核心贏家，波動較大宜採回檔分批策略。" },
    "0050.TW": { role: "台灣前 50 大市值核心", style: "index", thesis: "涵蓋台積電與權值龍頭，大盤拉回或落入低接帶時最適合左側紀律加碼。" },
    "006208.TW": { role: "低內扣台灣 50 指數", style: "index", thesis: "長線追蹤台灣 50 權值成長，逢指數回檔分批承接省心且具複利優勢。" },
    "0052.TW": { role: "高含積量科技 ETF", style: "index", thesis: "高度聚焦台灣半導體與科技權值，適合看好先進製程但想分散個股波動者。" },
    "00878.TW": { role: "防禦高股息 ETF", style: "defensive", thesis: "波動較低具息收保護，落入季年線下方低接帶可作為資金防禦配置。" },
    "0056.TW": { role: "台灣高股息 ETF", style: "defensive", thesis: "高配息防禦屬性，適合拉回支撐區逢低布局、不追除息前高價。" },
    "00919.TW": { role: "精選高息 ETF", style: "defensive", thesis: "高息族群波動相對溫和，以回檔支撐帶分批布局降低持有成本。" },
    "00631L.TW": { role: "台股 2 倍做多槓桿 ETF", style: "leveraged", thesis: "日內 2 倍複利槓桿具高波動耗損，嚴守大盤回檔分批與急漲調節紀律。" },
    "2327.TW": { role: "全球被動元件龍頭", style: "core_ai", thesis: "車用與 AI 高階電容產品組合升級，回測低接支撐帶具備波段修復空間。" },
    "2603.TW": { role: "貨櫃航運龍頭", style: "high_beta", thesis: "景氣循環與運價波動顯著，操作嚴守不追高、僅於低檔支撐區做區間配置。" },
    "2881.TW": { role: "金控獲利龍頭", style: "defensive", thesis: "金融防禦與股息護城河穩健，拉回均線支撐帶適合中長線低接。" },
    "2303.TW": { role: "成熟製程晶圓代工", style: "defensive", thesis: "低估值與高股息保護明顯，適合區間低接、逢反彈至壓力帶調節。" },
  };

  function getTwCioProfile(sq) {
    if (TW_CIO_PROFILES[sq.symbol]) return TW_CIO_PROFILES[sq.symbol];
    const code = String(sq.displaySymbol || sq.symbol).toUpperCase();
    const nm = String(sq.name || "");
    if (/L$/.test(code) || nm.includes("正2") || nm.includes("反1") || nm.includes("2X")) {
      return {
        role: "槓桿型 ETF",
        style: "leveraged",
        thesis: "槓桿型商品波動放大且具震盪耗損，急跌嚴禁盲目重壓，急漲宜分批鎖利調節。",
      };
    }
    if (/^(0056|00878|00919|00713|00929|2412|288)/.test(code) || nm.includes("高股息") || nm.includes("高息")) {
      return {
        role: "防禦 / 息收標的",
        style: "defensive",
        thesis: "偏防禦與息收屬性，左側買盤耐心等拉回支撐區分批承接即可。",
      };
    }
    if (code.startsWith("00")) {
      return {
        role: "台股主題 ETF",
        style: "index",
        thesis: "一籃子分散個股風險，對照低接區間於大盤回檔時分批佈局最穩健。",
      };
    }
    return {
      role: "自選台股標的",
      style: "equity",
      thesis: "依即時均線位階、RSI 與量能紀律執行左側分批，不追盤中高乖離。",
    };
  }

  function buildLiveTwCioAdvisory() {
    const stocksQuotes = state.quotesData?.watchlist || [];
    const indicesData = state.quotesData?.indices || [];
    const stockInsights = state.insightsData?.stocks || {};
    if (!stocksQuotes.length) {
      return {
        regimeTag: "目前台股自選名單為空",
        regimeTone: "neutral",
        regimeSummary: "請點擊上方「✏️ 新增修改觀察名單」加入想追蹤的台股或 ETF，投資長將立即為你的名單動態產出左側操作建議。",
        cards: [],
        scannerBullets: [],
      };
    }

    const iMap = new Map(indicesData.map((x) => [x.symbol, x]));
    const taiex = iMap.get("^TWII") || {};
    const taiexP = Number(taiex.close) || 0;
    const taiexChg = Number(taiex.changePct) || 0;
    const twPe = state.insightsData?.indexValuations?.["^TWII"] || {};
    const twSent = computeTwMarketSentiment();

    let macroTag = `台股情緒溫度 ${twSent.score}（${twSent.ratingZh}）`;
    if (twPe.currentPe && (twPe.avg10yPe || twPe.avg5yPe || twPe.avg3yPe)) {
      const a10 = twPe.avg10yPe ? Number(twPe.avg10yPe) : null;
      const a5 = Number(twPe.avg5yPe || twPe.avg3yPe);
      const refStr = a10 ? `10年均 ${a10.toFixed(1)}x / 5年均 ${a5.toFixed(1)}x` : `5年均 ${a5.toFixed(1)}x`;
      macroTag += `、台股大盤 TTM PE ${Number(twPe.currentPe).toFixed(1)}x（${refStr}，${twPe.status || ""}）`;
    }
    const macroPrefix = `${macroTag}。`;

    let regimeTag = "";
    let regimeTone = "neutral";
    let regimeSummary = "";
    if (taiexChg <= -1.2) {
      regimeTag = `外資調節震盪期 (加權 ${formatSignedPct(taiexChg)})`;
      regimeTone = "caution";
      regimeSummary =
        `${macroPrefix}台股加權指數報 ${formatNumber(taiexP)}（${formatSignedPct(taiexChg)}），盤面出現回檔測試支撐。` +
        `以下依你目前的 ${stocksQuotes.length} 檔自選觀察名單動態篩選優先標的，嚴守左側「買黑不買紅、落入低接區再分批」紀律。`;
    } else if (taiexChg >= 1.0) {
      regimeTag = `多頭攻堅順風期 (加權 ${formatSignedPct(taiexChg)})`;
      regimeTone = "bull";
      regimeSummary =
        `${macroPrefix}加權指數走強至 ${formatNumber(taiexP)}（${formatSignedPct(taiexChg)}），盤面買盤活絡。` +
        `以下依你目前的 ${stocksQuotes.length} 檔自選名單動態評比：已入低接帶標的續抱或溫和分批，急漲槓桿與偏高標的忌追價、逢壓留意調節。`;
    } else {
      regimeTag = `區間換手・個股表現期 (加權 ${formatSignedPct(taiexChg)})`;
      regimeTone = "neutral";
      regimeSummary =
        `${macroPrefix}加權指數於 ${formatNumber(taiexP)}（${formatSignedPct(taiexChg)}）整理換手。` +
        `以下完全依據你目前的 ${stocksQuotes.length} 檔自選觀察名單即時位階、RSI 與低接區間動態排序，優先聚焦最具行動價值的焦點標的。`;
    }

    const scored = [];
    for (const sq of stocksQuotes) {
      const price = Number(sq.price) || 0;
      if (price <= 0) continue;

      const sym = sq.symbol;
      const prof = getTwCioProfile(sq);
      const chg = Number(sq.changePct) || 0;
      const dayHi = Number(sq.dayHigh) || price;
      const dayLo = Number(sq.dayLow) || price;
      const prevC = Number(sq.prevClose) || price;
      const high52 = Math.max(Number(sq.high52w) || price, price);
      const dd52w = high52 > 0 ? ((price - high52) / high52) * 100 : 0;
      const rangePct = prevC > 0 && dayHi > dayLo ? ((dayHi - dayLo) / prevC) * 100 : 0;
      const alphaTw = chg - taiexChg;

      const ins = stockInsights[sym] || {};
      const sig = ins.cioSignal || {};
      const liveCio = resolveLiveCioDisplay(sig, price, chg, sym, true, sq.name);
      const sent = ins.sentiment || {};
      const buyPct = Number(sent.buyPct ?? 50);
      const sellPct = Number(sent.sellPct ?? 50);
      const allHeadlines = ins.headlines || [];
      const cioScore = liveCio.score;
      const cioStars = liveCio.stars;
      const cioStarsTxt = formatStarsText(cioStars);
      const inZone = liveCio.inBuyZone;
      const zoneText = liveCio.zoneText !== "--" ? liveCio.zoneText : "";
      const rsi14 = sig.rsi14;

      // Priority score for selecting TOP 6 most actionable cards from user's TW watchlist
      let priority = 0;
      if (inZone && cioScore >= 68) priority += 26 + (cioScore - 65) * 0.85;
      else if (inZone && cioScore >= 60) priority += 18 + (cioScore - 58) * 0.6;
      else if (cioScore <= 38) priority += 20 + (42 - cioScore) * 0.7; // Overheated / leveraged trim alert!
      else priority += cioScore * 0.25;

      priority += Math.min(22, Math.abs(chg) * 3.8);
      if (Math.abs(alphaTw) >= 1.5) priority += Math.min(10, Math.abs(alphaTw) * 1.8);
      if (sig.eventRisk) priority += 18;
      if (prof.style === "leveraged" && Math.abs(chg) >= 3.0) priority += 12;
      if (prof.style === "core_semi" || prof.style === "index") priority += 4;
      if (allHeadlines.length > 0 && allHeadlines[0]?.within6h) priority += 4;

      // Determine left-side action & institutional commentary (synced 100% with liveCio)
      let action = liveCio.action || "區間觀望";
      let actionType = "hold";
      let focusTag = "自選焦點";
      let detail = "";
      let isRiskAlert = false;
      const rsiTxt = Number.isFinite(Number(rsi14)) ? `RSI ${Math.round(Number(rsi14))}，` : "";
      const zoneHint = zoneText ? `建議對照參考區間「${zoneText}」。` : "";

      if (liveCio.eventRisk) {
        action = "利空衝擊・等止跌";
        actionType = "alert";
        focusTag = "事件風控警戒";
        isRiskAlert = true;
        detail = `受消息面牽動修正 ${formatSignedPct(chg)}（${rsiTxt}距 52 週高點 ${dd52w.toFixed(1)}%，左側評級 ${cioStarsTxt}）。${prof.thesis}事件發酵期嚴禁左側硬接飛刀，靜待量縮止跌紅 K 再評估。`;
      } else if (prof.style === "leveraged") {
        isRiskAlert = true;
        if (chg >= 3.5) {
          action = "急彈調節・落袋減碼";
          actionType = "watch";
          focusTag = "槓桿獲利管理";
          detail = `單日強彈 ${formatSignedPct(chg)}（現報 NT$${formatNumber(price)}，${rsiTxt}區間 ${formatNumber(dayLo)}–${formatNumber(dayHi)}，左側評級 ${cioStarsTxt}）。${prof.thesis}${zoneHint}`;
        } else if (chg <= -3.5) {
          action = "高波急殺・極深才釣";
          actionType = "alert";
          focusTag = "槓桿風控警示";
          detail = `單日重挫 ${formatSignedPct(chg)}（振幅 ${rangePct.toFixed(1)}%，距 52 週高點 ${dd52w.toFixed(1)}%，左側評級 ${cioStarsTxt}）。槓桿型 ETF 震盪耗損大，切忌半山腰重壓攤平；${zoneHint}`;
        } else {
          action = inZone ? "極深支撐・輕倉試釣" : "槓桿忌追高";
          actionType = inZone ? "watch" : "alert";
          focusTag = "槓桿紀律提示";
          detail = `現報 NT$${formatNumber(price)}（${formatSignedPct(chg)}，${rsiTxt}距 52 週高點 ${dd52w.toFixed(1)}%，左側評級 ${cioStarsTxt}）。${prof.thesis}${zoneHint}`;
        }
      } else if (liveCio.action === "深跌等止跌") {
        action = "深跌破線・等止跌";
        actionType = "alert";
        focusTag = "破線風控警戒";
        isRiskAlert = true;
        detail = `現報 NT$${formatNumber(price)}（${formatSignedPct(chg)}，${rsiTxt}距 52 週高點 ${dd52w.toFixed(1)}%，左側評級 ${cioStarsTxt}）。目前位階深度破年線，嚴禁急跌一次重壓接刀，待量縮築底再分批評估。${zoneHint}`;
      } else if (liveCio.chaseAlert) {
        action = "急漲勿追・等回測";
        actionType = "watch";
        focusTag = "買黑不買紅提醒";
        isRiskAlert = true;
        detail = `單日急拉 ${formatSignedPct(chg)} 至 NT$${formatNumber(price)}（${rsiTxt}左側評級降至 ${cioStarsTxt}）。左側交易嚴守「買黑不買紅」，切忌盤中追價，等回測支撐再承接。${zoneHint}`;
      } else if (inZone && cioScore >= 78) {
        action = "左側低接・分批進場";
        actionType = "bull";
        focusTag = prof.style === "index" ? "指數低接首選" : "左側低接首選";
        detail = `現報 NT$${formatNumber(price)}（${formatSignedPct(chg)}，${rsiTxt}距 52 週高點 ${dd52w.toFixed(1)}%）已落入左側低接區且綜合星級達 ${cioStarsTxt}。${prof.thesis}${zoneHint}`;
      } else if (inZone && cioScore >= 66) {
        action = chg <= -3.5 ? "急殺控速・小批分接" : "分批佈局・已入低接帶";
        actionType = "bull";
        focusTag = prof.style === "index" ? "市值ETF分批" : "低接帶分批";
        detail = `現報 NT$${formatNumber(price)}（${formatSignedPct(chg)}，${rsiTxt}距 52 週高點 ${dd52w.toFixed(1)}%），位階處於低接參考帶內（左側評級 ${cioStarsTxt}）。${prof.thesis}${zoneHint}`;
      } else if (cioScore <= 43 || (!inZone && chg >= 3.0)) {
        action = cioScore < 34 ? "過熱警戒・耐心等回" : "偏高警戒・耐心等回";
        actionType = cioScore < 34 ? "alert" : "watch";
        focusTag = "防追高提醒";
        isRiskAlert = cioScore < 34;
        detail = `現報 NT$${formatNumber(price)}（${formatSignedPct(chg)}，${rsiTxt}高於低接支撐帶），左側風險報酬比已轉弱（評級 ${cioStarsTxt}）。${prof.thesis}切忌追高，${zoneHint}`;
      } else if (chg <= -3.0) {
        action = "急跌回測・盯支撐承接";
        actionType = "watch";
        focusTag = "急跌折價掃描";
        detail = `單日拉回 ${formatSignedPct(chg)}（振幅 ${rangePct.toFixed(1)}%，${rsiTxt}距 52 週高點 ${dd52w.toFixed(1)}%，左側評級 ${cioStarsTxt}）。${prof.thesis}待隔盤確認不破低點再按階梯分批，${zoneHint}`;
      } else {
        action = inZone ? "支撐觀察・逢黑小批" : "區間觀望・待拉回";
        actionType = "hold";
        focusTag = "自選位階追蹤";
        detail = `現報 NT$${formatNumber(price)}（${formatSignedPct(chg)}，${rsiTxt}距 52 週高點 ${dd52w.toFixed(1)}%，左側評級 ${cioStarsTxt}）。${prof.thesis}${zoneHint}`;
      }

      scored.push({
        symbol: sym,
        displaySymbol: sq.displaySymbol || sym,
        name: sq.name || sym,
        price: round2(price),
        changePct: round2(chg),
        dd52w: Number(dd52w.toFixed(1)),
        rangePct: Number(rangePct.toFixed(1)),
        buyPct,
        sellPct,
        cioScore,
        cioStars,
        cioAction: liveCio.action || action,
        zoneText,
        inBuyZone: inZone,
        role: prof.role,
        style: prof.style,
        focusTag,
        score: priority,
        isRiskAlert,
        action,
        actionType,
        detail,
        allHeadlines,
      });
    }

    const oppPool = scored
      .filter((it) => !it.isRiskAlert && it.style !== "leveraged")
      .sort((a, b) => {
        if (b.cioScore !== a.cioScore) return b.cioScore - a.cioScore;
        if (b.inBuyZone !== a.inBuyZone) return (b.inBuyZone ? 1 : 0) - (a.inBuyZone ? 1 : 0);
        return b.score - a.score;
      });
    const riskPool = scored
      .filter((it) => it.isRiskAlert || it.actionType === "alert")
      .sort((a, b) => {
        const aUrg = (a.actionType === "alert" ? 40 : 15) + Math.abs(a.changePct) * 3;
        const bUrg = (b.actionType === "alert" ? 40 : 15) + Math.abs(b.changePct) * 3;
        return bUrg - aUrg;
      });

    const targetOppCnt = riskPool.length > 0 ? Math.min(4, oppPool.length) : Math.min(6, oppPool.length);
    // Avoid showing duplicate 0050 + 006208 side-by-side when other strong picks exist
    const selectedOpps = [];
    let hasTw50 = false;
    for (const item of oppPool) {
      if (selectedOpps.length >= targetOppCnt) break;
      const isTw50 = item.symbol === "0050.TW" || item.symbol === "006208.TW";
      if (isTw50 && hasTw50) continue;
      selectedOpps.push(item);
      if (isTw50) hasTw50 = true;
    }
    if (selectedOpps.length < targetOppCnt) {
      for (const item of oppPool) {
        if (selectedOpps.length >= targetOppCnt) break;
        if (!selectedOpps.some((x) => x.symbol === item.symbol)) selectedOpps.push(item);
      }
    }
    const selectedRisks = riskPool
      .filter((x) => !selectedOpps.some((o) => o.symbol === x.symbol))
      .slice(0, Math.max(0, 6 - selectedOpps.length));
    const selected = [...selectedOpps, ...selectedRisks].slice(0, Math.min(6, scored.length));

    const usedTitles = new Set();
    let oppRank = 0;
    const cards = selected.map((it) => {
      const hl = pickCleanCioHeadline(it.symbol, it.allHeadlines, usedTitles);
      if (hl?.title) usedTitles.add(hl.title);
      const isRiskCard = Boolean(it.isRiskAlert || it.actionType === "alert");
      if (!isRiskCard) oppRank += 1;
      return {
        rank: isRiskCard ? null : oppRank,
        isRiskCard,
        symbol: it.symbol,
        displaySymbol: it.displaySymbol,
        name: it.name,
        price: it.price,
        changePct: it.changePct,
        dd52w: it.dd52w,
        rangePct: it.rangePct,
        buyPct: it.buyPct,
        sellPct: it.sellPct,
        cioScore: it.cioScore,
        cioStars: it.cioStars,
        cioAction: it.cioAction,
        zoneText: it.zoneText,
        inBuyZone: it.inBuyZone,
        role: it.role,
        focusTag: it.focusTag,
        title: `${it.displaySymbol} ${it.name} (NT$${formatNumber(it.price)})`,
        action: it.action,
        actionType: it.actionType,
        detail: it.detail,
        headlineTitle: hl?.title || "",
        headlineSource: hl?.source || "",
        headlineUrl: hl?.url || "",
      };
    });

    const validList = stocksQuotes.filter((s) => Number(s.price) > 0);
    const upCnt = validList.filter((s) => Number(s.changePct) > 0).length;
    const downCnt = validList.filter((s) => Number(s.changePct) < 0).length;
    const bestS = [...validList].sort((a, b) => Number(b.changePct) - Number(a.changePct))[0];
    const worstS = [...validList].sort((a, b) => Number(a.changePct) - Number(b.changePct))[0];
    const inZoneList = oppPool.filter((x) => x.inBuyZone && x.cioScore >= 64);

    const scannerBullets = [];
    if (bestS && worstS) {
      scannerBullets.push(
        `台股自選廣度：目前名單 ${validList.length} 檔中 ${upCnt} 檔上漲 / ${downCnt} 檔下跌` +
          `（最強：${bestS.displaySymbol} ${bestS.name} ${formatSignedPct(bestS.changePct)} ｜ 最弱：${worstS.displaySymbol} ${worstS.name} ${formatSignedPct(worstS.changePct)}）。`
      );
    }
    if (inZoneList.length) {
      const topNames = inZoneList
        .slice(0, 4)
        .map((x) => `${x.displaySymbol} ${x.name}(${formatStarsText(x.cioStars)})`)
        .join("、");
      scannerBullets.push(
        `左側低接雷達：目前名單共有 ${inZoneList.length} 檔已落入低接參考帶（優先關注：${topNames}）；新增或移除自選股時，上方建議會自動即時重算。`
      );
    } else {
      scannerBullets.push(
        "左側低接雷達：目前自選名單暫無標的落入高勝率低接帶，建議保留現金耐心等待拉回支撐區；新增或移除自選股時，上方建議會自動即時重算。"
      );
    }

    return {
      regimeTag,
      regimeTone,
      regimeSummary,
      cards,
      scannerBullets,
    };
  }

  // 6. Render CIO & CRO Institutional Tactical Advisory
  function renderCioAdvisory() {
    const cio =
      state.market === "us" && state.quotesData
        ? buildLiveUsCioAdvisory()
        : state.market === "tw" && state.quotesData
        ? buildLiveTwCioAdvisory()
        : state.insightsData?.cioAdvisory;

    if (!cio) {
      elCioContainer.innerHTML = `<div class="quiet-note">正在載入投資長專業操作建議…</div>`;
      return;
    }

    const isTw = state.market === "tw";
    const currencyPrefix = isTw ? "NT$" : "$";
    const cardsHtml = (cio.cards || [])
      .map((c) => {
        const rankNum = Number(c.rank);
        const isRiskCard = Boolean(c.isRiskCard);
        const hasRank = c.rank !== null && c.rank !== undefined && c.rank !== "" && Number.isFinite(rankNum) && rankNum > 0;
        const hasCardMeta = hasRank || isRiskCard;
        const rankPill = isRiskCard
          ? `<span class="cio-rank-pill risk">風控警戒</span>`
          : hasRank
          ? `<span class="cio-rank-pill ${rankNum <= 2 ? "top2" : ""}">TOP ${rankNum}</span>`
          : "";
        const priceChip =
          hasCardMeta && Number.isFinite(Number(c.price))
            ? `<span class="cio-price-chip ${Number(c.changePct) >= 0 ? "up" : "down"}">${currencyPrefix}${formatNumber(c.price)} (${formatSignedPct(c.changePct)})</span>`
            : "";
        const displayTitle = hasCardMeta && c.displaySymbol
          ? `${escapeHtml(c.displaySymbol)} ${escapeHtml(c.name || "")}`
          : escapeHtml(c.title);

        const dd52Val = Number(c.dd52w || 0);
        const dd52Formatted = Math.abs(dd52Val) < 0.05 ? "0.0%" : `${dd52Val > 0 ? "+" : ""}${dd52Val.toFixed(1)}%`;
        const cardStars = Number.isFinite(Number(c.cioStars))
          ? Number(c.cioStars)
          : Number.isFinite(Number(c.cioScore))
          ? scoreToStars(Number(c.cioScore))
          : null;
        const metaRowHtml = hasCardMeta
          ? `
            <div class="cio-meta-row">
              ${c.focusTag ? `<span class="cio-focus-tag">${escapeHtml(c.focusTag)}</span>` : ""}
              ${c.role ? `<span class="cio-meta-chip">${escapeHtml(c.role)}</span>` : ""}
              <span class="cio-meta-chip">52W ${dd52Formatted}</span>
              ${cardStars !== null ? `<span class="cio-meta-chip cio-meta-stars"><span>左側</span>${buildCioStarsHtml(cardStars, true)}<span>${escapeHtml(formatStarsText(cardStars))}</span></span>` : `<span class="cio-meta-chip">買${Number(c.buyPct ?? 50)}% / 賣${Number(c.sellPct ?? 50)}%</span>`}
              ${c.zoneText ? `<span class="cio-zone-chip">${escapeHtml(c.zoneText)}</span>` : ""}
            </div>
          `
          : "";

        const headlineNoteHtml = c.headlineTitle
          ? `
            <div class="cio-headline-note">
              <span>催化頭條：</span>
              ${
                c.headlineUrl
                  ? `<a class="js-zh-guard" href="${escapeHtml(c.headlineUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(c.headlineTitle)}</a>`
                  : `<span class="js-zh-guard">${escapeHtml(c.headlineTitle)}</span>`
              }
              ${c.headlineSource ? `<span>(${escapeHtml(c.headlineSource)})</span>` : ""}
            </div>
          `
          : "";

        return `
          <article class="cio-action-card">
            <div class="cio-card-head">
              <div class="cio-card-title-group">
                ${rankPill}
                <span class="cio-card-title">${displayTitle}</span>
                ${priceChip}
              </div>
              <span class="cio-stance-pill ${escapeHtml(c.actionType || "hold")}">${escapeHtml(c.action)}</span>
            </div>
            ${metaRowHtml}
            <p class="cio-card-body">${escapeHtml(c.detail)}</p>
            ${headlineNoteHtml}
          </article>
        `;
      })
      .join("");

    const scannerTitle =
      state.market === "us" ? "觀察名單廣度與宏觀基準" : "台股自選名單廣度與左側低接雷達";

    const scannerHtml = (cio.scannerBullets || []).length
      ? `
        <div class="cio-scanner-box">
          <div class="cio-scanner-title">${scannerTitle}</div>
          <ul class="cio-scanner-list">
            ${cio.scannerBullets
              .map(
                (b) => `
                <li class="cio-scanner-item">
                  <span class="bullet-dot"></span>
                  <span>${escapeHtml(b)}</span>
                </li>
              `
              )
              .join("")}
          </ul>
        </div>
      `
      : "";

    elCioContainer.innerHTML = `
      <div class="cio-regime-banner">
        <div class="cio-regime-top">
          <span class="cio-badge">投資長市場判讀</span>
          <strong>${escapeHtml(cio.regimeTag || "")}</strong>
        </div>
        <p class="cio-regime-text">${escapeHtml(cio.regimeSummary || "")}</p>
      </div>
      <div class="cio-cards-grid">
        ${cardsHtml}
      </div>
      ${scannerHtml}
    `;
  }

  function itemMatchesWatchlistFlash(item) {
    if (!item) return false;
    if (item.isMacro) return true;
    const watchList = state.quotesData?.watchlist || [];
    const watchSyms = new Set();
    for (const w of watchList) {
      if (w?.symbol) watchSyms.add(String(w.symbol).toUpperCase().replace(/\.(TW|TWO)$/i, ""));
      if (w?.displaySymbol) watchSyms.add(String(w.displaySymbol).toUpperCase());
    }
    if ((item.tags || []).some((t) => watchSyms.has(String(t).toUpperCase()))) return true;
    return state.market === "tw" ? Boolean(item.affectsHoldings) : Boolean(item.affectsWatchlist);
  }

  function flashTagClass(tagStr, item) {
    if (tagStr.includes("當機") || item.isOutage) return "outage";
    if (tagStr.includes("FED") || tagStr.includes("法人") || item.isMacro) return "macro";
    if (itemMatchesWatchlistFlash(item)) return "holding";
    return "";
  }

  function buildFlashTagsHtml(item) {
    const urgentHtml = item.urgent ? `<span class="flash-urgent-pill">重磅</span>` : "";
    const tagsHtml = (item.tags || [])
      .map(
        (t) =>
          `<span class="flash-tag-pill ${flashTagClass(t, item)}">${escapeHtml(t)}</span>`
      )
      .join("");
    return `${urgentHtml}${tagsHtml}`;
  }

  // 0. Render Compact Flash Wire Toggle + 7x24 Collapsible Drawer (No noisy marquee)
  function renderFlashWire() {
    const items = state.flashData?.items || [];
    const totalCount = items.length;
    const isTw = state.market === "tw";

    if (elFlashDrawerBtnText) {
      elFlashDrawerBtnText.textContent = state.flashDrawerOpen
        ? `收合快報 (${totalCount})`
        : `快報 (${totalCount})`;
    }
    if (elBtnFlashDrawer) {
      elBtnFlashDrawer.classList.toggle("btn-active", state.flashDrawerOpen);
    }

    if (elFlashUpdatedNote && state.flashData?.updatedAtTW) {
      elFlashUpdatedNote.textContent = isTw
        ? `嚴選台股 AI 與半導體供應鏈 ＆ 三大法人/大盤重磅快報 · 最新掃描：${state.flashData.updatedAtTW} (每3分)`
        : `嚴選美國前 30 大科技股 ＆ 聯準會升降息/政策衝擊 · 最新掃描：${state.flashData.updatedAtTW} (每3分)`;
    }

    if (elFlashTrack) {
      if (!items.length) {
        elFlashTrack.innerHTML = `<span class="flash-loading-text">目前暫無最新突發快報。</span>`;
        elFlashTrack.style.animation = "none";
      } else {
        const durationSec = Math.max(42, Math.round(items.length * 6.8));
        elFlashTrack.style.setProperty("--flash-duration", `${durationSec}s`);
        elFlashTrack.style.animation = "";
        const singlePassHtml = items
          .map(
            (it) => `
            <a class="flash-tape-item" href="${escapeHtml(it.url)}" target="_blank" rel="noopener noreferrer">
              <span class="flash-time-mono">${escapeHtml(it.clockTW || it.age)}</span>
              ${buildFlashTagsHtml(it)}
              <span class="flash-tape-title js-zh-guard">${escapeHtml(it.title)}</span>
              <span class="flash-tape-src">(${escapeHtml(it.source)} ↗)</span>
            </a>
            <span class="flash-tape-sep" aria-hidden="true">•</span>
          `
          )
          .join("");
        elFlashTrack.innerHTML = singlePassHtml + singlePassHtml;
        elFlashTrack.classList.toggle("paused", state.flashPaused);
      }
    }

    renderFlashDrawer();
  }

  function renderFlashDrawer() {
    if (!elFlashTimeline) return;
    let items = state.flashData?.items || [];

    if (state.flashFilter === "urgent") {
      items = items.filter((it) => it.urgent || it.isMacro || it.isOutage);
    } else if (state.flashFilter === "holdings") {
      items = items.filter((it) => itemMatchesWatchlistFlash(it));
    }

    if (!items.length) {
      elFlashTimeline.innerHTML = `<li class="quiet-note" style="grid-column: 1 / -1; padding: 6px 2px;">目前此分類暫無快報項目。</li>`;
      return;
    }

    elFlashTimeline.innerHTML = items
      .map(
        (it) => `
        <li class="flash-timeline-item">
          <div class="flash-timeline-meta">
            <span class="flash-time-mono" title="${escapeHtml(it.timeTW)}">${escapeHtml(it.clockTW || it.age)}</span>
            ${buildFlashTagsHtml(it)}
          </div>
          <div class="flash-timeline-body">
            <span class="js-zh-guard">${escapeHtml(it.title)}</span>
            <span class="headline-age">(${escapeHtml(it.age)})</span>
            <a class="source-link" href="${escapeHtml(it.url)}" target="_blank" rel="noopener noreferrer">[${escapeHtml(it.source)} ↗]</a>
          </div>
        </li>
      `
      )
      .join("");
  }

  // Client-side safety net: auto-translates any news title/summary that still contains untranslated English sentences
  const clientZhCache = new Map();
  const ALLOWED_EN_SET = new Set([
    "ai", "agi", "llm", "gpu", "cpu", "tpu", "npu", "asic", "hbm", "hbm3e", "hbm4", "dram", "nand", "cowos",
    "etf", "adr", "ipo", "ceo", "cfo", "coo", "fed", "fomc", "cpi", "pce", "gdp", "sec", "doj", "ftc",
    "aws", "azure", "gcp", "openai", "chatgpt", "gemini", "claude", "llama", "deepseek", "anthropic",
    "apple", "iphone", "ipad", "mac", "macbook", "ios", "microsoft", "windows", "nvidia", "nvda", "blackwell", "rubin",
    "google", "alphabet", "goog", "waymo", "youtube", "meta", "tesla", "tsla", "fsd", "optimus", "cybercab",
    "tsmc", "tsm", "amd", "avgo", "broadcom", "intel", "intc", "micron", "mu", "qualcomm", "qcom",
    "oracle", "orcl", "netflix", "nflx", "salesforce", "crm", "cisco", "csco", "ibm", "palantir", "pltr",
    "spacex", "spcx", "starlink", "uber", "adobe", "adbe", "crowdstrike", "crwd", "linux", "gcc",
    "voo", "qqq", "tqqq", "soxl", "boxx", "iau", "ibit", "uco", "wti", "nymex", "opec", "vix", "nasdaq",
    "vanguard", "russell", "invesco", "proshares", "ishares", "blackrock", "spdr", "vonv", "nyse",
    "gb200", "gb300", "nvlink", "csp", "bbu", "800g", "taiex", "twse", "nt",
  ]);

  function textNeedsZh(str) {
    if (!str) return false;
    const cjk = (str.match(/[\u4e00-\u9fff]/g) || []).length;
    if (cjk === 0) return /[A-Za-z]{3,}/.test(str);
    const words = (str.match(/[A-Za-z]{2,}/g) || []).map((w) => w.toLowerCase());
    const ordinary = words.filter((w) => !ALLOWED_EN_SET.has(w));
    if (cjk < 4 && ordinary.length >= 2) return true;
    if (ordinary.length >= 4 && ordinary.length > cjk * 0.35) return true;
    const clauses = str.match(/(?:[A-Za-z][A-Za-z0-9'-]*[\s,;:]+){3,}[A-Za-z][A-Za-z0-9'-]*/g) || [];
    for (const cl of clauses) {
      const cw = (cl.match(/[A-Za-z]{2,}/g) || []).map((w) => w.toLowerCase());
      if (cw.filter((w) => !ALLOWED_EN_SET.has(w)).length >= 3) return true;
    }
    return false;
  }

  async function translateChunkClient(chunk) {
    const raw = (chunk || "").trim();
    if (!raw || !textNeedsZh(raw)) return raw;
    if (clientZhCache.has(raw)) return clientZhCache.get(raw);
    try {
      const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=zh-TW&dt=t&q=${encodeURIComponent(raw)}`;
      const resp = await fetch(url);
      if (!resp.ok) return raw;
      const data = await resp.json();
      const zh = (data[0] || [])
        .map((seg) => (seg && seg[0] ? seg[0] : ""))
        .join("")
        .replace(/英偉達/g, "輝達")
        .replace(/美聯儲/g, "聯準會")
        .replace(/人擇(公司)?/g, "Anthropic")
        .replace(/星座能源/g, "Constellation Energy")
        .replace(/^Startup\s*/i, "新創公司")
        .trim();
      if (zh && /[\u4e00-\u9fff]/.test(zh)) {
        clientZhCache.set(raw, zh);
        return zh;
      }
    } catch {
      // Ignore transient client fetch error
    }
    return raw;
  }

  async function translateTextClient(raw) {
    const trimmed = (raw || "").trim();
    if (!trimmed || !textNeedsZh(trimmed)) return trimmed;
    let out = await translateChunkClient(trimmed);
    if (textNeedsZh(out)) {
      const parts = out.split(/(?<=[。！？.!?])\s*/).filter(Boolean);
      if (parts.length > 1) {
        const fixed = [];
        for (const p of parts) {
          fixed.push(textNeedsZh(p) ? await translateChunkClient(p) : p);
        }
        out = fixed.join(" ").trim();
        clientZhCache.set(trimmed, out);
      }
    }
    return out;
  }

  async function sanitizeDataTranslations() {
    const tasks = [];
    const queueField = (obj, key) => {
      if (obj && typeof obj[key] === "string" && textNeedsZh(obj[key])) {
        tasks.push(
          translateTextClient(obj[key]).then((zh) => {
            obj[key] = zh;
          })
        );
      }
    };

    if (state.flashData?.items) {
      for (const it of state.flashData.items) queueField(it, "title");
    }
    if (state.insightsData?.marketHeadlines) {
      for (const h of state.insightsData.marketHeadlines) {
        queueField(h, "title");
        queueField(h, "summary");
      }
    }
    if (state.insightsData?.stocks) {
      for (const st of Object.values(state.insightsData.stocks)) {
        for (const h of st.headlines || []) {
          queueField(h, "title");
          queueField(h, "summary");
        }
      }
    }
    if (tasks.length > 0) {
      await Promise.all(tasks);
    }
  }

  async function hydrateUntranslatedDom() {
    const nodes = Array.from(document.querySelectorAll(".js-zh-guard"));
    for (const el of nodes) {
      const raw = (el.textContent || "").trim();
      if (!textNeedsZh(raw)) continue;
      const zh = await translateTextClient(raw);
      if (zh && zh !== raw) el.textContent = zh;
    }
  }

  function pickFresherPayload(...candidates) {
    let best = null;
    let bestTs = -1;
    for (const c of candidates) {
      if (!c || typeof c !== "object") continue;
      const ts = Date.parse(c.generatedAt || "") || 0;
      if (ts > bestTs) {
        bestTs = ts;
        best = c;
      }
    }
    return best;
  }

  async function fetchJsonSafe(url) {
    try {
      const resp = await fetch(url, { cache: "no-store" });
      if (!resp.ok) return null;
      return await resp.json();
    } catch {
      return null;
    }
  }

  const CNBC_INDEX_MAP = {
    "^DJI": ".DJI",
    "^NDX": ".NDX",
    "^IXIC": ".IXIC",
    "^GSPC": ".SPX",
    "^TWII": ".TWII",
    "^N225": ".N225",
    "^KS11": ".KS11",
    "0050.TW": "0050.TW",
    "0052.TW": "0052.TW",
  };

  const CNBC_FUTURES_MAP = {
    "^DJI": { symbol: "YM=F", cnbcSymbol: "@DJ.1", code: "YM", name: "小道瓊", fullName: "小道瓊期貨" },
    "^NDX": { symbol: "NQ=F", cnbcSymbol: "@ND.1", code: "NQ", name: "小那指", fullName: "小那斯達克 100 期貨" },
    "^IXIC": { symbol: "NQ=F", cnbcSymbol: "@ND.1", code: "NQ", name: "小那指", fullName: "小那斯達克 100 期貨" },
    "^GSPC": { symbol: "ES=F", cnbcSymbol: "@SP.1", code: "ES", name: "小標普", fullName: "小標普 500 期貨" },
  };

  const CNBC_STOCK_MAP = {
    "CL=F": "@CL.1",
    "^VIX": ".VIX",
  };

  function round2(n) {
    return Math.round(Number(n) * 100) / 100;
  }

  function parseCnbcNum(val) {
    if (val === null || val === undefined || val === "") return null;
    const cleaned = String(val).replace(/[,%]/g, "").trim();
    if (!cleaned) return null;
    const n = Number.parseFloat(cleaned);
    return Number.isFinite(n) ? n : null;
  }

  function formatEtDateStr(ms) {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: "America/New_York",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(new Date(ms));
    const m = Object.fromEntries(parts.map((p) => [p.type, p.value]));
    return `${m.year}-${m.month}-${m.day}`;
  }

  function formatEtHmStr(ms) {
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: "America/New_York",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(new Date(ms));
    const m = Object.fromEntries(parts.map((p) => [p.type, p.value]));
    return `${m.hour}:${m.minute}`;
  }

  function formatTwDateStr(ms) {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: "Asia/Taipei",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(new Date(ms));
    const m = Object.fromEntries(parts.map((p) => [p.type, p.value]));
    return `${m.year}-${m.month}-${m.day}`;
  }

  function formatTwHmStr(ms) {
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Taipei",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(new Date(ms));
    const m = Object.fromEntries(parts.map((p) => [p.type, p.value]));
    return `${m.hour}:${m.minute}`;
  }

  function formatTwFullStr(ms) {
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Taipei",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    }).formatToParts(new Date(ms));
    const m = Object.fromEntries(parts.map((p) => [p.type, p.value]));
    return `${m.year}-${m.month}-${m.day} ${m.hour}:${m.minute}:${m.second}`;
  }

  function formatTwShortStr(ms) {
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Taipei",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(new Date(ms));
    const m = Object.fromEntries(parts.map((p) => [p.type, p.value]));
    return `${m.month}/${m.day} ${m.hour}:${m.minute}`;
  }

  function getEtSessionCodeNow() {
    try {
      const parts = new Intl.DateTimeFormat("en-US", {
        timeZone: "America/New_York",
        weekday: "short",
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      }).formatToParts(new Date());
      const m = Object.fromEntries(parts.map((p) => [p.type, p.value]));
      const wd = m.weekday;
      const hm = parseInt(m.hour, 10) * 60 + parseInt(m.minute, 10);
      if (wd === "Sat") return "WEEKEND";
      if (wd === "Sun") return hm >= 1200 ? "OVERNIGHT" : "WEEKEND";
      if (hm < 240) return "OVERNIGHT";
      if (hm < 570) return "PRE";
      if (hm < 960) return "REGULAR";
      if (hm < 1200) return "POST";
      return wd === "Fri" ? "WEEKEND" : "OVERNIGHT";
    } catch {
      return "REGULAR";
    }
  }

  function isTwRegularSessionNow() {
    try {
      const parts = new Intl.DateTimeFormat("en-US", {
        timeZone: "Asia/Taipei",
        weekday: "short",
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      }).formatToParts(new Date());
      const m = Object.fromEntries(parts.map((p) => [p.type, p.value]));
      if (m.weekday === "Sat" || m.weekday === "Sun") return false;
      const hm = parseInt(m.hour, 10) * 60 + parseInt(m.minute, 10);
      return hm >= 540 && hm < 812;
    } catch {
      return false;
    }
  }

  async function fetchCnbcIntradayIndexBars(cnbcSym, targetDateStr, closePrice, prevClose, lastTimeET, isLive, quoteTs) {
    try {
      const startYmd = formatEtDateStr(Date.now() - 5 * 86400_000).replace(/-/g, "");
      const endYmd = formatEtDateStr(Date.now() + 86400_000).replace(/-/g, "");
      const url = `https://ts-api.cnbc.com/harmony/app/bars/${encodeURIComponent(cnbcSym)}/5M/${startYmd}093000/${endYmd}160500/adjusted/EST5EDT.json?_=${Date.now()}`;
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 4500);
      const resp = await fetch(url, { cache: "no-store", signal: ctrl.signal });
      clearTimeout(timer);
      if (!resp.ok) return null;
      const data = await resp.json();
      const rawBars = data?.barData?.priceBars;
      if (!Array.isArray(rawBars) || !rawBars.length) return null;

      const byYmd = new Map();
      for (const b of rawBars) {
        const tt = String(b.tradeTime || "");
        if (tt.length < 12) continue;
        const ymd = tt.slice(0, 8);
        const hhmmss = tt.slice(8, 14).padEnd(6, "0");
        if (hhmmss < "093000" || hhmmss > "160000") continue;
        const closeVal = Number.parseFloat(b.close);
        if (!Number.isFinite(closeVal) || closeVal <= 0) continue;
        const dtCheck = new Date(`${ymd.slice(0, 4)}-${ymd.slice(4, 6)}-${ymd.slice(6, 8)}T12:00:00Z`);
        const dow = dtCheck.getUTCDay();
        if (dow === 0 || dow === 6) continue;
        if (!byYmd.has(ymd)) byYmd.set(ymd, []);
        byYmd.get(ymd).push({
          t: Math.floor((Number(b.tradeTimeinMills) || Date.now()) / 1000),
          et: `${tt.slice(8, 10)}:${tt.slice(10, 12)}`,
          p: round2(closeVal),
        });
      }

      if (!byYmd.size) return null;
      const wantedYmd = (targetDateStr || "").replace(/-/g, "");
      const sortedYmds = Array.from(byYmd.keys()).sort();
      const chosenYmd = byYmd.has(wantedYmd) ? wantedYmd : sortedYmds[sortedYmds.length - 1];
      const pts = byYmd.get(chosenYmd) || [];
      if (!pts.length) return null;

      if (isLive) {
        const tail = pts[pts.length - 1];
        if (Math.abs(tail.p - closePrice) > 0.005 || tail.et !== lastTimeET) {
          pts.push({ t: quoteTs || tail.t + 60, et: lastTimeET || tail.et, p: closePrice });
        }
        if (pts.length === 1) {
          pts.unshift({ t: (quoteTs || Date.now() / 1000) - 60, et: "09:30", p: prevClose || closePrice });
        }
      } else {
        // Trim trailing flat duplicate bars after 13:00 on early-close days (e.g. Black Friday)
        while (pts.length >= 2 && pts[pts.length - 1].et > "13:00" && Math.abs(pts[pts.length - 1].p - pts[pts.length - 2].p) < 0.0005) {
          pts.pop();
        }
        if (Math.abs(pts[pts.length - 1].p - closePrice) > 0.01) {
          const tailEt = pts[pts.length - 1].et <= "13:15" ? "13:00" : "16:00";
          pts.push({ t: pts[pts.length - 1].t + 60, et: tailEt, p: closePrice });
        }
      }

      const isEarlyClose = !isLive && pts.length >= 10 && pts[pts.length - 1].et <= "13:15";
      return {
        sessionDate: `${chosenYmd.slice(0, 4)}-${chosenYmd.slice(4, 6)}-${chosenYmd.slice(6, 8)}`,
        points: pts,
        isEarlyClose,
        midHm: isEarlyClose ? "11:15" : "12:45",
        closeHm: isEarlyClose ? "13:00" : "16:00",
      };
    } catch {
      return null;
    }
  }

  function lookupCnbcQuote(qBySym, sym, mappedSym) {
    const cands = [];
    if (mappedSym) cands.push(String(mappedSym).toUpperCase());
    const u = String(sym || "").toUpperCase();
    cands.push(u);
    if (u.endsWith(".TW")) cands.push(u.slice(0, -3) + "-TW");
    else if (u.endsWith("-TW")) cands.push(u.slice(0, -3) + ".TW");
    for (const k of cands) {
      const cq = qBySym.get(k);
      if (cq && parseCnbcNum(cq.last) !== null) return cq;
    }
    for (const k of cands) {
      const cq = qBySym.get(k);
      if (cq) return cq;
    }
    return null;
  }

  function resolveCnbcPrevClose(regPrice, cnbcPrev, cnbcChg, fallbackPrev, isLive) {
    if (
      cnbcPrev !== null &&
      Math.abs(regPrice - cnbcPrev) < 1e-6 &&
      cnbcChg !== null &&
      Math.abs(cnbcChg) > 1e-6
    ) {
      const recovered = regPrice - cnbcChg;
      if (recovered > 0) return recovered;
    }
    if (
      !isLive &&
      cnbcPrev !== null &&
      Math.abs(regPrice - cnbcPrev) < 1e-6 &&
      fallbackPrev !== null &&
      fallbackPrev !== undefined &&
      fallbackPrev > 0 &&
      Math.abs(regPrice - fallbackPrev) > 0.005
    ) {
      return fallbackPrev;
    }
    if (cnbcPrev !== null && cnbcPrev > 0) return cnbcPrev;
    if (fallbackPrev !== null && fallbackPrev !== undefined && fallbackPrev > 0) return fallbackPrev;
    return regPrice;
  }

  function parseCnbcLastTimeInfo(rawLastTime) {
    const trimmed = String(rawLastTime || "").trim();
    const isDateOnly = /^\d{4}-\d{2}-\d{2}$/.test(trimmed);
    const ms = !isDateOnly && trimmed ? Date.parse(trimmed) : 0;
    const ts = ms ? Math.floor(ms / 1000) : 0;
    return { isDateOnly, dateStr: isDateOnly ? trimmed : "", ms, ts };
  }

  function classifyEtExtendedSession(extMs, extType) {
    const etHm = extMs ? formatEtHmStr(extMs) : "";
    const mins = hmToMinutes(etHm);
    if (mins !== null && (mins >= 20 * 60 || mins < 4 * 60)) return "夜盤";
    if (mins !== null && mins >= 4 * 60 && mins < 9 * 60 + 30) return "盤前";
    if (mins !== null && mins >= 16 * 60 && mins < 20 * 60) return "盤後";
    return String(extType || "").toUpperCase().includes("PRE") ? "盤前" : "盤後";
  }

  function toCnyesTwSymbol(sym) {
    const u = String(sym || "").trim().toUpperCase();
    if (u === "^TWII") return "TWS:TSE01:INDEX";
    if (u.endsWith(".TW")) return `TWS:${u.slice(0, -3)}:STOCK`;
    if (u.endsWith(".TWO")) return `TWS:${u.slice(0, -4)}:STOCK`;
    return "";
  }

  /**
   * Fetch 0-second real-time Taiwan quotes directly in browser from Cnyes API (CORS *).
   * Covers TAIEX (^TWII), all TWSE listed stocks/ETFs (.TW), and TPEX OTC stocks (.TWO).
   */
  async function fetchCnyesTwQuotesMap(symbols) {
    const cnyesToOrig = new Map();
    const reqSyms = [];
    for (const sym of symbols || []) {
      const cs = toCnyesTwSymbol(sym);
      if (!cs || cnyesToOrig.has(cs)) continue;
      cnyesToOrig.set(cs, sym);
      reqSyms.push(cs);
    }
    if (!reqSyms.length) return new Map();

    const out = new Map();
    // Batch up to 35 symbols per request to keep URL concise
    const batches = [];
    for (let i = 0; i < reqSyms.length; i += 35) {
      batches.push(reqSyms.slice(i, i + 35));
    }
    await Promise.all(
      batches.map(async (batch) => {
        try {
          const url = `https://ws.api.cnyes.com/ws/api/v1/quote/quotes/${encodeURIComponent(batch.join(","))}?_=${Date.now()}`;
          const ctrl = new AbortController();
          const timer = setTimeout(() => ctrl.abort(), 4500);
          const resp = await fetch(url, { cache: "no-store", signal: ctrl.signal });
          clearTimeout(timer);
          if (!resp.ok) return;
          const payload = await resp.json();
          const rows = Array.isArray(payload?.data) ? payload.data : [];
          for (const row of rows) {
            if (!row || typeof row !== "object") continue;
            const cs = String(row["0"] || row["800013"] || "").trim();
            const origSym = cnyesToOrig.get(cs);
            if (!origSym) continue;
            const last = parseCnbcNum(row["6"]);
            if (last === null || last <= 0) continue;
            const prev = parseCnbcNum(row["21"]);
            const open = parseCnbcNum(row["19"]);
            const high = parseCnbcNum(row["12"]);
            const low = parseCnbcNum(row["13"]);
            const change = parseCnbcNum(row["11"]);
            const changePct = parseCnbcNum(row["56"]);
            const ts = Number(row["200007"]) || 0;
            out.set(origSym, {
              last,
              prev: prev !== null && prev > 0 ? prev : null,
              open: open !== null && open > 0 ? open : null,
              high: high !== null && high > 0 ? high : null,
              low: low !== null && low > 0 ? low : null,
              change,
              changePct,
              ts: ts > 1e8 ? Math.floor(ts) : 0,
            });
          }
        } catch {
          // ignore Cnyes transient error; CNBC fallback handles it
        }
      })
    );
    return out;
  }

  /**
   * Fetch 0-second real-time 5-minute TAIEX intraday bars from Cnyes (CORS *).
   */
  async function fetchCnyesTwIndexBars(closePrice, prevClose, lastTimeTw, isLive, quoteTs) {
    try {
      const url = `https://ws.api.cnyes.com/ws/api/v1/charting/history?symbol=TWS:TSE01:INDEX&resolution=5&quote=1&_=${Date.now()}`;
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 4500);
      const resp = await fetch(url, { cache: "no-store", signal: ctrl.signal });
      clearTimeout(timer);
      if (!resp.ok) return null;
      const payload = await resp.json();
      const d = payload?.data;
      const tArr = Array.isArray(d?.t) ? d.t : [];
      const cArr = Array.isArray(d?.c) ? d.c : [];
      if (!tArr.length || tArr.length !== cArr.length) return null;

      const byDate = new Map();
      for (let i = 0; i < tArr.length; i++) {
        const ts = Number(tArr[i]);
        const cVal = Number(cArr[i]);
        if (!Number.isFinite(ts) || ts < 1e8 || !Number.isFinite(cVal) || cVal <= 0) continue;
        const dStr = formatTwDateStr(ts * 1000);
        const hm = formatTwHmStr(ts * 1000);
        const mins = hmToMinutes(hm);
        if (mins === null || mins < 540 || mins > 815) continue;
        if (!byDate.has(dStr)) byDate.set(dStr, []);
        byDate.get(dStr).push({ t: Math.floor(ts), et: hm, p: round2(cVal) });
      }
      if (!byDate.size) return null;

      const sortedDates = Array.from(byDate.keys()).sort();
      const chosenDate = sortedDates[sortedDates.length - 1];
      const pts = sanitizeIndexChartPoints(byDate.get(chosenDate) || [], true, "09:00", "13:30");
      if (!pts.length) return null;

      const liveDate = quoteTs ? formatTwDateStr(quoteTs * 1000) : chosenDate;
      if (isLive && closePrice > 0 && liveDate === chosenDate) {
        const tail = pts[pts.length - 1];
        const liveHm = lastTimeTw || formatTwHmStr((quoteTs || Math.floor(Date.now() / 1000)) * 1000);
        const liveM = hmToMinutes(liveHm);
        const tailM = hmToMinutes(tail.et);
        if (liveM !== null && (tailM === null || liveM >= tailM)) {
          if (tail.et === liveHm) {
            tail.p = round2(closePrice);
            if (quoteTs) tail.t = quoteTs;
          } else {
            pts.push({ t: Math.max(quoteTs || 0, tail.t + 60), et: liveHm, p: round2(closePrice) });
          }
        }
        if (pts.length === 1) {
          pts.unshift({ t: pts[0].t - 60, et: "09:00", p: round2(prevClose || closePrice) });
        }
      }
      return { sessionDate: chosenDate, points: pts };
    } catch {
      return null;
    }
  }

  /**
   * Fetch clean single-day 5M intraday bars for Asian indices (^N225, ^KS11, ^TWII fallback)
   * from CNBC Harmony (CORS *), converting timestamps to Asia/Taipei, filtering out weekend flat ticks,
   * and correcting CNBC's +20min KOSPI publishing timestamp offset so charts draw cleanly left-to-right.
   */
  async function fetchCnbcAsianIndexBars(cnbcSym, origSym, targetDateStr, closePrice, prevClose, lastTimeTw, isLive, quoteTs) {
    try {
      const startYmd = formatEtDateStr(Date.now() - 4 * 86400_000).replace(/-/g, "");
      const endYmd = formatEtDateStr(Date.now() + 86400_000).replace(/-/g, "");
      const url = `https://ts-api.cnbc.com/harmony/app/bars/${encodeURIComponent(cnbcSym)}/5M/${startYmd}000000/${endYmd}235959/adjusted/EST5EDT.json?_=${Date.now()}`;
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 4500);
      const resp = await fetch(url, { cache: "no-store", signal: ctrl.signal });
      clearTimeout(timer);
      if (!resp.ok) return null;
      const data = await resp.json();
      const rawBars = data?.barData?.priceBars;
      if (!Array.isArray(rawBars) || !rawBars.length) return null;

      const openHm = origSym === "^TWII" ? "09:00" : "08:00";
      const closeHm = origSym === "^TWII" ? "13:30" : "14:30";
      const openM = hmToMinutes(openHm);
      const closeM = hmToMinutes(closeHm);

      // Group raw bars by Asia/Taipei weekday date first
      const rawByDate = new Map();
      for (const b of rawBars) {
        const ms = Number(b.tradeTimeinMills);
        const closeVal = Number.parseFloat(b.close);
        if (!Number.isFinite(ms) || ms < 1e11 || !Number.isFinite(closeVal) || closeVal <= 0) continue;
        const dStr = formatTwDateStr(ms);
        const dow = new Date(`${dStr}T12:00:00Z`).getUTCDay();
        if (dow === 0 || dow === 6) continue;
        const hm = formatTwHmStr(ms);
        const mins = hmToMinutes(hm);
        if (mins === null) continue;
        // Allow up to +25m tolerance before shift detection (CNBC KOSPI timestamps are shifted +20m)
        if (mins < openM || mins > closeM + 25) continue;
        if (!rawByDate.has(dStr)) rawByDate.set(dStr, []);
        rawByDate.get(dStr).push({
          t: Math.floor(ms / 1000),
          et: hm,
          mins,
          p: round2(closeVal),
          hi: parseCnbcNum(b.high),
          lo: parseCnbcNum(b.low),
        });
      }
      if (!rawByDate.size) return null;

      const sortedDates = Array.from(rawByDate.keys()).sort();
      const chosenDate = targetDateStr && rawByDate.has(targetDateStr) ? targetDateStr : sortedDates[sortedDates.length - 1];
      let dayBars = (rawByDate.get(chosenDate) || []).sort((a, b) => a.t - b.t);
      if (!dayBars.length) return null;

      // CNBC KOSPI (.KS11) 5M bar timestamps are emitted at 20-min-delayed publishing time (08:20 TW instead of 08:00 TW)
      let shiftSec = 0;
      if (origSym === "^KS11" && dayBars[0].mins >= 498 && dayBars[0].mins <= 502) {
        shiftSec = -20 * 60;
      }

      const shifted = [];
      let barHigh = 0;
      let barLow = Infinity;
      for (const b of dayBars) {
        const adjT = b.t + shiftSec;
        const adjHm = formatTwHmStr(adjT * 1000);
        const adjM = hmToMinutes(adjHm);
        if (adjM === null || adjM < openM || adjM > closeM + 5) continue;
        if (b.hi !== null && b.hi > barHigh) barHigh = b.hi;
        if (b.lo !== null && b.lo > 0 && b.lo < barLow) barLow = b.lo;
        shifted.push({ t: adjT, et: adjHm, p: b.p });
      }

      const pts = sanitizeIndexChartPoints(shifted, true, openHm, closeHm);
      if (!pts.length) return null;

      const latestBar = pts[pts.length - 1];
      const quoteDateMatch = !targetDateStr || chosenDate === targetDateStr;
      if (isLive && quoteDateMatch && closePrice > 0) {
        const liveM = hmToMinutes(lastTimeTw);
        const tailM = hmToMinutes(latestBar.et);
        // Only append restQuote tip if it is at or after the latest 5M bar (never draw backwards!)
        if (liveM !== null && (tailM === null || liveM > tailM)) {
          pts.push({ t: Math.max(quoteTs || 0, latestBar.t + 60), et: lastTimeTw, p: round2(closePrice) });
        } else if (liveM !== null && tailM !== null && liveM === tailM) {
          latestBar.p = round2(closePrice);
        }
        if (pts.length === 1) {
          pts.unshift({ t: pts[0].t - 60, et: openHm, p: round2(prevClose || closePrice) });
        }
      }

      return {
        sessionDate: chosenDate,
        points: pts,
        latestBarTs: latestBar.t,
        latestBarHm: latestBar.et,
        latestBarPrice: latestBar.p,
        barHigh: barHigh > 0 ? round2(barHigh) : null,
        barLow: Number.isFinite(barLow) && barLow > 0 ? round2(barLow) : null,
      };
    } catch {
      return null;
    }
  }

  function appendOrResetIndexLivePoint(idxObj, isTw, targetDate, prevSessionDate, liveHm, liveTs, openHm, isLive = true) {
    const sameDay = Boolean(targetDate && prevSessionDate && targetDate === prevSessionDate);
    const existingPts = Array.isArray(idxObj.points) ? idxObj.points : [];
    const lastExistingDate =
      existingPts.length > 0 && existingPts[existingPts.length - 1]?.t > 1e8
        ? isTw
          ? formatTwDateStr(existingPts[existingPts.length - 1].t * 1000)
          : formatEtDateStr(existingPts[existingPts.length - 1].t * 1000)
        : prevSessionDate;
    const isNewDay = Boolean(targetDate && lastExistingDate && targetDate > lastExistingDate);

    if (isNewDay || existingPts.length < 2) {
      // Fresh trading day! Reset points cleanly instead of appending onto yesterday's close (prevents diagonal slash!)
      const nowSec = liveTs || Math.floor(Date.now() / 1000);
      const openPt = { t: nowSec - 60, et: openHm, p: round2(idxObj.prevClose || idxObj.close) };
      const curPt = { t: nowSec, et: liveHm, p: idxObj.close };
      idxObj.points = openPt.et === curPt.et ? [openPt, { ...curPt, t: nowSec + 1 }] : [openPt, curPt];
      return true;
    }

    if (!sameDay || !isLive) return false;
    const tail = existingPts[existingPts.length - 1];
    const tailM = hmToMinutes(tail.et);
    const liveM = hmToMinutes(liveHm);
    if (liveM !== null && tailM !== null && liveM < tailM) {
      // Never append an earlier time-of-day after a later bar!
      return false;
    }
    if (Math.abs(tail.p - idxObj.close) > 0.005 || tail.et !== liveHm) {
      if (tail.et === liveHm) {
        tail.p = idxObj.close;
        tail.t = liveTs || tail.t;
      } else {
        existingPts.push({ t: Math.max(liveTs || 0, (tail.t || 0) + 60), et: liveHm, p: idxObj.close });
      }
    }
    return false;
  }

  async function applyRealtimeBrowserQuotes(quotesObj, options = {}) {
    if (!quotesObj || typeof quotesObj !== "object") return false;
    const { fetchBars = true, marketOverride = null } = options;
    try {
      const isTw = (marketOverride || state.market) === "tw";
      const idxList = quotesObj.indices || [];
      const watchList = quotesObj.watchlist || [];
      const rawSyms = [
        ...idxList.map((idx) => CNBC_INDEX_MAP[idx.symbol] || idx.symbol),
        ...(!isTw ? idxList.map((idx) => CNBC_FUTURES_MAP[idx.symbol]?.cnbcSymbol).filter(Boolean) : []),
        ...watchList.map((st) => CNBC_STOCK_MAP[st.symbol] || st.symbol),
      ];
      const expandedSyms = [];
      const seenSyms = new Set();
      for (const s of rawSyms) {
        const list = isTw && String(s).toUpperCase().endsWith(".TW") ? [s, s.slice(0, -3) + "-TW"] : [s];
        for (const cand of list) {
          const cu = String(cand).toUpperCase();
          if (!seenSyms.has(cu)) {
            seenSyms.add(cu);
            expandedSyms.push(cand);
          }
        }
      }
      if (!expandedSyms.length) return false;

      const url =
        "https://quote.cnbc.com/quote-html-webservice/restQuote/symbolType/symbol?symbols=" +
        encodeURIComponent(expandedSyms.join("|")) +
        `&requestMethod=itv&noform=1&partnerId=2&fund=1&exthrs=1&output=json&events=1&_=${Date.now()}`;

      // For Taiwan market, fetch 0-second Cnyes live quotes in parallel with CNBC (CNBC covers JP/KR + fallback)!
      const cnyesPromise = isTw
        ? fetchCnyesTwQuotesMap([...idxList.map((x) => x.symbol), ...watchList.map((x) => x.symbol)])
        : Promise.resolve(new Map());

      const cnbcPromise = (async () => {
        try {
          const ctrl = new AbortController();
          const timer = setTimeout(() => ctrl.abort(), 4500);
          const resp = await fetch(url, { cache: "no-store", signal: ctrl.signal });
          clearTimeout(timer);
          if (!resp.ok) return new Map();
          const payload = await resp.json();
          const rawQuotes = payload?.FormattedQuoteResult?.FormattedQuote;
          const map = new Map();
          if (Array.isArray(rawQuotes)) {
            for (const rq of rawQuotes) {
              if (rq?.symbol) map.set(String(rq.symbol).toUpperCase(), rq);
            }
          }
          return map;
        } catch {
          return new Map();
        }
      })();

      const [cnyesBySym, qBySym] = await Promise.all([cnyesPromise, cnbcPromise]);
      if (!qBySym.size && !cnyesBySym.size) return false;

      let anyUpdated = false;
      const etSessionNow = getEtSessionCodeNow();
      const inRegularWindow = isTw ? isTwRegularSessionNow() : etSessionNow === "REGULAR";

      // 1. Update Three Major Indices (US or TW/JP/KR) + US Index Futures (YM / NQ / ES)
      const barTasks = [];
      const futSessNow = !isTw ? getUsFuturesSessionStatus() : null;
      for (const idxObj of idxList) {
        if (!isTw && CNBC_FUTURES_MAP[idxObj.symbol]) {
          const fCfg = CNBC_FUTURES_MAP[idxObj.symbol];
          const fcq = lookupCnbcQuote(qBySym, fCfg.cnbcSymbol, fCfg.cnbcSymbol);
          const fPrice = fcq ? parseCnbcNum(fcq.last) : null;
          if (fPrice !== null && fPrice > 0) {
            const fRawPrev = parseCnbcNum(fcq.previous_day_closing);
            const fRawChg = parseCnbcNum(fcq.change);
            const fPrev = resolveCnbcPrevClose(
              fPrice,
              fRawPrev,
              fRawChg,
              idxObj.futures?.prevClose,
              Boolean(futSessNow?.isLive)
            );
            const fChg = fRawChg ?? fPrice - fPrev;
            const fPct = parseCnbcNum(fcq.change_pct) ?? (fPrev ? (fChg / fPrev) * 100 : 0);
            const fHi = parseCnbcNum(fcq.high);
            const fLo = parseCnbcNum(fcq.low);
            const fMs = fcq.last_time ? Date.parse(fcq.last_time) : 0;
            const fTs = fMs ? Math.floor(fMs / 1000) : Math.floor(Date.now() / 1000);
            idxObj.futures = {
              symbol: fCfg.symbol,
              cnbcSymbol: fCfg.cnbcSymbol,
              code: fCfg.code,
              name: fCfg.name,
              price: round2(fPrice),
              prevClose: round2(fPrev),
              change: round2(fChg),
              changePct: round2(fPct),
              high: round2(fHi !== null && fHi > 0 ? Math.max(fHi, fPrice) : Math.max(idxObj.futures?.high || fPrice, fPrice)),
              low: round2(fLo !== null && fLo > 0 ? Math.min(fLo, fPrice) : Math.min(idxObj.futures?.low || fPrice, fPrice)),
              isUp: fChg >= 0,
              isLive: Boolean(futSessNow?.isLive),
              sessionLabel: futSessNow?.label || "期貨",
              lastTimeET: fMs ? formatEtHmStr(fMs) : idxObj.futures?.lastTimeET || "",
              quoteTs: fTs,
            };
            anyUpdated = true;
          }
        }

        const prevSessionDate = idxObj.sessionDate || "";
        const defaultOpenHm = isTw ? (idxObj.symbol === "^TWII" ? "09:00" : "08:00") : "09:30";
        const fallbackCloseHm = idxObj.closeHm || (isTw ? (idxObj.symbol === "^TWII" ? "13:30" : "14:30") : "16:00");
        const asianSt = isTw ? getAsianIndexSessionState(idxObj.symbol) : null;
        const idxInRegWin = isTw ? Boolean(asianSt?.isLive) : etSessionNow === "REGULAR";
        const idxInLunch = Boolean(asianSt?.inLunch);

        // 1A. Primary 0-second live TAIEX path via Cnyes (never 20-min delayed!)
        const cnyesQ = isTw ? cnyesBySym.get(idxObj.symbol) : null;
        if (cnyesQ && cnyesQ.last > 0) {
          const regPrice = cnyesQ.last;
          const regTs = cnyesQ.ts || Math.floor(Date.now() / 1000);
          const regMs = regTs * 1000;
          const cnyesDate = formatTwDateStr(regMs);
          const cnyesHm = formatTwHmStr(regMs);
          const isFreshTick = Date.now() - regMs < 45 * 60 * 1000;
          const isLive = idxInRegWin && isFreshTick;
          const prevC = cnyesQ.prev || idxObj.prevClose || regPrice;
          const chg = cnyesQ.change !== null ? cnyesQ.change : regPrice - prevC;
          const chgPct = cnyesQ.changePct !== null ? cnyesQ.changePct : prevC ? (chg / prevC) * 100 : 0;

          if (regTs >= (idxObj.quoteTs || 0) - 5 || cnyesDate > prevSessionDate || idxObj.isLive !== isLive) {
            const rolledDay = cnyesDate > prevSessionDate;
            idxObj.close = round2(regPrice);
            idxObj.prevClose = round2(prevC);
            idxObj.change = round2(chg);
            idxObj.changePct = round2(chgPct);
            idxObj.high = round2(
              cnyesQ.high !== null && cnyesQ.high > 0
                ? Math.max(cnyesQ.high, regPrice)
                : rolledDay
                ? regPrice
                : Math.max(idxObj.high || regPrice, regPrice)
            );
            idxObj.low = round2(
              cnyesQ.low !== null && cnyesQ.low > 0
                ? Math.min(cnyesQ.low, regPrice)
                : rolledDay
                ? regPrice
                : Math.min(idxObj.low || regPrice, regPrice)
            );
            idxObj.isUp = idxObj.change >= 0;
            idxObj.sessionDate = cnyesDate;
            idxObj.isLive = isLive;
            idxObj.inLunch = idxInLunch;
            idxObj.statusLabel = isLive ? "盤中即時" : "收盤";
            idxObj.lastTimeET = isLive ? cnyesHm : fallbackCloseHm;
            idxObj.quoteTs = regTs;
            anyUpdated = true;

            const didReset = appendOrResetIndexLivePoint(
              idxObj,
              true,
              cnyesDate,
              prevSessionDate,
              cnyesHm,
              regTs,
              idxObj.openHm || defaultOpenHm,
              isLive
            );
            if (fetchBars || didReset || (idxObj.points || []).length < 3) {
              barTasks.push(
                fetchCnyesTwIndexBars(idxObj.close, idxObj.prevClose, idxObj.lastTimeET, isLive, regTs).then((barRes) => {
                  if (barRes?.points?.length >= 2) {
                    idxObj.sessionDate = barRes.sessionDate;
                    idxObj.points = barRes.points;
                  }
                })
              );
            }
          }
          continue;
        }

        // 1B. CNBC quote path (US indices + JP ^N225 / KR ^KS11 + TW fallback)
        const cSym = (CNBC_INDEX_MAP[idxObj.symbol] || idxObj.symbol).toUpperCase();
        const cq = lookupCnbcQuote(qBySym, idxObj.symbol, cSym);
        if (!cq) continue;

        const regPrice = parseCnbcNum(cq.last);
        const ltInfo = parseCnbcLastTimeInfo(cq.last_time);
        const regMs = ltInfo.ms;
        const regTs = ltInfo.ts;
        if (regPrice === null) continue;

        const mktStatus = String(cq.curmktstatus || "").toUpperCase();
        const isFreshTick = !ltInfo.isDateOnly && (!regMs || Date.now() - regMs < 45 * 60 * 1000);
        const isLive = mktStatus === "REG_MKT" && idxInRegWin && isFreshTick;
        const cnbcDate = ltInfo.isDateOnly
          ? ltInfo.dateStr
          : regMs
          ? isTw
            ? formatTwDateStr(regMs)
            : formatEtDateStr(regMs)
          : idxObj.sessionDate;
        const cnbcHm = regMs
          ? isTw
            ? formatTwHmStr(regMs)
            : formatEtHmStr(regMs)
          : idxObj.lastTimeET || fallbackCloseHm;

        const rawPrev = parseCnbcNum(cq.previous_day_closing);
        const cnbcChg = parseCnbcNum(cq.change);
        const cnbcChgPct = parseCnbcNum(cq.change_pct);
        const needsZeroChangeHeal =
          !isLive &&
          (Math.abs(idxObj.change || 0) < 1e-6 || Math.abs((idxObj.close || 0) - (idxObj.prevClose || 0)) < 1e-6) &&
          cnbcChg !== null &&
          Math.abs(cnbcChg) > 1e-6;

        if (
          regTs >= (idxObj.quoteTs || 0) - 5 ||
          cnbcDate > prevSessionDate ||
          idxObj.isLive !== isLive ||
          needsZeroChangeHeal
        ) {
          const rolledDay = Boolean(cnbcDate && prevSessionDate && cnbcDate > prevSessionDate);
          const prevC = resolveCnbcPrevClose(regPrice, rawPrev, cnbcChg, idxObj.prevClose, isLive);
          const isUnchProtected =
            !isLive &&
            rawPrev !== null &&
            Math.abs(regPrice - rawPrev) < 1e-6 &&
            (cnbcChg === null || Math.abs(cnbcChg) < 1e-6) &&
            Math.abs(prevC - rawPrev) > 0.005;
          const chg = isUnchProtected ? regPrice - prevC : cnbcChg ?? regPrice - prevC;
          const chgPct = isUnchProtected
            ? prevC
              ? (chg / prevC) * 100
              : 0
            : cnbcChgPct ?? (prevC ? (chg / prevC) * 100 : 0);
          const hi = parseCnbcNum(cq.high);
          const lo = parseCnbcNum(cq.low);

          idxObj.close = round2(regPrice);
          idxObj.prevClose = round2(prevC);
          idxObj.change = round2(chg);
          idxObj.changePct = round2(chgPct);
          idxObj.high = round2(
            hi !== null && hi > 0
              ? Math.max(hi, regPrice)
              : rolledDay
              ? regPrice
              : Math.max(idxObj.high || regPrice, regPrice)
          );
          idxObj.low = round2(
            lo !== null && lo > 0
              ? Math.min(lo, regPrice)
              : rolledDay
              ? regPrice
              : Math.min(idxObj.low || regPrice, regPrice)
          );
          idxObj.isUp = idxObj.change >= 0;
          idxObj.sessionDate = cnbcDate;
          idxObj.isLive = isLive;
          idxObj.inLunch = idxInLunch;
          idxObj.statusLabel = isLive
            ? "盤中即時"
            : idxInLunch
            ? "午休 (11:30 復盤)"
            : idxObj.isEarlyClose
            ? "提早收盤 (13:00 ET)"
            : "收盤";
          idxObj.lastTimeET = isLive ? cnbcHm : idxInLunch ? cnbcHm : isTw ? fallbackCloseHm : idxObj.isEarlyClose ? "13:00" : "16:00";
          idxObj.quoteTs = regTs || idxObj.quoteTs || 0;
          anyUpdated = true;

          const didReset = appendOrResetIndexLivePoint(
            idxObj,
            isTw,
            cnbcDate,
            prevSessionDate,
            cnbcHm,
            regTs,
            idxObj.openHm || defaultOpenHm,
            isLive
          );

          if (!isTw && (fetchBars || didReset)) {
            barTasks.push(
              fetchCnbcIntradayIndexBars(cSym, cnbcDate, idxObj.close, idxObj.prevClose, idxObj.lastTimeET, isLive, regTs).then(
                (barRes) => {
                  if (barRes?.points?.length >= 2) {
                    idxObj.sessionDate = barRes.sessionDate;
                    idxObj.points = barRes.points;
                    idxObj.isEarlyClose = Boolean(barRes.isEarlyClose);
                    idxObj.midHm = barRes.midHm;
                    idxObj.closeHm = barRes.closeHm;
                    if (!isLive && barRes.isEarlyClose) {
                      idxObj.lastTimeET = "13:00";
                      idxObj.statusLabel = "提早收盤 (13:00 ET)";
                    }
                  }
                }
              )
            );
          }
          if (isTw && (fetchBars || didReset || (idxObj.points || []).length < 3)) {
            idxObj.__needAsianBarRefresh = true;
          }
        }

        // Always allow Asian 5M bar refresh on scheduled bar ticks even when CNBC restQuote lags behind latest 5M bar
        if (isTw && (idxObj.__needAsianBarRefresh || fetchBars || (idxObj.points || []).length < 3)) {
          delete idxObj.__needAsianBarRefresh;
          const todayTwStr = formatTwDateStr(Date.now());
          barTasks.push(
            fetchCnbcAsianIndexBars(
              cSym,
              idxObj.symbol,
              idxInRegWin ? todayTwStr : cnbcDate,
              idxObj.close,
              idxObj.prevClose,
              idxObj.lastTimeET,
              isLive,
              regTs
            ).then((barRes) => {
              if (barRes?.points?.length >= 2) {
                const barRolledDay = Boolean(barRes.sessionDate && prevSessionDate && barRes.sessionDate > prevSessionDate);
                idxObj.sessionDate = barRes.sessionDate;
                idxObj.points = barRes.points;
                anyUpdated = true;
                // For ^N225 / ^KS11, CNBC Harmony 5M bars are often 15m fresher than delayed CNBC restQuote!
                const barIsTodayLive = idxInRegWin && barRes.sessionDate === todayTwStr;
                if (
                  (isLive || barIsTodayLive) &&
                  barRes.latestBarTs >= (idxObj.quoteTs || 0) &&
                  barRes.latestBarPrice > 0
                ) {
                  if (barRolledDay && !isLive && idxObj.close > 0 && idxObj.sessionDate > prevSessionDate) {
                    // Delayed restQuote was still yesterday's close -> use it as prevClose when Harmony already rolled to today!
                    idxObj.prevClose = round2(idxObj.close);
                  }
                  idxObj.close = round2(barRes.latestBarPrice);
                  idxObj.change = round2(idxObj.close - idxObj.prevClose);
                  idxObj.changePct = round2(idxObj.prevClose ? (idxObj.change / idxObj.prevClose) * 100 : 0);
                  idxObj.isUp = idxObj.change >= 0;
                  idxObj.isLive = true;
                  idxObj.statusLabel = "盤中即時";
                  idxObj.lastTimeET = barRes.latestBarHm;
                  idxObj.quoteTs = barRes.latestBarTs;
                  if (barRes.barHigh) {
                    idxObj.high = round2(
                      barRolledDay ? Math.max(barRes.barHigh, idxObj.close) : Math.max(idxObj.high || 0, barRes.barHigh, idxObj.close)
                    );
                  }
                  if (barRes.barLow) {
                    idxObj.low = round2(
                      barRolledDay ? Math.min(barRes.barLow, idxObj.close) : Math.min(idxObj.low || Infinity, barRes.barLow, idxObj.close)
                    );
                  }
                }
              }
            })
          );
        }
      }

      // 2. Update Watchlist stocks/ETFs/futures (Cnyes 0s real-time for TW; Yahoo Overnight + CNBC for US)
      for (const st of watchList) {
        // 2A. Primary 0-second live TW stock/ETF path via Cnyes
        const cnyesSt = isTw ? cnyesBySym.get(st.symbol) : null;
        if (cnyesSt && cnyesSt.last > 0) {
          const regPrice = cnyesSt.last;
          const regTs = cnyesSt.ts || Math.floor(Date.now() / 1000);
          const regMs = regTs * 1000;
          const isFreshStockTick = Date.now() - regMs < 45 * 60 * 1000;
          const isStockRegLive = inRegularWindow && isFreshStockTick;
          const prevClose = cnyesSt.prev || st.prevClose || regPrice;
          const regChg = cnyesSt.change !== null ? cnyesSt.change : regPrice - prevClose;
          const regChgPct = cnyesSt.changePct !== null ? cnyesSt.changePct : prevClose ? (regChg / prevClose) * 100 : 0;

          if (regTs >= (st.quoteTs || 0) - 5 || (isStockRegLive && st.session !== "盤中")) {
            st.price = round2(regPrice);
            st.prevClose = round2(prevClose);
            st.regularPrice = round2(regPrice);
            st.regularChangePct = round2(regChgPct);
            st.change = round2(regChg);
            st.changePct = round2(regChgPct);
            st.extChangePct = null;
            st.isUp = st.changePct >= 0;
            st.session = isStockRegLive ? "盤中" : "收盤";
            st.quoteTs = regTs;
            st.updatedAt = formatTwShortStr(regMs);
            if (cnyesSt.high !== null && cnyesSt.high > 0) st.dayHigh = round2(Math.max(cnyesSt.high, regPrice));
            if (cnyesSt.low !== null && cnyesSt.low > 0) st.dayLow = round2(Math.min(cnyesSt.low, regPrice));
            if (Array.isArray(st.sparkline) && st.sparkline.length >= 2) {
              st.sparkline[st.sparkline.length - 1] = st.price;
            }
            anyUpdated = true;
          }
          continue;
        }

        const cSym = (CNBC_STOCK_MAP[st.symbol] || st.symbol).toUpperCase();
        const cq = lookupCnbcQuote(qBySym, st.symbol, cSym);
        if (!cq) continue;

        const regPrice = parseCnbcNum(cq.last);
        const ltInfo = parseCnbcLastTimeInfo(cq.last_time);
        const regMs = ltInfo.ms;
        const regTs = ltInfo.ts;
        if (regPrice === null) continue;

        const rawPrevClose = parseCnbcNum(cq.previous_day_closing);
        const cnbcRegChg = parseCnbcNum(cq.change);
        const cnbcRegChgPct = parseCnbcNum(cq.change_pct);
        const mktStatus = String(cq.curmktstatus || "").toUpperCase();
        const isFreshStockTick = !ltInfo.isDateOnly && (!regMs || Date.now() - regMs < 45 * 60 * 1000);
        const isStockRegLive = mktStatus === "REG_MKT" && inRegularWindow && isFreshStockTick;
        const prevClose = resolveCnbcPrevClose(regPrice, rawPrevClose, cnbcRegChg, st.prevClose, isStockRegLive);
        const isUnchProtected =
          !isStockRegLive &&
          rawPrevClose !== null &&
          Math.abs(regPrice - rawPrevClose) < 1e-6 &&
          (cnbcRegChg === null || Math.abs(cnbcRegChg) < 1e-6) &&
          Math.abs(prevClose - rawPrevClose) > 0.005;
        const regChg = isUnchProtected ? regPrice - prevClose : cnbcRegChg ?? regPrice - prevClose;
        const regChgPct = isUnchProtected
          ? prevClose
            ? (regChg / prevClose) * 100
            : 0
          : cnbcRegChgPct ?? (prevClose ? (regChg / prevClose) * 100 : 0);

        let bestTs = regTs;
        let bestPrice = regPrice;
        let bestSession = isStockRegLive ? "盤中" : "收盤";
        let useExtended = false;

        const ext = cq.ExtendedMktQuote;
        if (!isTw && ext && !isStockRegLive && st.symbol !== "^VIX" && st.symbol !== "CL=F") {
          const extP = parseCnbcNum(ext.last);
          const extMs = ext.last_time ? Date.parse(ext.last_time) : 0;
          const extTs = extMs ? Math.floor(extMs / 1000) : 0;
          if (extP !== null && extTs > regTs + 10) {
            bestTs = extTs;
            bestPrice = extP;
            bestSession = classifyEtExtendedSession(extMs, ext.type);
            useExtended = true;
          }
        }

        if (st.symbol === "CL=F") {
          if (mktStatus === "REG_MKT" && etSessionNow !== "WEEKEND" && isFreshStockTick) {
            if (etSessionNow === "OVERNIGHT") bestSession = "期貨夜盤";
            else if (etSessionNow === "PRE") bestSession = "期貨盤前";
            else bestSession = "期貨盤中";
          } else {
            bestSession = "期貨收盤";
          }
        } else if (st.symbol === "^VIX") {
          bestSession = isStockRegLive ? "盤中" : "收盤";
        }

        if (bestTs >= (st.quoteTs || 0) - 5) {
          let chg = regChg;
          let chgPct = regChgPct;
          let extDiffPct = null;

          if (useExtended) {
            extDiffPct = parseCnbcNum(ext.change_pct) ?? (regPrice ? ((bestPrice - regPrice) / regPrice) * 100 : 0);
            if (bestSession === "盤前" || bestSession === "夜盤") {
              chg = parseCnbcNum(ext.change) ?? bestPrice - regPrice;
              chgPct = extDiffPct;
            } else {
              const base = prevClose || regPrice;
              chg = bestPrice - base;
              chgPct = base ? (chg / base) * 100 : 0;
            }
          }

          const hi = parseCnbcNum(cq.high);
          const lo = parseCnbcNum(cq.low);

          st.price = round2(bestPrice);
          st.prevClose = round2(prevClose);
          st.regularPrice = round2(regPrice);
          st.regularChangePct = round2(regChgPct);
          st.change = round2(chg);
          st.changePct = round2(chgPct);
          st.extChangePct = extDiffPct !== null ? round2(extDiffPct) : null;
          st.isUp = st.changePct >= 0;
          st.session = bestSession;
          st.quoteTs = bestTs || st.quoteTs || 0;
          if (bestTs > 0) st.updatedAt = formatTwShortStr(bestTs * 1000);
          if (hi !== null && hi > 0) st.dayHigh = round2(Math.max(hi, bestPrice));
          if (lo !== null && lo > 0) st.dayLow = round2(Math.min(lo, bestPrice));

          if (Array.isArray(st.sparkline) && st.sparkline.length >= 2) {
            st.sparkline[st.sparkline.length - 1] = st.price;
          }
          anyUpdated = true;
        } else {
          if (
            !isStockRegLive &&
            cnbcRegChg !== null &&
            Math.abs(cnbcRegChg) > 1e-6 &&
            Math.abs((st.regularPrice || st.price || 0) - (st.prevClose || 0)) < 1e-6
          ) {
            st.prevClose = round2(prevClose);
            st.regularPrice = round2(regPrice);
            st.regularChangePct = round2(regChgPct);
            if (st.session === "收盤") {
              st.change = round2(regChg);
              st.changePct = round2(regChgPct);
              st.isUp = st.changePct >= 0;
            }
            anyUpdated = true;
          }
          if (!isTw && st.session === "盤前" && etSessionNow === "OVERNIGHT" && st.quoteTs) {
            if (classifyEtExtendedSession(st.quoteTs * 1000, "PRE_MKT") === "夜盤") {
              st.session = "夜盤";
              anyUpdated = true;
            }
          }
        }
      }

      if (barTasks.length > 0) {
        await Promise.all(barTasks);
      }

      if (anyUpdated) {
        quotesObj.updatedAtTW = formatTwFullStr(Date.now());
      }
      return anyUpdated;
    } catch {
      return false;
    }
  }

  async function resolveLiveRawBaseUrl(isManual = false) {
    const cacheKey = "us_watch_live_sha_v1";
    // Keep GitHub API calls safely under the 60 req/hr unauthenticated IP cap (refresh SHA every ~70s or on manual click)
    const shaTtlMs = isManual ? 5_000 : 70_000;
    try {
      const cached = JSON.parse(localStorage.getItem(cacheKey) || "null");
      if (cached?.sha && Date.now() - cached.ts < shaTtlMs) {
        return `https://raw.githubusercontent.com/${LIVE_REPO}/${cached.sha}/data`;
      }
    } catch {
      // ignore storage error
    }

    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 3000);
      const refUrl = `https://api.github.com/repos/${LIVE_REPO}/commits?sha=${LIVE_BRANCH}&per_page=1&_=${Date.now()}`;
      const resp = await fetch(refUrl, { cache: "no-store", signal: ctrl.signal });
      clearTimeout(timer);
      if (resp.ok) {
        const arr = await resp.json();
        const sha = Array.isArray(arr) && arr[0]?.sha ? arr[0].sha : null;
        if (sha) {
          try {
            localStorage.setItem(cacheKey, JSON.stringify({ sha, ts: Date.now() }));
          } catch {
            // ignore storage quota
          }
          return `https://raw.githubusercontent.com/${LIVE_REPO}/${sha}/data`;
        }
      }
    } catch {
      // fallback to branch raw URL if GitHub API rate-limited
    }
    return `https://raw.githubusercontent.com/${LIVE_REPO}/${LIVE_BRANCH}/data`;
  }

  async function fetchFreshQuotesPayloadOnly(curMarket, isManual = false) {
    const prefix = curMarket === "tw" ? "tw_" : "";
    const qFile = `${prefix}quotes.json`;
    const bust = Date.now();
    const jsDelivrBase = `https://cdn.jsdelivr.net/gh/${LIVE_REPO}@${LIVE_BRANCH}/data`;
    const liveBase = await resolveLiveRawBaseUrl(isManual);
    const isShaUrl = !liveBase.endsWith(`/${LIVE_BRANCH}/data`);
    const rawSuffix = isShaUrl ? "" : `?t=${bust}`;

    const [cdnQ, rawQ] = await Promise.all([
      fetchJsonSafe(`${jsDelivrBase}/${qFile}?t=${bust}`),
      fetchJsonSafe(`${liveBase}/${qFile}${rawSuffix}`),
    ]);
    const mCache = state.cache[curMarket];
    const qCands = [cdnQ, rawQ, mCache?.baseQuotes].filter(Boolean);
    const prefQ =
      curMarket === "tw"
        ? qCands.filter((p) => (p.indices || []).some((x) => x.symbol === "^N225"))
        : qCands;
    return pickFresherPayload(...(prefQ.length ? prefQ : qCands));
  }

  function triggerTickFlash(el, dir) {
    if (!el || !dir) return;
    el.classList.remove("tick-flash-up", "tick-flash-down");
    void el.offsetWidth;
    el.classList.add(dir > 0 ? "tick-flash-up" : "tick-flash-down");
  }

  function applyLiveQuotePatchesToDom(prevIdxPrices, prevStockPrices, prevFutPrices = new Map()) {
    const indices = getOrderedIndices(state.quotesData?.indices || []);
    const watchList = state.quotesData?.watchlist || [];
    const isTw = state.market === "tw";
    const tzTag = isTw ? "TW" : "ET";

    // 1. Patch Index cards & expandable details/futures in-place (zero canvas flicker)
    let anyIdxMoved = false;
    const futSessNow = !isTw ? getUsFuturesSessionStatus() : null;
    indices.forEach((idx, i) => {
      const card = elIndicesContainer.querySelector(`.index-card[data-idx-symbol="${CSS.escape(idx.symbol)}"]`);
      if (!card) return;
      const oldP = prevIdxPrices.get(idx.symbol);
      const diff = oldP !== undefined ? idx.close - oldP : 0;
      const dirClass = idx.isUp ? "up" : "down";

      const closeEl = card.querySelector(".index-close");
      if (closeEl) {
        closeEl.textContent = formatNumber(idx.close);
        if (Math.abs(diff) > 0.004) {
          triggerTickFlash(closeEl, diff);
          anyIdxMoved = true;
        }
      }
      const pctEl = card.querySelector(".index-pct-change");
      if (pctEl) {
        pctEl.className = `index-pct-change ${dirClass}`;
        pctEl.textContent = formatSignedPct(idx.changePct);
        pctEl.title = `漲跌 ${formatSignedNum(idx.change)} (${formatSignedPct(idx.changePct)})`;
      }
      const asianSt = isTw ? getAsianIndexSessionState(idx.symbol) : null;
      const idxIsLive = Boolean(idx.isLive) && (isTw ? Boolean(asianSt?.isLive) : getEtSessionCodeNow() === "REGULAR");
      const sessRow = card.querySelector(".index-detail-session");
      if (sessRow) {
        const earlyClose = isIndexEarlyClose(idx, isTw, idxIsLive);
        const sessTxt = idxIsLive
          ? `盤中即時 ${idx.lastTimeET || ""} ${tzTag}`
          : asianSt?.inLunch
          ? "午休 (11:30 TW 復盤)"
          : earlyClose
          ? `${idx.sessionDate} 提早收盤`
          : `${idx.sessionDate} 收盤`;
        const spans = sessRow.querySelectorAll("span");
        if (spans.length >= 2) {
          spans[0].textContent = `${sessTxt} · 漲跌 ${formatSignedNum(idx.change)}`;
          spans[1].textContent = `昨收 ${formatNumber(idx.prevClose)} · 區間 ${formatNumber(idx.low)}–${formatNumber(idx.high)}`;
        }
      }
      if (!isTw && idx.futures?.price > 0) {
        const fut = idx.futures;
        const fDir = Number(fut.change) >= 0 ? "up" : "down";
        const detailsEl = card.querySelector(".index-details-panel");
        let futBar = card.querySelector(".index-futures-bar");
        if (!futBar && detailsEl) {
          detailsEl.insertAdjacentHTML("beforeend", buildIndexFuturesBarHtml(idx, idxIsLive));
        } else if (futBar) {
          futBar.classList.toggle("is-primary-live", Boolean(futSessNow?.isLive) && !idxIsLive);
          const fDot = futBar.querySelector(".index-futures-dot");
          if (fDot) fDot.classList.toggle("live", Boolean(futSessNow?.isLive));
          const fBadge = futBar.querySelector(".index-futures-badge");
          if (fBadge && futSessNow) {
            fBadge.className = `index-futures-badge ${futSessNow.cls}`.trim();
            fBadge.textContent = futSessNow.label;
          }
          const fPriceEl = futBar.querySelector(".index-futures-price");
          if (fPriceEl) {
            fPriceEl.textContent = formatNumber(fut.price);
            const oldFp = prevFutPrices.get(idx.symbol);
            const fDiff = oldFp !== undefined ? fut.price - oldFp : 0;
            if (Math.abs(fDiff) > 0.004) triggerTickFlash(fPriceEl, fDiff);
          }
          const fDeltaEl = futBar.querySelector(".index-futures-delta");
          if (fDeltaEl) {
            fDeltaEl.className = `index-futures-delta ${fDir}`;
            fDeltaEl.textContent = `${formatSignedNum(fut.change)} (${formatSignedPct(fut.changePct)})`;
          }
        }
      }
      if (idxIsLive || Math.abs(diff) > 0.004 || anyIdxMoved) {
        const canvas = document.getElementById(`index-canvas-${i}`);
        const tooltip = document.getElementById(`index-tooltip-${i}`);
        if (canvas) drawSingleIndexChart(canvas, tooltip, idx);
      }
    });

    if (anyIdxMoved || isTw) {
      renderMarketThermometer();
    }
    patchForecastLiveRefDom();
    renderHeaderMeta();

    // 2. Patch Watchlist rows (or cleanly re-render if actively sorting by price/change)
    const changedDirs = new Map();
    for (const st of watchList) {
      const oldP = prevStockPrices.get(st.symbol);
      if (oldP !== undefined && Math.abs(st.price - oldP) > 0.004) {
        changedDirs.set(st.symbol, st.price - oldP);
      }
    }

    const sortDependsOnQuote =
      state.sortBy.includes("change") || state.sortBy.includes("price");

    if (sortDependsOnQuote && changedDirs.size > 0) {
      renderWatchlist();
      changedDirs.forEach((diff, sym) => {
        const row = elWatchlistRows.querySelector(`.moomoo-row[data-symbol="${CSS.escape(sym)}"]`);
        if (row) triggerTickFlash(row.querySelector(".price-main"), diff);
      });
      return;
    }

    for (const st of watchList) {
      const row = elWatchlistRows.querySelector(`.moomoo-row[data-symbol="${CSS.escape(st.symbol)}"]`);
      if (!row) continue;

      const dirClass = st.isUp ? "up" : "down";
      const sBadge = sessionBadgeClass(st.session);
      const priceMainEl = row.querySelector(".price-main");
      const priceSubEl = row.querySelector(".price-sub");
      const chgBadgeEl = row.querySelector(".moomoo-chg-badge");
      const chgAmtEl = row.querySelector(".chg-amt-sub");
      const sessBadgeEl = row.querySelector(".session-badge");
      const sparkEl = row.querySelector(".cell-spark");

      if (priceMainEl) {
        priceMainEl.textContent = formatNumber(st.price);
        const diff = changedDirs.get(st.symbol);
        if (diff) triggerTickFlash(priceMainEl, diff);
      }
      if (priceSubEl) {
        priceSubEl.textContent =
          st.extChangePct !== null && st.extChangePct !== undefined
            ? `收盤 ${formatNumber(st.regularPrice)} · ${st.session} ${formatSignedPct(st.extChangePct)}`
            : `高 ${formatNumber(st.dayHigh)} · 低 ${formatNumber(st.dayLow)}`;
      }
      if (chgBadgeEl) {
        chgBadgeEl.className = `moomoo-chg-badge ${dirClass}`;
        chgBadgeEl.textContent = formatSignedPct(st.changePct);
      }
      if (chgAmtEl) {
        chgAmtEl.className = `chg-amt-sub ${dirClass}`;
        chgAmtEl.textContent = formatSignedNum(st.change);
      }
      if (sessBadgeEl) {
        sessBadgeEl.className = `session-badge ${sBadge}`;
        sessBadgeEl.textContent = st.session;
      }
      if (sparkEl && changedDirs.has(st.symbol)) {
        sparkEl.innerHTML = buildSparklineSvg(st.sparkline, st.isUp);
      }
      const sig = state.insightsData?.stocks?.[st.symbol]?.cioSignal;
      if (sig) {
        const liveCio = resolveLiveCioDisplay(sig, st.price, st.changePct, st.symbol, isTw, st.name);
        const isBoxxBench = Boolean(sig.isBenchmark && st.symbol === "BOXX");
        const pillEl = row.querySelector(".cio-action-pill");
        if (pillEl) {
          pillEl.className = `cio-action-pill ${liveCio.tone}`;
          pillEl.textContent = liveCio.action;
        }
        const starsEl = row.querySelector(".cio-stars-wrap");
        if (starsEl) {
          const starsTxt = isBoxxBench ? "現金基準" : formatStarsText(liveCio.stars);
          starsEl.setAttribute("aria-label", starsTxt);
          starsEl.innerHTML = isBoxxBench
            ? `<span class="cio-bench-tag">現金基準</span>`
            : buildCioStarsHtml(liveCio.stars, false);
        }
        const fillEl = row.querySelector(".cio-score-fill");
        if (fillEl) {
          const barPct = isBoxxBench ? 50 : Math.max(10, Math.min(100, (Number(liveCio.stars || 2.5) / 5) * 100));
          fillEl.className = `cio-score-fill ${liveCio.tone}`;
          fillEl.style.width = `${barPct}%`;
        }
        const zoneLineEl = row.querySelector(".cio-zone-line");
        if (zoneLineEl) {
          zoneLineEl.textContent = liveCio.zoneText;
          zoneLineEl.classList.toggle("in-zone", liveCio.showInZoneBadge);
        }
        const leftGrp = row.querySelector(".cio-cell-left");
        if (leftGrp) {
          const existingChip = leftGrp.querySelector(".cio-inzone-chip");
          if (liveCio.showInZoneBadge && !existingChip) {
            const chip = document.createElement("span");
            chip.className = "cio-inzone-chip";
            chip.textContent = "入區";
            leftGrp.appendChild(chip);
          } else if (!liveCio.showInZoneBadge && existingChip) {
            existingChip.remove();
          }
        }
      }
    }
    renderBuyZoneAlertBar();
  }

  function getDefaultEntries(market = state.market) {
    const isTw = market === "tw";
    const baseList =
      state.cache[market]?.baseQuotes?.watchlist ||
      (state.market === market ? state.baseQuotesData?.watchlist || state.quotesData?.watchlist : null) ||
      [];
    if (isTw) {
      return baseList.map((w) => ({
        code: String(w.displaySymbol || w.symbol).replace(/\.(TW|TWO)$/i, "").toUpperCase(),
        symbol: w.symbol,
        name: w.name || w.displaySymbol,
        enName: w.enName || w.name || w.displaySymbol,
        marketType: String(w.symbol).toUpperCase().endsWith(".TWO") ? "tpex" : "twse",
      }));
    }
    return baseList.map((w) => ({
      code: String(w.displaySymbol || w.symbol),
      symbol: String(w.symbol).toUpperCase(),
      name: w.name || US_BUILTIN_NAMES[String(w.symbol).toUpperCase()] || w.displaySymbol || w.symbol,
      enName: w.enName || w.name || w.symbol,
      marketType: "us",
    }));
  }

  function getEffectiveEntries(market = state.market) {
    const customList = market === "tw" ? state.customTwList : state.customUsList;
    if (Array.isArray(customList)) return customList;
    return getDefaultEntries(market);
  }

  function saveCustomList(market, entries) {
    if (market === "tw") {
      state.customTwList = entries;
      try {
        localStorage.setItem(TW_CUSTOM_WL_KEY, JSON.stringify(entries));
      } catch {
        // ignore storage quota errors
      }
    } else {
      state.customUsList = entries;
      try {
        localStorage.setItem(US_CUSTOM_WL_KEY, JSON.stringify(entries));
      } catch {
        // ignore storage quota errors
      }
    }
  }

  function roundZonePrice(val, isTw) {
    if (!Number.isFinite(val) || val <= 0) return 0;
    if (isTw) {
      if (val >= 1000) return Math.round(val / 5) * 5;
      if (val >= 100) return Math.round(val);
      return Math.round(val * 10) / 10;
    }
    if (val >= 100) return Math.round(val);
    if (val >= 20) return Math.round(val * 2) / 2;
    return Math.round(val * 100) / 100;
  }

  function fmtZoneNum(val, isTw) {
    if (isTw) {
      if (val >= 100) return Math.round(val).toLocaleString("en-US");
      return Number(val).toFixed(1);
    }
    if (val >= 100) return `$${Math.round(val).toLocaleString("en-US")}`;
    if (Math.abs(val - Math.round(val)) < 0.01) return `$${Math.round(val)}`;
    return `$${Number(val).toFixed(1)}`;
  }

  function formatRelativeTwAge(dateStr) {
    try {
      const ts = Date.parse(String(dateStr || "").replace(" ", "T") + "+08:00");
      if (!Number.isFinite(ts)) return "近期";
      const hrs = Math.max(0, (Date.now() - ts) / 3600000);
      if (hrs < 1) return `${Math.max(1, Math.round(hrs * 60))}分鐘前`;
      if (hrs < 24) return `${Math.floor(hrs)}小時前`;
      return `${Math.floor(hrs / 24)}天前`;
    } catch {
      return "近期";
    }
  }

  async function fetchCnbcAdjustedDailyBars(cnbcSym, daysBack = 385, timeoutMs = 5500) {
    try {
      const startYmd = new Date(Date.now() - daysBack * 86400000).toISOString().slice(0, 10).replace(/-/g, "");
      const endYmd = new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10).replace(/-/g, "");
      const url = `https://ts-api.cnbc.com/harmony/app/bars/${encodeURIComponent(cnbcSym)}/1D/${startYmd}000000/${endYmd}000000/adjusted/EST5EDT.json?_=${Date.now()}`;
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), timeoutMs);
      const resp = await fetch(url, { cache: "no-store", signal: ctrl.signal });
      clearTimeout(timer);
      if (!resp.ok) return [];
      const data = await resp.json();
      const rawBars = data?.barData?.priceBars;
      if (!Array.isArray(rawBars) || !rawBars.length) return [];
      return rawBars
        .map((b) => {
          const c = Number.parseFloat(b.close);
          const o = Number.parseFloat(b.open);
          const h = Number.parseFloat(b.high);
          const l = Number.parseFloat(b.low);
          const tt = String(b.tradeTime || "");
          return {
            date: tt.length >= 8 ? `${tt.slice(0, 4)}-${tt.slice(4, 6)}-${tt.slice(6, 8)}` : "",
            open: Number.isFinite(o) && o > 0 ? o : c,
            high: Number.isFinite(h) && h > 0 ? h : c,
            low: Number.isFinite(l) && l > 0 ? l : c,
            close: Number.isFinite(c) ? c : 0,
          };
        })
        .filter((b) => b.close > 0);
    } catch {
      return [];
    }
  }

  function stripUnadjustedSplitCliffs(bars) {
    if (!Array.isArray(bars) || bars.length < 3) return bars || [];
    // Detect unadjusted split cliffs (>45% overnight drop with no recovery, impossible under TW 10% limit)
    for (let i = bars.length - 1; i >= 1; i--) {
      const prevC = bars[i - 1].close;
      const curC = bars[i].close;
      if (prevC > 0 && curC > 0 && (curC / prevC < 0.55 || curC / prevC > 1.85)) {
        return bars.slice(i);
      }
    }
    return bars;
  }

  function computeClientCioSignal(entry, quoteObj, dailyBars, headlines, isTw) {
    const sym = String(entry.symbol || "").toUpperCase();
    const price = Number(quoteObj.price) || 0;
    const chg = Number(quoteObj.changePct) || 0;

    if (!isTw && sym === "BOXX") {
      return {
        isBenchmark: true,
        score: 50,
        action: "現金彈藥池",
        tone: "neutral",
        buyLow: null,
        buyHigh: null,
        trimPrice: null,
        inBuyZone: false,
        distToBuyPct: null,
        zoneText: "短債年化停泊・左側低接預備金",
        factorsSummary: "類現金停泊基準",
      };
    }
    if (!isTw && sym === "^VIX") {
      const sc = price >= 23 ? 28 : price >= 18 ? 50 : 72;
      const act = price >= 23 ? "高波警戒" : price >= 18 ? "震盪升溫" : "低波平靜";
      const tn = price >= 23 ? "alert" : price >= 18 ? "watch" : "bull";
      const zt = price >= 23 ? ">23 嚴控槓桿・分批慢接" : price >= 18 ? "18–23 精選支撐・勿追高" : "<18 風險偏好健康";
      return {
        isBenchmark: true,
        score: sc,
        action: act,
        tone: tn,
        buyLow: null,
        buyHigh: null,
        trimPrice: null,
        inBuyZone: false,
        distToBuyPct: null,
        zoneText: zt,
        factorsSummary: "市場波動溫度計",
      };
    }

    if (price <= 0) return null;

    const closes = dailyBars.map((b) => b.close).filter((v) => v > 0);
    const highs = dailyBars.map((b) => b.high).filter((v) => v > 0);
    const lows = dailyBars.map((b) => b.low).filter((v) => v > 0);
    const n = closes.length;
    const mean = (arr) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : price);

    const ma20 = n >= 15 ? mean(closes.slice(-20)) : mean(closes);
    const ma60 = n >= 45 ? mean(closes.slice(-60)) : ma20;
    const ma200 = n >= 160 ? mean(closes.slice(-200)) : mean(closes);
    const high52 = Math.max(highs.length ? Math.max(...highs) : price, price);
    const low20d = lows.length ? Math.min(...lows.slice(-20)) : price * 0.94;
    const high20d = highs.length ? Math.max(...highs.slice(-20)) : price * 1.06;
    const low60d = lows.length ? Math.min(...lows.slice(-60)) : low20d;
    const high60d = highs.length ? Math.max(...highs.slice(-60)) : high20d;

    let std20 = 0;
    if (n >= 20) {
      const slice20 = closes.slice(-20);
      const m20 = mean(slice20);
      std20 = Math.sqrt(slice20.reduce((acc, v) => acc + (v - m20) ** 2, 0) / slice20.length);
    }
    const bbLower = std20 > 0 ? ma20 - 2 * std20 : ma20 * 0.94;
    const bbUpper = std20 > 0 ? ma20 + 2 * std20 : ma20 * 1.06;

    // Wilder RSI(14)
    let rsi14 = 50;
    if (n >= 16) {
      const gains = [];
      const losses = [];
      for (let i = 1; i < n; i++) {
        const d = closes[i] - closes[i - 1];
        gains.push(Math.max(0, d));
        losses.push(Math.max(0, -d));
      }
      let avgG = mean(gains.slice(0, 14));
      let avgL = mean(losses.slice(0, 14));
      for (let i = 14; i < gains.length; i++) {
        avgG = (avgG * 13 + gains[i]) / 14;
        avgL = (avgL * 13 + losses[i]) / 14;
      }
      rsi14 = avgL <= 1e-9 ? 100 : 100 - 100 / (1 + avgG / avgL);
    }

    // ATR(14)
    let atr14 = price * 0.022;
    if (dailyBars.length >= 15) {
      const trs = [];
      for (let i = 1; i < dailyBars.length; i++) {
        const b = dailyBars[i];
        const prevC = dailyBars[i - 1].close;
        trs.push(Math.max(b.high - b.low, Math.abs(b.high - prevC), Math.abs(b.low - prevC)));
      }
      atr14 = mean(trs.slice(-14));
    }

    const code = String(entry.code || "").toUpperCase();
    const nm = String(entry.name || "");
    const isLeveraged = isLeveragedTicker(sym, nm);
    const isDefensive = isTw
      ? /^(0056|00878|00919|00713|00929|2412|288)/.test(code)
      : /^(IAU|GLD|SCHD|TLT|SGOV|SHY|BND|KO|JNJ|PG|BRK\.B)$/i.test(sym);
    const isBroadEtf = isTw
      ? /^(0050|006208|0052)$/.test(code)
      : /^(VOO|SPY|IVV|VTI|VT|QQQ|QQQM|DIA)$/i.test(sym);

    const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
    const vsMa20 = ma20 > 0 ? ((price - ma20) / ma20) * 100 : 0;
    const vsMa60 = ma60 > 0 ? ((price - ma60) / ma60) * 100 : 0;
    const vsMa200 = ma200 > 0 ? ((price - ma200) / ma200) * 100 : 0;
    const dd52w = high52 > 0 ? ((price - high52) / high52) * 100 : 0;

    const curIns = state.insightsData || (isTw ? state.cache.tw.insights : state.cache.us.insights) || {};
    const cnnFg = curIns.cnnFearGreed || state.cache.us.insights?.cnnFearGreed || {};
    const cnnScore = Number(cnnFg.score ?? 50);
    const cnnZh = cnnFg.ratingZh || "中性";
    const twPe = curIns.indexValuations?.["^TWII"] || state.cache.tw.insights?.indexValuations?.["^TWII"] || {};
    const twPeDiff = Number(twPe.diffPct ?? 0);
    const spxPe = curIns.indexValuations?.["^GSPC"] || state.cache.us.insights?.indexValuations?.["^GSPC"] || {};
    const spxPeDiff = Number(spxPe.diffPct ?? 0);

    const betaMult = isBroadEtf ? 1.45 : 1.0;
    let score = 46.0;
    const effDip60 = clamp(-vsMa60 * betaMult, -15, 18);
    score += clamp(effDip60 * 0.5, -8.5, 9.0);
    score += clamp((48 - rsi14) * 0.45, -10, 10);
    if (dd52w >= -30) {
      score += clamp((-dd52w - (isBroadEtf ? 3.0 : 5.0)) * 0.24 * betaMult, -4.0, 6.0);
    } else {
      score += Math.max(0, 6.0 - (-dd52w - 30) * 0.22);
    }

    const brokenTrend = !isBroadEtf && vsMa200 <= -15 && ma20 < ma60;
    const severeKnife = !isBroadEtf && (vsMa200 <= -25 || dd52w <= -40);
    if (isBroadEtf) {
      if (vsMa200 <= 1.5) score += 5.5;
      else if (vsMa200 <= 5.0) score += 2.0;
    } else if (vsMa200 >= -10 && vsMa200 <= 3.5) {
      score += 4.5;
    } else if (vsMa200 < -15) {
      score -= clamp((-vsMa200 - 15) * 0.55, 0, 13.0);
      if (ma20 < ma60) score -= 3.0;
    }

    score += clamp((50 - cnnScore) * (isTw ? 0.10 : 0.16), -5, 5);
    if (isTw) {
      score += clamp(-twPeDiff * (isBroadEtf ? 0.08 : 0.18), -5.5, 4.0);
    } else if (isBroadEtf) {
      score += clamp(-spxPeDiff * 0.42, -6, 7.5);
    }

    const hlTxt = (headlines || []).slice(0, 3).map((h) => h.title || "").join(" ").toLowerCase();
    const negShock = LIVE_SHOCK_NEG_KW.some((k) => hlTxt.includes(k));
    const eventRisk = negShock && (chg <= -2.5 || (dd52w <= -25 && vsMa200 <= -15));
    if (eventRisk) score = Math.min(score - 12, 40);

    const chaseAlert = !isLeveraged && !isBroadEtf && chg >= 4.0;
    if (chaseAlert) score = Math.min(score - clamp((chg - 3.0) * 2.2, 4, 14), 60);
    else if (!isBroadEtf && !isLeveraged && chg <= -4.0) score -= clamp((-chg - 3.0) * 1.6, 3, 8);

    const atrEff = Math.max(atr14, price * (isDefensive ? 0.01 : 0.018));
    let rawBuyHi;
    let rawBuyLo;
    let rawTrim;
    if (isLeveraged) {
      rawBuyHi = Math.min(price * 0.94, low20d * 0.99);
      rawBuyLo = rawBuyHi - Math.max(1.8 * atrEff, rawBuyHi * 0.08);
      rawTrim = Math.max(price * 1.12, Math.min(ma20 * 1.06, high20d * 1.02));
    } else {
      const inPullback = price <= ma20 * 1.008 && (price <= ma60 * 1.02 || rsi14 <= 44 || dd52w <= -10);
      if (inPullback) {
        const nearCap = ma20 > price * 0.95 ? Math.min(price * 1.012, ma20 * 1.01) : price * 1.01;
        rawBuyHi = Math.max(price * 0.992, nearCap);
        const depth = Math.max(1.6 * atrEff, price * (isDefensive ? 0.032 : 0.052));
        const floorCand = Math.min(low20d * 0.97, low60d * 0.98);
        rawBuyLo = Math.max(rawBuyHi - depth * 1.35, Math.min(rawBuyHi - depth, floorCand));
        if (rawBuyLo >= rawBuyHi * 0.975) rawBuyLo = rawBuyHi * 0.95;
      } else {
        const sups = [ma20, ma60, ma200, bbLower, low20d].filter((x) => x >= price * 0.78 && x <= price * 0.985);
        rawBuyHi = sups.length ? Math.max(...sups) : price - Math.max(1.3 * atrEff, price * 0.04);
        rawBuyLo = rawBuyHi - Math.max(1.5 * atrEff, rawBuyHi * (isDefensive ? 0.03 : 0.045));
      }
      const ress = [ma20, ma60, ma200, high20d, high60d, bbUpper]
        .filter((x) => x >= Math.max(price, rawBuyHi) * 1.06)
        .sort((a, b) => a - b);
      rawTrim = ress.length ? ress[Math.min(1, ress.length - 1)] : Math.max(price, rawBuyHi) + Math.max(2.2 * atrEff, price * 0.09);
    }

    let buyLo = roundZonePrice(Math.max(rawBuyLo, price * 0.55), isTw);
    const buyHi = roundZonePrice(Math.max(rawBuyHi, buyLo * 1.025), isTw);
    if (buyLo >= buyHi) buyLo = roundZonePrice(buyHi * 0.95, isTw);
    const trimP = roundZonePrice(Math.max(rawTrim, buyHi * 1.08), isTw);

    const inBuyZone = price <= buyHi * 1.005;
    const distPct = buyHi > 0 ? ((price - buyHi) / buyHi) * 100 : 0;
    if (!inBuyZone && distPct > 0.5) {
      score = Math.min(score - Math.min(8.5, distPct * 1.4), 69);
    }

    let action = "區間觀望";
    let tone = "neutral";
    const liveVix = !isTw ? getLiveVixPrice() : 19.0;
    if (isLeveraged) {
      if (chg >= 3.5) {
        score = Math.min(score, 32);
        action = "急彈調節";
        tone = "watch";
      } else if (inBuyZone && liveVix < 23 && chg > -3.5) {
        score = Math.min(score, 56);
        action = "極深試釣";
        tone = "watch";
      } else {
        score = Math.min(score, liveVix >= 23 || chg <= -3.5 ? 36 : 42);
        action = isTw ? "槓桿忌追高" : "高波禁追刀";
        tone = "alert";
      }
    } else if (eventRisk) {
      score = Math.min(score, 40);
      action = "利空等止跌";
      tone = "alert";
    } else if (severeKnife && (chg <= -2.5 || rsi14 < 25)) {
      score = Math.min(score, 52);
      action = "深跌等止跌";
      tone = "watch";
    } else if (chaseAlert) {
      action = "急漲勿追";
      tone = "watch";
    } else {
      if (severeKnife) score = Math.min(score, 66);
      else if (brokenTrend) score = Math.min(score, 75);
      if (!isBroadEtf && chg <= -3.5) score = Math.min(score, 75);

      const trulyOverheated = rsi14 >= 65 || vsMa60 >= 12 || (dd52w >= -4 && vsMa20 >= 4);
      if (!trulyOverheated && score < 36) {
        score = 36 + Math.max(0, Math.min(6, (-dd52w - 8) * 0.25));
      }
      const sChk = Math.round(clamp(score, 12, 90));
      if (sChk >= 78 && inBuyZone) {
        action = "左側低接";
        tone = "bargain";
      } else if (sChk >= 66) {
        action = inBuyZone ? "分批佈局" : "拉回待接";
        tone = "low";
      } else if (sChk >= 55) {
        action = inBuyZone ? "支撐觀察" : "區間觀望";
        tone = "neutral";
      } else if (sChk >= 44) {
        action = "區間觀望";
        tone = "neutral";
      } else if (sChk >= 34) {
        action = "偏高・等回";
        tone = "high";
      } else {
        action = "過熱警戒";
        tone = "expensive";
      }
    }
    const finalScore = Math.round(clamp(score, 12, 90));

    const maStr = isTw
      ? ma60 >= 100
        ? `MA60 ${Math.round(ma60).toLocaleString("en-US")}/MA200 ${Math.round(ma200).toLocaleString("en-US")}`
        : `MA60 ${ma60.toFixed(1)}/MA200 ${ma200.toFixed(1)}`
      : `MA60 $${Math.round(ma60)}/MA200 $${Math.round(ma200)}`;
    const loS = fmtZoneNum(buyLo, isTw);
    const hiS = fmtZoneNum(buyHi, isTw).replace(/^\$/, "");
    const trS = fmtZoneNum(trimP, isTw);
    const zoneText = `接 ${loS}–${hiS} ｜ 壓 ${trS}`;
    const factorsSummary = `CNN ${Math.round(cnnScore)}(${cnnZh}) · RSI ${Math.round(rsi14)} · ${maStr} · 即時還原權息技術計算`;

    return {
      isBenchmark: false,
      score: finalScore,
      action,
      tone,
      buyLow: buyLo,
      buyHigh: buyHi,
      trimPrice: trimP,
      inBuyZone,
      distToBuyPct: round2(distPct),
      eventRisk,
      zoneText,
      factorsSummary,
      rsi14: round2(rsi14),
      ma20: round2(ma20),
      ma60: round2(ma60),
      ma200: round2(ma200),
    };
  }

  async function hydrateCustomTwTicker(codeInput) {
    const code = String(codeInput || "").trim().toUpperCase().replace(/\.(TW|TWO)$/i, "");
    if (!/^[0-9A-Z]{4,6}$/.test(code)) {
      return { ok: false, error: `代號格式不正確：${codeInput}` };
    }

    const startPriceDate = new Date(Date.now() - 400 * 86400000).toISOString().slice(0, 10);
    const startNewsDate = new Date(Date.now() - 10 * 86400000).toISOString().slice(0, 10);
    const cnbcUrl =
      "https://quote.cnbc.com/quote-html-webservice/restQuote/symbolType/symbol?symbols=" +
      encodeURIComponent(`${code}-TW`) +
      `&requestMethod=itv&noform=1&partnerId=2&fund=1&output=json&_=${Date.now()}`;

    const [infoRes, priceRes, newsRes, cnbcRes, cnbcAdjBars] = await Promise.all([
      fetchJsonSafe(`https://api.finmindtrade.com/api/v4/data?dataset=TaiwanStockInfo&data_id=${encodeURIComponent(code)}`),
      fetchJsonSafe(`https://api.finmindtrade.com/api/v4/data?dataset=TaiwanStockPrice&data_id=${encodeURIComponent(code)}&start_date=${startPriceDate}`),
      fetchJsonSafe(`https://api.finmindtrade.com/api/v4/data?dataset=TaiwanStockNews&data_id=${encodeURIComponent(code)}&start_date=${startNewsDate}`),
      fetchJsonSafe(cnbcUrl),
      fetchCnbcAdjustedDailyBars(`${code}-TW`, 385),
    ]);

    const infoRows = Array.isArray(infoRes?.data) ? infoRes.data : [];
    const info = infoRows[infoRows.length - 1] || null;
    const priceRows = Array.isArray(priceRes?.data) ? priceRes.data : [];
    const rawCnbc = cnbcRes?.FormattedQuoteResult?.FormattedQuote?.[0];
    const cnbcLast = rawCnbc && Number(rawCnbc.code) === 0 ? parseCnbcNum(rawCnbc.last) : null;

    if (!info && !priceRows.length && cnbcLast === null && !cnbcAdjBars.length) {
      return { ok: false, error: `查無台股代號「${code}」，請確認是否為正確台股上市／上櫃或 ETF 代號。` };
    }

    const marketType = info?.type === "tpex" ? "tpex" : "twse";
    const symbol = `${code}.${marketType === "tpex" ? "TWO" : "TW"}`;
    const cnName = info?.stock_name || rawCnbc?.name || code;
    const enName = rawCnbc?.name || cnName;

    const fmBars = priceRows
      .map((r) => ({
        date: r.date,
        open: Number(r.open || r.close || 0),
        high: Number(r.max || r.close || 0),
        low: Number(r.min || r.close || 0),
        close: Number(r.close || 0),
      }))
      .filter((b) => b.close > 0);

    // Prefer split-adjusted CNBC 1D bars (prevents split-cliff bugs on ETFs like 00631L); fallback to FinMind with cliff guard for OTC
    const dailyBars = cnbcAdjBars.length >= 25 ? cnbcAdjBars : stripUnadjustedSplitCliffs(fmBars);
    const lastBar = dailyBars[dailyBars.length - 1] || null;
    const prevBar = dailyBars.length >= 2 ? dailyBars[dailyBars.length - 2] : lastBar;

    const isRegLive = String(rawCnbc?.curmktstatus || "").toUpperCase() === "REG_MKT" && isTwRegularSessionNow();
    const lastPrice = cnbcLast !== null ? cnbcLast : lastBar ? lastBar.close : 0;
    const cnbcPrev = rawCnbc ? parseCnbcNum(rawCnbc.previous_day_closing) : null;
    const cnbcChg = rawCnbc ? parseCnbcNum(rawCnbc.change) : null;
    const prevClose = resolveCnbcPrevClose(lastPrice, cnbcPrev, cnbcChg, prevBar?.close, isRegLive);

    const change = round2(lastPrice - prevClose);
    const changePct = prevClose > 0 ? round2((change / prevClose) * 100) : 0;
    const cnbcHi = rawCnbc ? parseCnbcNum(rawCnbc.high) : null;
    const cnbcLo = rawCnbc ? parseCnbcNum(rawCnbc.low) : null;
    const validHi = cnbcHi !== null && cnbcHi > 0 ? cnbcHi : lastBar?.high ?? lastPrice;
    const validLo = cnbcLo !== null && cnbcLo > 0 ? cnbcLo : lastBar?.low ?? lastPrice;
    const dayHigh = round2(Math.max(validHi, lastPrice));
    const dayLow = round2(Math.min(validLo, lastPrice));
    const high52w = round2(Math.max(...dailyBars.map((b) => b.high), lastPrice));
    const sparkline = dailyBars.slice(-40).map((b) => round2(b.close));
    if (sparkline.length >= 1 && Math.abs(sparkline[sparkline.length - 1] - lastPrice) > 0.005) {
      sparkline.push(round2(lastPrice));
    } else if (sparkline.length < 2 && lastPrice > 0) {
      sparkline.push(round2(prevClose), round2(lastPrice));
    }

    const entry = { code, symbol, name: cnName, enName, marketType };
    const quoteObj = {
      symbol,
      displaySymbol: code,
      name: cnName,
      enName,
      category: "custom",
      isHolding: false,
      holdingBadge: "",
      price: round2(lastPrice),
      change,
      changePct,
      isUp: changePct >= 0,
      session: isRegLive ? "盤中" : "收盤",
      quoteTs: Math.floor(Date.now() / 1000),
      prevClose: round2(prevClose),
      updatedAt: formatTwShortStr(Date.now()),
      regularPrice: round2(lastPrice),
      regularChangePct: changePct,
      extChangePct: null,
      dayHigh,
      dayLow,
      high52w,
      sparkline,
    };

    const seenNews = new Set();
    const rawNews = Array.isArray(newsRes?.data) ? [...newsRes.data].reverse() : [];
    const headlines = [];
    for (const nr of rawNews) {
      const t = String(nr.title || "").trim();
      if (!t || seenNews.has(t)) continue;
      seenNews.add(t);
      headlines.push({
        title: t,
        summary: "",
        source: nr.source || "台股快訊",
        url: nr.link || "#",
        age: formatRelativeTwAge(nr.date),
        within6h: true,
      });
      if (headlines.length >= 3) break;
    }

    const cioSignal = computeClientCioSignal(entry, quoteObj, dailyBars, headlines, true);
    const insightObj = {
      headlines,
      sentiment: { buyPct: 50, sellPct: 50, dominant: changePct >= 0 ? "buy" : "sell", label: "自選追蹤", summary: "自訂觀察標的" },
      cioSignal,
    };

    state.customTwData.set(symbol, { entry, quote: quoteObj, insight: { ...insightObj, isCustomInsight: true }, hydratedAt: Date.now() });
    return { ok: true, entry, quote: quoteObj, insight: insightObj };
  }

  async function hydrateCustomUsTicker(symInput) {
    const sym = String(symInput || "").trim().toUpperCase();
    if (!/^[\^A-Z0-9.=/-]{1,12}$/.test(sym)) {
      return { ok: false, error: `美股代號格式不正確：${symInput}` };
    }

    const cnbcSym = CNBC_STOCK_MAP[sym] || sym;
    const cnbcUrl =
      "https://quote.cnbc.com/quote-html-webservice/restQuote/symbolType/symbol?symbols=" +
      encodeURIComponent(cnbcSym) +
      `&requestMethod=itv&noform=1&partnerId=2&fund=1&exthrs=1&output=json&events=1&_=${Date.now()}`;

    const savedEntry = (state.customUsList || []).find((e) => e.symbol === sym);
    const nameHint = savedEntry?.enName || savedEntry?.name || "";
    const newsPromise = nameHint ? fetchCustomUsNews(sym, nameHint) : null;

    const [cnbcRes, dailyBars] = await Promise.all([
      fetchJsonSafe(cnbcUrl),
      fetchCnbcAdjustedDailyBars(cnbcSym, 385, 9000),
    ]);

    const rawCnbc = cnbcRes?.FormattedQuoteResult?.FormattedQuote?.[0];
    const regPrice = rawCnbc && Number(rawCnbc.code) === 0 ? parseCnbcNum(rawCnbc.last) : null;

    if (regPrice === null && !dailyBars.length) {
      return { ok: false, error: `查無美股代號「${sym}」，請確認是否為正確美股或 ETF 代號。` };
    }

    const lastBar = dailyBars[dailyBars.length - 1] || null;
    const prevBar = dailyBars.length >= 2 ? dailyBars[dailyBars.length - 2] : lastBar;
    const etNow = getEtSessionCodeNow();
    const ltInfo = parseCnbcLastTimeInfo(rawCnbc?.last_time);
    const regMs = ltInfo.ms;
    const regTs = ltInfo.ts || Math.floor(Date.now() / 1000);
    const mktSt = String(rawCnbc?.curmktstatus || "").toUpperCase();
    const isFresh = !ltInfo.isDateOnly && (!regMs || Date.now() - regMs < 45 * 60 * 1000);
    const isRegLive = mktSt === "REG_MKT" && etNow === "REGULAR" && isFresh;

    const baseRegPrice = regPrice !== null ? regPrice : lastBar ? lastBar.close : 0;
    const rawPrev = parseCnbcNum(rawCnbc?.previous_day_closing);
    const cnbcChg = parseCnbcNum(rawCnbc?.change);
    const prevClose = resolveCnbcPrevClose(baseRegPrice, rawPrev, cnbcChg, prevBar?.close, isRegLive);
    const regChg = cnbcChg ?? baseRegPrice - prevClose;
    const regChgPct = parseCnbcNum(rawCnbc?.change_pct) ?? (prevClose ? (regChg / prevClose) * 100 : 0);

    let bestPrice = baseRegPrice;
    let bestTs = regTs;
    let bestSession = isRegLive ? "盤中" : "收盤";
    let chg = regChg;
    let chgPct = regChgPct;
    let extDiffPct = null;

    const ext = rawCnbc?.ExtendedMktQuote;
    if (ext && !isRegLive && sym !== "^VIX" && sym !== "CL=F") {
      const extP = parseCnbcNum(ext.last);
      const extMs = ext.last_time ? Date.parse(ext.last_time) : 0;
      const extTs = extMs ? Math.floor(extMs / 1000) : 0;
      if (extP !== null && extTs > (ltInfo.ts || 0) + 10) {
        bestPrice = extP;
        bestTs = extTs;
        bestSession = classifyEtExtendedSession(extMs, ext.type);
        extDiffPct = parseCnbcNum(ext.change_pct) ?? (baseRegPrice ? ((bestPrice - baseRegPrice) / baseRegPrice) * 100 : 0);
        if (bestSession === "盤前" || bestSession === "夜盤") {
          chg = parseCnbcNum(ext.change) ?? bestPrice - baseRegPrice;
          chgPct = extDiffPct;
        } else {
          chg = bestPrice - (prevClose || baseRegPrice);
          chgPct = prevClose ? (chg / prevClose) * 100 : 0;
        }
      }
    }

    const cnbcHi = parseCnbcNum(rawCnbc?.high);
    const cnbcLo = parseCnbcNum(rawCnbc?.low);
    const validHi = cnbcHi !== null && cnbcHi > 0 ? cnbcHi : lastBar?.high ?? bestPrice;
    const validLo = cnbcLo !== null && cnbcLo > 0 ? cnbcLo : lastBar?.low ?? bestPrice;
    const dayHigh = round2(Math.max(validHi, bestPrice));
    const dayLow = round2(Math.min(validLo, bestPrice));
    const high52w = round2(Math.max(...dailyBars.map((b) => b.high), parseCnbcNum(rawCnbc?.yrhiprice) || 0, bestPrice));
    const sparkline = dailyBars.slice(-40).map((b) => round2(b.close));
    if (sparkline.length >= 1 && Math.abs(sparkline[sparkline.length - 1] - bestPrice) > 0.005) {
      sparkline.push(round2(bestPrice));
    } else if (sparkline.length < 2 && bestPrice > 0) {
      sparkline.push(round2(prevClose), round2(bestPrice));
    }

    const code = sym === "^VIX" ? "VIX" : sym === "CL=F" ? "CL @NYMEX" : sym;
    const enName = String(rawCnbc?.name || rawCnbc?.shortName || sym).trim();
    const displayName = US_BUILTIN_NAMES[sym] || enName || sym;
    const entry = { code, symbol: sym, name: displayName, enName, marketType: "us" };

    const quoteObj = {
      symbol: sym,
      displaySymbol: code,
      name: displayName,
      enName,
      category: "custom",
      isHolding: false,
      holdingBadge: "",
      price: round2(bestPrice),
      change: round2(chg),
      changePct: round2(chgPct),
      isUp: chgPct >= 0,
      session: bestSession,
      quoteTs: bestTs,
      prevClose: round2(prevClose),
      updatedAt: formatTwShortStr(bestTs * 1000),
      regularPrice: round2(baseRegPrice),
      regularChangePct: round2(regChgPct),
      extChangePct: extDiffPct !== null ? round2(extDiffPct) : null,
      dayHigh,
      dayLow,
      high52w,
      sparkline,
    };

    const headlines = await (newsPromise || fetchCustomUsNews(sym, enName || displayName));
    const cioSignal = computeClientCioSignal(entry, quoteObj, dailyBars, headlines, false);
    const insightObj = {
      headlines,
      sentiment: { buyPct: 50, sellPct: 50, dominant: chgPct >= 0 ? "buy" : "sell", label: "自選追蹤", summary: "美股自訂觀察標的" },
      cioSignal,
      isCustomInsight: true,
    };

    state.customUsData.set(sym, { entry, quote: quoteObj, insight: insightObj, hydratedAt: Date.now() });
    return { ok: true, entry, quote: quoteObj, insight: insightObj };
  }

  // Theme queries for ETFs (ETFs rarely have ticker-specific news); regex keeps only on-topic headlines
  const US_ETF_NEWS_THEMES = {
    XLV: { q: "health care stocks", re: /health|pharma|biotech|drug|medic|hospital|insurer|vaccine|fda/i },
    IHI: { q: "medical device", re: /medical|device|medtech|surgical|health/i },
    GRID: { q: "power grid", re: /grid|power|electric|utilit|data center|nuclear|transmission/i },
    XLU: { q: "utilities stocks", re: /utilit|power|electric|grid/i },
    XLE: { q: "energy stocks", re: /oil|energy|crude|gas|opec/i },
    XLK: { q: "tech stocks", re: /tech|software|chip|ai\b|nasdaq/i },
    XLF: { q: "bank stocks", re: /bank|financial|lender|credit/i },
    SMH: { q: "semiconductor stocks", re: /chip|semiconductor|nvidia|tsmc|broadcom/i },
    SOXX: { q: "semiconductor stocks", re: /chip|semiconductor|nvidia|tsmc|broadcom/i },
    SOXL: { q: "semiconductor stocks", re: /chip|semiconductor|nvidia|tsmc|broadcom/i },
    BOTZ: { q: "robotics", re: /robot|automation|humanoid/i },
    ICLN: { q: "clean energy", re: /clean energy|solar|wind|renewable/i },
    URA: { q: "uranium", re: /uranium|nuclear/i },
    GLD: { q: "gold prices", re: /gold/i },
    IAU: { q: "gold prices", re: /gold/i },
    TLT: { q: "Treasury yields", re: /treasur|yield|bond|fed\b/i },
    IBIT: { q: "bitcoin", re: /bitcoin|crypto/i },
  };
  const US_NAME_STOPWORDS = /\b(inc|corp|corporation|co|company|plc|pbc|ltd|limited|holdings?|group|class [a-c]|cl [a-c]|sa|nv|ag|the|adr|sponsored)\b\.?/gi;
  const US_FUND_WORDS = /\b(etf|fund|trust|spdr|ishares|invesco|vanguard|proshares|direxion|first trust|select sector|index|ix fd|etn)\b/i;

  async function fetchCustomUsNews(sym, nameRaw) {
    try {
      const theme = US_ETF_NEWS_THEMES[sym];
      const isFund = Boolean(theme) || US_FUND_WORDS.test(String(nameRaw || ""));
      const nameKey = String(nameRaw || "")
        .replace(/[,()]/g, " ")
        .replace(US_NAME_STOPWORDS, " ")
        .replace(/\s+/g, " ")
        .trim()
        .split(" ")
        .slice(0, 2)
        .join(" ");
      let query;
      let matcher;
      if (theme) {
        query = theme.q;
        matcher = (t) => theme.re.test(t) || new RegExp(`\\b${sym}\\b`).test(t);
      } else if (!isFund && nameKey.length >= 3) {
        query = nameKey;
        const nk = nameKey.toLowerCase();
        const first = nk.split(" ")[0];
        matcher = (t) => t.toLowerCase().includes(first.length >= 5 ? first : nk) || new RegExp(`\\b${sym}\\b`).test(t);
      } else {
        query = sym;
        matcher = (t) => new RegExp(`\\b${sym.replace(/[^A-Z0-9]/g, "")}\\b`).test(t);
      }
      const url =
        "https://api.queryly.com/cnbc/json.aspx?queryly_key=31a35d40a9a64ab3&endindex=0&batchsize=15&timezoneoffset=-480&sort=date&query=" +
        encodeURIComponent(query);
      const res = await fetchJsonSafe(url);
      const nowSec = Date.now() / 1000;
      const seen = new Set();
      const out = [];
      for (const a of Array.isArray(res?.results) ? res.results : []) {
        const title = String(a["cn:title"] || a.title || "").trim();
        const ts = Number(a.pubdateunix) || (Date.parse(a.datePublished || "") / 1000) || 0;
        if (!title || !ts || seen.has(title)) continue;
        if (nowSec - ts > 7 * 86400) continue;
        const hay = `${title} ${a.description || ""} ${a["cn:keyword"] || ""}`;
        if (!matcher(hay)) continue;
        seen.add(title);
        const hrs = Math.max(0, (nowSec - ts) / 3600);
        out.push({
          title,
          summary: String(a.description || "").trim().slice(0, 220),
          source: theme ? "CNBC · 產業" : "CNBC",
          url: a.url || "#",
          age: hrs < 1 ? `${Math.max(1, Math.round(hrs * 60))}分鐘前` : hrs < 24 ? `${Math.floor(hrs)}小時前` : `${Math.floor(hrs / 24)}天前`,
          within6h: hrs <= 6,
          ts,
        });
      }
      out.sort((x, y) => y.ts - x.ts);
      const top = out.slice(0, 3);
      // Translate to Traditional Chinese (bounded wait; falls back to English)
      await Promise.race([
        Promise.all(
          top.flatMap((h) => [
            textNeedsZh(h.title) ? translateTextClient(h.title).then((zh) => { if (zh) h.title = zh; }).catch(() => {}) : null,
            h.summary && textNeedsZh(h.summary) ? translateTextClient(h.summary).then((zh) => { if (zh) h.summary = zh; }).catch(() => {}) : null,
          ])
        ),
        new Promise((r) => setTimeout(r, 4000)),
      ]);
      return top;
    } catch {
      return [];
    }
  }

  function applyCustomWatchlist(quotesObj, marketName) {
    if (!quotesObj || !Array.isArray(quotesObj.watchlist)) return;
    const isTw = marketName === "tw";
    const customList = isTw ? state.customTwList : state.customUsList;
    if (!Array.isArray(customList)) return;

    const customDataMap = isTw ? state.customTwData : state.customUsData;
    const builtinMap = new Map();
    const liveCustomMap = new Map();
    for (const w of state.cache[marketName]?.baseQuotes?.watchlist || []) {
      if (w.category !== "custom") builtinMap.set(w.symbol, w);
    }
    for (const w of quotesObj.watchlist) {
      // Previously-rebuilt custom rows must NOT shadow freshly hydrated custom data
      if (w.category === "custom") liveCustomMap.set(w.symbol, w);
      else builtinMap.set(w.symbol, w);
    }

    const LIVE_FIELDS = [
      "price", "change", "changePct", "isUp", "session", "quoteTs", "updatedAt", "prevClose",
      "regularPrice", "regularChangePct", "extChangePct", "dayHigh", "dayLow",
    ];
    const rebuilt = [];
    for (const entry of customList) {
      const built = builtinMap.get(entry.symbol);
      if (built) {
        const clone = JSON.parse(JSON.stringify(built));
        if (entry.name) clone.name = entry.name;
        rebuilt.push(clone);
        continue;
      }
      const cachedCustom = customDataMap.get(entry.symbol);
      const liveRow = liveCustomMap.get(entry.symbol);
      if (cachedCustom?.quote) {
        const clone = JSON.parse(JSON.stringify(cachedCustom.quote));
        // Keep the newer realtime-patched price, but the hydrated sparkline / history
        if (liveRow && Number(liveRow.price) > 0 && (Number(liveRow.quoteTs) || 0) >= (Number(clone.quoteTs) || 0)) {
          for (const k of LIVE_FIELDS) if (liveRow[k] !== undefined) clone[k] = liveRow[k];
          if (Array.isArray(clone.sparkline) && clone.sparkline.length >= 2) {
            clone.sparkline[clone.sparkline.length - 1] = clone.price;
          }
        }
        if (entry.name) clone.name = entry.name;
        rebuilt.push(clone);
      } else if (liveRow) {
        rebuilt.push(JSON.parse(JSON.stringify(liveRow)));
      } else {
        rebuilt.push({
          symbol: entry.symbol,
          displaySymbol: entry.code,
          name: entry.name || entry.code,
          enName: entry.enName || entry.name || entry.code,
          category: "custom",
          isHolding: false,
          holdingBadge: "",
          price: null,
          change: 0,
          changePct: 0,
          isUp: true,
          session: "載入中",
          quoteTs: 0,
          prevClose: null,
          updatedAt: "",
          regularPrice: null,
          regularChangePct: 0,
          extChangePct: null,
          dayHigh: null,
          dayLow: null,
          high52w: null,
          sparkline: [],
        });
      }
    }
    quotesObj.watchlist = rebuilt;
  }

  function syncCustomInsightsIntoState() {
    if (!state.insightsData) return;
    if (!state.insightsData.stocks) state.insightsData.stocks = {};
    const customDataMap = state.market === "tw" ? state.customTwData : state.customUsData;
    for (const [sym, data] of customDataMap.entries()) {
      const cur = state.insightsData.stocks[sym];
      if (data?.insight && (!cur || cur.isCustomInsight)) {
        state.insightsData.stocks[sym] = data.insight;
      }
    }
  }

  const CUSTOM_NEWS_TTL_MS = 10 * 60 * 1000;

  async function hydrateMissingCustomTickers() {
    const curMarket = state.market;
    const isTw = curMarket === "tw";
    const customList = isTw ? state.customTwList : state.customUsList;
    if (!Array.isArray(customList)) return;
    const customDataMap = isTw ? state.customTwData : state.customUsData;
    const baseSet = new Set(
      (state.cache[curMarket]?.baseQuotes?.watchlist || state.baseQuotesData?.watchlist || []).map((x) => x.symbol)
    );
    const need = customList.filter((e) => {
      if (baseSet.has(e.symbol)) return false;
      const d = customDataMap.get(e.symbol);
      // Re-hydrate every 10 min so custom-ticker news & daily history stay fresh
      return !d || !d.hydratedAt || Date.now() - d.hydratedAt > CUSTOM_NEWS_TTL_MS;
    });
    if (!need.length) {
      syncCustomInsightsIntoState();
      return;
    }
    const needFresh = need.filter((e) => !state.customHydrating.has(e.symbol));
    if (!needFresh.length) return;
    needFresh.forEach((e) => state.customHydrating.add(e.symbol));
    try {
      await Promise.all(needFresh.map((e) => (isTw ? hydrateCustomTwTicker(e.code) : hydrateCustomUsTicker(e.symbol))));
    } finally {
      needFresh.forEach((e) => state.customHydrating.delete(e.symbol));
    }
    if (state.market !== curMarket) return;
    syncCustomInsightsIntoState();
    if (state.quotesData) {
      applyCustomWatchlist(state.quotesData, curMarket);
      renderFilterTabsForMarket();
      renderWatchlist();
      renderCioAdvisory();
      hydrateUntranslatedDom();
    }
  }

  function normalizeTwName(str) {
    return String(str || "")
      .trim()
      .toUpperCase()
      .replace(/臺灣/g, "台灣")
      .replace(/正二/g, "正2")
      .replace(/反一/g, "反1")
      .replace(/[*＊\s　]+/g, "")
      .replace(/-KY$/i, "");
  }

  function buildFallbackTwDirectory() {
    const map = new Map();
    for (const e of getDefaultEntries("tw")) {
      map.set(e.code, { code: e.code, symbol: e.symbol, name: e.name, marketType: e.marketType || "twse" });
    }
    for (const p of TW_QUICK_PRESETS) {
      if (!map.has(p.code)) map.set(p.code, { code: p.code, symbol: `${p.code}.TW`, name: p.name, marketType: "twse" });
    }
    return Array.from(map.values());
  }

  async function ensureTwStockDirectory() {
    if (Array.isArray(state.twStockDirectory) && state.twStockDirectory.length > 50) {
      return state.twStockDirectory;
    }
    try {
      const cached = JSON.parse(localStorage.getItem(TW_STOCK_DIR_KEY) || "null");
      if (cached && Array.isArray(cached.items) && cached.items.length > 100 && Date.now() - (cached.ts || 0) < TW_STOCK_DIR_TTL_MS) {
        state.twStockDirectory = cached.items.map(([code, name, m]) => ({
          code,
          symbol: `${code}.${m === "tpex" ? "TWO" : "TW"}`,
          name,
          marketType: m === "tpex" ? "tpex" : "twse",
        }));
        return state.twStockDirectory;
      }
    } catch {
      // ignore cache parse error
    }

    if (state.twDirPromise) return state.twDirPromise;
    state.twDirPromise = (async () => {
      try {
        const res = await fetchJsonSafe("https://api.finmindtrade.com/api/v4/data?dataset=TaiwanStockInfo");
        const rows = Array.isArray(res?.data) ? res.data : [];
        const byCode = new Map();
        const validCodeRe = /^(\d{4}|00\d{2,4}[A-Z]?)$/;
        for (const r of rows) {
          const code = String(r.stock_id || "").trim().toUpperCase();
          const mType = r.type === "tpex" ? "tpex" : r.type === "twse" ? "twse" : "";
          const name = String(r.stock_name || "").trim();
          if (!mType || !name || !validCodeRe.test(code)) continue;
          if (/[購售展牛熊]$/.test(name) && code.length >= 6) continue;
          byCode.set(code, { code, symbol: `${code}.${mType === "tpex" ? "TWO" : "TW"}`, name, marketType: mType });
        }
        for (const fb of buildFallbackTwDirectory()) {
          if (!byCode.has(fb.code)) byCode.set(fb.code, fb);
        }
        const list = Array.from(byCode.values());
        if (list.length > 100) {
          state.twStockDirectory = list;
          try {
            localStorage.setItem(
              TW_STOCK_DIR_KEY,
              JSON.stringify({ ts: Date.now(), items: list.map((x) => [x.code, x.name, x.marketType]) })
            );
          } catch {
            // ignore storage quota
          }
          return list;
        }
      } catch {
        // fallback below
      } finally {
        state.twDirPromise = null;
      }
      state.twStockDirectory = buildFallbackTwDirectory();
      return state.twStockDirectory;
    })();
    return state.twDirPromise;
  }

  function searchTwStockDirectory(rawQuery, limit = 8) {
    const qRaw = String(rawQuery || "").trim();
    if (!qRaw) return [];
    const qNorm = normalizeTwName(qRaw);
    const qCode = qRaw.toUpperCase().replace(/\.(TW|TWO)$/i, "");
    const aliasCode = TW_CHINESE_ALIASES[qRaw] || TW_CHINESE_ALIASES[qNorm] || null;

    const dir = Array.isArray(state.twStockDirectory) && state.twStockDirectory.length
      ? state.twStockDirectory
      : buildFallbackTwDirectory();

    const scored = [];
    for (const item of dir) {
      const c = item.code;
      const nNorm = normalizeTwName(item.name);
      let rank = 99;
      if (aliasCode && c === aliasCode) rank = 0;
      else if (c === qCode) rank = 1;
      else if (nNorm === qNorm) rank = 2;
      else if (c.startsWith(qCode) && /^[0-9A-Z]+$/.test(qCode)) rank = 3;
      else if (nNorm.startsWith(qNorm)) rank = 4;
      else if (nNorm.includes(qNorm)) rank = 5;
      else continue;

      const tieWeight = c.length * 10 + (item.marketType === "twse" ? 0 : 1) + nNorm.length * 0.1;
      scored.push({ ...item, rank, tieWeight });
    }
    scored.sort((a, b) => a.rank - b.rank || a.tieWeight - b.tieWeight);
    return scored.slice(0, limit);
  }

  function searchUsLocalDirectory(rawQuery, limit = 8) {
    const qRaw = String(rawQuery || "").trim();
    if (!qRaw) return [];
    const qUp = qRaw.toUpperCase();
    const aliasSym = US_CHINESE_ALIASES[qRaw] || US_CHINESE_ALIASES[qUp] || null;

    const catalog = new Map();
    for (const e of getDefaultEntries("us")) {
      catalog.set(e.symbol, { code: e.code, symbol: e.symbol, name: e.name, marketLabel: "美股" });
    }
    for (const [sym, nm] of Object.entries(US_BUILTIN_NAMES)) {
      if (!catalog.has(sym)) {
        const code = sym === "^VIX" ? "VIX" : sym === "CL=F" ? "CL @NYMEX" : sym;
        catalog.set(sym, { code, symbol: sym, name: nm, marketLabel: "美股" });
      }
    }

    const scored = [];
    for (const item of catalog.values()) {
      const sym = item.symbol;
      const nmUp = String(item.name || "").toUpperCase();
      let rank = 99;
      if (aliasSym && sym === aliasSym) rank = 0;
      else if (sym === qUp || item.code.toUpperCase() === qUp) rank = 1;
      else if (nmUp === qUp) rank = 2;
      else if (sym.startsWith(qUp)) rank = 3;
      else if (nmUp.startsWith(qUp)) rank = 4;
      else if (nmUp.includes(qUp) || sym.includes(qUp)) rank = 5;
      else continue;
      scored.push({ ...item, rank, tieWeight: sym.length * 5 + item.name.length * 0.1 });
    }
    scored.sort((a, b) => a.rank - b.rank || a.tieWeight - b.tieWeight);
    return scored.slice(0, limit);
  }

  async function searchUsRemoteSuggestions(rawQuery, limit = 8) {
    const q = String(rawQuery || "").trim();
    if (!q || !/^[A-Za-z0-9.^=/-]{1,14}$/.test(q)) return [];
    try {
      const url = `https://symlookup.cnbc.com/symlookup.do?output=json&prefix=${encodeURIComponent(q)}`;
      const res = await fetchJsonSafe(url);
      if (!Array.isArray(res)) return [];
      const out = [];
      const seen = new Set();
      for (const row of res) {
        const sym = String(row?.symbolName || "").trim().toUpperCase();
        if (!sym || seen.has(sym)) continue;
        if (row.countryCode && row.countryCode !== "US") continue;
        if (sym.includes("-") || sym.includes(":")) continue;
        seen.add(sym);
        const nm = US_BUILTIN_NAMES[sym] || String(row.companyName || sym).trim();
        out.push({
          code: sym,
          symbol: sym,
          name: nm,
          marketLabel: row.exchangeName || "US",
        });
        if (out.length >= limit) break;
      }
      return out;
    } catch {
      return [];
    }
  }

  function hideTwSuggestMenu() {
    if (!elTwSuggestMenu) return;
    elTwSuggestMenu.hidden = true;
    state.twSuggestItems = [];
    state.twSuggestActiveIdx = -1;
  }

  function renderTwSuggestMenu(items) {
    if (!elTwSuggestMenu) return;
    state.twSuggestItems = items;
    state.twSuggestActiveIdx = items.length ? 0 : -1;
    if (!items.length) {
      elTwSuggestMenu.hidden = true;
      return;
    }
    const isTw = state.market === "tw";
    const existingSet = new Set(getEffectiveEntries(state.market).map((e) => (isTw ? e.code : e.symbol)));
    elTwSuggestMenu.innerHTML = items
      .map((it, idx) => {
        const keyVal = isTw ? it.code : it.symbol || it.code;
        const added = existingSet.has(keyVal);
        const mktLbl = isTw ? (it.marketType === "tpex" ? "上櫃" : "上市") : it.marketLabel || "美股";
        return `
          <button type="button" class="wl-suggest-item ${idx === state.twSuggestActiveIdx ? "active" : ""}" data-suggest-code="${escapeHtml(keyVal)}" data-suggest-idx="${idx}">
            <span class="wl-suggest-left">
              <span class="wl-suggest-code">${escapeHtml(it.code)}</span>
              <span class="wl-suggest-name">${escapeHtml(it.name)}</span>
              <span class="wl-suggest-mkt">${escapeHtml(mktLbl)}</span>
            </span>
            <span class="wl-suggest-action ${added ? "added" : ""}">${added ? "✓ 已加入" : "＋ 加入"}</span>
          </button>
        `;
      })
      .join("");
    elTwSuggestMenu.hidden = false;
  }

  function setTwModalStatus(msg, cls = "") {
    if (!elTwAddStatus) return;
    elTwAddStatus.textContent = msg;
    elTwAddStatus.className = `wl-add-status ${cls}`.trim();
  }

  function refreshAfterListEdit() {
    const curMarket = state.market;
    if (state.quotesData) {
      applyCustomWatchlist(state.quotesData, curMarket);
      if (state.cache[curMarket]) state.cache[curMarket].quotes = state.quotesData;
    }
    syncCustomInsightsIntoState();
    renderFilterTabsForMarket();
    renderWatchlist();
    renderCioAdvisory();
    renderManageModalContent();
  }

  function renderManageModalContent() {
    if (!elTwManageList || !elTwQuickChips) return;
    const isTw = state.market === "tw";
    const entries = getEffectiveEntries(state.market);
    if (elTwModalCount) elTwModalCount.textContent = String(entries.length);

    const presets = isTw ? TW_QUICK_PRESETS : US_QUICK_PRESETS;
    const existingKeys = new Set(entries.map((e) => (isTw ? e.code : e.symbol)));
    elTwQuickChips.innerHTML = presets
      .map((p) => {
        const added = existingKeys.has(p.code);
        return `<button type="button" class="wl-quick-chip ${added ? "added" : ""}" data-quick-code="${escapeHtml(p.code)}">${added ? "✓ " : "＋ "}${escapeHtml(p.code)} ${escapeHtml(p.name)}</button>`;
      })
      .join("");

    if (!entries.length) {
      elTwManageList.innerHTML = `<li class="quiet-note">目前無觀察標的，請在上方輸入中文名稱或代號加入。</li>`;
      return;
    }

    elTwManageList.innerHTML = entries
      .map((e, i) => {
        const keyId = isTw ? e.code : e.symbol;
        const isEditing = state.twEditingCode === keyId;
        const namePart = isEditing
          ? `<input type="text" class="wl-inline-edit-input" data-edit-input-idx="${i}" value="${escapeHtml(e.name)}" aria-label="修改顯示名稱" />`
          : `<span class="wl-manage-name">${escapeHtml(e.name)}</span>`;
        const editBtn = isEditing
          ? `<button type="button" class="wl-row-btn" data-act="save-name" data-idx="${i}" title="儲存名稱">儲存</button>`
          : `<button type="button" class="wl-row-btn" data-act="rename" data-idx="${i}" title="修改顯示名稱">改名</button>`;
        return `
          <li class="wl-manage-item" data-code="${escapeHtml(keyId)}">
            <div class="wl-manage-info">
              <span class="wl-manage-code">${escapeHtml(e.code)}</span>
              ${namePart}
            </div>
            <div class="wl-manage-actions">
              ${editBtn}
              <button type="button" class="wl-row-btn" data-act="up" data-idx="${i}" ${i === 0 ? "disabled" : ""} title="上移">↑</button>
              <button type="button" class="wl-row-btn" data-act="down" data-idx="${i}" ${i === entries.length - 1 ? "disabled" : ""} title="下移">↓</button>
              <button type="button" class="wl-row-btn danger" data-act="remove" data-idx="${i}" title="移除">移除</button>
            </div>
          </li>
        `;
      })
      .join("");

    if (state.twEditingCode) {
      const inp = elTwManageList.querySelector(".wl-inline-edit-input");
      if (inp) {
        inp.focus();
        inp.select();
      }
    }
  }

  function openWatchlistModal() {
    if (!elTwModal) return;
    const isTw = state.market === "tw";
    state.twEditingCode = null;
    hideTwSuggestMenu();
    setTwModalStatus("");
    if (elTwModalTitle) {
      elTwModalTitle.textContent = isTw ? "新增 / 修改台股觀察名單" : "新增 / 修改美股觀察名單";
    }
    if (elTwAddInput) {
      elTwAddInput.placeholder = isTw
        ? "輸入台股中文名稱或代號（例：國巨、長榮、正二、00631L）"
        : "輸入美股中文名稱或代號（例：蘋果、亞馬遜、PLTR、SMH）";
      elTwAddInput.value = "";
    }
    if (elBtnTwResetDefault) {
      elBtnTwResetDefault.title = isTw ? "恢復預設 16 檔台股名單" : "恢復預設 21 檔美股名單";
    }
    renderManageModalContent();
    elTwModal.hidden = false;
    if (isTw) ensureTwStockDirectory();
    if (elTwAddInput) elTwAddInput.focus();
  }

  function closeTwWatchlistModal() {
    if (!elTwModal) return;
    state.twEditingCode = null;
    hideTwSuggestMenu();
    elTwModal.hidden = true;
  }

  async function addTickersByInput(rawStr) {
    const isTw = state.market === "tw";
    const tokens = String(rawStr || "")
      .split(/[\s,，、;；]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (!tokens.length) {
      setTwModalStatus(
        isTw
          ? "請輸入台股中文名稱或代號（例如：國巨、長榮、正二、00631L）。"
          : "請輸入美股中文名稱或代號（例如：蘋果、亞馬遜、PLTR、SMH）。",
        "err"
      );
      return;
    }

    hideTwSuggestMenu();
    if (elBtnTwAddSubmit) elBtnTwAddSubmit.disabled = true;
    setTwModalStatus(`正在查詢「${tokens.join("、")}」並抓取即時報價與技術指標…`);

    if (isTw) await ensureTwStockDirectory();

    const entries = [...getEffectiveEntries(state.market)];
    const existingKeys = new Set(entries.map((e) => (isTw ? e.code : e.symbol)));
    const baseList = state.cache[state.market]?.baseQuotes?.watchlist || state.baseQuotesData?.watchlist || [];
    const builtinMap = new Map(
      baseList.map((w) => [
        isTw ? String(w.displaySymbol || w.symbol).replace(/\.(TW|TWO)$/i, "").toUpperCase() : String(w.symbol).toUpperCase(),
        w,
      ])
    );

    const addedNames = [];
    const errors = [];
    let ambiguousHits = null;
    let ambiguousQuery = "";

    for (const rawTok of tokens) {
      let resolvedKey = null;

      if (isTw) {
        const codeCand = rawTok.toUpperCase().replace(/\.(TW|TWO)$/i, "");
        if (/^[0-9][0-9A-Z]{3,5}$/.test(codeCand)) {
          resolvedKey = codeCand;
        } else {
          const hits = searchTwStockDirectory(rawTok, 8);
          if (!hits.length) {
            errors.push(`找不到「${rawTok}」對應的台股標的`);
            continue;
          }
          if (hits[0].rank <= 2 || hits.length === 1) {
            resolvedKey = hits[0].code;
          } else {
            ambiguousHits = hits;
            ambiguousQuery = rawTok;
            continue;
          }
        }
      } else {
        const tokUp = rawTok.toUpperCase();
        const aliasSym = US_CHINESE_ALIASES[rawTok] || US_CHINESE_ALIASES[tokUp] || null;
        if (aliasSym) {
          resolvedKey = aliasSym;
        } else if (/^[\^A-Z][A-Z0-9.=/-]{0,11}$/.test(tokUp) && !/[\u4e00-\u9fff]/.test(rawTok)) {
          resolvedKey = tokUp === "VIX" ? "^VIX" : tokUp;
        } else {
          const hits = searchUsLocalDirectory(rawTok, 8);
          if (!hits.length) {
            errors.push(`找不到「${rawTok}」對應的美股標的，請嘗試輸入英文代號（如 AAPL、PLTR）`);
            continue;
          }
          if (hits[0].rank <= 2 || hits.length === 1) {
            resolvedKey = hits[0].symbol;
          } else {
            ambiguousHits = hits;
            ambiguousQuery = rawTok;
            continue;
          }
        }
      }

      if (existingKeys.has(resolvedKey)) {
        const curItem = entries.find((x) => (isTw ? x.code : x.symbol) === resolvedKey);
        errors.push(`${curItem?.code || resolvedKey} ${curItem?.name || ""} 已在名單中`.trim());
        continue;
      }

      const built = builtinMap.get(resolvedKey);
      if (built) {
        entries.unshift({
          code: isTw ? resolvedKey : String(built.displaySymbol || built.symbol),
          symbol: built.symbol,
          name: built.name || resolvedKey,
          enName: built.enName || built.name || resolvedKey,
          marketType: isTw ? (String(built.symbol).endsWith(".TWO") ? "tpex" : "twse") : "us",
        });
        existingKeys.add(resolvedKey);
        addedNames.push(`${built.displaySymbol || resolvedKey} ${built.name}`);
        continue;
      }

      const res = isTw ? await hydrateCustomTwTicker(resolvedKey) : await hydrateCustomUsTicker(resolvedKey);
      if (res.ok) {
        entries.unshift(res.entry);
        existingKeys.add(isTw ? res.entry.code : res.entry.symbol);
        addedNames.push(`${res.entry.code} ${res.entry.name}`);
      } else {
        errors.push(res.error);
      }
    }

    if (elBtnTwAddSubmit) elBtnTwAddSubmit.disabled = false;

    if (addedNames.length) {
      saveCustomList(state.market, entries);
      refreshAfterListEdit();
      if (elTwAddInput && !ambiguousHits) elTwAddInput.value = "";
    }

    if (ambiguousHits && ambiguousHits.length) {
      renderTwSuggestMenu(ambiguousHits);
      setTwModalStatus(`找到多筆「${ambiguousQuery}」相關標的，請直接點選下方項目加入：`, "");
    } else if (addedNames.length && !errors.length) {
      setTwModalStatus(`已新增並同步：${addedNames.join("、")} ✓`, "ok");
    } else if (addedNames.length && errors.length) {
      setTwModalStatus(`已新增 ${addedNames.join("、")}；略過：${errors.join("；")}`, "ok");
    } else {
      setTwModalStatus(errors.join("；") || "未新增任何標的。", "err");
    }
  }

  async function runFastQuoteTick() {
    if (document.hidden || state.isRefreshing || state.isFastTicking || !state.quotesData) return;
    const tickMarket = state.market;
    state.isFastTicking = true;
    state.fastTickCount += 1;

    try {
      const prevIdxPrices = new Map((state.quotesData.indices || []).map((x) => [x.symbol, x.close]));
      const prevFutPrices = new Map((state.quotesData.indices || []).map((x) => [x.symbol, x.futures?.price]));
      const prevStockPrices = new Map((state.quotesData.watchlist || []).map((x) => [x.symbol, x.price]));

      // Every 3rd fast tick (~24s), also pull fresh live-data quotes.json (crucial for US 24H Overnight & TW TWSE 5s official quotes)
      let baseQ = state.baseQuotesData || state.quotesData;
      let mergedLiveData = false;
      if (state.fastTickCount % LIVE_DATA_SYNC_TICKS === 0) {
        const freshBase = await fetchFreshQuotesPayloadOnly(tickMarket, false);
        if (state.market !== tickMarket) return;
        if (freshBase && freshBase.generatedAt !== state.baseQuotesData?.generatedAt) {
          state.baseQuotesData = freshBase;
          baseQ = freshBase;
          mergedLiveData = true;
        }
      }

      const workingQ = JSON.parse(JSON.stringify(mergedLiveData ? baseQ : state.quotesData));
      applyCustomWatchlist(workingQ, tickMarket);
      const cnbcUpdated = await applyRealtimeBrowserQuotes(workingQ, {
        fetchBars: state.fastTickCount % 6 === 0,
        marketOverride: tickMarket,
      });
      if (state.market !== tickMarket) return;

      if (cnbcUpdated || mergedLiveData) {
        state.realtimeActive = cnbcUpdated || state.realtimeActive;
        if (!cnbcUpdated && mergedLiveData) {
          workingQ.updatedAtTW = baseQ.updatedAtTW || formatTwFullStr(Date.now());
        }
        state.quotesData = workingQ;
        if (state.cache[tickMarket]) {
          state.cache[tickMarket].baseQuotes = state.baseQuotesData;
          state.cache[tickMarket].quotes = state.quotesData;
          state.cache[tickMarket].realtime = state.realtimeActive;
        }
        applyLiveQuotePatchesToDom(prevIdxPrices, prevStockPrices, prevFutPrices);
        renderCnnFearGreedPill();
        renderCioAdvisory();
        renderHeaderMeta();
      }
    } catch {
      // silent retry on next 8s tick
    } finally {
      state.isFastTicking = false;
      state.secondsLeft = computeLiveMarketStatus().active ? FAST_QUOTE_INTERVAL_SEC : 30;
      updateCountdownLabel();
    }
  }

  async function loadAllData(isManual = false) {
    if (state.isRefreshing) return;
    state.isRefreshing = true;
    elBtnRefresh.disabled = true;
    elRefreshText.textContent = "即時同步中…";

    const curMarket = state.market;
    const prefix = curMarket === "tw" ? "tw_" : "";
    const qFile = `${prefix}quotes.json`;
    const iFile = `${prefix}insights.json`;
    const fFile = `${prefix}flash.json`;

    try {
      const bust = Date.now();
      const jsDelivrBase = `https://cdn.jsdelivr.net/gh/${LIVE_REPO}@${LIVE_BRANCH}/data`;
      if (isManual) {
        await Promise.race([
          fetch(`https://purge.jsdelivr.net/gh/${LIVE_REPO}@${LIVE_BRANCH}/data/${qFile}`, { cache: "no-store" }).catch(
            () => {}
          ),
          new Promise((r) => setTimeout(r, 250)),
        ]);
      }

      const liveBasePromise = resolveLiveRawBaseUrl(isManual);

      const localPromises = Promise.all([
        fetchJsonSafe(`./data/${qFile}?t=${bust}`),
        fetchJsonSafe(`./data/${iFile}?t=${bust}`),
        fetchJsonSafe(`./data/${fFile}?t=${bust}`),
      ]);

      const cdnPromises = Promise.all([
        fetchJsonSafe(`${jsDelivrBase}/${qFile}?t=${bust}`),
        fetchJsonSafe(`${jsDelivrBase}/${iFile}?t=${bust}`),
        fetchJsonSafe(`${jsDelivrBase}/${fFile}?t=${bust}`),
      ]);

      // Always fetch raw.githubusercontent.com for quotes in parallel so stale jsDelivr cache can never block fresh 45s quotes
      const rawQuotesPromise = liveBasePromise.then((liveBase) => {
        const isShaUrl = !liveBase.endsWith(`/${LIVE_BRANCH}/data`);
        const qSuffix = isShaUrl ? "" : `?t=${bust}`;
        return fetchJsonSafe(`${liveBase}/${qFile}${qSuffix}`);
      });

      const [[localQ, localI, localF], [cdnQ, cdnI, cdnF], rawQ] = await Promise.all([
        localPromises,
        cdnPromises,
        rawQuotesPromise,
      ]);

      let liveI = null;
      let liveF = null;
      if (!cdnI || !cdnF) {
        const liveBase = await liveBasePromise;
        const isShaUrl = !liveBase.endsWith(`/${LIVE_BRANCH}/data`);
        const qSuffix = isShaUrl ? "" : `?t=${bust}`;
        [liveI, liveF] = await Promise.all([
          !cdnI ? fetchJsonSafe(`${liveBase}/${iFile}${qSuffix}`) : null,
          !cdnF ? fetchJsonSafe(`${liveBase}/${fFile}${qSuffix}`) : null,
        ]);
      }

      if (state.market !== curMarket) {
        state.pendingMarketReload = true;
        return;
      }

      const mCache = state.cache[curMarket];
      const qCands = [cdnQ, rawQ, localQ, mCache?.baseQuotes].filter(Boolean);
      const prefQCands =
        curMarket === "tw"
          ? qCands.filter((p) => (p.indices || []).some((x) => x.symbol === "^N225"))
          : qCands.filter((p) => (p.indices || []).some((x) => x.symbol === "^NDX"));
      const nextBaseQ = pickFresherPayload(...(prefQCands.length ? prefQCands : qCands));
      const insCands = [cdnI, liveI, localI, mCache?.insights].filter(Boolean);
      const richInsCands = insCands.filter((p) => {
        const iv = p.indexValuations;
        if (!iv || !Object.keys(iv).length) return false;
        return curMarket === "tw"
          ? Boolean(iv["^N225"]?.avg10yPe && iv["^KS11"]?.avg10yPe)
          : Boolean(iv["^NDX"]?.avg10yPe && iv["^GSPC"]?.avg10yPe);
      });
      const richWithFc = richInsCands.filter((p) => Array.isArray(p.marketForecast?.indices) && p.marketForecast.indices.length > 0);
      const fallbackRichIns = insCands.filter((p) => p.indexValuations && Object.keys(p.indexValuations).length > 0);
      const nextI = pickFresherPayload(
        ...(richWithFc.length ? richWithFc : richInsCands.length ? richInsCands : fallbackRichIns.length ? fallbackRichIns : insCands)
      );
      const nextF = pickFresherPayload(cdnF, liveF, localF, mCache?.flash);

      if (nextBaseQ) {
        state.baseQuotesData = nextBaseQ;
        if (state.cache[curMarket]) state.cache[curMarket].baseQuotes = nextBaseQ;
        const workingQ = JSON.parse(JSON.stringify(nextBaseQ));
        applyCustomWatchlist(workingQ, curMarket);
        state.realtimeActive = await applyRealtimeBrowserQuotes(workingQ, {
          fetchBars: true,
          marketOverride: curMarket,
        });
        if (state.market !== curMarket) {
          state.pendingMarketReload = true;
          return;
        }
        state.quotesData = workingQ;
      }
      if (nextI) state.insightsData = nextI;
      if (nextF) state.flashData = nextF;
      syncCustomInsightsIntoState();

      await sanitizeDataTranslations();
      // Guard: user may have switched market during the await; never write this market's
      // payload into the other market's cache / DOM.
      if (state.market !== curMarket) {
        state.pendingMarketReload = true;
        return;
      }

      state.cache[curMarket] = {
        baseQuotes: state.baseQuotesData,
        quotes: state.quotesData,
        insights: state.insightsData,
        flash: state.flashData,
        realtime: state.realtimeActive,
      };

      renderFilterTabsForMarket();
      renderHeaderMeta();
      renderFlashWire();
      renderIndices();
      renderMarketHeadlines();
      renderWatchlist();
      renderCioAdvisory();
      hydrateMissingCustomTickers();
      await hydrateUntranslatedDom();
      state.secondsLeft = computeLiveMarketStatus().active ? FAST_QUOTE_INTERVAL_SEC : 30;
      state.fullSyncSecondsLeft = FULL_SYNC_INTERVAL_SEC;
    } catch (err) {
      console.error("Failed to load watchlist data:", err);
    } finally {
      state.isRefreshing = false;
      if (elBtnRefresh) elBtnRefresh.disabled = false;
      updateCountdownLabel();
      if (isManual && elRefreshText) {
        elRefreshText.textContent = "已更新 ✓";
        setTimeout(updateCountdownLabel, 1200);
      }
      if (state.pendingMarketReload) {
        state.pendingMarketReload = false;
        loadAllData(false);
      }
    }
  }

  function updateCountdownLabel() {
    if (state.isRefreshing) return;
    renderHeaderMeta();
  }

  function startTimers() {
    setInterval(() => {
      if (document.hidden) return;
      state.fullSyncSecondsLeft -= 1;
      if (state.fullSyncSecondsLeft <= 0) {
        state.fullSyncSecondsLeft = FULL_SYNC_INTERVAL_SEC;
        loadAllData(false);
        return;
      }
      if (state.secondsLeft <= 1) {
        runFastQuoteTick();
      } else {
        state.secondsLeft -= 1;
        updateCountdownLabel();
      }
    }, 1000);

    // Instant refresh the moment user returns to this browser tab / unlocks phone
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden && !state.isRefreshing && !state.isFastTicking) {
        runFastQuoteTick();
      }
    });
  }

  // Market switcher buttons
  if (elBtnMarketUs) {
    elBtnMarketUs.addEventListener("click", () => switchMarket("us"));
  }
  if (elBtnMarketTw) {
    elBtnMarketTw.addEventListener("click", () => switchMarket("tw"));
  }
  if (elBtnQuickSwitch) {
    elBtnQuickSwitch.addEventListener("click", () => {
      switchMarket(state.market === "us" ? "tw" : "us");
    });
  }

  // Flash ticker pause & 7x24 drawer controls
  if (elBtnFlashPause) {
    elBtnFlashPause.addEventListener("click", () => {
      state.flashPaused = !state.flashPaused;
      elFlashTrack.classList.toggle("paused", state.flashPaused);
      elBtnFlashPause.textContent = state.flashPaused ? "▶" : "⏸";
      elBtnFlashPause.setAttribute("aria-label", state.flashPaused ? "繼續播放跑馬燈" : "暫停跑馬燈");
    });
  }

  if (elBtnFlashDrawer) {
    elBtnFlashDrawer.addEventListener("click", () => {
      state.flashDrawerOpen = !state.flashDrawerOpen;
      if (elFlashDrawer) elFlashDrawer.hidden = !state.flashDrawerOpen;
      elBtnFlashDrawer.setAttribute("aria-expanded", String(state.flashDrawerOpen));
      elBtnFlashDrawer.classList.toggle("btn-active", state.flashDrawerOpen);
      const cnt = (state.flashData?.items || []).length;
      if (elFlashDrawerBtnText) {
        elFlashDrawerBtnText.textContent = state.flashDrawerOpen
          ? `收合快報 (${cnt})`
          : `快報 (${cnt})`;
      }
    });
  }

  function setIndexDetailsOpen(open) {
    state.indexDetailsOpen = Boolean(open);
    if (elBtnToggleIndexDetails) {
      elBtnToggleIndexDetails.textContent = state.indexDetailsOpen ? "收合詳情" : "展開詳情";
      elBtnToggleIndexDetails.classList.toggle("btn-active", state.indexDetailsOpen);
      elBtnToggleIndexDetails.setAttribute("aria-expanded", String(state.indexDetailsOpen));
    }
    if (elIndicesContainer) {
      elIndicesContainer.querySelectorAll(".index-details-panel").forEach((panel) => {
        panel.hidden = !state.indexDetailsOpen;
      });
    }
    if (state.quotesData?.indices) {
      requestAnimationFrame(() => drawAllIndexCharts(getOrderedIndices(state.quotesData.indices)));
    }
  }

  if (elBtnToggleIndexDetails) {
    elBtnToggleIndexDetails.addEventListener("click", () => {
      setIndexDetailsOpen(!state.indexDetailsOpen);
    });
  }

  if (elIndicesContainer) {
    elIndicesContainer.addEventListener("click", (e) => {
      if (e.target.closest(".index-pe-mini-wrap")) {
        setIndexDetailsOpen(!state.indexDetailsOpen);
      }
    });
  }

  if (elForecastCard) {
    elForecastCard.addEventListener("click", (e) => {
      const toggleBtn = e.target.closest("#btn-toggle-forecast-drawer");
      if (toggleBtn) {
        state.forecastDrawerOpen = !state.forecastDrawerOpen;
        renderMarketForecast();
        return;
      }
      const tabBtn = e.target.closest("[data-fc-tab]");
      if (tabBtn) {
        state.forecastActiveSymbol = tabBtn.dataset.fcTab || "";
        state.forecastDrawerOpen = true;
        renderMarketForecast();
        return;
      }
      const cardBox = e.target.closest("[data-fc-select]");
      if (cardBox && !e.target.closest("button")) {
        const sym = cardBox.dataset.fcSelect || "";
        if (state.forecastDrawerOpen && state.forecastActiveSymbol === sym) {
          state.forecastDrawerOpen = false;
        } else {
          state.forecastActiveSymbol = sym;
          state.forecastDrawerOpen = true;
        }
        renderMarketForecast();
      }
    });
  }

  flashFilterButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      flashFilterButtons.forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      state.flashFilter = btn.dataset.flashFilter || "all";
      renderFlashDrawer();
    });
  });

  // Delegate manage watchlist button (supports both US & TW)
  if (elWatchlistFilterTabs) {
    elWatchlistFilterTabs.addEventListener("click", (e) => {
      if (e.target.closest("#btn-manage-watchlist") || e.target.closest("#btn-manage-tw-watchlist")) {
        openWatchlistModal();
        return;
      }
    });
  }

  // Buy-zone / oversold radar bar interactions (jump to row + toggle desktop notifications)
  if (elBuyZoneAlertBar) {
    elBuyZoneAlertBar.addEventListener("click", async (e) => {
      const notifyBtn = e.target.closest("#btn-toggle-bz-notify");
      if (notifyBtn) {
        if (typeof Notification === "undefined") return;
        if (state.buyZoneNotifyEnabled && Notification.permission === "granted") {
          state.buyZoneNotifyEnabled = false;
          localStorage.setItem(BUYZONE_NOTIFY_KEY, "0");
          renderBuyZoneAlertBar();
          return;
        }
        let perm = Notification.permission;
        if (perm !== "granted") {
          try {
            perm = await Notification.requestPermission();
          } catch {
            perm = "denied";
          }
        }
        state.buyZoneNotifyEnabled = perm === "granted";
        localStorage.setItem(BUYZONE_NOTIFY_KEY, state.buyZoneNotifyEnabled ? "1" : "0");
        renderBuyZoneAlertBar();
        return;
      }

      const jumpBtn = e.target.closest("[data-bz-jump]");
      if (jumpBtn) {
        const sym = jumpBtn.dataset.bzJump;
        if (!sym) return;
        if (state.searchQuery) {
          state.searchQuery = "";
          if (elSearchInput) elSearchInput.value = "";
          renderWatchlist();
        }
        state.expandedSymbols.add(sym);
        renderWatchlist();
        const row = elWatchlistRows?.querySelector(`.moomoo-row[data-symbol="${CSS.escape(sym)}"]`);
        if (row) {
          row.scrollIntoView({ behavior: "smooth", block: "center" });
          row.classList.add("bz-flash-highlight");
          setTimeout(() => row.classList.remove("bz-flash-highlight"), 1800);
        }
      }
    });
  }

  // Unified Custom Watchlist Modal Events (US & TW)
  if (elBtnCloseTwModal) elBtnCloseTwModal.addEventListener("click", closeTwWatchlistModal);
  if (elBtnDoneTwModal) elBtnDoneTwModal.addEventListener("click", closeTwWatchlistModal);
  if (elTwModal) {
    elTwModal.addEventListener("click", (e) => {
      if (e.target === elTwModal) closeTwWatchlistModal();
    });
  }
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && elTwModal && !elTwModal.hidden) {
      closeTwWatchlistModal();
    }
  });

  if (elTwAddForm) {
    elTwAddForm.addEventListener("submit", (e) => {
      e.preventDefault();
      if (elTwSuggestMenu && !elTwSuggestMenu.hidden && state.twSuggestActiveIdx >= 0 && state.twSuggestItems[state.twSuggestActiveIdx]) {
        const rawVal = String(elTwAddInput?.value || "").trim();
        if (!/[\s,，、;；]/.test(rawVal)) {
          const picked = state.twSuggestItems[state.twSuggestActiveIdx];
          const pickedKey = state.market === "tw" ? picked.code : picked.symbol || picked.code;
          hideTwSuggestMenu();
          addTickersByInput(pickedKey);
          return;
        }
      }
      addTickersByInput(elTwAddInput?.value || "");
    });
  }

  if (elTwAddInput) {
    elTwAddInput.addEventListener("input", async () => {
      const q = String(elTwAddInput.value || "").trim();
      if (!q || /[\s,，、;；]/.test(q)) {
        hideTwSuggestMenu();
        return;
      }
      if (state.market === "tw") {
        await ensureTwStockDirectory();
        if (String(elTwAddInput.value || "").trim() !== q) return;
        renderTwSuggestMenu(searchTwStockDirectory(q, 8));
        return;
      }

      // US market: show instant local Chinese alias / builtin matches, then enrich via CNBC symlookup
      const localHits = searchUsLocalDirectory(q, 8);
      renderTwSuggestMenu(localHits);

      if (state.usSuggestTimer) clearTimeout(state.usSuggestTimer);
      if (/^[A-Za-z0-9.^=/-]{1,14}$/.test(q)) {
        const seq = ++state.usSuggestSeq;
        state.usSuggestTimer = setTimeout(async () => {
          const remoteHits = await searchUsRemoteSuggestions(q, 8);
          if (seq !== state.usSuggestSeq || state.market !== "us" || String(elTwAddInput.value || "").trim() !== q) {
            return;
          }
          const merged = [...localHits];
          const seen = new Set(merged.map((x) => x.symbol));
          for (const r of remoteHits) {
            if (!seen.has(r.symbol)) {
              seen.add(r.symbol);
              merged.push(r);
            }
          }
          renderTwSuggestMenu(merged.slice(0, 8));
        }, 160);
      }
    });

    elTwAddInput.addEventListener("keydown", (e) => {
      if (!elTwSuggestMenu || elTwSuggestMenu.hidden || !state.twSuggestItems.length) return;
      if (e.key === "ArrowDown") {
        e.preventDefault();
        state.twSuggestActiveIdx = (state.twSuggestActiveIdx + 1) % state.twSuggestItems.length;
        renderTwSuggestMenu(state.twSuggestItems);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        state.twSuggestActiveIdx = (state.twSuggestActiveIdx - 1 + state.twSuggestItems.length) % state.twSuggestItems.length;
        renderTwSuggestMenu(state.twSuggestItems);
      } else if (e.key === "Escape") {
        e.stopPropagation();
        hideTwSuggestMenu();
      }
    });
  }

  if (elTwSuggestMenu) {
    elTwSuggestMenu.addEventListener("click", (e) => {
      const itemBtn = e.target.closest("[data-suggest-code]");
      if (!itemBtn) return;
      const code = itemBtn.dataset.suggestCode;
      hideTwSuggestMenu();
      addTickersByInput(code);
    });
  }

  if (elTwQuickChips) {
    elTwQuickChips.addEventListener("click", async (e) => {
      const chip = e.target.closest("[data-quick-code]");
      if (!chip) return;
      const isTw = state.market === "tw";
      const code = chip.dataset.quickCode;
      const entries = [...getEffectiveEntries(state.market)];
      const idx = entries.findIndex((x) => (isTw ? x.code : x.symbol) === code);
      if (idx >= 0) {
        const removed = entries.splice(idx, 1)[0];
        saveCustomList(state.market, entries);
        refreshAfterListEdit();
        setTwModalStatus(`已移除 ${removed.code} ${removed.name}`, "");
      } else {
        await addTickersByInput(code);
      }
    });
  }

  function commitInlineRename(idx) {
    const inp = elTwManageList?.querySelector(`[data-edit-input-idx="${idx}"]`);
    const entries = [...getEffectiveEntries(state.market)];
    if (!inp || !entries[idx]) {
      state.twEditingCode = null;
      renderManageModalContent();
      return;
    }
    const nextName = String(inp.value || "").trim();
    if (nextName) {
      entries[idx] = { ...entries[idx], name: nextName };
      saveCustomList(state.market, entries);
      setTwModalStatus(`已修改名稱：${entries[idx].code} → ${nextName} ✓`, "ok");
    }
    state.twEditingCode = null;
    refreshAfterListEdit();
  }

  if (elTwManageList) {
    elTwManageList.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-act]");
      if (!btn) return;
      const isTw = state.market === "tw";
      const act = btn.dataset.act;
      const idx = Number(btn.dataset.idx);
      const entries = [...getEffectiveEntries(state.market)];
      if (!Number.isInteger(idx) || idx < 0 || idx >= entries.length) return;

      if (act === "rename") {
        state.twEditingCode = isTw ? entries[idx].code : entries[idx].symbol;
        renderManageModalContent();
      } else if (act === "save-name") {
        commitInlineRename(idx);
      } else if (act === "up" && idx > 0) {
        [entries[idx - 1], entries[idx]] = [entries[idx], entries[idx - 1]];
        saveCustomList(state.market, entries);
        refreshAfterListEdit();
      } else if (act === "down" && idx < entries.length - 1) {
        [entries[idx], entries[idx + 1]] = [entries[idx + 1], entries[idx]];
        saveCustomList(state.market, entries);
        refreshAfterListEdit();
      } else if (act === "remove") {
        const removed = entries.splice(idx, 1)[0];
        const remKey = isTw ? removed.code : removed.symbol;
        if (state.twEditingCode === remKey) state.twEditingCode = null;
        saveCustomList(state.market, entries);
        refreshAfterListEdit();
        setTwModalStatus(`已移除 ${removed.code} ${removed.name}`, "");
      }
    });

    elTwManageList.addEventListener("keydown", (e) => {
      const inp = e.target.closest(".wl-inline-edit-input");
      if (!inp) return;
      const idx = Number(inp.dataset.editInputIdx);
      if (e.key === "Enter") {
        e.preventDefault();
        commitInlineRename(idx);
      } else if (e.key === "Escape") {
        e.stopPropagation();
        state.twEditingCode = null;
        renderManageModalContent();
      }
    });
  }

  if (elBtnTwResetDefault) {
    elBtnTwResetDefault.addEventListener("click", () => {
      const curMarket = state.market;
      const isTw = curMarket === "tw";
      if (isTw) {
        state.customTwList = null;
        try {
          localStorage.removeItem(TW_CUSTOM_WL_KEY);
        } catch {
          // ignore
        }
      } else {
        state.customUsList = null;
        try {
          localStorage.removeItem(US_CUSTOM_WL_KEY);
        } catch {
          // ignore
        }
      }
      const curLiveBySym = new Map((state.quotesData?.watchlist || []).map((w) => [w.symbol, w]));
      const baseQ = state.cache[curMarket]?.baseQuotes;
      if (baseQ) {
        const restored = JSON.parse(JSON.stringify(baseQ));
        // Preserve fresher live intraday quotes if already fetched in this tab
        restored.watchlist = (restored.watchlist || []).map((w) => {
          const liveW = curLiveBySym.get(w.symbol);
          if (liveW && (liveW.quoteTs || 0) >= (w.quoteTs || 0)) {
            return { ...liveW, name: w.name };
          }
          return w;
        });
        state.quotesData = restored;
        state.cache[curMarket].quotes = restored;
      }
      renderFilterTabsForMarket();
      renderWatchlist();
      renderCioAdvisory();
      renderManageModalContent();
      const cnt = getEffectiveEntries(curMarket).length;
      setTwModalStatus(`已恢復預設 ${cnt} 檔${isTw ? "台股" : "美股"}名單 ✓`, "ok");
    });
  }

  if (elBtnTwCopyCodes) {
    elBtnTwCopyCodes.addEventListener("click", async () => {
      const entries = getEffectiveEntries(state.market);
      const codes = entries.map((e) => (state.market === "tw" ? e.code : e.symbol)).join(", ");
      try {
        await navigator.clipboard.writeText(codes);
        setTwModalStatus(`已複製 ${entries.length} 檔代號至剪貼簿 ✓`, "ok");
      } catch {
        setTwModalStatus(`目前代號：${codes}`, "");
      }
    });
  }

  // Delegate row click to expand/collapse drawer (ignoring direct clicks on news links)
  elWatchlistRows.addEventListener("click", (e) => {
    if (e.target.closest("a")) return;
    const rowEl = e.target.closest(".moomoo-row");
    if (!rowEl) return;
    const sym = rowEl.dataset.symbol;
    if (!sym) return;

    if (state.expandAll) {
      state.expandAll = false;
      elBtnExpandAll.textContent = "展開全部頭條";
      elBtnExpandAll.classList.remove("btn-active");
      const allSyms = (state.quotesData?.watchlist || []).map((x) => x.symbol);
      state.expandedSymbols = new Set(allSyms.filter((s) => s !== sym));
    } else if (state.expandedSymbols.has(sym)) {
      state.expandedSymbols.delete(sym);
    } else {
      state.expandedSymbols.add(sym);
    }
    renderWatchlist();
  });

  elBtnRefresh.addEventListener("click", () => loadAllData(true));

  if (elBtnExpandAll) {
    elBtnExpandAll.addEventListener("click", () => {
      state.expandAll = !state.expandAll;
      state.expandedSymbols.clear();
      elBtnExpandAll.textContent = state.expandAll ? "收合全部頭條" : "展開全部頭條";
      elBtnExpandAll.classList.toggle("btn-active", state.expandAll);
      renderWatchlist();
    });
  }

  elBtnTheme.addEventListener("click", () => {
    applyTheme(state.theme === "dark" ? "light" : "dark");
  });

  elSearchInput.addEventListener("input", (e) => {
    state.searchQuery = e.target.value || "";
    renderWatchlist();
  });

  const colCycleMap = {
    change: ["change-desc", "change-asc", "default"],
    price: ["price-desc", "price-asc", "default"],
    sentiment: ["buy-desc", "sell-desc", "default"],
    symbol: ["symbol-asc", "symbol-desc", "default"],
  };

  function toggleColumnSort(col) {
    const cycle = colCycleMap[col];
    if (!cycle) return;
    const normalizedCur = state.sortBy.startsWith("all-")
      ? state.sortBy.replace("all-", "")
      : state.sortBy;
    const curIdx = cycle.indexOf(normalizedCur);
    state.sortBy = curIdx === -1 ? cycle[0] : cycle[(curIdx + 1) % cycle.length];
    renderWatchlist();
  }

  if (elColHeader) {
    elColHeader.addEventListener("click", (e) => {
      const hdr = e.target.closest("[data-sort-col]");
      if (!hdr) return;
      toggleColumnSort(hdr.dataset.sortCol);
    });

    elColHeader.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" && e.key !== " ") return;
      const hdr = e.target.closest("[data-sort-col]");
      if (!hdr) return;
      e.preventDefault();
      toggleColumnSort(hdr.dataset.sortCol);
    });
  }

  elSortSelect.addEventListener("change", (e) => {
    state.sortBy = e.target.value || "default";
    renderWatchlist();
  });

  let resizeTimer = null;
  window.addEventListener("resize", () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      if (state.quotesData?.indices) drawAllIndexCharts(getOrderedIndices(state.quotesData.indices));
    }, 120);
  });

  applyMarketStaticLabels();
  applyTheme(state.theme);
  loadAllData(false);
  startTimers();
})();
