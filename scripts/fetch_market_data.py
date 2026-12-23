#!/usr/bin/env python3
"""
US Stock Watchlist Data Pipeline
Fetches:
1. Previous/latest completed trading session intraday chart + closing price & % for Dow (^DJI), Nasdaq (^IXIC), S&P 500 (^GSPC)
2. Top US market headlines (concise bullet points + source links, authoritative financial sources prioritized)
3. Live watchlist quotes across all sessions (夜盤 Overnight, 盤前 Pre-Market, 盤中 Regular, 盤後 After-Hours)
4. Per-stock 6-hour key headlines (updated every 6h + 10 mins before US market open)
5. Per-stock 6-hour netizen sentiment index (想買 % green vs 想賣 % red)
6. Dynamic CIO (Chief Investment Officer) Top-6 watchlist tactical advisory
"""

from __future__ import annotations

import argparse
import concurrent.futures
import datetime as dt
import email.utils
import html
import http.cookiejar
import json
import math
import re
import statistics
import sys
import threading
import time
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from pathlib import Path
from zoneinfo import ZoneInfo

try:
    from market_forecast import build_market_forecasts, load_tz as _load_tz
except ImportError:
    from scripts.market_forecast import build_market_forecasts, load_tz as _load_tz


NY_TZ = _load_tz("America/New_York", -5)
TW_TZ = _load_tz("Asia/Taipei", 8)
UTC_TZ = dt.timezone.utc

USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
)

INDICES = [
    {
        "symbol": "^GSPC",
        "displaySymbol": "SPX",
        "name": "標普 500 指數",
        "enName": "S&P 500 (SPX)",
        "futuresSymbol": "ES=F",
        "futuresCnbc": "@SP.1",
        "futuresName": "小標普",
        "futuresCode": "ES",
    },
    {
        "symbol": "^NDX",
        "displaySymbol": "NDX",
        "name": "納斯達克 100 指數",
        "enName": "Nasdaq-100 (NDX)",
        "futuresSymbol": "NQ=F",
        "futuresCnbc": "@ND.1",
        "futuresName": "小那指",
        "futuresCode": "NQ",
    },
    {
        "symbol": "^DJI",
        "displaySymbol": "DJI",
        "name": "道瓊工業指數",
        "enName": "Dow Jones (DJI)",
        "futuresSymbol": "YM=F",
        "futuresCnbc": "@DJ.1",
        "futuresName": "小道瓊",
        "futuresCode": "YM",
    },
]

# Unified US Watchlist (21 tickers, no separate personal holdings section)
WATCHLIST = [
    # === 科技巨頭 (5) ===
    {
        "symbol": "GOOG",
        "displaySymbol": "GOOG",
        "name": "Alphabet (Google)",
        "enName": "ALPHABET INC-CL C",
        "category": "tech",
        "isHolding": False,
        "holdingBadge": "",
        "twQuery": '"Google" OR "Alphabet" OR "GOOG"',
        "enQuery": '"GOOG" OR "Alphabet" OR "Google stock"',
        "mustMatch": ["goog", "google", "alphabet", "gemini", "waymo", "youtube", "tpu"],
        "pttKey": "GOOG",
    },
    {
        "symbol": "MSFT",
        "displaySymbol": "MSFT",
        "name": "微軟",
        "enName": "MICROSOFT CORP",
        "category": "tech",
        "isHolding": False,
        "holdingBadge": "",
        "twQuery": '"微軟" OR "Microsoft" OR "MSFT"',
        "enQuery": '"Microsoft" OR "MSFT"',
        "mustMatch": ["微軟", "microsoft", "msft", "azure", "copilot", "openai"],
        "pttKey": "微軟",
    },
    {
        "symbol": "META",
        "displaySymbol": "META",
        "name": "Meta 平台",
        "enName": "META PLATFORMS INC-CLASS A",
        "category": "tech",
        "isHolding": False,
        "holdingBadge": "",
        "twQuery": '"Meta" 美股 OR "祖克柏"',
        "enQuery": '"Meta Platforms" OR "META stock"',
        "mustMatch": ["meta", "祖克柏", "zuckerberg", "llama", "instagram", "threads"],
        "pttKey": "META",
    },
    {
        "symbol": "TSLA",
        "displaySymbol": "TSLA",
        "name": "特斯拉",
        "enName": "TESLA INC",
        "category": "tech",
        "isHolding": False,
        "holdingBadge": "",
        "twQuery": '"特斯拉" OR "TSLA"',
        "enQuery": '"Tesla" OR "TSLA"',
        "mustMatch": ["特斯拉", "tesla", "tsla", "cybercab", "robotaxi", "optimus", "fsd"],
        "pttKey": "特斯拉",
    },
    {
        "symbol": "SPCX",
        "displaySymbol": "SPCX",
        "name": "太空探索技術 (SpaceX)",
        "enName": "SPACE EXPLORATION TECHN-CL A",
        "category": "tech",
        "isHolding": False,
        "holdingBadge": "",
        "twQuery": '"SpaceX" OR "SPCX" OR "星艦"',
        "enQuery": '"SPCX" OR "SpaceX" OR "Starlink"',
        "mustMatch": ["spacex", "spcx", "starship", "starlink", "星艦", "星鏈", "太空探索"],
        "pttKey": "SpaceX",
    },

    # === 半導體 (7) ===
    {
        "symbol": "TSM",
        "displaySymbol": "TSM",
        "name": "台積電 ADR",
        "enName": "TAIWAN SEMICONDUCTOR-SP ADR",
        "category": "semi",
        "isHolding": False,
        "holdingBadge": "",
        "twQuery": '"台積電ADR" OR "台積電" 美股',
        "enQuery": '"TSMC" OR "TSM stock" OR "Taiwan Semiconductor"',
        "mustMatch": ["台積電", "台積", "tsmc", "tsm", "cowos", "魏哲家"],
        "pttKey": "台積",
    },
    {
        "symbol": "NVDA",
        "displaySymbol": "NVDA",
        "name": "輝達",
        "enName": "NVIDIA CORP",
        "category": "semi",
        "isHolding": False,
        "holdingBadge": "",
        "twQuery": '"輝達" OR "NVDA"',
        "enQuery": '"Nvidia" OR "NVDA"',
        "mustMatch": ["輝達", "nvidia", "nvda", "blackwell", "rubin", "kress", "柯蕾絲", "克雷斯"],
        "pttKey": "輝達",
    },
    {
        "symbol": "AVGO",
        "displaySymbol": "AVGO",
        "name": "博通",
        "enName": "BROADCOM INC",
        "category": "semi",
        "isHolding": False,
        "holdingBadge": "",
        "twQuery": '"博通" OR "Broadcom" OR "AVGO"',
        "enQuery": '"Broadcom" OR "AVGO"',
        "mustMatch": ["博通", "broadcom", "avgo", "asic", "陳福陽"],
        "pttKey": "博通",
    },
    {
        "symbol": "AMD",
        "displaySymbol": "AMD",
        "name": "超微半導體 (AMD)",
        "enName": "ADVANCED MICRO DEVICES",
        "category": "semi",
        "isHolding": False,
        "holdingBadge": "",
        "twQuery": '"AMD" OR "蘇姿丰" OR ("超微" -美超微)',
        "enQuery": '"AMD" OR "Advanced Micro Devices"',
        "mustMatch": ["超微", "amd", "蘇姿丰", "mi3", "mi4", "ryzen", "epyc"],
        "excludeKeywords": ["美超微", "梁見後", "smci", "supermicro", "super micro"],
        "pttKey": "AMD",
    },
    {
        "symbol": "MU",
        "displaySymbol": "MU",
        "name": "美光科技",
        "enName": "MICRON TECHNOLOGY INC",
        "category": "semi",
        "isHolding": False,
        "holdingBadge": "",
        "twQuery": '"美光" OR "Micron"',
        "enQuery": '"Micron" OR "MU stock"',
        "mustMatch": ["美光", "micron", "hbm", "dram", "記憶體", "mu "],
        "pttKey": "美光",
    },
    {
        "symbol": "INTC",
        "displaySymbol": "INTC",
        "name": "英特爾",
        "enName": "INTEL CORP",
        "category": "semi",
        "isHolding": False,
        "holdingBadge": "",
        "twQuery": '"英特爾" OR "Intel" OR "INTC"',
        "enQuery": '"Intel" OR "INTC"',
        "mustMatch": ["英特爾", "intel", "intc", "18a", "晶圓代工"],
        "pttKey": "INTC",
    },
    {
        "symbol": "SOXL",
        "displaySymbol": "SOXL",
        "name": "Direxion 半導體3倍做多",
        "enName": "DIREXION DAILY SEMI BULL 3X",
        "category": "semi",
        "isHolding": False,
        "holdingBadge": "",
        "twQuery": '"SOXL" OR "費城半導體" OR "費半"',
        "enQuery": '"SOXL" OR "semiconductor ETF" OR "PHLX Semiconductor"',
        "mustMatch": ["soxl", "費半", "費城半導體", "半導體", "semiconductor", "chip"],
        "pttKey": "SOXL",
    },

    # === ETF / 期貨 / 波動率 (9) ===
    {
        "symbol": "VOO",
        "displaySymbol": "VOO",
        "name": "Vanguard 標普500 ETF",
        "enName": "VANGUARD S&P 500 ETF",
        "category": "macro",
        "isHolding": False,
        "holdingBadge": "",
        "twQuery": '"VOO" OR "標普500" OR "S&P 500"',
        "enQuery": '"VOO" OR "S&P 500"',
        "mustMatch": ["voo", "標普", "s&p 500", "s&p500", "sp500", "vanguard"],
        "pttKey": "VOO",
    },
    {
        "symbol": "QQQ",
        "displaySymbol": "QQQ",
        "name": "Invesco 納指100 ETF",
        "enName": "INVESCO QQQ TRUST SERIES 1",
        "category": "macro",
        "isHolding": False,
        "holdingBadge": "",
        "twQuery": '"QQQ" OR "那斯達克" OR "納斯達克"',
        "enQuery": '"QQQ" OR "Nasdaq 100" OR "Nasdaq"',
        "mustMatch": ["qqq", "那斯達克", "納斯達克", "那指", "納指", "nasdaq", "科技股"],
        "pttKey": "QQQ",
    },
    {
        "symbol": "VT",
        "displaySymbol": "VT",
        "name": "Vanguard 全世界股票 ETF",
        "enName": "VANGUARD TOTAL WORLD STOCK ETF",
        "category": "macro",
        "isHolding": False,
        "holdingBadge": "",
        "twQuery": '"VT" ETF OR "全球股市" OR "全世界股票"',
        "enQuery": '"VT ETF" OR "Vanguard Total World" OR "global stocks"',
        "mustMatch": ["vt ", "vanguard", "全球股市", "全世界", "global stocks", "world stock", "msci"],
        "pttKey": "VT",
    },
    {
        "symbol": "XLV",
        "displaySymbol": "XLV",
        "name": "SPDR 醫療保健龍頭 ETF",
        "enName": "HEALTH CARE SELECT SECTOR SPDR",
        "category": "macro",
        "isHolding": False,
        "holdingBadge": "",
        "twQuery": '"XLV" OR "醫療股" 美股 OR "禮來" 醫療',
        "enQuery": '"XLV ETF" OR "health care stocks" OR "Eli Lilly" OR "pharma stocks"',
        "mustMatch": ["xlv", "醫療", "藥廠", "生技", "禮來", "health care", "healthcare", "pharma", "lilly", "fda"],
        "pttKey": "醫療",
    },
    {
        "symbol": "IHI",
        "displaySymbol": "IHI",
        "name": "iShares 醫療器材／手術機器人 ETF",
        "enName": "ISHARES U.S. MEDICAL DEVICES ETF",
        "category": "macro",
        "isHolding": False,
        "holdingBadge": "",
        "twQuery": '"IHI" ETF OR "醫療器材" 美股 OR "直覺外科"',
        "enQuery": '"IHI ETF" OR "medical device stocks" OR "Intuitive Surgical" OR "medtech"',
        "mustMatch": ["ihi", "醫材", "醫療器材", "直覺外科", "達文西", "手術機器人", "medical device", "medtech", "intuitive surgical", "isrg", "abbott", "boston scientific"],
        "pttKey": "醫材",
    },
    {
        "symbol": "GRID",
        "displaySymbol": "GRID",
        "name": "First Trust 智慧電網基建 ETF",
        "enName": "FIRST TRUST SMART GRID INFRA ETF",
        "category": "macro",
        "isHolding": False,
        "holdingBadge": "",
        "twQuery": '"GRID" ETF OR "AI電力" OR "美國電網" OR "資料中心" 電力',
        "enQuery": '"GRID ETF" OR "power grid" AI OR "data center" electricity OR "grid infrastructure"',
        "mustMatch": ["grid", "電網", "電力", "變壓器", "核電", "資料中心", "power grid", "electric", "utility", "utilities", "eaton", "schneider", "abb"],
        "pttKey": "電力",
    },
    {
        "symbol": "BOTZ",
        "displaySymbol": "BOTZ",
        "name": "Global X 機器人與物理AI ETF",
        "enName": "GLOBAL X ROBOTICS & AI ETF",
        "category": "macro",
        "isHolding": False,
        "holdingBadge": "",
        "twQuery": '"BOTZ" OR "人形機器人" 美股 OR "物理AI"',
        "enQuery": '"BOTZ ETF" OR "robotics stocks" OR "humanoid robots" OR "physical AI"',
        "mustMatch": ["botz", "機器人", "自動化", "物理ai", "robotics", "robot", "humanoid", "automation", "fanuc", "keyence"],
        "pttKey": "機器人",
    },
    {
        "symbol": "SMH",
        "displaySymbol": "SMH",
        "name": "VanEck 半導體龍頭 ETF",
        "enName": "VANECK SEMICONDUCTOR ETF",
        "category": "semi",
        "isHolding": False,
        "holdingBadge": "",
        "twQuery": '"SMH" ETF OR "半導體ETF" OR "費城半導體"',
        "enQuery": '"SMH ETF" OR "VanEck Semiconductor" OR "semiconductor stocks"',
        "mustMatch": ["smh", "半導體", "晶片", "費半", "semiconductor", "chip", "nvidia", "tsmc", "asml"],
        "pttKey": "半導體",
    },
    {
        "symbol": "TQQQ",
        "displaySymbol": "TQQQ",
        "name": "ProShares 納指3倍做多",
        "enName": "PROSHARES ULTRAPRO QQQ",
        "category": "macro",
        "isHolding": False,
        "holdingBadge": "",
        "twQuery": '"TQQQ" OR "那斯達克" 槓桿 OR "那指"',
        "enQuery": '"TQQQ" OR "ProShares UltraPro QQQ"',
        "mustMatch": ["tqqq", "那斯達克", "納斯達克", "那指", "納指", "qqq", "nasdaq"],
        "pttKey": "TQQQ",
    },
    {
        "symbol": "BOXX",
        "displaySymbol": "BOXX",
        "name": "Alpha Architect 箱型套利現金池",
        "enName": "ALPHA ARCHITECT 1-3M BOX ETF",
        "category": "macro",
        "isHolding": False,
        "holdingBadge": "",
        "twQuery": '"美債殖利率" OR "聯準會" 利率 OR "短債"',
        "enQuery": '"BOXX ETF" OR "Treasury bills" yield OR "Fed rate"',
        "mustMatch": ["boxx", "美債", "短債", "殖利率", "聯準會", "treasury", "fed", "yield"],
        "pttKey": "美債",
    },
    {
        "symbol": "IAU",
        "displaySymbol": "IAU",
        "name": "iShares 黃金信託 ETF",
        "enName": "ISHARES GOLD TRUST",
        "category": "macro",
        "isHolding": False,
        "holdingBadge": "",
        "twQuery": '"國際金價" OR "黃金價格" OR "現貨黃金"',
        "enQuery": '"Gold price" OR "IAU ETF" OR "gold futures"',
        "mustMatch": ["金價", "黃金", "gold", "iau", "盎司"],
        "pttKey": "黃金",
    },
    {
        "symbol": "IBIT",
        "displaySymbol": "IBIT",
        "name": "iShares 比特幣信託 ETF",
        "enName": "ISHARES BITCOIN TRUST ETF",
        "category": "macro",
        "isHolding": False,
        "holdingBadge": "",
        "twQuery": '"比特幣" OR "IBIT"',
        "enQuery": '"IBIT" OR "Bitcoin ETF" OR "Bitcoin"',
        "mustMatch": ["比特幣", "bitcoin", "btc", "ibit", "加密貨幣"],
        "pttKey": "比特幣",
    },
    {
        "symbol": "CL=F",
        "displaySymbol": "CL @NYMEX",
        "name": "NYMEX WTI 輕原油期貨",
        "enName": "WTI CRUDE OIL FUTURES (NYMEX)",
        "category": "macro",
        "isHolding": False,
        "holdingBadge": "",
        "twQuery": '"國際油價" OR "紐約原油" OR "WTI原油" OR "西德州原油"',
        "enQuery": '"WTI crude" OR "crude oil" OR "oil prices"',
        "mustMatch": ["油價", "原油", "wti", "西德州", "布蘭特", "opec", "crude", "oil"],
        "pttKey": "油價",
    },
    {
        "symbol": "UCO",
        "displaySymbol": "UCO",
        "name": "ProShares 兩倍做多原油",
        "enName": "PROSHARES ULTRA BLOOMBERG CRUDE",
        "category": "macro",
        "isHolding": False,
        "holdingBadge": "",
        "twQuery": '"原油" OR "國際油價" OR "WTI"',
        "enQuery": '"UCO ETF" OR "Bloomberg Crude Oil" OR "crude oil ETF"',
        "mustMatch": ["uco ", "uco)", "原油", "油價", "wti", "brent", "crude", "oil", "opec"],
        "pttKey": "原油",
    },
    {
        "symbol": "^VIX",
        "displaySymbol": "VIX",
        "name": "CBOE 波動率恐慌指數",
        "enName": "CBOE VOLATILITY INDEX",
        "category": "macro",
        "isHolding": False,
        "holdingBadge": "",
        "twQuery": '"VIX" OR "恐慌指數"',
        "enQuery": '"VIX" OR "volatility index" market',
        "mustMatch": ["vix", "恐慌指數", "波動率", "volatility", "避險", "美股"],
        "pttKey": "VIX",
    },
]

TABLOID_BLACKLIST = [
    "炎亞綸", "男友", "女友", "女星", "男星", "藝人", "娛樂", "星座", "生肖", "命理", "風水", "減肥", "糖尿病", "八點檔",
    "股市爆料同學會", "爆料同學會", "[free-tv]", "ncaa", "college football", "live stream",
    "stock price, news, quote", "quote & history", " by tk ", "#導購推薦", "本影片講述了",
]

TIER1_SOURCES = {
    "鉅亨網", "經濟日報", "工商時報", "Yahoo股市", "Yahoo奇摩股市", "Yahoo 財經", "自由財經",
    "中央社", "MoneyDJ理財網", "財訊", "聯合新聞網", "科技新報", "商周", "今周刊",
    "Reuters", "Bloomberg", "CNBC", "WSJ", "The Wall Street Journal", "MarketWatch", "Barron's", "Yahoo Finance",
}
BLOG_SOURCES = {"CMoney", "CMoney投資網誌", "股市爆料同學會", "鉅亨號", "方格子", "Vocus", "Facebook", "Threads"}

BULL_WORDS = [
    "大漲", "飆漲", "飆升", "強彈", "反彈", "走高", "收紅", "創高", "新高", "買進", "加碼",
    "上調", "調升", "優於預期", "超預期", "利多", "看多", "看好", "抄底", "護盤", "突圍",
    "大勝", "暴增", "強勁", "成長", "獲利增", "領漲", "回升", "買盤", "搶進", "大買", "漲逾",
    "surge", "soar", "rally", "jump", "gain", "climb", "beat", "upgrade", "buy",
    "bull", "bullish", "outperform", "strong", "record", "breakout", "rebound", "boost", "upbeat",
]

BEAR_WORDS = [
    "大跌", "暴跌", "重挫", "慘崩", "崩跌", "走低", "收黑", "破底", "新低", "賣出", "減碼",
    "下調", "下修", "不如預期", "遜於預期", "利空", "看空", "看淡", "拋售", "砍價", "辭職",
    "撤換", "罷免", "醜聞", "調查", "訴訟", "裁員", "警告", "重摔", "拖累", "殺盤", "下臺", "跌沒停", "跌超", "失守",
    "plunge", "tumble", "drop", "fall", "slide", "sink", "crash", "slump", "miss",
    "downgrade", "sell", "bear", "bearish", "underperform", "weak", "oust", "resign", "probe", "lawsuit", "cut",
]

SIMPLIFIED_HINTS = set("收盘涨跌们这为发经现电业动盘后个标纳达伟积体导银")


class YahooClient:
    def __init__(self) -> None:
        self.cj = http.cookiejar.CookieJar()
        self.opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(self.cj))
        self.opener.addheaders = [("User-Agent", USER_AGENT), ("Accept", "application/json,*/*")]
        self.crumb = ""
        self._init_crumb()

    def _init_crumb(self) -> None:
        try:
            self.opener.open("https://fc.yahoo.com", timeout=6)
        except Exception:
            pass
        for host in ("query2.finance.yahoo.com", "query1.finance.yahoo.com"):
            try:
                resp = self.opener.open(f"https://{host}/v1/test/getcrumb", timeout=8)
                crumb_val = resp.read().decode("utf-8").strip()
                if crumb_val:
                    self.crumb = crumb_val
                    break
            except Exception as exc:
                print(f"[warn] crumb init ({host}) failed: {exc}", file=sys.stderr)

    def get_quotes(self, symbols: list[str]) -> dict[str, dict]:
        if not self.crumb:
            return {}
        sym_str = urllib.parse.quote(",".join(symbols), safe=",")
        crumb_q = urllib.parse.quote(self.crumb)
        for host in ("query2.finance.yahoo.com", "query1.finance.yahoo.com"):
            url = (
                f"https://{host}/v7/finance/quote"
                f"?symbols={sym_str}&overnightPrice=true&crumb={crumb_q}"
            )
            try:
                raw = self.opener.open(url, timeout=12).read().decode("utf-8")
                items = json.loads(raw).get("quoteResponse", {}).get("result", [])
                if items:
                    return {it["symbol"]: it for it in items if "symbol" in it}
            except Exception as exc:
                print(f"[warn] get_quotes ({host}) failed: {exc}", file=sys.stderr)
        return {}

    def get_chart(self, symbol: str, interval: str = "5m", range_str: str = "2d", prepost: bool = True) -> dict:
        sym_q = urllib.parse.quote(symbol)
        pp = "true" if prepost else "false"
        url = f"https://query1.finance.yahoo.com/v8/finance/chart/{sym_q}?interval={interval}&range={range_str}&includePrePost={pp}"
        req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
        try:
            raw = urllib.request.urlopen(req, timeout=10).read().decode("utf-8")
            res = json.loads(raw).get("chart", {}).get("result")
            return res[0] if res else {}
        except Exception as exc:
            print(f"[warn] get_chart({symbol}) failed: {exc}", file=sys.stderr)
            return {}

    def get_option_call_ratio(self, symbol: str) -> tuple[float | None, int]:
        if symbol in ("CL=F", "BOXX") or not self.crumb:
            return None, 0
        sym_q = urllib.parse.quote(symbol)
        crumb_q = urllib.parse.quote(self.crumb)
        url = f"https://query2.finance.yahoo.com/v7/finance/options/{sym_q}?crumb={crumb_q}"
        try:
            raw = self.opener.open(url, timeout=8).read().decode("utf-8")
            res = json.loads(raw).get("optionChain", {}).get("result", [])
            if not res or not res[0].get("options"):
                return None, 0
            opt0 = res[0]["options"][0]
            call_vol = sum((c.get("volume") or 0) for c in opt0.get("calls", []))
            put_vol = sum((p.get("volume") or 0) for p in opt0.get("puts", []))
            total = call_vol + put_vol
            if total < 50:
                return None, total
            return call_vol / total, total
        except Exception:
            return None, 0

    def get_quote_summary(self, symbol: str) -> dict:
        if not self.crumb or symbol in (
            "^VIX", "CL=F", "BOXX", "VOO", "QQQ", "TQQQ", "SOXL", "IAU", "IBIT", "UCO",
            "0050.TW", "006208.TW", "0052.TW", "00878.TW",
        ):
            return {}
        sym_q = urllib.parse.quote(symbol)
        crumb_q = urllib.parse.quote(self.crumb)
        url = (
            f"https://query2.finance.yahoo.com/v10/finance/quoteSummary/{sym_q}"
            f"?modules=financialData,summaryDetail&crumb={crumb_q}"
        )
        try:
            raw = self.opener.open(url, timeout=7).read().decode("utf-8")
            res = (json.loads(raw).get("quoteSummary", {}).get("result") or [{}])[0]
            fd = res.get("financialData") or {}
            sd = res.get("summaryDetail") or {}

            def _raw(obj: dict, key: str) -> float | None:
                v = (obj.get(key) or {}).get("raw")
                try:
                    return float(v) if v is not None else None
                except (TypeError, ValueError):
                    return None

            return {
                "targetMean": _raw(fd, "targetMeanPrice"),
                "targetLow": _raw(fd, "targetLowPrice"),
                "targetHigh": _raw(fd, "targetHighPrice"),
                "recommendationMean": _raw(fd, "recommendationMean"),
                "recommendationKey": str(fd.get("recommendationKey") or ""),
                "forwardPE": _raw(sd, "forwardPE"),
                "trailingPE": _raw(sd, "trailingPE"),
            }
        except Exception:
            return {}


def classify_et_session(ts: int) -> str:
    dt_et = dt.datetime.fromtimestamp(ts, NY_TZ)
    hm = dt_et.hour * 60 + dt_et.minute
    if 9 * 60 + 30 <= hm < 16 * 60:
        return "盤中"
    if 16 * 60 <= hm < 20 * 60:
        return "盤後"
    if 4 * 60 <= hm < 9 * 60 + 30:
        return "盤前"
    return "夜盤"


def get_market_session_overview() -> dict:
    now_et = dt.datetime.now(NY_TZ)
    wd = now_et.weekday()
    hm = now_et.hour * 60 + now_et.minute

    if wd == 5:
        status, code = "週末休市（顯示最新盤後報價）", "WEEKEND"
    elif wd == 6:
        if hm >= 20 * 60:
            status, code = "美股夜盤交易中 (Overnight)", "OVERNIGHT"
        else:
            status, code = "週末休市（週日 20:00 ET 夜盤開盤）", "WEEKEND"
    else:
        if hm < 4 * 60:
            status, code = "美股夜盤交易中 (Overnight)", "OVERNIGHT"
        elif hm < 9 * 60 + 30:
            status, code = "美股盤前交易中 (Pre-Market)", "PRE"
        elif hm < 16 * 60:
            status, code = "美股正規盤交易中 (Regular)", "REGULAR"
        elif hm < 20 * 60:
            status, code = "美股盤後交易中 (After-Hours)", "POST"
        else:
            if wd == 4:
                status, code = "美股週末休市（顯示週五盤後最新價）", "WEEKEND"
            else:
                status, code = "美股夜盤交易中 (Overnight)", "OVERNIGHT"

    return {
        "statusText": status,
        "sessionCode": code,
        "etTime": now_et.strftime("%Y-%m-%d %H:%M ET"),
        "twTime": dt.datetime.now(TW_TZ).strftime("%Y-%m-%d %H:%M 台灣時間"),
    }


def get_us_futures_session_status() -> tuple[str, bool]:
    """CME Equity Index Futures (YM/NQ/ES): Sun 18:00 ET - Fri 17:00 ET, daily break 17:00-18:00 ET."""
    now_et = dt.datetime.now(NY_TZ)
    wd = now_et.weekday()  # Mon=0 .. Sun=6
    hm = now_et.hour * 60 + now_et.minute
    if wd == 5:
        return "期貨休市", False
    if wd == 6 and hm < 18 * 60:
        return "期貨休市", False
    if wd == 4 and hm >= 17 * 60:
        return "期貨休市", False
    if 17 * 60 <= hm < 18 * 60:
        return "期貨休市", False
    if wd < 5 and 9 * 60 + 30 <= hm < 16 * 60:
        return "期貨盤中", True
    if wd < 5 and 4 * 60 <= hm < 9 * 60 + 30:
        return "期貨盤前", True
    if wd < 5 and 16 * 60 <= hm < 17 * 60:
        return "期貨盤後", True
    return "期貨夜盤", True


def _resolve_cnbc_prev_close(
    reg_p: float,
    cnbc_prev: float | None,
    cnbc_chg: float | None,
    fallback_prev: float | None,
    is_live: bool,
) -> float:
    """Resolve true prior-session close, recovering from CNBC after-midnight rollover
    (where CNBC resets previous_day_closing == last while preserving true change) and pre-open UNCH."""
    if (
        cnbc_prev is not None
        and abs(reg_p - cnbc_prev) < 1e-6
        and cnbc_chg is not None
        and abs(cnbc_chg) > 1e-6
    ):
        recovered = reg_p - cnbc_chg
        if recovered > 0:
            return recovered
    if (
        (not is_live)
        and cnbc_prev is not None
        and abs(reg_p - cnbc_prev) < 1e-6
        and fallback_prev is not None
        and fallback_prev > 0
        and abs(reg_p - fallback_prev) > 1e-4
    ):
        return float(fallback_prev)
    if cnbc_prev is not None and cnbc_prev > 0:
        return float(cnbc_prev)
    if fallback_prev is not None and fallback_prev > 0:
        return float(fallback_prev)
    return float(reg_p)


def build_index_futures_obj(
    idx_cfg: dict,
    q_map: dict[str, dict],
    cnbc_map: dict[str, dict] | None = None,
) -> dict | None:
    f_sym = idx_cfg.get("futuresSymbol")
    f_cnbc = str(idx_cfg.get("futuresCnbc") or "").upper()
    if not f_sym:
        return None
    cq = (cnbc_map or {}).get(f_cnbc, {})
    q = q_map.get(f_sym, {})

    cnbc_last = _parse_cnbc_float(cq.get("last"))
    cnbc_prev = _parse_cnbc_float(cq.get("previous_day_closing"))
    cnbc_chg = _parse_cnbc_float(cq.get("change"))
    cnbc_pct = _parse_cnbc_float(cq.get("change_pct"))
    cnbc_hi = _parse_cnbc_float(cq.get("high"))
    cnbc_lo = _parse_cnbc_float(cq.get("low"))

    price = cnbc_last if (cnbc_last is not None and cnbc_last > 0) else (
        float(q["regularMarketPrice"]) if q.get("regularMarketPrice") else None
    )
    if price is None or price <= 0:
        return None

    sess_label, fut_live = get_us_futures_session_status()
    fallback_prev = float(q["regularMarketPreviousClose"]) if q.get("regularMarketPreviousClose") else None
    prev_c = _resolve_cnbc_prev_close(price, cnbc_prev, cnbc_chg, fallback_prev, fut_live)
    chg = cnbc_chg if (cnbc_last is not None and cnbc_chg is not None) else (price - prev_c)
    chg_pct = cnbc_pct if (cnbc_last is not None and cnbc_pct is not None) else ((chg / prev_c * 100.0) if prev_c else 0.0)
    hi_v = cnbc_hi if (cnbc_hi is not None and cnbc_hi > 0) else (float(q["regularMarketDayHigh"]) if q.get("regularMarketDayHigh") else price)
    lo_v = cnbc_lo if (cnbc_lo is not None and cnbc_lo > 0) else (float(q["regularMarketDayLow"]) if q.get("regularMarketDayLow") else price)

    q_ts = 0
    if cq.get("last_time"):
        try:
            q_ts = int(dt.datetime.fromisoformat(str(cq["last_time"]).replace("Z", "+00:00")).timestamp())
        except Exception:
            q_ts = 0
    if q_ts <= 0:
        q_ts = int(q.get("regularMarketTime") or time.time())

    last_et = dt.datetime.fromtimestamp(q_ts, NY_TZ).strftime("%H:%M") if q_ts else ""

    # Determine active CME quarterly front-month equity index contract (Mar/Jun/Sep/Dec; rolls ~8 days before 3rd Friday)
    now_d = dt.datetime.now(NY_TZ).date()
    m_names = {3: "Mar", 6: "Jun", 9: "Sep", 12: "Dec"}
    contract_label = ""
    for yr in (now_d.year, now_d.year + 1):
        for qm in (3, 6, 9, 12):
            first_d = dt.date(yr, qm, 1)
            first_fri = 1 + ((4 - first_d.weekday()) % 7)
            third_fri = dt.date(yr, qm, first_fri + 14)
            roll_date = third_fri - dt.timedelta(days=8)
            if now_d < roll_date:
                contract_label = f"{m_names[qm]}'{str(yr)[-2:]}"
                break
        if contract_label:
            break

    return {
        "symbol": f_sym,
        "cnbcSymbol": f_cnbc,
        "code": idx_cfg.get("futuresCode", f_sym),
        "contract": contract_label,
        "name": idx_cfg.get("futuresName", f_sym),
        "price": round(price, 2),
        "prevClose": round(prev_c, 2),
        "change": round(chg, 2),
        "changePct": round(chg_pct, 2),
        "high": round(max(hi_v, price), 2),
        "low": round(min(lo_v, price), 2),
        "isUp": chg >= 0,
        "isLive": fut_live,
        "sessionLabel": sess_label,
        "lastTimeET": last_et,
        "quoteTs": int(q_ts),
    }


def build_index_data(
    yc: YahooClient,
    idx_cfg: dict,
    q_map: dict[str, dict],
    cnbc_map: dict[str, dict] | None = None,
) -> dict:
    sym = idx_cfg["symbol"]
    chart = yc.get_chart(sym, interval="5m", range_str="5d", prepost=False)
    q = q_map.get(sym, {})

    timestamps = chart.get("timestamp") or []
    quote_ind = (chart.get("indicators", {}).get("quote") or [{}])[0]
    closes = quote_ind.get("close") or []
    highs = quote_ind.get("high") or []
    lows = quote_ind.get("low") or []

    by_date: dict[str, list[tuple[int, float, float, float]]] = {}
    for i, ts in enumerate(timestamps):
        c = closes[i] if i < len(closes) else None
        if c is None:
            continue
        h = highs[i] if i < len(highs) and highs[i] is not None else c
        l = lows[i] if i < len(lows) and lows[i] is not None else c
        d_et = dt.datetime.fromtimestamp(ts, NY_TZ)
        if d_et.weekday() >= 5:
            continue
        hm = d_et.hour * 60 + d_et.minute
        if 9 * 60 + 30 <= hm <= 16 * 60 + 5:
            d_key = d_et.strftime("%Y-%m-%d")
            by_date.setdefault(d_key, []).append((ts, float(c), float(h), float(l)))

    sorted_dates = sorted(by_date.keys())
    now_et = dt.datetime.now(NY_TZ)
    today_key = now_et.strftime("%Y-%m-%d")
    hm_now = now_et.hour * 60 + now_et.minute

    target_date = sorted_dates[-1] if sorted_dates else today_key
    if not by_date.get(target_date) and len(sorted_dates) >= 2:
        target_date = sorted_dates[-2]

    bars = by_date.get(target_date, [])
    target_idx = sorted_dates.index(target_date) if target_date in sorted_dates else -1
    prev_bars = by_date[sorted_dates[target_idx - 1]] if target_idx > 0 else []

    q_reg_time = int(q.get("regularMarketTime") or 0)
    q_reg_date = dt.datetime.fromtimestamp(q_reg_time, NY_TZ).strftime("%Y-%m-%d") if q_reg_time else ""
    market_state = (q.get("marketState") or "").upper()
    tick_age_sec = (int(time.time()) - q_reg_time) if q_reg_time else 0
    is_fresh_tick = (q_reg_time == 0) or (tick_age_sec < 45 * 60)
    is_live = bool(
        (target_date == today_key or q_reg_date == today_key)
        and now_et.weekday() < 5
        and (9 * 60 + 30 <= hm_now < 16 * 60)
        and (market_state == "REGULAR" or is_fresh_tick)
        and is_fresh_tick
    )

    if q_reg_date == target_date and q.get("regularMarketPrice") is not None:
        close_price = round(float(q["regularMarketPrice"]), 2)
        prev_close = round(float(q.get("regularMarketPreviousClose") or (prev_bars[-1][1] if prev_bars else close_price)), 2)
    elif is_live and q.get("regularMarketPrice") is not None:
        target_date = q_reg_date or today_key
        close_price = round(float(q["regularMarketPrice"]), 2)
        prev_close = round(float(q.get("regularMarketPreviousClose") or (bars[-1][1] if bars else close_price)), 2)
        bars = by_date.get(target_date, [])
    else:
        close_price = round(bars[-1][1], 2) if bars else round(float(q.get("regularMarketPrice") or 0), 2)
        prev_close = round(prev_bars[-1][1], 2) if prev_bars else round(float(q.get("regularMarketPreviousClose") or close_price), 2)

    if not is_live and abs(close_price - prev_close) < 1e-6:
        q_chg = q.get("regularMarketChange")
        if q_chg is not None and abs(float(q_chg)) > 1e-6:
            prev_close = round(close_price - float(q_chg), 2)
        elif prev_bars and abs(close_price - float(prev_bars[-1][1])) > 1e-6:
            prev_close = round(prev_bars[-1][1], 2)

    change = round(close_price - prev_close, 2)
    change_pct = round((change / prev_close * 100) if prev_close else 0.0, 2)
    bar_high = max((b[2] for b in bars), default=close_price)
    bar_low = min((b[3] for b in bars), default=close_price)
    if q_reg_date == target_date:
        if q.get("regularMarketDayHigh") is not None:
            bar_high = max(bar_high, float(q["regularMarketDayHigh"]), close_price)
        if q.get("regularMarketDayLow") is not None:
            bar_low = min(bar_low, float(q["regularMarketDayLow"]), close_price)
    day_high = round(bar_high, 2)
    day_low = round(bar_low, 2)

    points = []
    for ts, c, _, _ in bars:
        t_et = dt.datetime.fromtimestamp(ts, NY_TZ).strftime("%H:%M")
        points.append({"t": ts, "et": t_et, "p": round(c, 2)})

    if is_live:
        live_ts = q_reg_time or int(now_et.timestamp())
        live_et = dt.datetime.fromtimestamp(live_ts, NY_TZ).strftime("%H:%M")
        if not points or abs(points[-1]["p"] - close_price) > 0.005 or points[-1]["et"] != live_et:
            points.append({"t": live_ts, "et": live_et, "p": close_price})
        if len(points) == 1:
            open_val = round(float(q.get("regularMarketOpen") or prev_close), 2)
            points.insert(0, {"t": live_ts - 60, "et": "09:30", "p": open_val})
    else:
        # Trim trailing flat duplicate bars after 13:00 on early-close sessions (e.g. Black Friday)
        while len(points) >= 2 and points[-1]["et"] > "13:00" and abs(points[-1]["p"] - points[-2]["p"]) < 1e-4:
            points.pop()
        if points and abs(points[-1]["p"] - close_price) > 0.01:
            tail_et = "13:00" if points[-1]["et"] <= "13:15" else "16:00"
            points.append({"t": points[-1]["t"] + 60, "et": tail_et, "p": close_price})

    is_early_close = bool((not is_live) and len(points) >= 10 and points[-1]["et"] <= "13:15")
    last_time_et = points[-1]["et"] if points else ("13:00" if is_early_close else ("16:00" if not is_live else now_et.strftime("%H:%M")))
    quote_ts = q_reg_time or (points[-1]["t"] if points else 0)
    futures_obj = build_index_futures_obj(idx_cfg, q_map, cnbc_map)

    return {
        "symbol": sym,
        "displaySymbol": idx_cfg["displaySymbol"],
        "name": idx_cfg["name"],
        "enName": idx_cfg["enName"],
        "sessionDate": target_date,
        "isLive": is_live,
        "isEarlyClose": is_early_close,
        "statusLabel": "盤中即時" if is_live else ("提早收盤 (13:00 ET)" if is_early_close else "收盤"),
        "lastTimeET": last_time_et,
        "openHm": "09:30",
        "midHm": "11:15" if is_early_close else "12:45",
        "closeHm": "13:00" if is_early_close else "16:00",
        "quoteTs": int(quote_ts),
        "close": close_price,
        "prevClose": prev_close,
        "change": change,
        "changePct": change_pct,
        "high": day_high,
        "low": day_low,
        "isUp": change >= 0,
        "points": points,
        "futures": futures_obj,
    }


def build_stock_quote(yc: YahooClient, item_cfg: dict, q_map: dict[str, dict]) -> dict:
    sym = item_cfg["symbol"]
    q = q_map.get(sym, {})
    chart = yc.get_chart(sym, interval="5m", range_str="2d", prepost=True)
    meta = chart.get("meta", {})

    reg_price = q.get("regularMarketPrice") or meta.get("regularMarketPrice") or 0.0
    reg_prev_close = q.get("regularMarketPreviousClose") or meta.get("previousClose") or meta.get("chartPreviousClose") or reg_price
    if (
        reg_price
        and abs(float(reg_price) - float(reg_prev_close)) < 1e-6
        and q.get("regularMarketChange") is not None
        and abs(float(q["regularMarketChange"])) > 1e-6
    ):
        reg_prev_close = float(reg_price) - float(q["regularMarketChange"])
    reg_time = int(q.get("regularMarketTime") or meta.get("regularMarketTime") or 0)
    market_state = (q.get("marketState") or "").upper()

    candidates: list[tuple[int, float, str]] = []
    if reg_price:
        reg_lbl = "盤中" if market_state == "REGULAR" else "收盤"
        candidates.append((reg_time, float(reg_price), reg_lbl))

    cur_session_code = get_market_session_overview()["sessionCode"]

    for field_p, field_t, lbl in [
        ("preMarketPrice", "preMarketTime", "盤前"),
        ("postMarketPrice", "postMarketTime", "盤後"),
        ("overnightMarketPrice", "overnightMarketTime", "夜盤"),
    ]:
        val = q.get(field_p)
        ts = int(q.get(field_t) or 0)
        if val is not None:
            if ts <= 0 and lbl == "夜盤" and (market_state == "OVERNIGHT" or cur_session_code == "OVERNIGHT"):
                ts = int(time.time())
            if ts > 0:
                candidates.append((ts, float(val), lbl))

    # Zero-crumb fallback: Yahoo chart meta exposes live Blue Ocean ATS price via fulldayPrice during OVERNIGHT
    if (
        cur_session_code == "OVERNIGHT"
        and sym not in ("CL=F", "^VIX")
        and not any(lbl == "夜盤" for _, _, lbl in candidates)
    ):
        fullday_p = meta.get("fulldayPrice")
        if fullday_p is not None and float(fullday_p) > 0:
            candidates.append((int(time.time()), float(fullday_p), "夜盤"))

    timestamps = chart.get("timestamp") or []
    quote_ind = (chart.get("indicators", {}).get("quote") or [{}])[0]
    closes = quote_ind.get("close") or []
    opens = quote_ind.get("open") or []
    vols = quote_ind.get("volume") or []

    valid_bars: list[tuple[int, float, float, int]] = []
    for i, ts in enumerate(timestamps):
        c = closes[i] if i < len(closes) else None
        if c is None:
            continue
        o = opens[i] if i < len(opens) and opens[i] is not None else c
        v = int(vols[i]) if i < len(vols) and vols[i] is not None else 0
        valid_bars.append((int(ts), float(o), float(c), v))

    if valid_bars and sym not in ("^VIX",):
        last_ts, _, last_c, _ = valid_bars[-1]
        best_known_ts = max((c[0] for c in candidates), default=0)
        if last_ts > best_known_ts + 90:
            lbl = "電子盤" if sym == "CL=F" else classify_et_session(last_ts)
            candidates.append((last_ts, last_c, lbl))

    candidates.sort(key=lambda x: x[0])
    if candidates:
        latest_ts, latest_price, session_label = candidates[-1]
    else:
        latest_ts, latest_price, session_label = 0, 0.0, "收盤"

    if sym == "CL=F" and session_label in ("盤中", "盤後", "夜盤", "盤前", "電子盤"):
        if market_state == "REGULAR":
            if cur_session_code == "OVERNIGHT":
                session_label = "期貨夜盤"
            elif cur_session_code == "PRE":
                session_label = "期貨盤前"
            else:
                session_label = "期貨盤中"
        else:
            session_label = "期貨收盤"
    elif sym == "^VIX":
        session_label = "盤中" if market_state == "REGULAR" else "收盤"

    if session_label == "夜盤" and q.get("overnightMarketChange") is not None and q.get("overnightMarketChangePercent") is not None:
        change = float(q["overnightMarketChange"])
        change_pct = float(q["overnightMarketChangePercent"])
    elif session_label == "盤前" and q.get("preMarketChange") is not None and q.get("preMarketChangePercent") is not None:
        change = float(q["preMarketChange"])
        change_pct = float(q["preMarketChangePercent"])
    else:
        if session_label in ("盤前", "夜盤") and reg_price:
            base_close = float(reg_price)
        else:
            base_close = float(reg_prev_close) if reg_prev_close else float(reg_price)
        change = latest_price - base_close
        change_pct = (change / base_close * 100.0) if base_close else 0.0

    reg_change_pct = float(q.get("regularMarketChangePercent") or ((reg_price - reg_prev_close) / reg_prev_close * 100 if reg_prev_close else 0.0))
    if session_label == "夜盤" and q.get("overnightMarketChangePercent") is not None:
        ext_diff_pct = float(q["overnightMarketChangePercent"])
    elif reg_price and session_label not in ("盤中", "收盤", "期貨盤中", "期貨夜盤", "期貨盤前", "期貨收盤"):
        ext_diff_pct = (latest_price - reg_price) / reg_price * 100.0
    else:
        ext_diff_pct = None

    spark_raw = [b[2] for b in valid_bars[-96:]]
    step = max(1, len(spark_raw) // 48)
    sparkline = [round(v, 2) for v in spark_raw[::step]][-48:]
    if sparkline and round(latest_price, 2) != sparkline[-1]:
        sparkline.append(round(latest_price, 2))

    cutoff_6h = (valid_bars[-1][0] - 6 * 3600) if valid_bars else 0
    up_vol, down_vol = 0, 0
    for ts, o, c, v in valid_bars:
        if ts >= cutoff_6h:
            weight = max(v, 1)
            if c > o:
                up_vol += weight
            elif c < o:
                down_vol += weight
            else:
                up_vol += weight // 2
                down_vol += weight // 2
    vol_buy_ratio = (up_vol / (up_vol + down_vol)) if (up_vol + down_vol) > 0 else 0.5

    return {
        "symbol": sym,
        "displaySymbol": item_cfg["displaySymbol"],
        "name": item_cfg["name"],
        "enName": item_cfg["enName"],
        "category": item_cfg["category"],
        "isHolding": bool(item_cfg.get("isHolding", False)),
        "holdingBadge": item_cfg.get("holdingBadge", ""),
        "price": round(latest_price, 2),
        "change": round(change, 2),
        "changePct": round(change_pct, 2),
        "isUp": change_pct >= 0,
        "session": session_label,
        "quoteTs": int(latest_ts),
        "prevClose": round(float(reg_prev_close), 2),
        "updatedAt": dt.datetime.fromtimestamp(latest_ts, TW_TZ).strftime("%m/%d %H:%M") if latest_ts else "",
        "regularPrice": round(float(reg_price), 2),
        "regularChangePct": round(reg_change_pct, 2),
        "extChangePct": round(ext_diff_pct, 2) if ext_diff_pct is not None else None,
        "dayHigh": round(float(q.get("regularMarketDayHigh") or meta.get("regularMarketDayHigh") or latest_price), 2),
        "dayLow": round(float(q.get("regularMarketDayLow") or meta.get("regularMarketDayLow") or latest_price), 2),
        "high52w": round(float(q.get("fiftyTwoWeekHigh") or meta.get("fiftyTwoWeekHigh") or latest_price), 2),
        "sparkline": sparkline,
        "_volBuyRatio6h": round(vol_buy_ratio, 4),
    }


_TRANSLATE_SEM = threading.Semaphore(2)
_TRANSLATE_CACHE: dict[str, str] = {}

ALLOWED_EN_TERMS = {
    "ai", "agi", "llm", "gpu", "cpu", "tpu", "npu", "asic", "hbm", "hbm3e", "hbm4", "dram", "nand",
    "cowos", "etf", "adr", "ipo", "ceo", "cfo", "coo", "fed", "fomc", "cpi", "pce", "gdp", "sec", "doj", "ftc",
    "aws", "azure", "gcp", "openai", "chatgpt", "gemini", "claude", "llama", "deepseek", "anthropic",
    "apple", "iphone", "ipad", "mac", "macbook", "ios", "microsoft", "windows", "nvidia", "nvda", "blackwell", "rubin",
    "google", "alphabet", "goog", "waymo", "youtube", "meta", "tesla", "tsla", "fsd", "optimus", "cybercab",
    "tsmc", "tsm", "amd", "avgo", "broadcom", "intel", "intc", "micron", "mu", "qualcomm", "qcom",
    "oracle", "orcl", "netflix", "nflx", "salesforce", "crm", "cisco", "csco", "ibm", "palantir", "pltr",
    "spacex", "spcx", "starlink", "uber", "adobe", "adbe", "crowdstrike", "crwd", "linux", "gcc",
    "voo", "qqq", "tqqq", "soxl", "boxx", "iau", "ibit", "uco", "wti", "nymex", "opec", "vix", "nasdaq",
    "vanguard", "russell", "invesco", "proshares", "ishares", "blackrock", "spdr", "vonv", "nyse",
}


def cjk_char_count(text: str) -> int:
    return sum(1 for ch in (text or "") if "\u4e00" <= ch <= "\u9fff")


def needs_zh_translation(text: str) -> bool:
    if not text:
        return False
    cjk_cnt = cjk_char_count(text)
    if cjk_cnt == 0:
        return bool(re.search(r"[A-Za-z]{3,}", text))
    en_words = [w.lower() for w in re.findall(r"[A-Za-z]{2,}", text)]
    ordinary_en = [w for w in en_words if w not in ALLOWED_EN_TERMS]
    if cjk_cnt < 4 and len(ordinary_en) >= 2:
        return True
    if len(ordinary_en) >= 4 and len(ordinary_en) > cjk_cnt * 0.35:
        return True
    for clause in re.findall(r"(?:[A-Za-z][A-Za-z0-9'-]*[\s,;:]+){3,}[A-Za-z][A-Za-z0-9'-]*", text):
        c_words = [w.lower() for w in re.findall(r"[A-Za-z]{2,}", clause)]
        if sum(1 for w in c_words if w not in ALLOWED_EN_TERMS) >= 3:
            return True
    return False


def post_polish_zh(text: str) -> str:
    if not text:
        return ""
    replacements = {
        "英偉達": "輝達",
        "美聯儲": "聯準會",
        "特斯聯": "特斯拉",
        "超威半導體": "超微 (AMD)",
        "博通公司": "博通",
        "谷歌": "Google",
        "元平台": "Meta",
    }
    for src_w, dst_w in replacements.items():
        text = text.replace(src_w, dst_w)
    return text.strip()


def _translate_single_call(chunk: str) -> str:
    q = urllib.parse.quote(chunk)
    for attempt in range(2):
        try:
            url = f"https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=zh-TW&dt=t&q={q}"
            req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
            raw = json.loads(urllib.request.urlopen(req, timeout=7).read().decode("utf-8"))
            out = post_polish_zh("".join(seg[0] for seg in raw[0] if seg and seg[0]))
            if cjk_char_count(out) >= 2:
                time.sleep(0.05)
                return out
        except Exception:
            time.sleep(0.35 * (attempt + 1))

    try:
        url2 = f"https://clients5.google.com/translate_a/t?client=dict-chrome-ex&sl=en&tl=zh-TW&q={q}"
        req2 = urllib.request.Request(url2, headers={"User-Agent": USER_AGENT})
        raw2 = json.loads(urllib.request.urlopen(req2, timeout=7).read().decode("utf-8"))
        if isinstance(raw2, list) and raw2:
            first = raw2[0]
            out2 = post_polish_zh(first[0] if isinstance(first, list) else str(first))
            if cjk_char_count(out2) >= 2:
                return out2
    except Exception:
        pass
    return post_polish_zh(chunk)


def translate_en_to_zhtw(text: str) -> str:
    text = (text or "").strip()
    if not text:
        return ""
    if not needs_zh_translation(text):
        return post_polish_zh(text)
    if text in _TRANSLATE_CACHE:
        return _TRANSLATE_CACHE[text]

    with _TRANSLATE_SEM:
        if text in _TRANSLATE_CACHE:
            return _TRANSLATE_CACHE[text]

        out = _translate_single_call(text)
        # If multi-sentence output still leaves an untranslated English sentence, translate sentence-by-sentence
        if needs_zh_translation(out):
            parts = re.split(r"(?<=[。！？.!?])\s*", out)
            if len(parts) > 1:
                fixed_parts = [
                    _translate_single_call(p) if needs_zh_translation(p) else post_polish_zh(p)
                    for p in parts
                    if p.strip()
                ]
                out = "".join(
                    fp if fp.endswith(("。", "！", "？", "…", ".")) else fp + " "
                    for fp in fixed_parts
                ).strip()

        _TRANSLATE_CACHE[text] = out
        return out


def extract_clean_summary(raw_desc: str, clean_title: str) -> str:
    if not raw_desc:
        return ""
    txt = html.unescape(re.sub(r"<.*?>", " ", raw_desc))
    txt = re.sub(r"\s+", " ", txt).strip()
    txt = re.sub(r"^Key Takeaways\s*:?\s*", "", txt, flags=re.I).strip()
    if len(txt) < 18:
        return ""
    if title_similarity(txt[: len(clean_title) + 10], clean_title) > 0.55:
        return ""
    if len(txt) > 160:
        cut = txt[:160].rsplit(" ", 1)[0] if " " in txt[:160] else txt[:160]
        txt = cut.rstrip(".,;:") + "…"
    return txt


def clean_headline_title(title: str, source: str) -> str:
    title = html.unescape(title or "").strip()
    if source and title.endswith(f" - {source}"):
        title = title[: -len(f" - {source}")].strip()
    elif " - " in title:
        parts = title.rsplit(" - ", 1)
        if len(parts[1]) <= 24:
            title = parts[0].strip()
    if "|" in title:
        title = title.split("|")[0].strip()
    for noise_tag in ("（不斷更新）", "(不斷更新)", "【不斷更新】"):
        title = title.replace(noise_tag, "").strip()
    return post_polish_zh(title)


def is_tabloid_or_simplified(title: str, check_simplified: bool = True) -> bool:
    low = title.lower()
    if any(bad in low for bad in TABLOID_BLACKLIST):
        return True
    if check_simplified and sum(1 for ch in title if ch in SIMPLIFIED_HINTS) >= 2:
        return True
    return False


def matches_keywords(title: str, keywords: list[str]) -> bool:
    if not keywords:
        return True
    low = f" {title.lower()} "
    return any(kw.lower() in low for kw in keywords)


def title_similarity(a: str, b: str) -> float:
    sa = {a[i : i + 2] for i in range(max(0, len(a) - 1))}
    sb = {b[i : i + 2] for i in range(max(0, len(b) - 1))}
    if not sa or not sb:
        return 0.0
    return len(sa & sb) / min(len(sa), len(sb))


_RSS_SEM = threading.Semaphore(3)


def fetch_google_news_rss(
    query: str,
    lang: str = "zh-TW",
    max_age_hours: float = 24.0,
    must_match: list[str] | None = None,
) -> list[dict]:
    if lang == "zh-TW":
        params = f"q={urllib.parse.quote(query)}&hl=zh-TW&gl=TW&ceid=TW:zh-Hant"
    else:
        params = f"q={urllib.parse.quote(query)}&hl=en-US&gl=US&ceid=US:en"
    url = f"https://news.google.com/rss/search?{params}"
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    now_utc = dt.datetime.now(UTC_TZ)
    items: list[dict] = []
    with _RSS_SEM:
        xml_bytes = None
        for attempt in range(2):
            try:
                xml_bytes = urllib.request.urlopen(req, timeout=8).read()
                time.sleep(0.08)
                break
            except Exception as exc:
                if attempt == 0 and "429" in str(exc):
                    time.sleep(0.6)
                else:
                    print(f"[warn] RSS failed ({query[:30]}): {exc}", file=sys.stderr)
        if not xml_bytes:
            return []
    try:
        root = ET.fromstring(xml_bytes)
        for el in root.findall("./channel/item"):
            raw_title = el.findtext("title") or ""
            link = (el.findtext("link") or "").strip()
            source = (el.findtext("source") or "財經快訊").strip()
            pub_str = el.findtext("pubDate") or ""
            if not raw_title or not link:
                continue
            try:
                pub_dt = email.utils.parsedate_to_datetime(pub_str).astimezone(UTC_TZ)
            except Exception:
                pub_dt = now_utc
            age_h = max(0.0, (now_utc - pub_dt).total_seconds() / 3600.0)
            if age_h > max_age_hours:
                continue
            title = clean_headline_title(raw_title, source)
            if is_tabloid_or_simplified(title, check_simplified=(lang == "zh-TW")):
                continue
            if must_match and not matches_keywords(title, must_match):
                continue
            tier_bonus = 1 if source in TIER1_SOURCES else (-1 if source in BLOG_SOURCES else 0)
            items.append(
                {
                    "title": title,
                    "summary": "",
                    "source": source,
                    "url": link,
                    "pubTs": int(pub_dt.timestamp()),
                    "ageHours": round(age_h, 2),
                    "tier": tier_bonus,
                    "lang": lang,
                }
            )
    except Exception as exc:
        print(f"[warn] RSS parse failed ({query[:30]}): {exc}", file=sys.stderr)

    items.sort(key=lambda x: (x["tier"], x["pubTs"]), reverse=True)
    return items


def fetch_yahoo_ticker_rss(
    symbol: str,
    max_age_hours: float = 6.5,
    must_match: list[str] | None = None,
) -> list[dict]:
    sym_q = urllib.parse.quote(symbol)
    url = f"https://feeds.finance.yahoo.com/rss/2.0/headline?s={sym_q}&region=US&lang=en-US"
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    now_utc = dt.datetime.now(UTC_TZ)
    items: list[dict] = []
    try:
        xml_bytes = urllib.request.urlopen(req, timeout=7).read()
        root = ET.fromstring(xml_bytes)
        for el in root.findall("./channel/item"):
            raw_title = el.findtext("title") or ""
            raw_desc = el.findtext("description") or ""
            link = (el.findtext("link") or "").strip()
            pub_str = el.findtext("pubDate") or ""
            title = clean_headline_title(raw_title, "Yahoo Finance")
            if not title or not link:
                continue
            if is_tabloid_or_simplified(title, check_simplified=False):
                continue
            if must_match and not matches_keywords(f"{title} {raw_desc}", must_match):
                continue
            try:
                pub_dt = email.utils.parsedate_to_datetime(pub_str).astimezone(UTC_TZ)
            except Exception:
                pub_dt = now_utc
            age_h = max(0.0, (now_utc - pub_dt).total_seconds() / 3600.0)
            if age_h > max_age_hours:
                continue
            items.append(
                {
                    "title": title,
                    "summary": extract_clean_summary(raw_desc, title),
                    "source": "Yahoo Finance",
                    "url": link,
                    "pubTs": int(pub_dt.timestamp()),
                    "ageHours": round(age_h, 2),
                    "tier": 1,
                    "lang": "en-US",
                }
            )
    except Exception:
        pass
    items.sort(key=lambda x: x["pubTs"], reverse=True)
    return items


def format_age_label(age_h: float) -> str:
    mins = int(round(age_h * 60))
    if mins < 5:
        return "剛剛"
    if mins < 60:
        return f"{mins}分鐘前"
    hrs = int(age_h)
    if hrs < 24:
        return f"{hrs}小時前"
    return f"{hrs // 24}天前"


def fetch_market_headlines() -> list[dict]:
    mkt_must = ["美股", "道瓊", "那斯達克", "納斯達克", "標普", "費半", "聯準會", "華爾街", "輝達", "台積電ADR", "美債", "科技股"]
    q1 = '("美股盤後" OR "美股收盤" OR "道瓊" OR "那斯達克" OR "標普500" OR "費半") when:1d'
    q2 = '("聯準會" OR "華爾街" OR "美債殖利率" OR "輝達") 美股 when:1d'
    pool = (
        fetch_google_news_rss(q1, "zh-TW", max_age_hours=26.0, must_match=mkt_must)
        + fetch_google_news_rss(q2, "zh-TW", max_age_hours=26.0, must_match=mkt_must)
    )
    tier_main = [p for p in pool if p["source"] not in BLOG_SOURCES]
    candidates = tier_main if len(tier_main) >= 8 else pool
    candidates.sort(key=lambda x: (x["tier"] * 14400 + x["pubTs"]), reverse=True)

    curated: list[dict] = []
    for item in candidates:
        zh_title = clean_headline_title(translate_en_to_zhtw(item["title"]), item["source"])
        if cjk_char_count(zh_title) < 2:
            continue
        if any(title_similarity(zh_title, c["title"]) > 0.40 for c in curated):
            continue
        curated.append(
            {
                "title": zh_title,
                "source": item["source"],
                "url": item["url"],
                "age": format_age_label(item["ageHours"]),
                "pubTs": item["pubTs"],
            }
        )
        if len(curated) >= 8:
            break
    return curated


def fetch_apewisdom_map() -> dict[str, dict]:
    result: dict[str, dict] = {}
    for page in (1, 2):
        url = f"https://apewisdom.io/api/v1.0/filter/all-stocks/page/{page}"
        try:
            req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
            data = json.loads(urllib.request.urlopen(req, timeout=7).read().decode("utf-8"))
            for row in data.get("results", []):
                t = row.get("ticker")
                if t:
                    result[t] = row
        except Exception:
            break
    return result


def fetch_ptt_sentiment(keyword: str) -> tuple[float | None, int]:
    url = f"https://www.ptt.cc/bbs/Stock/search?q={urllib.parse.quote(keyword)}"
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Cookie": "over18=1"})
    try:
        raw_html = urllib.request.urlopen(req, timeout=6).read().decode("utf-8", errors="ignore")
        entries = re.findall(r'<div class="nrec">(.*?)</div>.*?<div class="title">(.*?)</div>', raw_html, re.S)[:10]
        if not entries:
            return None, 0
        bull_pts, bear_pts = 0.0, 0.0
        for nrec_html, title_html in entries:
            nrec = re.sub(r"<.*?>", "", nrec_html).strip()
            title = html.unescape(re.sub(r"<.*?>", "", title_html)).strip()
            weight = 15.0 if nrec == "爆" else (float(nrec) if nrec.isdigit() else (-10.0 if nrec.startswith("X") else 3.0))
            t_bull = sum(1 for w in BULL_WORDS if w in title.lower())
            t_bear = sum(1 for w in BEAR_WORDS if w in title.lower())
            if weight < 0:
                bear_pts += abs(weight)
            elif t_bull > t_bear:
                bull_pts += max(weight, 4.0) * 1.25
            elif t_bear > t_bull:
                bear_pts += max(weight, 4.0) * 1.25
            else:
                bull_pts += max(weight, 2.0) * 0.50
                bear_pts += max(weight, 2.0) * 0.50
        total = bull_pts + bear_pts
        return (bull_pts / total if total > 0 else None), len(entries)
    except Exception:
        return None, 0


def score_headlines_sentiment(texts: list[str]) -> tuple[float | None, int]:
    bull, bear, hits = 0.0, 0.0, 0
    for txt in texts:
        low = txt.lower()
        b_up = sum(1 for w in BULL_WORDS if w in low)
        b_dn = sum(1 for w in BEAR_WORDS if w in low)
        if b_up or b_dn:
            hits += 1
            bull += b_up
            bear += b_dn
    if hits == 0 or (bull + bear) == 0:
        return None, 0
    return bull / (bull + bear), hits


def _format_translated_headline_entry(it: dict, within_6h: bool) -> dict | None:
    zh_title = clean_headline_title(translate_en_to_zhtw(it["title"]), it["source"])
    if cjk_char_count(zh_title) < 2:
        return None
    if is_tabloid_or_simplified(zh_title, check_simplified=False):
        return None
    raw_sum = it.get("summary") or ""
    zh_sum = translate_en_to_zhtw(raw_sum) if raw_sum else ""
    if zh_sum and (cjk_char_count(zh_sum) < 2 or title_similarity(zh_sum, zh_title) > 0.55):
        zh_sum = ""
    return {
        "title": zh_title,
        "summary": zh_sum,
        "source": it["source"],
        "url": it["url"],
        "age": format_age_label(it["ageHours"]),
        "within6h": within_6h,
    }


def fetch_cnn_fear_greed(vix_val: float = 20.0) -> dict:
    """Fetch live CNN Fear & Greed Index with clean VIX-based fallback."""
    url = "https://production.dataviz.cnn.io/index/fearandgreed/graphdata"
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": USER_AGENT,
            "Accept": "application/json",
            "Referer": "https://edition.cnn.com/markets/fear-and-greed",
        },
    )
    rating_map = {
        "extreme fear": ("極度恐懼", "fear-extreme"),
        "fear": ("恐懼", "fear"),
        "neutral": ("中性", "neutral"),
        "greed": ("貪婪", "greed"),
        "extreme greed": ("極度貪婪", "greed-extreme"),
    }
    try:
        raw = json.loads(urllib.request.urlopen(req, timeout=8).read().decode("utf-8"))
        fg = raw.get("fear_and_greed") or {}
        score = float(fg["score"])
        rating_en = str(fg.get("rating") or "neutral").strip().lower()
        rating_zh, tone = rating_map.get(rating_en, ("中性", "neutral"))
        ts_str = str(fg.get("timestamp") or "")[:10]
        return {
            "score": round(score, 1),
            "ratingEn": rating_en,
            "ratingZh": rating_zh,
            "tone": tone,
            "prevClose": round(float(fg.get("previous_close") or score), 1),
            "prev1Week": round(float(fg.get("previous_1_week") or score), 1),
            "updatedDate": ts_str,
            "source": "CNN",
        }
    except Exception as exc:
        print(f"[warn] fetch_cnn_fear_greed failed: {exc}", file=sys.stderr)
        est = max(10.0, min(88.0, 96.0 - (vix_val - 11.0) * 3.8))
        if est <= 25:
            rz, tn, re_en = "極度恐懼", "bargain", "extreme fear"
        elif est <= 45:
            rz, tn, re_en = "恐懼", "low", "fear"
        elif est <= 55:
            rz, tn, re_en = "中性", "neutral", "neutral"
        elif est <= 75:
            rz, tn, re_en = "貪婪", "high", "greed"
        else:
            rz, tn, re_en = "極度貪婪", "expensive", "extreme greed"
        return {
            "score": round(est, 1),
            "ratingEn": re_en,
            "ratingZh": rz,
            "tone": tn,
            "prevClose": round(est, 1),
            "prev1Week": round(est, 1),
            "updatedDate": dt.datetime.now(NY_TZ).strftime("%Y-%m-%d"),
            "source": "VIX推估",
        }


def _format_pe_valuation(
    cur_pe: float,
    avg3y: float,
    min3y: float,
    max3y: float,
    as_of: str,
    source: str,
    basis: str,
    short_label: str = "TTM PE",
    avg5y: float | None = None,
    min5y: float | None = None,
    max5y: float | None = None,
    avg10y: float | None = None,
    min10y: float | None = None,
    max10y: float | None = None,
    percentile10y: float | None = None,
    drawdown_52w: float | None = None,
    high_52w: float | None = None,
    us10y_yield: float | None = None,
    pe_basis: str = "TTM",
) -> dict:
    eff_avg5y = avg5y if (avg5y is not None and avg5y > 0) else avg3y
    eff_min5y = min5y if (min5y is not None and min5y > 0) else min3y
    eff_max5y = max5y if (max5y is not None and max5y > 0) else max3y
    has_10y = avg10y is not None and avg10y > 0

    diff10y = ((cur_pe - avg10y) / avg10y * 100.0) if has_10y else None
    diff5y = ((cur_pe - eff_avg5y) / eff_avg5y * 100.0) if eff_avg5y > 0 else 0.0
    diff3y = ((cur_pe - avg3y) / avg3y * 100.0) if avg3y > 0 else 0.0
    primary_diff = diff10y if diff10y is not None else diff5y

    span5y = max(eff_max5y - eff_min5y, 0.5)
    pct5y = max(0.0, min(100.0, (cur_pe - eff_min5y) / span5y * 100.0))
    span3y = max(max3y - min3y, 0.5)
    pct3y = max(0.0, min(100.0, (cur_pe - min3y) / span3y * 100.0))

    erp_pct = round((100.0 / cur_pe) - us10y_yield, 2) if (us10y_yield is not None and cur_pe > 0) else None
    has_erp = erp_pct is not None
    has_dd = drawdown_52w is not None
    deep_dd = bool(has_dd and drawdown_52w <= -10.0)

    # ERP-aware institutional valuation verdict (never flash green "低接區" when ERP < 0 or ultra-thin!)
    if has_erp and erp_pct < 0.0:
        if primary_diff >= 15.0:
            status, tone = "估值偏高・ERP為負", "expensive"
        elif primary_diff >= 5.0:
            status, tone = "略偏高・高息壓抑", "high"
        elif primary_diff <= -5.0:
            status, tone = "較10Y回落・高息壓抑", "neutral"
        else:
            status, tone = "合理偏緊・高息壓抑", "neutral"
    elif has_erp and erp_pct < 1.5:
        if primary_diff >= 15.0:
            status, tone = "估值偏高・勿追價", "expensive"
        elif primary_diff >= 5.0:
            status, tone = "略偏高・等拉回", "high"
        elif primary_diff <= -8.0 and deep_dd:
            status, tone = "較10Y回落・ERP偏薄", "neutral"
        elif primary_diff <= -5.0:
            status, tone = "略低・ERP偏薄", "neutral"
        else:
            status, tone = "合理區間・ERP偏薄", "neutral"
    else:
        if primary_diff <= -12.0:
            if (not has_dd) or deep_dd:
                status, tone = "明顯偏低・低接區", "bargain"
            else:
                status, tone = "偏低・回撤不足", "low"
        elif primary_diff <= -5.0:
            if deep_dd:
                status, tone = "偏低・可分批", "low"
            else:
                status, tone = "略偏低・觀察分批", "low"
        elif primary_diff < 5.0:
            status, tone = "合理區間", "neutral"
        elif primary_diff < 15.0:
            status, tone = "略偏高・等拉回", "high"
        else:
            if has_dd and drawdown_52w <= -15.0:
                status, tone = "估值偏高・勿急抄", "expensive"
            else:
                status, tone = "偏高・勿追價", "expensive"

    out = {
        "peBasis": pe_basis,
        "currentPe": round(cur_pe, 2),
        "avg5yPe": round(eff_avg5y, 2),
        "min5yPe": round(min(eff_min5y, cur_pe), 2),
        "max5yPe": round(max(eff_max5y, cur_pe), 2),
        "diff5yPct": round(diff5y, 1),
        "percentile5y": round(pct5y, 1),
        "avg3yPe": round(avg3y, 2),
        "min3yPe": round(min(min3y, cur_pe), 2),
        "max3yPe": round(max(max3y, cur_pe), 2),
        "diff3yPct": round(diff3y, 1),
        "percentile3y": round(pct3y, 1),
        "diffPct": round(primary_diff, 1),
        "status": status,
        "tone": tone,
        "asOf": as_of,
        "source": source,
        "basis": basis,
        "shortLabel": short_label,
    }
    if has_10y:
        out["avg10yPe"] = round(avg10y, 2)
        out["diff10yPct"] = round(diff10y, 1)
        if min10y is not None and min10y > 0:
            out["min10yPe"] = round(min(min10y, cur_pe), 2)
        if max10y is not None and max10y > 0:
            out["max10yPe"] = round(max(max10y, cur_pe), 2)
        if percentile10y is not None:
            out["percentile10y"] = round(percentile10y, 1)
    if drawdown_52w is not None:
        out["drawdown52wPct"] = round(drawdown_52w, 1)
    if high_52w is not None and high_52w > 0:
        out["high52w"] = round(high_52w, 2)
    if us10y_yield is not None and us10y_yield > 0:
        out["us10yYield"] = round(us10y_yield, 2)
    if erp_pct is not None:
        out["erpPct"] = erp_pct
    return out


def _fetch_worldperatio_pe(
    url: str,
    basis: str,
    short_label: str = "TTM PE",
    drawdown_52w: float | None = None,
    high_52w: float | None = None,
    us10y_yield: float | None = None,
) -> dict | None:
    try:
        req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
        html_txt = urllib.request.urlopen(req, timeout=12).read().decode("utf-8", errors="ignore")
        m = re.search(r"detailPE_data\s*=\s*([^\n]+)", html_txt)
        if not m:
            return None
        today = dt.date.today()
        cutoff_3y = today - dt.timedelta(days=365 * 3)
        cutoff_5y = today - dt.timedelta(days=365 * 5)
        cutoff_10y = today - dt.timedelta(days=365 * 10)
        pairs = re.findall(r"\[Date\.UTC\((\d{4}),\s*(\d{1,2}),\s*(\d{1,2})\),\s*([0-9.]+)\]", m.group(1))
        pts_3y: list[tuple[dt.date, float]] = []
        pts_5y: list[tuple[dt.date, float]] = []
        pts_10y: list[tuple[dt.date, float]] = []
        for y, mo, d, v in pairs:
            try:
                dd = dt.date(int(y), int(mo) + 1, int(d))
                fv = float(v)
                if 4.0 <= fv <= 120.0:
                    if dd >= cutoff_10y:
                        pts_10y.append((dd, fv))
                    if dd >= cutoff_5y:
                        pts_5y.append((dd, fv))
                    if dd >= cutoff_3y:
                        pts_3y.append((dd, fv))
            except Exception:
                continue
        if len(pts_3y) < 12:
            return None
        pts_3y.sort(key=lambda x: x[0])
        pts_5y.sort(key=lambda x: x[0])
        pts_10y.sort(key=lambda x: x[0])
        vals_3y = [v for _, v in pts_3y]
        vals_5y = [v for _, v in pts_5y] if len(pts_5y) >= 24 else vals_3y
        vals_10y = [v for _, v in pts_10y] if len(pts_10y) >= 48 else None
        clean_txt = re.sub(r"<[^>]+>", " ", html_txt)
        cm = re.search(r"P/E Ratio\s+([0-9]{1,2}\.[0-9]{2})\s+(\d{1,2}\s+[A-Za-z]+\s+\d{4})", clean_txt)
        cur_pe = float(cm.group(1)) if cm else vals_3y[-1]
        as_of = cm.group(2) if cm else pts_3y[-1][0].isoformat()
        pct_10y = (
            (sum(1 for x in vals_10y if x <= cur_pe) / len(vals_10y) * 100.0)
            if vals_10y
            else None
        )
        return _format_pe_valuation(
            cur_pe=cur_pe,
            avg3y=statistics.mean(vals_3y),
            min3y=min(vals_3y),
            max3y=max(vals_3y),
            avg5y=statistics.mean(vals_5y),
            min5y=min(vals_5y),
            max5y=max(vals_5y),
            avg10y=statistics.mean(vals_10y) if vals_10y else None,
            min10y=min(vals_10y) if vals_10y else None,
            max10y=max(vals_10y) if vals_10y else None,
            percentile10y=pct_10y,
            as_of=as_of,
            source="WorldPERatio",
            basis=basis,
            short_label=short_label,
            drawdown_52w=drawdown_52w,
            high_52w=high_52w,
            us10y_yield=us10y_yield,
            pe_basis="TTM",
        )
    except Exception as exc:
        print(f"[warn] _fetch_worldperatio_pe({url}) failed: {exc}", file=sys.stderr)
        return None


def _fetch_finmind_stock_per(stock_id: str, start_date: str) -> dict[str, float]:
    url = f"https://api.finmindtrade.com/api/v4/data?dataset=TaiwanStockPER&data_id={stock_id}&start_date={start_date}"
    try:
        req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
        raw = json.loads(urllib.request.urlopen(req, timeout=10).read().decode("utf-8"))
        out: dict[str, float] = {}
        for row in raw.get("data") or []:
            per = row.get("PER")
            d_str = row.get("date")
            if d_str and per is not None:
                try:
                    fv = float(per)
                    if 3.0 <= fv <= 180.0:
                        out[str(d_str)] = fv
                except (TypeError, ValueError):
                    pass
        return out
    except Exception as exc:
        print(f"[warn] _fetch_finmind_stock_per({stock_id}) failed: {exc}", file=sys.stderr)
        return {}


def fetch_index_pe_valuations(
    existing_us: dict[str, dict] | None = None,
    existing_tw: dict[str, dict] | None = None,
    yc: YahooClient | None = None,
    q_map: dict[str, dict] | None = None,
) -> tuple[dict[str, dict], dict[str, dict]]:
    """Fetch 10Y (primary) + 5Y + 3Y TTM P/E valuations, 52W drawdown & US 10Y/ERP for US & Asian indices."""
    wpe_jobs = {
        "^DJI": ("https://worldperatio.com/index/dow-jones/", "道瓊 10年/5年/3年 TTM 本益比 (DIA ETF 同口徑)", "道瓊 TTM"),
        "^NDX": ("https://worldperatio.com/index/nasdaq-100/", "納斯達克 100 10年/5年/3年 TTM 本益比 (QQQ ETF 同口徑)", "納指100 TTM"),
        "^GSPC": ("https://worldperatio.com/index/sp-500/", "標普 500 10年/5年/3年 TTM 本益比 (SPY ETF 同口徑)", "標普 TTM"),
        "^TWII": ("https://worldperatio.com/area/taiwan/", "台股全市場 10年/5年/3年 TTM 本益比 (EWT ETF 同口徑)", "台股 TTM"),
        "^N225": ("https://worldperatio.com/area/japan/", "日股全市場 10年/5年/3年 TTM 本益比 (EWJ ETF 同口徑)", "日股 TTM"),
        "^KS11": ("https://worldperatio.com/area/south-korea/", "韓股全市場 10年/5年/3年 TTM 本益比 (EWY ETF 同口徑)", "韓股 TTM"),
    }
    today = dt.date.today()
    cutoff_5y_iso = (today - dt.timedelta(days=365 * 5)).isoformat()
    cutoff_3y_iso = (today - dt.timedelta(days=365 * 3)).isoformat()
    fm_ids = ["2330", "2454", "2317", "2308", "2382"]

    # Fetch 52W high / price for drawdown filter + ^TNX (US 10Y Treasury Yield) for ERP
    dd_syms = ["^DJI", "^NDX", "^GSPC", "^TWII", "^N225", "^KS11", "^TNX"]
    local_q = dict(q_map or {})
    missing_syms = [s for s in dd_syms if s not in local_q or local_q.get(s, {}).get("fiftyTwoWeekHigh") is None]
    if missing_syms:
        try:
            client = yc or YahooClient()
            local_q.update(client.get_quotes(missing_syms))
        except Exception:
            pass

    us10y_raw = (local_q.get("^TNX") or {}).get("regularMarketPrice")
    us10y_yield = float(us10y_raw) if (us10y_raw is not None and 0.2 <= float(us10y_raw) <= 15.0) else None

    dd_info: dict[str, tuple[float | None, float | None]] = {}
    for sym in ("^DJI", "^NDX", "^GSPC", "^TWII", "^N225", "^KS11"):
        q = local_q.get(sym) or {}
        p = q.get("regularMarketPrice")
        h52 = q.get("fiftyTwoWeekHigh")
        if p is not None and h52 is not None and float(p) > 0 and float(h52) > 0:
            eff_h = max(float(h52), float(p))
            dd_info[sym] = (((float(p) / eff_h) - 1.0) * 100.0, eff_h)
        else:
            dd_info[sym] = (None, None)

    wpe_res: dict[str, dict | None] = {}
    fm_res: dict[str, dict[str, float]] = {}

    with concurrent.futures.ThreadPoolExecutor(max_workers=11) as pool:
        f_wpe = {
            sym: pool.submit(
                _fetch_worldperatio_pe,
                u,
                b,
                sl,
                dd_info[sym][0],
                dd_info[sym][1],
                us10y_yield if sym in ("^DJI", "^NDX", "^GSPC") else None,
            )
            for sym, (u, b, sl) in wpe_jobs.items()
        }
        f_fm = {sid: pool.submit(_fetch_finmind_stock_per, sid, cutoff_5y_iso) for sid in fm_ids}
        for sym, fut in f_wpe.items():
            wpe_res[sym] = fut.result()
        for sid, fut in f_fm.items():
            fm_res[sid] = fut.result()

    us_vals: dict[str, dict] = {}
    for sym in ("^DJI", "^NDX", "^GSPC"):
        val = wpe_res.get(sym) or (existing_us or {}).get(sym)
        if val:
            us_vals[sym] = val

    tw_vals: dict[str, dict] = {}
    for sym in ("^TWII", "^N225", "^KS11"):
        val = wpe_res.get(sym) or (existing_tw or {}).get(sym)
        if val:
            tw_vals[sym] = val

    # Build apples-to-apples 5Y & 3Y harmonic constituent-weighted P/E for 0050 & 0052
    valid_sets = [set(fm_res[s].keys()) for s in fm_ids if fm_res.get(s)]
    common_dates = sorted(set.intersection(*valid_sets)) if len(valid_sets) == len(fm_ids) else []
    etf_weights = {
        "0050.TW": ({"2330": 0.62, "2317": 0.11, "2454": 0.11, "2308": 0.09, "2382": 0.07}, "台灣50前五大AI權值 5年/3年加權本益比"),
        "0052.TW": ({"2330": 0.72, "2454": 0.09, "2317": 0.07, "2308": 0.07, "2382": 0.05}, "科技前五大AI權值 5年/3年加權本益比"),
    }
    for etf_sym, (weights, basis) in etf_weights.items():
        series_5y: list[float] = []
        series_3y: list[float] = []
        if len(common_dates) >= 60:
            for d_str in common_dates:
                ey = sum(w / fm_res[sid][d_str] for sid, w in weights.items())
                if ey > 0:
                    pe_v = 1.0 / ey
                    series_5y.append(pe_v)
                    if d_str >= cutoff_3y_iso:
                        series_3y.append(pe_v)
        if series_5y:
            s3 = series_3y if len(series_3y) >= 30 else series_5y
            tw_vals[etf_sym] = _format_pe_valuation(
                cur_pe=series_5y[-1],
                avg3y=statistics.mean(s3),
                min3y=min(s3),
                max3y=max(s3),
                avg5y=statistics.mean(series_5y),
                min5y=min(series_5y),
                max5y=max(series_5y),
                as_of=common_dates[-1],
                source="FinMind權值加權",
                basis=basis,
                short_label="權值PE",
            )
        elif (existing_tw or {}).get(etf_sym):
            tw_vals[etf_sym] = (existing_tw or {})[etf_sym]
            tw_vals[etf_sym]["shortLabel"] = "權值PE"

    return us_vals, tw_vals


def compute_technicals_1y(yc: YahooClient, sym: str, q_raw: dict) -> dict:
    """Compute MA20, MA60, MA200, RSI14, ATR14, Bollinger bands & 20D/60D ranges from 1Y daily bars."""
    chart = yc.get_chart(sym, interval="1d", range_str="1y", prepost=False)
    ind = (chart.get("indicators", {}).get("quote") or [{}])[0]
    closes_raw = ind.get("close") or []
    highs_raw = ind.get("high") or []
    lows_raw = ind.get("low") or []

    bars: list[tuple[float, float, float]] = []
    for i, c in enumerate(closes_raw):
        if c is None or c <= 0:
            continue
        h = highs_raw[i] if i < len(highs_raw) and highs_raw[i] is not None and highs_raw[i] > 0 else c
        l = lows_raw[i] if i < len(lows_raw) and lows_raw[i] is not None and lows_raw[i] > 0 else c
        bars.append((float(h), float(l), float(c)))

    closes = [b[2] for b in bars]
    highs = [b[0] for b in bars]
    lows = [b[1] for b in bars]
    n = len(closes)

    ma20 = statistics.mean(closes[-20:]) if n >= 15 else (statistics.mean(closes) if closes else None)
    ma50_q = q_raw.get("fiftyDayAverage")
    ma60 = statistics.mean(closes[-60:]) if n >= 45 else (float(ma50_q) if ma50_q else ma20)
    ma200_q = q_raw.get("twoHundredDayAverage")
    ma200 = (
        statistics.mean(closes[-200:])
        if n >= 180
        else (float(ma200_q) if ma200_q else (statistics.mean(closes) if closes else ma60))
    )

    std20 = statistics.pstdev(closes[-20:]) if n >= 20 else 0.0
    bb_lower = (ma20 - 2.0 * std20) if ma20 and std20 > 0 else None
    bb_upper = (ma20 + 2.0 * std20) if ma20 and std20 > 0 else None

    # Wilder's RSI(14)
    rsi14: float | None = None
    if n >= 16:
        deltas = [closes[i] - closes[i - 1] for i in range(1, n)]
        gains = [max(0.0, d) for d in deltas]
        losses = [max(0.0, -d) for d in deltas]
        avg_g = statistics.mean(gains[:14])
        avg_l = statistics.mean(losses[:14])
        for g, l in zip(gains[14:], losses[14:]):
            avg_g = (avg_g * 13.0 + g) / 14.0
            avg_l = (avg_l * 13.0 + l) / 14.0
        rsi14 = 100.0 if avg_l <= 1e-9 else 100.0 - (100.0 / (1.0 + avg_g / avg_l))

    # ATR(14)
    atr14: float | None = None
    if n >= 15:
        trs: list[float] = []
        for i in range(1, n):
            h, l, _ = bars[i]
            prev_c = bars[i - 1][2]
            trs.append(max(h - l, abs(h - prev_c), abs(l - prev_c)))
        atr14 = statistics.mean(trs[-14:])

    return {
        "ma20": round(ma20, 2) if ma20 else None,
        "ma60": round(ma60, 2) if ma60 else None,
        "ma200": round(ma200, 2) if ma200 else None,
        "bbLower": round(bb_lower, 2) if bb_lower else None,
        "bbUpper": round(bb_upper, 2) if bb_upper else None,
        "rsi14": round(rsi14, 1) if rsi14 is not None else None,
        "atr14": round(atr14, 2) if atr14 is not None else None,
        "low20d": round(min(lows[-20:]), 2) if n >= 5 else None,
        "high20d": round(max(highs[-20:]), 2) if n >= 5 else None,
        "low60d": round(min(lows[-60:]), 2) if n >= 15 else None,
        "high60d": round(max(highs[-60:]), 2) if n >= 15 else None,
        "low52w": round(min(lows), 2) if lows else None,
        "high52w": round(max(highs), 2) if highs else None,
    }


def _round_zone_price(val: float, is_tw: bool) -> float:
    if val <= 0:
        return 0.0
    if is_tw:
        if val >= 1000:
            return float(round(val / 5.0) * 5)
        if val >= 100:
            return float(round(val))
        return round(val, 1)
    if val >= 100:
        return float(round(val))
    if val >= 20:
        return round(round(val * 2.0) / 2.0, 1)
    return round(val, 2)


def _fmt_zone_num(val: float, is_tw: bool) -> str:
    if is_tw:
        if val >= 100:
            return f"{int(round(val)):,}"
        return f"{val:.1f}"
    if val >= 100:
        return f"${int(round(val)):,}"
    if abs(val - round(val)) < 0.01:
        return f"${int(round(val))}"
    return f"${val:.1f}"


SHOCK_NEG_KEYWORDS = (
    "當機", "癱瘓", "故障", "辭職", "卸任", "換帥", "讓出執行長", "執行長下台",
    "封殺", "禁令", "出口管制", "反壟斷", "訴訟", "怒告", "調查", "清查",
    "下修", "降評", "暴雷", "會計風暴", "財報重述", "虧損擴大", "警鐘", "危機",
    "outage", "resign", "ban", "antitrust", "downgrade", "probe", "lawsuit", "sec ", "doj ",
)
SHOCK_POS_KEYWORDS = (
    "優於預期", "超預期", "上修", "調升", "創高", "大單", "上調目標價", "beat", "upgrade", "raise guidance",
)


def compute_left_side_cio_signal(
    item_cfg: dict,
    quote_obj: dict,
    q_raw: dict,
    tech: dict,
    consensus: dict,
    headlines: list[dict],
    sentiment: dict,
    cnn_fg: dict,
    vix: float,
    index_vals: dict[str, dict],
    is_tw: bool,
) -> dict:
    """Institutional left-side (dip-buyer) CIO composite rating (0-100) with broken-trend,
    falling-knife, chase, and leveraged-ETF CRO guardrails."""
    sym = item_cfg["symbol"]
    price = float(quote_obj.get("price") or 0.0)
    chg = float(quote_obj.get("changePct") or 0.0)
    high52 = max(float(quote_obj.get("high52w") or tech.get("high52w") or price), price)
    dd52w = ((price - high52) / high52 * 100.0) if high52 > 0 else 0.0
    cnn_score = float((cnn_fg or {}).get("score") or 50.0)
    cnn_zh = str((cnn_fg or {}).get("ratingZh") or "中性")
    net_buy = int(sentiment.get("buyPct", 50))
    net_sell = int(sentiment.get("sellPct", 50))

    # Special benchmark items: BOXX & ^VIX
    if sym == "BOXX":
        return {
            "isBenchmark": True,
            "score": 50,
            "action": "現金彈藥池",
            "tone": "neutral",
            "buyLow": None,
            "buyHigh": None,
            "trimPrice": None,
            "inBuyZone": False,
            "distToBuyPct": None,
            "zoneText": "短債年化停泊・左側低接預備金",
            "factorsSummary": f"類現金停泊基準 · CNN {cnn_score:.0f}({cnn_zh}) · VIX {vix:.1f}",
            "rsi14": tech.get("rsi14"),
            "ma20": tech.get("ma20"),
            "ma60": tech.get("ma60"),
            "ma200": tech.get("ma200"),
            "targetMean": None,
        }
    if sym == "^VIX":
        if price >= 23:
            act, tn, zt = "高波警戒", "alert", ">23 嚴控槓桿・分批慢接"
            sc = 28
        elif price >= 18:
            act, tn, zt = "震盪升溫", "watch", "18–23 精選支撐・勿追高"
            sc = 50
        else:
            act, tn, zt = "低波平靜", "bull", "<18 風險偏好健康"
            sc = 72
        return {
            "isBenchmark": True,
            "score": sc,
            "action": act,
            "tone": tn,
            "buyLow": None,
            "buyHigh": None,
            "trimPrice": None,
            "inBuyZone": False,
            "distToBuyPct": None,
            "zoneText": zt,
            "factorsSummary": f"市場波動溫度計 · 50MA {tech.get('ma60') or '--'} · CNN {cnn_score:.0f}({cnn_zh})",
            "rsi14": tech.get("rsi14"),
            "ma20": tech.get("ma20"),
            "ma60": tech.get("ma60"),
            "ma200": tech.get("ma200"),
            "targetMean": None,
        }

    if price <= 0:
        return {
            "isBenchmark": False,
            "score": 50,
            "action": "區間觀望",
            "tone": "neutral",
            "buyLow": None,
            "buyHigh": None,
            "trimPrice": None,
            "inBuyZone": False,
            "distToBuyPct": None,
            "zoneText": "--",
            "factorsSummary": "",
        }

    is_leveraged = sym in ("TQQQ", "SOXL", "UCO", "00631L.TW")
    is_turnaround = sym in ("INTC",)
    is_defensive_etf = sym in ("IAU", "00878.TW")
    is_broad_etf = sym in ("VOO", "QQQ", "SPY", "IVV", "VTI", "VT", "0050.TW", "006208.TW", "0052.TW")
    is_crypto = sym in ("IBIT", "MSTR", "COIN")
    is_commodity = sym in ("CL=F",)

    ma20 = float(tech.get("ma20") or price)
    ma60 = float(tech.get("ma60") or ma20)
    ma200 = float(tech.get("ma200") or ma60)
    rsi14 = float(tech.get("rsi14") if tech.get("rsi14") is not None else 50.0)
    atr14 = float(tech.get("atr14") or (price * (0.012 if is_defensive_etf else 0.024)))
    low20d = float(tech.get("low20d") or price * 0.94)
    high20d = float(tech.get("high20d") or price * 1.06)
    low60d = float(tech.get("low60d") or low20d)
    high60d = float(tech.get("high60d") or high20d)
    bb_lower = float(tech.get("bbLower") or (ma20 - 1.8 * atr14))
    bb_upper = float(tech.get("bbUpper") or (ma20 + 1.8 * atr14))

    vs_ma20 = (price - ma20) / ma20 * 100.0 if ma20 > 0 else 0.0
    vs_ma60 = (price - ma60) / ma60 * 100.0 if ma60 > 0 else 0.0
    vs_ma200 = (price - ma200) / ma200 * 100.0 if ma200 > 0 else 0.0

    # 1. Calibrated Sweet-Spot Left-Side Dip Score (rewards healthy pullback, penalizes broken-MA200 knives)
    def _clamp(val: float, lo: float, hi: float) -> float:
        return max(lo, min(hi, val))

    beta_mult = 1.45 if is_broad_etf else 1.0
    score = 46.0
    # Sweet-spot MA60 pullback (caps reward around -18% so -40% crash doesn't keep adding points)
    eff_dip60 = _clamp(-vs_ma60 * beta_mult, -15.0, 18.0)
    score += _clamp(eff_dip60 * 0.50, -8.5, 9.0)
    # RSI oversold sweet spot
    score += _clamp((48.0 - rsi14) * 0.45, -10.0, 10.0)
    # 52W drawdown sweet spot (-10% to -30% ideal; diminishing past -30% to avoid catching structural breakdowns)
    if dd52w >= -30.0:
        score += _clamp((-dd52w - (3.0 if is_broad_etf else 5.0)) * 0.24 * beta_mult, -4.0, 6.0)
    else:
        score += max(0.0, 6.0 - (-dd52w - 30.0) * 0.22)

    # Structural Support vs Broken Trend / Falling Knife (MA200)
    broken_trend = (not is_broad_etf) and (vs_ma200 <= -15.0) and (ma20 < ma60)
    severe_knife = (not is_broad_etf) and (vs_ma200 <= -25.0 or dd52w <= -40.0)
    if is_broad_etf:
        if vs_ma200 <= 1.5:
            score += 5.5
        elif vs_ma200 <= 5.0:
            score += 2.0
    else:
        if -10.0 <= vs_ma200 <= 3.5:
            # Textbook MA200 institutional support test
            score += 4.5
        elif vs_ma200 < -15.0:
            # Broken MA200 falling-knife drag
            score -= _clamp((-vs_ma200 - 15.0) * 0.55, 0.0, 13.0)
            if ma20 < ma60:
                score -= 3.0

    # 2. Valuation & Wall Street Consensus (haircut stale analyst targets during broken trends!)
    target_mean = consensus.get("targetMean")
    rec_mean = consensus.get("recommendationMean")
    fwd_pe = consensus.get("forwardPE") or q_raw.get("forwardPE")
    upside_pct: float | None = None
    val_note = ""
    has_own_pe_anchor = False

    if target_mean and target_mean > 0:
        upside_pct = (target_mean - price) / price * 100.0
        up_weight = 0.05 if broken_trend else 0.12
        score += _clamp((upside_pct - 12.0) * up_weight, -6.0, 5.5)
        rec_zh = "強力買進" if (rec_mean and rec_mean <= 1.6) else ("買進" if (rec_mean and rec_mean <= 2.2) else "中性持有")
        if rec_mean:
            rec_scale = 2.5 if broken_trend else 4.5
            score += _clamp((2.05 - rec_mean) * rec_scale, -5.0, 3.0)
        t_str = f"NT${int(round(target_mean)):,}" if is_tw else f"${target_mean:.0f}"
        val_note = f"機構目標 {t_str}({upside_pct:+.0f}%·{rec_zh})"
    else:
        idx_map = {
            "VOO": "^GSPC",
            "QQQ": "^NDX",
            "TQQQ": "^NDX",
            "0050.TW": "0050.TW",
            "006208.TW": "0050.TW",
            "0052.TW": "0052.TW",
        }
        pe_ref = (index_vals or {}).get(idx_map.get(sym, ""))
        if pe_ref:
            has_own_pe_anchor = True
            pe_diff = float(pe_ref.get("diffPct") or 0.0)
            score += _clamp(-pe_diff * 0.42, -6.0, 7.5)
            avg_anchor = pe_ref.get("avg10yPe") or pe_ref.get("avg5yPe") or pe_ref.get("avg3yPe")
            anchor_lbl = "10年均" if pe_ref.get("avg10yPe") else "5年均"
            val_note = f"指數TTM PE {pe_ref['currentPe']:.1f}x({anchor_lbl}{avg_anchor:.1f}x)"

    if fwd_pe is not None and isinstance(fwd_pe, (int, float)) and fwd_pe > 0:
        if fwd_pe <= 16.0 and not broken_trend:
            score += 2.0
        elif fwd_pe >= 70.0:
            score -= 3.5

    # 3. Macro & Contrarian Sentiment (CNN + TW 5Y PE + VIX pace control)
    cnn_weight = 0.16 if not is_tw else 0.10
    score += _clamp((50.0 - cnn_score) * cnn_weight, -5.0, 5.0)

    if is_tw and (index_vals or {}).get("^TWII"):
        tw_pe_diff = float(index_vals["^TWII"].get("diffPct") or 0.0)
        tw_pe_w = 0.08 if has_own_pe_anchor else 0.18
        score += _clamp(-tw_pe_diff * tw_pe_w, -5.5, 4.0)

    score += _clamp((50.0 - net_buy) * 0.10, -2.5, 2.5)

    # VIX high-volatility pacing on single stocks (broad ETFs & defensive hedges are spared)
    if vix >= 23.0 and not is_broad_etf and not is_defensive_etf:
        score -= 3.5

    # 4. 6H News Catalyst & Active Crisis Guardrail (catches crises even on dead-cat bounce days!)
    hl_text = " ".join(str(h.get("title") or "") for h in (headlines or [])[:3]).lower()
    has_neg_shock = any(k in hl_text for k in SHOCK_NEG_KEYWORDS)
    has_pos_cat = any(k in hl_text for k in SHOCK_POS_KEYWORDS)
    event_risk = False
    if has_neg_shock and (chg <= -2.5 or (dd52w <= -25.0 and vs_ma200 <= -15.0)):
        event_risk = True
        score = min(score - 12.0, 40.0)
    elif has_pos_cat and chg > -1.0 and not broken_trend:
        score += 2.0

    # 5. Intraday Chase ("買黑不買紅") & Active Waterfall Guardrails
    vol_ratio = float(quote_obj.get("_volBuyRatio6h", 0.5))
    chase_alert = False
    if chg >= 4.0 and not is_broad_etf:
        chase_alert = True
        score = min(score - _clamp((chg - 3.0) * 2.2, 4.0, 14.0), 60.0)
    elif chg <= -4.0 and not is_broad_etf:
        score -= _clamp((-chg - 3.0) * 1.6, 3.0, 8.0)
    elif vol_ratio >= 0.58 and vs_ma20 <= 0 and not broken_trend:
        score += 1.5

    # Compute Concrete Left-Side Dip-Buy Zone & Resistance/Trim Price BEFORE final zone-alignment check
    atr_eff = max(atr14, price * (0.010 if is_defensive_etf else 0.018))
    if is_leveraged:
        raw_buy_hi = min(price * 0.94, low20d * 0.99)
        raw_buy_lo = raw_buy_hi - max(1.8 * atr_eff, raw_buy_hi * 0.08)
        raw_trim = max(price * 1.12, min(ma20 * 1.06, high20d * 1.02))
    else:
        in_pullback = (price <= ma20 * 1.008) and (
            price <= ma60 * 1.02 or rsi14 <= 44.0 or dd52w <= -10.0
        )
        if in_pullback:
            near_cap = min(price * 1.012, ma20 * 1.01) if ma20 > price * 0.95 else price * 1.01
            raw_buy_hi = max(price * 0.992, near_cap)
            ladder_depth = max(1.6 * atr_eff, price * (0.032 if is_defensive_etf else 0.052))
            floor_cand = min(low20d * 0.97, low60d * 0.98)
            raw_buy_lo = max(raw_buy_hi - ladder_depth * 1.35, min(raw_buy_hi - ladder_depth, floor_cand))
            if raw_buy_lo >= raw_buy_hi * 0.975:
                raw_buy_lo = raw_buy_hi * 0.95
        else:
            sup_cands = [x for x in (ma20, ma60, ma200, bb_lower, low20d) if price * 0.78 <= x <= price * 0.985]
            raw_buy_hi = max(sup_cands) if sup_cands else (price - max(1.3 * atr_eff, price * 0.04))
            ladder_depth = max(1.5 * atr_eff, raw_buy_hi * (0.03 if is_defensive_etf else 0.045))
            raw_buy_lo = raw_buy_hi - ladder_depth

        res_cands = [
            x
            for x in (ma20, ma60, ma200, high20d, high60d, bb_upper, target_mean)
            if x is not None and x >= max(price, raw_buy_hi) * 1.06
        ]
        if res_cands:
            res_cands.sort()
            raw_trim = res_cands[min(1, len(res_cands) - 1)]
            if target_mean and target_mean > raw_buy_hi * 1.08:
                raw_trim = min(raw_trim, target_mean)
        else:
            raw_trim = max(price, raw_buy_hi) + max(2.2 * atr_eff, price * 0.09)

    buy_lo = _round_zone_price(max(raw_buy_lo, price * 0.55), is_tw)
    buy_hi = _round_zone_price(max(raw_buy_hi, buy_lo * 1.025), is_tw)
    if buy_lo >= buy_hi:
        buy_lo = _round_zone_price(buy_hi * 0.95, is_tw)
    trim_p = _round_zone_price(max(raw_trim, buy_hi * 1.08), is_tw)

    in_buy_zone = price <= buy_hi * 1.005
    dist_to_buy_pct = round(((price - buy_hi) / buy_hi * 100.0) if buy_hi > 0 else 0.0, 1)

    # Zone-alignment & Iron CRO Guardrails (warning labels ALWAYS match low stars <= 2.0★!)
    if not in_buy_zone and dist_to_buy_pct > 0.5:
        score = min(score - min(8.5, dist_to_buy_pct * 1.4), 69.0)

    if is_leveraged:
        if chg >= 3.5:
            score = min(score, 32.0)
            action, tone = "急彈調節", "watch"
        elif in_buy_zone and vix < 23.0 and chg > -3.5:
            score = min(score, 56.0)
            action, tone = "極深試釣", "watch"
        else:
            score = min(score, 36.0 if (vix >= 23.0 or chg <= -3.5) else 42.0)
            action, tone = ("槓桿忌追高" if is_tw else "高波禁追刀"), "alert"
    elif event_risk:
        score = min(score, 40.0)
        action, tone = "利空等止跌", "alert"
    elif is_commodity:
        score = min(score, 58.0)
        if chg >= 2.0:
            score = min(score, 38.0)
            action, tone = "油價衝高", "alert"
        else:
            action, tone = ("油價回落", "low") if chg <= -1.5 else ("通膨觀察", "neutral")
    elif severe_knife and (chg <= -2.5 or rsi14 < 25.0):
        score = min(score, 52.0)
        action, tone = "深跌等止跌", "watch"
    elif is_crypto and dd52w <= -35.0:
        score = min(score, 56.0)
        action, tone = "深跌觀察", "watch"
    elif chase_alert:
        action, tone = "急漲勿追", "watch"
    else:
        if is_turnaround:
            score = min(score, 56.0)
        if severe_knife:
            score = min(score, 66.0)
        elif broken_trend:
            score = min(score, 75.0)
        if chg <= -3.5 and not is_broad_etf:
            score = min(score, 77.0)

        # Reserve "過熱警戒 (<34)" strictly for genuinely overbought / extended names
        is_truly_overheated = (rsi14 >= 65.0) or (vs_ma60 >= 12.0) or (dd52w >= -4.0 and vs_ma20 >= 4.0)
        if not is_truly_overheated and score < 36.0:
            score = 36.0 + max(0.0, min(6.0, (-dd52w - 8.0) * 0.25))

        sc_chk = int(round(_clamp(score, 12.0, 92.0)))
        if sc_chk >= 78 and in_buy_zone:
            action, tone = "左側低接", "bargain"
        elif sc_chk >= 66:
            action, tone = ("分批佈局", "low") if in_buy_zone else ("拉回待接", "low")
        elif sc_chk >= 55:
            action, tone = ("支撐觀察", "neutral") if in_buy_zone else ("區間觀望", "neutral")
        elif sc_chk >= 44:
            action, tone = "區間觀望", "neutral"
        elif sc_chk >= 34:
            action, tone = "偏高・等回", "high"
        else:
            action, tone = "過熱警戒", "expensive"

    final_score = int(round(_clamp(score, 12.0, 92.0)))

    lo_s = _fmt_zone_num(buy_lo, is_tw)
    hi_s = _fmt_zone_num(buy_hi, is_tw).lstrip("$")
    tr_s = _fmt_zone_num(trim_p, is_tw)
    zone_text = f"接 {lo_s}–{hi_s} ｜ 壓 {tr_s}"

    # Detailed factor explanation for expanded row drawer
    f_parts = [f"CNN {cnn_score:.0f}({cnn_zh})", f"RSI {rsi14:.0f}"]
    ma_str = (
        f"MA60 {int(round(ma60)):,}/MA200 {int(round(ma200)):,}"
        if is_tw and ma60 >= 100
        else (f"MA60 {ma60:.1f}/MA200 {ma200:.1f}" if is_tw else f"MA60 ${ma60:.0f}/MA200 ${ma200:.0f}")
    )
    f_parts.append(ma_str)
    if broken_trend:
        f_parts.append(f"破年線{vs_ma200:.0f}%控速")
    if val_note:
        f_parts.append(val_note)
    f_parts.append(f"6H網友 買{net_buy}%/賣{net_sell}%")

    return {
        "isBenchmark": False,
        "score": final_score,
        "action": action,
        "tone": tone,
        "buyLow": buy_lo,
        "buyHigh": buy_hi,
        "trimPrice": trim_p,
        "inBuyZone": in_buy_zone,
        "distToBuyPct": dist_to_buy_pct,
        "eventRisk": event_risk,
        "brokenTrend": broken_trend,
        "severeKnife": severe_knife,
        "zoneText": zone_text,
        "factorsSummary": " · ".join(f_parts),
        "rsi14": round(rsi14, 1),
        "ma20": tech.get("ma20"),
        "ma60": tech.get("ma60"),
        "ma200": tech.get("ma200"),
        "targetMean": round(target_mean, 2) if target_mean else None,
        "upsidePct": round(upside_pct, 1) if upside_pct is not None else None,
    }


def build_stock_insight(
    yc: YahooClient,
    item_cfg: dict,
    quote_obj: dict,
    apewisdom: dict[str, dict],
    q_raw: dict | None = None,
    cnn_fg: dict | None = None,
    vix_val: float = 20.0,
    index_vals: dict[str, dict] | None = None,
    is_tw: bool = False,
) -> tuple[str, dict]:
    sym = item_cfg["symbol"]
    must_kw = item_cfg.get("mustMatch") or []
    excl_kw = [str(x).lower() for x in (item_cfg.get("excludeKeywords") or [])]

    def _filter_excl(items: list[dict]) -> list[dict]:
        if not excl_kw:
            return items
        out = []
        for it in items:
            t_low = str(it.get("title") or "").lower()
            if any(bad in t_low for bad in excl_kw):
                # Allow only if explicit AMD / Lisa Su is also mentioned alongside SMCI
                if sym == "AMD" and ("amd" in t_low or "蘇姿丰" in t_low):
                    out.append(it)
                continue
            out.append(it)
        return out

    q_raw = q_raw or {}
    cnn_fg = cnn_fg or {}
    index_vals = index_vals or {}
    tech = compute_technicals_1y(yc, sym, q_raw)
    consensus = yc.get_quote_summary(sym)

    tw_6h = _filter_excl(fetch_google_news_rss(f"({item_cfg['twQuery']}) when:6h", "zh-TW", max_age_hours=6.5, must_match=must_kw))
    yh_6h = _filter_excl(fetch_yahoo_ticker_rss(sym, max_age_hours=6.5, must_match=must_kw))
    en_6h = _filter_excl(fetch_google_news_rss(f"({item_cfg['enQuery']}) when:6h", "en-US", max_age_hours=6.5, must_match=must_kw))

    en_merged = yh_6h + en_6h
    en_merged.sort(key=lambda x: x["pubTs"], reverse=True)

    raw_texts_for_sentiment = [x["title"] for x in tw_6h[:10]] + [x["title"] for x in en_merged[:10]]

    selected: list[dict] = []
    tw_non_blog = [x for x in tw_6h if x["source"] not in BLOG_SOURCES]
    tw_sorted = sorted(tw_non_blog, key=lambda x: (x["tier"], x["pubTs"]), reverse=True)
    for it in tw_sorted:
        entry = _format_translated_headline_entry(it, within_6h=True)
        if not entry:
            continue
        if any(title_similarity(entry["title"], s["title"]) > 0.42 for s in selected):
            continue
        selected.append(entry)
        if len(selected) >= 3:
            break

    if len(selected) < 3:
        for it in en_merged:
            if it["source"] in BLOG_SOURCES:
                continue
            entry = _format_translated_headline_entry(it, within_6h=True)
            if not entry:
                continue
            if any(title_similarity(entry["title"], s["title"]) > 0.42 for s in selected):
                continue
            selected.append(entry)
            if len(selected) >= 3:
                break

    if len(selected) == 0:
        fallback_pool = _filter_excl(
            fetch_google_news_rss(f"({item_cfg['twQuery']}) when:1d", "zh-TW", max_age_hours=36.0, must_match=must_kw)
            + fetch_yahoo_ticker_rss(sym, max_age_hours=48.0, must_match=must_kw)
        )
        for it in fallback_pool:
            if it["source"] in BLOG_SOURCES:
                continue
            entry = _format_translated_headline_entry(it, within_6h=False)
            if not entry:
                continue
            if any(title_similarity(entry["title"], s["title"]) > 0.42 for s in selected):
                continue
            raw_texts_for_sentiment.append(it["title"])
            selected.append(entry)
            if len(selected) >= 2:
                break

    weighted_scores: list[tuple[float, float]] = []
    detail_parts: list[str] = []

    news_ratio, _ = score_headlines_sentiment(raw_texts_for_sentiment)
    if news_ratio is not None:
        weighted_scores.append((news_ratio, 0.30))

    ptt_ratio, _ = fetch_ptt_sentiment(item_cfg["pttKey"])
    if ptt_ratio is not None:
        weighted_scores.append((ptt_ratio, 0.20))
        detail_parts.append(f"社群討論 {round(ptt_ratio * 100)}%偏多")

    opt_call_ratio, _ = yc.get_option_call_ratio(sym)
    if opt_call_ratio is not None:
        adj_opt = min(0.90, max(0.10, 0.50 + (opt_call_ratio - 0.53) * 1.15))
        weighted_scores.append((adj_opt, 0.30))
        detail_parts.append(f"買權成交比 {round(opt_call_ratio * 100)}%")

    vol_ratio = float(quote_obj.get("_volBuyRatio6h", 0.5))
    chg_pct = float(quote_obj.get("changePct", 0.0))
    price_bias = min(0.84, max(0.16, 0.50 + (chg_pct / 16.0)))
    flow_score = 0.55 * vol_ratio + 0.45 * price_bias

    aw = apewisdom.get(sym.replace("^", ""))
    if aw and aw.get("mentions"):
        m_now = aw.get("mentions") or 0
        m_prev = aw.get("mentions_24h_ago") or m_now
        buzz_growth = (m_now - m_prev) / max(m_prev, 10)
        flow_score = min(0.88, max(0.12, flow_score + buzz_growth * (0.06 if chg_pct >= 0 else -0.06)))
        detail_parts.append(f"Reddit熱度 #{aw['rank']}")

    weighted_scores.append((flow_score, 0.25))
    detail_parts.append(f"6H主動買盤 {round(vol_ratio * 100)}%")

    total_w = sum(w for _, w in weighted_scores)
    raw_buy = sum(val * w for val, w in weighted_scores) / total_w if total_w else 0.5
    buy_pct = int(round(min(88.0, max(12.0, raw_buy * 100.0))))
    if buy_pct == 50:
        buy_pct = 51 if chg_pct >= 0 else 49
    sell_pct = 100 - buy_pct

    if buy_pct >= 65:
        mood_label = "想買居多"
    elif buy_pct > 50:
        mood_label = "想買略多"
    elif sell_pct >= 65:
        mood_label = "想賣居多"
    else:
        mood_label = "想賣略多"

    return sym, {
        "headlines": selected,
        "sentiment": {
            "buyPct": buy_pct,
            "sellPct": sell_pct,
            "dominant": "buy" if buy_pct > 50 else "sell",
            "label": mood_label,
            "summary": " · ".join(detail_parts[:3]),
        },
        "cioSignal": compute_left_side_cio_signal(
            item_cfg=item_cfg,
            quote_obj=quote_obj,
            q_raw=q_raw,
            tech=tech,
            consensus=consensus,
            headlines=selected,
            sentiment={
                "buyPct": buy_pct,
                "sellPct": sell_pct,
                "summary": " · ".join(detail_parts[:3]),
            },
            cnn_fg=cnn_fg,
            vix=vix_val,
            index_vals=index_vals,
            is_tw=is_tw,
        ),
    }


WATCHLIST_CIO_PROFILES: dict[str, dict] = {
    "VOO": {
        "role": "S&P 500 大盤核心",
        "style": "index",
        "pairGroup": "us_index",
        "thesis": "美國前 500 大龍頭市值加權基準，拉回即為中長線定期與分批建倉首選。",
    },
    "QQQ": {
        "role": "那指 100 成長基準",
        "style": "index",
        "pairGroup": "us_index",
        "thesis": "大型科技與 AI 權值指標，適合順勢配置或大盤明顯回檔時分批承接。",
    },
    "TQQQ": {
        "role": "那指 3 倍做多槓桿",
        "style": "leveraged",
        "pairGroup": "leveraged",
        "thesis": "日內 3 倍複利槓桿具高波動耗損（Volatility Decay），僅宜極短線順勢或止穩後小倉波段。",
    },
    "SOXL": {
        "role": "費半 3 倍做多槓桿",
        "style": "leveraged",
        "pairGroup": "leveraged",
        "thesis": "半導體 3 倍槓桿日內劇烈震盪，急跌切忌盲目接刀，務必等費半權值止穩再觀察。",
    },
    "UCO": {
        "role": "原油 2 倍做多槓桿",
        "style": "leveraged",
        "pairGroup": "oil",
        "thesis": "追蹤兩倍原油槓桿與期貨正逆價差損耗，僅適合作為短線事件型通膨避險工具。",
    },
    "GOOG": {
        "role": "AI 搜尋・雲端 ＆ TPU 核心",
        "style": "core_tech",
        "pairGroup": None,
        "thesis": "自研 TPU 晶片降低外購 GPU 依賴、雲端與搜尋現金流護城河深厚，估值相對具防禦支撐。",
    },
    "MSFT": {
        "role": "企業雲端與 AI 軟體龍頭",
        "style": "core_tech",
        "pairGroup": None,
        "thesis": "Azure 與企業訂閱現金流穩健，非基本面短期利空引發之急跌往往提供中長線折價買點。",
    },
    "META": {
        "role": "AI 廣告變現與開源生態",
        "style": "core_tech",
        "pairGroup": None,
        "thesis": "AI 精準廣告推升利潤率與自由現金流，震盪期高 Beta 屬性常創造波段承接與收租空間。",
    },
    "TSLA": {
        "role": "實體 AI・Robotaxi 高波標的",
        "style": "high_beta_tech",
        "pairGroup": None,
        "thesis": "高隱含波動率 (IV) 與情緒擺盪劇烈，適合紀律區間操作或賣方收租策略，忌追高殺低。",
    },
    "SPCX": {
        "role": "SpaceX 太空探索主題",
        "style": "thematic",
        "pairGroup": None,
        "thesis": "星鏈與航太龍頭題材彈性極高、同步伴隨估值與融資波動，適合右側順勢小倉參與。",
    },
    "TSM": {
        "role": "先進製程與 CoWoS 獨佔樞紐",
        "style": "core_semi",
        "pairGroup": None,
        "thesis": "無論 GPU 或雲端巨頭自研 ASIC 誰勝出，3/2 奈米與先進封裝訂單皆由台積電獨攬。",
    },
    "NVDA": {
        "role": "AI 算力晶片霸主",
        "style": "high_beta_semi",
        "pairGroup": None,
        "thesis": "資料中心算力市佔核心，惟高基期與財測/治理訊息易放大單日振幅，宜等站穩均價再行動。",
    },
    "AVGO": {
        "role": "客製化 AI ASIC ＆ 網通龍頭",
        "style": "core_semi",
        "pairGroup": None,
        "thesis": "雲端大廠擴大自研 ASIC 與高速光網升級之核心贏家，兼具網通現金流與高韌性。",
    },
    "AMD": {
        "role": "資料中心 GPU 第二供應商",
        "style": "high_beta_semi",
        "pairGroup": None,
        "thesis": "受惠雲端分散算力採購，但估值對毛利率與伺服器成長預期敏感，宜等均線止穩介入。",
    },
    "MU": {
        "role": "HBM 高頻寬記憶體循環龍頭",
        "style": "high_beta_semi",
        "pairGroup": None,
        "thesis": "HBM 需求帶動獲利循環同時具高振幅特性，急漲急跌時務必分批節奏操作。",
    },
    "INTC": {
        "role": "晶圓代工轉型觀察股",
        "style": "turnaround",
        "pairGroup": None,
        "thesis": "先進代工轉型仍處良率與現金流驗證期，波動劇烈且缺乏趨勢護城河，維持低權重追蹤。",
    },
    "IAU": {
        "role": "實體黃金通膨與避險資產",
        "style": "hedge",
        "pairGroup": None,
        "thesis": "與科技權值相關性低，適合作為實質利率波動與股市震盪期間的資產配置穩定器。",
    },
    "IBIT": {
        "role": "比特幣現貨 ETF",
        "style": "crypto",
        "pairGroup": None,
        "thesis": "全球美元流動性與風險偏好放大器，振幅遠超納指，宜嚴設部位上限並追蹤 ETF 資金流向。",
    },
    "CL=F": {
        "role": "WTI 輕原油宏觀通膨指標",
        "style": "commodity",
        "pairGroup": "oil",
        "thesis": "能源價格直接牽動通膨黏著度與聯準會政策路徑，急漲易壓抑科技成長股估值倍數。",
    },
}

CIO_CATALYST_KEYWORDS = (
    "當機", "癱瘓", "故障", "辭職", "卸任", "換帥", "拒絕", "封殺", "禁令", "出口",
    "關稅", "反壟斷", "訴訟", "調查", "財報", "財測", "上修", "下修", "調升", "降評",
    "融資", "擴建", "13f", "勞資", "暴跌", "飆漲", "風波", "警鐘", "危機", "outage",
    "resign", "ban", "export", "antitrust", "earnings", "guidance", "downgrade", "upgrade", "tariff",
)

CIO_HEADLINE_NOISE = (
    "油菜籽", "中油", "92無鉛", "95無鉛", "印度 vix", "台股盤中", "連接器大廠", "概念股",
)


def _clean_cio_headline(sym: str, headlines: list[dict], used_titles: set[str] | None = None) -> dict | None:
    for h in headlines or []:
        t = (h.get("title") or "").strip()
        if not t:
            continue
        if used_titles is not None and t in used_titles:
            continue
        low = t.lower()
        if any(bad in low for bad in CIO_HEADLINE_NOISE):
            continue
        if sym in ("CL=F", "UCO") and not any(k in low for k in ("原油", "油價", "wti", "opec", "crude", "oil", "brent")):
            continue
        return h
    return None


def build_cio_advisory(
    indices_data: list[dict],
    stocks_quotes: list[dict],
    stock_insights: dict[str, dict],
    cnn_fg: dict | None = None,
    index_vals: dict[str, dict] | None = None,
) -> dict:
    """Generates dynamic, left-side dip-buyer Top-6 Watchlist CIO & CRO recommendations."""
    s_map = {s["symbol"]: s for s in stocks_quotes}
    i_map = {x["symbol"]: x for x in indices_data}
    cnn_fg = cnn_fg or {}
    index_vals = index_vals or {}

    vix_q = s_map.get("^VIX", {})
    vix = float(vix_q.get("price") or 18.0)
    vix_chg = float(vix_q.get("changePct") or 0.0)
    spx_chg = float(i_map.get("^GSPC", {}).get("changePct") or 0.0)
    ixic_chg = float((i_map.get("^NDX") or i_map.get("^IXIC") or {}).get("changePct") or 0.0)
    boxx_p = float(s_map.get("BOXX", {}).get("price") or 119.0)
    oil_q = s_map.get("CL=F", {})
    oil_p = float(oil_q.get("price") or 0.0)
    oil_chg = float(oil_q.get("changePct") or 0.0)
    cnn_s = cnn_fg.get("score")
    cnn_zh = cnn_fg.get("ratingZh", "")
    spx_pe = index_vals.get("^GSPC") or {}
    macro_tag = ""
    if cnn_s is not None:
        macro_tag += f"CNN 恐懼貪婪指數報 {float(cnn_s):.0f}（{cnn_zh}）"
    if spx_pe.get("currentPe") and (spx_pe.get("avg10yPe") or spx_pe.get("avg5yPe") or spx_pe.get("avg3yPe")):
        sep = "、" if macro_tag else ""
        spx_avg10 = spx_pe.get("avg10yPe")
        spx_avg5 = spx_pe.get("avg5yPe") or spx_pe.get("avg3yPe")
        erp_txt = f"、ERP {spx_pe['erpPct']:+.1f}%" if spx_pe.get("erpPct") is not None else ""
        ref_txt = f"10年均 {spx_avg10:.1f}x / 5年均 {spx_avg5:.1f}x" if spx_avg10 else f"5年均 {spx_avg5:.1f}x"
        macro_tag += f"{sep}標普 TTM PE {spx_pe['currentPe']:.1f}x（{ref_txt}{erp_txt}，{spx_pe['status']}）"
    macro_prefix = f"{macro_tag}。" if macro_tag else ""

    # 1. Macro & Volatility Regime Verdict (left-side dip-buyer framework)
    if vix >= 23:
        regime_tag = f"高波動謹慎期 (VIX {vix:.2f})"
        regime_tone = "caution"
        regime_summary = (
            f"{macro_prefix}VIX 處於 {vix:.2f} ({vix_chg:+.2f}%) 高波動區，標普 {spx_chg:+.2f}%、那指 {ixic_chg:+.2f}%。"
            f"高 IV 環境嚴禁追價 3 倍槓桿 ETF（TQQQ/SOXL），資金宜以 BOXX (${boxx_p:.2f}) 作緩衝，嚴守左側紀律分批低接已落入支撐區之優質標的。"
        )
    elif vix >= 18:
        regime_tag = f"震盪分歧・精選標的期 (VIX {vix:.2f})"
        regime_tone = "neutral"
        regime_summary = (
            f"{macro_prefix}VIX 位於 {vix:.2f} ({vix_chg:+.2f}%)，標普 {spx_chg:+.2f}%、那指 {ixic_chg:+.2f}%，市場呈現板塊輪動與事件驅動分化。"
            f"WTI 原油報 ${oil_p:.2f} ({oil_chg:+.2f}%)；左側操作宜鎖定低接評分居前且回測支撐帶標的，避免在震盪中追高擴張槓桿。"
        )
    else:
        regime_tag = f"低波動順風期 (VIX {vix:.2f})"
        regime_tone = "bull"
        regime_summary = (
            f"{macro_prefix}VIX 回落至 {vix:.2f} ({vix_chg:+.2f}%) 穩定區間，標普 {spx_chg:+.2f}%、那指 {ixic_chg:+.2f}% 風險偏好健康。"
            "順勢抱牢核心部位，左側買盤耐心等待回測支撐區再行加碼，槓桿型 ETF 遇急漲則宜紀律落袋調節。"
        )

    # 2. Multi-Factor Scoring Across All Actionable Watchlist Symbols
    scored: list[dict] = []
    for sq in stocks_quotes:
        sym = sq["symbol"]
        if sym in ("^VIX", "BOXX"):
            continue
        prof = WATCHLIST_CIO_PROFILES.get(sym)
        if not prof:
            continue

        price = float(sq.get("price") or 0.0)
        if price <= 0:
            continue
        prev_c = float(sq.get("prevClose") or price)
        chg = float(sq.get("changePct") or 0.0)
        day_hi = float(sq.get("dayHigh") or price)
        day_lo = float(sq.get("dayLow") or price)
        high52 = max(float(sq.get("high52w") or price), price)

        dd52w = ((price - high52) / high52 * 100.0) if high52 > 0 else 0.0
        range_pct = ((day_hi - day_lo) / prev_c * 100.0) if (prev_c > 0 and day_hi > day_lo) else 0.0
        pos_in_day = ((price - day_lo) / (day_hi - day_lo)) if day_hi > day_lo else 0.5
        alpha_spx = chg - spx_chg

        ins = stock_insights.get(sym, {})
        sent = ins.get("sentiment") or {}
        buy_pct = int(sent.get("buyPct", 50))
        sell_pct = int(sent.get("sellPct", 50))
        top_hl = _clean_cio_headline(sym, ins.get("headlines") or [])

        style = prof["style"]
        score = 0.0

        # A. Daily price shock
        score += min(34.0, abs(chg) * 5.0)

        # B. Intraday volatility & genuine reversal fade/rebound
        is_intraday_fade = range_pct >= 3.2 and pos_in_day <= 0.25 and day_hi >= prev_c * 1.012 and chg > -4.5
        is_intraday_rebound = range_pct >= 3.2 and pos_in_day >= 0.75 and day_lo <= prev_c * 0.988 and chg < 4.5
        if range_pct >= 3.2:
            score += min(14.0, (range_pct - 2.2) * 3.2)
        if is_intraday_fade or is_intraday_rebound:
            score += 8.0

        # C. Relative alpha divergence vs S&P 500
        if abs(alpha_spx) >= 1.2:
            score += min(14.0, abs(alpha_spx) * 2.5)

        # D. 6H headline catalyst (skip turnaround secondary mentions unless sharp drop)
        has_urgent_news = False
        if top_hl:
            hl_low = top_hl.get("title", "").lower()
            has_urgent_news = any(k in hl_low for k in CIO_CATALYST_KEYWORDS)
            if style == "turnaround" and "輝達" in hl_low and abs(chg) < 4.0:
                has_urgent_news = False
            if has_urgent_news:
                score += 16.0
            elif top_hl.get("within6h"):
                score += 6.0

        # E. Sentiment extremes / contrarian divergence
        max_sent = max(buy_pct, sell_pct)
        if max_sent >= 64:
            score += 8.0
        if (chg <= -1.5 and sell_pct >= 65) or (chg >= 1.5 and buy_pct >= 68):
            score += 4.0

        # F. Asset tier & 52-week strategic positioning
        if style == "index":
            if dd52w <= -5.0 or abs(chg) >= 1.2 or vix >= 22:
                score += 14.0
        elif style in ("core_tech", "core_semi"):
            score += 9.0
            if chg <= -1.5 and -32.0 <= dd52w <= -5.0:
                score += 5.0
        elif style in ("high_beta_tech", "high_beta_semi"):
            score += 4.0
            if sym == "NVDA":
                score += 6.0
        elif style == "turnaround":
            score -= 10.0
        elif style == "hedge":
            if (vix >= 22 and chg >= 0.5) or abs(chg) >= 2.0:
                score += 9.0
        elif style == "crypto":
            if abs(chg) >= 2.5:
                score += 6.0
        elif style == "leveraged":
            if abs(chg) >= 4.0 or range_pct >= 7.0:
                score += 6.0
            else:
                score -= 10.0
        elif style == "commodity":
            if abs(chg) >= 2.0:
                score += 6.0
            else:
                score -= 6.0

        # Build crisp, specific institutional recommendation based on live state
        action = "持續追蹤觀察"
        action_type = "hold"
        focus_tag = "核心觀察"
        detail_parts = []

        if style == "leveraged":
            if chg <= -3.5 or (is_intraday_fade and range_pct >= 6.0):
                action = "高波動警戒・禁追刀"
                action_type = "alert"
                focus_tag = "槓桿風控警示"
                detail_parts.append(
                    f"單日波幅達 {range_pct:.1f}%（區間 ${day_lo:.2f}–${day_hi:.2f}，距 52 週高點 {dd52w:.1f}%）。"
                    f"在 VIX {vix:.2f} 環境下多倍槓桿複利耗損驚人，嚴禁盤中急跌盲目攤平，務必待現股權值止跌出量後再評估。"
                )
            elif chg >= 3.5:
                action = "急彈調節・落袋減碼"
                action_type = "watch"
                focus_tag = "槓桿獲利管理"
                detail_parts.append(
                    f"單日強彈 {chg:+.2f}%（區間 ${day_lo:.2f}–${day_hi:.2f}），短線情緒快速升溫（想買 {buy_pct}%）。"
                    "槓桿 ETF 不宜長抱吃震盪耗損，建議逢急漲分批鎖定利潤、降回常規風險水位。"
                )
            else:
                action = "極端振幅・控管倉位"
                action_type = "alert" if range_pct >= 6.0 else "watch"
                focus_tag = "槓桿震盪提示"
                detail_parts.append(
                    f"盤中震幅高達 {range_pct:.1f}%（報 ${price:.2f}，距 52 週高點 {dd52w:.1f}%）。{prof['thesis']}"
                )
        elif style == "index":
            if dd52w <= -5.0 and chg <= -1.0:
                action = "估值修正・分批佈局點"
                action_type = "bull"
                focus_tag = "指數分批買點"
                detail_parts.append(
                    f"現價 ${price:.2f} 較 52 週高點 ${high52:.2f} 已回落 {dd52w:.1f}%（今日 {chg:+.2f}%），進入中長線指數折價擊球區。"
                    f"配合 BOXX (${boxx_p:.2f}) 現金緩衝，適合分 2–3 批紀律承接，保留空間因應 VIX {vix:.2f} 餘震。"
                )
            elif dd52w <= -5.0:
                action = "回測區間・分批承接"
                action_type = "bull"
                focus_tag = "指數長線買點"
                detail_parts.append(
                    f"報 ${price:.2f}（{chg:+.2f}%），仍處 52 週高點下方 {dd52w:.1f}% 的中期折價帶。{prof['thesis']}建議依預設跌幅階梯分批佈局。"
                )
            elif chg >= 1.5:
                action = "趨勢健康・勿追價"
                action_type = "hold"
                focus_tag = "大盤強勢"
                detail_parts.append(
                    f"單日走強 {chg:+.2f}%（想買 {buy_pct}%），大盤動能轉佳；建議維持既有配置，待回測均線再行加碼。"
                )
            else:
                action = "指數基準・按紀律配置"
                action_type = "hold"
                focus_tag = "大盤基準"
                detail_parts.append(
                    f"現報 ${price:.2f}（{chg:+.2f}%，距 52 週高點 {dd52w:.1f}%）。{prof['thesis']}"
                )
        elif style == "hedge":
            if chg <= -2.0:
                action = "避險資產回檔・等債息止穩"
                action_type = "watch"
                focus_tag = "避險資產異動"
                detail_parts.append(
                    f"黃金單日回落 {chg:+.2f}% 至 ${price:.2f}（距 52 週高點 {dd52w:.1f}%），反映強勢美元與實質利率重定價壓力。"
                    "建議等待美元與殖利率衝高鈍化後，再檢視低相關避險配置比例。"
                )
            elif chg >= 1.2:
                action = "避險買盤點火・發揮保護力"
                action_type = "bull"
                focus_tag = "抗震資金流"
                detail_parts.append(
                    f"逆勢走高 {chg:+.2f}%（領先標普 {alpha_spx:+.2f}%），發揮與科技股低相關之資產保護功能，可作為組合波動對沖錨點。"
                )
            else:
                action = "宏觀對沖觀察"
                action_type = "hold"
                focus_tag = "防禦配置"
                detail_parts.append(f"報 ${price:.2f}（{chg:+.2f}%）。{prof['thesis']}")
        elif style == "commodity":
            if chg >= 2.0:
                action = "油價衝高・警覺通膨回溫"
                action_type = "alert"
                focus_tag = "宏觀通膨警訊"
                detail_parts.append(
                    f"WTI 原油強升 {chg:+.2f}% 至 ${price:.2f}，能源漲勢恐推升通膨預期並壓抑聯準會寬鬆空間，需留意高估值科技股壓抑風險。"
                )
            else:
                action = "油價回落・通膨壓力緩解"
                action_type = "bull" if chg <= -1.5 else "hold"
                focus_tag = "能源與通膨訊號"
                detail_parts.append(
                    f"WTI 原油報 ${price:.2f}（{chg:+.2f}%，距 52 週高點 {dd52w:.1f}%），有利緩解終端通膨黏著疑慮，對成長股估值屬正面微風。"
                )
        elif style == "crypto":
            if chg <= -3.0:
                action = "高波回撤・嚴守倉位紀律"
                action_type = "watch"
                focus_tag = "加密流動性觀察"
                detail_parts.append(
                    f"單日下跌 {chg:+.2f}%（距 52 週高點 {dd52w:.1f}%），反映高 Beta 流動性資產同步承壓。宜待現貨 ETF 淨流入回穩且日 K 止跌再評估。"
                )
            elif chg >= 3.0:
                action = "資金回流・防短線震盪"
                action_type = "bull"
                focus_tag = "風險偏好領指標"
                detail_parts.append(
                    f"強漲 {chg:+.2f}% 領先大盤，風險偏好回暖；加密資產波動遠高於股市，建議維持嚴格部位上限與移動風險控管。"
                )
            else:
                action = "高波衛星觀察"
                action_type = "hold"
                focus_tag = "流動性指標"
                detail_parts.append(f"報 ${price:.2f}（{chg:+.2f}%）。{prof['thesis']}")
        else:
            # Individual equities (core_tech, core_semi, high_beta_tech, high_beta_semi, thematic, turnaround)
            is_moat = style in ("core_tech", "core_semi")
            if is_intraday_fade:
                action = "開高殺低・嚴禁接刀"
                action_type = "alert"
                focus_tag = "盤中反轉警示"
                detail_parts.append(
                    f"盤中劇烈反轉，從高點 ${day_hi:.2f} 回吐至 ${price:.2f}（低點 ${day_lo:.2f}，日內振幅 {range_pct:.1f}%，距 52 週高點 {dd52w:.1f}%）。"
                    f"{prof['thesis']}短線賣壓尚未宣洩完畢，宜靜待站回日內均價或收盤止穩。"
                )
            elif has_urgent_news and chg <= -2.0:
                action = "突發事件・靜待利空沉澱"
                action_type = "alert"
                focus_tag = "事件催化警戒"
                detail_parts.append(
                    f"受近期新聞事件牽動跌 {chg:+.2f}%（6H 想賣 {sell_pct}%，距 52 週高點 {dd52w:.1f}%）。"
                    f"{prof['thesis']}事件發酵期切忌搶反彈，待負面影響範圍釐清與量縮止跌再評估。"
                )
            elif chg <= -3.5:
                if is_moat:
                    action = "核心股急跌・觀察止跌分批"
                    action_type = "watch"
                    focus_tag = "優質股折價掃描"
                    detail_parts.append(
                        f"單日重挫 {chg:+.2f}%（距 52 週高點修正 {dd52w:.1f}%，想賣 {sell_pct}%）呈現情緒性宣洩。"
                        f"{prof['thesis']}待隔日開盤確認不再破低，可評估分批低接或於遠價外支撐區佈局。"
                    )
                else:
                    action = "高波急殺・等止穩訊號"
                    action_type = "alert"
                    focus_tag = "急跌風險警示"
                    detail_parts.append(
                        f"單日大跌 {chg:+.2f}%（振幅 {range_pct:.1f}%，距 52 週高點 {dd52w:.1f}%）。"
                        f"{prof['thesis']}高彈性個股下殺動能強，切忌左側重壓接刀。"
                    )
            elif chg >= 1.8 or (alpha_spx >= 1.2 and chg >= 0.35):
                if chg >= 3.2:
                    action = "強勢急拉・逢回再觀察"
                    action_type = "bull"
                    focus_tag = "強勢領漲焦點"
                    detail_parts.append(
                        f"放量領漲 {chg:+.2f}%（跑贏標普 {alpha_spx:+.2f}%，6H 想買 {buy_pct}%），資金集中度顯著優於大盤。"
                        f"{prof['thesis']}強勢股宜採回測短期均線分批追蹤，不追盤中高乖離。"
                    )
                else:
                    action = "相對抗跌・資金避風港"
                    action_type = "bull"
                    focus_tag = "相對強勢領頭"
                    detail_parts.append(
                        f"逆勢表現 {chg:+.2f}%（超越標普 {alpha_spx:+.2f}%），展現基本面防禦與買盤韌性（區間 ${day_lo:.2f}–${day_hi:.2f}）。"
                        f"{prof['thesis']}"
                    )
            elif is_intraday_rebound:
                action = "低檔承接・留意翻紅延續"
                action_type = "bull" if is_moat else "watch"
                focus_tag = "日內反彈訊號"
                detail_parts.append(
                    f"盤中自低點 ${day_lo:.2f} 強勢拉起至 ${price:.2f}（振幅 {range_pct:.1f}%），低接買盤積極進駐。"
                    f"{prof['thesis']}觀察能否站穩當日開盤價確認短線轉強。"
                )
            elif sell_pct >= 64 and chg < 0:
                action = "情緒悲觀・逆向追蹤支撐"
                action_type = "watch"
                focus_tag = "情緒極端背離"
                detail_parts.append(
                    f"6H 社群情緒偏空（想賣 {sell_pct}%），目前修正 {chg:+.2f}%（距 52 週高點 {dd52w:.1f}%）。"
                    f"{prof['thesis']}若無基本面惡化，過度悲觀往往孕育短線反彈契機，等待量縮確認即可。"
                )
            else:
                action = "關鍵價位觀察"
                action_type = "watch" if range_pct >= 3.0 else "hold"
                focus_tag = "焦點動態"
                detail_parts.append(
                    f"現價 ${price:.2f}（{chg:+.2f}%，振幅 {range_pct:.1f}%，距 52 週高點 {dd52w:.1f}%）。{prof['thesis']}"
                )

        scored.append(
            {
                "symbol": sym,
                "displaySymbol": sq.get("displaySymbol", sym),
                "name": sq.get("name", sym),
                "category": sq.get("category", "tech"),
                "price": round(price, 2),
                "changePct": round(chg, 2),
                "dd52w": round(dd52w, 1),
                "rangePct": round(range_pct, 1),
                "buyPct": buy_pct,
                "sellPct": sell_pct,
                "role": prof["role"],
                "pairGroup": prof["pairGroup"],
                "style": style,
                "focusTag": focus_tag,
                "score": round(score, 2),
                "action": action,
                "actionType": action_type,
                "detail": "".join(detail_parts),
                "_allHeadlines": ins.get("headlines") or [],
            }
        )

    scored.sort(key=lambda x: x["score"], reverse=True)

    # Pairwise & Sector Diversification Selection (Balanced Top 6)
    selected: list[dict] = []
    pair_counts: dict[str, int] = {}
    lev_count = 0
    semi_count = 0

    def _can_pick(item: dict) -> bool:
        pg = item["pairGroup"]
        if pg and pair_counts.get(pg, 0) >= 1:
            return False
        if item["style"] == "leveraged" and lev_count >= 1:
            return False
        if item["category"] == "semi" and semi_count >= 3:
            return False
        return True

    def _commit_pick(item: dict) -> None:
        nonlocal lev_count, semi_count
        selected.append(item)
        pg = item["pairGroup"]
        if pg:
            pair_counts[pg] = pair_counts.get(pg, 0) + 1
        if item["style"] == "leveraged":
            lev_count += 1
        if item["category"] == "semi":
            semi_count += 1

    # Always reserve 1 broad index anchor if VOO/QQQ shows pullback/volatility priority
    top_index = next((it for it in scored if it["style"] == "index"), None)
    if top_index and (top_index["dd52w"] <= -5.0 or abs(top_index["changePct"]) >= 1.2 or vix >= 22):
        _commit_pick(top_index)

    for item in scored:
        if any(x["symbol"] == item["symbol"] for x in selected):
            continue
        if not _can_pick(item):
            continue
        _commit_pick(item)
        if len(selected) >= 6:
            break

    # Ensure exactly 6 items if strict caps excluded too many
    if len(selected) < 6:
        chosen_syms = {x["symbol"] for x in selected}
        for item in scored:
            if item["symbol"] not in chosen_syms:
                selected.append(item)
                chosen_syms.add(item["symbol"])
                if len(selected) >= 6:
                    break

    # Re-sort selected 6 by signal priority score descending so TOP 1..6 reflects true priority rank
    selected.sort(key=lambda x: x["score"], reverse=True)

    used_hl_titles: set[str] = set()
    cards = []
    for idx, it in enumerate(selected[:6], start=1):
        clean_hl = _clean_cio_headline(it["symbol"], it["_allHeadlines"], used_hl_titles)
        if clean_hl and clean_hl.get("title"):
            used_hl_titles.add(clean_hl["title"])
        sig = (stock_insights.get(it["symbol"]) or {}).get("cioSignal") or {}
        cards.append(
            {
                "rank": idx,
                "symbol": it["symbol"],
                "displaySymbol": it["displaySymbol"],
                "name": it["name"],
                "price": it["price"],
                "changePct": it["changePct"],
                "dd52w": it["dd52w"],
                "rangePct": it["rangePct"],
                "buyPct": it["buyPct"],
                "sellPct": it["sellPct"],
                "cioScore": sig.get("score"),
                "cioAction": sig.get("action"),
                "zoneText": sig.get("zoneText", ""),
                "inBuyZone": bool(sig.get("inBuyZone", False)),
                "role": it["role"],
                "focusTag": it["focusTag"],
                "title": f"{it['displaySymbol']} {it['name']} (${it['price']:.2f})",
                "action": it["action"],
                "actionType": it["actionType"],
                "detail": it["detail"],
                "headlineTitle": clean_hl.get("title") if clean_hl else "",
                "headlineSource": clean_hl.get("source") if clean_hl else "",
                "headlineUrl": clean_hl.get("url") if clean_hl else "",
            }
        )

    # 3. Concise Watchlist Breadth & Anchor Summary
    tradable = [s for s in stocks_quotes if s["symbol"] not in ("^VIX", "BOXX")]
    up_cnt = sum(1 for s in tradable if float(s.get("changePct") or 0) > 0)
    down_cnt = sum(1 for s in tradable if float(s.get("changePct") or 0) < 0)
    best_s = max(tradable, key=lambda x: float(x.get("changePct") or 0), default=None)
    worst_s = min(tradable, key=lambda x: float(x.get("changePct") or 0), default=None)

    scanner_bullets = []
    if best_s and worst_s:
        scanner_bullets.append(
            f"觀察名單廣度：可交易標的 {len(tradable)} 檔中 {up_cnt} 檔上漲 / {down_cnt} 檔下跌"
            f"（最強：{best_s['displaySymbol']} {best_s['changePct']:+.2f}% ｜ 最弱：{worst_s['displaySymbol']} {worst_s['changePct']:+.2f}%）。"
        )
    scanner_bullets.append(
        f"波動與現金基準：VIX 報 {vix:.2f} ({vix_chg:+.2f}%)、停泊基準 BOXX 報 ${boxx_p:.2f}；"
        "以上前 6 大焦點完全依即時報價、52 週折價與 6H 頭條情緒動態排名，提供自選觀察名單操作參考。"
    )

    return {
        "regimeTag": regime_tag,
        "regimeTone": regime_tone,
        "regimeSummary": regime_summary,
        "cards": cards,
        "scannerBullets": scanner_bullets,
    }


TOP30_TECH_ENTITIES: list[tuple[str, str, list[str]]] = [
    ("AAPL", "蘋果", ["apple", "iphone", "ipad", "macbook", "蘋果", "庫克", "tim cook"]),
    ("MSFT", "微軟", ["microsoft", "azure", "outlook", "windows", "teams", "copilot", "微軟", "納德拉", "nadella"]),
    ("NVDA", "輝達", ["nvidia", "nvda", "blackwell", "rubin", "輝達", "黃仁勳", "jensen huang", "colette kress"]),
    ("GOOG", "Google", ["alphabet", "google", "waymo", "gemini", "youtube", "谷歌", "deepmind"]),
    ("AMZN", "亞馬遜", ["amazon", "aws", "亞馬遜", "jassy"]),
    ("META", "Meta", ["meta", "facebook", "instagram", "whatsapp", "llama", "祖克柏", "zuckerberg"]),
    ("TSLA", "特斯拉", ["tesla", "tsla", "cybercab", "robotaxi", "optimus", "特斯拉", "馬斯克", "musk"]),
    ("AVGO", "博通", ["broadcom", "avgo", "博通", "陳福陽", "hock tan"]),
    ("ORCL", "甲骨文", ["oracle", "orcl", "甲骨文", "艾利森", "ellison"]),
    ("NFLX", "Netflix", ["netflix", "nflx", "網飛"]),
    ("CRM", "Salesforce", ["salesforce", "benioff"]),
    ("AMD", "AMD", ["amd", "advanced micro", "超微", "蘇姿丰", "lisa su"]),
    ("CSCO", "思科", ["cisco", "csco", "思科"]),
    ("IBM", "IBM", ["ibm"]),
    ("PLTR", "Palantir", ["palantir", "pltr", "karp"]),
    ("NOW", "ServiceNow", ["servicenow"]),
    ("SPCX", "SpaceX", ["spacex", "spcx", "starlink", "starship", "星鏈", "星艦"]),
    ("UBER", "Uber", ["uber", "優步"]),
    ("INTU", "Intuit", ["intuit", "turbotax", "quickbooks"]),
    ("ADBE", "Adobe", ["adobe", "adbe", "firefly"]),
    ("QCOM", "高通", ["qualcomm", "qcom", "snapdragon", "高通"]),
    ("TXN", "德儀", ["texas instruments", "德州儀器", "德儀"]),
    ("AMAT", "應材", ["applied materials", "amat", "應用材料", "應材"]),
    ("MU", "美光", ["micron", "美光", "hbm"]),
    ("PANW", "PaloAlto", ["palo alto networks", "panw", "派拓"]),
    ("ANET", "Arista", ["arista networks", "anet"]),
    ("LRCX", "科林", ["lam research", "lrcx", "科林研發"]),
    ("KLAC", "科磊", ["kla corp", "klac", "科磊"]),
    ("CRWD", "CrowdStrike", ["crowdstrike", "crwd"]),
    ("INTC", "英特爾", ["intel", "intc", "英特爾", "陳立武", "lip-bu tan"]),
]

FLASH_FED_ENTITIES = [
    "聯準會", "鮑爾", "鮑威爾", "fomc", "federal reserve", "fed ", "fed官員", "powell",
]

FLASH_TECH_POLICY_KEYWORDS = [
    "晶片禁令", "晶片出口", "出口管制", "晶片關稅", "科技關稅", "美國商務部", "美國司法部",
]

FLASH_FOREIGN_CB_NOISE = [
    "英格蘭銀行", "英國央行", "歐洲央行", "日本央行", "日銀", "澳洲央行", "加拿大央行", "韓國央行",
]

FLASH_OUTAGE_KEYWORDS = [
    "當機", "大當機", "死機", "癱瘓", "斷線", "中斷", "藍白畫面", "故障", "駭客", "資安", "漏洞",
    "outage", "disruption", "restored", "cyberattack", "data breach", "service down",
]

FLASH_URGENT_KEYWORDS = FLASH_OUTAGE_KEYWORDS + [
    "升息", "降息", "升降息", "利率決議", "放鷹", "放鴿", "rate hike", "rate cut",
    "緊急", "辭職", "卸任", "換帥", "禁令", "出口管制", "反壟斷", "調查",
    "重挫", "暴跌", "飆漲", "財報", "上修", "下修", "財測",
]

FLASH_TW_LOCAL_NOISE = [
    "台股", "漲停", "跌停", "外資買超", "外資賣超", "投信", "三大法人",
    "0050", "00878", "00919", "00929", "00940", "緯創", "廣達", "技嘉", "鴻海",
    "奇鋐", "雙鴻", "老ai", "概念股", "台指期", "盤中速報",
]

FLASH_CLICKBAIT_NOISE = [
    "here's what", "here’s what", "what it does mean", "what to know", "what you need to know",
    "should you buy", "why i'm buying", "millionaire", "motley fool", "stocks to buy",
    "這對你來說意味著什麼", "該買嗎", "討論區", "股票評論", "股吧", "交流社區", "美元：", "匯市", "股價預測",
]

FLASH_BLOCKED_SOURCES = BLOG_SOURCES | {
    "Moomoo", "moomoo.com", "www.tmgm.com", "TMGM", "FXStreet", "DailyFX", "LiteFinance",
}

FLASH_EN_TRUSTED_SOURCES = {
    "WSJ", "The Wall Street Journal", "Reuters", "Bloomberg", "CNBC", "Yahoo Finance",
    "Financial Times", "Barron's", "MarketWatch", "TechCrunch", "The Verge", "AP News",
}

WATCHLIST_FLASH_TICKERS = {w["symbol"] for w in WATCHLIST if w["category"] in ("tech", "semi")}


def fetch_tech30_flash() -> list[dict]:
    """Fetches high-signal breaking news strictly relevant to Top-30 US Tech stocks & US Fed/Tech-Policy catalysts."""
    queries = [
        (
            '("聯準會" OR "鮑爾" OR "FOMC" OR "Fed" OR "晶片出口" OR "晶片禁令") (升息 OR 降息 OR 利率 OR 美股 OR 科技股 OR 晶片) when:2d',
            "zh-TW",
            36.0,
        ),
        (
            '("微軟" OR "蘋果" OR "Google" OR "亞馬遜" OR "Meta" OR "輝達" OR "特斯拉") ("當機" OR "死機" OR "癱瘓" OR "故障" OR "財報" OR "裁員" OR "收購" OR "禁令" OR "反壟斷" OR "重挫" OR "大漲") when:2d',
            "zh-TW",
            30.0,
        ),
        (
            '("蘋果" OR "微軟" OR "Google" OR "亞馬遜" OR "Meta" OR "博通" OR "甲骨文" OR "Netflix") (AI OR 晶片 OR 雲端 OR 財報 OR 股價) when:1d',
            "zh-TW",
            28.0,
        ),
        (
            '("超微" OR "AMD" OR "美光" OR "高通" OR "英特爾" OR "Palantir" OR "SpaceX" OR "思科" OR "Salesforce" OR "Adobe" OR "CrowdStrike") 美股 when:2d',
            "zh-TW",
            36.0,
        ),
        (
            '("Microsoft" OR "Azure" OR "AWS" OR "Google Cloud" OR "Apple" OR "Meta" OR "CrowdStrike" OR "Nvidia") (outage OR disruption OR restored OR antitrust OR export) when:2d',
            "en-US",
            30.0,
        ),
        (
            '("Federal Reserve" OR "Powell" OR "FOMC") ("rate hike" OR "rate cut" OR inflation) tech when:2d',
            "en-US",
            30.0,
        ),
    ]

    pool: list[dict] = []
    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as ex:
        futs = [ex.submit(fetch_google_news_rss, q, lang, max_h) for q, lang, max_h in queries]
        for f in futs:
            pool.extend(f.result())

    sorted_pool = sorted(pool, key=lambda x: (x["tier"] * 10800 + x["pubTs"]), reverse=True)
    selected: list[dict] = []
    ticker_counts: dict[str, int] = {}
    seen_outage_keys: set[str] = set()

    for it in sorted_pool:
        src = it["source"]
        if src in FLASH_BLOCKED_SOURCES or "tmgm" in src.lower() or "fx" in src.lower():
            continue
        if it["lang"] == "en-US" and src not in FLASH_EN_TRUSTED_SOURCES:
            continue

        raw_t = clean_headline_title(it["title"], src)
        low = f" {raw_t.lower()} "
        if any(bad in low for bad in FLASH_TW_LOCAL_NOISE):
            continue
        if any(cb in low for cb in FLASH_CLICKBAIT_NOISE):
            continue

        matched_tickers = [sym for sym, _, kws in TOP30_TECH_ENTITIES if any(k in low for k in kws)]
        is_fed = any(fk in low for fk in FLASH_FED_ENTITIES)
        is_policy = any(pk in low for pk in FLASH_TECH_POLICY_KEYWORDS)
        if any(fcb in low for fcb in FLASH_FOREIGN_CB_NOISE) and not is_fed and not matched_tickers:
            continue

        is_macro = is_fed or is_policy
        is_outage = any(ok in low for ok in FLASH_OUTAGE_KEYWORDS)

        if not matched_tickers and not is_macro:
            continue

        primary_key = matched_tickers[0] if matched_tickers else "FED"
        if is_outage:
            outage_key = f"outage:{primary_key}"
            if outage_key in seen_outage_keys:
                continue

        max_cap = 3 if primary_key == "FED" else 2
        if ticker_counts.get(primary_key, 0) >= max_cap:
            continue

        zh_title = clean_headline_title(translate_en_to_zhtw(raw_t), it["source"])
        if cjk_char_count(zh_title) < 2:
            continue
        if any(cb in zh_title.lower() for cb in FLASH_CLICKBAIT_NOISE):
            continue
        if any(title_similarity(zh_title, s["title"]) > 0.38 for s in selected):
            continue

        ticker_counts[primary_key] = ticker_counts.get(primary_key, 0) + 1
        if is_outage:
            seen_outage_keys.add(f"outage:{primary_key}")

        tags: list[str] = []
        if is_outage:
            tags.append("當機/異常")
        elif is_macro and "FED" not in tags:
            tags.append("FED/宏觀")
        tags.extend(matched_tickers[:2])
        if not tags:
            tags.append("科技30")

        urgent = any(uk in low for uk in FLASH_URGENT_KEYWORDS)
        affects_watchlist = bool(is_macro or (set(matched_tickers) & WATCHLIST_FLASH_TICKERS))

        selected.append(
            {
                "title": zh_title,
                "source": it["source"],
                "url": it["url"],
                "tags": tags[:2],
                "urgent": urgent,
                "isOutage": is_outage,
                "isMacro": is_macro,
                "affectsWatchlist": affects_watchlist,
                "affectsHoldings": affects_watchlist,
                "timeTW": dt.datetime.fromtimestamp(it["pubTs"], TW_TZ).strftime("%m/%d %H:%M"),
                "clockTW": dt.datetime.fromtimestamp(it["pubTs"], TW_TZ).strftime("%H:%M"),
                "age": format_age_label(it["ageHours"]),
                "pubTs": it["pubTs"],
            }
        )
        if len(selected) >= 14:
            break

    selected.sort(key=lambda x: x["pubTs"], reverse=True)
    return selected


TW_INDICES = [
    {
        "symbol": "^TWII",
        "cnbcSymbol": ".TWII",
        "displaySymbol": "TAIEX",
        "name": "台股加權指數",
        "enName": "TAIEX",
        "openMin": 9 * 60,
        "closeMin": 13 * 60 + 30,
        "openHm": "09:00",
        "midHm": "11:15",
        "closeHm": "13:30",
    },
    {
        "symbol": "^N225",
        "cnbcSymbol": ".N225",
        "displaySymbol": "N225",
        "name": "日經 225 指數",
        "enName": "Nikkei 225 (JP)",
        "openMin": 8 * 60,
        "closeMin": 14 * 60 + 30,
        "lunchStartMin": 10 * 60 + 32,
        "lunchEndMin": 11 * 60 + 30,
        "openHm": "08:00",
        "midHm": "11:15",
        "closeHm": "14:30",
    },
    {
        "symbol": "^KS11",
        "cnbcSymbol": ".KS11",
        "displaySymbol": "KOSPI",
        "name": "韓國綜合指數",
        "enName": "KOSPI (KR)",
        "openMin": 8 * 60,
        "closeMin": 14 * 60 + 30,
        "openHm": "08:00",
        "midHm": "11:15",
        "closeHm": "14:30",
    },
]

TW_WATCHLIST = [
    # === Group 1: 核心 AI 晶片・伺服器與市值型 ETF 焦點 (User Selected 8 Core) ===
    {
        "symbol": "2330.TW",
        "displaySymbol": "2330",
        "name": "台積電",
        "enName": "TSMC (Taiwan Semiconductor)",
        "category": "semi",
        "isHolding": True,
        "holdingBadge": "AI晶圓龍頭",
        "twQuery": '"台積電" OR "2330" 台股',
        "enQuery": '"TSMC" OR "2330.TW"',
        "mustMatch": ["台積電", "台積", "2330", "cowos", "魏哲家", "tsmc"],
        "pttKey": "2330",
    },
    {
        "symbol": "2454.TW",
        "displaySymbol": "2454",
        "name": "聯發科",
        "enName": "MediaTek Inc.",
        "category": "semi",
        "isHolding": True,
        "holdingBadge": "AI邊緣/ASIC",
        "twQuery": '"聯發科" OR "2454" OR "天璣"',
        "enQuery": '"MediaTek" OR "2454.TW"',
        "mustMatch": ["聯發科", "2454", "蔡明介", "蔡力行", "天璣", "mediatek"],
        "pttKey": "聯發科",
    },
    {
        "symbol": "2317.TW",
        "displaySymbol": "2317",
        "name": "鴻海",
        "enName": "Hon Hai Precision (Foxconn)",
        "category": "ai",
        "isHolding": True,
        "holdingBadge": "GB200/300機櫃",
        "twQuery": '"鴻海" OR "2317" OR "劉揚偉"',
        "enQuery": '"Foxconn" OR "Hon Hai"',
        "mustMatch": ["鴻海", "2317", "劉揚偉", "foxconn", "hon hai", "gb200", "gb300"],
        "pttKey": "鴻海",
    },
    {
        "symbol": "2382.TW",
        "displaySymbol": "2382",
        "name": "廣達",
        "enName": "Quanta Computer Inc.",
        "category": "ai",
        "isHolding": True,
        "holdingBadge": "AI伺服器龍頭",
        "twQuery": '"廣達" OR "2382" OR "林百里"',
        "enQuery": '"Quanta Computer" OR "2382.TW"',
        "mustMatch": ["廣達", "2382", "林百里", "雲達", "quanta"],
        "pttKey": "廣達",
    },
    {
        "symbol": "3017.TW",
        "displaySymbol": "3017",
        "name": "奇鋐",
        "enName": "Asia Vital Components (AVC)",
        "category": "ai",
        "isHolding": True,
        "holdingBadge": "AI液冷散熱",
        "twQuery": '"奇鋐" OR "3017" OR "水冷散熱"',
        "enQuery": '"Asia Vital Components" OR "3017.TW"',
        "mustMatch": ["奇鋐", "3017", "水冷", "液冷", "散熱"],
        "pttKey": "奇鋐",
    },
    {
        "symbol": "6669.TW",
        "displaySymbol": "6669",
        "name": "緯穎",
        "enName": "Wiwynn Corporation",
        "category": "ai",
        "isHolding": True,
        "holdingBadge": "CSP純AI伺服器",
        "twQuery": '"緯穎" OR "6669"',
        "enQuery": '"Wiwynn" OR "6669.TW"',
        "mustMatch": ["緯穎", "6669", "洪麗寗", "wiwynn", "伺服器"],
        "pttKey": "緯穎",
    },
    {
        "symbol": "0050.TW",
        "displaySymbol": "0050",
        "name": "元大台灣50 ETF",
        "enName": "Yuanta Taiwan Top 50 ETF",
        "category": "etf",
        "isHolding": True,
        "holdingBadge": "市值型核心",
        "twQuery": '"0050" OR "元大台灣50"',
        "enQuery": '"0050.TW" OR "Taiwan Top 50 ETF"',
        "mustMatch": ["0050", "台灣50", "元大台灣50", "市值型", "台股etf"],
        "pttKey": "0050",
    },
    {
        "symbol": "006208.TW",
        "displaySymbol": "006208",
        "name": "富邦台50 ETF",
        "enName": "Fubon FTSE TWSE Taiwan 50 ETF",
        "category": "etf",
        "isHolding": True,
        "holdingBadge": "低內扣市值型",
        "twQuery": '"006208" OR "富邦台50"',
        "enQuery": '"006208.TW" OR "Fubon Taiwan 50"',
        "mustMatch": ["006208", "富邦台50", "0050", "市值型"],
        "pttKey": "006208",
    },

    # === Group 2: AI 與半導體供應鏈・熱門 ETF 觀察名單 ===
    {
        "symbol": "2308.TW",
        "displaySymbol": "2308",
        "name": "台達電",
        "enName": "Delta Electronics Inc.",
        "category": "ai",
        "isHolding": False,
        "holdingBadge": "",
        "twQuery": '"台達電" OR "2308"',
        "enQuery": '"Delta Electronics" OR "2308.TW"',
        "mustMatch": ["台達電", "2308", "海英俊", "鄭平", "BBU", "電源"],
        "pttKey": "台達電",
    },
    {
        "symbol": "3711.TW",
        "displaySymbol": "3711",
        "name": "日月光投控",
        "enName": "ASE Technology Holding",
        "category": "semi",
        "isHolding": False,
        "holdingBadge": "",
        "twQuery": '"日月光" OR "3711" OR "CoWoS封測"',
        "enQuery": '"ASE Technology" OR "3711.TW"',
        "mustMatch": ["日月光", "3711", "封測", "cowos", "ase"],
        "pttKey": "日月光",
    },
    {
        "symbol": "3661.TW",
        "displaySymbol": "3661",
        "name": "世芯-KY",
        "enName": "Alchip Technologies Ltd.",
        "category": "semi",
        "isHolding": False,
        "holdingBadge": "",
        "twQuery": '"世芯" OR "3661" OR "ASIC"',
        "enQuery": '"Alchip" OR "3661.TW"',
        "mustMatch": ["世芯", "3661", "alchip", "asic", "矽智財", "ip股"],
        "pttKey": "世芯",
    },
    {
        "symbol": "3443.TW",
        "displaySymbol": "3443",
        "name": "創意",
        "enName": "Global Unichip Corp. (GUC)",
        "category": "semi",
        "isHolding": False,
        "holdingBadge": "",
        "twQuery": '"創意" 3443 OR "矽智財" 創意 OR "GUC"',
        "enQuery": '"Global Unichip" OR "3443.TW"',
        "mustMatch": ["創意", "3443", "矽智財", "hbm", "asic", "台積電"],
        "pttKey": "創意",
    },
    {
        "symbol": "3231.TW",
        "displaySymbol": "3231",
        "name": "緯創",
        "enName": "Wistron Corporation",
        "category": "ai",
        "isHolding": False,
        "holdingBadge": "",
        "twQuery": '"緯創" OR "3231"',
        "enQuery": '"Wistron" OR "3231.TW"',
        "mustMatch": ["緯創", "3231", "林憲銘", "wistron", "ai伺服器"],
        "pttKey": "緯創",
    },
    {
        "symbol": "2345.TW",
        "displaySymbol": "2345",
        "name": "智邦",
        "enName": "Accton Technology Corp.",
        "category": "ai",
        "isHolding": False,
        "holdingBadge": "",
        "twQuery": '"智邦" OR "2345" OR "800G交換器"',
        "enQuery": '"Accton Technology" OR "2345.TW"',
        "mustMatch": ["智邦", "2345", "交換器", "800g", "網通", "accton"],
        "pttKey": "智邦",
    },
    {
        "symbol": "0052.TW",
        "displaySymbol": "0052",
        "name": "富邦科技 ETF",
        "enName": "Fubon Taiwan Technology Tracker",
        "category": "etf",
        "isHolding": False,
        "holdingBadge": "",
        "twQuery": '"0052" OR "富邦科技" OR "科技ETF"',
        "enQuery": '"0052.TW" OR "Taiwan Technology ETF"',
        "mustMatch": ["0052", "富邦科技", "科技etf", "半導體etf", "台積電"],
        "pttKey": "0052",
    },
    {
        "symbol": "00878.TW",
        "displaySymbol": "00878",
        "name": "國泰永續高股息 ETF",
        "enName": "Cathay Sustainability High Dividend ETF",
        "category": "etf",
        "isHolding": False,
        "holdingBadge": "",
        "twQuery": '"00878" OR "國泰永續高股息" OR "高股息ETF"',
        "enQuery": '"00878.TW"',
        "mustMatch": ["00878", "高股息", "國泰永續", "配息", "除息"],
        "pttKey": "00878",
    },
]

TW_FLASH_ENTITIES: list[tuple[str, str, list[str]]] = [
    ("2330", "台積電", ["台積電", "2330", "魏哲家", "cowos", "2奈米"]),
    ("2454", "聯發科", ["聯發科", "2454", "蔡力行", "天璣"]),
    ("2317", "鴻海", ["鴻海", "2317", "劉揚偉", "gb200", "gb300"]),
    ("2382", "廣達", ["廣達", "2382", "林百里", "雲達"]),
    ("3017", "奇鋐", ["奇鋐", "3017", "水冷", "液冷"]),
    ("6669", "緯穎", ["緯穎", "6669", "洪麗寗"]),
    ("2308", "台達電", ["台達電", "2308", "bbu"]),
    ("3711", "日月光", ["日月光", "3711", "封測"]),
    ("3661", "世芯", ["世芯", "3661", "asic"]),
    ("3443", "創意", ["創意", "3443"]),
    ("3231", "緯創", ["緯創", "3231"]),
    ("2345", "智邦", ["智邦", "2345", "800g"]),
    ("0050", "0050", ["0050", "006208", "台灣50", "富邦台50"]),
]


def _cnbc_tw_lookup(cnbc_map: dict[str, dict], sym: str, c_sym: str | None = None) -> dict:
    keys = []
    if c_sym:
        keys.append(c_sym.upper())
    u = sym.upper()
    keys.append(u)
    if u.endswith(".TW"):
        keys.append(u[:-3] + "-TW")
    elif u.endswith("-TW"):
        keys.append(u[:-3] + ".TW")
    for k in keys:
        q = cnbc_map.get(k)
        if q and _parse_cnbc_float(q.get("last")) is not None:
            return q
    for k in keys:
        if k in cnbc_map:
            return cnbc_map[k]
    return {}


def fetch_cnbc_quote_map(cnbc_symbols: list[str]) -> dict[str, dict]:
    if not cnbc_symbols:
        return {}
    expanded: list[str] = []
    seen: set[str] = set()
    for s in cnbc_symbols:
        for cand in ([s, s[:-3] + "-TW"] if s.upper().endswith(".TW") else [s]):
            cu = cand.upper()
            if cu not in seen:
                seen.add(cu)
                expanded.append(cand)
    url = (
        "https://quote.cnbc.com/quote-html-webservice/restQuote/symbolType/symbol?symbols="
        + urllib.parse.quote("|".join(expanded), safe="|.-")
        + "&requestMethod=itv&noform=1&partnerId=2&fund=1&exthrs=1&output=json&events=1"
    )
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    try:
        raw = json.loads(urllib.request.urlopen(req, timeout=8).read().decode("utf-8"))
        arr = raw.get("FormattedQuoteResult", {}).get("FormattedQuote", [])
        return {str(it.get("symbol", "")).upper(): it for it in arr if isinstance(it, dict) and it.get("symbol")}
    except Exception as exc:
        print(f"[warn] fetch_cnbc_quote_map failed: {exc}", file=sys.stderr)
        return {}


def fetch_cnyes_tw_quote_map(tw_symbols: list[str]) -> dict[str, dict]:
    """Fetch 0-second live Taiwan market quotes from Cnyes API (TAIEX, .TW, .TWO)."""
    cnyes_to_sym: dict[str, str] = {}
    cnyes_syms: list[str] = []
    for sym in tw_symbols:
        cs = ""
        if sym == "^TWII":
            cs = "TWS:TSE01:INDEX"
        elif sym.endswith(".TW"):
            cs = f"TWS:{sym[:-3]}:STOCK"
        elif sym.endswith(".TWO"):
            cs = f"TWS:{sym[:-4]}:STOCK"
        if cs and cs not in cnyes_to_sym:
            cnyes_to_sym[cs] = sym
            cnyes_syms.append(cs)
    if not cnyes_syms:
        return {}

    out: dict[str, dict] = {}
    for i in range(0, len(cnyes_syms), 40):
        chunk = cnyes_syms[i : i + 40]
        url = (
            "https://ws.api.cnyes.com/ws/api/v1/quote/quotes/"
            + urllib.parse.quote(",".join(chunk), safe=":,")
            + f"?_={int(time.time() * 1000)}"
        )
        req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
        try:
            raw = json.loads(urllib.request.urlopen(req, timeout=6).read().decode("utf-8"))
            for row in raw.get("data") or []:
                if not isinstance(row, dict):
                    continue
                cs = str(row.get("0") or "").strip()
                sym = cnyes_to_sym.get(cs)
                if not sym:
                    continue
                last_val = _parse_cnbc_float(row.get("6"))
                if last_val is None or last_val <= 0:
                    continue
                prev_val = _parse_cnbc_float(row.get("21"))
                hi_val = _parse_cnbc_float(row.get("12"))
                lo_val = _parse_cnbc_float(row.get("13"))
                ts_raw = row.get("200007")
                ts_sec = int(float(ts_raw)) if ts_raw and float(ts_raw) > 1e8 else int(time.time())
                out[sym] = {
                    "last": last_val,
                    "prev": prev_val if (prev_val is not None and prev_val > 0) else None,
                    "high": hi_val if (hi_val is not None and hi_val > 0) else None,
                    "low": lo_val if (lo_val is not None and lo_val > 0) else None,
                    "ts": ts_sec,
                }
        except Exception as exc:
            print(f"[warn] fetch_cnyes_tw_quote_map failed: {exc}", file=sys.stderr)
    return out


def fetch_cnyes_tw_index_bars() -> dict[str, list[tuple[int, float, float, float]]]:
    """Fetch 0-second real-time 5M TAIEX intraday bars from Cnyes charting history."""
    url = f"https://ws.api.cnyes.com/ws/api/v1/charting/history?symbol=TWS:TSE01:INDEX&resolution=5&quote=1&_={int(time.time() * 1000)}"
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    by_date: dict[str, list[tuple[int, float, float, float]]] = {}
    try:
        raw = json.loads(urllib.request.urlopen(req, timeout=6).read().decode("utf-8"))
        d = raw.get("data") or {}
        t_arr = d.get("t") or []
        c_arr = d.get("c") or []
        h_arr = d.get("h") or []
        l_arr = d.get("l") or []
        for i in range(min(len(t_arr), len(c_arr))):
            ts = int(t_arr[i])
            c = float(c_arr[i])
            if ts < 1e8 or c <= 0:
                continue
            h = float(h_arr[i]) if i < len(h_arr) and h_arr[i] else c
            l = float(l_arr[i]) if i < len(l_arr) and l_arr[i] else c
            d_tw = dt.datetime.fromtimestamp(ts, TW_TZ)
            if d_tw.weekday() >= 5:
                continue
            hm = d_tw.hour * 60 + d_tw.minute
            if 9 * 60 <= hm <= 13 * 60 + 35:
                d_key = d_tw.strftime("%Y-%m-%d")
                by_date.setdefault(d_key, []).append((ts, c, h, l))
        for d_key in by_date:
            by_date[d_key].sort(key=lambda x: x[0])
    except Exception as exc:
        print(f"[warn] fetch_cnyes_tw_index_bars failed: {exc}", file=sys.stderr)
    return by_date


def fetch_twse_mis_quote_map(tw_symbols: list[str]) -> dict[str, dict]:
    """Fetch 0-second live Taiwan quotes (Cnyes primary + TWSE MIS fallback for any missing symbols)."""
    out = fetch_cnyes_tw_quote_map(tw_symbols)
    missing = [s for s in tw_symbols if s not in out]
    if not missing:
        return out

    ex_chs: list[str] = []
    code_to_sym: dict[str, str] = {}
    for sym in missing:
        if sym == "^TWII":
            ex_chs.append("tse_t00.tw")
            code_to_sym["t00"] = "^TWII"
        elif sym.endswith(".TW"):
            code = sym[:-3]
            ex_chs.append(f"tse_{code}.tw")
            code_to_sym[code] = sym
        elif sym.endswith(".TWO"):
            code = sym[:-4]
            ex_chs.append(f"otc_{code}.tw")
            code_to_sym[code] = sym
    if not ex_chs:
        return out

    cj = http.cookiejar.CookieJar()
    opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(cj))
    opener.addheaders = [
        ("User-Agent", USER_AGENT),
        ("Referer", "https://mis.twse.com.tw/stock/fibest.jsp"),
        ("Accept", "application/json, text/javascript, */*; q=0.01"),
    ]
    try:
        try:
            opener.open("https://mis.twse.com.tw/stock/index.jsp", timeout=3).read(128)
        except Exception:
            pass
        ex_param = "|".join(dict.fromkeys(ex_chs))
        url = (
            "https://mis.twse.com.tw/stock/api/getStockInfo.jsp?ex_ch="
            + urllib.parse.quote(ex_param, safe="|._")
            + f"&json=1&delay=0&_={int(time.time() * 1000)}"
        )
        raw = json.loads(opener.open(url, timeout=6).read().decode("utf-8"))
        for row in raw.get("msgArray") or []:
            if not isinstance(row, dict):
                continue
            code = str(row.get("c") or "").strip()
            sym = code_to_sym.get(code)
            if not sym:
                continue
            last_val = _parse_cnbc_float(row.get("z"))
            if last_val is None or last_val <= 0:
                continue
            prev_val = _parse_cnbc_float(row.get("y"))
            hi_val = _parse_cnbc_float(row.get("h"))
            lo_val = _parse_cnbc_float(row.get("l"))
            tlong = row.get("tlong")
            ts_sec = int(int(tlong) // 1000) if tlong and str(tlong).isdigit() else int(time.time())
            out[sym] = {
                "last": last_val,
                "prev": prev_val if (prev_val is not None and prev_val > 0) else None,
                "high": hi_val if (hi_val is not None and hi_val > 0) else None,
                "low": lo_val if (lo_val is not None and lo_val > 0) else None,
                "ts": ts_sec,
            }
        return out
    except Exception as exc:
        print(f"[warn] fetch_twse_mis_quote_map failed: {exc}", file=sys.stderr)
        return out


def _parse_cnbc_float(val: object) -> float | None:
    if val is None:
        return None
    s = str(val).replace(",", "").replace("%", "").strip()
    if not s or s == "-":
        return None
    try:
        return float(s)
    except ValueError:
        return None


def _parse_cnbc_ts(cq: dict) -> int:
    raw = str(cq.get("last_time") or "").strip()
    if not raw or len(raw) <= 10:
        return 0
    try:
        return int(dt.datetime.fromisoformat(raw.replace("Z", "+00:00")).timestamp())
    except Exception:
        return 0


def _append_or_reset_intraday_point(
    idx_obj: dict,
    tz: dt.tzinfo,
    live_ts: int,
    open_hm: str,
) -> None:
    """Safely append a live intraday point, resetting points on trading-day rollover and preventing backwards slashes."""
    live_dt = dt.datetime.fromtimestamp(live_ts, tz)
    live_date = live_dt.strftime("%Y-%m-%d")
    live_hm = live_dt.strftime("%H:%M")
    idx_obj["sessionDate"] = live_date
    idx_obj["lastTimeET"] = live_hm

    raw_pts = [p for p in (idx_obj.get("points") or []) if isinstance(p, dict) and p.get("p") is not None]
    same_day_pts: list[dict] = []
    for p in raw_pts:
        t_val = int(p.get("t") or 0)
        if t_val > 1e8 and dt.datetime.fromtimestamp(t_val, tz).strftime("%Y-%m-%d") == live_date:
            same_day_pts.append(p)
    same_day_pts.sort(key=lambda x: int(x.get("t") or 0))

    # Enforce monotonically non-decreasing HH:MM within the session
    pts: list[dict] = []
    for p in same_day_pts:
        hm = str(p.get("et") or "")
        if pts and hm and str(pts[-1].get("et") or "") > hm:
            continue
        pts.append(p)

    close_p = round(float(idx_obj["close"]), 2)
    prev_p = round(float(idx_obj.get("prevClose") or close_p), 2)
    if not pts:
        open_pt = {"t": live_ts - 60, "et": open_hm, "p": prev_p}
        cur_pt = {"t": live_ts, "et": live_hm, "p": close_p}
        idx_obj["points"] = [open_pt, {"t": live_ts + 1, "et": live_hm, "p": close_p}] if open_hm == live_hm else [open_pt, cur_pt]
        return

    tail = pts[-1]
    tail_hm = str(tail.get("et") or "")
    if tail_hm and live_hm < tail_hm:
        idx_obj["points"] = pts[-120:]
        return

    if tail_hm == live_hm:
        tail["p"] = close_p
        tail["t"] = max(int(tail.get("t") or 0), live_ts)
    elif abs(float(tail.get("p") or 0) - close_p) > 0.005 or tail_hm != live_hm:
        pts.append({"t": max(live_ts, int(tail.get("t") or 0) + 60), "et": live_hm, "p": close_p})
    idx_obj["points"] = pts[-120:]


def get_tw_market_session_overview() -> dict:
    now_tw = dt.datetime.now(TW_TZ)
    wd = now_tw.weekday()
    hm = now_tw.hour * 60 + now_tw.minute

    if wd >= 5:
        status, code = "台股週末休市 · 顯示週五收盤報價", "WEEKEND"
    elif 8 * 60 + 30 <= hm < 9 * 60:
        status, code = "台股試撮合階段 (08:30–09:00 TW)", "PRE"
    elif 9 * 60 <= hm < 13 * 60 + 30:
        status, code = "台股盤中交易中 (09:00–13:30 TW)", "REGULAR"
    elif 13 * 60 + 30 <= hm < 14 * 60 + 30:
        status, code = "台股盤後定價交易 (13:30–14:30 TW)", "POST"
    else:
        status, code = "台股已收盤 · 聚焦台積電ADR與美股連動", "CLOSED"

    return {
        "statusText": status,
        "sessionCode": code,
        "etTime": dt.datetime.now(NY_TZ).strftime("%Y-%m-%d %H:%M ET"),
        "twTime": now_tw.strftime("%Y-%m-%d %H:%M 台灣時間"),
    }


def build_tw_index_data(
    yc: YahooClient,
    idx_cfg: dict,
    q_map: dict[str, dict],
    cnbc_map: dict[str, dict],
    twse_map: dict[str, dict] | None = None,
) -> dict:
    sym = idx_cfg["symbol"]
    c_sym = idx_cfg.get("cnbcSymbol", sym).upper()
    chart = yc.get_chart(sym, interval="5m", range_str="5d", prepost=False)
    q = q_map.get(sym, {})
    cq = _cnbc_tw_lookup(cnbc_map, sym, c_sym)
    tq = (twse_map or {}).get(sym, {})

    timestamps = chart.get("timestamp") or []
    quote_ind = (chart.get("indicators", {}).get("quote") or [{}])[0]
    closes = quote_ind.get("close") or []
    highs = quote_ind.get("high") or []
    lows = quote_ind.get("low") or []

    open_min = int(idx_cfg.get("openMin", 9 * 60))
    close_min = int(idx_cfg.get("closeMin", 13 * 60 + 30))
    lunch_start = idx_cfg.get("lunchStartMin")
    lunch_end = idx_cfg.get("lunchEndMin")
    open_hm = str(idx_cfg.get("openHm", "09:00"))
    mid_hm = str(idx_cfg.get("midHm", "11:15"))
    close_hm = str(idx_cfg.get("closeHm", "13:30"))

    by_date: dict[str, list[tuple[int, float, float, float]]] = {}
    for i, ts in enumerate(timestamps):
        c = closes[i] if i < len(closes) else None
        if c is None:
            continue
        h = highs[i] if i < len(highs) and highs[i] is not None else c
        l = lows[i] if i < len(lows) and lows[i] is not None else c
        d_tw = dt.datetime.fromtimestamp(ts, TW_TZ)
        if d_tw.weekday() >= 5:
            continue
        hm = d_tw.hour * 60 + d_tw.minute
        if open_min <= hm <= close_min + 5:
            d_key = d_tw.strftime("%Y-%m-%d")
            by_date.setdefault(d_key, []).append((ts, float(c), float(h), float(l)))

    if sym == "^TWII":
        cnyes_bars = fetch_cnyes_tw_index_bars()
        for d_key, c_list in cnyes_bars.items():
            if c_list and (d_key not in by_date or len(c_list) >= len(by_date[d_key]) or c_list[-1][0] > by_date[d_key][-1][0]):
                by_date[d_key] = c_list

    sorted_dates = sorted(by_date.keys())
    now_tw = dt.datetime.now(TW_TZ)
    today_key = now_tw.strftime("%Y-%m-%d")
    hm_now = now_tw.hour * 60 + now_tw.minute

    target_date = sorted_dates[-1] if sorted_dates else today_key
    bars = sorted(by_date.get(target_date, []), key=lambda x: x[0])
    target_idx = sorted_dates.index(target_date) if target_date in sorted_dates else -1
    prev_bars = by_date[sorted_dates[target_idx - 1]] if target_idx > 0 else []

    q_reg_time = int(tq.get("ts") or _parse_cnbc_ts(cq) or q.get("regularMarketTime") or 0)
    q_date = dt.datetime.fromtimestamp(q_reg_time, TW_TZ).strftime("%Y-%m-%d") if q_reg_time > 1e8 else ""
    if q_date == today_key and target_date != today_key:
        # Live quote rolled over to today while Yahoo 5m bars are still on previous trading day
        prev_bars = bars
        bars = []
        target_date = today_key

    in_lunch = bool(lunch_start is not None and lunch_end is not None and lunch_start <= hm_now < lunch_end)
    is_live = bool(
        (target_date == today_key or q_date == today_key)
        and now_tw.weekday() < 5
        and (open_min <= hm_now < close_min + 2)
        and not in_lunch
    )

    twse_last = tq.get("last")
    twse_prev = tq.get("prev")
    twse_hi = tq.get("high")
    twse_lo = tq.get("low")

    cnbc_last = _parse_cnbc_float(cq.get("last"))
    cnbc_prev = _parse_cnbc_float(cq.get("previous_day_closing"))
    cnbc_chg = _parse_cnbc_float(cq.get("change"))
    cnbc_hi = _parse_cnbc_float(cq.get("high"))
    cnbc_lo = _parse_cnbc_float(cq.get("low"))

    close_price = round(
        twse_last
        if twse_last is not None
        else (
            cnbc_last
            if cnbc_last is not None
            else float(q.get("regularMarketPrice") or (bars[-1][1] if bars else 0.0))
        ),
        2,
    )
    cnbc_rolled_over = (
        cnbc_last is not None
        and cnbc_prev is not None
        and abs(cnbc_last - cnbc_prev) < 1e-6
        and cnbc_chg is not None
        and abs(cnbc_chg) > 1e-6
    )
    cnbc_preopen_unch = (
        not is_live
        and cnbc_last is not None
        and cnbc_prev is not None
        and abs(cnbc_last - cnbc_prev) < 1e-6
        and not cnbc_rolled_over
    )
    if twse_prev is not None and twse_prev > 0 and (is_live or abs(close_price - twse_prev) > 1e-6):
        prev_close = round(twse_prev, 2)
    elif cnbc_rolled_over and (cnbc_last - cnbc_chg) > 0:
        prev_close = round(cnbc_last - cnbc_chg, 2)
    elif cnbc_prev is not None and cnbc_prev > 0 and not cnbc_preopen_unch:
        prev_close = round(cnbc_prev, 2)
    elif sym not in ("^TWII", "^N225", "^KS11") and q.get("regularMarketPreviousClose") and abs(float(q["regularMarketPreviousClose"]) - close_price) > 1e-6:
        prev_close = round(float(q["regularMarketPreviousClose"]), 2)
    elif prev_bars:
        prev_close = round(prev_bars[-1][1], 2)
    elif q.get("regularMarketPreviousClose"):
        prev_close = round(float(q["regularMarketPreviousClose"]), 2)
    elif cnbc_prev is not None and cnbc_prev > 0:
        prev_close = round(cnbc_prev, 2)
    else:
        prev_close = close_price

    change = round(close_price - prev_close, 2)
    change_pct = round((change / prev_close * 100.0) if prev_close else 0.0, 2)

    bar_high = max((b[2] for b in bars), default=close_price)
    bar_low = min((b[3] for b in bars), default=close_price)
    for hi_cand in (twse_hi, cnbc_hi):
        if hi_cand is not None and hi_cand > 0:
            bar_high = max(bar_high, hi_cand, close_price)
    for lo_cand in (twse_lo, cnbc_lo):
        if lo_cand is not None and lo_cand > 0:
            bar_low = min(bar_low, lo_cand, close_price)
    day_high = round(bar_high, 2)
    day_low = round(bar_low, 2)

    points = []
    for ts, c, _, _ in bars:
        t_tw = dt.datetime.fromtimestamp(ts, TW_TZ).strftime("%H:%M")
        if points and t_tw < points[-1]["et"]:
            continue
        if points and points[-1]["et"] == t_tw:
            points[-1]["p"] = round(c, 2)
            points[-1]["t"] = ts
        else:
            points.append({"t": ts, "et": t_tw, "p": round(c, 2)})

    if is_live:
        live_ts = q_reg_time or int(now_tw.timestamp())
        live_dt = dt.datetime.fromtimestamp(live_ts, TW_TZ)
        live_date = live_dt.strftime("%Y-%m-%d")
        live_hm = live_dt.strftime("%H:%M")
        if live_date == target_date:
            if not points:
                if open_hm != live_hm:
                    points.append({"t": live_ts - 60, "et": open_hm, "p": prev_close})
                points.append({"t": live_ts, "et": live_hm, "p": close_price})
            elif live_hm >= points[-1]["et"]:
                if points[-1]["et"] == live_hm:
                    points[-1]["p"] = close_price
                    points[-1]["t"] = max(points[-1]["t"], live_ts)
                elif abs(points[-1]["p"] - close_price) > 0.005 or points[-1]["et"] != live_hm:
                    points.append({"t": max(live_ts, points[-1]["t"] + 60), "et": live_hm, "p": close_price})
    elif points and abs(points[-1]["p"] - close_price) > 0.01 and not in_lunch and close_hm >= points[-1]["et"]:
        points.append({"t": points[-1]["t"] + 60, "et": close_hm, "p": close_price})

    last_time_tw = points[-1]["et"] if points else (close_hm if not is_live else now_tw.strftime("%H:%M"))
    quote_ts = q_reg_time or (points[-1]["t"] if points else int(now_tw.timestamp()))

    return {
        "symbol": sym,
        "displaySymbol": idx_cfg["displaySymbol"],
        "name": idx_cfg["name"],
        "enName": idx_cfg["enName"],
        "sessionDate": target_date,
        "isLive": is_live,
        "inLunch": in_lunch,
        "statusLabel": "盤中即時" if is_live else ("午休 (11:30 復盤)" if in_lunch else "收盤"),
        "lastTimeET": last_time_tw,
        "tzLabel": "TW",
        "openHm": open_hm,
        "midHm": mid_hm,
        "closeHm": close_hm,
        "quoteTs": int(quote_ts),
        "close": close_price,
        "prevClose": prev_close,
        "change": change,
        "changePct": change_pct,
        "high": day_high,
        "low": day_low,
        "isUp": change >= 0,
        "points": points,
    }


def build_tw_stock_quote(
    yc: YahooClient,
    item_cfg: dict,
    q_map: dict[str, dict],
    cnbc_map: dict[str, dict],
    twse_map: dict[str, dict] | None = None,
) -> dict:
    sym = item_cfg["symbol"]
    q = q_map.get(sym, {})
    cq = _cnbc_tw_lookup(cnbc_map, sym)
    tq = (twse_map or {}).get(sym, {})
    chart = yc.get_chart(sym, interval="5m", range_str="2d", prepost=False)
    meta = chart.get("meta", {})

    twse_last = tq.get("last")
    twse_prev = tq.get("prev")
    twse_hi = tq.get("high")
    twse_lo = tq.get("low")

    cnbc_last = _parse_cnbc_float(cq.get("last"))
    cnbc_prev = _parse_cnbc_float(cq.get("previous_day_closing"))
    cnbc_chg = _parse_cnbc_float(cq.get("change"))
    cnbc_hi = _parse_cnbc_float(cq.get("high"))
    cnbc_lo = _parse_cnbc_float(cq.get("low"))

    now_tw = dt.datetime.now(TW_TZ)
    hm_now = now_tw.hour * 60 + now_tw.minute
    is_live = bool(now_tw.weekday() < 5 and (9 * 60 <= hm_now < 13 * 60 + 32))
    session_label = "盤中" if is_live else "收盤"

    reg_price = (
        twse_last
        if twse_last is not None
        else (cnbc_last if cnbc_last is not None else float(q.get("regularMarketPrice") or meta.get("regularMarketPrice") or 0.0))
    )
    yh_prev = float(q.get("regularMarketPreviousClose") or meta.get("previousClose") or 0.0)
    cnbc_rolled_over = (
        cnbc_last is not None
        and cnbc_prev is not None
        and abs(cnbc_last - cnbc_prev) < 1e-6
        and cnbc_chg is not None
        and abs(cnbc_chg) > 1e-6
    )
    cnbc_preopen_unch = (
        not is_live
        and cnbc_last is not None
        and cnbc_prev is not None
        and abs(cnbc_last - cnbc_prev) < 1e-6
        and not cnbc_rolled_over
    )
    if twse_prev is not None and twse_prev > 0 and (is_live or abs(reg_price - twse_prev) > 1e-6):
        prev_close = twse_prev
    elif cnbc_rolled_over and (cnbc_last - cnbc_chg) > 0:
        prev_close = cnbc_last - cnbc_chg
    elif cnbc_prev is not None and cnbc_prev > 0 and not cnbc_preopen_unch:
        prev_close = cnbc_prev
    elif yh_prev > 0 and abs(yh_prev - reg_price) > 1e-6:
        prev_close = yh_prev
    elif cnbc_prev is not None and cnbc_prev > 0:
        prev_close = cnbc_prev
    else:
        prev_close = yh_prev or reg_price
    reg_time = int(tq.get("ts") or q.get("regularMarketTime") or meta.get("regularMarketTime") or int(time.time()))

    change = reg_price - prev_close
    change_pct = (change / prev_close * 100.0) if prev_close else 0.0

    timestamps = chart.get("timestamp") or []
    quote_ind = (chart.get("indicators", {}).get("quote") or [{}])[0]
    closes = quote_ind.get("close") or []
    opens = quote_ind.get("open") or []
    vols = quote_ind.get("volume") or []

    valid_bars: list[tuple[int, float, float, int]] = []
    for i, ts in enumerate(timestamps):
        c = closes[i] if i < len(closes) else None
        if c is None:
            continue
        o = opens[i] if i < len(opens) and opens[i] is not None else c
        v = int(vols[i]) if i < len(vols) and vols[i] is not None else 0
        valid_bars.append((int(ts), float(o), float(c), v))

    spark_raw = [b[2] for b in valid_bars[-96:]]
    step = max(1, len(spark_raw) // 48)
    sparkline = [round(v, 2) for v in spark_raw[::step]][-48:]
    if sparkline and round(reg_price, 2) != sparkline[-1]:
        sparkline.append(round(reg_price, 2))

    cutoff_6h = (valid_bars[-1][0] - 6 * 3600) if valid_bars else 0
    up_vol, down_vol = 0, 0
    for ts, o, c, v in valid_bars:
        if ts >= cutoff_6h:
            weight = max(v, 1)
            if c > o:
                up_vol += weight
            elif c < o:
                down_vol += weight
            else:
                up_vol += weight // 2
                down_vol += weight // 2
    vol_buy_ratio = (up_vol / (up_vol + down_vol)) if (up_vol + down_vol) > 0 else 0.5

    day_high = (
        twse_hi
        if (twse_hi is not None and twse_hi > 0)
        else (cnbc_hi if (cnbc_hi is not None and cnbc_hi > 0) else float(q.get("regularMarketDayHigh") or meta.get("regularMarketDayHigh") or reg_price))
    )
    day_low = (
        twse_lo
        if (twse_lo is not None and twse_lo > 0)
        else (cnbc_lo if (cnbc_lo is not None and cnbc_lo > 0) else float(q.get("regularMarketDayLow") or meta.get("regularMarketDayLow") or reg_price))
    )

    return {
        "symbol": sym,
        "displaySymbol": item_cfg["displaySymbol"],
        "name": item_cfg["name"],
        "enName": item_cfg["enName"],
        "category": item_cfg["category"],
        "isHolding": bool(item_cfg.get("isHolding", False)),
        "holdingBadge": item_cfg.get("holdingBadge", ""),
        "price": round(reg_price, 2),
        "change": round(change, 2),
        "changePct": round(change_pct, 2),
        "isUp": change_pct >= 0,
        "session": session_label,
        "quoteTs": int(reg_time),
        "prevClose": round(prev_close, 2),
        "updatedAt": dt.datetime.fromtimestamp(reg_time, TW_TZ).strftime("%m/%d %H:%M") if reg_time else "",
        "regularPrice": round(reg_price, 2),
        "regularChangePct": round(change_pct, 2),
        "extChangePct": None,
        "dayHigh": round(max(day_high, reg_price), 2),
        "dayLow": round(min(day_low, reg_price), 2),
        "high52w": round(float(q.get("fiftyTwoWeekHigh") or meta.get("fiftyTwoWeekHigh") or reg_price), 2),
        "sparkline": sparkline,
        "_volBuyRatio6h": round(vol_buy_ratio, 4),
    }


def fetch_tw_market_headlines() -> list[dict]:
    tw_must = ["台股", "加權", "台積電", "外資", "投信", "三大法人", "AI", "半導體", "聯發科", "鴻海", "廣達", "0050", "台指期"]
    q1 = '("台股" OR "加權指數" OR "外資" OR "三大法人" OR "台指期") (台積電 OR AI OR 半導體 OR 電子股) when:1d'
    q2 = '("2330" OR "台積電" OR "聯發科" OR "鴻海" OR "廣達" OR "奇鋐" OR "緯穎" OR "0050") 台股 when:1d'
    pool = (
        fetch_google_news_rss(q1, "zh-TW", max_age_hours=26.0, must_match=tw_must)
        + fetch_google_news_rss(q2, "zh-TW", max_age_hours=26.0, must_match=tw_must)
    )
    tier_main = [p for p in pool if p["source"] not in BLOG_SOURCES]
    candidates = tier_main if len(tier_main) >= 8 else pool
    candidates.sort(key=lambda x: (x["tier"] * 14400 + x["pubTs"]), reverse=True)

    curated: list[dict] = []
    for item in candidates:
        zh_title = clean_headline_title(translate_en_to_zhtw(item["title"]), item["source"])
        if cjk_char_count(zh_title) < 2:
            continue
        if any(title_similarity(zh_title, c["title"]) > 0.40 for c in curated):
            continue
        curated.append(
            {
                "title": zh_title,
                "source": item["source"],
                "url": item["url"],
                "age": format_age_label(item["ageHours"]),
                "pubTs": item["pubTs"],
            }
        )
        if len(curated) >= 8:
            break
    return curated


def fetch_tw_flash() -> list[dict]:
    queries = [
        (
            '("台積電" OR "聯發科" OR "鴻海" OR "廣達" OR "奇鋐" OR "緯穎" OR "台達電" OR "日月光") (法說 OR 財報 OR 營收 OR CoWoS OR GB200 OR 漲停 OR 跌停 OR 外資 OR 目標價) when:2d',
            "zh-TW",
            36.0,
        ),
        (
            '("台股" OR "加權指數" OR "外資買超" OR "外資賣超" OR "三大法人" OR "央行" OR "金管會" OR "國安基金") when:1d',
            "zh-TW",
            28.0,
        ),
        (
            '("世芯" OR "創意" OR "緯創" OR "智邦" OR "0050" OR "006208" OR "0052" OR "00878") 台股 when:2d',
            "zh-TW",
            36.0,
        ),
    ]
    pool: list[dict] = []
    with concurrent.futures.ThreadPoolExecutor(max_workers=3) as ex:
        futs = [ex.submit(fetch_google_news_rss, q, lang, max_h) for q, lang, max_h in queries]
        for f in futs:
            pool.extend(f.result())

    sorted_pool = sorted(pool, key=lambda x: (x["tier"] * 10800 + x["pubTs"]), reverse=True)
    selected: list[dict] = []
    ticker_counts: dict[str, int] = {}

    for it in sorted_pool:
        src = it["source"]
        if src in FLASH_BLOCKED_SOURCES:
            continue
        raw_t = clean_headline_title(it["title"], src)
        low = f" {raw_t.lower()} "
        if any(cb in low for cb in FLASH_CLICKBAIT_NOISE):
            continue

        matched_tickers = [sym for sym, _, kws in TW_FLASH_ENTITIES if any(k in low for k in kws)]
        is_macro = any(mk in low for mk in ["外資", "三大法人", "投信", "加權", "央行", "金管會", "國安基金", "台指期", "匯率", "台幣"])
        if not matched_tickers and not is_macro:
            continue

        primary_key = matched_tickers[0] if matched_tickers else "法人/大盤"
        if ticker_counts.get(primary_key, 0) >= 2:
            continue

        zh_title = clean_headline_title(translate_en_to_zhtw(raw_t), src)
        if cjk_char_count(zh_title) < 2:
            continue
        if any(title_similarity(zh_title, s["title"]) > 0.38 for s in selected):
            continue

        ticker_counts[primary_key] = ticker_counts.get(primary_key, 0) + 1
        tags: list[str] = []
        if is_macro:
            tags.append("法人/大盤")
        tags.extend(matched_tickers[:2])
        if not tags:
            tags.append("台股AI")

        urgent = any(uk in low for uk in FLASH_URGENT_KEYWORDS + ["漲停", "跌停", "法說", "營收創高", "外資大買", "外資大賣"])
        affects_holdings = bool(is_macro or (set(matched_tickers) & {"2330", "2454", "2317", "2382", "3017", "6669", "0050"}))

        selected.append(
            {
                "title": zh_title,
                "source": src,
                "url": it["url"],
                "tags": tags[:2],
                "urgent": urgent,
                "isOutage": False,
                "isMacro": is_macro,
                "affectsHoldings": affects_holdings,
                "timeTW": dt.datetime.fromtimestamp(it["pubTs"], TW_TZ).strftime("%m/%d %H:%M"),
                "clockTW": dt.datetime.fromtimestamp(it["pubTs"], TW_TZ).strftime("%H:%M"),
                "age": format_age_label(it["ageHours"]),
                "pubTs": it["pubTs"],
            }
        )
        if len(selected) >= 14:
            break

    selected.sort(key=lambda x: x["pubTs"], reverse=True)
    return selected


def build_tw_cio_advisory(
    tw_indices: list[dict],
    tw_stocks: list[dict],
    tw_insights: dict[str, dict],
    us_stocks: list[dict] | None = None,
    cnn_fg: dict | None = None,
    tw_index_vals: dict[str, dict] | None = None,
) -> dict:
    s_map = {s["symbol"]: s for s in tw_stocks}
    i_map = {x["symbol"]: x for x in tw_indices}
    us_map = {s["symbol"]: s for s in (us_stocks or [])}
    cnn_fg = cnn_fg or {}
    tw_index_vals = tw_index_vals or {}

    taiex = i_map.get("^TWII", {})
    taiex_p = taiex.get("close", 40300.0)
    taiex_chg = taiex.get("changePct", 0.0)
    tw_pe = tw_index_vals.get("^TWII") or {}
    pe_prefix = ""
    if tw_pe.get("currentPe") and (tw_pe.get("avg10yPe") or tw_pe.get("avg5yPe") or tw_pe.get("avg3yPe")):
        tw_avg10 = tw_pe.get("avg10yPe")
        tw_avg5 = tw_pe.get("avg5yPe") or tw_pe.get("avg3yPe")
        ref_txt = f"10年均 {tw_avg10:.1f}x / 5年均 {tw_avg5:.1f}x" if tw_avg10 else f"5年均 {tw_avg5:.1f}x"
        pe_prefix = f"台股大盤 TTM PE 報 {tw_pe['currentPe']:.1f}x（{ref_txt}，{tw_pe['status']}）"
    if cnn_fg.get("score") is not None:
        sep = "、" if pe_prefix else ""
        pe_prefix += f"{sep}美股 CNN 恐懼貪婪 {float(cnn_fg['score']):.0f}（{cnn_fg.get('ratingZh', '')}）"
    pe_prefix = f"{pe_prefix}。" if pe_prefix else ""

    s2330 = s_map.get("2330.TW", {})
    s2454 = s_map.get("2454.TW", {})
    s2317 = s_map.get("2317.TW", {})
    s2382 = s_map.get("2382.TW", {})
    s3017 = s_map.get("3017.TW", {})
    s6669 = s_map.get("6669.TW", {})
    s0050 = s_map.get("0050.TW", {})
    s006208 = s_map.get("006208.TW", {})
    tsm_adr = us_map.get("TSM", {})

    if taiex_chg <= -1.2:
        regime_tag = f"外資調節震盪期 (加權 {taiex_chg:+.2f}%)"
        regime_tone = "caution"
        regime_summary = (
            f"{pe_prefix}台股加權指數報 {taiex_p:,.2f} ({taiex_chg:+.2f}%)，隨美股費半與科技權值情緒連動回檔。"
            "左側操作嚴守「買黑不買紅」：高本益比散熱與組裝股拉回至低接支撐帶再分批承接，並優先留意 0050 / 006208 回檔買點。"
        )
    elif taiex_chg >= 1.0:
        regime_tag = f"多頭攻堅順風期 (加權 {taiex_chg:+.2f}%)"
        regime_tone = "bull"
        regime_summary = (
            f"{pe_prefix}加權指數強勢上攻至 {taiex_p:,.2f} ({taiex_chg:+.2f}%)，權值股與 AI 伺服器供應鏈同步點火。"
            "核心部位續抱讓獲利奔跑，左側買盤切忌盤中追高，待回測均線支撐帶再分批佈局。"
        )
    else:
        regime_tag = f"高檔區間換手・個股表現期 (加權 {taiex_chg:+.2f}%)"
        regime_tone = "neutral"
        regime_summary = (
            f"{pe_prefix}加權指數於 {taiex_p:,.2f} ({taiex_chg:+.2f}%) 區間震盪整理，資金在先進製程、IC設計與 AI 伺服器間良性輪動。"
            "左側低接請對照上方投資長評分與支撐區間，僅針對已回測低接帶且基本面穩健之 AI 權值分批進場。"
        )

    adr_p = tsm_adr.get("price", 374.0)
    adr_chg = tsm_adr.get("changePct", 0.0)
    cards = [
        {
            "title": f"2330 台積電 (NT${s2330.get('price', 0):,.0f}) ＆ 2454 聯發科 (NT${s2454.get('price', 0):,.0f}) — 雙晶片核心",
            "action": "逢低分批佈局",
            "actionType": "hold",
            "detail": (
                f"台積電 ADR 最新報 ${adr_p:.2f} ({adr_chg:+.2f}%)，台股現貨展現強勁低接買盤（CoWoS 與 2 奈米產能滿載至 2027 年）；"
                f"聯發科 ({s2454.get('changePct', 0):+.2f}%) 受惠天璣旗艦晶片與雲端 AI ASIC 專案推進，雙龍頭拉回皆為中長線核心買點。"
            ),
        },
        {
            "title": f"2317 鴻海 (NT${s2317.get('price', 0):,.1f}) ＆ 2382 廣達 (NT${s2382.get('price', 0):,.1f}) — AI 伺服器機櫃雙雄",
            "action": "區間守穩續抱",
            "actionType": "hold",
            "detail": (
                f"鴻海 ({s2317.get('changePct', 0):+.2f}%) 與廣達 ({s2382.get('changePct', 0):+.2f}%) 為輝達 Blackwell / GB200 / GB300 整機櫃出貨主力，"
                "下檔具高殖利率與低本益比保護，建議沿月季線支撐區間操作，不隨短線外資期貨結算噪音殺低。"
            ),
        },
        {
            "title": f"3017 奇鋐 (NT${s3017.get('price', 0):,.0f}) ＆ 6669 緯穎 (NT${s6669.get('price', 0):,.0f}) — 高彈性液冷與 ASIC 伺服器",
            "action": "嚴控部位・等止跌紅K",
            "actionType": "watch" if min(s3017.get("changePct", 0), s6669.get("changePct", 0)) < -3.0 else "hold",
            "detail": (
                f"奇鋐 ({s3017.get('changePct', 0):+.2f}%) 掌握 CSP 液冷散熱水冷板高市佔，緯穎 ({s6669.get('changePct', 0):+.2f}%) 深度綁定雲端大廠自研 ASIC 伺服器。"
                "高價股 Beta 值高、受美股科技股修正波動較大，務必等量縮止跌紅 K 再分批承接，嚴禁單筆重倉追高。"
            ),
        },
        {
            "title": f"0050 (NT${s0050.get('price', 0):,.2f}) ＆ 006208 (NT${s006208.get('price', 0):,.2f}) — 市值型 ETF 長線引擎",
            "action": "大盤回檔優先加碼",
            "actionType": "bull" if taiex_chg <= -1.5 else "hold",
            "detail": (
                f"0050 ({s0050.get('changePct', 0):+.2f}%) 與 006208 ({s006208.get('changePct', 0):+.2f}%) 涵蓋逾 55% 台積電與台灣前 50 大權值龍頭。"
                "每當加權指數單日回檔逾 1.5%–2% 時，即為紀律執行定期定額與逢低單筆加碼的最佳擊球區。"
            ),
        },
    ]

    non_core = [s for s in tw_stocks if not s.get("isHolding")]
    biggest_drop = min(tw_stocks, key=lambda x: x["changePct"], default=None)
    strongest_gain = max(tw_stocks, key=lambda x: x["changePct"], default=None)
    scanner_bullets = []
    if strongest_gain and strongest_gain["changePct"] > 0:
        sg_sent = tw_insights.get(strongest_gain["symbol"], {}).get("sentiment", {})
        scanner_bullets.append(
            f"盤面抗跌領頭羊：{strongest_gain['displaySymbol']} {strongest_gain['name']} 逆勢表現 {strongest_gain['changePct']:+.2f}% "
            f"(6H 網友想買 {sg_sent.get('buyPct', 50)}%)，法人買盤相對穩健。"
        )
    if biggest_drop and biggest_drop["changePct"] <= -3.0:
        bd_sent = tw_insights.get(biggest_drop["symbol"], {}).get("sentiment", {})
        scanner_bullets.append(
            f"短線修正觀察：{biggest_drop['displaySymbol']} {biggest_drop['name']} 回檔 {biggest_drop['changePct']:+.2f}% "
            f"(6H 網友想賣 {bd_sent.get('sellPct', 50)}%)，高估值 AI 供應鏈短線獲利了結賣壓湧現，宜靜待籌碼沉澱。"
        )
    if non_core:
        s0052 = s_map.get("0052.TW")
        if s0052:
            scanner_bullets.append(
                f"高含積量 ETF 追蹤：0052 富邦科技最新報 NT${s0052['price']:,.2f} ({s0052['changePct']:+.2f}%)，"
                "台積電權重高達約 65%，適合看好先進製程獨佔優勢但想分散單一個股波動的投資人。"
            )

    return {
        "regimeTag": regime_tag,
        "regimeTone": regime_tone,
        "regimeSummary": regime_summary,
        "cards": cards,
        "scannerBullets": scanner_bullets,
    }


def run_fast_quotes_patch(data_dir: Path, now_iso: str, now_tw_str: str) -> bool:
    """Blazing-fast (~2-3s) quote-only patch for 45s live-data daemon without re-fetching 40+ chart histories or RSS news."""
    us_path = data_dir / "quotes.json"
    tw_path = data_dir / "tw_quotes.json"
    if not us_path.exists() or not tw_path.exists():
        return False
    try:
        us_payload = json.loads(us_path.read_text(encoding="utf-8"))
        tw_payload = json.loads(tw_path.read_text(encoding="utf-8"))
    except Exception:
        return False
    if [x.get("symbol") for x in (tw_payload.get("indices") or [])] != [x["symbol"] for x in TW_INDICES]:
        return False

    yc = YahooClient()
    tw_all_syms = list({x["symbol"] for x in TW_INDICES} | {x["symbol"] for x in TW_WATCHLIST})
    us_fut_syms = [x["futuresSymbol"] for x in INDICES if x.get("futuresSymbol")]
    us_all_syms = [x["symbol"] for x in INDICES] + us_fut_syms + [x["symbol"] for x in WATCHLIST]
    all_symbols = us_all_syms + tw_all_syms

    us_cnbc_map_cfg = {
        "^DJI": ".DJI", "^NDX": ".NDX", "^IXIC": ".IXIC", "^GSPC": ".SPX",
        "YM=F": "@DJ.1", "NQ=F": "@ND.1", "ES=F": "@SP.1",
        "CL=F": "@CL.1", "^VIX": ".VIX",
    }
    cnbc_syms = list(
        {us_cnbc_map_cfg.get(s, s) for s in us_all_syms}
        | {x.get("cnbcSymbol", x["symbol"]) for x in TW_INDICES}
        | {x["symbol"] for x in TW_WATCHLIST}
    )

    with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
        f_yh = pool.submit(yc.get_quotes, all_symbols)
        f_cnbc = pool.submit(fetch_cnbc_quote_map, cnbc_syms)
        f_twse = pool.submit(fetch_twse_mis_quote_map, tw_all_syms)
        q_map = f_yh.result()
        cnbc_map = f_cnbc.result()
        twse_map = f_twse.result()

    if not q_map and not cnbc_map and not twse_map:
        return False

    us_session_overview = get_market_session_overview()
    cur_us_code = us_session_overview["sessionCode"]
    now_ts = int(time.time())

    # 1. Patch US indices & their live futures (YM=F, NQ=F, ES=F)
    idx_cfg_by_sym = {x["symbol"]: x for x in INDICES}
    for idx_obj in us_payload.get("indices") or []:
        sym = idx_obj.get("symbol", "")
        idx_cfg = idx_cfg_by_sym.get(sym)
        if idx_cfg:
            fut_obj = build_index_futures_obj(idx_cfg, q_map, cnbc_map)
            if fut_obj:
                idx_obj["futures"] = fut_obj
        q = q_map.get(sym, {})
        cq = cnbc_map.get(us_cnbc_map_cfg.get(sym, sym).upper(), {})
        reg_p = _parse_cnbc_float(cq.get("last"))
        if reg_p is None:
            reg_p = float(q["regularMarketPrice"]) if q.get("regularMarketPrice") is not None else None
        if reg_p is None or reg_p <= 0:
            continue
        cnbc_prev = _parse_cnbc_float(cq.get("previous_day_closing"))
        cnbc_chg = _parse_cnbc_float(cq.get("change"))
        cnbc_pct = _parse_cnbc_float(cq.get("change_pct"))
        fallback_prev = (
            float(q["regularMarketPreviousClose"])
            if q.get("regularMarketPreviousClose")
            else idx_obj.get("prevClose")
        )
        mkt_st = str(cq.get("curmktstatus") or q.get("marketState") or "").upper()
        reg_ts_val = int(q.get("regularMarketTime") or 0)
        is_fresh = (reg_ts_val == 0) or ((now_ts - reg_ts_val) < 45 * 60)
        is_live = bool(cur_us_code == "REGULAR" and mkt_st in ("REG_MKT", "REGULAR") and is_fresh)
        prev_c = _resolve_cnbc_prev_close(reg_p, cnbc_prev, cnbc_chg, fallback_prev, is_live)
        cnbc_rolled = (
            cnbc_prev is not None
            and abs(reg_p - cnbc_prev) < 1e-6
            and cnbc_chg is not None
            and abs(cnbc_chg) > 1e-6
        )
        chg = cnbc_chg if cnbc_rolled else (reg_p - prev_c)
        chg_pct = (
            cnbc_pct
            if (cnbc_rolled and cnbc_pct is not None)
            else ((chg / prev_c * 100.0) if prev_c else 0.0)
        )
        idx_obj["close"] = round(reg_p, 2)
        idx_obj["prevClose"] = round(prev_c, 2)
        idx_obj["change"] = round(chg, 2)
        idx_obj["changePct"] = round(chg_pct, 2)
        idx_obj["isUp"] = chg >= 0
        idx_obj["isLive"] = is_live
        idx_obj["statusLabel"] = (
            "盤中即時"
            if is_live
            else ("提早收盤 (13:00 ET)" if idx_obj.get("isEarlyClose") else "收盤")
        )
        hi_v = _parse_cnbc_float(cq.get("high")) or q.get("regularMarketDayHigh")
        lo_v = _parse_cnbc_float(cq.get("low")) or q.get("regularMarketDayLow")
        if hi_v is not None:
            idx_obj["high"] = round(max(float(hi_v), reg_p), 2)
        if lo_v is not None:
            idx_obj["low"] = round(min(float(lo_v), reg_p), 2)
        if is_live:
            idx_obj["quoteTs"] = now_ts
            _append_or_reset_intraday_point(
                idx_obj,
                NY_TZ,
                now_ts,
                str(idx_obj.get("openHm") or "09:30"),
            )

    # 2. Patch US watchlist (supports Overnight, Pre, Regular, Post)
    for st in us_payload.get("watchlist") or []:
        sym = st.get("symbol", "")
        q = q_map.get(sym, {})
        cq = cnbc_map.get(us_cnbc_map_cfg.get(sym, sym).upper(), {})
        reg_p = _parse_cnbc_float(cq.get("last"))
        if reg_p is None and q.get("regularMarketPrice") is not None:
            reg_p = float(q["regularMarketPrice"])
        if reg_p is None or reg_p <= 0:
            reg_p = float(st.get("regularPrice") or st.get("price") or 0.0)
        if reg_p <= 0:
            continue

        cnbc_prev = _parse_cnbc_float(cq.get("previous_day_closing"))
        cnbc_reg_chg = _parse_cnbc_float(cq.get("change"))
        cnbc_reg_pct = _parse_cnbc_float(cq.get("change_pct"))
        fallback_prev = (
            float(q["regularMarketPreviousClose"])
            if q.get("regularMarketPreviousClose")
            else (float(st["prevClose"]) if st.get("prevClose") else None)
        )
        reg_ts = int(q.get("regularMarketTime") or 0)
        mkt_state = str(q.get("marketState") or cq.get("curmktstatus") or "").upper()
        is_reg_live = bool(cur_us_code == "REGULAR" and mkt_state in ("REGULAR", "REG_MKT"))
        reg_prev = _resolve_cnbc_prev_close(reg_p, cnbc_prev, cnbc_reg_chg, fallback_prev, is_reg_live)

        cands: list[tuple[int, float, str]] = []
        reg_lbl = "盤中" if is_reg_live else "收盤"
        cands.append((reg_ts or 1, float(reg_p), reg_lbl))

        for field_p, field_t, lbl in [
            ("preMarketPrice", "preMarketTime", "盤前"),
            ("postMarketPrice", "postMarketTime", "盤後"),
            ("overnightMarketPrice", "overnightMarketTime", "夜盤"),
        ]:
            val = q.get(field_p)
            ts = int(q.get(field_t) or 0)
            if val is not None and float(val) > 0:
                if ts <= 0 and lbl == "夜盤" and (mkt_state == "OVERNIGHT" or cur_us_code == "OVERNIGHT"):
                    ts = now_ts
                if ts > 0:
                    cands.append((ts, float(val), lbl))

        ext = cq.get("ExtendedMktQuote")
        if isinstance(ext, dict) and mkt_state not in ("REGULAR", "REG_MKT") and sym not in ("^VIX", "CL=F"):
            ext_p = _parse_cnbc_float(ext.get("last"))
            ext_t_raw = ext.get("last_time")
            ext_ts = 0
            if ext_t_raw:
                try:
                    ext_ts = int(dt.datetime.fromisoformat(str(ext_t_raw).replace("Z", "+00:00")).timestamp())
                except Exception:
                    ext_ts = 0
            if ext_p is not None and ext_p > 0 and ext_ts > 0:
                ext_type = str(ext.get("type") or "").upper()
                ext_ts_lbl = classify_et_session(ext_ts)
                ext_lbl = "夜盤" if ext_ts_lbl == "夜盤" else ("盤前" if ("PRE" in ext_type or ext_ts_lbl == "盤前") else "盤後")
                cands.append((ext_ts, ext_p, ext_lbl))

        cands.sort(key=lambda x: x[0])
        latest_ts, latest_price, session_label = cands[-1]

        if sym == "CL=F":
            if mkt_state in ("REGULAR", "REG_MKT"):
                session_label = "期貨夜盤" if cur_us_code == "OVERNIGHT" else ("期貨盤前" if cur_us_code == "PRE" else "期貨盤中")
            else:
                session_label = "期貨收盤"
        elif sym == "^VIX":
            session_label = "盤中" if mkt_state in ("REGULAR", "REG_MKT") else "收盤"

        use_yh_overnight_chg = (
            session_label == "夜盤"
            and q.get("overnightMarketPrice") is not None
            and abs(latest_price - float(q["overnightMarketPrice"])) < 0.015
            and q.get("overnightMarketChange") is not None
            and q.get("overnightMarketChangePercent") is not None
        )
        use_yh_pre_chg = (
            session_label == "盤前"
            and q.get("preMarketPrice") is not None
            and abs(latest_price - float(q["preMarketPrice"])) < 0.015
            and q.get("preMarketChange") is not None
            and q.get("preMarketChangePercent") is not None
        )
        if use_yh_overnight_chg:
            chg = float(q["overnightMarketChange"])
            chg_pct = float(q["overnightMarketChangePercent"])
        elif use_yh_pre_chg:
            chg = float(q["preMarketChange"])
            chg_pct = float(q["preMarketChangePercent"])
        else:
            base_c = float(reg_p) if session_label in ("盤前", "夜盤") else float(reg_prev or reg_p)
            chg = latest_price - base_c
            chg_pct = (chg / base_c * 100.0) if base_c else 0.0

        cnbc_stock_rolled = (
            cnbc_prev is not None
            and abs(reg_p - cnbc_prev) < 1e-6
            and cnbc_reg_chg is not None
            and abs(cnbc_reg_chg) > 1e-6
        )
        reg_chg_pct = (
            cnbc_reg_pct
            if (cnbc_stock_rolled and cnbc_reg_pct is not None)
            else (((reg_p - reg_prev) / reg_prev * 100.0) if reg_prev else 0.0)
        )
        ext_diff_pct = (
            float(q["overnightMarketChangePercent"])
            if use_yh_overnight_chg
            else (
                ((latest_price - reg_p) / reg_p * 100.0)
                if (reg_p and session_label not in ("盤中", "收盤", "期貨盤中", "期貨夜盤", "期貨盤前", "期貨收盤"))
                else None
            )
        )

        st["price"] = round(latest_price, 2)
        st["prevClose"] = round(reg_prev, 2)
        st["regularPrice"] = round(reg_p, 2)
        st["regularChangePct"] = round(reg_chg_pct, 2)
        st["change"] = round(chg, 2)
        st["changePct"] = round(chg_pct, 2)
        st["extChangePct"] = round(ext_diff_pct, 2) if ext_diff_pct is not None else None
        st["isUp"] = chg_pct >= 0
        st["session"] = session_label
        st["quoteTs"] = int(latest_ts if latest_ts > 1 else now_ts)
        st["updatedAt"] = dt.datetime.fromtimestamp(st["quoteTs"], TW_TZ).strftime("%m/%d %H:%M")
        hi_v = _parse_cnbc_float(cq.get("high")) or q.get("regularMarketDayHigh")
        lo_v = _parse_cnbc_float(cq.get("low")) or q.get("regularMarketDayLow")
        if hi_v is not None:
            st["dayHigh"] = round(max(float(hi_v), latest_price), 2)
        if lo_v is not None:
            st["dayLow"] = round(min(float(lo_v), latest_price), 2)
        sp = st.get("sparkline") or []
        if sp:
            sp[-1] = st["price"]

    # 3. Patch TW indices & watchlist (TWSE MIS 5s official -> CNBC -> Yahoo)
    now_tw = dt.datetime.now(TW_TZ)
    hm_tw = now_tw.hour * 60 + now_tw.minute
    tw_is_live = bool(now_tw.weekday() < 5 and (9 * 60 <= hm_tw < 13 * 60 + 32))
    tw_today_str = now_tw.strftime("%Y-%m-%d")
    tw_idx_cfg_map = {x["symbol"]: x for x in TW_INDICES}
    tw_idx_cnbc = {x["symbol"]: x.get("cnbcSymbol", x["symbol"]) for x in TW_INDICES}

    for idx_obj in tw_payload.get("indices") or []:
        sym = idx_obj.get("symbol", "")
        icfg = tw_idx_cfg_map.get(sym, {})
        o_min = int(icfg.get("openMin", 9 * 60))
        c_min = int(icfg.get("closeMin", 13 * 60 + 30))
        l_s = icfg.get("lunchStartMin")
        l_e = icfg.get("lunchEndMin")
        idx_lunch = bool(l_s is not None and l_e is not None and l_s <= hm_tw < l_e)
        idx_live = bool(now_tw.weekday() < 5 and (o_min <= hm_tw < c_min + 2) and not idx_lunch)

        tq = twse_map.get(sym, {})
        cq = _cnbc_tw_lookup(cnbc_map, sym, tw_idx_cnbc.get(sym))
        q = q_map.get(sym, {})
        last_p = tq.get("last")
        if last_p is None:
            last_p = _parse_cnbc_float(cq.get("last"))
        if last_p is None and q.get("regularMarketPrice") is not None:
            last_p = float(q["regularMarketPrice"])
        if last_p is None or last_p <= 0:
            continue
        cnbc_ts_val = _parse_cnbc_ts(cq)
        q_ts = int(tq.get("ts") or cnbc_ts_val or q.get("regularMarketTime") or now_ts)
        q_date = dt.datetime.fromtimestamp(q_ts, TW_TZ).strftime("%Y-%m-%d")
        idx_live = bool(idx_live and q_date == tw_today_str)

        cnbc_prev_val = _parse_cnbc_float(cq.get("previous_day_closing"))
        cnbc_chg_val = _parse_cnbc_float(cq.get("change"))
        raw_prev = tq.get("prev") or cnbc_prev_val
        prev_c = _resolve_cnbc_prev_close(
            last_p,
            raw_prev,
            cnbc_chg_val if not tq.get("prev") else None,
            float(idx_obj["prevClose"]) if idx_obj.get("prevClose") else None,
            idx_live,
        )
        chg = last_p - prev_c
        chg_pct = (chg / prev_c * 100.0) if prev_c else 0.0
        idx_obj["close"] = round(last_p, 2)
        idx_obj["prevClose"] = round(prev_c, 2)
        idx_obj["change"] = round(chg, 2)
        idx_obj["changePct"] = round(chg_pct, 2)
        idx_obj["isUp"] = chg >= 0
        idx_obj["isLive"] = idx_live
        idx_obj["inLunch"] = idx_lunch
        idx_obj["statusLabel"] = "盤中即時" if idx_live else ("午休 (11:30 復盤)" if idx_lunch else "收盤")
        idx_obj["quoteTs"] = q_ts
        hi_v = tq.get("high") or _parse_cnbc_float(cq.get("high"))
        lo_v = tq.get("low") or _parse_cnbc_float(cq.get("low"))
        if hi_v is not None and float(hi_v) > 0:
            idx_obj["high"] = round(max(float(hi_v), last_p), 2)
        if lo_v is not None and float(lo_v) > 0:
            idx_obj["low"] = round(min(float(lo_v), last_p), 2)
        if idx_live:
            _append_or_reset_intraday_point(
                idx_obj,
                TW_TZ,
                q_ts,
                str(icfg.get("openHm") or ("09:00" if sym == "^TWII" else "08:00")),
            )

    for st in tw_payload.get("watchlist") or []:
        sym = st.get("symbol", "")
        tq = twse_map.get(sym, {})
        cq = _cnbc_tw_lookup(cnbc_map, sym)
        q = q_map.get(sym, {})
        last_p = tq.get("last")
        if last_p is None:
            last_p = _parse_cnbc_float(cq.get("last"))
        if last_p is None and q.get("regularMarketPrice") is not None:
            last_p = float(q["regularMarketPrice"])
        if last_p is None or last_p <= 0:
            continue
        cnbc_prev_val = _parse_cnbc_float(cq.get("previous_day_closing"))
        cnbc_chg_val = _parse_cnbc_float(cq.get("change"))
        raw_prev = tq.get("prev") or cnbc_prev_val
        prev_c = _resolve_cnbc_prev_close(
            last_p,
            raw_prev,
            cnbc_chg_val if not tq.get("prev") else None,
            float(st["prevClose"]) if st.get("prevClose") else None,
            tw_is_live,
        )
        chg = last_p - prev_c
        chg_pct = (chg / prev_c * 100.0) if prev_c else 0.0
        q_ts = int(tq.get("ts") or _parse_cnbc_ts(cq) or q.get("regularMarketTime") or now_ts)
        st_live = bool(tw_is_live and dt.datetime.fromtimestamp(q_ts, TW_TZ).strftime("%Y-%m-%d") == tw_today_str)
        st["price"] = round(last_p, 2)
        st["prevClose"] = round(prev_c, 2)
        st["regularPrice"] = round(last_p, 2)
        st["regularChangePct"] = round(chg_pct, 2)
        st["change"] = round(chg, 2)
        st["changePct"] = round(chg_pct, 2)
        st["isUp"] = chg_pct >= 0
        st["session"] = "盤中" if st_live else "收盤"
        st["quoteTs"] = q_ts
        st["updatedAt"] = dt.datetime.fromtimestamp(q_ts, TW_TZ).strftime("%m/%d %H:%M")
        hi_v = tq.get("high") or _parse_cnbc_float(cq.get("high")) or q.get("regularMarketDayHigh")
        lo_v = tq.get("low") or _parse_cnbc_float(cq.get("low")) or q.get("regularMarketDayLow")
        if hi_v is not None and float(hi_v) > 0:
            st["dayHigh"] = round(max(float(hi_v), last_p), 2)
        if lo_v is not None and float(lo_v) > 0:
            st["dayLow"] = round(min(float(lo_v), last_p), 2)
        sp = st.get("sparkline") or []
        if sp:
            sp[-1] = st["price"]

    us_payload["generatedAt"] = now_iso
    us_payload["updatedAtTW"] = now_tw_str
    us_payload["refreshIntervalSeconds"] = 45
    us_payload["marketSession"] = us_session_overview
    us_path.write_text(json.dumps(us_payload, ensure_ascii=False, indent=2), encoding="utf-8")

    tw_payload["generatedAt"] = now_iso
    tw_payload["updatedAtTW"] = now_tw_str
    tw_payload["refreshIntervalSeconds"] = 45
    tw_payload["marketSession"] = get_tw_market_session_overview()
    tw_path.write_text(json.dumps(tw_payload, ensure_ascii=False, indent=2), encoding="utf-8")
    print(
        f"[ok] Fast-patched quotes.json & tw_quotes.json "
        f"(Yahoo={len(q_map)}, CNBC={len(cnbc_map)}, TWSE_MIS={len(twse_map)})"
    )
    return True


def main() -> None:
    parser = argparse.ArgumentParser(description="Fetch US & Taiwan Stock Watchlist quotes, flash & 6H insights.")
    parser.add_argument("--mode", choices=["all", "quotes", "quotes-fast", "insights", "flash", "forecast"], default="all")
    parser.add_argument(
        "--preopen-check",
        action="store_true",
        help="Only run if current America/New_York time is in the 09:00-09:29 ET pre-open window.",
    )
    args = parser.parse_args()

    if args.preopen_check:
        now_et = dt.datetime.now(NY_TZ)
        if not (now_et.weekday() < 5 and now_et.hour == 9 and now_et.minute <= 29):
            print(f"[skip] Pre-open check: NY time is {now_et.strftime('%H:%M %Z')}, skipping duplicate DST slot.")
            return

    root_dir = Path(__file__).resolve().parent.parent
    data_dir = root_dir / "data"
    data_dir.mkdir(parents=True, exist_ok=True)

    now_tw_str = dt.datetime.now(TW_TZ).strftime("%Y-%m-%d %H:%M:%S")
    now_iso = dt.datetime.now(UTC_TZ).isoformat()

    if args.mode == "forecast":
        existing_us_ins = {}
        existing_tw_ins = {}
        try:
            if (data_dir / "insights.json").exists():
                existing_us_ins = json.loads((data_dir / "insights.json").read_text(encoding="utf-8"))
            if (data_dir / "tw_insights.json").exists():
                existing_tw_ins = json.loads((data_dir / "tw_insights.json").read_text(encoding="utf-8"))
        except Exception:
            pass
        us_fc, tw_fc = build_market_forecasts(
            existing_us_ins.get("indexValuations"),
            existing_tw_ins.get("indexValuations"),
            data_dir / "forecast_history.json",
        )
        if us_fc and existing_us_ins:
            existing_us_ins["marketForecast"] = us_fc
            existing_us_ins["generatedAt"] = now_iso
            existing_us_ins["updatedAtTW"] = now_tw_str
            (data_dir / "insights.json").write_text(
                json.dumps(existing_us_ins, ensure_ascii=False, indent=2), encoding="utf-8"
            )
            print(f"[ok] Updated marketForecast in data/insights.json ({len(us_fc.get('indices', []))} US indices)")
        if tw_fc and existing_tw_ins:
            existing_tw_ins["marketForecast"] = tw_fc
            existing_tw_ins["generatedAt"] = now_iso
            existing_tw_ins["updatedAtTW"] = now_tw_str
            (data_dir / "tw_insights.json").write_text(
                json.dumps(existing_tw_ins, ensure_ascii=False, indent=2), encoding="utf-8"
            )
            print(f"[ok] Updated marketForecast in data/tw_insights.json ({len(tw_fc.get('indices', []))} TW indices)")
        return

    if args.mode == "quotes-fast":
        if run_fast_quotes_patch(data_dir, now_iso, now_tw_str):
            return
        print("[info] Base quotes.json missing, falling back to full --mode quotes")
        args.mode = "quotes"

    indices_data: list[dict] = []
    stocks_quotes: list[dict] = []
    tw_indices_data: list[dict] = []
    tw_stocks_quotes: list[dict] = []

    if args.mode in ("all", "quotes", "insights"):
        yc = YahooClient()
        tw_all_syms = list({x["symbol"] for x in TW_INDICES} | {x["symbol"] for x in TW_WATCHLIST})
        us_fut_syms = [x["futuresSymbol"] for x in INDICES if x.get("futuresSymbol")]
        all_symbols = [x["symbol"] for x in INDICES] + us_fut_syms + [x["symbol"] for x in WATCHLIST] + tw_all_syms
        cnbc_fetch_syms = list(
            {x["futuresCnbc"] for x in INDICES if x.get("futuresCnbc")}
            | {x.get("cnbcSymbol", x["symbol"]) for x in TW_INDICES}
            | {x["symbol"] for x in TW_WATCHLIST}
        )
        with concurrent.futures.ThreadPoolExecutor(max_workers=3) as fetch_pool:
            f_q = fetch_pool.submit(yc.get_quotes, all_symbols)
            f_cnbc = fetch_pool.submit(fetch_cnbc_quote_map, cnbc_fetch_syms)
            f_twse = fetch_pool.submit(fetch_twse_mis_quote_map, tw_all_syms)
            q_map = f_q.result()
            cnbc_tw_map = f_cnbc.result()
            twse_map = f_twse.result()

        with concurrent.futures.ThreadPoolExecutor(max_workers=10) as pool:
            idx_futures = [pool.submit(build_index_data, yc, cfg, q_map, cnbc_tw_map) for cfg in INDICES]
            stk_futures = [pool.submit(build_stock_quote, yc, cfg, q_map) for cfg in WATCHLIST]
            tw_idx_futures = [pool.submit(build_tw_index_data, yc, cfg, q_map, cnbc_tw_map, twse_map) for cfg in TW_INDICES]
            tw_stk_futures = [pool.submit(build_tw_stock_quote, yc, cfg, q_map, cnbc_tw_map, twse_map) for cfg in TW_WATCHLIST]

            indices_data = [f.result() for f in idx_futures]
            stocks_quotes = [f.result() for f in stk_futures]
            tw_indices_data = [f.result() for f in tw_idx_futures]
            tw_stocks_quotes = [f.result() for f in tw_stk_futures]

    if args.mode in ("all", "quotes"):
        clean_stocks = [{k: v for k, v in sq.items() if not k.startswith("_")} for sq in stocks_quotes]
        quotes_payload = {
            "generatedAt": now_iso,
            "updatedAtTW": now_tw_str,
            "refreshIntervalSeconds": 45,
            "marketSession": get_market_session_overview(),
            "indices": indices_data,
            "watchlist": clean_stocks,
        }
        (data_dir / "quotes.json").write_text(
            json.dumps(quotes_payload, ensure_ascii=False, indent=2), encoding="utf-8"
        )
        print(f"[ok] Wrote data/quotes.json ({len(clean_stocks)} US stocks, {len(indices_data)} US indices)")

        clean_tw_stocks = [{k: v for k, v in sq.items() if not k.startswith("_")} for sq in tw_stocks_quotes]
        tw_quotes_payload = {
            "generatedAt": now_iso,
            "updatedAtTW": now_tw_str,
            "refreshIntervalSeconds": 45,
            "marketSession": get_tw_market_session_overview(),
            "indices": tw_indices_data,
            "watchlist": clean_tw_stocks,
        }
        (data_dir / "tw_quotes.json").write_text(
            json.dumps(tw_quotes_payload, ensure_ascii=False, indent=2), encoding="utf-8"
        )
        print(f"[ok] Wrote data/tw_quotes.json ({len(clean_tw_stocks)} TW stocks, {len(tw_indices_data)} TW indices)")

    if args.mode in ("all", "quotes", "flash"):
        with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
            f_us = pool.submit(fetch_tech30_flash)
            f_tw = pool.submit(fetch_tw_flash)
            flash_items = f_us.result()
            tw_flash_items = f_tw.result()

        flash_payload = {
            "generatedAt": now_iso,
            "updatedAtTW": now_tw_str,
            "refreshIntervalMinutes": 3,
            "universeNote": "嚴選美國前 30 大市值科技股動態 ＆ 聯準會升降息/重大宏觀政策快報",
            "items": flash_items,
        }
        (data_dir / "flash.json").write_text(
            json.dumps(flash_payload, ensure_ascii=False, indent=2), encoding="utf-8"
        )
        print(f"[ok] Wrote data/flash.json ({len(flash_items)} Tech-30 & Fed flash items)")

        tw_flash_payload = {
            "generatedAt": now_iso,
            "updatedAtTW": now_tw_str,
            "refreshIntervalMinutes": 3,
            "universeNote": "嚴選台股 AI 與半導體權值股（台積電/聯發科/鴻海/廣達/奇鋐/緯穎）＆ 三大法人/大盤重磅快報",
            "items": tw_flash_items,
        }
        (data_dir / "tw_flash.json").write_text(
            json.dumps(tw_flash_payload, ensure_ascii=False, indent=2), encoding="utf-8"
        )
        print(f"[ok] Wrote data/tw_flash.json ({len(tw_flash_items)} TW AI & Semiconductor flash items)")

    if args.mode in ("all", "insights"):
        existing_us_ins = {}
        existing_tw_ins = {}
        try:
            if (data_dir / "insights.json").exists():
                existing_us_ins = json.loads((data_dir / "insights.json").read_text(encoding="utf-8"))
        except Exception:
            pass
        try:
            if (data_dir / "tw_insights.json").exists():
                existing_tw_ins = json.loads((data_dir / "tw_insights.json").read_text(encoding="utf-8"))
        except Exception:
            pass

        vix_live = next((float(s.get("price") or 20.0) for s in stocks_quotes if s.get("symbol") == "^VIX"), 20.0)
        with concurrent.futures.ThreadPoolExecutor(max_workers=5) as pool:
            f_ape = pool.submit(fetch_apewisdom_map)
            f_mh_us = pool.submit(fetch_market_headlines)
            f_mh_tw = pool.submit(fetch_tw_market_headlines)
            f_cnn = pool.submit(fetch_cnn_fear_greed, vix_live)
            f_pe = pool.submit(
                fetch_index_pe_valuations,
                existing_us_ins.get("indexValuations"),
                existing_tw_ins.get("indexValuations"),
                yc,
                q_map,
            )
            apewisdom = f_ape.result()
            market_headlines = f_mh_us.result()
            tw_market_headlines = f_mh_tw.result()
            cnn_fg = f_cnn.result()
            us_index_vals, tw_index_vals = f_pe.result()

        with concurrent.futures.ThreadPoolExecutor(max_workers=9) as pool:
            fc_future = pool.submit(build_market_forecasts, us_index_vals, tw_index_vals, data_dir / "forecast_history.json")
            ins_futures = [
                pool.submit(
                    build_stock_insight,
                    yc, cfg, sq, apewisdom,
                    q_map.get(cfg["symbol"], {}), cnn_fg, vix_live, us_index_vals, False,
                )
                for cfg, sq in zip(WATCHLIST, stocks_quotes)
            ]
            tw_ins_futures = [
                pool.submit(
                    build_stock_insight,
                    yc, cfg, sq, {},
                    q_map.get(cfg["symbol"], {}), cnn_fg, vix_live, tw_index_vals, True,
                )
                for cfg, sq in zip(TW_WATCHLIST, tw_stocks_quotes)
            ]
            stock_insights = dict(f.result() for f in ins_futures)
            tw_stock_insights = dict(f.result() for f in tw_ins_futures)
            try:
                us_forecast, tw_forecast = fc_future.result()
            except Exception as exc:
                print(f"[warn] build_market_forecasts failed, keeping prior snapshot: {exc}", file=sys.stderr)
                us_forecast = existing_us_ins.get("marketForecast") or {}
                tw_forecast = existing_tw_ins.get("marketForecast") or {}

        cio_advisory = build_cio_advisory(indices_data, stocks_quotes, stock_insights, cnn_fg, us_index_vals)
        tw_cio_advisory = build_tw_cio_advisory(
            tw_indices_data, tw_stocks_quotes, tw_stock_insights, stocks_quotes, cnn_fg, tw_index_vals
        )

        if not us_forecast:
            us_forecast = existing_us_ins.get("marketForecast") or {}
        if not tw_forecast:
            tw_forecast = existing_tw_ins.get("marketForecast") or {}

        insights_payload = {
            "generatedAt": now_iso,
            "updatedAtTW": now_tw_str,
            "scheduleNote": "每 6 小時自動更新 ＋ 美股收盤/開盤前自動更新預測樣本",
            "cnnFearGreed": cnn_fg,
            "indexValuations": us_index_vals,
            "marketForecast": us_forecast,
            "marketHeadlines": market_headlines,
            "stocks": stock_insights,
            "cioAdvisory": cio_advisory,
        }
        (data_dir / "insights.json").write_text(
            json.dumps(insights_payload, ensure_ascii=False, indent=2), encoding="utf-8"
        )
        print(
            f"[ok] Wrote data/insights.json ({len(market_headlines)} US headlines, {len(stock_insights)} stocks, "
            f"CNN={cnn_fg.get('score')}, PE={len(us_index_vals)} indices, FC={len(us_forecast.get('indices', []))})"
        )

        tw_insights_payload = {
            "generatedAt": now_iso,
            "updatedAtTW": now_tw_str,
            "scheduleNote": "每 6 小時自動更新 ＋ 台股收盤/開盤前自動更新預測樣本",
            "cnnFearGreed": cnn_fg,
            "indexValuations": tw_index_vals,
            "marketForecast": tw_forecast,
            "marketHeadlines": tw_market_headlines,
            "stocks": tw_stock_insights,
            "cioAdvisory": tw_cio_advisory,
        }
        (data_dir / "tw_insights.json").write_text(
            json.dumps(tw_insights_payload, ensure_ascii=False, indent=2), encoding="utf-8"
        )
        print(
            f"[ok] Wrote data/tw_insights.json ({len(tw_market_headlines)} TW headlines, {len(tw_stock_insights)} stocks, "
            f"PE={len(tw_index_vals)} indices, FC={len(tw_forecast.get('indices', []))})"
        )


if __name__ == "__main__":
    main()

