#!/usr/bin/env python3
"""
Adaptive Market Index Next-Day Forecast & Walk-Forward Backtest Engine (v2.1).

100% Pure Python stdlib (zero third-party dependencies, safe for GitHub Actions).
Public-repo safe: uses ONLY public market indices, macro yields, VIX, and public
CIO Strategy 2.0 rules (zero personal holdings or private account data).

Strict Zero-Look-Ahead Walk-Forward Pipeline:
1. Fetches ~2 years of completed daily OHLC bars for US (^GSPC, ^NDX, ^DJI) and
   Asia (^TWII, ^N225, ^KS11) indices plus macro/leader series (^VIX, ^TNX, ^SOX, TSM).
   Drops any currently-unfinished intraday bar using DST-accurate exchange clocks.
2. Builds 5 market-specific, economically grounded Strategy 2.0 signals strictly
   known before each target day, with exact overnight US date deduplication for Asia.
3. Daily Rolling 63-Trading-Day Bayesian L2-Regularized Ridge Self-Adjustment:
   every day t is predicted with weights fitted ONLY on days [t-63 .. t-1], anchored to
   the Strategy 2.0 Gaussian prior (intercept constraint solved exactly, not post-clipped).
4. Walk-forward runs across the FULL out-of-sample history (~400 days), reporting:
   - 3M (last 63 days) and full-OOS strict sign-match hit rates with Wilson 95% CI,
   - edge vs. naive "always up" and vs. fixed Strategy 2.0 prior,
   - out-of-sample Brier score of the published probabilities.
5. Volatility-normalized split-conformal prediction band (70% coverage target) and
   signal-regime Beta-Binomial direction probability, both fitted on the trailing
   126 out-of-sample days.
6. Locked live forecast ledger (data/forecast_history.json): every published forecast
   is frozen at the target session open and later scored against the real close,
   building a genuine forward (non-backtested) track record.
"""

from __future__ import annotations

import concurrent.futures
import datetime as dt
import json
import math
import statistics
import sys
import urllib.parse
import urllib.request
from pathlib import Path
from zoneinfo import ZoneInfo


class _USEasternTZ(dt.tzinfo):
    """Pure-Python US Eastern (EST/EDT) tzinfo fallback for Windows without tzdata."""

    @staticmethod
    def _nth_sunday(year: int, month: int, nth: int) -> dt.date:
        first = dt.date(year, month, 1)
        offset = (6 - first.weekday()) % 7  # Sunday == 6
        return first + dt.timedelta(days=offset + 7 * (nth - 1))

    def _is_dst(self, d: dt.datetime | None) -> bool:
        if d is None:
            return False
        naive = d.replace(tzinfo=None)
        dst_start = dt.datetime.combine(self._nth_sunday(naive.year, 3, 2), dt.time(2, 0))
        dst_end = dt.datetime.combine(self._nth_sunday(naive.year, 11, 1), dt.time(2, 0))
        return dst_start <= naive < dst_end

    def utcoffset(self, d: dt.datetime | None) -> dt.timedelta:
        return dt.timedelta(hours=-4 if self._is_dst(d) else -5)

    def dst(self, d: dt.datetime | None) -> dt.timedelta:
        return dt.timedelta(hours=1 if self._is_dst(d) else 0)

    def tzname(self, d: dt.datetime | None) -> str:
        return "EDT" if self._is_dst(d) else "EST"

    def fromutc(self, d: dt.datetime) -> dt.datetime:
        # Correct UTC -> local conversion (base tzinfo.fromutc assumes a fixed DST rule input)
        naive_utc = d.replace(tzinfo=None)
        y = naive_utc.year
        start_utc = dt.datetime.combine(self._nth_sunday(y, 3, 2), dt.time(7, 0))  # 02:00 EST
        end_utc = dt.datetime.combine(self._nth_sunday(y, 11, 1), dt.time(6, 0))   # 02:00 EDT
        offset = 4 if start_utc <= naive_utc < end_utc else 5
        return (naive_utc - dt.timedelta(hours=offset)).replace(tzinfo=self)


def load_tz(key: str, fallback_offset_hours: int) -> dt.tzinfo:
    try:
        return ZoneInfo(key)
    except Exception:
        if key == "America/New_York":
            return _USEasternTZ()
        return dt.timezone(dt.timedelta(hours=fallback_offset_hours))


NY_TZ = load_tz("America/New_York", -5)
TW_TZ = load_tz("Asia/Taipei", 8)
UTC_TZ = dt.timezone.utc

MODEL_VERSION = "v2.1-bayesian-ridge-63d-conformal"
FIT_WINDOW = 63
CALIB_WINDOW = 126
BAND_COVERAGE = 0.70
STRONG_Z = 0.18

USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
)

US_FACTOR_META = [
    {"key": "trend", "label": "右側均線結構", "short": "均線",
     "desc": "20日均線健康多頭延續；僅於極端噴出(>1.2σ)降溫、急破均線保護"},
    {"key": "meanRev", "label": "急跌反轉／過熱濾網", "short": "乖離",
     "desc": "3日/5日急殺＋RSI14 極值保護（恐慌低檔不殺低、連噴不追高）"},
    {"key": "vixRegime", "label": "VIX 恐慌反彈溢價", "short": "VIX",
     "desc": "非對稱恐慌溢價：VIX 偏高與急飆後次日反彈機率上升，低波動不誤判偏空"},
    {"key": "rateYield", "label": "10Y 美債殖利率壓力", "short": "美債",
     "desc": "10年期美債 5日變化與 5.0% 高息天花板壓抑效應"},
    {"key": "leaderLead", "label": "收盤力道／費半動向", "short": "費半",
     "desc": "當日收盤位階(CLV)換手＋費城半導體(^SOX)短線強弱收斂"},
]

ASIA_FACTOR_META = [
    {"key": "trend", "label": "亞股均線趨勢", "short": "趨勢",
     "desc": "5日/20日均線排列與中期多空結構"},
    {"key": "meanRev", "label": "短線乖離／收盤位階", "short": "乖離",
     "desc": "5日漲跌幅＋RSI14＋日內收盤位階(CLV)短線過熱與超跌濾網"},
    {"key": "vixRegime", "label": "隔夜 VIX 風險情緒", "short": "VIX",
     "desc": "隔夜美股 VIX 回落/急飆傳導至亞股開盤風險偏好（美股休市自動去重歸零）"},
    {"key": "rateYield", "label": "10Y 美債殖利率壓力", "short": "美債",
     "desc": "10年期美債 5日變化與 5.0% 高息天花板外資估值壓力"},
    {"key": "leaderLead", "label": "隔夜美股／費半／TSM 連動", "short": "美股連動",
     "desc": "前一夜納指100(^NDX)、費半(^SOX)與台積電ADR(TSM)最新收盤傳導（嚴格防重複計入）"},
]

US_TARGETS = [
    {"symbol": "^GSPC", "code": "SPX", "name": "標普 500"},
    {"symbol": "^NDX", "code": "NDX", "name": "納指 100"},
    {"symbol": "^DJI", "code": "DJI", "name": "道瓊工業"},
]

TW_TARGETS = [
    {"symbol": "^TWII", "code": "TAIEX", "name": "台股加權"},
    {"symbol": "^N225", "code": "N225", "name": "日經 225"},
    {"symbol": "^KS11", "code": "KOSPI", "name": "韓國綜合"},
]

# Bayesian Gaussian Prior for Strategy 2.0 volatility-normalized betas
# Order: [trend, meanRev, vixRegime, rateYield, leaderLead]
US_PRIOR_BETA = [0.04, 0.07, 0.11, 0.05, 0.04]
US_PRIOR_INTERCEPT = 0.070
ASIA_PRIOR_BETA = [0.04, 0.04, 0.16, 0.04, 0.34]
ASIA_PRIOR_INTERCEPT = 0.040

US_HOLIDAYS = {
    "2026-01-01", "2026-01-19", "2026-02-16", "2026-04-03", "2026-05-25",
    "2026-06-19", "2026-07-03", "2026-09-07", "2026-11-26", "2026-12-25",
    "2027-01-01", "2027-01-18", "2027-02-15", "2027-03-26", "2027-05-31",
    "2027-06-18", "2027-07-05", "2027-09-06", "2027-11-25", "2027-12-24",
}

TW_HOLIDAYS = {
    "2026-01-01", "2026-02-16", "2026-02-17", "2026-02-18", "2026-02-19", "2026-02-20",
    "2026-02-27", "2026-04-03", "2026-04-06", "2026-05-01", "2026-06-19",
    "2026-09-25", "2026-10-09", "2026-12-25",
    "2027-01-01", "2027-02-05", "2027-02-08", "2027-02-09", "2027-02-10", "2027-03-01",
    "2027-04-05", "2027-05-01", "2027-06-09", "2027-09-15", "2027-10-11",
}

JP_HOLIDAYS = {
    "2026-01-01", "2026-01-02", "2026-01-12", "2026-02-11", "2026-02-23",
    "2026-03-20", "2026-04-29", "2026-05-04", "2026-05-05", "2026-05-06",
    "2026-07-20", "2026-08-11", "2026-09-21", "2026-09-22", "2026-09-23",
    "2026-10-12", "2026-11-03", "2026-11-23", "2026-12-31",
    "2027-01-01", "2027-01-11", "2027-02-11", "2027-02-23", "2027-03-22",
    "2027-04-29", "2027-05-03", "2027-05-04", "2027-05-05", "2027-07-19",
    "2027-08-11", "2027-09-20", "2027-09-23", "2027-10-11", "2027-11-03", "2027-11-23", "2027-12-31",
}

KR_HOLIDAYS = {
    "2026-01-01", "2026-02-16", "2026-02-17", "2026-02-18", "2026-03-02",
    "2026-05-01", "2026-05-05", "2026-05-25", "2026-08-17", "2026-09-24",
    "2026-09-25", "2026-10-05", "2026-10-09", "2026-12-25", "2026-12-31",
    "2027-01-01", "2027-02-08", "2027-03-01", "2027-05-05", "2027-05-13",
    "2027-08-16", "2027-09-14", "2027-09-15", "2027-09-16", "2027-10-04", "2027-12-31",
}


def _clamp(val: float, lo: float, hi: float) -> float:
    return max(lo, min(hi, val))


def _is_bar_unfinished(symbol: str, bar_date_str: str) -> bool:
    """Return True if bar_date_str is today's still-open intraday bar."""
    if symbol in ("^TWII", "^N225", "^KS11"):
        now_tw = dt.datetime.now(TW_TZ)
        if bar_date_str != now_tw.strftime("%Y-%m-%d"):
            return False
        hm = now_tw.hour * 60 + now_tw.minute
        close_hm = 13 * 60 + 35 if symbol == "^TWII" else 14 * 60 + 35
        return hm < close_hm
    now_et = dt.datetime.now(NY_TZ)
    if bar_date_str != now_et.strftime("%Y-%m-%d"):
        return False
    hm = now_et.hour * 60 + now_et.minute
    return hm < 16 * 60 + 5


def fetch_daily_history(symbol: str, range_str: str = "2y", tz=NY_TZ) -> list[dict]:
    """Fetch clean, completed daily OHLC bars from Yahoo Finance v8 chart API."""
    sym_q = urllib.parse.quote(symbol)
    url = (
        f"https://query1.finance.yahoo.com/v8/finance/chart/{sym_q}"
        f"?interval=1d&range={range_str}&includePrePost=false"
    )
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    try:
        raw = urllib.request.urlopen(req, timeout=15).read().decode("utf-8")
        res = (json.loads(raw).get("chart", {}).get("result") or [None])[0]
        if not res:
            return []
        ts_list = res.get("timestamp") or []
        q0 = ((res.get("indicators") or {}).get("quote") or [{}])[0]
        opens = q0.get("open") or []
        highs = q0.get("high") or []
        lows = q0.get("low") or []
        closes = q0.get("close") or []

        by_date: dict[str, dict] = {}
        for i, ts in enumerate(ts_list):
            c = closes[i] if i < len(closes) else None
            if c is None or not math.isfinite(float(c)) or float(c) <= 0:
                continue
            d_str = dt.datetime.fromtimestamp(int(ts), tz).strftime("%Y-%m-%d")
            o = float(opens[i]) if i < len(opens) and opens[i] is not None else float(c)
            h = float(highs[i]) if i < len(highs) and highs[i] is not None else float(c)
            l = float(lows[i]) if i < len(lows) and lows[i] is not None else float(c)
            by_date[d_str] = {
                "date": d_str,
                "ts": int(ts),
                "open": o,
                "high": max(h, o, float(c)),
                "low": min(l, o, float(c)),
                "close": float(c),
            }
        bars = [by_date[d] for d in sorted(by_date.keys())]
        while bars and _is_bar_unfinished(symbol, bars[-1]["date"]):
            bars.pop()
        return bars
    except Exception as exc:
        print(f"[warn] forecast fetch_daily_history({symbol}) failed: {exc}", file=sys.stderr)
        return []


def next_trading_date(last_date_str: str, market: str = "us", symbol: str = "") -> str:
    if symbol == "^N225":
        holidays = JP_HOLIDAYS
    elif symbol == "^KS11":
        holidays = KR_HOLIDAYS
    elif symbol == "^TWII" or market == "tw":
        holidays = TW_HOLIDAYS
    else:
        holidays = US_HOLIDAYS
    d = dt.date.fromisoformat(last_date_str) + dt.timedelta(days=1)
    while d.weekday() >= 5 or d.isoformat() in holidays:
        d += dt.timedelta(days=1)
    return d.isoformat()


def session_open_utc(symbol: str, date_str: str) -> dt.datetime:
    """Regular-session opening time (UTC) of `symbol` on `date_str`."""
    d = dt.date.fromisoformat(date_str)
    if symbol == "^TWII":
        local = dt.datetime(d.year, d.month, d.day, 9, 0, tzinfo=TW_TZ)
    elif symbol in ("^N225", "^KS11"):
        local = dt.datetime(d.year, d.month, d.day, 8, 0, tzinfo=TW_TZ)  # 09:00 JST / KST
    else:
        local = dt.datetime(d.year, d.month, d.day, 9, 30, tzinfo=NY_TZ)
    return local.astimezone(UTC_TZ)


def _compute_rsi14(closes: list[float], idx: int) -> float:
    start = max(1, idx - 13)
    gains, losses = [], []
    for j in range(start, idx + 1):
        diff = closes[j] - closes[j - 1]
        if diff >= 0:
            gains.append(diff)
            losses.append(0.0)
        else:
            gains.append(0.0)
            losses.append(-diff)
    avg_g = sum(gains) / max(len(gains), 1)
    avg_l = sum(losses) / max(len(losses), 1)
    if avg_l <= 1e-12:
        return 75.0 if avg_g > 0 else 50.0
    rs = avg_g / avg_l
    return 100.0 - (100.0 / (1.0 + rs))


def _compute_realized_vol(closes: list[float], idx: int, window: int = 20) -> float:
    start = max(1, idx - window + 1)
    rets = []
    for j in range(start, idx + 1):
        if closes[j - 1] > 0:
            rets.append((closes[j] / closes[j - 1]) - 1.0)
    if len(rets) < 4:
        return 0.011
    return _clamp(statistics.pstdev(rets), 0.0045, 0.038)


def _lookup_on_or_before(series_map: dict[str, dict], sorted_dates: list[str], target_date: str) -> tuple[dict | None, int]:
    lo, hi = 0, len(sorted_dates) - 1
    ans = -1
    while lo <= hi:
        mid = (lo + hi) // 2
        if sorted_dates[mid] <= target_date:
            ans = mid
            lo = mid + 1
        else:
            hi = mid - 1
    if ans < 0:
        return None, -1
    return series_map[sorted_dates[ans]], ans


def _solve_linear_system(a_mat: list[list[float]], rhs: list[float]) -> list[float]:
    """Pure-Python Gaussian elimination with partial pivoting for small linear systems."""
    n = len(rhs)
    mat = [row[:] + [rhs[i]] for i, row in enumerate(a_mat)]
    for col in range(n):
        piv = max(range(col, n), key=lambda r: abs(mat[r][col]))
        mat[col], mat[piv] = mat[piv], mat[col]
        denom = mat[col][col]
        if abs(denom) < 1e-12:
            continue
        for j in range(col, n + 1):
            mat[col][j] /= denom
        for r in range(n):
            if r != col:
                fac = mat[r][col]
                if fac != 0.0:
                    for j in range(col, n + 1):
                        mat[r][j] -= fac * mat[col][j]
    return [mat[i][n] for i in range(n)]


def _wilson_ci(hits: int, n: int, z: float = 1.96) -> list[float]:
    if n <= 0:
        return [0.0, 100.0]
    p = hits / n
    denom = 1.0 + z * z / n
    centre = (p + z * z / (2 * n)) / denom
    half = (z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n))) / denom
    return [round(max(0.0, centre - half) * 100.0, 1), round(min(1.0, centre + half) * 100.0, 1)]


def _conformal_quantile(norm_residuals: list[float], coverage: float = BAND_COVERAGE) -> float | None:
    """Finite-sample split-conformal quantile of volatility-normalized absolute residuals."""
    n = len(norm_residuals)
    if n < 30:
        return None
    srt = sorted(norm_residuals)
    k = min(n - 1, max(0, math.ceil((n + 1) * coverage) - 1))
    return srt[k]


def _fit_bayesian_ridge(
    past_window: list[tuple[list[float], float, float]],
    prior_beta: list[float],
    prior_intercept: float,
    lam_beta: float,
    lam_int: float,
    b0_min: float,
    b0_max: float = 0.12,
    beta_min: float = -0.18,
    beta_max: float = 0.55,
) -> tuple[float, list[float]]:
    """
    Strictly out-of-sample Bayesian L2-Regularized Ridge Regression on volatility-normalized
    returns y_t = actual_ret_t / vol20_t, anchored to the Strategy 2.0 Gaussian prior.
    If the intercept hits its bound, the betas are re-solved EXACTLY conditional on the
    clamped intercept (no inconsistent post-hoc clipping).
    """
    k = len(prior_beta)
    if len(past_window) < 15:
        return prior_intercept, prior_beta[:]

    p = k + 1
    a_mat = [[0.0] * p for _ in range(p)]
    rhs = [0.0] * p

    a_mat[0][0] = lam_int
    rhs[0] = lam_int * prior_intercept
    for j in range(k):
        a_mat[j + 1][j + 1] = lam_beta
        rhs[j + 1] = lam_beta * prior_beta[j]

    n = len(past_window)
    for t_idx, (sigs, act_ret, vol20) in enumerate(past_window):
        w_t = 0.70 + 0.60 * (t_idx / max(n - 1, 1))
        y = _clamp(act_ret / max(vol20, 0.006), -2.5, 2.5)
        x = [1.0] + list(sigs)
        for i in range(p):
            rhs[i] += w_t * x[i] * y
            xi_w = w_t * x[i]
            for j in range(p):
                a_mat[i][j] += xi_w * x[j]

    sol = _solve_linear_system(a_mat, rhs)
    b0 = _clamp(sol[0], b0_min, b0_max)
    if abs(b0 - sol[0]) > 1e-12:
        a_red = [[a_mat[i + 1][j + 1] for j in range(k)] for i in range(k)]
        rhs_red = [rhs[i + 1] - a_mat[i + 1][0] * b0 for i in range(k)]
        betas_raw = _solve_linear_system(a_red, rhs_red)
    else:
        betas_raw = sol[1:]
    betas = [_clamp(b, beta_min, beta_max) for b in betas_raw]
    return b0, betas


def _build_features_for_index(
    target_bars: list[dict],
    market: str,
    aux_series: dict[str, list[dict]],
) -> list[dict]:
    closes = [b["close"] for b in target_bars]
    aux_maps: dict[str, tuple[dict[str, dict], list[str]]] = {}
    for sym, bars in aux_series.items():
        m = {b["date"]: b for b in bars}
        aux_maps[sym] = (m, [b["date"] for b in bars])

    def _aux_ret(sym: str, date_str: str, lookback: int = 1) -> tuple[float, float | None, str]:
        if sym not in aux_maps:
            return 0.0, None, ""
        m, dates = aux_maps[sym]
        bar, pos = _lookup_on_or_before(m, dates, date_str)
        if bar is None:
            return 0.0, None, ""
        if pos < lookback:
            return 0.0, bar["close"], bar["date"]
        prev_bar = m[dates[pos - lookback]]
        if prev_bar["close"] <= 0:
            return 0.0, bar["close"], bar["date"]
        return (bar["close"] / prev_bar["close"]) - 1.0, bar["close"], bar["date"]

    rows = []
    prev_ndx_d = ""
    for i in range(len(target_bars)):
        if i < 21:
            continue
        b = target_bars[i]
        d_str = b["date"]
        c = closes[i]
        c_prev = closes[i - 1]
        ret1 = (c / c_prev - 1.0) if c_prev > 0 else 0.0
        ret3 = (c / closes[i - 3] - 1.0) if closes[i - 3] > 0 else 0.0
        ret5 = (c / closes[i - 5] - 1.0) if closes[i - 5] > 0 else 0.0
        sma5 = sum(closes[i - 4 : i + 1]) / 5.0
        sma20 = sum(closes[i - 19 : i + 1]) / 20.0
        vol20 = _compute_realized_vol(closes, i, 20)
        rsi14 = _compute_rsi14(closes, i)
        dist20 = (c / sma20 - 1.0) if sma20 > 0 else 0.0
        ma_cross = (sma5 / sma20 - 1.0) if sma20 > 0 else 0.0
        rng = max(b["high"] - b["low"], 1e-9)
        clv = ((c - b["low"]) / rng) * 2.0 - 1.0  # [-1, +1]

        vix_ret1, vix_lvl, _ = _aux_ret("^VIX", d_str, lookback=1)
        vix_ret5, _, _ = _aux_ret("^VIX", d_str, lookback=5)
        vix_val = vix_lvl if vix_lvl is not None else 18.0

        tnx_ret5, tnx_lvl, _ = _aux_ret("^TNX", d_str, lookback=5)
        tnx_val = tnx_lvl if tnx_lvl is not None else 4.30
        if tnx_val > 20.0:
            tnx_val /= 10.0

        sox_r1, _, _ = _aux_ret("^SOX", d_str, lookback=1)
        overnight_us_date = ""
        overnight_us_fresh = False

        if market == "tw":
            ndx_r1, _, ndx_d = _aux_ret("^NDX", d_str, lookback=1)
            tsm_r1, _, _ = _aux_ret("TSM", d_str, lookback=1)
            # Exact US-close deduplication: zero double-counting on US holidays or pre-US-open afternoons
            is_fresh_us = ndx_d != "" and ndx_d != prev_ndx_d
            prev_ndx_d = ndx_d
            overnight_us_date = ndx_d
            overnight_us_fresh = is_fresh_us

            f_trend = _clamp((dist20 * 0.40 + ma_cross * 0.60) / max(vol20 * 2.2, 0.015), -1.5, 1.5)
            f_mean_rev = _clamp(
                0.45 * (-ret5 / max(vol20 * 2.5, 0.018))
                + 0.30 * ((50.0 - rsi14) / 22.0)
                + 0.25 * (-clv),
                -1.5,
                1.5,
            )
            f_vix = _clamp((-vix_ret1 * 6.0 if is_fresh_us else 0.0) - vix_ret5 * 1.5, -1.6, 1.6)
            yield_delta_sig = _clamp(-tnx_ret5 * 12.0, -1.2, 1.2)
            yield_ceiling = -0.35 if tnx_val >= 5.0 else (-0.15 if tnx_val >= 4.75 else (0.15 if tnx_val <= 4.10 else 0.0))
            f_rate = _clamp(yield_delta_sig + yield_ceiling, -1.5, 1.5)
            lead_combo = (0.40 * ndx_r1 + 0.35 * sox_r1 + 0.25 * tsm_r1) if is_fresh_us else 0.0
            f_leader = _clamp(lead_combo / 0.011, -1.8, 1.8)
        else:
            z_d20 = dist20 / max(vol20 * 2.4, 0.018)
            if z_d20 > 1.2:
                f_trend = _clamp(-(z_d20 - 1.0) * 0.75, -1.3, 0.0)
            elif z_d20 < -1.0:
                f_trend = _clamp((-z_d20 - 0.8) * 0.65, 0.0, 1.3)
            else:
                f_trend = _clamp(0.20 + 0.15 * ma_cross / max(vol20 * 2.0, 0.015), -0.35, 0.45)

            f_mean_rev = _clamp(
                0.50 * (-ret3 / max(vol20 * 2.0, 0.014))
                + 0.25 * (-ret5 / max(vol20 * 2.6, 0.018))
                + 0.25 * ((52.0 - rsi14) / 20.0),
                -1.4,
                1.5,
            )
            vix_fear = _clamp((vix_val - 18.0) / 5.5, 0.0, 1.4)
            vix_spike = _clamp(vix_ret1 * 3.5 + vix_ret5 * 1.6, -0.45, 1.1)
            f_vix = _clamp(0.65 * vix_fear + 0.35 * vix_spike, -0.5, 1.5)

            yield_delta_sig = _clamp(-tnx_ret5 * 11.0, -1.1, 1.1)
            yield_ceiling = -0.45 if tnx_val >= 5.0 else (-0.18 if tnx_val >= 4.75 else (0.18 if tnx_val <= 4.10 else 0.0))
            f_rate = _clamp(yield_delta_sig + yield_ceiling, -1.4, 1.4)

            f_leader = _clamp(-clv * 0.50 + (-sox_r1 / 0.026) * 0.45, -1.3, 1.3)

        rows.append({
            "idx": i,
            "date": d_str,
            "close": c,
            "ret1": ret1,
            "ret3": ret3,
            "rsi14": rsi14,
            "vol20": vol20,
            "vix": vix_val,
            "tnx": tnx_val,
            "dist20": dist20,
            "overnightUsDate": overnight_us_date,
            "overnightUsFresh": overnight_us_fresh,
            "signals": [f_trend, f_mean_rev, f_vix, f_rate, f_leader],
        })
    return rows


def _predict_from_betas(signals: list[float], b0: float, betas: list[float], vol20: float) -> tuple[float, float]:
    pred_z = b0 + sum(bj * sj for bj, sj in zip(betas, signals))
    pred_ret = _clamp(pred_z * vol20, -vol20 * 2.1, vol20 * 2.1)
    return pred_ret, pred_z


def _estimate_dir_prob(past_recs: list[dict], pred_z: float) -> float:
    """
    Signal-regime conditioned Beta-Binomial probability strictly from past out-of-sample records.
    Returns an honest probability in [50.0, 78.0] for the model's own predicted direction.
    """
    n = len(past_recs)
    if n == 0:
        return 52.0

    dir_hits = sum(1 for r in past_recs if r["dirHit"])
    recent20 = past_recs[-20:]
    r20_hits = sum(1 for r in recent20 if r["dirHit"])

    shrunk_all = (dir_hits + 7.0) / (n + 14.0)
    shrunk_r20 = (r20_hits + 5.0) / (len(recent20) + 10.0)

    is_strong = abs(pred_z) >= STRONG_Z
    regime_recs = [r for r in past_recs if (abs(r["predZ"]) >= STRONG_Z) == is_strong]

    if len(regime_recs) >= 10:
        reg_hits = sum(1 for r in regime_recs if r["dirHit"])
        shrunk_reg = (reg_hits + 5.0) / (len(regime_recs) + 10.0)
        blended = 0.40 * shrunk_all + 0.15 * shrunk_r20 + 0.45 * shrunk_reg
    else:
        blended = 0.70 * shrunk_all + 0.30 * shrunk_r20

    return round(_clamp(blended * 100.0, 50.0, 78.0), 1)


def _estimate_band_prob(past_recs: list[dict]) -> float:
    n = len(past_recs)
    if n == 0:
        return 68.0
    band_hits = sum(1 for r in past_recs if r["bandHit"])
    recent20 = past_recs[-20:]
    r20 = sum(1 for r in recent20 if r["bandHit"])
    shrunk = (band_hits + 7.0) / (n + 10.0)
    shrunk_r20 = (r20 + 7.0) / (len(recent20) + 10.0)
    return round(_clamp((0.70 * shrunk + 0.30 * shrunk_r20) * 100.0, 55.0, 84.0), 1)


def _summarize(records: list[dict]) -> dict:
    n = len(records)
    if n == 0:
        return {"n": 0}
    hits = sum(1 for r in records if r["dirHit"])
    base_hits = sum(1 for r in records if r["baseHit"])
    up_hits = sum(1 for r in records if r["actualRet"] >= 0)
    band_hits = sum(1 for r in records if r["bandHit"])
    strong = [r for r in records if abs(r["predZ"]) >= STRONG_Z]
    strong_hits = sum(1 for r in strong if r["dirHit"])
    brier = sum(((r["calProb"] / 100.0) - (1.0 if r["dirHit"] else 0.0)) ** 2 for r in records) / n
    return {
        "n": n,
        "hits": hits,
        "dirHitPct": round(hits / n * 100.0, 1),
        "ci95": _wilson_ci(hits, n),
        "baselinePct": round(base_hits / n * 100.0, 1),
        "alwaysUpPct": round(up_hits / n * 100.0, 1),
        "bandHits": band_hits,
        "bandHitPct": round(band_hits / n * 100.0, 1),
        "strongN": len(strong),
        "strongHitPct": round(strong_hits / len(strong) * 100.0, 1) if strong else None,
        "brier": round(brier, 3),
        "maePct": round(sum(r["absErrPct"] for r in records) / n, 2),
        "rmsePct": round(math.sqrt(sum(r["errPct"] ** 2 for r in records) / n), 2),
        "dateFrom": records[0]["targetDate"],
        "dateTo": records[-1]["targetDate"],
    }


def _build_strategy_verdict(row: dict, pred_pct: float, market: str, val_meta: dict | None = None) -> tuple[str, str, str]:
    rsi = row["rsi14"]
    ret3_pct = row["ret3"] * 100.0
    vix = row["vix"]
    tnx = row["tnx"]

    if ret3_pct <= -2.6 or rsi <= 34.0 or vix >= 24.0:
        tag, tone = "恐慌低檔・嚴禁殺低", "bargain"
    elif ret3_pct >= 3.0 or rsi >= 69.0:
        tag, tone = "右側強彈・分批換防", "warm"
    elif pred_pct >= 0.20:
        tag, tone = "偏多震盪・右側持有", "bull"
    elif pred_pct <= -0.20:
        tag, tone = "偏空整理・等拉回接", "caution"
    else:
        tag, tone = "箱型震盪・紀律觀望", "neutral"

    parts = []
    if vix >= 22.0:
        parts.append(f"VIX {vix:.1f} 偏高溢價")
    elif vix <= 18.5:
        parts.append(f"VIX {vix:.1f} 溫和")
    else:
        parts.append(f"VIX {vix:.1f} 震盪")

    if ret3_pct <= -2.2:
        parts.append(f"3日急跌 {ret3_pct:+.1f}% 觸發低檔不殺低保護")
    elif ret3_pct >= 2.5:
        parts.append(f"3日強漲 {ret3_pct:+.1f}% 忌追高宜分批換防")
    else:
        parts.append(f"RSI {rsi:.0f}・20日均線乖離 {row['dist20'] * 100:+.1f}%")

    if tnx >= 4.85:
        parts.append(f"10Y美債 {tnx:.2f}% 壓抑上檔")
    elif market == "tw":
        if row.get("overnightUsFresh") and row.get("overnightUsDate"):
            parts.append(f"已含隔夜美股 {row['overnightUsDate'][5:]} 收盤連動")
        else:
            parts.append("待今晚美股收盤後更新隔夜連動")
    elif val_meta and isinstance(val_meta.get("erpPct"), (int, float)):
        parts.append(f"ERP {val_meta['erpPct']:+.1f}%")

    return tag, tone, "；".join(parts)


def run_index_walkforward_forecast(
    cfg: dict,
    target_bars: list[dict],
    aux_series: dict[str, list[dict]],
    market: str = "us",
    val_meta: dict | None = None,
    eval_days: int = 63,
    fit_window: int = FIT_WINDOW,
) -> dict | None:
    if len(target_bars) < 95:
        return None

    feat_rows = _build_features_for_index(target_bars, market, aux_series)
    if len(feat_rows) < 70:
        return None

    paired = []
    for r in feat_rows:
        nxt_i = r["idx"] + 1
        if nxt_i < len(target_bars):
            nxt_bar = target_bars[nxt_i]
            paired.append({
                "feat": r,
                "targetDate": nxt_bar["date"],
                "actualClose": nxt_bar["close"],
                "actualRet": (nxt_bar["close"] / r["close"]) - 1.0,
            })

    if len(paired) < fit_window + 25:
        return None

    if market == "tw":
        prior_beta, prior_int = ASIA_PRIOR_BETA[:], ASIA_PRIOR_INTERCEPT
        lam_beta, lam_int, b0_min = 45.0, 120.0, 0.005
        factor_meta = ASIA_FACTOR_META
    else:
        prior_beta, prior_int = US_PRIOR_BETA[:], US_PRIOR_INTERCEPT
        lam_beta, lam_int, b0_min = 120.0, 240.0, 0.030
        factor_meta = US_FACTOR_META

    def _fit(end_idx: int) -> tuple[float, list[float]]:
        start = max(0, end_idx - fit_window)
        win = [
            (paired[j]["feat"]["signals"], paired[j]["actualRet"], paired[j]["feat"]["vol20"])
            for j in range(start, end_idx)
        ]
        return _fit_bayesian_ridge(win, prior_beta, prior_int, lam_beta=lam_beta, lam_int=lam_int, b0_min=b0_min)

    def _band_half(past_recs: list[dict], vol20: float) -> tuple[float, float]:
        q = _conformal_quantile([r["normRes"] for r in past_recs[-CALIB_WINDOW:]])
        if q is None:
            q = 1.05
        return _clamp(q * vol20, 0.004, 0.055), q

    records: list[dict] = []
    oos_start = fit_window  # every record is predicted with weights fitted strictly on prior days
    eval_start = max(oos_start, len(paired) - eval_days)
    factor_hits = [0] * len(prior_beta)
    factor_active = [0] * len(prior_beta)

    for p_idx in range(oos_start, len(paired)):
        cur = paired[p_idx]
        f = cur["feat"]
        act_c = cur["actualClose"]
        act_ret = cur["actualRet"]

        b0, betas = _fit(p_idx)
        pred_ret, pred_z = _predict_from_betas(f["signals"], b0, betas, f["vol20"])
        base_pred_ret, _ = _predict_from_betas(f["signals"], prior_int, prior_beta, f["vol20"])

        calib_recs = records[-CALIB_WINDOW:]
        cal_prob = _estimate_dir_prob(calib_recs, pred_z)
        band_half, _ = _band_half(records, f["vol20"])

        base_c = f["close"]
        pred_c = base_c * (1.0 + pred_ret)
        pred_lo = base_c * (1.0 + pred_ret - band_half)
        pred_hi = base_c * (1.0 + pred_ret + band_half)
        err_pct = ((pred_c - act_c) / act_c) * 100.0
        dir_hit = (pred_ret >= 0) == (act_ret >= 0)
        base_hit = (base_pred_ret >= 0) == (act_ret >= 0)
        band_hit = pred_lo <= act_c <= pred_hi

        if p_idx >= eval_start:
            for fi, sv in enumerate(f["signals"]):
                if abs(sv) >= 0.12:
                    factor_active[fi] += 1
                    eff_sv = sv * (1.0 if betas[fi] >= 0 else -1.0)
                    if (eff_sv > 0) == (act_ret >= 0):
                        factor_hits[fi] += 1

        records.append({
            "baseDate": f["date"],
            "targetDate": cur["targetDate"],
            "baseClose": round(base_c, 2),
            "predClose": round(pred_c, 2),
            "predLow": round(pred_lo, 2),
            "predHigh": round(pred_hi, 2),
            "predRet": pred_ret,
            "predZ": pred_z,
            "calProb": cal_prob,
            "predPct": round(pred_ret * 100.0, 2),
            "actualClose": round(act_c, 2),
            "actualRet": act_ret,
            "actualPct": round(act_ret * 100.0, 2),
            "errPct": round(err_pct, 2),
            "absErrPct": round(abs(err_pct), 2),
            "normRes": abs(act_ret - pred_ret) / max(f["vol20"], 0.0045),
            "dirHit": dir_hit,
            "baseHit": base_hit,
            "bandHit": band_hit,
        })

    eval_records = records[-(len(paired) - eval_start):]
    s3m = _summarize(eval_records)
    soos = _summarize(records)

    # Final forecast for the NEXT trading day: fit on the latest 63 completed pairs
    b0_fin, betas_fin = _fit(len(paired))
    latest_feat = feat_rows[-1]
    pred_ret_tmrw, pred_z_tmrw = _predict_from_betas(latest_feat["signals"], b0_fin, betas_fin, latest_feat["vol20"])
    band_half_fin, q_fin = _band_half(records, latest_feat["vol20"])
    dir_prob = _estimate_dir_prob(records[-CALIB_WINDOW:], pred_z_tmrw)
    band_prob = _estimate_band_prob(records[-CALIB_WINDOW:])

    if dir_prob >= 62.0:
        conf_label, conf_tone = "高信心", "bargain"
    elif dir_prob >= 55.0:
        conf_label, conf_tone = "中信心", "low"
    else:
        conf_label, conf_tone = "低信心・五五波", "neutral"

    last_close = latest_feat["close"]
    pred_close_tmrw = last_close * (1.0 + pred_ret_tmrw)
    pred_low_tmrw = last_close * (1.0 + pred_ret_tmrw - band_half_fin)
    pred_high_tmrw = last_close * (1.0 + pred_ret_tmrw + band_half_fin)
    pred_pct = pred_ret_tmrw * 100.0

    strat_tag, strat_tone, strat_note = _build_strategy_verdict(latest_feat, pred_pct, market, val_meta)
    tgt_date = next_trading_date(latest_feat["date"], market=market, symbol=cfg["symbol"])

    prior_l1 = sum(abs(x) for x in prior_beta) or 1.0
    fin_l1 = sum(abs(x) for x in betas_fin) or 1.0
    factor_weights = []
    for fi, meta in enumerate(factor_meta):
        cur_pct = round((abs(betas_fin[fi]) / fin_l1) * 100.0, 1)
        ini_pct = round((abs(prior_beta[fi]) / prior_l1) * 100.0, 1)
        f_hit = round((factor_hits[fi] / factor_active[fi]) * 100.0, 1) if factor_active[fi] > 0 else 50.0
        eff_contrib = latest_feat["signals"][fi] * betas_fin[fi]
        factor_weights.append({
            "key": meta["key"],
            "label": meta["label"],
            "short": meta["short"],
            "desc": meta["desc"],
            "weightPct": cur_pct,
            "initWeightPct": ini_pct,
            "deltaWeightPct": round(cur_pct - ini_pct, 1),
            "inverted": betas_fin[fi] < 0,
            "hitRate3mPct": f_hit,
            "currentSignal": round(latest_feat["signals"][fi], 2),
            "signalLabel": "偏多" if eff_contrib >= 0.012 else ("偏空" if eff_contrib <= -0.012 else "中性"),
        })

    recent_ledger = [
        {k: r[k] for k in (
            "targetDate", "baseClose", "predClose", "predPct", "predLow", "predHigh",
            "actualClose", "actualPct", "errPct", "dirHit", "bandHit",
        )}
        for r in reversed(eval_records[-15:])
    ]

    direction_label = "偏多看漲" if pred_pct >= 0.15 else ("偏空回測" if pred_pct <= -0.15 else "平盤震盪")
    direction_tone = "up" if pred_pct >= 0.15 else ("down" if pred_pct <= -0.15 else "flat")

    return {
        "symbol": cfg["symbol"],
        "code": cfg["code"],
        "name": cfg["name"],
        "baseDate": latest_feat["date"],
        "targetDate": tgt_date,
        "baseClose": round(last_close, 2),
        "predictedClose": round(pred_close_tmrw, 2),
        "predictedChange": round(pred_close_tmrw - last_close, 2),
        "predictedChangePct": round(pred_pct, 2),
        "rangeLow": round(pred_low_tmrw, 2),
        "rangeHigh": round(pred_high_tmrw, 2),
        "bandHalfPct": round(band_half_fin * 100.0, 2),
        "directionLabel": direction_label,
        "directionTone": direction_tone,
        "directionProbPct": dir_prob,
        "confidenceLabel": conf_label,
        "confidenceTone": conf_tone,
        "rangeProbPct": band_prob,
        "strategyTag": strat_tag,
        "strategyTone": strat_tone,
        "rationale": strat_note,
        "overnightUsDate": latest_feat.get("overnightUsDate", ""),
        "overnightUsFresh": bool(latest_feat.get("overnightUsFresh", False)),
        "snapshot": {
            "rsi14": round(latest_feat["rsi14"], 1),
            "ret3Pct": round(latest_feat["ret3"] * 100.0, 2),
            "dist20Pct": round(latest_feat["dist20"] * 100.0, 2),
            "vix": round(latest_feat["vix"], 2),
            "us10y": round(latest_feat["tnx"], 2),
            "vol20Pct": round(latest_feat["vol20"] * 100.0, 2),
            "bandQuantile": round(q_fin, 2),
            "predZ": round(pred_z_tmrw, 2),
        },
        "backtest3m": {
            "windowDays": s3m["n"],
            "dateFrom": s3m["dateFrom"],
            "dateTo": s3m["dateTo"],
            "alwaysUpPct": s3m["alwaysUpPct"],
            "baselineDirHitPct": s3m["baselinePct"],
            "selfAdjustGainPct": round(s3m["dirHitPct"] - s3m["baselinePct"], 1),
            "edgeVsAlwaysUpPct": round(s3m["dirHitPct"] - s3m["alwaysUpPct"], 1),
            "directionHits": s3m["hits"],
            "directionHitPct": s3m["dirHitPct"],
            "dirHitCi95": s3m["ci95"],
            "recent20DirHitPct": round(sum(1 for r in eval_records[-20:] if r["dirHit"]) / len(eval_records[-20:]) * 100.0, 1),
            "highConfSamples": s3m["strongN"],
            "highConfHitPct": s3m["strongHitPct"] if s3m["strongHitPct"] is not None else s3m["dirHitPct"],
            "brierScore": s3m["brier"],
            "rangeHits": s3m["bandHits"],
            "rangeHitPct": s3m["bandHitPct"],
            "recent20RangeHitPct": round(sum(1 for r in eval_records[-20:] if r["bandHit"]) / len(eval_records[-20:]) * 100.0, 1),
            "maePct": s3m["maePct"],
            "rmsePct": s3m["rmsePct"],
        },
        "backtestOos": {
            "windowDays": soos["n"],
            "dateFrom": soos["dateFrom"],
            "dateTo": soos["dateTo"],
            "directionHitPct": soos["dirHitPct"],
            "dirHitCi95": soos["ci95"],
            "alwaysUpPct": soos["alwaysUpPct"],
            "baselineDirHitPct": soos["baselinePct"],
            "edgeVsAlwaysUpPct": round(soos["dirHitPct"] - soos["alwaysUpPct"], 1),
            "highConfSamples": soos["strongN"],
            "highConfHitPct": soos["strongHitPct"],
            "rangeHitPct": soos["bandHitPct"],
            "brierScore": soos["brier"],
            "maePct": soos["maePct"],
        },
        "factorWeights": factor_weights,
        "recentLedger": recent_ledger,
    }


def update_forecast_history(path: Path, items: list[dict], hist: dict[str, list[dict]], now_utc: dt.datetime | None = None) -> dict:
    """
    Maintain a locked forward ledger of published forecasts:
      * upsert a (symbol, targetDate) forecast ONLY before that target session opens,
      * once the target session opens the entry is frozen (no peeking),
      * fill actual close + strict direction/band hit once the target bar is completed.
    Returns {symbol: liveRecord}.
    """
    now_utc = now_utc or dt.datetime.now(UTC_TZ)
    try:
        data = json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}
    except Exception:
        data = {}
    entries: list[dict] = data.get("entries") or []
    by_key = {(e.get("symbol"), e.get("targetDate")): e for e in entries}

    for it in items:
        key = (it["symbol"], it["targetDate"])
        if now_utc >= session_open_utc(it["symbol"], it["targetDate"]):
            continue
        existing = by_key.get(key)
        if existing and existing.get("actualClose") is not None:
            continue
        rec = {
            "symbol": it["symbol"],
            "code": it["code"],
            "targetDate": it["targetDate"],
            "baseDate": it["baseDate"],
            "baseClose": it["baseClose"],
            "predictedClose": it["predictedClose"],
            "predictedChangePct": it["predictedChangePct"],
            "rangeLow": it["rangeLow"],
            "rangeHigh": it["rangeHigh"],
            "directionProbPct": it["directionProbPct"],
            "modelVersion": MODEL_VERSION,
            "publishedAt": now_utc.isoformat(timespec="seconds"),
            "actualClose": None,
            "actualPct": None,
            "dirHit": None,
            "bandHit": None,
        }
        if existing:
            existing.update(rec)
        else:
            entries.append(rec)
            by_key[key] = rec

    # Fill actual outcomes from completed bars; drop entries whose target date never traded
    kept = []
    for e in entries:
        if e.get("actualClose") is None:
            bars = hist.get(e.get("symbol"), [])
            if bars:
                bar = next((b for b in bars if b["date"] == e["targetDate"]), None)
                if bar is not None and e.get("baseClose"):
                    act_pct = (bar["close"] / e["baseClose"] - 1.0) * 100.0
                    e["actualClose"] = round(bar["close"], 2)
                    e["actualPct"] = round(act_pct, 2)
                    e["dirHit"] = (e["predictedChangePct"] >= 0) == (act_pct >= 0)
                    e["bandHit"] = e["rangeLow"] <= bar["close"] <= e["rangeHigh"]
                elif bars[-1]["date"] > e["targetDate"]:
                    continue  # market was unexpectedly closed: void the entry
        kept.append(e)

    kept.sort(key=lambda e: (e.get("symbol", ""), e.get("targetDate", "")))
    pruned: list[dict] = []
    for sym in sorted({e.get("symbol") for e in kept}):
        pruned.extend([e for e in kept if e.get("symbol") == sym][-260:])

    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(
        json.dumps({"version": 1, "updatedAt": now_utc.isoformat(timespec="seconds"), "entries": pruned},
                   ensure_ascii=False, indent=1),
        encoding="utf-8",
    )

    out: dict[str, dict] = {}
    for sym in {e.get("symbol") for e in pruned}:
        rows = [e for e in pruned if e.get("symbol") == sym]
        done = [e for e in rows if e.get("actualClose") is not None]
        hits = sum(1 for e in done if e.get("dirHit"))
        band = sum(1 for e in done if e.get("bandHit"))
        out[sym] = {
            "samples": len(done),
            "pending": len(rows) - len(done),
            "since": rows[0]["targetDate"] if rows else None,
            "dirHits": hits,
            "dirHitPct": round(hits / len(done) * 100.0, 1) if done else None,
            "bandHitPct": round(band / len(done) * 100.0, 1) if done else None,
            "dirHitCi95": _wilson_ci(hits, len(done)) if done else None,
        }
    return out


def build_market_forecasts(
    us_index_vals: dict | None = None,
    tw_index_vals: dict | None = None,
    history_path: str | Path | None = None,
) -> tuple[dict, dict]:
    now_iso = dt.datetime.now(UTC_TZ).isoformat()
    now_tw = dt.datetime.now(TW_TZ).strftime("%Y-%m-%d %H:%M")

    jobs = {
        "^GSPC": NY_TZ, "^NDX": NY_TZ, "^DJI": NY_TZ,
        "^VIX": NY_TZ, "^TNX": NY_TZ, "^SOX": NY_TZ, "TSM": NY_TZ,
        "^TWII": TW_TZ, "^N225": TW_TZ, "^KS11": TW_TZ,
    }
    hist: dict[str, list[dict]] = {}
    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
        futs = {pool.submit(fetch_daily_history, sym, "2y", tz): sym for sym, tz in jobs.items()}
        for fut in concurrent.futures.as_completed(futs):
            hist[futs[fut]] = fut.result() or []

    aux_all = {k: hist.get(k, []) for k in ("^VIX", "^TNX", "^SOX", "^NDX", "TSM")}

    us_items = []
    for cfg in US_TARGETS:
        v_meta = (us_index_vals or {}).get(cfg["symbol"])
        res = run_index_walkforward_forecast(cfg, hist.get(cfg["symbol"], []), aux_all, market="us", val_meta=v_meta)
        if res:
            us_items.append(res)

    tw_items = []
    for cfg in TW_TARGETS:
        v_meta = (tw_index_vals or {}).get(cfg["symbol"])
        res = run_index_walkforward_forecast(cfg, hist.get(cfg["symbol"], []), aux_all, market="tw", val_meta=v_meta)
        if res:
            tw_items.append(res)

    if history_path:
        try:
            live = update_forecast_history(Path(history_path), us_items + tw_items, hist)
            for it in us_items + tw_items:
                it["liveRecord"] = live.get(it["symbol"])
        except Exception as exc:
            print(f"[warn] forecast history update failed: {exc}", file=sys.stderr)

    def _pack(market_key: str, items: list[dict]) -> dict:
        if not items:
            return {}

        def _avg(fn):
            return round(sum(fn(x) for x in items) / len(items), 2)

        primary = items[0]
        avg_dir = round(_avg(lambda x: x["backtest3m"]["directionHitPct"]), 1)
        avg_base = round(_avg(lambda x: x["backtest3m"]["baselineDirHitPct"]), 1)
        return {
            "market": market_key,
            "modelVersion": MODEL_VERSION,
            "generatedAt": now_iso,
            "updatedAtTW": now_tw,
            "modelName": "策略 2.0 貝氏滾動自適應模型",
            "methodology": "每日收盤更新樣本 · 每一天皆只用前 63 交易日擬合（滾動貝氏嶺回歸）後預測，嚴格無未來函數 · 近 2 年全樣本外驗證＋Wilson 95% 信賴區間 · 波動標準化 conformal 70% 區間 · 實盤預測於開盤前鎖定並事後對帳",
            "disclaimer": "量化回測統計參考，非投資保證；單日漲跌雜訊極高，勝率信賴區間寬，仍須嚴守倉位與風控紀律。",
            "primarySymbol": primary["symbol"],
            "targetDate": primary["targetDate"],
            "baseDate": primary["baseDate"],
            "summary": {
                "avgDirectionHitPct": avg_dir,
                "avgBaselineDirHitPct": avg_base,
                "avgSelfAdjustGainPct": round(avg_dir - avg_base, 1),
                "avgAlwaysUpPct": round(_avg(lambda x: x["backtest3m"]["alwaysUpPct"]), 1),
                "avgOosDirectionHitPct": round(_avg(lambda x: x["backtestOos"]["directionHitPct"]), 1),
                "avgOosAlwaysUpPct": round(_avg(lambda x: x["backtestOos"]["alwaysUpPct"]), 1),
                "oosDays": primary["backtestOos"]["windowDays"],
                "avgRangeHitPct": round(_avg(lambda x: x["backtest3m"]["rangeHitPct"]), 1),
                "avgMaePct": _avg(lambda x: x["backtest3m"]["maePct"]),
                "avgBrierScore": round(_avg(lambda x: x["backtest3m"]["brierScore"]), 3),
                "windowDays": primary["backtest3m"]["windowDays"],
                "strategyTag": primary["strategyTag"],
                "strategyTone": primary["strategyTone"],
            },
            "indices": items,
        }

    return _pack("us", us_items), _pack("tw", tw_items)


if __name__ == "__main__":
    us_fc, tw_fc = build_market_forecasts()
    for title, fc in (("US", us_fc), ("TW / ASIA", tw_fc)):
        print(f"=== {title} FORECAST {MODEL_VERSION} ===")
        for item in fc.get("indices", []):
            bt, oo = item["backtest3m"], item["backtestOos"]
            print(
                f"  {item['code']:5s} | {item['baseDate']} {item['baseClose']:>10,.2f} -> {item['targetDate']} "
                f"{item['predictedClose']:>10,.2f} ({item['predictedChangePct']:+.2f}%) "
                f"[{item['rangeLow']:,.1f}~{item['rangeHigh']:,.1f}] Dir {item['directionProbPct']}% {item['confidenceLabel']} Rng {item['rangeProbPct']}%"
            )
            print(
                f"         3M: Up {bt['alwaysUpPct']}% Base {bt['baselineDirHitPct']}% -> Model {bt['directionHitPct']}% "
                f"CI{bt['dirHitCi95']} Band {bt['rangeHitPct']}% Brier {bt['brierScore']} | "
                f"OOS({oo['windowDays']}d): Up {oo['alwaysUpPct']}% Base {oo['baselineDirHitPct']}% -> Model {oo['directionHitPct']}% "
                f"CI{oo['dirHitCi95']} Strong {oo['highConfHitPct']}%(n={oo['highConfSamples']}) Band {oo['rangeHitPct']}% Brier {oo['brierScore']}"
            )
