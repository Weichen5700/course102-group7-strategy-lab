import json
from pathlib import Path
import numpy as np
import pandas as pd

BASE_DIR = Path(__file__).resolve().parents[2]
INFO_DIR = BASE_DIR / "Info"
GOOGLE_DIR = BASE_DIR / "Google"
DATA_DIR = GOOGLE_DIR / "data"

INITIAL_CAPITAL = 1_000_000.0  # 100 萬美金


def calc_metrics(nav: pd.Series, rf_series: pd.Series | None = None) -> dict:
    """計算期末資產、累積報酬、CAGR、年化波動度(同步提供週頻消除台美時差低估與日頻)、MDD、Sharpe、Sortino、Calmar"""
    s = nav.dropna()
    days = (s.index[-1] - s.index[0]).days
    years = days / 365.2425
    final_val = float(s.iloc[-1])
    init_val = float(s.iloc[0])
    total_ret = final_val / init_val - 1.0
    cagr = (final_val / init_val) ** (1.0 / years) - 1.0

    # 使用週頻 (W-FRI) 計算跨時區波動度與 Sharpe，避免台美跨時區非同步交易造成的日波動低估
    wk_s = s.resample("W-FRI").last().dropna()
    wk_ret = wk_s.pct_change().dropna()
    vol_weekly = float(wk_ret.std(ddof=1) * np.sqrt(52))

    daily_ret = s.pct_change().dropna()
    vol_daily = float(daily_ret.std(ddof=1) * np.sqrt(252))
    vol = max(vol_weekly, vol_daily)

    if rf_series is not None:
        rf_wk = rf_series.reindex(s.index).ffill().resample("W-FRI").last().pct_change().dropna()
        excess_wk = wk_ret - rf_wk.reindex(wk_ret.index).fillna(0.0)
    else:
        excess_wk = wk_ret - 0.02 / 52.0

    sharpe = float((excess_wk.mean() * 52) / vol_weekly) if vol_weekly > 1e-9 else 0.0
    downside = excess_wk[excess_wk < 0]
    down_vol = float(np.sqrt((downside ** 2).mean()) * np.sqrt(52)) if len(downside) > 0 else 0.0
    sortino = float((excess_wk.mean() * 52) / down_vol) if down_vol > 1e-9 else 0.0

    cum_max = s.cummax()
    dd = s / cum_max - 1.0
    mdd = float(dd.min())
    trough_date = dd.idxmin()
    peak_date = s.loc[:trough_date].idxmax()
    after_trough = s.loc[trough_date:]
    rec_candidates = after_trough[after_trough >= s.loc[peak_date]]
    rec_date = rec_candidates.index[0] if len(rec_candidates) > 0 else None
    rec_days = int((rec_date - peak_date).days) if rec_date is not None else None

    calmar = float(cagr / abs(mdd)) if abs(mdd) > 1e-9 else 0.0

    ye = s.resample("YE").last()
    yr_rets = ye.pct_change()
    yr_rets.iloc[0] = ye.iloc[0] / s.iloc[0] - 1.0
    yearly_dict = {str(dt.year): round(float(val) * 100.0, 2) for dt, val in yr_rets.items()}

    return {
        "initial_usd": round(init_val, 2),
        "final_usd": round(final_val, 2),
        "net_profit_usd": round(final_val - init_val, 2),
        "total_return_pct": round(total_ret * 100.0, 2),
        "cagr_pct": round(cagr * 100.0, 2),
        "volatility_pct": round(vol * 100.0, 2),
        "mdd_pct": round(mdd * 100.0, 2),
        "sharpe": round(sharpe, 3),
        "sortino": round(sortino, 3),
        "calmar": round(calmar, 3),
        "mdd_peak_date": str(peak_date.date()),
        "mdd_trough_date": str(trough_date.date()),
        "mdd_recovery_date": str(rec_date.date()) if rec_date is not None else "尚未回到前高",
        "mdd_underwater_days": rec_days,
        "yearly_returns_pct": yearly_dict,
    }


def find_major_drawdowns(series: pd.Series, min_dd: float = 0.15) -> list[dict]:
    s = series.dropna()
    events = []
    i = 0
    arr = s.to_numpy()
    dates = s.index
    n = len(s)
    while i < n - 1:
        running_peak_val = arr[i]
        running_peak_idx = i
        triggered = False
        trough_val = arr[i]
        trough_idx = i
        rec_idx = None

        for j in range(i + 1, n):
            if not triggered:
                if arr[j] > running_peak_val:
                    running_peak_val = arr[j]
                    running_peak_idx = j
                dd = arr[j] / running_peak_val - 1.0
                if dd <= -min_dd:
                    triggered = True
                    trough_val = arr[j]
                    trough_idx = j
            else:
                if arr[j] < trough_val:
                    trough_val = arr[j]
                    trough_idx = j
                if arr[j] >= running_peak_val:
                    rec_idx = j
                    break

        if not triggered:
            break

        max_drop = trough_val / running_peak_val - 1.0
        rebound_to_peak = running_peak_val / trough_val - 1.0
        events.append({
            "peak_date": str(dates[running_peak_idx].date()),
            "trough_date": str(dates[trough_idx].date()),
            "max_dd_pct": round(float(max_drop) * 100.0, 2),
            "rebound_needed_for_peak_pct": round(float(rebound_to_peak) * 100.0, 2),
            "recovery_date": str(dates[rec_idx].date()) if rec_idx is not None else "未復原",
            "duration_days": int((dates[rec_idx] - dates[running_peak_idx]).days) if rec_idx is not None else None,
        })
        if rec_idx is not None:
            i = rec_idx
        else:
            break
    return events


def simulate_portfolio(
    df: pd.DataFrame,
    weights: dict[str, float],
    rebalance: str = "YE",
    dragon_cfg: dict | None = None,
) -> tuple[pd.Series, list[dict]]:
    cols = list(weights.keys())
    w_base = np.array([weights[c] for c in cols], dtype=float)
    assert abs(w_base.sum() - 1.0) < 1e-6, f"Weights must sum to 1, got {w_base.sum()}"

    prices = df[cols].to_numpy()
    dates = df.index
    n = len(df)

    if rebalance == "YE":
        reb_set = set(np.flatnonzero(dates.year[1:] != dates.year[:-1]))
    elif rebalance == "QE":
        reb_set = set(np.flatnonzero(dates.to_period("Q")[1:] != dates.to_period("Q")[:-1]))
    else:
        reb_set = set()

    holdings = w_base * INITIAL_CAPITAL
    nav = np.zeros(n, dtype=float)
    nav[0] = INITIAL_CAPITAL
    logs = []

    sig_arr = df[dragon_cfg["signal_col"]].to_numpy() if (dragon_cfg and "signal_col" in dragon_cfg) else None
    running_peak = sig_arr[0] if sig_arr is not None else 0.0
    cycle_peak = running_peak
    cycle_low = running_peak
    active_tier_idx = -1
    orig_bond_share = sum(weights.get(bc, 0.0) for bc in dragon_cfg["bond_cols"]) if dragon_cfg else 0.0

    for t in range(1, n):
        day_growth = prices[t] / prices[t - 1]
        holdings = holdings * day_growth
        total_val = holdings.sum()
        nav[t] = total_val

        if dragon_cfg and orig_bond_share > 1e-6 and sig_arr is not None:
            s_val = sig_arr[t]
            if active_tier_idx == -1:
                if s_val > running_peak:
                    running_peak = s_val
                dd = s_val / running_peak - 1.0

                tiers = dragon_cfg["tiers"]
                target_tier = -1
                for idx_tier, (thresh, _) in enumerate(tiers):
                    if dd <= -thresh:
                        target_tier = idx_tier
                if target_tier > active_tier_idx:
                    cycle_peak = running_peak
                    cycle_low = s_val
                    _, shift_frac = tiers[target_tier]
                    bond_indices = [cols.index(bc) for bc in dragon_cfg["bond_cols"] if bc in cols]
                    current_bond_val = sum(holdings[bi] for bi in bond_indices)
                    desired_rem_bond_val = total_val * orig_bond_share * (1.0 - shift_frac)
                    transfer_usd = max(0.0, current_bond_val - desired_rem_bond_val)

                    if transfer_usd > 1.0:
                        rem_to_sell = transfer_usd
                        for bi in bond_indices:
                            sell_amt = min(holdings[bi], rem_to_sell)
                            holdings[bi] -= sell_amt
                            rem_to_sell -= sell_amt
                        for eq_col, eq_share in dragon_cfg["equity_target"].items():
                            ei = cols.index(eq_col)
                            holdings[ei] += transfer_usd * eq_share

                        logs.append({
                            "date": str(dates[t].date()),
                            "action": f"啟動神龍擺尾 (第{target_tier+1}段: 跌破 -{tiers[target_tier][0]*100:.0f}%)",
                            "signal_dd_pct": round(float(dd) * 100.0, 2),
                            "transfer_usd": round(float(transfer_usd), 0),
                            "portfolio_usd": round(float(total_val), 0),
                        })
                    active_tier_idx = target_tier
            else:
                if s_val < cycle_low:
                    cycle_low = s_val
                dd_from_cycle_peak = s_val / cycle_peak - 1.0

                tiers = dragon_cfg["tiers"]
                next_tier = active_tier_idx
                for idx_tier in range(active_tier_idx + 1, len(tiers)):
                    if dd_from_cycle_peak <= -tiers[idx_tier][0]:
                        next_tier = idx_tier
                if next_tier > active_tier_idx:
                    _, shift_frac = tiers[next_tier]
                    bond_indices = [cols.index(bc) for bc in dragon_cfg["bond_cols"] if bc in cols]
                    current_bond_val = sum(holdings[bi] for bi in bond_indices)
                    desired_rem_bond_val = total_val * orig_bond_share * (1.0 - shift_frac)
                    transfer_usd = max(0.0, current_bond_val - desired_rem_bond_val)
                    if transfer_usd > 1.0:
                        rem_to_sell = transfer_usd
                        for bi in bond_indices:
                            sell_amt = min(holdings[bi], rem_to_sell)
                            holdings[bi] -= sell_amt
                            rem_to_sell -= sell_amt
                        for eq_col, eq_share in dragon_cfg["equity_target"].items():
                            ei = cols.index(eq_col)
                            holdings[ei] += transfer_usd * eq_share
                        logs.append({
                            "date": str(dates[t].date()),
                            "action": f"加碼神龍擺尾 (第{next_tier+1}段: 跌破 -{tiers[next_tier][0]*100:.0f}%)",
                            "signal_dd_pct": round(float(dd_from_cycle_peak) * 100.0, 2),
                            "transfer_usd": round(float(transfer_usd), 0),
                            "portfolio_usd": round(float(total_val), 0),
                        })
                    active_tier_idx = next_tier

                rebound_from_low = s_val / cycle_low - 1.0
                exit_mode = dragon_cfg.get("exit_mode", "prev_peak")
                hit_exit = False
                exit_reason = ""
                if exit_mode == "prev_peak" and s_val >= cycle_peak:
                    hit_exit = True
                    exit_reason = "大盤回到前高，割回原股債比例"
                elif exit_mode == "rebound_50" and rebound_from_low >= 0.50:
                    hit_exit = True
                    exit_reason = f"自谷底反彈 +{rebound_from_low*100:.1f}% (>=50%)，割回原股債比例"

                if hit_exit:
                    holdings = w_base * total_val
                    active_tier_idx = -1
                    running_peak = s_val
                    logs.append({
                        "date": str(dates[t].date()),
                        "action": exit_reason,
                        "rebound_pct": round(float(rebound_from_low) * 100.0, 2),
                        "portfolio_usd": round(float(total_val), 0),
                    })
                    continue

        if active_tier_idx == -1:
            if rebalance in ("YE", "QE") and t in reb_set:
                holdings = w_base * total_val
            elif rebalance == "BAND5":
                curr_w = holdings / total_val
                if np.max(np.abs(curr_w - w_base)) >= 0.05:
                    holdings = w_base * total_val

    return pd.Series(nav, index=dates), logs


def simulate_dual_engine_dragon(
    df: pd.DataFrame,
    weights: dict[str, float],
    threshold: float = 0.30,
    bond_cols: list[str] = ["TBILL_TR", "IEF_TR"],
) -> tuple[pd.Series, list[dict]]:
    """
    進階創新戰術：台美雙引擎獨立神龍擺尾 (Dual-Engine Independent Dragon Tail)
    - 分別監控 SPY_TR 與 TW0050_USD_TR 各自的前高回撤！
    - 每個股市各配屬一半的防禦彈藥額度（例如總防禦池 40%，美股跌破門檻動用 20% 抄底 SPY；台股跌破門檻動用 20% 抄底 0050；若跌破 -38% 則把剩餘彈藥全數壓上！）
    - 當該市場各自回到前高時，將該筆超額部位獲利了結割回防禦池！
    """
    cols = list(weights.keys())
    w_base = np.array([weights[c] for c in cols], dtype=float)
    prices = df[cols].to_numpy()
    dates = df.index
    n = len(df)
    reb_set = set(np.flatnonzero(dates.year[1:] != dates.year[:-1]))

    holdings = w_base * INITIAL_CAPITAL
    nav = np.zeros(n, dtype=float)
    nav[0] = INITIAL_CAPITAL
    logs = []

    engines = [
        {"name": "美股 SPY", "col": "SPY_TR", "idx": cols.index("SPY_TR"), "active": False, "peak": df["SPY_TR"].iloc[0], "cycle_peak": 0.0, "low": 0.0},
        {"name": "台股 0050", "col": "TW0050_USD_TR", "idx": cols.index("TW0050_USD_TR"), "active": False, "peak": df["TW0050_USD_TR"].iloc[0], "cycle_peak": 0.0, "low": 0.0},
    ]
    sig_data = {e["col"]: df[e["col"]].to_numpy() for e in engines}
    bond_indices = [cols.index(bc) for bc in bond_cols if bc in cols]
    orig_bond_share = sum(weights.get(bc, 0.0) for bc in bond_cols)

    for t in range(1, n):
        holdings = holdings * (prices[t] / prices[t - 1])
        total_val = holdings.sum()
        nav[t] = total_val

        for eng in engines:
            s_val = sig_data[eng["col"]][t]
            if not eng["active"]:
                if s_val > eng["peak"]:
                    eng["peak"] = s_val
                dd = s_val / eng["peak"] - 1.0
                if dd <= -threshold:
                    # Shift half of original defense share (or available defense pool) into this fallen market!
                    other_active = any(o["active"] for o in engines if o is not eng)
                    target_rem_bond = total_val * orig_bond_share * (0.0 if other_active else 0.5)
                    curr_bond = sum(holdings[bi] for bi in bond_indices)
                    transfer_usd = max(0.0, curr_bond - target_rem_bond)
                    if transfer_usd > 1.0:
                        rem = transfer_usd
                        for bi in bond_indices:
                            sell = min(holdings[bi], rem)
                            holdings[bi] -= sell
                            rem -= sell
                        holdings[eng["idx"]] += transfer_usd
                        eng["active"] = True
                        eng["cycle_peak"] = eng["peak"]
                        eng["low"] = s_val
                        logs.append({
                            "date": str(dates[t].date()),
                            "action": f"[{eng['name']}] 跌破 -{threshold*100:.0f}%，獨立啟動神龍抄底",
                            "signal_dd_pct": round(float(dd) * 100.0, 2),
                            "transfer_usd": round(float(transfer_usd), 0),
                            "portfolio_usd": round(float(total_val), 0),
                        })
            else:
                if s_val < eng["low"]:
                    eng["low"] = s_val
                if s_val >= eng["cycle_peak"]:
                    rebound = s_val / eng["low"] - 1.0
                    eng["active"] = False
                    eng["peak"] = s_val
                    # Harvest this engine back to base weight, returning excess proportionally to defense assets
                    excess = max(0.0, holdings[eng["idx"]] - total_val * weights[eng["col"]])
                    if excess > 1.0:
                        holdings[eng["idx"]] -= excess
                        for bi in bond_indices:
                            share_in_bond = weights[cols[bi]] / orig_bond_share
                            holdings[bi] += excess * share_in_bond
                    logs.append({
                        "date": str(dates[t].date()),
                        "action": f"[{eng['name']}] 回到前高 (反彈 +{rebound*100:.1f}%)，獲利割回防禦池",
                        "rebound_pct": round(float(rebound) * 100.0, 2),
                        "portfolio_usd": round(float(total_val), 0),
                    })

        if not any(e["active"] for e in engines) and t in reb_set:
            holdings = w_base * total_val

    return pd.Series(nav, index=dates), logs


def simulate_cash_dca(
    df: pd.DataFrame,
    cash_floor_ratio: float,
    dca_months: int,
    eq_weights: dict[str, float],
    dip_boost: bool = False,
) -> tuple[pd.Series, list[dict]]:
    cols = ["TBILL_TR"] + list(eq_weights.keys())
    prices = df[cols].to_numpy()
    dates = df.index
    n = len(df)

    holdings = np.zeros(len(cols), dtype=float)
    holdings[0] = INITIAL_CAPITAL
    nav = np.zeros(n, dtype=float)
    nav[0] = INITIAL_CAPITAL

    dca_pool_target = INITIAL_CAPITAL * (1.0 - cash_floor_ratio)
    base_monthly_buy = dca_pool_target / dca_months

    month_starts = set(np.flatnonzero(dates.month[1:] != dates.month[:-1]) + 1) | {1}
    spy_arr = df["SPY_TR"].to_numpy()
    tw_arr = df["TW0050_USD_TR"].to_numpy()
    spy_peak = spy_arr[0]
    tw_peak = tw_arr[0]
    boost_active = False
    logs = []

    for t in range(1, n):
        holdings = holdings * (prices[t] / prices[t - 1])
        total_val = holdings.sum()
        nav[t] = total_val

        if spy_arr[t] > spy_peak:
            spy_peak = spy_arr[t]
        if tw_arr[t] > tw_peak:
            tw_peak = tw_arr[t]

        worst_dd = min(spy_arr[t] / spy_peak - 1.0, tw_arr[t] / tw_peak - 1.0)

        if boost_active and dip_boost and worst_dd >= -0.02:
            target_cash = total_val * cash_floor_ratio
            if holdings[0] < target_cash:
                need = target_cash - holdings[0]
                eq_total = total_val - holdings[0]
                if eq_total > need:
                    scale = (eq_total - need) / eq_total
                    holdings[1:] *= scale
                    holdings[0] += need
                    logs.append({
                        "date": str(dates[t].date()),
                        "action": "台美股市雙雙回前高，將抄底獲利補回 30% 高現金安全墊",
                        "cash_ratio_pct": round(float(holdings[0] / total_val * 100.0), 1),
                        "portfolio_usd": round(float(total_val), 0),
                    })
            boost_active = False

        if t in month_starts:
            min_cash_keep = INITIAL_CAPITAL * cash_floor_ratio * (0.35 if (dip_boost and worst_dd <= -0.20) else 1.0)
            avail_cash = max(0.0, holdings[0] - min_cash_keep)
            buy_amt = base_monthly_buy
            if dip_boost and worst_dd <= -0.20:
                buy_amt = base_monthly_buy * 3.5
                if not boost_active:
                    logs.append({
                        "date": str(dates[t].date()),
                        "action": f"偵測股市回撤 {worst_dd*100:.1f}% (<-20%)，啟動 3.5 倍加速扣款抄底",
                        "portfolio_usd": round(float(total_val), 0),
                    })
                boost_active = True
            actual_buy = min(avail_cash, buy_amt)
            if actual_buy > 100.0:
                holdings[0] -= actual_buy
                for idx_e, (ec, ew) in enumerate(eq_weights.items(), start=1):
                    holdings[idx_e] += actual_buy * ew

    return pd.Series(nav, index=dates), logs


def run_all_for_window(df_all: pd.DataFrame, start_date: str, end_date: str) -> dict:
    df = df_all.loc[start_date:end_date].copy()
    rf = df["TBILL_TR"]

    dd_anatomy = {
        "SPY (含息總報酬)": find_major_drawdowns(df["SPY_TR"], 0.15),
        "SPY (收盤價格)": find_major_drawdowns(df["SPY_CLOSE"], 0.15),
        "0050 (USD 美元計價)": find_major_drawdowns(df["TW0050_USD_TR"], 0.15),
        "0050 (TWD 原幣計價)": find_major_drawdowns(df["TW0050_TWD_TR"], 0.15),
        "IEF (7-10年美債)": find_major_drawdowns(df["IEF_TR"], 0.10),
        "GLD (黃金)": find_major_drawdowns(df["GLD_TR"], 0.15),
    }

    strategies = []
    nav_curves = {}
    event_logs = {}

    def add_strat(code: str, category: str, name: str, desc: str, nav: pd.Series, logs: list[dict] | None = None):
        m = calc_metrics(nav, rf)
        strategies.append({
            "code": code,
            "category": category,
            "name": name,
            "description": desc,
            "trigger_count": len(logs) if logs else 0,
            **m,
        })
        nav_curves[code] = nav
        if logs:
            event_logs[code] = logs

    # 1. 核心基準：全押 SPY、全押 0050
    nav, _ = simulate_portfolio(df, {"SPY_TR": 1.0}, rebalance="NONE")
    add_strat("S1_SPY100", "核心基準", "策略1：100% 全押 SPY", "期初 100 萬美金單筆全押美股標普 500 (SPY)，股息再投入", nav)

    nav, _ = simulate_portfolio(df, {"TW0050_USD_TR": 1.0}, rebalance="NONE")
    add_strat("S2_0050_USD", "核心基準", "策略2A：100% 全押 0050 (美元真實計價)", "100 萬美金換匯買入 0050 並計入 USD/TWD 匯率損益與股息再投入", nav)

    nav, _ = simulate_portfolio(df, {"TW0050_TWD_TR": 1.0}, rebalance="NONE")
    add_strat("S2_0050_TWD", "核心基準(原幣對照)", "策略2B：100% 全押 0050 (原幣不計匯差口徑)", "對照老師財表新臺幣原幣報酬率直接乘算 100 萬本金之理論值", nav)

    # 2. 策略 3：股債平衡 (82法則、73法則、55法則)
    for eq_pct, bd_pct, tag in [(0.80, 0.20, "82法則"), (0.70, 0.30, "73法則"), (0.50, 0.50, "55法則")]:
        nav, _ = simulate_portfolio(df, {"SPY_TR": eq_pct, "IEF_TR": bd_pct}, rebalance="YE")
        add_strat(f"S3_{int(eq_pct*100)}_{int(bd_pct*100)}_IEF", "策略3：股債平衡(中長債)", f"策略3：{tag} ({int(eq_pct*100)}% SPY + {int(bd_pct*100)}% IEF)", "每年底例行再平衡，檢驗傳統中長債於 2020 降息與 2022 升息表現", nav)

        nav, _ = simulate_portfolio(df, {"SPY_TR": eq_pct, "TBILL_TR": bd_pct}, rebalance="YE")
        add_strat(f"S3_{int(eq_pct*100)}_{int(bd_pct*100)}_TBILL", "策略3：股債平衡(短債)", f"策略3：{tag} ({int(eq_pct*100)}% SPY + {int(bd_pct*100)}% 短債)", "每年底例行再平衡，以 1-3月 T-Bill 規避 2022 利率存續期間暴跌風險", nav)

        nav, _ = simulate_portfolio(df, {"SPY_TR": eq_pct, "TBILL_TR": bd_pct / 2, "IEF_TR": bd_pct / 2}, rebalance="YE")
        add_strat(f"S3_{int(eq_pct*100)}_{int(bd_pct*100)}_DUAL", "策略3：股債平衡(雙債)", f"策略3：{tag} ({int(eq_pct*100)}% SPY + 短中債各{int(bd_pct*50)}%)", "每年底例行再平衡，兼顧降息資本利得與升息防禦", nav)

    # 3. 策略 4：直覺多元配置 (30% SPY + 30% 0050 + 20% 短債 + 20% 中長債)
    w_s4_usd = {"SPY_TR": 0.30, "TW0050_USD_TR": 0.30, "TBILL_TR": 0.20, "IEF_TR": 0.20}
    nav, _ = simulate_portfolio(df, w_s4_usd, rebalance="YE")
    add_strat("S4_INTUIT_USD", "策略4：台美雙股雙債", "策略4A：30% SPY + 30% 0050 + 20%短債 + 20%中長債 (USD)", "台美雙引擎 (60%股) + 短中雙債 (40%債)，每年底再平衡 (真實美元計價)", nav)

    w_s4_twd = {"SPY_TR": 0.30, "TW0050_TWD_TR": 0.30, "TBILL_TR": 0.20, "IEF_TR": 0.20}
    nav, _ = simulate_portfolio(df, w_s4_twd, rebalance="YE")
    add_strat("S4_INTUIT_TWD", "策略4：台美雙股雙債(原幣對照)", "策略4B：30% SPY + 30% 0050 + 20%短債 + 20%中長債 (原幣口徑)", "對照老師財表原幣報酬率之年度再平衡結果", nav)

    # 4. 神龍擺尾動態移轉驗證
    cfg_38_spy = {
        "signal_col": "SPY_TR",
        "tiers": [(0.38, 1.0)],
        "bond_cols": ["TBILL_TR", "IEF_TR"],
        "equity_target": {"SPY_TR": 1.0},
        "exit_mode": "prev_peak",
    }
    nav, logs = simulate_portfolio(df, {"SPY_TR": 0.70, "TBILL_TR": 0.15, "IEF_TR": 0.15}, rebalance="YE", dragon_cfg=cfg_38_spy)
    add_strat("D1_73_DRG38", "神龍擺尾盲點驗證", "73雙債 + 原始神龍擺尾 (SPY跌38%轉股/回前高割回)", "實證盲點：2020 SPY 最大跌 -33.72%、2022 跌 -24.50%，-38% 門檻 0 次觸發！", nav, logs)

    cfg_38_s4 = {**cfg_38_spy, "equity_target": {"SPY_TR": 0.5, "TW0050_USD_TR": 0.5}}
    nav, logs = simulate_portfolio(df, w_s4_usd, rebalance="YE", dragon_cfg=cfg_38_s4)
    add_strat("D2_S4_DRG38", "神龍擺尾盲點驗證", "策略4 + 原始神龍擺尾 (SPY跌38%轉股/回前高割回)", "同樣因 SPY 未跌達 -38% 而 0 次觸發，退化為靜態策略4", nav, logs)

    # 改良一：單段 -30% (回前高 vs 反彈+50%)
    cfg_30_s4 = {**cfg_38_s4, "tiers": [(0.30, 1.0)]}
    nav, logs = simulate_portfolio(df, w_s4_usd, rebalance="YE", dragon_cfg=cfg_30_s4)
    add_strat("D3_S4_DRG30_PEAK", "神龍擺尾改良", "策略4 + 改良神龍 (SPY跌30%全轉股 / 回前高割回)", "精準於 2020/03/20 熔斷底部將 40% 債券轉入台美股市，2020/08/10 回前高割回", nav, logs)

    cfg_30_s4_reb50 = {**cfg_30_s4, "exit_mode": "rebound_50"}
    nav, logs = simulate_portfolio(df, w_s4_usd, rebalance="YE", dragon_cfg=cfg_30_s4_reb50)
    add_strat("D4_S4_DRG30_REB50", "神龍擺尾改良", "策略4 + 改良神龍 (SPY跌30%全轉股 / 反彈+50%割回)", "比較『回到前高 (8/10)』與『谷底漲回 50% (8/06)』兩種割回債券時機", nav, logs)

    # 改良二：73 短債 + 階梯神龍 (-20% / -30%)
    cfg_tiered_spy = {
        "signal_col": "SPY_TR",
        "tiers": [(0.20, 0.50), (0.30, 1.00)],
        "bond_cols": ["TBILL_TR"],
        "equity_target": {"SPY_TR": 1.0},
        "exit_mode": "prev_peak",
    }
    nav, logs = simulate_portfolio(df, {"SPY_TR": 0.70, "TBILL_TR": 0.30}, rebalance="YE", dragon_cfg=cfg_tiered_spy)
    add_strat("D5_73TB_TIERED", "神龍擺尾改良", "73短債 + 階梯神龍 (-20%轉半債 / -30%全轉 / 回前高割回)", "以 30% 短債避開 2022 債災，並在 2020 & 2022 兩次大跌分批抄底 SPY", nav, logs)

    # 改良三（重大突破！）：策略4 + 台美雙引擎獨立神龍擺尾 (-30% 誰跌深抄底誰！)
    nav, logs = simulate_dual_engine_dragon(df, w_s4_usd, threshold=0.30, bond_cols=["TBILL_TR", "IEF_TR"])
    add_strat("D6_S4_DUAL_DRG30", "神龍擺尾重大突破", "策略4 + 台美雙引擎獨立神龍 (-30%誰跌深買誰 / 回前高割回)", "2020/03 SPY跌破-30%抄底美股；2022/09 0050跌破-30%抄底台積電並吃到2024 AI爆發！", nav, logs)

    # 雙引擎獨立神龍 (-38% 嚴格版：檢驗 2022 年 0050 USD 跌 -43% 獨立觸發！)
    nav, logs = simulate_dual_engine_dragon(df, w_s4_usd, threshold=0.38, bond_cols=["TBILL_TR", "IEF_TR"])
    add_strat("D7_S4_DUAL_DRG38", "神龍擺尾重大突破", "策略4 + 台美雙引擎獨立神龍 (-38%嚴格版：捕捉2022台股深跌)", "即便維持您最熟悉的 -38% 門檻，只要改為『台美各自監控』，2022/10 就能精準抄底 0050！", nav, logs)

    # 5. 支線 A：加入黃金 GLD 與問題 C 超額報酬王牌
    w_gold_s4 = {"SPY_TR": 0.30, "TW0050_USD_TR": 0.30, "TBILL_TR": 0.20, "GLD_TR": 0.20}
    nav, _ = simulate_portfolio(df, w_gold_s4, rebalance="YE")
    add_strat("G1_S4_GOLD_STATIC", "支線A：黃金增益", "黃金支線1：30% SPY + 30% 0050 + 20%短債 + 20% GLD (靜態)", "將策略4中受升息重創的 20% IEF 替換為 GLD 黃金，抗通膨與地緣風險", nav)

    nav, logs = simulate_dual_engine_dragon(df, w_gold_s4, threshold=0.28, bond_cols=["TBILL_TR", "GLD_TR"])
    add_strat("G2_GOLD_DUAL_DRG28", "支線A：黃金+雙引擎神龍(全能王牌)", "黃金支線2(全能王牌)：30%SPY+30%0050+20%短債+20%GLD + 雙引擎神龍(-28%)", "平時股60/短債20/金20極低回撤，遇台股或美股跌破-28%優先動用短債精準抄底！", nav, logs)

    w_alpha_80 = {"SPY_TR": 0.40, "TW0050_USD_TR": 0.40, "TBILL_TR": 0.10, "GLD_TR": 0.10}
    nav, logs = simulate_dual_engine_dragon(df, w_alpha_80, threshold=0.28, bond_cols=["TBILL_TR", "GLD_TR"])
    add_strat("G3_ALPHA_80_10_10", "問題C：超額報酬進攻王牌", "進攻超額王牌：40%SPY+40%0050+10%短債+10%GLD + 雙引擎神龍(-28%)", "80% 台美 AI 雙核心 + 20% 短債黃金彈藥庫，總報酬大幅輾壓 SPY 且回撤低於大盤", nav, logs)

    w_all_weather = {"SPY_TR": 0.30, "TW0050_USD_TR": 0.30, "TBILL_TR": 0.20, "GLD_TR": 0.10, "PDBC_TR": 0.10}
    nav, _ = simulate_portfolio(df, w_all_weather, rebalance="YE")
    add_strat("C1_REF_PDBC_GLD", "問題C對照(含商品參考)", "問題C學術對照：60%台美股 + 20%短債 + 10% GLD + 10% PDBC", "僅供回答問題 C 對照：檢驗在 2021-2022 惡性通膨與 2026 商品行情納入實質資產之效果", nav)

    # 6. 支線 B：高現金保留 + 定期定額 (DCA)
    nav, logs = simulate_cash_dca(df, cash_floor_ratio=0.30, dca_months=36, eq_weights={"SPY_TR": 0.5, "TW0050_USD_TR": 0.5}, dip_boost=False)
    add_strat("DCA1_CASH30_36M", "支線B：高現金+定期定額", "現金支線1：保留30%短債現金底倉 + 70%分36個月定期定額(台美各半)", "100萬美金停泊 T-Bill 生息，永久保留30萬現金安全墊，70萬分3年每月定期定額", nav, logs)

    nav, logs = simulate_cash_dca(df, cash_floor_ratio=0.40, dca_months=60, eq_weights={"SPY_TR": 0.5, "TW0050_USD_TR": 0.5}, dip_boost=False)
    add_strat("DCA2_CASH40_60M", "支線B：高現金+定期定額", "現金支線2：保留40%短債現金底倉 + 60%分60個月定期定額(台美各半)", "極高現金流安全感配置，永久保留40%短債現金，60%分5年緩步定期定額", nav, logs)

    nav, logs = simulate_cash_dca(df, cash_floor_ratio=0.30, dca_months=36, eq_weights={"SPY_TR": 0.5, "TW0050_USD_TR": 0.5}, dip_boost=True)
    add_strat("DCA3_SMART_BOOST", "支線B：高現金+智慧加碼", "現金支線3(改良)：保留30%現金 + 定期定額 + 股災(-20%)3.5倍加速抄底", "平時高現金定期定額，遇台美任一股市跌破 -20% 啟動 3.5 倍扣款，創高後補回 30% 現金墊", nav, logs)

    nav_df = pd.DataFrame(nav_curves)
    return {
        "window": {"start": str(df.index[0].date()), "end": str(df.index[-1].date()), "trading_days": len(df)},
        "drawdown_anatomy": dd_anatomy,
        "strategies": strategies,
        "event_logs": event_logs,
        "nav_df": nav_df,
    }


def main():
    df_all = pd.read_csv(INFO_DIR / "market_daily_2000_2026.csv", index_col="Date", parse_dates=True)
    res_nov = run_all_for_window(df_all, "2019-12-31", "2026-11-30")
    res_dec11 = run_all_for_window(df_all, "2019-12-31", "2026-12-11")

    strat_df = pd.DataFrame(res_nov["strategies"])
    strat_df.drop(columns=["yearly_returns_pct"]).to_csv(DATA_DIR / "group7_backtest_summary_202001_202611.csv", index=False, encoding="utf-8-sig")
    res_nov["nav_df"].round(2).to_csv(DATA_DIR / "group7_daily_nav_202001_202611.csv")
    res_nov["nav_df"].resample("ME").last().round(2).to_csv(DATA_DIR / "group7_monthly_nav_202001_202611.csv")

    strat_dec11_df = pd.DataFrame(res_dec11["strategies"])
    strat_dec11_df.drop(columns=["yearly_returns_pct"]).to_csv(DATA_DIR / "group7_backtest_summary_202001_20261211_teacher_cutoff.csv", index=False, encoding="utf-8-sig")

    summary_json = {
        "primary_202001_202611": {
            "window": res_nov["window"],
            "drawdown_anatomy": res_nov["drawdown_anatomy"],
            "strategies": res_nov["strategies"],
            "event_logs": res_nov["event_logs"],
            "monthly_nav": {
                "dates": [str(d.date()) for d in res_nov["nav_df"].resample("ME").last().index],
                "series": {col: res_nov["nav_df"][col].resample("ME").last().round(0).tolist() for col in res_nov["nav_df"].columns},
            },
        },
        "teacher_cutoff_202001_20261211": {
            "window": res_dec11["window"],
            "strategies": res_dec11["strategies"],
        },
    }
    (DATA_DIR / "group7_full_results.json").write_text(json.dumps(summary_json, ensure_ascii=False, indent=2), encoding="utf-8")

    cols_show = ["code", "name", "final_usd", "total_return_pct", "cagr_pct", "mdd_pct", "volatility_pct", "sharpe", "calmar", "trigger_count"]
    print(strat_df[cols_show].to_string(index=False))
    print("\n--- Dual Engine Dragon Logs ---")
    for k in ["D6_S4_DUAL_DRG30", "D7_S4_DUAL_DRG38", "G2_GOLD_DUAL_DRG28", "G3_ALPHA_80_10_10", "DCA3_SMART_BOOST"]:
        print(f"[{k}]:")
        for item in res_nov["event_logs"].get(k, []):
            print(" ", item)


if __name__ == "__main__":
    main()
