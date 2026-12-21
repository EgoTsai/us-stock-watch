#!/usr/bin/env python3
"""
Adaptive Market Index Next-Day Forecast & 3-Month Walk-Forward Backtest Engine.

100% Pure Python stdlib (zero third-party dependencies, safe for GitHub Actions).
Public-repo safe: uses ONLY public market indices, macro yields, VIX, and public
CIO Strategy 2.0 rules (zero personal holdings or private account data).

Strict Zero-Look-Ahead Walk-Forward Pipeline:
1. Fetches ~9 months of completed daily OHLC bars for US (^GSPC, ^NDX, ^DJI) and
   Asia (^TWII, ^N225, ^KS11) indices plus macro/leader series (^VIX, ^TNX, ^SOX, TSM).
   Drops any currently-unfinished intraday bar so every sample is an official close.
2. Builds 5 interpretable, economically grounded Strategy 2.0 signals strictly known
   before each target day:
   - trend:       5D/20D trend & momentum persistence (respects right-side momentum)
   - meanRev:     3D sharp move + RSI14 panic-dip / overheat filter
                  (encodes "don't panic-sell sharp dips; don't chase overbought spikes")
   - vixRegime:   VIX level + 1D/5D delta panic/relief filter
   - rateYield:   US 10Y Treasury (^TNX) 5D delta + 5.0% high-yield ceiling pressure
   - leaderLead:  Semiconductor (^SOX) leadership (US) or prior US close
                  (^NDX / ^SOX / TSM) overnight spillover (TW / JP / KR)
3. Daily Online Self-Adjustment (Multiplicative Weights / Hedge Algorithm):
   - Every trading day t across the 3-month (63-trading-day) walk-forward window,
     computes tomorrow's point forecast using ONLY weights learned from strictly past
     outcomes [<= t].
   - After day t+1 closes, scores every factor on its directional hit & return-weighted
     alignment and smoothly updates factor weights via bounded Exponentiated Gradient
     (Hedge) + adaptive volatility residual band calibration (~70% coverage target).
   - Preserves economic coherence (no noisy OLS sign-flipping) while continuously
     shifting weight toward whichever factors are working in the current regime.
4. Outputs next trading day point target, calibrated 1-sigma range, Beta-Binomial
   calibrated direction & range probabilities, initial -> self-adjusted weights,
   and a verifiable 15-day daily ledger.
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
from zoneinfo import ZoneInfo


def _load_tz(key: str, fallback_offset_hours: int):
    try:
        return ZoneInfo(key)
    except Exception:
        return dt.timezone(dt.timedelta(hours=fallback_offset_hours))


NY_TZ = _load_tz("America/New_York", -5)
TW_TZ = _load_tz("Asia/Taipei", 8)
UTC_TZ = dt.timezone.utc

USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
)

FACTOR_META = [
    {
        "key": "trend",
        "label": "右側趨勢動能",
        "short": "趨勢",
        "desc": "5日/20日均線趨勢延續（尊重強勢右側動能，不逆勢摸頂）",
    },
    {
        "key": "meanRev",
        "label": "急跌反轉／過熱濾網",
        "short": "乖離",
        "desc": "3日急殺＋RSI14 極值保護（恐慌低檔不殺低、連噴不追高）",
    },
    {
        "key": "vixRegime",
        "label": "VIX 恐慌溫度",
        "short": "VIX",
        "desc": "VIX 水位與日變化（恐慌回落偏多、急飆警戒波動）",
    },
    {
        "key": "rateYield",
        "label": "10Y 美債殖利率壓力",
        "short": "美債",
        "desc": "10年期美債變化與 5.0% 高息天花板壓抑效應",
    },
    {
        "key": "leaderLead",
        "label": "跨市場領先動能",
        "short": "領先",
        "desc": "美股看費半(^SOX)強弱；台/日/韓股看隔夜美股與台積電ADR連動",
    },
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

# Initial normalized Strategy 2.0 factor weights (sum = 1.0)
# Order: [trend, meanRev, vixRegime, rateYield, leaderLead]
US_INIT_WEIGHTS = [0.22, 0.24, 0.20, 0.16, 0.18]
ASIA_INIT_WEIGHTS = [0.14, 0.14, 0.12, 0.10, 0.50]

US_HOLIDAYS = {
    "2026-01-01", "2026-01-19", "2026-02-16", "2026-04-03", "2026-05-25",
    "2026-06-19", "2026-07-03", "2026-09-07", "2026-11-26", "2026-12-25",
    "2027-01-01", "2027-01-18", "2027-02-15", "2027-03-26", "2027-05-31",
    "2027-06-18", "2027-07-05", "2027-09-06", "2027-11-25", "2027-12-24",
}

TW_HOLIDAYS = {
    "2026-01-01", "2026-02-27", "2026-04-03", "2026-04-06", "2026-05-01",
    "2026-06-19", "2026-09-25", "2026-10-09", "2026-12-25",
    "2027-01-01",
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


def fetch_daily_history(symbol: str, range_str: str = "9mo", tz=NY_TZ) -> list[dict]:
    """Fetch clean, completed daily OHLC bars from Yahoo Finance v8 chart API."""
    sym_q = urllib.parse.quote(symbol)
    url = (
        f"https://query1.finance.yahoo.com/v8/finance/chart/{sym_q}"
        f"?interval=1d&range={range_str}&includePrePost=false"
    )
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    try:
        raw = urllib.request.urlopen(req, timeout=12).read().decode("utf-8")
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


def next_trading_date(last_date_str: str, market: str = "us") -> str:
    holidays = TW_HOLIDAYS if market == "tw" else US_HOLIDAYS
    d = dt.date.fromisoformat(last_date_str) + dt.timedelta(days=1)
    while d.weekday() >= 5 or d.isoformat() in holidays:
        d += dt.timedelta(days=1)
    return d.isoformat()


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


def _normalize_weights(raw_w: list[float], min_w: float = 0.06, max_w: float = 0.55) -> list[float]:
    clamped = [_clamp(x, min_w, max_w) for x in raw_w]
    s = sum(clamped) or 1.0
    norm = [x / s for x in clamped]
    # Second pass to respect bounds cleanly
    clamped2 = [_clamp(x, min_w, max_w) for x in norm]
    s2 = sum(clamped2) or 1.0
    return [x / s2 for x in clamped2]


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
    for i in range(len(target_bars)):
        if i < 21:
            continue
        b = target_bars[i]
        d_str = b["date"]
        c = closes[i]
        c_prev = closes[i - 1]
        ret1 = (c / c_prev - 1.0) if c_prev > 0 else 0.0
        ret3 = (c / closes[i - 3] - 1.0) if closes[i - 3] > 0 else 0.0
        sma5 = sum(closes[i - 4 : i + 1]) / 5.0
        sma20 = sum(closes[i - 19 : i + 1]) / 20.0
        vol20 = _compute_realized_vol(closes, i, 20)
        rsi14 = _compute_rsi14(closes, i)

        # Standardized signals in [-1.5, +1.5]
        # 1. Right-side Trend & Momentum
        dist20 = (c / sma20 - 1.0) if sma20 > 0 else 0.0
        ma_cross = (sma5 / sma20 - 1.0) if sma20 > 0 else 0.0
        f_trend = _clamp((dist20 * 0.50 + ma_cross * 0.50) / max(vol20 * 2.2, 0.015), -1.5, 1.5)

        # 2. Panic-Dip Bounce / Overheat Cool-Down (Strategy 2.0 Guard)
        z_ret3 = -ret3 / max(vol20 * 2.0, 0.014)
        z_rsi = (50.0 - rsi14) / 20.0
        f_mean_rev = _clamp(0.55 * z_ret3 + 0.45 * z_rsi, -1.5, 1.5)

        # 3. VIX Panic/Relief Regime
        vix_ret1, vix_lvl, _ = _aux_ret("^VIX", d_str, lookback=1)
        vix_ret5, _, _ = _aux_ret("^VIX", d_str, lookback=5)
        vix_val = vix_lvl if vix_lvl is not None else 18.0
        vix_relief = _clamp(-vix_ret1 * 5.5 - vix_ret5 * 1.4, -1.3, 1.3)
        vix_extreme_bounce = 0.55 if vix_val >= 24.0 else (0.20 if vix_val >= 20.0 else (-0.15 if vix_val <= 13.0 else 0.0))
        f_vix = _clamp(vix_relief + vix_extreme_bounce, -1.5, 1.5)

        # 4. US 10Y Treasury Yield (^TNX) Pressure
        tnx_ret5, tnx_lvl, _ = _aux_ret("^TNX", d_str, lookback=5)
        tnx_val = tnx_lvl if tnx_lvl is not None else 4.30
        if tnx_val > 20.0:
            tnx_val /= 10.0
        yield_delta_sig = _clamp(-tnx_ret5 * 12.0, -1.2, 1.2)
        yield_ceiling = -0.45 if tnx_val >= 5.0 else (-0.18 if tnx_val >= 4.75 else (0.20 if tnx_val <= 4.10 else 0.0))
        f_rate = _clamp(yield_delta_sig + yield_ceiling, -1.5, 1.5)

        # 5. Cross-market / Semiconductor Leader Spillover
        if market == "tw":
            ndx_r1, _, ndx_d = _aux_ret("^NDX", d_str, lookback=1)
            sox_r1, _, _ = _aux_ret("^SOX", d_str, lookback=1)
            tsm_r1, _, _ = _aux_ret("TSM", d_str, lookback=1)
            fresh_us = (ndx_d == d_str)
            lead_combo = (0.40 * ndx_r1 + 0.35 * sox_r1 + 0.25 * tsm_r1) * (1.0 if fresh_us else 0.25)
            f_leader = _clamp(lead_combo / 0.011, -1.8, 1.8)
        else:
            sox_r1, _, _ = _aux_ret("^SOX", d_str, lookback=1)
            sox_r5, _, _ = _aux_ret("^SOX", d_str, lookback=5)
            f_leader = _clamp((sox_r1 * 0.55 + sox_r5 * 0.25) / 0.015, -1.5, 1.5)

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
            "signals": [f_trend, f_mean_rev, f_vix, f_rate, f_leader],
        })
    return rows


def _calibrate_probabilities(
    eval_records: list[dict],
    pred_ret: float,
    eff_vol: float,
) -> tuple[float, float, dict]:
    n = len(eval_records)
    if n == 0:
        return 52.0, 68.0, {"dirHits": 0, "bandHits": 0, "samples": 0, "dirHitPct": 50.0, "bandHitPct": 68.0, "recent20DirHitPct": 50.0, "recent20BandHitPct": 68.0}

    dir_hits = sum(1 for r in eval_records if r["dirHit"])
    band_hits = sum(1 for r in eval_records if r["bandHit"])
    raw_dir_pct = (dir_hits / n) * 100.0
    raw_band_pct = (band_hits / n) * 100.0

    recent20 = eval_records[-20:]
    r20_dir_hits = sum(1 for r in recent20 if r["dirHit"])
    r20_band_hits = sum(1 for r in recent20 if r["bandHit"])
    r20_dir_pct = (r20_dir_hits / len(recent20)) * 100.0
    r20_band_pct = (r20_band_hits / len(recent20)) * 100.0

    z_sig = abs(pred_ret) / max(eff_vol, 0.005)
    strong_recs = [r for r in eval_records if abs(r["predRet"]) >= 0.22 * max(r["effVol"], 0.005)]
    strong_dir_rate = (
        sum(1 for r in strong_recs if r["dirHit"]) / len(strong_recs)
        if len(strong_recs) >= 12
        else (dir_hits / n)
    )

    shrunk_dir = (dir_hits + 7.0) / (n + 14.0)
    shrunk_r20 = (r20_dir_hits + 5.0) / (len(recent20) + 10.0)
    blended_dir = 0.55 * shrunk_dir + 0.25 * shrunk_r20 + 0.20 * strong_dir_rate

    sig_adj = _clamp((z_sig - 0.18) * 0.055, -0.025, 0.045)
    dir_prob = round(_clamp((blended_dir + sig_adj) * 100.0, 48.0, 74.0), 1)

    shrunk_band = (band_hits + 10.2) / (n + 15.0)
    shrunk_band_r20 = (r20_band_hits + 6.8) / (len(recent20) + 10.0)
    band_prob = round(_clamp((0.65 * shrunk_band + 0.35 * shrunk_band_r20) * 100.0, 55.0, 84.0), 1)

    return dir_prob, band_prob, {
        "dirHits": dir_hits,
        "bandHits": band_hits,
        "samples": n,
        "dirHitPct": round(raw_dir_pct, 1),
        "bandHitPct": round(raw_band_pct, 1),
        "recent20DirHitPct": round(r20_dir_pct, 1),
        "recent20BandHitPct": round(r20_band_pct, 1),
    }


def _build_strategy_verdict(
    row: dict,
    pred_pct: float,
    market: str,
    val_meta: dict | None = None,
) -> tuple[str, str, str]:
    rsi = row["rsi14"]
    ret3_pct = row["ret3"] * 100.0
    vix = row["vix"]
    tnx = row["tnx"]

    if ret3_pct <= -2.6 or rsi <= 34.0 or vix >= 24.0:
        tag = "恐慌低檔・嚴禁殺低"
        tone = "bargain"
    elif ret3_pct >= 3.0 or rsi >= 69.0:
        tag = "右側強彈・分批換防"
        tone = "warm"
    elif pred_pct >= 0.20:
        tag = "偏多震盪・右側持有"
        tone = "bull"
    elif pred_pct <= -0.20:
        tag = "偏空整理・等拉回接"
        tone = "caution"
    else:
        tag = "箱型震盪・紀律觀望"
        tone = "neutral"

    parts = []
    if vix >= 22.0:
        parts.append(f"VIX {vix:.1f} 偏高警戒")
    elif vix <= 18.5:
        parts.append(f"VIX 回落 {vix:.1f}")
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
        parts.append("含隔夜美股與費半連動")
    elif val_meta and isinstance(val_meta.get("erpPct"), (int, float)):
        parts.append(f"ERP {val_meta['erpPct']:+.1f}%")

    return tag, tone, "；".join(parts)


def _predict_return_from_weights(
    signals: list[float],
    weights: list[float],
    drift: float,
    scale: float,
    vol20: float,
) -> float:
    composite = sum(w * s for w, s in zip(weights, signals))
    raw = drift + composite * scale * vol20
    return _clamp(raw, -vol20 * 2.1, vol20 * 2.1)


def _hedge_step(
    weights: list[float],
    signals: list[float],
    actual_ret: float,
    vol20: float,
    eta: float = 0.22,
    init_weights: list[float] | None = None,
) -> list[float]:
    """
    Online Multiplicative Weights (Hedge) update after observing actual_ret.
    Rewards factors whose signal matched the realized return direction & magnitude,
    penalizes factors that pointed the wrong way, with mild anchor pull to prevent collapse.
    """
    norm_ret = _clamp(actual_ret / max(vol20, 0.006), -2.0, 2.0)
    updated = []
    for i, (w, s) in enumerate(zip(weights, signals)):
        # Signal alignment reward in [-1.0, +1.0]
        if abs(s) < 0.08:
            reward = 0.0
        else:
            dir_match = 1.0 if (s * norm_ret >= 0) else -1.0
            strength = min(1.0, abs(s) * 0.65) * min(1.0, abs(norm_ret) * 0.75 + 0.25)
            reward = dir_match * strength
        new_w = w * math.exp(eta * reward)
        # Gentle 4% mean-reversion toward Strategy 2.0 prior so factors never go permanently dead
        if init_weights is not None:
            new_w = 0.96 * new_w + 0.04 * init_weights[i]
        updated.append(new_w)
    return _normalize_weights(updated, min_w=0.06, max_w=0.58)


def run_index_walkforward_forecast(
    cfg: dict,
    target_bars: list[dict],
    aux_series: dict[str, list[dict]],
    market: str = "us",
    val_meta: dict | None = None,
    eval_days: int = 63,
) -> dict | None:
    if len(target_bars) < 75:
        return None

    feat_rows = _build_features_for_index(target_bars, market, aux_series)
    if len(feat_rows) < 40:
        return None

    paired = []
    for r in feat_rows:
        nxt_i = r["idx"] + 1
        if nxt_i < len(target_bars):
            nxt_bar = target_bars[nxt_i]
            actual_ret = (nxt_bar["close"] / r["close"]) - 1.0
            paired.append({
                "feat": r,
                "targetDate": nxt_bar["date"],
                "actualClose": nxt_bar["close"],
                "actualRet": actual_ret,
            })

    if len(paired) < 35:
        return None

    init_w = ASIA_INIT_WEIGHTS[:] if market == "tw" else US_INIT_WEIGHTS[:]
    actual_eval_days = min(eval_days, max(20, len(paired) - 25))
    eval_start = len(paired) - actual_eval_days

    # Warm-up Hedge weights strictly on pre-evaluation history [0 .. eval_start - 1]
    weights = init_w[:]
    base_scale = 0.55 if market == "tw" else 0.40
    drift_ema = 0.0005 if market == "us" else 0.0004
    vol_mult = 1.05
    rolling_sq_err: list[float] = []

    for p_idx in range(0, eval_start):
        cur = paired[p_idx]
        f = cur["feat"]
        act_ret = cur["actualRet"]
        weights = _hedge_step(weights, f["signals"], act_ret, f["vol20"], eta=0.12, init_weights=init_w)
        drift_ema = _clamp(0.96 * drift_ema + 0.04 * _clamp(act_ret, -0.02, 0.02), -0.0004, 0.0014)

    weights_at_eval_start = weights[:]
    eval_records = []
    baseline_dir_hits = 0
    factor_hits = [0] * len(init_w)
    factor_active = [0] * len(init_w)

    for p_idx in range(eval_start, len(paired)):
        cur = paired[p_idx]
        f = cur["feat"]
        act_c = cur["actualClose"]
        act_ret = cur["actualRet"]

        # 1. Static baseline prediction (fixed initial weights, zero self-adjustment)
        base_pred_ret = _predict_return_from_weights(f["signals"], init_w, 0.0004, base_scale, f["vol20"])
        if (base_pred_ret >= 0 and act_ret >= 0) or (base_pred_ret < 0 and act_ret < 0):
            baseline_dir_hits += 1

        # 2. Self-adjusted prediction using strictly past-updated weights
        pred_ret = _predict_return_from_weights(f["signals"], weights, drift_ema, base_scale, f["vol20"])

        if len(rolling_sq_err) >= 8:
            past_rmse = math.sqrt(sum(rolling_sq_err[-20:]) / len(rolling_sq_err[-20:]))
            eff_vol = 0.55 * past_rmse + 0.45 * f["vol20"]
        else:
            eff_vol = f["vol20"]
        band_half = _clamp(eff_vol * vol_mult, 0.0055, 0.042)

        base_c = f["close"]
        pred_c = base_c * (1.0 + pred_ret)
        pred_lo = base_c * (1.0 + pred_ret - band_half)
        pred_hi = base_c * (1.0 + pred_ret + band_half)

        err_pct = ((pred_c - act_c) / act_c) * 100.0
        abs_err = abs(act_ret - pred_ret)
        if abs(act_ret) < 0.0008 and abs(pred_ret) < 0.0015:
            dir_hit = True
        else:
            dir_hit = (pred_ret >= 0 and act_ret >= 0) or (pred_ret < 0 and act_ret < 0)
        band_hit = pred_lo <= act_c <= pred_hi

        # Per-factor empirical hit tracking
        for fi, sv in enumerate(f["signals"]):
            if abs(sv) >= 0.12:
                factor_active[fi] += 1
                if (sv > 0 and act_ret >= 0) or (sv < 0 and act_ret < 0):
                    factor_hits[fi] += 1

        eval_records.append({
            "baseDate": f["date"],
            "targetDate": cur["targetDate"],
            "baseClose": round(base_c, 2),
            "predClose": round(pred_c, 2),
            "predLow": round(pred_lo, 2),
            "predHigh": round(pred_hi, 2),
            "predRet": pred_ret,
            "predPct": round(pred_ret * 100.0, 2),
            "actualClose": round(act_c, 2),
            "actualPct": round(act_ret * 100.0, 2),
            "errPct": round(err_pct, 2),
            "absErrPct": round(abs(err_pct), 2),
            "effVol": eff_vol,
            "dirHit": dir_hit,
            "bandHit": band_hit,
        })

        # 3. Daily Self-Adjustment AFTER observing day t+1 actual outcome!
        weights = _hedge_step(weights, f["signals"], act_ret, f["vol20"], eta=0.14, init_weights=init_w)
        drift_ema = _clamp(0.96 * drift_ema + 0.04 * _clamp(act_ret, -0.02, 0.02), -0.0004, 0.0014)
        rolling_sq_err.append(abs_err * abs_err)
        if len(eval_records) >= 10:
            cov20 = sum(1 for r in eval_records[-20:] if r["bandHit"]) / len(eval_records[-20:])
            vol_mult = _clamp(vol_mult + (0.70 - cov20) * 0.16, 0.82, 1.45)

    # Forecast TOMORROW using latest self-adjusted weights!
    latest_feat = feat_rows[-1]
    pred_ret_tmrw = _predict_return_from_weights(
        latest_feat["signals"], weights, drift_ema, base_scale, latest_feat["vol20"]
    )
    past_rmse_fin = (
        math.sqrt(sum(rolling_sq_err[-20:]) / len(rolling_sq_err[-20:]))
        if rolling_sq_err
        else latest_feat["vol20"]
    )
    eff_vol_fin = 0.55 * past_rmse_fin + 0.45 * latest_feat["vol20"]
    band_half_fin = _clamp(eff_vol_fin * vol_mult, 0.0055, 0.042)

    last_close = latest_feat["close"]
    pred_close_tmrw = last_close * (1.0 + pred_ret_tmrw)
    pred_low_tmrw = last_close * (1.0 + pred_ret_tmrw - band_half_fin)
    pred_high_tmrw = last_close * (1.0 + pred_ret_tmrw + band_half_fin)
    pred_pts = pred_close_tmrw - last_close
    pred_pct = pred_ret_tmrw * 100.0

    dir_prob, band_prob, stats = _calibrate_probabilities(eval_records, pred_ret_tmrw, eff_vol_fin)
    baseline_dir_pct = round((baseline_dir_hits / len(eval_records)) * 100.0, 1)
    mae_pct = round(sum(r["absErrPct"] for r in eval_records) / len(eval_records), 2)
    rmse_pct = round(math.sqrt(sum(r["errPct"] ** 2 for r in eval_records) / len(eval_records)), 2)

    strat_tag, strat_tone, strat_note = _build_strategy_verdict(latest_feat, pred_pct, market, val_meta)
    tgt_date = next_trading_date(latest_feat["date"], market=market)

    factor_weights = []
    for fi, meta in enumerate(FACTOR_META):
        cur_pct = round(weights[fi] * 100.0, 1)
        ini_pct = round(init_w[fi] * 100.0, 1)
        f_hit = round((factor_hits[fi] / factor_active[fi]) * 100.0, 1) if factor_active[fi] > 0 else 50.0
        cur_sig = round(latest_feat["signals"][fi], 2)
        factor_weights.append({
            "key": meta["key"],
            "label": meta["label"],
            "short": meta["short"],
            "desc": meta["desc"],
            "weightPct": cur_pct,
            "initWeightPct": ini_pct,
            "deltaWeightPct": round(cur_pct - ini_pct, 1),
            "hitRate3mPct": f_hit,
            "currentSignal": cur_sig,
            "signalLabel": "偏多" if cur_sig >= 0.15 else ("偏空" if cur_sig <= -0.15 else "中性"),
        })

    recent_ledger = [
        {
            "targetDate": r["targetDate"],
            "baseClose": r["baseClose"],
            "predClose": r["predClose"],
            "predPct": r["predPct"],
            "predLow": r["predLow"],
            "predHigh": r["predHigh"],
            "actualClose": r["actualClose"],
            "actualPct": r["actualPct"],
            "errPct": r["errPct"],
            "dirHit": r["dirHit"],
            "bandHit": r["bandHit"],
        }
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
        "predictedChange": round(pred_pts, 2),
        "predictedChangePct": round(pred_pct, 2),
        "rangeLow": round(pred_low_tmrw, 2),
        "rangeHigh": round(pred_high_tmrw, 2),
        "bandHalfPct": round(band_half_fin * 100.0, 2),
        "directionLabel": direction_label,
        "directionTone": direction_tone,
        "directionProbPct": dir_prob,
        "rangeProbPct": band_prob,
        "strategyTag": strat_tag,
        "strategyTone": strat_tone,
        "rationale": strat_note,
        "snapshot": {
            "rsi14": round(latest_feat["rsi14"], 1),
            "ret3Pct": round(latest_feat["ret3"] * 100.0, 2),
            "dist20Pct": round(latest_feat["dist20"] * 100.0, 2),
            "vix": round(latest_feat["vix"], 2),
            "us10y": round(latest_feat["tnx"], 2),
            "vol20Pct": round(latest_feat["vol20"] * 100.0, 2),
            "volMultiplier": round(vol_mult, 2),
        },
        "backtest3m": {
            "windowDays": stats["samples"],
            "dateFrom": eval_records[0]["targetDate"],
            "dateTo": eval_records[-1]["targetDate"],
            "baselineDirHitPct": baseline_dir_pct,
            "selfAdjustGainPct": round(stats["dirHitPct"] - baseline_dir_pct, 1),
            "directionHits": stats["dirHits"],
            "directionHitPct": stats["dirHitPct"],
            "recent20DirHitPct": stats["recent20DirHitPct"],
            "rangeHits": stats["bandHits"],
            "rangeHitPct": stats["bandHitPct"],
            "recent20RangeHitPct": stats["recent20BandHitPct"],
            "maePct": mae_pct,
            "rmsePct": rmse_pct,
        },
        "factorWeights": factor_weights,
        "recentLedger": recent_ledger,
    }


def build_market_forecasts(
    us_index_vals: dict | None = None,
    tw_index_vals: dict | None = None,
) -> tuple[dict, dict]:
    now_iso = dt.datetime.now(UTC_TZ).isoformat()
    now_tw = dt.datetime.now(TW_TZ).strftime("%Y-%m-%d %H:%M")

    jobs = {
        "^GSPC": NY_TZ,
        "^NDX": NY_TZ,
        "^DJI": NY_TZ,
        "^VIX": NY_TZ,
        "^TNX": NY_TZ,
        "^SOX": NY_TZ,
        "TSM": NY_TZ,
        "^TWII": TW_TZ,
        "^N225": TW_TZ,
        "^KS11": TW_TZ,
    }
    hist: dict[str, list[dict]] = {}
    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
        futs = {pool.submit(fetch_daily_history, sym, "9mo", tz): sym for sym, tz in jobs.items()}
        for fut in concurrent.futures.as_completed(futs):
            sym = futs[fut]
            hist[sym] = fut.result() or []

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

    def _pack(market_key: str, items: list[dict]) -> dict:
        if not items:
            return {}
        avg_dir_hit = round(sum(x["backtest3m"]["directionHitPct"] for x in items) / len(items), 1)
        avg_base_hit = round(sum(x["backtest3m"]["baselineDirHitPct"] for x in items) / len(items), 1)
        avg_rng_hit = round(sum(x["backtest3m"]["rangeHitPct"] for x in items) / len(items), 1)
        avg_mae = round(sum(x["backtest3m"]["maePct"] for x in items) / len(items), 2)
        primary = items[0]
        return {
            "market": market_key,
            "generatedAt": now_iso,
            "updatedAtTW": now_tw,
            "modelName": "策略 2.0 自適應多因子回測模型",
            "methodology": "每日收盤更新樣本 · 嚴格無未來函數 63 交易日（3 個月）滾動回測 · Hedge 指數加權每日自我調整五因子權重與波動區間",
            "disclaimer": "量化回測統計參考，非投資保證；股市受突發消息與政策影響，仍須嚴守倉位與風控紀律。",
            "primarySymbol": primary["symbol"],
            "targetDate": primary["targetDate"],
            "baseDate": primary["baseDate"],
            "summary": {
                "avgDirectionHitPct": avg_dir_hit,
                "avgBaselineDirHitPct": avg_base_hit,
                "avgSelfAdjustGainPct": round(avg_dir_hit - avg_base_hit, 1),
                "avgRangeHitPct": avg_rng_hit,
                "avgMaePct": avg_mae,
                "windowDays": primary["backtest3m"]["windowDays"],
                "strategyTag": primary["strategyTag"],
                "strategyTone": primary["strategyTone"],
            },
            "indices": items,
        }

    return _pack("us", us_items), _pack("tw", tw_items)


if __name__ == "__main__":
    us_fc, tw_fc = build_market_forecasts()
    print("=== US MARKET FORECAST (3M WALK-FORWARD HEDGE SELF-ADJUSTMENT) ===")
    for item in us_fc.get("indices", []):
        bt = item["backtest3m"]
        print(
            f"  {item['code']:5s} | Base {item['baseDate']} {item['baseClose']:>9,.2f} "
            f"-> Tmrw {item['targetDate']} {item['predictedClose']:>9,.2f} ({item['predictedChangePct']:+.2f}%) "
            f"[{item['rangeLow']:,.1f}~{item['rangeHigh']:,.1f}] | "
            f"DirProb {item['directionProbPct']}% (Base {bt['baselineDirHitPct']}% -> SelfAdj {bt['directionHitPct']}%, 20D {bt['recent20DirHitPct']}%) | "
            f"RngProb {item['rangeProbPct']}% (3M {bt['rangeHitPct']}%, MAE {bt['maePct']}%) | {item['strategyTag']}"
        )
        print("         Weights:", ", ".join(f"{w['short']} {w['initWeightPct']}%->{w['weightPct']}% (3M勝率{w['hitRate3mPct']}%)" for w in item["factorWeights"]))
    print("\n=== TW / ASIA MARKET FORECAST (3M WALK-FORWARD HEDGE SELF-ADJUSTMENT) ===")
    for item in tw_fc.get("indices", []):
        bt = item["backtest3m"]
        print(
            f"  {item['code']:5s} | Base {item['baseDate']} {item['baseClose']:>9,.2f} "
            f"-> Tmrw {item['targetDate']} {item['predictedClose']:>9,.2f} ({item['predictedChangePct']:+.2f}%) "
            f"[{item['rangeLow']:,.1f}~{item['rangeHigh']:,.1f}] | "
            f"DirProb {item['directionProbPct']}% (Base {bt['baselineDirHitPct']}% -> SelfAdj {bt['directionHitPct']}%, 20D {bt['recent20DirHitPct']}%) | "
            f"RngProb {item['rangeProbPct']}% (3M {bt['rangeHitPct']}%, MAE {bt['maePct']}%) | {item['strategyTag']}"
        )
        print("         Weights:", ", ".join(f"{w['short']} {w['initWeightPct']}%->{w['weightPct']}% (3M勝率{w['hitRate3mPct']}%)" for w in item["factorWeights"]))
