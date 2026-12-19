import json
import re
import urllib.request
from pathlib import Path
import numpy as np
import pandas as pd

BASE_DIR = Path(__file__).resolve().parents[2]
INFO_DIR = BASE_DIR / "Info"
GOOGLE_DIR = BASE_DIR / "Google"
DATA_DIR = GOOGLE_DIR / "data"
RAW_CACHE_DIR = DATA_DIR / "raw_yahoo"
PREV_RAW_DIR = Path(r"C:\Users\weichen\Documents\Codex\20261213_美股投資分析\raw")

RAW_CACHE_DIR.mkdir(parents=True, exist_ok=True)


def fetch_yahoo(symbol: str, start_ts: int = 946080000, end_ts: int = 1798070400) -> pd.DataFrame:
    safe_name = symbol.replace("^", "IDX_").replace("=", "_")
    cache_file = RAW_CACHE_DIR / f"{safe_name}.json"
    if not cache_file.exists():
        url = (
            f"https://query1.finance.yahoo.com/v8/finance/chart/{urllib.parse.quote(symbol)}"
            f"?period1={start_ts}&period2={end_ts}&interval=1d&events=div,splits"
        )
        req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
        with urllib.request.urlopen(req, timeout=20) as resp:
            raw_bytes = resp.read()
        cache_file.write_bytes(raw_bytes)
    payload = json.loads(cache_file.read_text(encoding="utf-8"))
    res = payload["chart"]["result"][0]
    idx = pd.to_datetime(res["timestamp"], unit="s").normalize()
    quote = res["indicators"]["quote"][0]
    adj = res["indicators"].get("adjclose", [{}])[0].get("adjclose", quote["close"])
    df = pd.DataFrame({"close": quote["close"], "adjclose": adj}, index=idx)
    df = df[~df.index.duplicated(keep="last")].sort_index()
    df = df.ffill().dropna()
    return df


def build_0050_verified() -> pd.DataFrame:
    """使用經驗證的 FinMind/TWSE 除權息與 2025-06-18 一拆四分割紀錄建立精確 0050 含息總報酬序列，並銜接至 2026-12"""
    fin_file = PREV_RAW_DIR / "fin.json"
    dvd_file = PREV_RAW_DIR / "dvd.json"
    twdiv_file = PREV_RAW_DIR / "twdiv.json"

    if fin_file.exists() and dvd_file.exists() and twdiv_file.exists():
        p = pd.DataFrame(json.loads(fin_file.read_text(encoding="utf-8"))["data"]).set_index("date")["close"]
        p.index = pd.to_datetime(p.index)
        p = p[~p.index.duplicated(keep="last")].sort_index()
        d = pd.Series(0.0, index=p.index)
        for row in json.loads(twdiv_file.read_text(encoding="utf-8"))["data"]:
            y, m, day = map(int, re.findall(r"\d+", row[2]))
            dt = f"{y + 1911:04d}-{m:02d}-{day:02d}"
            if dt in d.index:
                d.loc[dt] = float(row[5])
        ratio = pd.Series(1.0, index=p.index)
        if pd.Timestamp("2025-06-18") in ratio.index:
            ratio.loc["2025-06-18"] = 4.0
        tr = ((p + d) * ratio / p.shift()).fillna(1.0).cumprod()
        # Split-adjusted price return
        pr = (p * ratio / p.shift()).fillna(1.0).cumprod()
        df = pd.DataFrame({"close_raw": p, "adjclose": tr, "price_idx": pr})
        # Extend beyond 2026-12-11 if yahoo has newer rows
        yf_0050 = fetch_yahoo("0050.TW")
        newer = yf_0050[yf_0050.index > df.index[-1]]
        if len(newer) > 0:
            last_date = df.index[-1]
            if last_date in yf_0050.index:
                scale_tr = df.loc[last_date, "adjclose"] / yf_0050.loc[last_date, "adjclose"]
                scale_pr = df.loc[last_date, "price_idx"] / yf_0050.loc[last_date, "close"]
                ext = pd.DataFrame({
                    "close_raw": newer["close"],
                    "adjclose": newer["adjclose"] * scale_tr,
                    "price_idx": newer["close"] * scale_pr,
                })
                df = pd.concat([df, ext])
        return df
    else:
        yf_0050 = fetch_yahoo("0050.TW")
        return pd.DataFrame({
            "close_raw": yf_0050["close"],
            "adjclose": yf_0050["adjclose"],
            "price_idx": yf_0050["close"],
        })


def annual_returns(series: pd.Series, end_cutoff: str | None = None) -> pd.Series:
    s = series.dropna()
    if end_cutoff:
        s = s.loc[:end_cutoff]
    ye = s.resample("YE").last()
    ret = ye.pct_change() * 100.0
    # If first year starts at beginning of that year (e.g., 2000-01-03), check if pre-2000 exists
    first_yr = ye.index[0].year
    prev_rows = s[s.index.year < first_yr]
    if len(prev_rows) == 0:
        # Partial or first year from first trading day
        first_day_in_yr = s[s.index.year == first_yr].index[0]
        if first_day_in_yr.month == 1 and first_day_in_yr.day <= 5:
            ret.iloc[0] = (ye.iloc[0] / s.loc[first_day_in_yr] - 1.0) * 100.0
    ret.index = ret.index.year
    return ret


def main():
    symbols = [
        "SPY", "BIL", "SGOV", "SHV", "IEF", "VFITX", "VFISX",
        "PDBC", "DBC", "GSG", "GLD", "GC=F", "^TWII", "^IRX", "USDTWD=X",
        "QQQ", "TLT", "SHY"
    ]
    fetched = {}
    for sym in symbols:
        try:
            fetched[sym] = fetch_yahoo(sym)
            print(f"Fetched {sym:10s}: {fetched[sym].index[0].date()} -> {fetched[sym].index[-1].date()} ({len(fetched[sym])} rows)")
        except Exception as e:
            print(f"WARN: Failed {sym}: {e}")

    tw0050 = build_0050_verified()
    print(f"Built 0050      : {tw0050.index[0].date()} -> {tw0050.index[-1].date()} ({len(tw0050)} rows)")

    teacher = pd.read_csv(INFO_DIR / "teacher_annual_returns_2000_2026.csv").set_index("Year")

    # Check 2026 YTD across all dates in 2026 to discover exact cutoff date of teacher's table!
    print("\n=== Scanning 2026 YTD dates to identify teacher table cutoff date ===")
    spy_2025_end = fetched["SPY"].loc[:"2025-12-31", "adjclose"].iloc[-1]
    spy_2026 = (fetched["SPY"].loc["2026-01-01":, "adjclose"] / spy_2025_end - 1.0) * 100.0
    gld_2025_end = fetched["GLD"].loc[:"2025-12-31", "adjclose"].iloc[-1]
    gld_2026 = (fetched["GLD"].loc["2026-01-01":, "adjclose"] / gld_2025_end - 1.0) * 100.0
    pdbc_2025_end = fetched["PDBC"].loc[:"2025-12-31", "adjclose"].iloc[-1]
    pdbc_2026 = (fetched["PDBC"].loc["2026-01-01":, "adjclose"] / pdbc_2025_end - 1.0) * 100.0
    ief_2025_end = fetched["IEF"].loc[:"2025-12-31", "adjclose"].iloc[-1]
    ief_2026 = (fetched["IEF"].loc["2026-01-01":, "adjclose"] / ief_2025_end - 1.0) * 100.0
    bil_2025_end = fetched["BIL"].loc[:"2025-12-31", "adjclose"].iloc[-1]
    bil_2026 = (fetched["BIL"].loc["2026-01-01":, "adjclose"] / bil_2025_end - 1.0) * 100.0
    tw_2025_end = tw0050.loc[:"2025-12-31", "adjclose"].iloc[-1]
    tw_2026 = (tw0050.loc["2026-01-01":, "adjclose"] / tw_2025_end - 1.0) * 100.0

    ytd_df = pd.DataFrame({
        "SPY": spy_2026,
        "0050": tw_2026,
        "BIL": bil_2026,
        "IEF": ief_2026,
        "PDBC": pdbc_2026,
        "GLD": gld_2026,
    }).ffill()

    target_2026 = pd.Series({
        "SPY": 4.23, "0050": 33.50, "BIL": 3.49, "IEF": -1.05, "PDBC": 32.07, "GLD": -14.01
    })
    diffs = (ytd_df - target_2026).abs()
    print("Closest SPY=4.23% dates in 2026:")
    print(ytd_df.loc[diffs["SPY"].nsmallest(8).index].round(2))
    print("\nMonth-end 2026 YTD returns (actual market):")
    print(ytd_df.resample("ME").last().round(2))
    print("\nLatest 2026 YTD returns:")
    print(ytd_df.tail(5).round(2))

    # Build annual comparison table (using 2026-11-30 as Nov 2026 cutoff AND latest date)
    ar_nov = pd.DataFrame({
        "SPY_act": annual_returns(fetched["SPY"]["adjclose"], "2026-11-30"),
        "SPY_price": annual_returns(fetched["SPY"]["close"], "2026-11-30"),
        "0050_TWD_act": annual_returns(tw0050["adjclose"], "2026-11-30"),
        "TWII_price": annual_returns(fetched["^TWII"]["close"], "2026-11-30"),
        "BIL_act": annual_returns(fetched["BIL"]["adjclose"], "2026-11-30"),
        "IEF_act": annual_returns(fetched["IEF"]["adjclose"], "2026-11-30"),
        "VFITX_act": annual_returns(fetched["VFITX"]["adjclose"], "2026-11-30"),
        "PDBC_act": annual_returns(fetched["PDBC"]["adjclose"], "2026-11-30"),
        "DBC_act": annual_returns(fetched["DBC"]["adjclose"], "2026-11-30"),
        "GLD_act": annual_returns(fetched["GLD"]["adjclose"], "2026-11-30"),
        "GCF_act": annual_returns(fetched["GC=F"]["adjclose"], "2026-11-30"),
    })

    # Also compute 0050 in USD (filter Yahoo Finance FX glitches outside [25, 40] or >5% 1-day spike)
    fx_raw = fetched["USDTWD=X"]["close"].copy()
    fx_raw[(fx_raw < 25.0) | (fx_raw > 40.0)] = np.nan
    fx_raw[fx_raw.pct_change().abs() > 0.05] = np.nan
    fx_clean = fx_raw.ffill().bfill()
    fx = fx_clean.reindex(tw0050.index).ffill().bfill()
    tw0050_usd = tw0050["adjclose"] / fx
    ar_nov["0050_USD_act"] = annual_returns(tw0050_usd, "2026-11-30")

    audit = teacher.join(ar_nov)
    audit.to_csv(DATA_DIR / "audit_annual_comparison.csv")

    print("\n=== Year-by-Year Audit Summary (2000-2026) ===")
    cols_pair = [
        ("SPY", "SPY_act"),
        ("0050", "0050_TWD_act"),
        ("TBill_1_3M", "BIL_act"),
        ("IEF", "IEF_act"),
        ("PDBC", "PDBC_act"),
        ("GLD", "GLD_act"),
    ]
    for yr, row in audit.iterrows():
        parts = []
        for t_col, a_col in cols_pair:
            tv = row[t_col]
            av = row[a_col]
            if pd.isna(av):
                parts.append(f"{t_col}:{tv:6.2f}(N/A)")
            else:
                diff = tv - av
                flag = "*" if abs(diff) > 0.5 else " "
                parts.append(f"{t_col}:{tv:6.2f}/{av:6.2f}{flag}")
        print(f"{yr}: " + " | ".join(parts))

    # Build unified daily Total Return table (1999-12-31 to 2026-12-18) on US trading calendar + aligned 0050
    us_idx = fetched["SPY"].loc["1999-12-31":].index
    daily = pd.DataFrame(index=us_idx)
    daily["SPY_TR"] = fetched["SPY"]["adjclose"].reindex(us_idx).ffill()
    daily["SPY_CLOSE"] = fetched["SPY"]["close"].reindex(us_idx).ffill()

    # 0050 TWD and USD aligned to US trading calendar (with pre-2003-06-30 backfilled by ^TWII for 2000-2003 reference)
    tw_tr_aligned = tw0050["adjclose"].reindex(us_idx.union(tw0050.index)).sort_index().ffill().reindex(us_idx)
    twii_aligned = fetched["^TWII"]["close"].reindex(us_idx.union(fetched["^TWII"].index)).sort_index().ffill().reindex(us_idx)
    first_0050 = tw0050.index[0]
    scale_tw = tw_tr_aligned.loc[us_idx[us_idx >= first_0050][0]] / twii_aligned.loc[us_idx[us_idx >= first_0050][0]]
    tw_full = tw_tr_aligned.copy()
    tw_full.loc[us_idx < first_0050] = twii_aligned.loc[us_idx < first_0050] * scale_tw
    daily["TW0050_TWD_TR"] = tw_full

    fx_aligned = fx_clean.reindex(us_idx.union(fx_clean.index)).sort_index().ffill().bfill().reindex(us_idx)
    daily["USDTWD"] = fx_aligned
    daily["TW0050_USD_TR"] = daily["TW0050_TWD_TR"] / daily["USDTWD"]

    # T-Bill 1-3M: BIL from 2007-05-30, backfilled with ^IRX daily accrual before 2007-05-30
    bil_s = fetched["BIL"]["adjclose"].reindex(us_idx)
    irx_daily_ret = (fetched["^IRX"]["close"].reindex(us_idx).ffill().bfill() / 100.0) / 252.0
    bil_ret = bil_s.pct_change()
    first_bil = fetched["BIL"].index[0]
    bil_ret.loc[us_idx <= first_bil] = irx_daily_ret.loc[us_idx <= first_bil]
    bil_ret.iloc[0] = 0.0
    daily["TBILL_TR"] = (1.0 + bil_ret).cumprod()

    # IEF: IEF from 2002-07-30, backfilled with VFITX
    ief_ret = fetched["IEF"]["adjclose"].reindex(us_idx).pct_change()
    vfitx_ret = fetched["VFITX"]["adjclose"].reindex(us_idx).pct_change()
    first_ief = fetched["IEF"].index[0]
    ief_ret.loc[us_idx <= first_ief] = vfitx_ret.loc[us_idx <= first_ief]
    ief_ret.iloc[0] = 0.0
    daily["IEF_TR"] = (1.0 + ief_ret.fillna(0.0)).cumprod()

    # PDBC: PDBC from 2014-11-07, backfilled with DBC from 2006-02-06
    pdbc_ret = fetched["PDBC"]["adjclose"].reindex(us_idx).pct_change()
    dbc_ret = fetched["DBC"]["adjclose"].reindex(us_idx).pct_change()
    first_pdbc = fetched["PDBC"].index[0]
    pdbc_ret.loc[us_idx <= first_pdbc] = dbc_ret.loc[us_idx <= first_pdbc]
    pdbc_ret.iloc[0] = 0.0
    daily["PDBC_TR"] = (1.0 + pdbc_ret.fillna(0.0)).cumprod()

    # GLD: GLD from 2004-11-18, backfilled with GC=F
    gld_ret = fetched["GLD"]["adjclose"].reindex(us_idx).pct_change()
    gcf_ret = fetched["GC=F"]["adjclose"].reindex(us_idx).ffill().pct_change()
    first_gld = fetched["GLD"].index[0]
    gld_ret.loc[us_idx <= first_gld] = gcf_ret.loc[us_idx <= first_gld]
    gld_ret.iloc[0] = 0.0
    daily["GLD_TR"] = (1.0 + gld_ret.fillna(0.0)).cumprod()

    # Extra reference assets (QQQ, SHY, TLT) for advanced comparison
    for extra in ["QQQ", "SHY", "TLT"]:
        if extra in fetched:
            er = fetched[extra]["adjclose"].reindex(us_idx).pct_change().fillna(0.0)
            er.iloc[0] = 0.0
            daily[f"{extra}_TR"] = (1.0 + er).cumprod()

    # Normalize all *_TR columns to 100.0 at 1999-12-31 (or first available)
    for col in daily.columns:
        if col.endswith("_TR"):
            first_valid = daily[col].first_valid_index()
            daily[col] = daily[col] / daily.loc[first_valid, col] * 100.0

    daily.index.name = "Date"
    daily.round(6).to_csv(INFO_DIR / "market_daily_2000_2026.csv")
    daily.resample("ME").last().round(6).to_csv(INFO_DIR / "market_monthly_2000_2026.csv")
    daily.round(6).to_csv(DATA_DIR / "market_daily_2000_2026.csv")
    print("\nSaved market_daily_2000_2026.csv and market_monthly_2000_2026.csv successfully.")


if __name__ == "__main__":
    main()
