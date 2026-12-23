// 102 課程 — 進階 2 獨立專區：人生階段實戰版（年輕衝刺 vs 年老守成 40% 短債）
// 完全獨立運作，不干擾「基本版」與「進階版」既有策略與數字。
(function () {
  'use strict';

  const DATA = window.COURSE102_DATA;
  const EXTRA = window.COURSE102_EXTRA || {};
  const FONT = '"Microsoft JhengHei", "PingFang TC", "Noto Sans TC", system-ui, sans-serif';

  const state = {
    scenarioId: 'g89_2015_2026', // 預設 2015–2026（涵蓋 SPLV/QQQ 實盤期 + 2020/2022/2026）
    initialCapital: 1000000,
    annualAdd: 150000, // 每年 15 萬美元 = 每月 12,500 定期定額
    goldPct: 8,        // 黃金比例：5% / 8% / 10%
    youngQqqPct: 15,   // 年輕版 QQQ 底倉：0% / 15% / 20%
    buyTarget: 'mix_qqq_spy', // 'mix_qqq_spy' | 'QQQ' | 'SPY'
    overheatBrake: true,      // SPY 當年漲 >= 20% 時新錢先留短債現金
    skipFastRebound: true,    // 快速反彈 >= +15% 時觀望不動
    splvSupport: true,        // SPLV 當年未跌滿 20% 時支援 10%
    seniorSafeSpy: true,      // 退休守成版抄底只買穩健美股 SPY（避開科技泡沫）
    chartMode: 'nav',         // 'nav' | 'dd'
    hiddenIds: new Set(),
    selectedId: 'life_young_dyn',
    hoverPlanId: null,
    hoverIndex: -1,
    results: []
  };

  let hitBounds = null;

  const $ = (id) => document.getElementById(id);
  const fmtUsd = (n) => '$' + Math.round(n).toLocaleString('en-US');
  const fmtWan = (n) => '$' + (n / 10000).toFixed(1) + '萬';
  const fmtPct = (n) => (n > 0 ? '+' : '') + Number(n).toFixed(2) + '%';

  function getSeries(key) {
    if (key === 'SHY') return EXTRA.SHY || DATA.series.TBILL;
    return DATA.series[key];
  }

  function calcXirr(cashflows) {
    if (cashflows.length < 2) return 0;
    const t0 = Date.parse(cashflows[0].date);
    const yrs = cashflows.map(c => (Date.parse(c.date) - t0) / (86400000 * 365.2425));
    let r = 0.1;
    for (let it = 0; it < 80; it++) {
      let f = 0, df = 0;
      for (let k = 0; k < cashflows.length; k++) {
        const denom = Math.pow(1 + r, yrs[k]);
        if (!Number.isFinite(denom) || denom === 0) return 0;
        f += cashflows[k].amt / denom;
        df += -yrs[k] * cashflows[k].amt / (denom * (1 + r));
      }
      if (Math.abs(f) < 1e-2) break;
      if (Math.abs(df) < 1e-9) break;
      const next = r - f / df;
      if (!Number.isFinite(next) || next <= -0.95 || next > 5) break;
      r = next;
    }
    return r * 100;
  }

  function buildPlans() {
    const g = state.goldPct;
    const yQqq = state.youngQqqPct;
    const ySplv = Math.max(0, 40 - g - yQqq); // 黃金 5~10% + QQQ + SPLV = 40%
    const oBond = Math.max(0, 40 - g);       // 年老守成：短債 + 黃金 = 40%

    return [
      {
        id: 'life_young_dyn',
        shortName: '年輕衝刺(動態)',
        name: `年輕衝刺版（股60/QQQ${yQqq}/SPLV${ySplv}/金${g} · 動態實戰）`,
        color: '#ea580c',
        dashed: false,
        kind: 'dynamic',
        bondKey: 'TBILL', // 過熱停泊短債現金
        weights: { SPY: 30, TW0050_USD: 30, QQQ: yQqq, SPLV: ySplv, GLD: g, TBILL: 0, SHY: 0 },
        summary: `平時定期定額 SPY 30%＋0050 30%＋QQQ ${yQqq}%＋SPLV ${ySplv}%＋黃金 ${g}%；SPY -38% 或 0050 -30% 時分 6 份階梯抄底`
      },
      {
        id: 'life_young_static',
        shortName: '年輕衝刺(靜態)',
        name: `年輕衝刺靜態對照（股60/QQQ${yQqq}/SPLV${ySplv}/金${g}）`,
        color: '#64748b',
        dashed: true,
        kind: 'static',
        bondKey: 'TBILL',
        weights: { SPY: 30, TW0050_USD: 30, QQQ: yQqq, SPLV: ySplv, GLD: g, TBILL: 0, SHY: 0 },
        summary: `同樣年輕比例，無過熱煞車、無股災抄底，僅每月定期定額＋每年底再平衡`
      },
      {
        id: 'life_senior_shy',
        shortName: '退休40%(SHY 1-3年)',
        name: `退休守成版（股60/SHY 1-3年短債${oBond}/黃金${g} · 動態）`,
        color: '#059669',
        dashed: false,
        kind: 'dynamic',
        isSenior: true,
        bondKey: 'SHY',
        weights: { SPY: 30, TW0050_USD: 30, QQQ: 0, SPLV: 0, GLD: g, TBILL: 0, SHY: oBond },
        summary: `防禦拉高至 40%（SHY 1-3 年公債 ${oBond}%＋黃金 ${g}%）；股災時先動短債再動黃金分批抄底${state.seniorSafeSpy ? '（穩健只買 SPY）' : ''}`
      },
      {
        id: 'life_senior_bil',
        shortName: '退休40%(BIL 1-3月)',
        name: `退休守成版（股60/BIL 1-3月短債${oBond}/黃金${g} · 動態）`,
        color: '#0891b2',
        dashed: true,
        kind: 'dynamic',
        isSenior: true,
        bondKey: 'TBILL',
        weights: { SPY: 30, TW0050_USD: 30, QQQ: 0, SPLV: 0, GLD: g, TBILL: oBond, SHY: 0 },
        summary: `防禦拉高至 40%（1-3 月國庫券 ${oBond}%＋黃金 ${g}%）；比較升息年 1-3 月短債 vs 1-3 年短債差異`
      },
      {
        id: 'life_bench_spy',
        shortName: '全押 SPY',
        name: '基準線：100% 全押 SPY（定期定額）',
        color: '#2563eb',
        dashed: false,
        kind: 'static',
        bondKey: 'TBILL',
        weights: { SPY: 100, TW0050_USD: 0, QQQ: 0, SPLV: 0, GLD: 0, TBILL: 0, SHY: 0 },
        summary: '初始本金與每月定期定額全數買進 SPY'
      },
      {
        id: 'life_bench_0050',
        shortName: '全押 0050',
        name: '基準線：100% 全押 0050 美元含匯差（定期定額）',
        color: '#dc2626',
        dashed: true,
        kind: 'static',
        bondKey: 'TBILL',
        weights: { SPY: 0, TW0050_USD: 100, QQQ: 0, SPLV: 0, GLD: 0, TBILL: 0, SHY: 0 },
        summary: '初始本金與每月定期定額全數買進 0050（換算美元計價）'
      }
    ];
  }

  function simulatePlan(sc, plan) {
    const sIdx = sc.startIdx;
    const eIdx = sc.endIdx;
    const len = eIdx - sIdx + 1;
    const dates = DATA.dates;
    const keys = ['SPY', 'TW0050_USD', 'QQQ', 'SPLV', 'GLD', 'TBILL', 'SHY'];
    const S = keys.map(getSeries);
    const kIdx = Object.fromEntries(keys.map((k, idx) => [k, idx]));
    const baseW = keys.map(k => (plan.weights[k] || 0) / 100);
    const parkIdx = kIdx[plan.bondKey === 'SHY' ? 'SHY' : 'TBILL'];
    const isDyn = plan.kind === 'dynamic';

    const initCap = state.initialCapital;
    const monthlyAdd = state.annualAdd / 12;
    let h = baseW.map(w => w * initCap);
    let totalInvested = initCap;
    const cfs = [{ date: dates[sIdx], amt: -initCap }];
    const unitNav = new Float64Array(len);
    const navArr = new Float64Array(len);
    const ddArr = new Float64Array(len);
    unitNav[0] = 1.0;
    navArr[0] = initCap;
    ddArr[0] = 0;

    let spyYrStart = S[0][sIdx];
    let splvYrPeak = S[kIdx.SPLV][sIdx];
    let splvYrMaxDd = 0;
    let prevYr = dates[sIdx].slice(0, 4);
    let prevMo = dates[sIdx].slice(0, 7);

    let spyPeak = S[0][sIdx];
    let twPeak = S[1][sIdx];
    let atkActive = false;
    let cycleSpyPeak = 0;
    let cycleRefArr = S[0];
    let cycleRefLow = 0;
    let cycleRefLast = 0;
    let unitsDone = 0;
    let lastAtkIdx = -999;
    let splvBudget = 0;
    let cashHoldMonths = 0;
    let attackCount = 0;
    const logs = [];
    // 抄底部位標記（用於收割時不誤動底倉與清楚統計）
    const extraTargetBuy = [0, 0, 0, 0, 0, 0, 0];

    const totalVal = () => {
      let t = 0;
      for (let j = 0; j < h.length; j++) t += h[j];
      return t;
    };
    const buyIntoTarget = (amt) => {
      const effTarget = (plan.isSenior && state.seniorSafeSpy) ? 'SPY' : state.buyTarget;
      if (effTarget === 'QQQ') { h[kIdx.QQQ] += amt; extraTargetBuy[kIdx.QQQ] += amt; return 'QQQ'; }
      if (effTarget === 'SPY') { h[kIdx.SPY] += amt; extraTargetBuy[kIdx.SPY] += amt; return 'SPY'; }
      h[kIdx.QQQ] += amt * 0.5;
      h[kIdx.SPY] += amt * 0.5;
      extraTargetBuy[kIdx.QQQ] += amt * 0.5;
      extraTargetBuy[kIdx.SPY] += amt * 0.5;
      return '50% QQQ＋50% SPY';
    };
    const sellDefenseOrder = (want) => {
      let rem = want, sold = 0;
      // 優先順序：短債（TBILL/SHY 停泊現金或底倉） → 黃金 GLD → 有條件支援之 SPLV
      for (const dk of [parkIdx, kIdx.TBILL, kIdx.SHY]) {
        if (rem <= 0) break;
        const take = Math.min(h[dk], rem);
        if (take > 0) { h[dk] -= take; rem -= take; sold += take; }
      }
      if (rem > 0) {
        const takeG = Math.min(h[kIdx.GLD], rem);
        if (takeG > 0) { h[kIdx.GLD] -= takeG; rem -= takeG; sold += takeG; }
      }
      if (rem > 0 && splvBudget > 0) {
        const takeS = Math.min(h[kIdx.SPLV], splvBudget, rem);
        if (takeS > 0) { h[kIdx.SPLV] -= takeS; splvBudget -= takeS; rem -= takeS; sold += takeS; }
      }
      return sold;
    };
    const getRemainingDefense = () => {
      return h[kIdx.TBILL] + h[kIdx.SHY] + h[kIdx.GLD] + splvBudget;
    };
    const rebalBase = () => {
      const tot = totalVal();
      const keepPark = (isDyn && !atkActive && state.overheatBrake && baseW[parkIdx] === 0) ? h[parkIdx] : 0;
      const invTot = tot - keepPark;
      for (let j = 0; j < keys.length; j++) h[j] = baseW[j] * invTot;
      if (keepPark > 0) h[parkIdx] = keepPark;
    };

    for (let step = 1; step < len; step++) {
      const i = sIdx + step;
      const dStr = dates[i];
      const yr = dStr.slice(0, 4);
      const mo = dStr.slice(0, 7);

      const prevTot = totalVal();
      for (let j = 0; j < keys.length; j++) h[j] *= S[j][i] / S[j][i - 1];
      const organicTot = totalVal();
      unitNav[step] = unitNav[step - 1] * (prevTot > 0 ? organicTot / prevTot : 1);

      if (yr !== prevYr) {
        spyYrStart = S[0][i - 1];
        splvYrPeak = S[kIdx.SPLV][i - 1];
        splvYrMaxDd = 0;
        prevYr = yr;
      }
      if (S[kIdx.SPLV][i] > splvYrPeak) splvYrPeak = S[kIdx.SPLV][i];
      splvYrMaxDd = Math.min(splvYrMaxDd, S[kIdx.SPLV][i] / splvYrPeak - 1);

      // 每月定期定額追加
      if (mo !== prevMo && monthlyAdd > 0) {
        prevMo = mo;
        totalInvested += monthlyAdd;
        cfs.push({ date: dStr, amt: -monthlyAdd });
        if (isDyn && atkActive) {
          buyIntoTarget(monthlyAdd);
        } else if (isDyn && state.overheatBrake && (S[0][i] / spyYrStart - 1) >= 0.20) {
          h[parkIdx] += monthlyAdd;
          cashHoldMonths++;
        } else {
          for (let j = 0; j < keys.length; j++) h[j] += baseW[j] * monthlyAdd;
        }
      }

      // 動態雙門檻（SPY -38% / 0050 -30%）＋ 6 份階梯觀察
      if (isDyn) {
        const spy = S[0][i];
        const tw = S[1][i];
        if (!atkActive) {
          if (spy > spyPeak) spyPeak = spy;
          if (tw > twPeak) twPeak = tw;
          const ddSpy = spy / spyPeak - 1;
          const ddTw = tw / twPeak - 1;
          if (ddSpy <= -0.38 || ddTw <= -0.30) {
            atkActive = true;
            cycleSpyPeak = spyPeak;
            const bySpy = ddSpy <= -0.38;
            cycleRefArr = bySpy ? S[0] : S[1];
            cycleRefLow = cycleRefArr[i];
            cycleRefLast = cycleRefArr[i];
            lastAtkIdx = i;
            unitsDone = 0;
            const totNow = totalVal();
            const splvEligible = state.splvSupport && baseW[kIdx.SPLV] > 0 && splvYrMaxDd > -0.20;
            splvBudget = splvEligible ? Math.min(h[kIdx.SPLV], totNow * 0.10) : 0;
            const availAll = getRemainingDefense();
            const sold = sellDefenseOrder(availAll / 3);
            if (sold > 10) {
              const tgtTxt = buyIntoTarget(sold);
              unitsDone = 2;
              attackCount++;
              const trigTxt = bySpy ? `美股 SPY 跌 ${(ddSpy * 100).toFixed(1)}%` : `台股 0050 跌 ${(ddTw * 100).toFixed(1)}%`;
              const splvNote = baseW[kIdx.SPLV] > 0
                ? (splvEligible ? '（SPLV 年內未跌滿 20%，解鎖支援 10%）' : '（SPLV 年內已大跌 ≥20%，鎖住不動）')
                : '';
              logs.push({
                date: dStr,
                type: 'attack',
                title: `[首槍 1/3] ${trigTxt}`,
                detail: `動用 ${fmtUsd(sold)} 買進 ${tgtTxt}${splvNote}`,
                portfolioUsd: Math.round(totalVal())
              });
            }
          }
        } else {
          const refVal = cycleRefArr[i];
          if (refVal < cycleRefLow) cycleRefLow = refVal;
          if (spy >= cycleSpyPeak * (1 - 1e-9)) {
            const totNow = totalVal();
            for (let j = 0; j < keys.length; j++) h[j] = baseW[j] * totNow;
            logs.push({
              date: dStr,
              type: 'harvest',
              title: `美股 SPY 重返前高 · 收割歸隊（共打 ${unitsDone}/6）`,
              detail: `全數部位依目標比例切回防守陣型，重新累積防禦資金`,
              portfolioUsd: Math.round(totNow)
            });
            atkActive = false;
            splvBudget = 0;
            spyPeak = spy;
            twPeak = tw;
          } else if (unitsDone < 6 && (i - lastAtkIdx) >= 21) {
            const dropFromLast = refVal / cycleRefLast - 1;
            const reb = refVal / cycleRefLow - 1;
            if (state.skipFastRebound && reb >= 0.15) {
              lastAtkIdx = i;
              logs.push({
                date: dStr,
                type: 'hold',
                title: `快速反彈 +${(reb * 100).toFixed(1)}% · 觀望不動`,
                detail: `避免追高，保留剩餘子彈（目前 ${unitsDone}/6 份）`,
                portfolioUsd: Math.round(totalVal())
              });
            } else {
              const remUnits = 6 - unitsDone;
              const addU = dropFromLast <= -0.10 ? Math.min(2, remUnits) : 1;
              const sold = sellDefenseOrder(getRemainingDefense() * (addU / remUnits));
              if (sold > 10) {
                const tgtTxt = buyIntoTarget(sold);
                unitsDone += addU;
                cycleRefLast = refVal;
                lastAtkIdx = i;
                attackCount++;
                logs.push({
                  date: dStr,
                  type: 'attack',
                  title: `[${addU === 2 ? '再跌≥10% 加打 1/3' : '橫盤慢打 1/6'}] 累計 ${unitsDone}/6`,
                  detail: `動用 ${fmtUsd(sold)} 買進 ${tgtTxt}`,
                  portfolioUsd: Math.round(totalVal())
                });
              }
            }
          }
        }
      }

      if (!atkActive && i < eIdx && yr !== dates[i + 1].slice(0, 4)) {
        rebalBase();
      }
      navArr[step] = totalVal();
    }

    // MDD（依剔除入金後之時間加權單位淨值）
    let peakU = 1.0, mdd = 0, troughIdx = sIdx;
    for (let step = 1; step < len; step++) {
      if (unitNav[step] >= peakU) peakU = unitNav[step];
      const d = unitNav[step] / peakU - 1;
      ddArr[step] = d;
      if (d < mdd) { mdd = d; troughIdx = sIdx + step; }
    }

    const finalUsd = Math.round(navArr[len - 1]);
    cfs.push({ date: dates[eIdx], amt: finalUsd });
    const xirrPct = calcXirr(cfs);
    const yrs = Math.max(0.1, (Date.parse(dates[eIdx]) - Date.parse(dates[sIdx])) / (86400000 * 365.2425));
    const twrrCagr = (Math.pow(unitNav[len - 1], 1 / yrs) - 1) * 100;

    // 逐年報酬與當年度真實單位淨值 MDD（供滑過線圖 Tooltip 顯示）
    const yearly = [];
    let yrStartStep = 0, yrPeakU = unitNav[0], yrPeakDate = dates[sIdx];
    let yrMdd = 0, yrMddPeakDate = dates[sIdx], yrMddTroughDate = dates[sIdx];
    for (let step = 1; step < len; step++) {
      const i = sIdx + step;
      if (unitNav[step] >= yrPeakU) { yrPeakU = unitNav[step]; yrPeakDate = dates[i]; }
      const yd = unitNav[step] / yrPeakU - 1;
      if (yd < yrMdd) { yrMdd = yd; yrMddPeakDate = yrPeakDate; yrMddTroughDate = dates[i]; }
      const isLast = step === len - 1;
      const nextIsNewYr = !isLast && dates[i + 1].slice(0, 4) !== dates[i].slice(0, 4);
      if (nextIsNewYr || isLast) {
        const yr = dates[i].slice(0, 4);
        yearly.push({
          rawYear: yr,
          year: isLast && dates[i].slice(5, 7) !== '12' ? `${yr} (至${dates[i].slice(5, 7)}月)` : yr,
          returnPct: Number(((unitNav[step] / unitNav[yrStartStep] - 1) * 100).toFixed(2)),
          mddPct: Number((yrMdd * 100).toFixed(2)),
          mddPeakDate: yrMddPeakDate,
          mddTroughDate: yrMddTroughDate
        });
        yrStartStep = step;
        yrPeakU = unitNav[step];
        yrPeakDate = dates[i];
        yrMdd = 0;
        yrMddPeakDate = dates[i];
        yrMddTroughDate = dates[i];
      }
    }

    // 月底採樣繪圖
    const sampleIdx = [0];
    for (let step = 1; step < len - 1; step++) {
      const i = sIdx + step;
      if (dates[i].slice(0, 7) !== dates[i + 1].slice(0, 7)) sampleIdx.push(step);
    }
    if (sampleIdx[sampleIdx.length - 1] !== len - 1) sampleIdx.push(len - 1);

    return {
      planId: plan.id,
      shortName: plan.shortName,
      name: plan.name,
      summary: plan.summary,
      color: plan.color,
      dashed: plan.dashed,
      totalInvested: Math.round(totalInvested),
      finalUsd,
      netProfitUsd: Math.round(finalUsd - totalInvested),
      xirrPct: Number(xirrPct.toFixed(2)),
      twrrCagrPct: Number(twrrCagr.toFixed(2)),
      mddPct: Number((mdd * 100).toFixed(2)),
      mddDate: dates[troughIdx],
      cashHoldMonths,
      attackCount,
      logs,
      yearly,
      chartDates: sampleIdx.map(st => dates[sIdx + st]),
      chartNav: sampleIdx.map(st => Math.round(navArr[st])),
      chartDd: sampleIdx.map(st => Number((ddArr[st] * 100).toFixed(2)))
    };
  }

  function renderFocusBriefBar(planId) {
    const bar = $('lifeFocusBriefBar');
    if (!bar || !state.results.length) return;
    const res = state.results.find(r => r.planId === planId) || state.results.find(r => r.planId === state.selectedId) || state.results[0];
    const mVals = res.yearly.map(y => ({ yr: y.year, mdd: Number(y.mddPct || 0) }));
    const avgMdd = mVals.reduce((a, b) => a + b.mdd, 0) / Math.max(1, mVals.length);
    const worst = mVals.reduce((w, cur) => (cur.mdd < w.mdd ? cur : w), mVals[0] || { yr: '—', mdd: 0 });
    bar.style.borderInlineStartColor = res.color;
    bar.innerHTML = `
      <div style="flex:1;min-inline-size:220px;line-height:1.45;">
        <strong style="color:#0f172a;">
          <span style="display:inline-block;inline-size:9px;block-size:9px;border-radius:50%;background:${res.color};margin-inline-end:4px;"></span>
          ${res.shortName}
        </strong>
        <span style="color:#475569;">：${res.summary}</span>
      </div>
      <div class="focus-brief-badges">
        <span class="mdd-mini-pill">全期 MDD ${res.mddPct.toFixed(1)}%</span>
        <span class="mdd-mini-pill is-soft">最慘 ${worst.yr}：${worst.mdd.toFixed(1)}%</span>
        <span class="mdd-mini-pill is-soft">平均年 MDD ${avgMdd.toFixed(1)}%</span>
        <span class="mdd-mini-pill is-score">XIRR ${res.xirrPct.toFixed(2)}%</span>
      </div>
    `;
  }

  function drawChart() {
    const canvas = $('lifeCanvas');
    const tip = $('lifeTooltip');
    if (!canvas || !state.results.length) return;
    const parent = canvas.parentElement;
    const dpr = Math.max(1, window.devicePixelRatio || 1);
    const W = Math.max(300, parent.clientWidth || 760);
    const H = 380;
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    canvas.style.width = W + 'px';
    canvas.style.height = H + 'px';
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);

    const visible = state.results.filter(r => !state.hiddenIds.has(r.planId));
    if (!visible.length) {
      hitBounds = null;
      if (tip) tip.hidden = true;
      return;
    }
    const isNav = state.chartMode === 'nav';
    const padL = 70, padR = 186, padT = 22, padB = 34;
    const pw = W - padL - padR, ph = H - padT - padB;
    const n = visible[0].chartDates.length;
    hitBounds = { padL, pw, n };

    let vMin = isNav ? Infinity : -5;
    let vMax = isNav ? -Infinity : 0;
    for (const r of visible) {
      const arr = isNav ? r.chartNav : r.chartDd;
      for (const v of arr) {
        if (v < vMin) vMin = v;
        if (v > vMax) vMax = v;
      }
    }
    if (isNav) {
      vMin = Math.max(0, vMin * 0.92);
      vMax = vMax * 1.08;
    } else {
      vMin = Math.floor(vMin / 10) * 10 - 2;
      vMax = 2;
    }
    const span = Math.max(1, vMax - vMin);
    const xOf = (idx) => padL + (idx / Math.max(1, n - 1)) * pw;
    const yOf = (val) => padT + ph - ((val - vMin) / span) * ph;

    // 網格
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 1;
    ctx.fillStyle = '#64748b';
    ctx.font = `11px ${FONT}`;
    for (let k = 0; k <= 4; k++) {
      const yv = vMin + (span * k) / 4;
      const yp = yOf(yv);
      ctx.beginPath(); ctx.moveTo(padL, yp); ctx.lineTo(padL + pw, yp); ctx.stroke();
      ctx.textAlign = 'right';
      ctx.fillText(isNav ? fmtWan(yv) : `${yv.toFixed(0)}%`, padL - 8, yp + 4);
    }
    const stepX = Math.max(1, Math.floor(n / 7));
    ctx.textAlign = 'center';
    for (let idx = 0; idx < n; idx += stepX) {
      ctx.fillText(visible[0].chartDates[idx].slice(0, 4), xOf(idx), padT + ph + 20);
    }

    // 曲線（支援滑過圖例 / 排行表單線高亮，其餘自動變淡）
    const activeHighlightId = state.hoverPlanId || state.selectedId;
    const hasHover = Boolean(state.hoverPlanId);
    const endLabels = [];
    for (const r of visible) {
      const arr = isNav ? r.chartNav : r.chartDd;
      const isFocus = r.planId === activeHighlightId;
      ctx.save();
      ctx.strokeStyle = r.color;
      ctx.lineWidth = isFocus ? 3.4 : (hasHover ? 1.5 : 2.1);
      ctx.globalAlpha = isFocus ? 1 : (hasHover ? 0.22 : 0.78);
      if (r.dashed) ctx.setLineDash([6, 4]);
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const xp = xOf(i), yp = yOf(arr[i]);
        if (i === 0) ctx.moveTo(xp, yp); else ctx.lineTo(xp, yp);
      }
      ctx.stroke();
      ctx.setLineDash([]);
      const lastY = yOf(arr[n - 1]);
      ctx.fillStyle = r.color;
      ctx.beginPath(); ctx.arc(xOf(n - 1), lastY, isFocus ? 5 : 3.5, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
      endLabels.push({ r, isFocus, rawY: lastY, y: lastY, text: `${r.shortName} ${isNav ? fmtWan(r.finalUsd) : r.mddPct.toFixed(1) + '%'}` });
    }

    // 聚焦策略的抄底（橘）／收割（綠）／快速反彈觀望（灰）事件標記點
    const focusRes = visible.find(r => r.planId === activeHighlightId) || visible[0];
    if (focusRes && focusRes.logs.length) {
      const fArr = isNav ? focusRes.chartNav : focusRes.chartDd;
      for (const lg of focusRes.logs) {
        const moKey = lg.date.slice(0, 7);
        const ptIdx = focusRes.chartDates.findIndex(d => d.slice(0, 7) === moKey);
        if (ptIdx < 0) continue;
        const px = xOf(ptIdx), py = yOf(fArr[ptIdx]);
        ctx.save();
        ctx.beginPath();
        ctx.arc(px, py, lg.type === 'hold' ? 3.8 : 5.2, 0, Math.PI * 2);
        ctx.fillStyle = lg.type === 'harvest' ? '#10b981' : (lg.type === 'hold' ? '#64748b' : '#f59e0b');
        ctx.fill();
        ctx.lineWidth = 1.6;
        ctx.strokeStyle = '#ffffff';
        ctx.stroke();
        ctx.restore();
      }
    }

    // 滑鼠垂直準星線 ＋ 各條可見曲線交點亮點
    if (state.hoverIndex >= 0 && state.hoverIndex < n) {
      const hi = state.hoverIndex;
      const hx = xOf(hi);
      ctx.save();
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 1.2;
      ctx.setLineDash([4, 3]);
      ctx.beginPath(); ctx.moveTo(hx, padT); ctx.lineTo(hx, padT + ph); ctx.stroke();
      ctx.setLineDash([]);
      for (const r of visible) {
        const arr = isNav ? r.chartNav : r.chartDd;
        const hy = yOf(arr[hi]);
        ctx.beginPath();
        ctx.arc(hx, hy, r.planId === activeHighlightId ? 5.8 : 4, 0, Math.PI * 2);
        ctx.fillStyle = r.color;
        ctx.fill();
        ctx.lineWidth = 1.8;
        ctx.strokeStyle = '#ffffff';
        ctx.stroke();
      }
      ctx.restore();
    }

    // 右端防重疊直接標示
    endLabels.sort((a, b) => a.rawY - b.rawY);
    const minGap = 17;
    for (let i = 1; i < endLabels.length; i++) {
      if (endLabels[i].y - endLabels[i - 1].y < minGap) endLabels[i].y = endLabels[i - 1].y + minGap;
    }
    const maxY = H - 14;
    if (endLabels.length && endLabels[endLabels.length - 1].y > maxY) {
      endLabels[endLabels.length - 1].y = maxY;
      for (let i = endLabels.length - 2; i >= 0; i--) {
        if (endLabels[i + 1].y - endLabels[i].y < minGap) endLabels[i].y = endLabels[i + 1].y - minGap;
      }
    }
    for (const lbl of endLabels) {
      ctx.save();
      ctx.font = `${lbl.isFocus ? 'bold ' : ''}11px ${FONT}`;
      ctx.textAlign = 'left';
      ctx.globalAlpha = (!hasHover || lbl.isFocus) ? 1 : 0.35;
      const lx = padL + pw + 8;
      if (lbl.isFocus) {
        const tw = ctx.measureText(lbl.text).width;
        ctx.fillStyle = lbl.r.color;
        ctx.fillRect(lx - 4, lbl.y - 9, Math.min(padR - 6, tw + 8), 16);
        ctx.fillStyle = '#ffffff';
      } else {
        ctx.fillStyle = lbl.r.color;
      }
      ctx.fillText(lbl.text, lx, lbl.y + 3);
      ctx.restore();
    }

    // 更新浮動 Tooltip（對齊基本版回測實驗室質感！）
    if (tip) {
      if (state.hoverIndex >= 0 && state.hoverIndex < n) {
        const hi = state.hoverIndex;
        const dt = visible[0].chartDates[hi];
        const yrStr = dt.slice(0, 4);
        const focusYr = focusRes.yearly.find(y => y.rawYear === yrStr);
        const rowsHtml = visible.map(r => {
          const val = isNav ? fmtUsd(r.chartNav[hi]) : `${r.chartDd[hi]}%`;
          const yrObj = r.yearly.find(y => y.rawYear === yrStr);
          const yrMddTxt = yrObj ? ` <span style="color:#fca5a5;font-size:0.71rem;">(${yrStr}MDD ${Number(yrObj.mddPct).toFixed(1)}%)</span>` : '';
          return `<div style="display:flex;justify-content:space-between;gap:10px;align-items:baseline;"><span style="color:${r.color};">● ${r.shortName}</span><span><strong>${val}</strong>${yrMddTxt}</span></div>`;
        }).join('');
        const yrEvents = focusRes.logs.filter(l => l.date.slice(0, 7) === dt.slice(0, 7));
        const evHtml = yrEvents.length
          ? `<div style="margin-block-start:3px;color:#fde68a;font-size:0.71rem;">本月事件：${yrEvents.map(e => e.title).join(' ／ ')}</div>`
          : '';
        const focusNote = `<div style="margin-block-start:4px;padding-block-start:4px;border-block-start:1px solid rgba(255,255,255,0.2);font-size:0.72rem;color:#cbd5e1;">` +
          `<strong style="color:#fde68a;">${focusRes.shortName}：</strong>${focusRes.summary}` +
          (focusYr ? `<br><span>${yrStr} 報酬 <strong>${fmtPct(focusYr.returnPct)}</strong> · 當年真實 MDD <strong style="color:#fca5a5;">${Number(focusYr.mddPct).toFixed(1)}%</strong> (${focusYr.mddPeakDate} → ${focusYr.mddTroughDate})</span>` : '') +
          evHtml +
          `</div>`;
        tip.hidden = false;
        tip.innerHTML = `<div style="margin-block-end:3px;border-block-end:1px solid rgba(255,255,255,0.2);padding-block-end:2px;"><strong>📅 ${dt}</strong></div>${rowsHtml}${focusNote}`;
      } else {
        tip.hidden = true;
      }
    }
  }

  function render() {
    if (!$('viewLife') || $('viewLife').hidden) return;
    const sc = DATA.scenarios.find(s => s.id === state.scenarioId) || DATA.scenarios[0];
    const plans = buildPlans();
    state.results = plans.map(p => simulatePlan(sc, p));
    if (!state.results.some(r => r.planId === state.selectedId)) state.selectedId = state.results[0].planId;

    // 同步控制項
    for (const b of document.querySelectorAll('[data-life-sc]')) b.setAttribute('aria-pressed', String(b.dataset.lifeSc === state.scenarioId));
    for (const b of document.querySelectorAll('[data-life-gold]')) b.setAttribute('aria-pressed', String(Number(b.dataset.lifeGold) === state.goldPct));
    for (const b of document.querySelectorAll('[data-life-qqq]')) b.setAttribute('aria-pressed', String(Number(b.dataset.lifeQqq) === state.youngQqqPct));
    for (const b of document.querySelectorAll('[data-life-tgt]')) b.setAttribute('aria-pressed', String(b.dataset.lifeTgt === state.buyTarget));
    for (const b of document.querySelectorAll('[data-life-mode]')) b.setAttribute('aria-pressed', String(b.dataset.lifeMode === state.chartMode));
    $('inpLifeInit').value = state.initialCapital;
    $('inpLifeAdd').value = state.annualAdd;
    $('chkLifeOverheat').checked = state.overheatBrake;
    $('chkLifeSkipReb').checked = state.skipFastRebound;
    $('chkLifeSplv').checked = state.splvSupport;
    if ($('chkLifeSeniorSafe')) $('chkLifeSeniorSafe').checked = state.seniorSafeSpy;

    const rY = state.results.find(r => r.planId === 'life_young_dyn');
    const rS = state.results.find(r => r.planId === 'life_senior_shy');
    const rB = state.results.find(r => r.planId === 'life_senior_bil');
    const rSpy = state.results.find(r => r.planId === 'life_bench_spy');
    const rTw = state.results.find(r => r.planId === 'life_bench_0050');

    $('lifeKpiGrid').innerHTML = [
      { cls: 'kpi-profit', lbl: '🚀 年輕衝刺（黃金 ' + state.goldPct + '%＋科技與低波）', val: fmtUsd(rY.finalUsd), sub: `真實年化 ${rY.xirrPct}% · 最慘跌 ${rY.mddPct}% · 過熱停扣 ${rY.cashHoldMonths}月` },
      { cls: 'kpi-cagr', lbl: '🛡️ 退休守成（40% 防禦 · SHY 1-3年短債）', val: fmtUsd(rS.finalUsd), sub: `真實年化 ${rS.xirrPct}% · 最慘跌 ${rS.mddPct}% · 抄底 ${rS.attackCount}次` },
      { cls: '', lbl: '💵 退休守成（40% 防禦 · BIL 1-3月短債）', val: fmtUsd(rB.finalUsd), sub: `真實年化 ${rB.xirrPct}% · 最慘跌 ${rB.mddPct}% · 抄底 ${rB.attackCount}次` },
      { cls: 'kpi-score', lbl: '📏 基準對照（全買美股 vs 全買台股）', val: `美股 ${fmtWan(rSpy.finalUsd)}`, sub: `台股0050 ${fmtWan(rTw.finalUsd)}（總投入本金 ${fmtWan(rY.totalInvested)}）` }
    ].map(c => `<div class="kpi-card ${c.cls}"><div class="kpi-label">${c.lbl}</div><div class="kpi-value" style="font-size:1.32rem;">${c.val}</div><div class="kpi-sub">${c.sub}</div></div>`).join('');

    // 圖例膠囊
    $('lifeLegendBar').innerHTML = state.results.map(r => {
      const hid = state.hiddenIds.has(r.planId);
      const foc = r.planId === state.selectedId;
      return `<button type="button" class="legend-pill ${foc ? 'is-focused' : ''} ${hid ? 'is-hidden' : ''}" data-life-leg="${r.planId}">
        <span class="legend-swatch ${r.dashed ? 'is-dashed' : ''}" style="color:${r.color};"></span>
        <span>${r.shortName}</span>
        <span style="color:${r.color};font-weight:800;">${fmtWan(r.finalUsd)}</span>
      </button>`;
    }).join('');
    for (const pill of $('lifeLegendBar').querySelectorAll('[data-life-leg]')) {
      const pid = pill.dataset.lifeLeg;
      pill.onmouseenter = () => {
        renderFocusBriefBar(pid);
        if (state.hiddenIds.has(pid)) return;
        state.hoverPlanId = pid;
        drawChart();
      };
      pill.onmouseleave = () => {
        state.hoverPlanId = null;
        renderFocusBriefBar(state.selectedId);
        drawChart();
      };
      pill.onclick = () => {
        if (state.hiddenIds.has(pid)) { state.hiddenIds.delete(pid); state.selectedId = pid; }
        else if (state.selectedId === pid && state.results.length - state.hiddenIds.size > 1) state.hiddenIds.add(pid);
        else state.selectedId = pid;
        render();
      };
    }

    renderFocusBriefBar(state.hoverPlanId || state.selectedId);
    drawChart();

    // 表格
    $('lifeTableBody').innerHTML = state.results.map(r => {
      const diff = r.finalUsd - rSpy.finalUsd;
      const isSel = r.planId === state.selectedId;
      return `<tr class="strat-row ${isSel ? 'is-selected' : ''}" data-life-row="${r.planId}">
        <th scope="row"><span style="display:inline-block;inline-size:9px;block-size:9px;border-radius:50%;background:${r.color};margin-inline-end:5px;"></span>${r.name}</th>
        <td data-label="總投入">${fmtUsd(r.totalInvested)}</td>
        <td data-label="期末實拿"><strong>${fmtUsd(r.finalUsd)}</strong></td>
        <td data-label="較純SPY" class="${diff >= 0 ? 'pos' : 'neg'}">${diff >= 0 ? '+' : '-'}${fmtWan(Math.abs(diff))}</td>
        <td data-label="XIRR年化"><strong>${fmtPct(r.xirrPct)}</strong></td>
        <td data-label="時間加權CAGR">${fmtPct(r.twrrCagrPct)}</td>
        <td data-label="真實MDD" class="neg">${r.mddPct.toFixed(2)}%</td>
        <td data-label="煞車/攻勢">${r.cashHoldMonths}月 / ${r.attackCount}次</td>
      </tr>`;
    }).join('');
    for (const tr of $('lifeTableBody').querySelectorAll('[data-life-row]')) {
      const pid = tr.dataset.lifeRow;
      tr.onmouseenter = () => {
        renderFocusBriefBar(pid);
        if (!state.hiddenIds.has(pid)) { state.hoverPlanId = pid; drawChart(); }
      };
      tr.onmouseleave = () => {
        state.hoverPlanId = null;
        renderFocusBriefBar(state.selectedId);
        drawChart();
      };
      tr.onclick = () => { state.selectedId = pid; state.hiddenIds.delete(pid); render(); };
    }

    const sel = state.results.find(r => r.planId === state.selectedId) || rY;
    $('lifeLogTitle').textContent = `⚡ 實戰操作紀錄（${sel.shortName} · ${sel.logs.length} 筆）`;
    $('lifeLogSummary').textContent = sel.summary;
    $('lifeLogTimeline').innerHTML = sel.logs.length
      ? sel.logs.map(t => `<div class="trade-item ${t.type === 'harvest' ? 'is-harvest' : ''}">
          <div class="trade-date">${t.date}</div>
          <div><strong>${t.type === 'harvest' ? '🛡️ ' : (t.type === 'hold' ? '⏸️ ' : '⚡ ')}${t.title}</strong>
          <div style="font-size:0.82rem;color:#334155;">${t.detail}（當日總資產 <strong>${fmtUsd(t.portfolioUsd)}</strong>）</div></div>
        </div>`).join('')
      : '<div style="font-size:0.84rem;color:#64748b;">此策略為靜態定期定額，或此區間未觸發 SPY -38% / 0050 -30% 攻勢條件。</div>';
  }

  function bind() {
    for (const b of document.querySelectorAll('[data-life-sc]')) b.onclick = () => { state.scenarioId = b.dataset.lifeSc; state.hoverIndex = -1; render(); };
    for (const b of document.querySelectorAll('[data-life-gold]')) b.onclick = () => { state.goldPct = Number(b.dataset.lifeGold); render(); };
    for (const b of document.querySelectorAll('[data-life-qqq]')) b.onclick = () => { state.youngQqqPct = Number(b.dataset.lifeQqq); render(); };
    for (const b of document.querySelectorAll('[data-life-tgt]')) b.onclick = () => { state.buyTarget = b.dataset.lifeTgt; render(); };
    for (const b of document.querySelectorAll('[data-life-mode]')) b.onclick = () => { state.chartMode = b.dataset.lifeMode; render(); };
    $('inpLifeInit').onchange = (e) => { state.initialCapital = Math.max(10000, Number(e.target.value) || 1000000); render(); };
    $('inpLifeAdd').onchange = (e) => { state.annualAdd = Math.max(0, Number(e.target.value) || 0); render(); };
    $('chkLifeOverheat').onchange = (e) => { state.overheatBrake = e.target.checked; render(); };
    $('chkLifeSkipReb').onchange = (e) => { state.skipFastRebound = e.target.checked; render(); };
    $('chkLifeSplv').onchange = (e) => { state.splvSupport = e.target.checked; render(); };
    if ($('chkLifeSeniorSafe')) $('chkLifeSeniorSafe').onchange = (e) => { state.seniorSafeSpy = e.target.checked; render(); };

    const canvas = $('lifeCanvas');
    if (canvas) {
      canvas.addEventListener('mousemove', (e) => {
        if (!hitBounds) return;
        const rect = canvas.getBoundingClientRect();
        const mx = e.clientX - rect.left;
        canvas.style.cursor = 'crosshair';
        const ratio = (mx - hitBounds.padL) / Math.max(1, hitBounds.pw);
        const nextIdx = (ratio >= 0 && ratio <= 1) ? Math.round(ratio * (hitBounds.n - 1)) : -1;
        if (nextIdx !== state.hoverIndex) {
          state.hoverIndex = nextIdx;
          drawChart();
        }
      });
      canvas.addEventListener('mouseleave', () => {
        state.hoverIndex = -1;
        drawChart();
      });
    }
    window.addEventListener('resize', () => { if ($('viewLife') && !$('viewLife').hidden) drawChart(); });
  }

  window.Course102Life = { render, bind };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind);
  else bind();
})();
