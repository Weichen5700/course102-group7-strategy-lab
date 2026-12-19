import json
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parents[2]
GOOGLE_DIR = BASE_DIR / "Google"
DATA_DIR = GOOGLE_DIR / "data"
CHART_DIR = GOOGLE_DIR / "reports" / "charts"
ARTIFACT_DIR = Path(r"C:\Users\weichen\.gemini\antigravity\brain\08524c24-7b96-4c24-a449-7aaac53bd1cf")

CHART_DIR.mkdir(parents=True, exist_ok=True)


def build_nav_chart(data: dict) -> str:
    mnav = data["primary_202001_202611"]["monthly_nav"]
    dates = mnav["dates"]
    series = mnav["series"]
    n = len(dates)

    W, H = 980, 520
    pad_l, pad_r, pad_t, pad_b = 85, 215, 65, 60
    pw = W - pad_l - pad_r
    ph = H - pad_t - pad_b

    selected = [
        ("S2_0050_USD", "策略2A：全押 0050 (USD) $448萬", "#dc2626", "2.2", "5,3"),
        ("G3_ALPHA_80_10_10", "進攻王牌：股80/短債10/金10+雙神龍 $334萬", "#7c3aed", "2.8", ""),
        ("G2_GOLD_DUAL_DRG28", "全能王牌：股60/短債20/金20+雙神龍 $323萬", "#d97706", "3.4", ""),
        ("D6_S4_DUAL_DRG30", "策略4+雙引擎神龍(-30%) $270萬", "#059669", "2.5", ""),
        ("DCA3_SMART_BOOST", "現金支線3：30%現金+DCA+逢跌加碼 $255萬", "#0891b2", "2.2", "6,3"),
        ("S1_SPY100", "策略1：全押 SPY $250萬", "#2563eb", "2.4", ""),
        ("S4_INTUIT_USD", "策略4靜態(或-38%未觸發) $226萬", "#64748b", "2.0", "4,4"),
        ("S3_70_30_IEF", "策略3：73法則(SPY+IEF) $193萬", "#94a3b8", "1.8", "2,3"),
    ]

    max_y = 4_800_000.0
    min_y = 600_000.0

    def x_pos(i: int) -> float:
        return pad_l + (i / (n - 1)) * pw

    def y_pos(val: float) -> float:
        clamped = max(min_y, min(max_y, val))
        return pad_t + ph - ((clamped - min_y) / (max_y - min_y)) * ph

    svg = [
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" width="{W}" height="{H}" style="background:#ffffff;font-family:\'Microsoft JhengHei\',\'PingFang TC\',sans-serif;">',
        f'<rect x="0" y="0" width="{W}" height="{H}" fill="#f8fafc" rx="12"/>',
        f'<text x="{pad_l}" y="32" font-size="18" font-weight="bold" fill="#0f172a">第七組（2020/01–2026/11）：100 萬美金各策略資產淨值成長曲線（USD）</text>',
        f'<text x="{pad_l}" y="52" font-size="12" fill="#475569">涵蓋 2020 新冠熔斷、2022 俄烏戰爭與暴力升息股債雙殺、2023–2026 關稅戰與 AI 狂潮</text>',
    ]

    # Y gridlines
    for yv in [1_000_000, 1_500_000, 2_000_000, 2_500_000, 3_000_000, 3_500_000, 4_000_000, 4_500_000]:
        yp = y_pos(yv)
        stroke = "#94a3b8" if yv == 1_000_000 else "#e2e8f0"
        sw = "1.5" if yv == 1_000_000 else "1"
        svg.append(f'<line x1="{pad_l}" y1="{yp:.1f}" x2="{pad_l+pw}" y2="{yp:.1f}" stroke="{stroke}" stroke-width="{sw}"/>')
        svg.append(f'<text x="{pad_l-10}" y="{yp+4:.1f}" font-size="11" fill="#475569" text-anchor="end">${yv/1e4:.0f}萬</text>')

    # Event highlight bands
    events_band = [
        ("2020-02", "2020-04", "#fee2e2", "新冠熔斷"),
        ("2022-01", "2022-10", "#fef3c7", "俄烏/升息雙殺"),
        ("2025-02", "2025-05", "#e0e7ff", "關稅戰震盪"),
    ]
    ym_list = [d[:7] for d in dates]
    for s_ym, e_ym, color, label in events_band:
        if s_ym in ym_list and e_ym in ym_list:
            x1 = x_pos(ym_list.index(s_ym))
            x2 = x_pos(ym_list.index(e_ym))
            svg.append(f'<rect x="{x1:.1f}" y="{pad_t}" width="{max(6.0, x2-x1):.1f}" height="{ph}" fill="{color}" opacity="0.45"/>')
            svg.append(f'<text x="{(x1+x2)/2:.1f}" y="{pad_t+14}" font-size="10" fill="#64748b" text-anchor="middle">{label}</text>')

    # X ticks (yearly)
    for i, d in enumerate(dates):
        if d[5:7] == "01" or i == n - 1:
            xp = x_pos(i)
            lbl = d[:7]
            svg.append(f'<line x1="{xp:.1f}" y1="{pad_t+ph}" x2="{xp:.1f}" y2="{pad_t+ph+5}" stroke="#94a3b8"/>')
            svg.append(f'<text x="{xp:.1f}" y="{pad_t+ph+20}" font-size="11" fill="#475569" text-anchor="middle">{lbl}</text>')

    # Lines
    legend_y = pad_t + 18
    for idx_s, (code, label, color, width, dash) in enumerate(selected):
        vals = [1_000_000] + series[code]
        pts = []
        for i, v in enumerate(vals):
            xp = pad_l + (i / (len(vals) - 1)) * pw
            yp = y_pos(v)
            pts.append(f"{xp:.1f},{yp:.1f}")
        dash_attr = f' stroke-dasharray="{dash}"' if dash else ""
        svg.append(f'<polyline fill="none" stroke="{color}" stroke-width="{width}"{dash_attr} points="{" ".join(pts)}"/>')

        end_y = y_pos(vals[-1])
        svg.append(f'<circle cx="{pad_l+pw:.1f}" cy="{end_y:.1f}" r="3.5" fill="{color}"/>')

        ly = legend_y + idx_s * 46
        svg.append(f'<line x1="{pad_l+pw+12}" y1="{ly}" x2="{pad_l+pw+32}" y2="{ly}" stroke="{color}" stroke-width="{width}"{dash_attr}/>')
        parts = label.split(" ")
        title_p = " ".join(parts[:-1])
        val_p = parts[-1]
        svg.append(f'<text x="{pad_l+pw+37}" y="{ly-2}" font-size="11" font-weight="bold" fill="#1e293b">{title_p}</text>')
        svg.append(f'<text x="{pad_l+pw+37}" y="{ly+13}" font-size="11" fill="{color}" font-weight="bold">期末：{val_p}</text>')

    svg.append("</svg>")
    return "\n".join(svg)


def build_risk_return_scatter(data: dict) -> str:
    strats = {s["code"]: s for s in data["primary_202001_202611"]["strategies"]}
    W, H = 920, 480
    pad_l, pad_r, pad_t, pad_b = 80, 50, 65, 65
    pw = W - pad_l - pad_r
    ph = H - pad_t - pad_b

    # X-axis: abs(MDD) from 14% to 46% (left = lower risk / better, right = higher drawdown)
    min_x, max_x = 14.0, 46.0
    # Y-axis: CAGR from 6% to 26%
    min_y, max_y = 6.0, 26.0

    def x_pos(mdd_abs: float) -> float:
        return pad_l + ((mdd_abs - min_x) / (max_x - min_x)) * pw

    def y_pos(cagr: float) -> float:
        return pad_t + ph - ((cagr - min_y) / (max_y - min_y)) * ph

    svg = [
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" width="{W}" height="{H}" style="background:#ffffff;font-family:\'Microsoft JhengHei\',\'PingFang TC\',sans-serif;">',
        f'<rect x="0" y="0" width="{W}" height="{H}" fill="#f8fafc" rx="12"/>',
        f'<text x="{pad_l}" y="32" font-size="18" font-weight="bold" fill="#0f172a">風險報酬效率比較圖：年均複合成長率 (CAGR) vs 最大回撤 (MDD)</text>',
        f'<text x="{pad_l}" y="52" font-size="12" fill="#475569">越靠「左上方」代表獲利越高且股災跌幅越淺（左上綠色區塊為超越純 SPY 且回撤更低之雙贏象限）</text>',
    ]

    # Sweet-spot quadrant relative to SPY (CAGR > 14.20%, |MDD| < 33.72%)
    spy = strats["S1_SPY100"]
    sx = x_pos(abs(spy["mdd_pct"]))
    sy = y_pos(spy["cagr_pct"])
    svg.append(f'<rect x="{pad_l}" y="{pad_t}" width="{sx-pad_l:.1f}" height="{sy-pad_t:.1f}" fill="#dcfce7" opacity="0.55"/>')
    svg.append(f'<text x="{pad_l+12}" y="{pad_t+20}" font-size="12" font-weight="bold" fill="#15803d">★ 雙贏超額報酬象限（報酬勝 SPY 且回撤更淺）</text>')

    for xv in range(15, 46, 5):
        xp = x_pos(xv)
        svg.append(f'<line x1="{xp:.1f}" y1="{pad_t}" x2="{xp:.1f}" y2="{pad_t+ph}" stroke="#e2e8f0"/>')
        svg.append(f'<text x="{xp:.1f}" y="{pad_t+ph+20}" font-size="11" fill="#475569" text-anchor="middle">-{xv}%</text>')
    svg.append(f'<text x="{pad_l+pw/2:.1f}" y="{H-15}" font-size="12" font-weight="bold" fill="#334155" text-anchor="middle">最大回撤 MDD（越靠左代表股災抗跌力越強）</text>')

    for yv in range(6, 27, 4):
        yp = y_pos(yv)
        svg.append(f'<line x1="{pad_l}" y1="{yp:.1f}" x2="{pad_l+pw}" y2="{yp:.1f}" stroke="#e2e8f0"/>')
        svg.append(f'<text x="{pad_l-10}" y="{yp+4:.1f}" font-size="11" fill="#475569" text-anchor="end">{yv}%</text>')
    svg.append(f'<text x="22" y="{pad_t+ph/2:.1f}" font-size="12" font-weight="bold" fill="#334155" text-anchor="middle" transform="rotate(-90 22 {pad_t+ph/2:.1f})">年化報酬率 CAGR (%)</text>')

    # SPY crosshair
    svg.append(f'<line x1="{sx:.1f}" y1="{pad_t}" x2="{sx:.1f}" y2="{pad_t+ph}" stroke="#2563eb" stroke-dasharray="4,4" opacity="0.5"/>')
    svg.append(f'<line x1="{pad_l}" y1="{sy:.1f}" x2="{pad_l+pw}" y2="{sy:.1f}" stroke="#2563eb" stroke-dasharray="4,4" opacity="0.5"/>')

    points = [
        ("S1_SPY100", "100% SPY", "#2563eb", 7, 8, 4),
        ("S2_0050_USD", "100% 0050 (USD)", "#dc2626", 7, -105, 5),
        ("S3_50_50_IEF", "55法則(IEF)", "#94a3b8", 5.5, 8, 4),
        ("S3_50_50_TBILL", "55法則(短債)", "#64748b", 5.5, 8, 4),
        ("S3_70_30_IEF", "73法則(IEF)", "#94a3b8", 5.5, 8, 12),
        ("S3_70_30_TBILL", "73法則(短債)", "#475569", 5.5, 8, -5),
        ("S3_80_20_TBILL", "82法則(短債)", "#475569", 5.5, 8, 4),
        ("S4_INTUIT_USD", "策略4靜態(或-38%未觸發)", "#334155", 6.5, -135, 14),
        ("D3_S4_DRG30_PEAK", "策略4+神龍(-30%)", "#10b981", 7, -118, -8),
        ("D6_S4_DUAL_DRG30", "策略4+雙引擎神龍(-30%)", "#059669", 7, 10, 4),
        ("G1_S4_GOLD_STATIC", "黃金支線1(靜態)", "#eab308", 7, -102, -8),
        ("G2_GOLD_DUAL_DRG28", "★全能王牌(股60/短債20/金20+雙神龍)", "#d97706", 9, 12, 4),
        ("G3_ALPHA_80_10_10", "★進攻王牌(股80/短債10/金10+雙神龍)", "#7c3aed", 8.5, 12, -4),
        ("DCA1_CASH30_36M", "現金30%+DCA", "#06b6d4", 6, -90, 4),
        ("DCA3_SMART_BOOST", "現金30%+DCA+逢跌3.5倍", "#0891b2", 6.5, 10, 10),
    ]

    for code, lbl, color, r, dx, dy in points:
        s = strats[code]
        xp = x_pos(abs(s["mdd_pct"]))
        yp = y_pos(s["cagr_pct"])
        svg.append(f'<circle cx="{xp:.1f}" cy="{yp:.1f}" r="{r}" fill="{color}" stroke="#ffffff" stroke-width="1.8"/>')
        fw = "bold" if "★" in lbl or code in ("S1_SPY100", "S2_0050_USD") else "normal"
        svg.append(f'<text x="{xp+dx:.1f}" y="{yp+dy:.1f}" font-size="11" font-weight="{fw}" fill="#0f172a">{lbl}</text>')

    svg.append("</svg>")
    return "\n".join(svg)


def main():
    data = json.loads((DATA_DIR / "group7_full_results.json").read_text(encoding="utf-8"))
    nav_svg = build_nav_chart(data)
    scatter_svg = build_risk_return_scatter(data)

    f1 = CHART_DIR / "01_group7_nav_growth.svg"
    f2 = CHART_DIR / "02_group7_risk_return_scatter.svg"
    f1.write_text(nav_svg, encoding="utf-8")
    f2.write_text(scatter_svg, encoding="utf-8")

    # Copy to artifact dir for direct embedding in Artifact markdown
    (ARTIFACT_DIR / "01_group7_nav_growth.svg").write_text(nav_svg, encoding="utf-8")
    (ARTIFACT_DIR / "02_group7_risk_return_scatter.svg").write_text(scatter_svg, encoding="utf-8")
    print("Generated SVG charts successfully.")


if __name__ == "__main__":
    main()
