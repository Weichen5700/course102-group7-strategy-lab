// 102 課程全組別 PK 戰情室 & 數據化 PPT 簡報系統 — 主應用邏輯
(function () {
  'use strict';

  const DATA = window.COURSE102_DATA;
  const ENG = window.Course102Engine;
  const CHARTS = window.Course102Charts;

  const ASSET_LABELS = {
    SPY: { short: 'SPY 美股大盤', tag: '課堂 · 市值核心' },
    TW0050_USD: { short: '0050 台灣50', tag: '課堂 · 台股龍頭' },
    TBILL: { short: '1-3月 T-Bill', tag: '課堂 · 短債現金' },
    IEF: { short: 'IEF 7-10年債', tag: '課堂 · 中長債' },
    GLD: { short: 'GLD 實體黃金', tag: '課堂 · 實質避險' },
    PDBC: { short: 'PDBC 大宗商品', tag: '課堂 · 抗通膨' },
    QQQ: { short: 'QQQ 美國高科技', tag: '進階 · 高科技成長' },
    SPMO: { short: 'SPMO 動能', tag: '進階 · 標普動能' },
    SPLV: { short: 'SPLV 大盤低波動', tag: '進階 · 美國低波' }
  };

  const state = {
    view: 'lab', // 'lab' | 'ppt' | 'history'
    scenarioId: 'g7_main',
    advancedMode: false, // 預設基本版（僅顯示老師給的 6 大標的）
    initialCapital: 1000000,
    annualAddition: 0,
    useTwd0050: false,
    chartMode: 'nav', // 'nav' | 'scatter' | 'dd'
    hiddenPlanIds: new Set(),
    hoverPlanId: null,
    hoverIndex: -1,
    plans: ENG.getDefaultPlans(),
    customPlan: {
      id: 'p_live_custom',
      tier: 'basic',
      shortName: '我的自訂',
      name: '★ 我的即時自訂戰術',
      category: '即時自訂',
      color: '#e11d48',
      dashed: false,
      rebalance: 'YE',
      mode: 'lump',
      dcaMonths: 36,
      dcaDipBoost: true,
      weights: { SPY: 30, TW0050_USD: 30, TBILL: 20, IEF: 0, GLD: 20, PDBC: 0, QQQ: 0, SPMO: 0, SPLV: 0 },
      attack: {
        enabled: true,
        signalMode: 'dual',
        dropPct: 28,
        cutDefensePct: 100,
        buyTarget: 'pro_rata',
        exitMode: 'prev_peak',
        entryStyle: 'all_in',
        pacing: { ...ENG.DEFAULT_PACING },
        splvAsDefense: 'never',
        splvMinGapPct: 0
      }
    },
    selectedPlanId: 'p_live_custom',
    stratMddMode: 'mdd', // 'mdd' | 'both'
    results: [],
    // PPT 狀態
    slideIdx: 0,
    spotlightIdx: 0,
    pptChallengeDrop: 38,
    pptChallengeCut: 100,
    pptChallengeDual: false,
    pptChallengeTarget: 'pro_rata',
    // 支線三狀態
    raceMetric: 'score',
    histYear: 2022,
    historyCutoff: 'teacher', // 'teacher' (12/11) | 'nov30' (11/30)
    historyMetric: 'both', // 'both' | 'ret' | 'mdd'
    schoolStartYr: 2000,
    schoolEndYr: 2026,
    schoolExcludeYears: new Set(),
    schoolShowGhost: true
  };

  let scatterHitBoxes = [];
  let raceHitBoxes = [];
  let chartHitBounds = null;
  let hoverScatterPlanId = null;
  let hoverScatterPos = null;

  const $ = (id) => document.getElementById(id);
  const fmtUsd = (n) => '$' + Math.round(n).toLocaleString('en-US');
  const fmtWan = (n) => '$' + (n / 10000).toFixed(1) + '萬';
  const fmtPct = (n) => (n > 0 ? '+' : '') + Number(n).toFixed(2) + '%';

  function getScenario() {
    return DATA.scenarios.find(s => s.id === state.scenarioId) || DATA.scenarios[0];
  }

  function getActiveAssetKeys() {
    return state.advancedMode ? ENG.ASSET_KEYS : ENG.BASIC_ASSET_KEYS;
  }

  function getVisiblePlanPool() {
    return [state.customPlan, ...state.plans].filter(p => state.advancedMode || p.tier !== 'advanced' || p.id === 'p_live_custom');
  }

  function getAllActivePlans() {
    return getVisiblePlanPool().map(p => ({
      ...p,
      initialCapital: state.initialCapital,
      annualAddition: state.annualAddition,
      useTwd0050: state.useTwd0050
    }));
  }

  function applyCompactLegendPreset() {
    // 精簡顯示關鍵對照線（含黃金王牌一次打完 vs 分批 10 份制），避免畫面線太多看不清楚！
    state.hiddenPlanIds.clear();
    const keep = new Set(['p_live_custom', 'p_spy100', 'p_0050_100', 'p_gold_king', 'p_gold_staged10']);
    if (state.advancedMode) {
      keep.add('p_mom_qqq_attack');
      keep.add('p_adv_tri_dragon');
      keep.add('p_adv_gold_splv_qqq');
    }
    keep.add(state.selectedPlanId);
    for (const r of state.results) {
      if (!keep.has(r.planId)) state.hiddenPlanIds.add(r.planId);
    }
  }

  function recomputeAll(resetLegend = false) {
    const sc = getScenario();
    const allPlans = getAllActivePlans();
    state.results = allPlans.map(p => ENG.runBacktest(DATA, sc, p));
    if (!state.results.some(r => r.planId === state.selectedPlanId)) {
      state.selectedPlanId = state.results[0].planId;
    }
    if (resetLegend) applyCompactLegendPreset();
  }

  function getSelectedResult() {
    return state.results.find(r => r.planId === state.selectedPlanId) || state.results[0];
  }

  function getSpyBenchmarkResult() {
    return state.results.find(r => r.planId === 'p_spy100') || state.results[1] || state.results[0];
  }

  // =====================================================
  // 基本版 / 進階版 切換
  // =====================================================
  function setAdvancedMode(enableAdv) {
    state.advancedMode = Boolean(enableAdv);
    $('btnModeBasic').setAttribute('aria-pressed', String(!state.advancedMode));
    $('btnModeAdvanced').setAttribute('aria-pressed', String(state.advancedMode));

    // 若切回基本版，確保自訂配置不含進階標的，以免混亂
    if (!state.advancedMode) {
      let removed = 0;
      for (const ak of ENG.ADVANCED_ASSET_KEYS) {
        removed += Number(state.customPlan.weights[ak] || 0);
        state.customPlan.weights[ak] = 0;
      }
      if (removed > 0) state.customPlan.weights.SPY = (state.customPlan.weights.SPY || 0) + removed;
      if (ENG.ADVANCED_ASSET_KEYS.includes(state.customPlan.attack.buyTarget)) {
        state.customPlan.attack.buyTarget = 'pro_rata';
      }
      state.customPlan.attack.splvAsDefense = 'never';
      state.customPlan.attack.splvMinGapPct = 0;
      if (state.pptChallengeTarget === 'QQQ' || state.pptChallengeTarget === 'SPMO') {
        state.pptChallengeTarget = 'pro_rata';
      }
    }

    buildWeightSliders();
    recomputeAll(true);
    if (state.view === 'lab') renderLab();
    if (state.view === 'ppt') renderPpt();
    if (state.view === 'history') renderHistory();
  }

  // =====================================================
  // 檢視切換
  // =====================================================
  function switchView(nextView) {
    const apply = () => {
      state.view = nextView;
      for (const btn of document.querySelectorAll('.nav-btn[data-view]')) {
        if (btn.dataset.view === nextView) btn.setAttribute('aria-current', 'page');
        else btn.removeAttribute('aria-current');
      }
      $('viewLab').hidden = nextView !== 'lab';
      $('viewPpt').hidden = nextView !== 'ppt';
      $('viewHistory').hidden = nextView !== 'history';
      $('viewLife').hidden = nextView !== 'life';
      $('mainScenarioBar').hidden = nextView === 'life';
      if (nextView === 'lab') renderLab();
      if (nextView === 'ppt') renderPpt();
      if (nextView === 'history') renderHistory();
      if (nextView === 'life') window.Course102Life?.render();
    };
    if (document.startViewTransition && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      document.startViewTransition(apply);
    } else {
      apply();
    }
  }

  // =====================================================
  // 支線題目列渲染
  // =====================================================
  function renderScenarioBar() {
    const box = $('scenarioPills');
    box.innerHTML = DATA.scenarios.map(sc => `
      <button type="button" class="scenario-pill" data-sc="${sc.id}" aria-pressed="${sc.id === state.scenarioId}">
        <small>${sc.badge}</small>
        <strong>${sc.shortTitle}</strong>
      </button>
    `).join('');
    for (const btn of box.querySelectorAll('[data-sc]')) {
      btn.onclick = () => {
        state.scenarioId = btn.dataset.sc;
        state.hoverIndex = -1;
        recomputeAll(false);
        renderScenarioBar();
        if (state.view === 'lab') renderLab();
        if (state.view === 'ppt') renderPpt();
        if (state.view === 'history') renderHistory();
      };
    }
  }

  // =====================================================
  // 動態產生權重滑桿（基本版 6 標的 vs 進階版 9 標的）
  // =====================================================
  function buildWeightSliders() {
    const keys = getActiveAssetKeys();
    $('advancedPresetStrip').hidden = !state.advancedMode;
    $('lblAllocMode').textContent = state.advancedMode
      ? '2. 資產比重（進階版 9 標的 · 含動能/科技/低波）'
      : '2. 資產比重（基本版 · 老師 6 標的）';

    const wBox = $('weightSliders');
    wBox.innerHTML = keys.map(k => {
      const info = ASSET_LABELS[k];
      const isAdv = ENG.ADVANCED_ASSET_KEYS.includes(k);
      const val = state.customPlan.weights[k] || 0;
      return `
        <div class="weight-item ${isAdv ? 'is-advanced' : ''}">
          <div class="weight-name">
            <strong>${isAdv ? '★ ' : ''}${info.short}</strong>
            <small>${info.tag}</small>
          </div>
          <input type="range" id="rng_${k}" min="0" max="100" step="5" value="${val}" aria-label="${info.short} 比重滑桿">
          <input type="number" class="weight-num" id="num_${k}" min="0" max="100" step="5" value="${val}" aria-label="${info.short} 比重數值">
        </div>
      `;
    }).join('');

    const onWeightEdit = (k, rawVal) => {
      const v = Math.max(0, Math.min(100, Math.round(Number(rawVal) || 0)));
      state.customPlan.weights[k] = v;
      state.selectedPlanId = 'p_live_custom';
      state.hiddenPlanIds.delete('p_live_custom');
      recomputeAll(false);
      renderLab();
    };
    for (const k of keys) {
      $(`rng_${k}`).oninput = (e) => onWeightEdit(k, e.target.value);
      $(`num_${k}`).onchange = (e) => onWeightEdit(k, e.target.value);
    }

    // 同步攻擊轉買選單中的進階選項
    const buySel = $('selBuyTarget');
    if (buySel) {
      buySel.innerHTML = state.advancedMode
        ? `<option value="pro_rata">按原股票比例</option><option value="SPY">SPY 美股大盤</option><option value="TW0050_USD">0050 台股龍頭</option><option value="QQQ">★ QQQ 科技箭頭</option><option value="SPMO">★ SPMO 動能學派</option>`
        : `<option value="pro_rata">按原股票比例</option><option value="SPY">SPY 美股大盤</option><option value="TW0050_USD">0050 台股龍頭</option>`;
      buySel.value = state.customPlan.attack.buyTarget;
    }
  }

  // =====================================================
  // 主戰情室渲染
  // =====================================================
  // 新手一秒看懂、上台好念的 A / B / C 濃縮結論
  const SPOKEN_QA = {
    g7_main: {
      A: '可以！但要買「短債」，不要只買中長債。2022 年股債一起跌，只有短債還小賺。',
      B: '可以！美股＋台股搭債券，每年底調回比例，7 年裡有 6 年賺錢，睡得也比較安穩。',
      C: '把中債換成黃金，再加「大跌就抄底」，原本 226 萬直接衝到 319 萬以上！'
    },
    g12_2015_2023: {
      A: '可以緩衝，但這段終點在 2023 年低檔，中債幾乎沒幫到忙，短債搭黃金較穩。',
      B: '可以。經歷三次大跌，分散配置還是能穩穩保留大多數獲利。',
      C: '在 2020 年大跌時把債券換去買股票、漲回來再換回，能多賺一大段。'
    },
    g34_2018_2023: {
      A: '五年遇三次大跌，短債在 2018 和 2022 都正報酬，比中債更能保護本金。',
      B: '可以。股債搭配讓中途最多跌控制在兩成左右，比較不容易嚇到賣掉。',
      C: '震盪市最怕抱著不動，2020 大跌抄底搭黃金，獲利會明顯拉開。'
    },
    g89_2015_2026: {
      A: '拉長到 11 年多，短債加黃金的保護力依然比傳統中債穩定。',
      B: '非常可以！時間夠長，複利效果明顯，100 萬穩穩翻三到四倍。',
      C: '搭配台美雙核心與兩次大跌抄底，報酬更高、回撤也更低。'
    },
    full_2000_2026: {
      A: '2000 和 2008 世紀大崩盤，中債大漲救命；2022 升息年則是短債救命。',
      B: '可以。遇到「失落十幾年」，有債券和黃金才不會崩潰出場。',
      C: '這就是書上「跌 38% 抄底」最猛的舞台，配現代 -28% 版本長短通吃！'
    }
  };

  function renderLab() {
    const sc = getScenario();
    const sel = getSelectedResult();
    const spy = getSpyBenchmarkResult();
    const spoken = SPOKEN_QA[sc.id];

    // Hero
    $('heroBadge').textContent = sc.badge + (state.useTwd0050 ? ' · 原幣口徑' : ' · 美金計價');
    $('heroTitle').textContent = sc.title;
    $('heroTags').innerHTML = sc.macroTags.map(t => `<span class="macro-tag">${t}</span>`).join('');
    $('qaA').textContent = spoken ? spoken.A : sc.summaryA;
    $('qaB').textContent = spoken ? spoken.B : sc.summaryB;
    $('qaC').textContent = spoken ? spoken.C : sc.summaryC;

    // KPI
    const diffSpy = sel.finalUsd - spy.finalUsd;
    $('kpiInvested').textContent = fmtUsd(sel.totalInvested);
    $('kpiInvestedSub').textContent = state.annualAddition > 0
      ? `期初 ${fmtWan(state.initialCapital)} ＋ 每年追加 ${fmtWan(state.annualAddition)}`
      : `${sc.periodLabel}`;

    $('kpiFinal').textContent = fmtUsd(sel.finalUsd);
    $('kpiFinalSub').innerHTML = `淨利 <strong>${fmtUsd(sel.netProfitUsd)}</strong> <span style="white-space:nowrap;">（較 SPY <span class="${diffSpy >= 0 ? 'pos' : 'neg'}">${diffSpy >= 0 ? '+' : '-'}${fmtWan(Math.abs(diffSpy))}</span>）</span>`;

    $('kpiCagr').textContent = fmtPct(sel.cagrPct);
    $('kpiCagrSub').textContent = `總報酬 ${fmtPct(sel.totalReturnPct)} · 夏普 ${sel.sharpe}`;

    $('kpiMdd').textContent = sel.mddPct.toFixed(2) + '%';
    $('kpiMddSub').textContent = `谷底 ${sel.mddTroughDate} · ${sel.recoveryDays != null ? `${sel.recoveryDays}天回前高` : '尚未創高'}`;

    $('kpiScore').textContent = sel.score + ' 分';
    $('kpiScoreSub').textContent = `${sel.shortName} · 攻勢 ${sel.trades.filter(t => t.type === 'attack').length} 次`;

    syncControlPanel();

    // 圖表標題 + 互動圖例列 + 即時策略說明＆MDD摘要條
    $('chartStrategyTitle').textContent = `目前聚焦：${sel.name}`;
    renderLegendBar();
    renderFocusBriefBar(state.hoverPlanId || hoverScatterPlanId || state.selectedPlanId);
    drawMainChart();

    // 逐年結算（含當年度日線最大回撤 MDD！）
    $('yearlyTitle').textContent = `💰 逐年實拿金額 ＆ 當年度 MDD（${sel.shortName}）`;
    $('yearlyStrip').innerHTML = sel.yearly.map(y => `
      <div class="yr-box ${y.tradeCount > 0 ? 'has-attack' : ''}" title="當年最大回撤：${y.mddPeakDate} → ${y.mddTroughDate}">
        <div class="yr-title"><span>${y.year}</span>${y.tradeCount > 0 ? '<span>⚡</span>' : ''}</div>
        <div class="yr-money">${fmtWan(y.balanceUsd)}</div>
        <div class="yr-ret ${y.returnPct >= 0 ? 'pos' : 'neg'}">報酬 ${fmtPct(y.returnPct)}</div>
        <div style="font-size:0.74rem;font-weight:700;color:#b91c1c;margin-block-start:2px;">MDD ${Number(y.mddPct || 0).toFixed(1)}%</div>
      </div>
    `).join('');

    renderDcaPanel(sel);
    renderTradeTimeline(sel);
    renderStrategyTable(spy);
    renderStrategyMddMatrix();
  }

  function renderFocusBriefBar(planId) {
    const bar = $('chartFocusSummaryBar');
    if (!bar) return;
    const res = state.results.find(r => r.planId === planId) || getSelectedResult();
    const pObj = getAllActivePlans().find(p => p.id === res.planId) || state.customPlan;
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
        <span style="color:#475569;">：${ENG.describeStrategyRule(pObj)}</span>
      </div>
      <div class="focus-brief-badges">
        <span class="mdd-mini-pill">全期 MDD ${res.mddPct.toFixed(1)}%</span>
        <span class="mdd-mini-pill is-soft">最慘 ${worst.yr}：${worst.mdd.toFixed(1)}%</span>
        <span class="mdd-mini-pill is-soft">平均年 MDD ${avgMdd.toFixed(1)}%</span>
        <span class="mdd-mini-pill is-score">戰力 ${res.score} 分</span>
      </div>
    `;
  }

  function renderLegendBar() {
    const bar = $('chartLegendBar');
    $('legendToolbar').hidden = state.chartMode === 'scatter';
    bar.innerHTML = state.results.map(r => {
      const isHidden = state.hiddenPlanIds.has(r.planId);
      const isFocus = r.planId === state.selectedPlanId;
      return `
        <button type="button" class="legend-pill ${isFocus ? 'is-focused' : ''} ${isHidden ? 'is-hidden' : ''}" data-leg="${r.planId}" title="滑過看說明與 MDD；點擊顯示／隱藏">
          <span class="legend-swatch ${r.dashed ? 'is-dashed' : ''}" style="color:${r.color};"></span>
          <span>${r.shortName}</span>
          <span style="color:${r.color};font-weight:800;">${fmtWan(r.finalUsd)}</span>
        </button>
      `;
    }).join('');

    for (const pill of bar.querySelectorAll('[data-leg]')) {
      const pid = pill.dataset.leg;
      pill.onmouseenter = () => {
        renderFocusBriefBar(pid);
        if (state.hiddenPlanIds.has(pid)) return;
        state.hoverPlanId = pid;
        drawMainChart();
      };
      pill.onmouseleave = () => {
        state.hoverPlanId = null;
        renderFocusBriefBar(state.selectedPlanId);
        drawMainChart();
      };
      pill.onclick = () => {
        if (state.hiddenPlanIds.has(pid)) {
          state.hiddenPlanIds.delete(pid);
          state.selectedPlanId = pid;
        } else if (state.selectedPlanId === pid && state.results.length - state.hiddenPlanIds.size > 1) {
          state.hiddenPlanIds.add(pid);
        } else {
          state.selectedPlanId = pid;
        }
        renderLab();
      };
    }
  }

  function syncControlPanel() {
    const cp = state.customPlan;
    $('inpInitial').value = state.initialCapital;
    $('inpAddition').value = state.annualAddition;
    $('selCurrencyMode').value = state.useTwd0050 ? 'twd' : 'usd';
    $('selExecMode').value = cp.mode;
    $('selRebalance').value = cp.rebalance;
    $('dcaConfigBox').hidden = cp.mode !== 'cash_dca';
    $('attackConfigBox').hidden = cp.mode === 'cash_dca';
    $('inpDcaMonths').value = cp.dcaMonths || 36;
    $('chkDcaBoost').checked = Boolean(cp.dcaDipBoost);
    const customResForDca = state.results.find(r => r.planId === 'p_live_custom');
    const dcaInfoLive = customResForDca?.dcaSummary;
    if (dcaInfoLive) {
      const splitTxt = Object.entries(dcaInfoLive.perAssetMonthlyUsd)
        .map(([k, amt]) => `${k === 'TW0050_USD' ? '0050' : (k === 'TBILL' ? '短債' : k)} ${fmtUsd(amt)}`)
        .join(' ＋ ');
      $('dcaLivePreview').innerHTML =
        `<div><strong>保留短債墊：</strong>${dcaInfoLive.cashFloorPct}%（<strong>${fmtUsd(dcaInfoLive.cashFloorUsd)}</strong>）</div>` +
        `<div><strong>分期池總額：</strong>${fmtUsd(dcaInfoLive.dcaPoolUsd)}</div>` +
        `<div><strong>計畫 / 實際本金期數：</strong>原定 <strong>${dcaInfoLive.plannedMonths} 期</strong>（${dcaInfoLive.principalMonths} 期買完本金）</div>` +
        `<div><strong>平常每次買：</strong><strong>${fmtUsd(dcaInfoLive.baseMonthlyUsd)}</strong>（${splitTxt || '—'}）</div>` +
        (dcaInfoLive.boostMultiplier > 1
          ? `<div style="color:#b45309;"><strong>股災加速每次：</strong>${fmtUsd(dcaInfoLive.boostMonthlyUsd)}（${dcaInfoLive.boostMultiplier} 倍 · 主加速 ${dcaInfoLive.boostCount} 期）</div>`
          : '') +
        (dcaInfoLive.interestReinvestMonths > 0
          ? `<div style="color:#475569;"><strong>領息自動滾入：</strong>後續 ${dcaInfoLive.interestReinvestMonths} 個月僅滾入短債利息零頭</div>`
          : '');
    } else {
      $('dcaLivePreview').textContent = '';
    }

    let sum = 0;
    for (const k of getActiveAssetKeys()) {
      const val = Number(cp.weights[k] || 0);
      sum += val;
      const rEl = $(`rng_${k}`), nEl = $(`num_${k}`);
      if (rEl) rEl.value = val;
      if (nEl) nEl.value = val;
    }
    const sumEl = $('weightSumText');
    sumEl.textContent = sum === 100 ? '合計：100%（已配平）' : `合計：${sum}%（自動按比例配平）`;
    sumEl.style.color = sum === 100 ? '#15803d' : '#b45309';

    // 三步驟攻勢流程卡
    const atk = cp.attack;
    $('chkAttackEnabled').checked = Boolean(atk.enabled);
    $('attackInnerControls').style.opacity = atk.enabled ? '1' : '0.48';
    const steps = ENG.buildAttackStepsSummary(cp);
    $('flowStep1').textContent = steps.step1;
    $('flowStep2').textContent = steps.step2;
    $('flowStep3').textContent = steps.step3;

    $('selSignalMode').value = atk.signalMode;
    $('rngDropPct').value = atk.dropPct;
    $('lblDropPct').textContent = `-${atk.dropPct}%`;
    $('selBuyTarget').value = atk.buyTarget;
    $('selExitMode').value = atk.exitMode;
    $('selSplvDefense').value = atk.splvAsDefense === 'when_no_bond' ? 'when_no_bond' : 'never';
    $('inpSplvMinGap').value = Number(atk.splvMinGapPct || 0);
    $('inpSplvMinGap').disabled = atk.splvAsDefense !== 'when_no_bond';

    for (const btn of document.querySelectorAll('[data-drop-chip]')) {
      const d = Number(btn.dataset.dropChip);
      const active = d === 0 ? !atk.enabled : (atk.enabled && Number(atk.dropPct) === d);
      btn.setAttribute('aria-pressed', String(active));
    }
    for (const btn of document.querySelectorAll('[data-cut-chip]')) {
      btn.setAttribute('aria-pressed', String(Number(btn.dataset.cutChip) === Number(atk.cutDefensePct)));
    }
    const curStyle = atk.entryStyle === 'staged_10' ? 'staged_10' : 'all_in';
    for (const btn of document.querySelectorAll('[data-entry-style]')) {
      const pressed = btn.dataset.entryStyle === curStyle;
      btn.setAttribute('aria-pressed', String(pressed));
    }
    const stagedBox = $('stagedConfigBox');
    stagedBox.hidden = curStyle !== 'staged_10';
    const pc = ENG.normalizePacing(atk.pacing);
    $('inpPacingFirst').value = pc.firstUnits;
    $('inpPacingCooldown').value = pc.cooldownTradingDays;
    $('inpPacingMaxUnits').value = pc.maxDeployUnits;
    $('inpPacingNearHigh').value = pc.nearHighStopPct;
    $('inpPacingDropStep').value = pc.deepDropStepPct;
    $('inpPacingDropUnits').value = pc.deepDropUnits;
    $('inpPacingSideUnits').value = pc.sidewaysUnits;
    $('inpPacingRightReb').value = pc.rightReboundPct;
    $('inpPacingRightUnits').value = pc.rightUnits;
    $('chkPacingMa60').checked = pc.requireAboveMa60;
    const keepUnits = pc.totalUnits - pc.maxDeployUnits;
    $('stagedPacingHint').innerHTML =
      `預設：觸發時先打 <strong>${pc.firstUnits}/10 份</strong> → 每 <strong>${pc.cooldownTradingDays} 交易日</strong>檢視（深跌 -${pc.deepDropStepPct}% 補 ${pc.deepDropUnits} 份／橫盤補 ${pc.sidewaysUnits} 份／反彈 +${pc.rightReboundPct}%${pc.requireAboveMa60 ? '＋MA60' : ''} 補 ${pc.rightUnits} 份），` +
      (keepUnits > 0 ? `<strong>留 ${keepUnits} 份底倉</strong>` : '最高打滿 10 份') +
      (pc.nearHighStopPct > 0 ? `，距前高 ${pc.nearHighStopPct}% 內停手。` : '。');

    const customRes = state.results.find(r => r.planId === 'p_live_custom');
    const atkCount = customRes ? customRes.trades.filter(t => t.type === 'attack').length : 0;
    const badge = $('liveTriggerBadge');
    badge.textContent = !atk.enabled ? '未啟用' : (atkCount > 0 ? `⚡ 觸發 ${atkCount} 次` : '⚠️ 0 次踏空');
    badge.style.background = !atk.enabled ? '#e2e8f0' : (atkCount > 0 ? '#dcfce7' : '#fee2e2');
    badge.style.color = !atk.enabled ? '#475569' : (atkCount > 0 ? '#15803d' : '#b91c1c');

    const sellInfo = ENG.describeDefenseSellPlan(cp);
    const orderHint = sellInfo.splvActive ? '黃金 → 商品 → 低波SPLV（無債啟動）' : '短債 → 中債 → 黃金 → 商品';
    $('defenseSellHint').innerHTML = sellInfo.totalDefPct > 0
      ? `將動用：<strong>${sellInfo.sellText}</strong>（共 ${sellInfo.sellPct}%）` +
        (sellInfo.keepPct > 0 ? `，保留 <strong>${sellInfo.keepPct}%</strong>` : '，全數投入') +
        `<br><small style="color:#92400e;">賣出順序：${orderHint}${atk.signalMode === 'dual' ? '（雙引擎先各撥一半額度）' : ''}</small>`
      : '目前沒有配非股票資產，沒有可割出的防禦資金。';

    $('contractText').textContent = ENG.describeStrategyRule(cp);
  }

  function renderDcaPanel(sel) {
    const card = $('dcaScheduleCard');
    const info = sel?.dcaSummary;
    if (!info) {
      card.hidden = true;
      return;
    }
    card.hidden = false;
    const labelOf = { SPY: 'SPY', TW0050_USD: '0050', TBILL: '短債', IEF: '中債', GLD: '黃金', PDBC: '商品', QQQ: 'QQQ', SPMO: 'SPMO', SPLV: 'SPLV' };
    const splitSummary = Object.entries(info.perAssetMonthlyUsd)
      .map(([k, v]) => `${labelOf[k] || k} ${fmtUsd(v)}`)
      .join(' ＋ ');

    $('dcaCardTitle').textContent = `💵 定期定額分期明細（${sel.shortName}）`;
    $('dcaSummaryGrid').innerHTML = `
      <div class="dca-stat-box">
        <small>① 永久保留短債現金墊</small>
        <strong>${fmtUsd(info.cashFloorUsd)}</strong>
        <span>佔 ${info.cashFloorPct}%（領短債利息）</span>
      </div>
      <div class="dca-stat-box">
        <small>② 分批進場期數</small>
        <strong>${info.principalMonths} 期買完本金</strong>
        <span>原定 ${info.plannedMonths} 期（${info.firstDate || '—'} ～ ${info.principalEndDate || info.lastDate || '—'}）</span>
      </div>
      <div class="dca-stat-box">
        <small>③ 平常每期（月）買多少</small>
        <strong>${fmtUsd(info.baseMonthlyUsd)}</strong>
        <span>${splitSummary || '—'}</span>
      </div>
      <div class="dca-stat-box">
        <small>④ 股災加速每期買多少</small>
        <strong>${info.boostMultiplier > 1 ? fmtUsd(info.boostMonthlyUsd) : '未開啟'}</strong>
        <span>${info.boostMultiplier > 1 ? `跌破 -20% 啟動 3.5 倍 · 主加速 ${info.boostCount} 期` : '固定每期金額'}</span>
      </div>
      <div class="dca-stat-box">
        <small>⑤ 利息再投入 ＆ 剩餘短債</small>
        <strong>剩 ${fmtUsd(info.endingCashUsd)}</strong>
        <span>${info.interestReinvestMonths > 0 ? `本金買完後再將 ${info.interestReinvestMonths} 次月息滾入股市` : `累計投入 ${fmtUsd(info.totalDeployedUsd)}`}</span>
      </div>
    `;
    $('dcaTableSummary').textContent = `展開查看逐期扣款紀錄（實際共 ${info.schedule.length} 期，每期日期與金額全列出）`;
    $('dcaScheduleBody').innerHTML = info.schedule.map(row => {
      const splitStr = Object.entries(row.split || {}).map(([k, v]) => `${labelOf[k] || k} ${fmtUsd(v)}`).join(' / ');
      const tagHtml = row.no > info.principalMonths
        ? '<span class="score-pill" style="background:#f1f5f9;color:#475569;">月息滾入</span>'
        : (row.boosted ? '<span class="score-pill" style="background:#fef3c7;color:#b45309;">⚡ 加速</span>' : '一般');
      return `
        <tr ${row.boosted && row.no <= info.principalMonths ? 'style="background:#fffbeb;"' : ''}>
          <th scope="row">第 ${row.no} 期</th>
          <td data-label="扣款日期">${row.date}</td>
          <td data-label="本次投入"><strong>${fmtUsd(row.amountUsd)}</strong></td>
          <td data-label="狀態">${tagHtml}</td>
          <td data-label="當時股市跌幅" class="${row.marketDdPct <= -20 ? 'neg' : ''}">${row.marketDdPct.toFixed(1)}%</td>
          <td data-label="各標的買入">${splitStr}</td>
          <td data-label="扣完剩餘短債">${fmtUsd(row.cashAfterUsd)}</td>
          <td data-label="當日總資產">${fmtUsd(row.portfolioUsd)}</td>
        </tr>
      `;
    }).join('');
  }

  function renderTradeTimeline(sel) {
    const box = $('tradeTimeline');
    $('tradeSectionTitle').textContent = `⚡ 動態攻勢交易明細（${sel.shortName} · ${sel.trades.length} 筆）`;
    if (!sel.trades.length) {
      const planObj = getAllActivePlans().find(p => p.id === sel.planId);
      box.innerHTML = planObj?.attack?.enabled
        ? `<div class="trade-item"><div><strong>⚠️ 本區間 0 次觸發（門檻過深踏空）</strong><div style="font-size:0.83rem;color:#475569;">設定跌幅 -${planObj.attack.dropPct}% 深於本區間大盤實際最大回撤。可點左側「-28% 推薦」或展開細調改用「台美雙引擎」。</div></div></div>`
        : `<div style="font-size:0.84rem;color:#64748b;">此為固定比例／再平衡策略，期間無額外動態抄底動作。</div>`;
      return;
    }
    box.innerHTML = sel.trades.map(t => `
      <div class="trade-item ${t.type === 'harvest' ? 'is-harvest' : ''}">
        <div class="trade-date">${t.date}</div>
        <div>
          <strong>${t.type === 'harvest' ? '🛡️ ' : '⚡ '}${t.title}</strong>
          <div style="font-size:0.82rem;color:#334155;">${t.detail}（當日資產 <strong>${fmtUsd(t.portfolioUsd)}</strong>）</div>
        </div>
      </div>
    `).join('');
  }

  function renderStrategyTable(spy) {
    $('tableModeHint').textContent = state.advancedMode ? '目前顯示：基本版 ＋ 進階學派全部策略' : '目前顯示：基本版（老師 6 標的）';
    const tbody = $('strategyTableBody');
    tbody.innerHTML = state.results.map(r => {
      const isSel = r.planId === state.selectedPlanId;
      const diff = r.finalUsd - spy.finalUsd;
      const scoreCls = r.score >= 70 ? 'score-high' : (r.score >= 55 ? 'score-mid' : 'score-low');
      const atkCount = r.trades.filter(t => t.type === 'attack').length;
      const tierBadge = r.tier === 'advanced' ? '<span class="tier-tag tier-adv">進階</span>' : '';
      return `
        <tr class="strat-row ${isSel ? 'is-selected' : ''}" data-pid="${r.planId}">
          <th scope="row">
            <span style="display:inline-block;inline-size:10px;block-size:10px;border-radius:50%;background:${r.color};margin-inline-end:6px;"></span>
            ${r.name}${tierBadge}
          </th>
          <td data-label="戰力分"><span class="score-pill ${scoreCls}">${r.score} 分</span></td>
          <td data-label="最後拿到"><strong>${fmtUsd(r.finalUsd)}</strong></td>
          <td data-label="贏 SPY" class="${diff >= 0 ? 'pos' : 'neg'}">${diff >= 0 ? '+' : '-'}${fmtWan(Math.abs(diff))}</td>
          <td data-label="每年賺" class="${r.cagrPct >= 0 ? 'pos' : 'neg'}"><strong>${fmtPct(r.cagrPct)}</strong></td>
          <td data-label="最多跌" class="neg">${r.mddPct.toFixed(2)}%</td>
          <td data-label="攻勢">${atkCount > 0 ? `⚡ ${atkCount} 次` : '0 次'}</td>
          <td data-label="調整">
            <button type="button" class="btn" style="padding:0.18rem 0.5rem;font-size:0.75rem;" data-clone="${r.planId}">套用</button>
          </td>
        </tr>
      `;
    }).join('');

    for (const tr of tbody.querySelectorAll('tr.strat-row')) {
      tr.onmouseenter = () => {
        const pid = tr.dataset.pid;
        renderFocusBriefBar(pid);
        if (!state.hiddenPlanIds.has(pid) && state.chartMode !== 'scatter') {
          state.hoverPlanId = pid;
          drawMainChart();
        }
      };
      tr.onmouseleave = () => {
        state.hoverPlanId = null;
        renderFocusBriefBar(state.selectedPlanId);
        if (state.chartMode !== 'scatter') drawMainChart();
      };
      tr.onclick = (e) => {
        const cloneBtn = e.target.closest('[data-clone]');
        if (cloneBtn) {
          e.stopPropagation();
          loadPlanIntoCustom(cloneBtn.dataset.clone);
          return;
        }
        const pid = tr.dataset.pid;
        state.selectedPlanId = pid;
        state.hiddenPlanIds.delete(pid);
        renderLab();
      };
    }
  }

  // 主測試：全部策略 × 逐年最大回撤 MDD 矩陣
  function renderStrategyMddMatrix() {
    const head = $('stratMddHead');
    const body = $('stratMddBody');
    if (!head || !body || !state.results.length) return;
    const years = state.results[0].yearly.map(y => y.year);
    const mode = state.stratMddMode; // 'mdd' | 'both'

    // 找出每一年最抗跌（MDD 數字最大，例如 -4.5% > -33.7%）之值
    const bestByYear = years.map((_, yi) =>
      Math.max(...state.results.map(r => Number(r.yearly[yi]?.mddPct ?? -999)))
    );

    head.innerHTML = `<tr>
      <th>策略名稱</th>
      <th>全期 MDD</th>
      <th>平均年 MDD</th>
      ${years.map(y => `<th>${y.replace(' (至', '<br><small>(至').replace('月)', '月)</small>')}</th>`).join('')}
    </tr>`;

    const cellBg = (v) => {
      if (v <= -30) return 'background:#fecaca;color:#7f1d1d;font-weight:800;';
      if (v <= -20) return 'background:#fee2e2;color:#991b1b;font-weight:700;';
      if (v <= -10) return 'background:#ffedd5;color:#9a3412;';
      return 'background:#f0fdf4;color:#166534;';
    };

    body.innerHTML = state.results.map(r => {
      const isSel = r.planId === state.selectedPlanId;
      const mVals = r.yearly.map(y => Number(y.mddPct || 0));
      const avgMdd = mVals.reduce((a, b) => a + b, 0) / Math.max(1, mVals.length);
      const cells = r.yearly.map((y, yi) => {
        const mv = Number(y.mddPct || 0);
        const isBest = Math.abs(mv - bestByYear[yi]) < 0.01;
        const star = isBest ? '★' : '';
        const tip = `${y.year} 高點 ${y.mddPeakDate || ''} → 低點 ${y.mddTroughDate || ''}`;
        if (mode === 'both') {
          return `<td title="${tip}" style="${cellBg(mv)}line-height:1.25;">
            <div><strong>${star}${mv.toFixed(1)}%</strong></div>
            <div style="font-size:0.69rem;color:${y.returnPct >= 0 ? '#15803d' : '#b91c1c'};">報 ${fmtPct(y.returnPct)}</div>
          </td>`;
        }
        return `<td title="${tip}" style="${cellBg(mv)}${isBest ? 'box-shadow:inset 0 0 0 1.5px #15803d;' : ''}">${star}${mv.toFixed(1)}%</td>`;
      }).join('');

      return `<tr class="strat-row ${isSel ? 'is-selected' : ''}" data-mdd-pid="${r.planId}">
        <th scope="row">
          <span style="display:inline-block;inline-size:9px;block-size:9px;border-radius:50%;background:${r.color};margin-inline-end:5px;"></span>
          ${r.shortName}
        </th>
        <td style="${cellBg(r.mddPct)}"><strong>${r.mddPct.toFixed(1)}%</strong></td>
        <td style="${cellBg(avgMdd)}">${avgMdd.toFixed(1)}%</td>
        ${cells}
      </tr>`;
    }).join('');

    for (const tr of body.querySelectorAll('[data-mdd-pid]')) {
      tr.onmouseenter = () => renderFocusBriefBar(tr.dataset.mddPid);
      tr.onmouseleave = () => renderFocusBriefBar(state.selectedPlanId);
      tr.onclick = () => {
        const pid = tr.dataset.mddPid;
        state.selectedPlanId = pid;
        state.hiddenPlanIds.delete(pid);
        state.chartMode = 'dd';
        for (const b of document.querySelectorAll('[data-chart-mode]')) {
          b.setAttribute('aria-pressed', String(b.dataset.chartMode === 'dd'));
        }
        renderLab();
        $('chartStrategyTitle').scrollIntoView({ behavior: 'smooth', block: 'center' });
      };
    }
  }

  function loadPlanIntoCustom(planId) {
    const src = [state.customPlan, ...state.plans].find(p => p.id === planId);
    if (!src) return;
    if (src.tier === 'advanced' && !state.advancedMode) {
      setAdvancedMode(true);
    }
    state.customPlan.rebalance = src.rebalance || 'YE';
    state.customPlan.mode = src.mode || 'lump';
    state.customPlan.dcaMonths = src.dcaMonths || 36;
    state.customPlan.dcaDipBoost = Boolean(src.dcaDipBoost);
    state.customPlan.weights = {};
    for (const k of ENG.ASSET_KEYS) state.customPlan.weights[k] = Number(src.weights?.[k] || 0);
    state.customPlan.attack = {
      enabled: Boolean(src.attack?.enabled),
      signalMode: src.attack?.signalMode || 'spy',
      dropPct: Number(src.attack?.dropPct || 28),
      cutDefensePct: Number(src.attack?.cutDefensePct || 100),
      buyTarget: src.attack?.buyTarget || 'pro_rata',
      exitMode: src.attack?.exitMode || 'prev_peak',
      entryStyle: src.attack?.entryStyle === 'staged_10' ? 'staged_10' : 'all_in',
      pacing: ENG.normalizePacing(src.attack?.pacing),
      splvAsDefense: src.attack?.splvAsDefense === 'when_no_bond' ? 'when_no_bond' : 'never',
      splvMinGapPct: Number(src.attack?.splvMinGapPct || 0)
    };
    state.selectedPlanId = 'p_live_custom';
    state.hiddenPlanIds.delete('p_live_custom');
    recomputeAll(false);
    renderLab();
  }

  function drawMainChart() {
    const canvas = $('mainCanvas');
    if (!canvas) return;
    const tip = $('chartTooltip');
    if (state.chartMode === 'scatter') {
      scatterHitBoxes = CHARTS.drawScatter(canvas, {
        results: state.results,
        selectedPlanId: hoverScatterPlanId || state.selectedPlanId,
        spyBenchmark: getSpyBenchmarkResult()
      });
      if (hoverScatterPlanId) {
        const hr = state.results.find(r => r.planId === hoverScatterPlanId);
        const hp = getAllActivePlans().find(p => p.id === hoverScatterPlanId) || {};
        if (hr) {
          const mVals = hr.yearly.map(y => ({ yr: y.year, mdd: Number(y.mddPct || 0) }));
          const avgMdd = mVals.reduce((a, b) => a + b.mdd, 0) / Math.max(1, mVals.length);
          const worst = mVals.reduce((w, cur) => (cur.mdd < w.mdd ? cur : w), mVals[0] || { yr: '—', mdd: 0 });
          tip.hidden = false;
          tip.innerHTML =
            `<div style="font-weight:800;color:#fde68a;margin-block-end:3px;">${hr.name}</div>` +
            `<div style="font-size:0.75rem;color:#e2e8f0;margin-block-end:4px;">${ENG.describeStrategyRule(hp)}</div>` +
            `<div style="display:flex;flex-wrap:wrap;gap:8px;font-size:0.75rem;border-block-start:1px solid rgba(255,255,255,0.2);padding-block-start:3px;">` +
            `<span>期末 <strong>${fmtWan(hr.finalUsd)}</strong></span>` +
            `<span>全期 MDD <strong style="color:#fca5a5;">${hr.mddPct.toFixed(1)}%</strong></span>` +
            `<span>最慘 ${worst.yr} <strong style="color:#fca5a5;">${worst.mdd.toFixed(1)}%</strong></span>` +
            `<span>平均年MDD <strong>${avgMdd.toFixed(1)}%</strong></span>` +
            `</div>`;
          return;
        }
      }
      tip.hidden = true;
      return;
    }

    const visibleResults = state.results.filter(r => !state.hiddenPlanIds.has(r.planId));
    const res = CHARTS.drawTimeSeries(canvas, {
      visibleResults,
      selectedPlanId: state.selectedPlanId,
      hoverPlanId: state.hoverPlanId,
      mode: state.chartMode,
      initialCapital: state.initialCapital,
      hoverIndex: state.hoverIndex
    });
    chartHitBounds = res.hitBounds;

    if (state.hoverIndex >= 0 && visibleResults.length && state.hoverIndex < visibleResults[0].chartDates.length) {
      const hi = state.hoverIndex;
      const dt = visibleResults[0].chartDates[hi];
      const yrStr = dt.slice(0, 4);
      const focusRes = visibleResults.find(r => r.planId === (state.hoverPlanId || state.selectedPlanId)) || visibleResults[0];
      const focusPlan = getAllActivePlans().find(p => p.id === focusRes.planId) || {};
      const focusYr = focusRes.yearly.find(y => y.rawYear === yrStr);
      const rowsHtml = visibleResults.slice(0, 6).map(r => {
        const val = state.chartMode === 'nav' ? fmtUsd(r.chartNav[hi]) : `${r.chartDd[hi]}%`;
        const yrObj = r.yearly.find(y => y.rawYear === yrStr);
        const yrMddTxt = yrObj ? ` <span style="color:#fca5a5;font-size:0.71rem;">(${yrStr}MDD ${Number(yrObj.mddPct).toFixed(1)}%)</span>` : '';
        return `<div style="display:flex;justify-content:space-between;gap:10px;align-items:baseline;"><span style="color:${r.color};">● ${r.shortName}</span><span><strong>${val}</strong>${yrMddTxt}</span></div>`;
      }).join('');
      const focusNote = `<div style="margin-block-start:4px;padding-block-start:4px;border-block-start:1px solid rgba(255,255,255,0.2);font-size:0.72rem;color:#cbd5e1;">` +
        `<strong style="color:#fde68a;">${focusRes.shortName}：</strong>${ENG.describeStrategyRule(focusPlan)}` +
        (focusYr ? `<br><span>${yrStr} 報酬 <strong>${fmtPct(focusYr.returnPct)}</strong> · 當年 MDD <strong style="color:#fca5a5;">${Number(focusYr.mddPct).toFixed(1)}%</strong> (${focusYr.mddPeakDate} → ${focusYr.mddTroughDate})</span>` : '') +
        `</div>`;
      tip.hidden = false;
      tip.innerHTML = `<div style="margin-block-end:3px;border-block-end:1px solid rgba(255,255,255,0.2);padding-block-end:2px;"><strong>📅 ${dt}</strong></div>${rowsHtml}${focusNote}`;
    } else {
      tip.hidden = true;
    }
  }

  // =====================================================
  // 🎬 數據驅動 PPT 簡報播放模式（8 頁皆搭配專屬即時圖表！）
  // =====================================================
  function computeG7Cache() {
    const sc7 = DATA.scenarios[0];
    const defaults = ENG.getDefaultPlans();
    const map = {};
    for (const p of defaults) {
      map[p.id] = ENG.runBacktest(DATA, sc7, { ...p, initialCapital: 1000000, useTwd0050: state.useTwd0050 });
    }
    const r82Ief = ENG.runBacktest(DATA, sc7, {
      id: 'tmp82ief', name: '82 IEF', shortName: '82 IEF', color: '#64748b',
      initialCapital: 1000000, rebalance: 'YE', mode: 'lump', weights: { SPY: 80, IEF: 20 }
    });
    const r55Ief = ENG.runBacktest(DATA, sc7, {
      id: 'tmp55ief', name: '55 IEF', shortName: '55 IEF', color: '#64748b',
      initialCapital: 1000000, rebalance: 'YE', mode: 'lump', weights: { SPY: 50, IEF: 50 }
    });
    map.p_82_ief_val = r82Ief.finalUsd;
    map.p_55_ief_val = r55Ief.finalUsd;
    return { sc7, map, defaults };
  }

  function buildSlides() {
    const { sc7, map, defaults } = computeG7Cache();
    const chalStatic = ENG.runBacktest(DATA, sc7, {
      id: 'chal_s', name: '靜態基底', shortName: '靜態基底', color: '#94a3b8',
      initialCapital: 1000000, rebalance: 'YE', mode: 'lump',
      weights: { SPY: 30, TW0050_USD: 30, TBILL: 20, GLD: 20 },
      attack: { enabled: false }
    });
    const chalLive = ENG.runBacktest(DATA, sc7, {
      id: 'chal_l', name: '現場攻勢', shortName: '現場攻勢', color: '#fbbf24',
      initialCapital: 1000000, rebalance: 'YE', mode: 'lump',
      weights: { SPY: 30, TW0050_USD: 30, TBILL: 20, GLD: 20 },
      attack: {
        enabled: state.pptChallengeDrop > 0,
        signalMode: state.pptChallengeDual ? 'dual' : 'spy',
        dropPct: state.pptChallengeDrop || 38,
        cutDefensePct: state.pptChallengeCut,
        buyTarget: state.pptChallengeTarget,
        exitMode: 'prev_peak'
      }
    });

    const pSpy = defaults.find(p => p.id === 'p_spy100');
    const pS4 = defaults.find(p => p.id === 'p_s4_drg38');
    const pGold = defaults.find(p => p.id === 'p_gold_king');
    const pMom = defaults.find(p => p.id === 'p_mom_qqq_attack');
    const groupSweep = DATA.scenarios.slice(0, 4).map(scItem => ({
      label: scItem.shortTitle.split('：')[0],
      subLabel: scItem.periodLabel,
      bars: [
        { label: '全押 SPY', value: ENG.runBacktest(DATA, scItem, { ...pSpy, initialCapital: 1000000 }).finalUsd, color: '#3b82f6' },
        { label: '策略4靜態', value: ENG.runBacktest(DATA, scItem, { ...pS4, initialCapital: 1000000 }).finalUsd, color: '#94a3b8' },
        { label: '黃金王牌', value: ENG.runBacktest(DATA, scItem, { ...pGold, initialCapital: 1000000 }).finalUsd, color: '#f59e0b' },
        { label: '動能王牌', value: ENG.runBacktest(DATA, scItem, { ...pMom, initialCapital: 1000000 }).finalUsd, color: '#a855f7' }
      ]
    }));

    const slides = [
      {
        kicker: '第 1 / 8 頁 · 開場破題',
        title: '2022 年什麼都跌，只有這幾樣撐住',
        caption: '2022 年度報酬：紅負綠正（商品 +19.2%、短債 +1.4%、黃金 -0.8%）',
        script: '大家好，我們是第七組，看 2020 到 2026 年、本金 100 萬美金。先看左圖的 2022 年：股市跟中長債一起大跌，只有商品、短債跟黃金撐住。這代表老師挑這張表很用心，不能只靠單一資產！',
        loadPlanId: 'p_spy100',
        points: [
          { tag: '重點 1', title: '沒有東西能年年第一', num: '2022 年 SPY -18% · 0050 -29%', body: '股市大跌那年，傳統中債 IEF 也跟著跌 15%。' },
          { tag: '重點 2', title: '老師特別放商品的原因', num: 'PDBC 逆勢 +19.2% · 短債 +1.4%', body: '通膨來時，商品跟短債才是真正的保護傘。' }
        ]
      },
      {
        kicker: '第 2 / 8 頁 · 資料查核',
        title: '小發現：老師的 2026 數字只到 12 月 11 號',
        caption: '灰條＝老師原表（12/11）；藍條＝題目要求（11/30）',
        script: '我們先幫大家檢查了右邊的財表：2005 到 2025 年都超準！只有 2026 年那一行是 12 月 11 號的數字，跟題目寫的 11 月底差了一點，我們兩版都算好了。另外 0050 換成美金會有匯差喔。',
        loadPlanId: 'p_0050_100',
        points: [
          { tag: '發現 1', title: '2026 年日期差 11 天', num: 'SPY 原表 +4.2% vs 11月底 +8.3%', body: '12 月初剛好跌一波，我們兩種版本都保留好了。' },
          { tag: '發現 2', title: '0050 要算匯差才公平', num: '2026 原幣 +50.7% · 換美金 +42.7%', body: '題目給的是 100 萬美金，換回美金會少一點匯差。' }
        ]
      },
      {
        kicker: '第 3 / 8 頁 · 問題 A',
        title: '股債搭配能擋股災嗎？可以，但要選短債',
        caption: '100 萬美金放在 82 / 73 / 55 法則：藍條（短債）全部贏灰條（中債）',
        script: '回答第一題：股債搭配能不能擋股災？答案是可以！但看左圖，不管是 82、73 還是 55，配「短債」都比配「中長債」多賺，而且 55 短債中途最多只跌 17%，比全押美股安心太多了。',
        loadPlanId: 'p_73_tbill',
        points: [
          { tag: '比較', title: '短債 3 組全部贏中債', num: `73 短債 ${fmtWan(map.p_73_tbill.finalUsd)} > 中債 ${fmtWan(map.p_73_ief.finalUsd)}`, body: '2022 升息讓中債也跌 24%，短債卻一直領利息。' },
          { tag: '結論', title: '守住本金，大跌才有子彈', num: '55 短債最多只跌 -17.1%', body: '全押美股最多跌 33.7%，配短債比較抱得住。' }
        ]
      },
      {
        kicker: '第 4 / 8 頁 · 問題 B',
        title: '能穩定賺錢嗎？可以，留 30% 現金也贏',
        caption: '每年底帳戶有多少錢（單位：萬美金）',
        script: '回答第二題：能穩定賺錢嗎？可以！像策略 4 台美各半加債券，7 年裡有 6 年賺錢。如果你怕跌、想留 30% 現金慢慢買，遇到跌 20% 再加快買進，最後竟然比一口氣全押美股 SPY 還賺！',
        loadPlanId: 'p_cash_dca_smart',
        points: [
          { tag: '策略 4', title: '波動少一半，7 年賺 6 年', num: `100 萬變 ${fmtWan(map.p_s4_drg38.finalUsd)}`, body: '美股 30%＋0050 30%＋短中債 40%，穩穩往上爬。' },
          { tag: '留現金', title: '抱 30% 現金定期定額', num: `最後 ${fmtWan(map.p_cash_dca_smart.finalUsd)}（贏純 SPY）`, body: '閒置現金先領短債利息，大跌再加快扣款就反超了。' }
        ]
      },
      {
        kicker: '第 5 / 8 頁 · 挑戰書上 -38%',
        title: '為什麼書上說「跌 38% 抄底」，這 7 年都沒觸發？',
        caption: '紅線 -38%：美股 SPY（藍）沒碰到；台股 0050（紅）有跌破！',
        script: '再來我們挑戰書上的規則：大盤跌 38% 才抄底。看左圖，這 7 年美股最慘只跌 33.7%，差一點點完全沒買到！但紅線的 0050 在 2022 年跌破 43%，所以改看台美兩邊誰跌破就買誰，就能撿到便宜。',
        loadPlanId: 'p_s4_drg38',
        points: [
          { tag: '原因 1', title: '美股差一點點沒跌到 38%', num: '2020 年 SPY 最慘 -33.7%', body: '現在央行救市很快，只等 -38% 會錯過好幾次買點。' },
          { tag: '解法', title: '台美兩邊分開看跌幅', num: '2022 年 0050 最慘 -43.1%', body: '誰先跌破就買誰，就能在 2022 底部買到台積電。' }
        ]
      },
      {
        kicker: '第 6 / 8 頁 · 現場玩給你看',
        title: '現場點按鈕：跌多少買、割幾成最賺？',
        caption: '黃線＝有抄底；灰虛線＝死抱不動（橘點＝進場買、綠點＝漲回換回）',
        script: '這一頁可以直接點給大家看！原本跌 38% 只看美股，一槍都沒發，停在 271 萬。現在我點一下「跌 -28%」跟「雙引擎」，黃線馬上噴到 319 萬，多賺快 50 萬！',
        loadPlanId: 'p_gold_king',
        isInteractiveChallenge: true,
        points: [
          { tag: '目前成績', title: `跌 -${state.pptChallengeDrop}% · 割 ${state.pptChallengeCut}% · ${state.pptChallengeDual ? '雙引擎' : '只看美股'}`, num: `最後 ${fmtWan(chalLive.finalUsd)}（${chalLive.score} 分）`, body: `比不動多賺 ${chalLive.finalUsd >= chalStatic.finalUsd ? '+' : ''}${fmtWan(chalLive.finalUsd - chalStatic.finalUsd)}，總共買了 ${chalLive.trades.filter(t => t.type === 'attack').length} 次。` },
          { tag: '建議', title: '抓「跌 28% ~ 30%」最剛好', num: '漲回高點就收割換回防禦', body: '不會太早把錢打光，也不會像 -38% 苦等不到。' }
        ]
      },
      {
        kicker: '第 7 / 8 頁 · 問題 C',
        title: '加什麼能賺更多？黃金 ＋ 跌深抄底！',
        caption: '第七組（100 萬美金起）主力策略最後拿回多少錢與戰力分數',
        script: '回答第三題：要怎麼賺超過大盤？只用老師給的商品，把中債換成黃金、再加跌 28% 抄底，就能拿到 319 萬，贏美股快 70 萬！如果進階再搭動能股 SPMO 並趁大跌買 QQQ，甚至衝到 344 萬！',
        loadPlanId: 'p_mom_qqq_attack',
        points: [
          { tag: '基本版冠軍', title: '黃金王牌（只用老師 6 標的）', num: `最後 ${fmtWan(map.p_gold_king.finalUsd)}（贏純 SPY +69 萬）`, body: '股 60%＋短債 20%＋黃金 20%，大跌 28% 抄底。' },
          { tag: '進階版冠軍', title: '動能 SPMO ＋ 大跌買 QQQ', num: `最後 ${fmtWan(map.p_mom_qqq_attack.finalUsd)}（${map.p_mom_qqq_attack.score} 分第一）`, body: '平常買強勢動能股，大跌割資金去買反彈最快的 QQQ。' }
        ]
      },
      {
        kicker: '第 8 / 8 頁 · 全組別總結',
        title: '不只第七組，四個題目區間全部都贏！',
        caption: '黃金王牌與動能王牌在所有組別區間（1～9 組）都打敗純 SPY',
        script: '最後我們把第 1 組到第 9 組的題目也全部跑過一遍！不管是哪一段時間，這套方法都比全押美股賺更多、跌更少。謝謝大家，後面可以切回網站現場調給老師看！',
        loadPlanId: 'p_gold_king',
        points: [
          { tag: '全區間驗證', title: '1～9 組全部四個題目都領先', num: '賺更多、中途跌更少', body: '遇到空頭低點或 AI 多頭，都能穩穩穿越牛熊。' },
          { tag: '一句話總結', title: '平常穩住，大跌敢買', num: '短債當子彈 · 黃金當盾牌', body: '想現場試其他比例，點右上角就能回實驗室！' }
        ]
      }
    ];

    return { slides, chartCtx: { data: DATA, sc7, results7: map, chalStatic, chalLive, chalDrop: state.pptChallengeDrop, chalDual: state.pptChallengeDual, chalTarget: state.pptChallengeTarget, groupSweep } };
  }

  function renderPpt() {
    const { slides, chartCtx } = buildSlides();
    state.slideIdx = Math.max(0, Math.min(slides.length - 1, state.slideIdx));
    const sl = slides[state.slideIdx];
    if (state.spotlightIdx >= sl.points.length) state.spotlightIdx = 0;

    $('pptCounter').textContent = `投影片 ${state.slideIdx + 1} / ${slides.length}`;
    $('pptDots').innerHTML = slides.map((_, idx) =>
      `<button type="button" class="ppt-dot" data-sidx="${idx}" aria-label="第 ${idx + 1} 頁" ${idx === state.slideIdx ? 'aria-current="step"' : ''}></button>`
    ).join('');
    for (const d of $('pptDots').querySelectorAll('[data-sidx]')) {
      d.onclick = () => { state.slideIdx = Number(d.dataset.sidx); state.spotlightIdx = 0; renderPpt(); };
    }

    $('pptKicker').textContent = sl.kicker;
    $('pptTitle').textContent = sl.title;
    $('pptChartCaption').textContent = sl.caption;
    $('pptScriptBox').innerHTML = `<strong>🎤 照著念：</strong>${sl.script || ''}`;
    $('pptStage').classList.toggle('has-spotlight', state.spotlightIdx >= 0);

    const liveBox = $('pptLiveChallenge');
    if (sl.isInteractiveChallenge) {
      liveBox.hidden = false;
      liveBox.innerHTML = `
        <div style="display:flex;flex-wrap:wrap;gap:0.35rem;align-items:center;">
          ${[38, 30, 28, 20].map(d => `<button type="button" class="chip" data-ppt-drop="${d}" aria-pressed="${state.pptChallengeDrop === d}">跌-${d}%</button>`).join('')}
          ${[50, 75, 95, 100].map(c => `<button type="button" class="chip" data-ppt-cut="${c}" aria-pressed="${state.pptChallengeCut === c}">${c === 95 ? '割95%' : `割${c}%`}</button>`).join('')}
          <button type="button" class="chip" data-ppt-dual="1" aria-pressed="${state.pptChallengeDual}">雙引擎</button>
          ${[['pro_rata', '原股'], ['QQQ', '攻QQQ'], ['SPMO', '攻SPMO']].map(([k, lb]) => `<button type="button" class="chip" data-ppt-target="${k}" aria-pressed="${state.pptChallengeTarget === k}">${lb}</button>`).join('')}
        </div>`;
      for (const b of liveBox.querySelectorAll('[data-ppt-drop]')) b.onclick = () => { state.pptChallengeDrop = Number(b.dataset.pptDrop); renderPpt(); };
      for (const b of liveBox.querySelectorAll('[data-ppt-cut]')) b.onclick = () => { state.pptChallengeCut = Number(b.dataset.pptCut); renderPpt(); };
      for (const b of liveBox.querySelectorAll('[data-ppt-dual]')) b.onclick = () => { state.pptChallengeDual = !state.pptChallengeDual; renderPpt(); };
      for (const b of liveBox.querySelectorAll('[data-ppt-target]')) b.onclick = () => { state.pptChallengeTarget = b.dataset.pptTarget; renderPpt(); };
    } else {
      liveBox.hidden = true;
    }

    $('pptPointsGrid').innerHTML = sl.points.map((pt, idx) => `
      <article class="ppt-point ${state.spotlightIdx === idx ? 'is-spotlight' : ''}" data-ptidx="${idx}" tabindex="0">
        <span class="ppt-point-tag">${pt.tag}</span>
        <h3>${pt.title}</h3>
        <span class="ppt-big-num">${pt.num}</span>
        <p>${pt.body}</p>
      </article>
    `).join('');
    for (const card of $('pptPointsGrid').querySelectorAll('.ppt-point')) {
      card.onclick = () => {
        const idx = Number(card.dataset.ptidx);
        state.spotlightIdx = state.spotlightIdx === idx ? -1 : idx;
        renderPpt();
      };
    }

    CHARTS.drawPptSlideChart($('pptChartCanvas'), state.slideIdx, chartCtx);

    $('btnPptOpenLab').onclick = () => {
      if (sl.loadPlanId) loadPlanIntoCustom(sl.loadPlanId);
      switchView('lab');
    };
  }

  function stepPptForward() {
    const { slides } = buildSlides();
    const sl = slides[state.slideIdx];
    if (state.spotlightIdx >= 0 && state.spotlightIdx < sl.points.length - 1) {
      state.spotlightIdx++;
      renderPpt();
    } else if (state.slideIdx < slides.length - 1) {
      state.slideIdx++;
      state.spotlightIdx = 0;
      renderPpt();
    }
  }

  function stepPptBackward() {
    if (state.spotlightIdx > 0) {
      state.spotlightIdx--;
      renderPpt();
    } else if (state.slideIdx > 0) {
      state.slideIdx--;
      const { slides } = buildSlides();
      state.spotlightIdx = slides[state.slideIdx].points.length - 1;
      renderPpt();
    }
  }

  // 計算 2000–2026 每個單一資產的「當年度日線最大回撤 MDD (%)」
  let _assetAnnualMddCache = null;
  function getAssetAnnualMddMap() {
    if (_assetAnnualMddCache) return _assetAnnualMddCache;
    const keys = ['SPY', 'TW0050_TWD', 'TBILL', 'IEF', 'PDBC', 'GLD', 'TW0050_USD', 'QQQ', 'SPMO', 'SPLV'];
    const map = {};
    const dates = DATA.dates;
    for (let yr = 2000; yr <= 2026; yr++) {
      map[yr] = { dec11: {}, nov30: {} };
      const yrStr = String(yr);
      // 找該年最後一個交易日與前一年最後一個交易日作為起算高點
      let prevEndIdx = -1;
      let startIdx = -1;
      let endDecIdx = -1;
      let endNovIdx = -1;
      for (let i = 0; i < dates.length; i++) {
        const y = dates[i].slice(0, 4);
        if (y < yrStr) prevEndIdx = i;
        else if (y === yrStr) {
          if (startIdx === -1) startIdx = i;
          endDecIdx = i;
          if (dates[i] <= `${yrStr}-11-30`) endNovIdx = i;
        }
      }
      if (startIdx === -1) continue;
      const anchorIdx = prevEndIdx >= 0 ? prevEndIdx : startIdx;
      for (const k of keys) {
        const arr = DATA.series[k];
        if (!arr) continue;
        let peak = arr[anchorIdx];
        let mddDec = 0;
        let mddNov = 0;
        for (let i = startIdx; i <= endDecIdx; i++) {
          if (arr[i] >= peak) peak = arr[i];
          const dd = arr[i] / peak - 1;
          if (dd < mddDec) mddDec = dd;
          if (i <= endNovIdx && dd < mddNov) mddNov = dd;
        }
        map[yr].dec11[k] = Number((mddDec * 100).toFixed(2));
        map[yr].nov30[k] = Number((mddNov * 100).toFixed(2));
      }
    }
    _assetAnnualMddCache = map;
    return map;
  }

  // =====================================================
  // 📊 支線三：跑分圖表總覽 ＆ 歷史視覺化儀表板
  // =====================================================
  function renderHistory() {
    const sc = getScenario();
    $('raceChartTitle').textContent = `🏁 策略跑分排行榜（${sc.shortTitle}）`;

    // 圖 1：策略綜合跑分排行榜（點擊長條可跳回戰情室）
    raceHitBoxes = CHARTS.drawScoreRaceChart($('raceCanvas'), state.results, state.raceMetric);

    // 圖 2：跨 5 大歷史區間對決圖
    const defaults = ENG.getDefaultPlans();
    const pickIds = state.advancedMode
      ? ['p_spy100', 'p_s4_drg38', 'p_gold_king', 'p_mom_qqq_attack']
      : ['p_spy100', 'p_73_ief', 'p_s4_drg38', 'p_gold_king'];
    const pickPlans = pickIds.map(id => defaults.find(p => p.id === id)).filter(Boolean);
    const groups = DATA.scenarios.map(g => ({
      label: g.shortTitle.split('：')[0],
      subLabel: g.periodLabel.replace(' – ', '~'),
      bars: pickPlans.map(p => ({
        label: p.shortName,
        value: ENG.runBacktest(DATA, g, { ...p, initialCapital: 1000000, useTwd0050: state.useTwd0050 }).finalUsd,
        color: p.color
      }))
    }));
    CHARTS.drawGroupedPeriodBars($('allGroupsCanvas'), groups, false);

    // 圖 3：單一年度商品報酬競賽圖
    $('rngHistYear').value = state.histYear;
    $('lblHistYear').textContent = String(state.histYear);
    for (const btn of document.querySelectorAll('[data-yr-preset]')) {
      btn.setAttribute('aria-pressed', String(Number(btn.dataset.yrPreset) === state.histYear));
    }
    const row = DATA.annualTable.find(r => r.year === state.histYear) || DATA.annualTable[DATA.annualTable.length - 1];
    CHARTS.drawAssetYearRaceChart($('yearRaceCanvas'), row, state.advancedMode, state.historyCutoff === 'nov30', false);

    // 圖 4：27 年百萬成長曲線
    CHARTS.drawAsset27YrGrowthChart($('asset27YrCanvas'), DATA, state.advancedMode);

    // 圖 5：動態年度區間 × 資產學派風險報酬氣泡圖
    renderAssetSchoolPanel();

    // 摺疊保留區：學派卡片、全組別數字表、27 年原始表
    const basicSet = new Set(ENG.BASIC_ASSET_KEYS);
    $('schoolGrid').innerHTML = DATA.assets
      .filter(a => state.advancedMode || basicSet.has(a.key))
      .map(a => `
        <article class="school-card" style="border-block-start-color:${a.color};">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:0.4rem;">
            <span class="school-badge">${basicSet.has(a.key) ? '基本版' : '★ 進階學派'} · ${a.school}</span>
            <small style="color:#64748b;font-weight:700;">${a.inception}</small>
          </div>
          <h3 style="margin:0.25rem 0 0.3rem;font-size:0.98rem;">${a.name}</h3>
          <div style="font-size:0.75rem;color:#475569;margin-block-end:0.35rem;">來源：${a.proxyNote}</div>
          <p style="margin:0;font-size:0.83rem;color:#1e293b;">${a.insight}</p>
        </article>
      `).join('');

    const visibleDefaults = defaults.filter(p => state.advancedMode || p.tier !== 'advanced');
    $('allGroupsHead').innerHTML = `<tr><th>策略名稱</th>${DATA.scenarios.map(g => `<th>${g.shortTitle}</th>`).join('')}</tr>`;
    $('allGroupsBody').innerHTML = visibleDefaults.map(p => {
      const cells = DATA.scenarios.map(g => {
        const res = ENG.runBacktest(DATA, g, { ...p, initialCapital: 1000000, useTwd0050: state.useTwd0050 });
        return `<td data-label="${g.shortTitle}"><strong>${fmtWan(res.finalUsd)}</strong> <small>(${res.score}分)</small><br><span class="neg" style="font-size:0.75rem;">MDD ${res.mddPct}%</span></td>`;
      }).join('');
      return `<tr class="strat-row" data-jump-plan="${p.id}"><th scope="row">${p.name}</th>${cells}</tr>`;
    }).join('');
    for (const tr of $('allGroupsBody').querySelectorAll('[data-jump-plan]')) {
      tr.onclick = () => {
        state.selectedPlanId = tr.dataset.jumpPlan;
        state.hiddenPlanIds.delete(tr.dataset.jumpPlan);
        switchView('lab');
      };
    }

    const useNov = state.historyCutoff === 'nov30';
    const hm = state.historyMetric; // 'both' | 'ret' | 'mdd'
    const mddMap = getAssetAnnualMddMap();
    const heatBg = (v) => {
      if (v == null || Number.isNaN(v)) return '';
      if (v >= 30) return 'background:#bbf7d0;color:#14532d;font-weight:800;';
      if (v >= 10) return 'background:#dcfce7;color:#166534;';
      if (v > 0) return 'background:#f0fdf4;color:#15803d;';
      if (v <= -25) return 'background:#fecaca;color:#7f1d1d;font-weight:800;';
      if (v <= -10) return 'background:#fee2e2;color:#991b1b;';
      return 'background:#fef2f2;color:#b91c1c;';
    };
    const mddBg = (v) => {
      if (v == null || Number.isNaN(v)) return '';
      if (v <= -35) return 'background:#fecaca;color:#7f1d1d;font-weight:800;';
      if (v <= -20) return 'background:#fee2e2;color:#991b1b;font-weight:700;';
      if (v <= -10) return 'background:#ffedd5;color:#9a3412;';
      return 'background:#f8fafc;color:#475569;';
    };
    const fmtMdd = (v) => (v != null && !Number.isNaN(v) ? `${Number(v).toFixed(1)}%` : '—');
    $('bigAnnualCaption').textContent = hm === 'mdd'
      ? '單位：%（各標的「當年度日線最大回撤 MDD」；紅底＝跌逾 -20%，深紅＝跌逾 -35%）'
      : hm === 'ret'
        ? '單位：%（各標的年度總報酬率；綠底漲、紅底跌）'
        : '單位：%（上排＝年度報酬；下方紅小字＝當年度盤中最大回撤 MDD，依日收盤價精算）';

    const colKeys = ['SPY', 'TW0050_TWD', 'TBILL', 'IEF', 'PDBC', 'GLD', 'TW0050_USD', 'QQQ', 'SPMO', 'SPLV'];
    $('historyTableBody').innerHTML = DATA.annualTable.map(r => {
      const ext = useNov ? r.expanded_nov30 : r.expanded_dec11;
      const t = r.teacher;
      const is26 = r.year === 2026;
      const isActive = r.year === state.histYear;
      const retVals = [
        useNov && is26 ? ext.SPY : t.SPY,
        useNov && is26 ? ext.TW0050_TWD : t['0050'],
        useNov && is26 ? ext.TBILL : t.TBILL,
        useNov && is26 ? ext.IEF : t.IEF,
        useNov && is26 ? ext.PDBC : t.PDBC,
        useNov && is26 ? ext.GLD : t.GLD,
        ext.TW0050_USD, ext.QQQ, ext.SPMO, ext.SPLV
      ];
      const mddObj = (mddMap[r.year] && (useNov && is26 ? mddMap[r.year].nov30 : mddMap[r.year].dec11)) || {};
      const cellHtml = (retV, k) => {
        const mv = mddObj[k];
        if (hm === 'mdd') return `<td style="${mddBg(mv)}">${fmtMdd(mv)}</td>`;
        if (hm === 'ret') return `<td style="${heatBg(retV)}">${retV != null ? fmtPct(retV) : '—'}</td>`;
        return `<td style="${heatBg(retV)}line-height:1.25;"><div>${retV != null ? fmtPct(retV) : '—'}</div><div style="font-size:0.7rem;color:#991b1b;font-weight:700;">MDD ${fmtMdd(mv)}</div></td>`;
      };
      return `<tr class="strat-row ${isActive ? 'is-selected' : ''}" data-pick-yr="${r.year}" style="${isActive ? 'outline:2px solid #1d4ed8;outline-offset:-2px;' : ''}">
        <th scope="row">${isActive ? '▶ ' : ''}${is26 ? (useNov ? '2026 (11/30)' : '2026 (12/11原表)') : r.year}</th>
        ${retVals.map((rv, idx) => cellHtml(rv, colKeys[idx])).join('')}
      </tr>`;
    }).join('');

    for (const tr of $('historyTableBody').querySelectorAll('[data-pick-yr]')) {
      tr.onclick = () => {
        state.histYear = Number(tr.dataset.pickYr);
        renderHistory();
      };
    }

    // 底部統計列（依目前檢視切換報酬統計／MDD 統計）
    const colExtractors = [
      r => (useNov && r.year === 2026) ? r.expanded_nov30.SPY : r.teacher.SPY,
      r => (useNov && r.year === 2026) ? r.expanded_nov30.TW0050_TWD : r.teacher['0050'],
      r => (useNov && r.year === 2026) ? r.expanded_nov30.TBILL : r.teacher.TBILL,
      r => (useNov && r.year === 2026) ? r.expanded_nov30.IEF : r.teacher.IEF,
      r => (useNov && r.year === 2026) ? r.expanded_nov30.PDBC : r.teacher.PDBC,
      r => (useNov && r.year === 2026) ? r.expanded_nov30.GLD : r.teacher.GLD,
      r => (useNov ? r.expanded_nov30 : r.expanded_dec11).TW0050_USD,
      r => (useNov ? r.expanded_nov30 : r.expanded_dec11).QQQ,
      r => (useNov ? r.expanded_nov30 : r.expanded_dec11).SPMO,
      r => (useNov ? r.expanded_nov30 : r.expanded_dec11).SPLV
    ];
    const mddStats = colKeys.map(k => {
      const mvals = DATA.annualTable.map(r => (mddMap[r.year] && (useNov && r.year === 2026 ? mddMap[r.year].nov30 : mddMap[r.year].dec11)?.[k])).filter(v => v != null && !Number.isNaN(v));
      const avgMdd = mvals.reduce((a, b) => a + b, 0) / Math.max(1, mvals.length);
      const worstMdd = Math.min(...mvals);
      const over20 = mvals.filter(v => v <= -20).length;
      return { avgMdd, worstMdd, over20 };
    });
    const colStats = colExtractors.map(fn => {
      const vals = DATA.annualTable.map(fn).filter(v => v != null && !Number.isNaN(v));
      const avg = vals.reduce((a, b) => a + b, 0) / Math.max(1, vals.length);
      const max = Math.max(...vals);
      const min = Math.min(...vals);
      const winPct = (vals.filter(v => v > 0).length / Math.max(1, vals.length)) * 100;
      return { avg, max, min, winPct };
    });
    const statRow = (title, arr, fn, bg) => `<tr style="background:${bg};font-weight:800;"><th scope="row" style="background:${bg};">${title}</th>${arr.map(fn).join('')}</tr>`;
    $('historyTableFoot').innerHTML = hm === 'mdd'
      ? statRow('平均年MDD', mddStats, s => `<td style="color:#9a3412;">${fmtMdd(s.avgMdd)}</td>`, '#fff7ed') +
        statRow('最慘單年MDD', mddStats, s => `<td style="color:#b91c1c;">${fmtMdd(s.worstMdd)}</td>`, '#fef2f2') +
        statRow('跌逾-20%年數', mddStats, s => `<td style="color:#1e3a8a;">${s.over20} 年</td>`, '#eff6ff')
      : statRow('27年平均', colStats, s => `<td style="color:${s.avg >= 0 ? '#15803d' : '#b91c1c'};">${fmtPct(s.avg)}</td>`, '#f1f5f9') +
        statRow('平均年MDD', mddStats, s => `<td style="color:#9a3412;">${fmtMdd(s.avgMdd)}</td>`, '#fff7ed') +
        statRow('最慘單年MDD', mddStats, s => `<td style="color:#b91c1c;">${fmtMdd(s.worstMdd)}</td>`, '#fef2f2') +
        statRow('上漲勝率', colStats, s => `<td style="color:#1e3a8a;">${s.winPct.toFixed(0)}%</td>`, '#eff6ff');
  }

  // =====================================================
  // 匯出下載（.md 完整保留 27 年原始課堂數據 + 查核報告 / JSON 預覽 / CSV）
  // =====================================================
  function triggerDownload(filename, content, mime) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  function buildStrategyJsonObject() {
    const sel = getSelectedResult();
    const planObj = [state.customPlan, ...state.plans].find(p => p.id === sel.planId) || state.customPlan;
    return {
      schemaVersion: '2.0',
      exportedAt: new Date().toISOString(),
      mode: state.advancedMode ? '進階版（含 QQQ / SPMO / SPLV）' : '基本版（老師 6 標的）',
      scenario: {
        id: state.scenarioId,
        title: getScenario().title,
        startDate: DATA.dates[getScenario().startIdx],
        endDate: DATA.dates[getScenario().endIdx]
      },
      capital: {
        initialUsd: state.initialCapital,
        annualAdditionUsd: state.annualAddition,
        currency0050: state.useTwd0050 ? 'TWD 原幣口徑' : 'USD 真實匯率口徑'
      },
      focusedStrategy: {
        id: planObj.id,
        name: planObj.name,
        humanReadableRule: ENG.describeStrategyRule(planObj),
        executionMode: planObj.mode,
        rebalanceFrequency: planObj.rebalance,
        weightsPercent: planObj.weights,
        dynamicAttack: planObj.attack,
        backtestResult: {
          combatScore: sel.score,
          totalInvestedUsd: sel.totalInvested,
          finalUsd: sel.finalUsd,
          netProfitUsd: sel.netProfitUsd,
          cagrPct: sel.cagrPct,
          mddPct: sel.mddPct,
          sharpe: sel.sharpe,
          calmar: sel.calmar,
          attackTriggers: sel.trades.filter(t => t.type === 'attack').length
        },
        dcaSummary: sel.dcaSummary || null
      }
    };
  }

  function exportMarkdownReport() {
    const sc = getScenario();
    const sel = getSelectedResult();
    const spy = getSpyBenchmarkResult();
    const planObj = [state.customPlan, ...state.plans].find(p => p.id === sel.planId) || state.customPlan;

    const lines = [
      `# 102 課程 PK 競賽完整報告 — ${sc.title}`,
      ``,
      `- **產出日期**：${new Date().toISOString().slice(0, 10)}`,
      `- **回測區間**：\`${DATA.dates[sc.startIdx]}\` 至 \`${DATA.dates[sc.endIdx]}\`（${sc.periodLabel}）`,
      `- **標的模式**：${state.advancedMode ? '進階版（含 QQQ / SPMO / SPLV）' : '基本版（老師 6 標的）'}`,
      `- **投入本金**：${fmtUsd(sel.totalInvested)}（期初 ${fmtUsd(state.initialCapital)}，每年追加 ${fmtUsd(state.annualAddition)}）`,
      `- **聚焦策略**：**${sel.name}**（綜合戰力分數：**${sel.score} 分**）`,
      `- **白話策略說明**：${ENG.describeStrategyRule(planObj)}`,
      ...(planObj.attack?.enabled && planObj.attack?.entryStyle === 'staged_10' ? (() => {
        const pc = ENG.normalizePacing(planObj.attack.pacing);
        return [
          `- **分批 10 份制參數**：首槍 \`${pc.firstUnits}/10\` 份｜冷卻 \`${pc.cooldownTradingDays}\` 交易日｜再跌 \`${pc.deepDropStepPct}%\` 補 \`${pc.deepDropUnits}\` 份｜橫盤微加 \`${pc.sidewaysUnits}\` 份｜反彈 \`+${pc.rightReboundPct}%\`${pc.requireAboveMa60 ? '（需站上 `MA60` 季線）' : ''} 補 \`${pc.rightUnits}\` 份｜最多打 \`${pc.maxDeployUnits}/10\` 份（留 \`${pc.totalUnits - pc.maxDeployUnits}\` 份底倉）｜距前高 \`${pc.nearHighStopPct}%\` 內停手`
        ];
      })() : []),
      ``,
      `### 目前自訂／聚焦策略實際投入比例（自動配平為 100%）`,
      (() => {
        const wMap = getNormalizedWeights(planObj);
        const labels = { SPY: 'SPY 美股', TW0050_USD: '0050 台股', TBILL: '1-3月 T-Bill 短債', IEF: 'IEF 中長債', GLD: 'GLD 黃金', PDBC: 'PDBC 大宗商品', QQQ: 'QQQ 科技', SPMO: 'SPMO 動能', SPLV: 'SPLV 低波' };
        const rows = ENG.ASSET_KEYS
          .filter(k => (planObj.weights?.[k] || 0) > 0 || wMap[k] > 0)
          .map(k => `| ${labels[k] || k} | ${Number(planObj.weights?.[k] || 0)}% | ${wMap[k].toFixed(2)}% |`);
        return [`| 標的 | 輸入比重 | 實際回測比重 |`, `| :--- | ---: | ---: |`, ...rows].join('\n');
      })(),
      ``,
      `## 一、三大競賽問題核心解答`,
      `- **A. 股債共舞的策略，可以應付股災嗎？**\n  ${sc.summaryA}`,
      `- **B. 可以穩定獲利嗎？**\n  ${sc.summaryB}`,
      `- **C. 可以加入何種資產、戰術調整，以獲得超額報酬？**\n  ${sc.summaryC}`,
      ...(sel.dcaSummary ? [
        ``,
        `### 定期定額分期明細（30% 等比例短債現金池 ＋ 逐月進場）`,
        `- **永久保留短債現金墊**：${sel.dcaSummary.cashFloorPct}%（${fmtUsd(sel.dcaSummary.cashFloorUsd)}）`,
        `- **分批進場總池**：${fmtUsd(sel.dcaSummary.dcaPoolUsd)}`,
        `- **原定 / 實際買完本金期數**：原定 ${sel.dcaSummary.plannedMonths} 期，實際 **${sel.dcaSummary.principalMonths} 期**買完本金（${sel.dcaSummary.firstDate} ～ ${sel.dcaSummary.principalEndDate}）；後續 ${sel.dcaSummary.interestReinvestMonths} 個月僅將短債月息滾入股市`,
        `- **平常每期投入金額**：${fmtUsd(sel.dcaSummary.baseMonthlyUsd)}（${Object.entries(sel.dcaSummary.perAssetMonthlyUsd).map(([k, v]) => `${k === 'TW0050_USD' ? '0050' : k} ${fmtUsd(v)}`).join(' ＋ ')}）`,
        `- **股災加速每期投入**：${sel.dcaSummary.boostMultiplier > 1 ? `${fmtUsd(sel.dcaSummary.boostMonthlyUsd)}（共觸發 ${sel.dcaSummary.boostCount} 期）` : '未開啟'}`,
        ``,
        `| 期數 | 扣款日期 | 本次金額 (USD) | 模式 | 當時股市跌幅 | 扣後剩餘短債 | 當日總資產 |`,
        `| :---: | :---: | ---: | :---: | ---: | ---: | ---: |`,
        ...sel.dcaSummary.schedule.map(s => `| 第 ${s.no} 期 | ${s.date} | ${fmtUsd(s.amountUsd)} | ${s.boosted ? '⚡加速' : '一般'} | ${s.marketDdPct}% | ${fmtUsd(s.cashAfterUsd)} | ${fmtUsd(s.portfolioUsd)} |`)
      ] : []),
      ``,
      `## 二、聚焦策略逐年實拿金額 ＆ 當年度最大回撤 MDD`,
      `| 年份 | 年底帳戶實拿 (USD) | 當年度報酬率 | 當年度 MDD | 高低點日期區間 | 戰術動作次數 |`,
      `| :--- | ---: | ---: | ---: | :---: | :---: |`,
      ...sel.yearly.map(y => `| ${y.year} | ${fmtUsd(y.balanceUsd)} | ${fmtPct(y.returnPct)} | ${Number(y.mddPct || 0).toFixed(2)}% | ${y.mddPeakDate || '—'} → ${y.mddTroughDate || '—'} | ${y.tradeCount} |`),
      ``,
      `## 三、同區間策略戰鬥評分排行榜`,
      `| 策略名稱 | 戰鬥評分 | 期末實拿 (USD) | 較純 SPY 差額 | 年化 CAGR | 最大回撤 MDD | 夏普 | 卡瑪 | 攻擊次數 |`,
      `| :--- | :---: | ---: | ---: | ---: | ---: | ---: | ---: | :---: |`,
      ...state.results.map(r => {
        const d = r.finalUsd - spy.finalUsd;
        return `| ${r.name} | ${r.score} | ${fmtUsd(r.finalUsd)} | ${d >= 0 ? '+' : '-'}${fmtUsd(Math.abs(d))} | ${fmtPct(r.cagrPct)} | ${r.mddPct}% | ${r.sharpe} | ${r.calmar} | ${r.trades.filter(t => t.type === 'attack').length} |`;
      }),
      ``,
      `### 主測試：全部策略 × 逐年最大回撤 MDD (%) 矩陣`,
      ...(() => {
        const yrs = state.results[0].yearly.map(y => y.year);
        const header = `| 策略 | 全期 MDD | 平均年 MDD | ${yrs.join(' | ')} |`;
        const sep = `| :--- | ---: | ---: | ${yrs.map(() => '---:').join(' | ')} |`;
        const bodyRows = state.results.map(r => {
          const mv = r.yearly.map(y => Number(y.mddPct || 0));
          const avg = mv.reduce((a, b) => a + b, 0) / Math.max(1, mv.length);
          return `| ${r.shortName} | ${r.mddPct.toFixed(2)}% | ${avg.toFixed(2)}% | ${mv.map(v => `${v.toFixed(2)}%`).join(' | ')} |`;
        });
        return [header, sep, ...bodyRows];
      })(),
      ``,
      `## 四、動態攻勢交易與收割紀錄`,
      ...(sel.trades.length
        ? sel.trades.map(t => `- **${t.date}**【${t.title}】：${t.detail}（當日帳戶：${fmtUsd(t.portfolioUsd)}）`)
        : [`- 本策略於此區間無動態攻擊成交紀錄。`]),
      ``,
      `## 五、右側課堂附表資料來源查核摘要`,
      `- **2026 截止日差異**：課堂原始附表 2026 列數據（SPY \`+4.23%\`、T-Bill \`+3.49%\`、IEF \`-1.05%\`、GLD \`-14.01%\`）經逐日核對為 **2026-12-11 收盤 YTD**；左側題目指定第七組區間至 \`2026/11\`（截至 2026-11-30 SPY 為 \`+8.32%\`）。`,
      `- **掛牌前代理來源**：\`0050\`（2003/06 掛牌，已校正 2025/06/18 一拆四分割）2000–2002 吻合加權價格指數 \`^TWII\`（不含息）；\`1-3月 T-Bill\` 2008 起吻合 \`BIL\`（零利率期扣管理費故微負）；\`IEF\` 2000–2002 吻合 \`VFITX\`；\`PDBC\` 2007–2014 吻合姊妹基金 \`DBC\`；\`GLD\` 2000–2004 為倫敦現貨金價。`,
      ``,
      `## 六、附錄（完整保留）：2000–2026 課堂原始年度報酬率表（單位：%）`,
      `> 左 6 欄為老師／學員整理之原始財表數據一字不刪；右 4 欄為本系統補充之 0050(USD 含匯差) 與三大因子學派（QQQ、SPMO、SPLV）參考數據（2026 年另附 11/30 題目口徑對照列）。`,
      ``,
      `| 年份 | SPY (原表) | 0050 台幣 (原表) | 1-3月 T-Bill (原表) | IEF (原表) | PDBC (原表) | GLD (原表) | 0050 USD (補充) | QQQ 科技 (補充) | SPMO 動能 (補充) | SPLV 低波 (補充) |`,
      `| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |`,
      ...DATA.annualTable.map(r => {
        const t = r.teacher;
        const e = r.expanded_dec11;
        const f = (v) => (v != null ? fmtPct(v) : '—');
        const yrLbl = r.year === 2026 ? '2026 (原表12/11)' : String(r.year);
        return `| ${yrLbl} | ${f(t.SPY)} | ${f(t['0050'])} | ${f(t.TBILL)} | ${f(t.IEF)} | ${f(t.PDBC)} | ${f(t.GLD)} | ${f(e.TW0050_USD)} | ${f(e.QQQ)} | ${f(e.SPMO)} | ${f(e.SPLV)} |`;
      }),
      (() => {
        const n = DATA.annualTable.find(r => r.year === 2026).expanded_nov30;
        const f = (v) => (v != null ? fmtPct(v) : '—');
        return `| 2026 (題目11/30) | ${f(n.SPY)} | ${f(n.TW0050_TWD)} | ${f(n.TBILL)} | ${f(n.IEF)} | ${f(n.PDBC)} | ${f(n.GLD)} | ${f(n.TW0050_USD)} | ${f(n.QQQ)} | ${f(n.SPMO)} | ${f(n.SPLV)} |`;
      })(),
      ``,
      `## 七、附錄：2000–2026 各標的「當年度日線最大回撤 MDD (%)」`,
      `| 年份 | SPY | 0050 台幣 | 1-3月 T-Bill | IEF | PDBC | GLD | 0050 USD | QQQ | SPMO | SPLV |`,
      `| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |`,
      ...(() => {
        const mm = getAssetAnnualMddMap();
        const f = (v) => (v != null ? `${Number(v).toFixed(2)}%` : '—');
        const rowOf = (lbl, o) => `| ${lbl} | ${f(o.SPY)} | ${f(o.TW0050_TWD)} | ${f(o.TBILL)} | ${f(o.IEF)} | ${f(o.PDBC)} | ${f(o.GLD)} | ${f(o.TW0050_USD)} | ${f(o.QQQ)} | ${f(o.SPMO)} | ${f(o.SPLV)} |`;
        return [
          ...DATA.annualTable.map(r => rowOf(r.year === 2026 ? '2026 (至12/11)' : String(r.year), mm[r.year].dec11)),
          rowOf('2026 (至11/30)', mm[2026].nov30)
        ];
      })()
    ];

    triggerDownload(`102課程完整報告_${sc.id}_${sel.planId}.md`, lines.join('\n'), 'text/markdown;charset=utf-8');
  }

  function getNormalizedWeights(planObj) {
    const out = {};
    let sum = 0;
    for (const k of ENG.ASSET_KEYS) sum += Math.max(0, Number(planObj?.weights?.[k] || 0));
    for (const k of ENG.ASSET_KEYS) {
      const raw = Math.max(0, Number(planObj?.weights?.[k] || 0));
      out[k] = sum > 0 ? Number(((raw / sum) * 100).toFixed(2)) : (k === 'SPY' ? 100 : 0);
    }
    return out;
  }

  function csvCell(v) {
    if (v == null || v === '') return '';
    if (typeof v === 'number' && Number.isFinite(v)) return String(v);
    const s = String(v);
    if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
    return s;
  }

  function exportCsvData() {
    const sc = getScenario();
    const sel = getSelectedResult();
    const spy = getSpyBenchmarkResult();
    const allPlans = getAllActivePlans();
    const focusPlan = allPlans.find(p => p.id === sel.planId) || state.customPlan;
    const focusW = getNormalizedWeights(focusPlan);
    const focusAtk = focusPlan.attack || {};
    const targetNameMap = { pro_rata: '原股票比例', SPY: 'SPY', TW0050_USD: '0050', QQQ: 'QQQ', SPMO: 'SPMO' };
    const exitNameMap = { prev_peak: '回到前高', peak_plus_10: '前高再漲+10%', rebound_50: '谷底反彈+50%' };
    const rebNameMap = { YE: '每年底', QE: '每季底', NONE: '不平衡' };
    const modeNameMap = { lump: '單筆投入', cash_dca: '高現金定期定額' };

    const rows = [
      ['題目區間', sc.title, '起日', DATA.dates[sc.startIdx], '迄日', DATA.dates[sc.endIdx], '匯率口徑', state.useTwd0050 ? 'TWD原幣' : 'USD美金'],
      ['期初本金(USD)', state.initialCapital, '每年初追加(USD)', state.annualAddition, '標的模式', state.advancedMode ? '進階版(9標的)' : '基本版(6標的)'],
      [],
      ['=== 一、目前聚焦 / 自訂策略實際配置比例（可直接給 Excel 做圓餅圖或公式） ==='],
      ['策略名稱', sel.name, '投資方式', modeNameMap[focusPlan.mode] || focusPlan.mode, '再平衡', rebNameMap[focusPlan.rebalance] || focusPlan.rebalance],
      ['標的', 'SPY', '0050', '1-3月T-Bill', 'IEF', 'GLD', 'PDBC', 'QQQ', 'SPMO', 'SPLV', '合計'],
      [
        '滑桿原始輸入(%)',
        ...ENG.ASSET_KEYS.map(k => Number(focusPlan.weights?.[k] || 0)),
        ENG.ASSET_KEYS.reduce((a, k) => a + Number(focusPlan.weights?.[k] || 0), 0)
      ],
      [
        '實際回測配比(%)',
        ...ENG.ASSET_KEYS.map(k => focusW[k]),
        Number(ENG.ASSET_KEYS.reduce((a, k) => a + focusW[k], 0).toFixed(2))
      ],
      [
        '期初分配金額(USD)',
        ...ENG.ASSET_KEYS.map(k => Math.round(state.initialCapital * focusW[k] / 100)),
        Math.round(state.initialCapital)
      ],
      [
        '動態攻勢設定',
        focusPlan.mode === 'cash_dca' ? `保留${focusW.TBILL}%短債 / 分${focusPlan.dcaMonths || 36}月DCA` : (focusAtk.enabled ? '已啟用' : '未啟用'),
        '監控訊號', focusAtk.enabled ? (focusAtk.signalMode === 'dual' ? '台美雙引擎' : '單看SPY') : '—',
        '觸發跌幅(%)', focusAtk.enabled ? -Number(focusAtk.dropPct || 0) : '—',
        '割防禦比例(%)', focusAtk.enabled ? Number(focusAtk.cutDefensePct || 0) : '—',
        '轉買標的', focusAtk.enabled ? (targetNameMap[focusAtk.buyTarget] || focusAtk.buyTarget) : '—',
        '收割條件', focusAtk.enabled ? (exitNameMap[focusAtk.exitMode] || focusAtk.exitMode) : '—',
        '進場節奏', focusAtk.enabled ? (focusAtk.entryStyle === 'staged_10' ? '分批10份制' : '一次打完') : '—',
        'SPLV防守規則', focusAtk.splvAsDefense === 'when_no_bond' ? (ENG.isSplvDefenseActive(focusPlan, focusPlan.weights) ? `無債啟用(少跌≥${Number(focusAtk.splvMinGapPct || 0)}%)` : '已設但有債未啟用') : '視為股票'
      ],
      ...(focusAtk.enabled && focusAtk.entryStyle === 'staged_10' ? (() => {
        const pc = ENG.normalizePacing(focusAtk.pacing);
        return [[
          '分批10份制參數',
          '首槍份數', pc.firstUnits,
          '冷卻交易日', pc.cooldownTradingDays,
          '再跌門檻(%)', pc.deepDropStepPct,
          '深跌補份', pc.deepDropUnits,
          '橫盤補份', pc.sidewaysUnits,
          '右側反彈(%)', pc.rightReboundPct,
          '右側補份', pc.rightUnits,
          '需站上MA60', pc.requireAboveMa60 ? '是' : '否',
          '上限份數', pc.maxDeployUnits,
          '近高停手(%)', pc.nearHighStopPct
        ]];
      })() : []),
      ...(sel.dcaSummary ? [
        ['定期定額現金墊(USD)', sel.dcaSummary.cashFloorUsd, '分批總池(USD)', sel.dcaSummary.dcaPoolUsd, '預計期數(月)', sel.dcaSummary.plannedMonths, '買完本金期數', sel.dcaSummary.principalMonths, '後續月息滾入期數', sel.dcaSummary.interestReinvestMonths, '平常每期(USD)', sel.dcaSummary.baseMonthlyUsd, '加速每期(USD)', sel.dcaSummary.boostMonthlyUsd]
      ] : []),
      [],
      ['=== 二、同區間所有策略排行榜（含各策略完整資產比例與攻勢參數） ==='],
      [
        '策略代碼', '策略名稱', '版本', '投資方式', '再平衡',
        'SPY(%)', '0050(%)', 'T-Bill(%)', 'IEF(%)', 'GLD(%)', 'PDBC(%)', 'QQQ(%)', 'SPMO(%)', 'SPLV(%)',
        '現金墊(USD)', '預計期數', '實際期數', '平常每期(USD)', '加速每期(USD)',
        '啟用攻勢', '監控訊號', '觸發跌幅(%)', '割防禦(%)', '轉買標的', '收割條件', '進場節奏', 'SPLV防守',
        '戰力分', '總投入美金', '期末實拿美金', '淨利美金', '較純SPY差額', '總報酬(%)', '年化CAGR(%)', '最大回撤MDD(%)', '夏普', '卡瑪', '攻擊次數', '白話策略說明'
      ]
    ];

    for (const r of state.results) {
      const pObj = allPlans.find(p => p.id === r.planId) || {};
      const nw = getNormalizedWeights(pObj);
      const atk = pObj.attack || {};
      const ds = r.dcaSummary;
      rows.push([
        r.planId, r.name, r.tier === 'advanced' ? '進階' : '基本',
        modeNameMap[pObj.mode] || pObj.mode || '單筆投入',
        rebNameMap[pObj.rebalance] || pObj.rebalance || '每年底',
        ...ENG.ASSET_KEYS.map(k => nw[k]),
        ds ? ds.cashFloorUsd : '', ds ? ds.plannedMonths : '', ds ? ds.actualMonths : '', ds ? ds.baseMonthlyUsd : '', ds ? ds.boostMonthlyUsd : '',
        atk.enabled ? '是' : '否',
        atk.enabled ? (atk.signalMode === 'dual' ? '台美雙引擎' : '單看SPY') : '',
        atk.enabled ? -Number(atk.dropPct || 0) : '',
        atk.enabled ? Number(atk.cutDefensePct || 0) : '',
        atk.enabled ? (targetNameMap[atk.buyTarget] || atk.buyTarget) : '',
        atk.enabled ? (exitNameMap[atk.exitMode] || atk.exitMode) : '',
        atk.enabled ? (atk.entryStyle === 'staged_10' ? '分批10份制' : '一次打完') : '',
        atk.splvAsDefense === 'when_no_bond' ? (ENG.isSplvDefenseActive(pObj, pObj.weights) ? '無債啟用' : '有債未啟用') : '',
        r.score, r.totalInvested, r.finalUsd, r.netProfitUsd, r.finalUsd - spy.finalUsd,
        r.totalReturnPct, r.cagrPct, r.mddPct, r.sharpe, r.calmar,
        r.trades.filter(t => t.type === 'attack').length,
        ENG.describeStrategyRule(pObj)
      ]);
    }

    if (sel.dcaSummary) {
      rows.push(
        [],
        ['=== 定期定額逐期扣款明細 ===', sel.name],
        ['期數', '扣款日期', '本次投入(USD)', '是否加速', '當時股市跌幅(%)', 'SPY買入(USD)', '0050買入(USD)', '其他買入(USD)', '扣後剩餘短債(USD)', '當日總資產(USD)']
      );
      for (const s of sel.dcaSummary.schedule) {
        const spyBuy = s.split?.SPY || 0;
        const twBuy = s.split?.TW0050_USD || 0;
        const otherBuy = Object.entries(s.split || {}).filter(([k]) => k !== 'SPY' && k !== 'TW0050_USD').reduce((a, [, v]) => a + v, 0);
        const modeTxt = s.no > sel.dcaSummary.principalMonths ? '月息滾入' : (s.boosted ? '加速3.5倍' : '一般');
        rows.push([s.no, s.date, s.amountUsd, modeTxt, s.marketDdPct, spyBuy, twBuy, otherBuy, s.cashAfterUsd, s.portfolioUsd]);
      }
    }

    const yrsForMatrix = state.results[0]?.yearly.map(y => y.year) || [];
    rows.push(
      [],
      ['=== 全部策略 × 逐年最大回撤 MDD (%) 矩陣 ==='],
      ['策略名稱', '全期MDD(%)', '平均年MDD(%)', ...yrsForMatrix.map(y => `${y}_MDD(%)`)]
    );
    for (const r of state.results) {
      const mVals = r.yearly.map(y => Number(y.mddPct || 0));
      const avgMdd = Number((mVals.reduce((a, b) => a + b, 0) / Math.max(1, mVals.length)).toFixed(2));
      rows.push([r.name, r.mddPct, avgMdd, ...mVals]);
    }

    rows.push(
      [],
      ['=== 三、目前聚焦策略逐年實拿金額 ＆ 當年度 MDD ===', sel.name],
      ['年份', '年底實拿美金(USD)', '當年度報酬(%)', '當年度MDD(%)', '當年高點日', '當年低點日', '當年戰術次數']
    );
    for (const y of sel.yearly) {
      rows.push([y.year, y.balanceUsd, y.returnPct, y.mddPct, y.mddPeakDate || '', y.mddTroughDate || '', y.tradeCount]);
    }

    rows.push(
      [],
      ['=== 四、目前聚焦策略動態攻勢交易明細 ===', sel.name],
      ['日期', '動作類型', '標題', '說明', '異動金額(USD)', '當日總資產(USD)']
    );
    if (sel.trades.length) {
      for (const t of sel.trades) {
        rows.push([t.date, t.type === 'harvest' ? '收割換回' : '發動抄底', t.title, t.detail, t.amountUsd || 0, t.portfolioUsd]);
      }
    } else {
      rows.push(['—', '無觸發', '期間無動態攻擊成交', '', 0, sel.finalUsd]);
    }

    rows.push(
      [],
      ['=== 五、原始 2000-2026 課堂附表（完整保留） ==='],
      ['年份', 'SPY(%)', '0050台幣原表(%)', '1-3月T-Bill(%)', 'IEF(%)', 'PDBC(%)', 'GLD(%)', '0050美金補充(%)', 'QQQ科技(%)', 'SPMO動能(%)', 'SPLV低波(%)']
    );
    for (const r of DATA.annualTable) {
      const t = r.teacher, e = r.expanded_dec11;
      rows.push([r.year === 2026 ? '2026(原表12/11)' : r.year, t.SPY, t['0050'], t.TBILL, t.IEF, t.PDBC, t.GLD, e.TW0050_USD, e.QQQ, e.SPMO, e.SPLV]);
    }
    const nov26 = DATA.annualTable.find(r => r.year === 2026).expanded_nov30;
    rows.push(['2026(題目11/30)', nov26.SPY, nov26.TW0050_TWD, nov26.TBILL, nov26.IEF, nov26.PDBC, nov26.GLD, nov26.TW0050_USD, nov26.QQQ, nov26.SPMO, nov26.SPLV]);

    const csvText = '\uFEFF' + rows.map(r => r.map(csvCell).join(',')).join('\r\n');
    triggerDownload(`102課程完整數據_${sc.id}.csv`, csvText, 'text/csv;charset=utf-8');
  }

  // =====================================================
  // 事件綁定與初始化
  // =====================================================
  function bindLightDismiss(dlg) {
    if (!('closedBy' in HTMLDialogElement.prototype)) {
      const outside = (e, d) => {
        const r = d.getBoundingClientRect();
        return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      };
      let pressedOut = false;
      dlg.addEventListener('pointerdown', (e) => { pressedOut = outside(e, dlg); });
      dlg.addEventListener('pointerup', (e) => { if (pressedOut && outside(e, dlg)) dlg.close(); });
    }
  }

  function renderAssetSchoolPanel() {
    const startYr = state.schoolStartYr;
    const endYr = state.schoolEndYr;
    const excl = state.schoolExcludeYears;
    const exclSorted = [...excl].sort((a, b) => a - b);
    const exclTxt = exclSorted.length ? `（排除 ${exclSorted.join('、')}）` : '';

    $('lblSchoolStart').textContent = String(startYr);
    $('lblSchoolEnd').textContent = String(endYr);
    $('rngSchoolStart').value = String(startYr);
    $('rngSchoolEnd').value = String(endYr);
    $('chkSchoolGhost').checked = Boolean(state.schoolShowGhost);
    $('assetSchoolTitle').textContent = `🎯 資產學派風險報酬氣泡圖（${startYr}–${endYr}${exclTxt}）`;

    for (const btn of document.querySelectorAll('[data-school-excl]')) {
      btn.setAttribute('aria-pressed', String(excl.has(Number(btn.dataset.schoolExcl))));
    }
    const isPreset = (p) => {
      if (p === 'full') return startYr === 2000 && endYr === 2026 && excl.size === 0;
      if (p === 'no_2426') return startYr === 2000 && endYr === 2023 && excl.size === 0;
      if (p === 'no_2025_end') return startYr === 2000 && endYr === 2024 && excl.size === 0;
      if (p === 'skip_2025') return startYr === 2000 && endYr === 2026 && excl.size === 1 && excl.has(2025);
      if (p === 'post_gfc') return startYr === 2010 && endYr === 2023 && excl.size === 0;
      return false;
    };
    for (const btn of document.querySelectorAll('[data-school-preset]')) {
      btn.setAttribute('aria-pressed', String(isPreset(btn.dataset.schoolPreset)));
    }

    const stats = CHARTS.drawAssetSchoolScatter($('assetSchoolCanvas'), DATA, state.advancedMode, {
      startYr,
      endYr,
      excludeYears: excl,
      showGhost: state.schoolShowGhost
    }) || [];

    const panel = $('schoolDeltaPanel');
    if (!panel) return;
    const isBaseline = startYr === 2000 && endYr === 2026 && excl.size === 0;
    const sorted = [...stats].sort((a, b) => isBaseline ? (b.cagr - a.cagr) : (a.diffCagr - b.diffCagr));
    const headTxt = isBaseline
      ? `<div style="font-weight:800;color:#0f172a;">📊 2000–2026 基準年化排行</div><div style="font-size:0.74rem;color:#64748b;margin-block-end:0.2rem;">點上方「扣 0050 近3年」或「排除 2025 一年」，立刻看哪些資產跌下神壇！</div>`
      : `<div style="font-weight:800;color:#0f172a;">📉 與全 27 年基準相比變化</div><div style="font-size:0.74rem;color:#64748b;margin-block-end:0.2rem;">依年化差額由掉最多排到升最多（共 ${stats[0]?.dayCount || 0} 交易日）</div>`;

    panel.innerHTML = headTxt + sorted.map(st => {
      const shortNm = st.name.split(' ')[0];
      const deltaBadge = isBaseline
        ? `<span style="font-size:0.73rem;color:#475569;">波動 ${st.vol.toFixed(1)}%</span>`
        : `<span class="${st.diffCagr >= 0 ? 'pos' : 'neg'}" style="font-size:0.74rem;font-weight:800;">${st.diffCagr >= 0 ? '+' : ''}${st.diffCagr.toFixed(2)} pp</span>`;
      const subTxt = isBaseline
        ? ''
        : `<div style="font-size:0.7rem;color:#64748b;">原 ${st.baseCagr.toFixed(1)}% → 現 ${st.cagr.toFixed(1)}%｜波動 ${st.vol.toFixed(1)}%</div>`;
      return `<div class="delta-row">
        <div style="min-inline-size:0;">
          <div style="font-weight:800;color:#0f172a;">
            <span style="display:inline-block;inline-size:8px;block-size:8px;border-radius:50%;background:${st.color};margin-inline-end:4px;"></span>${st.isAdv ? '★' : ''}${shortNm}
          </div>
          ${subTxt}
        </div>
        <div style="text-align:end;white-space:nowrap;">
          <div style="font-weight:800;color:${st.cagr >= 0 ? '#0f172a' : '#b91c1c'};">${st.cagr.toFixed(2)}%</div>
          ${deltaBadge}
        </div>
      </div>`;
    }).join('');
  }

  function initControls() {
    for (const btn of document.querySelectorAll('.nav-btn[data-view]')) {
      btn.onclick = () => switchView(btn.dataset.view);
    }

    $('btnModeBasic').onclick = () => setAdvancedMode(false);
    $('btnModeAdvanced').onclick = () => setAdvancedMode(true);
    for (const btn of document.querySelectorAll('[data-adv-preset]')) {
      btn.onclick = () => loadPlanIntoCustom(btn.dataset.advPreset);
    }

    $('btnJumpStratMdd').onclick = () => {
      $('stratAnnualMddCard').scrollIntoView({ behavior: 'smooth', block: 'start' });
    };
    for (const btn of document.querySelectorAll('[data-strat-mdd-mode]')) {
      btn.onclick = () => {
        state.stratMddMode = btn.dataset.stratMddMode;
        for (const b of document.querySelectorAll('[data-strat-mdd-mode]')) b.setAttribute('aria-pressed', String(b === btn));
        renderStrategyMddMatrix();
      };
    }
    $('btnExportStratMddCsv').onclick = () => {
      const sc = getScenario();
      const yrs = state.results[0]?.yearly.map(y => y.year) || [];
      const rows = [
        ['主測試：全部策略 × 逐年最大回撤 MDD (%) 矩陣', sc.title, '起日', DATA.dates[sc.startIdx], '迄日', DATA.dates[sc.endIdx]],
        ['策略名稱', '全期MDD(%)', '平均年MDD(%)', '最慘單年MDD(%)', ...yrs.map(y => `${y}_MDD(%)`), ...yrs.map(y => `${y}_報酬(%)`)]
      ];
      for (const r of state.results) {
        const mVals = r.yearly.map(y => Number(y.mddPct || 0));
        const rVals = r.yearly.map(y => Number(y.returnPct || 0));
        const avgMdd = Number((mVals.reduce((a, b) => a + b, 0) / Math.max(1, mVals.length)).toFixed(2));
        const worstMdd = Number(Math.min(...mVals).toFixed(2));
        rows.push([r.name, r.mddPct, avgMdd, worstMdd, ...mVals, ...rVals]);
      }
      const csvText = '\uFEFF' + rows.map(r => r.map(csvCell).join(',')).join('\r\n');
      triggerDownload(`主測試_策略逐年MDD矩陣_${sc.id}.csv`, csvText, 'text/csv;charset=utf-8');
    };
    $('btnExportMd').onclick = exportMarkdownReport;
    $('btnExportCsv').onclick = exportCsvData;
    $('btnExportAnnualCsv').onclick = () => {
      const mm = getAssetAnnualMddMap();
      const cks = ['SPY', 'TW0050_TWD', 'TBILL', 'IEF', 'PDBC', 'GLD', 'TW0050_USD', 'QQQ', 'SPMO', 'SPLV'];
      const rows = [
        ['=== 一、2000-2026 各標的年度報酬率 (%) ==='],
        ['年份', 'SPY_原表(%)', '0050_原表台幣(%)', '1-3月T-Bill_原表(%)', 'IEF_原表(%)', 'PDBC_原表(%)', 'GLD_原表(%)', '0050_USD含匯差(%)', 'QQQ_美國高科技(%)', 'SPMO_動能(%)', 'SPLV_低波動(%)']
      ];
      for (const r of DATA.annualTable) {
        const t = r.teacher, e = r.expanded_dec11;
        rows.push([r.year === 2026 ? '2026(原表12/11)' : r.year, t.SPY, t['0050'], t.TBILL, t.IEF, t.PDBC, t.GLD, e.TW0050_USD, e.QQQ, e.SPMO, e.SPLV]);
      }
      const n = DATA.annualTable.find(r => r.year === 2026).expanded_nov30;
      rows.push(['2026(題目11/30)', n.SPY, n.TW0050_TWD, n.TBILL, n.IEF, n.PDBC, n.GLD, n.TW0050_USD, n.QQQ, n.SPMO, n.SPLV]);
      rows.push(
        [],
        ['=== 二、2000-2026 各標的當年度最大回撤 MDD (%)（依日收盤價精算） ==='],
        ['年份', 'SPY_MDD(%)', '0050台幣_MDD(%)', 'T-Bill_MDD(%)', 'IEF_MDD(%)', 'PDBC_MDD(%)', 'GLD_MDD(%)', '0050USD_MDD(%)', 'QQQ_MDD(%)', 'SPMO_MDD(%)', 'SPLV_MDD(%)']
      );
      for (const r of DATA.annualTable) {
        rows.push([r.year === 2026 ? '2026(至12/11)' : r.year, ...cks.map(k => mm[r.year].dec11[k])]);
      }
      rows.push(['2026(至11/30)', ...cks.map(k => mm[2026].nov30[k])]);
      const csvText = '\uFEFF' + rows.map(r => r.map(csvCell).join(',')).join('\r\n');
      triggerDownload('2000_2026_各標的年度漲跌與MDD大表.csv', csvText, 'text/csv;charset=utf-8');
    };

    const jsonDlg = $('jsonDialog');
    $('btnPreviewJson').onclick = () => {
      $('jsonPreviewBox').textContent = JSON.stringify(buildStrategyJsonObject(), null, 2);
      jsonDlg.showModal();
    };
    $('btnCopyJson').onclick = () => {
      navigator.clipboard?.writeText($('jsonPreviewBox').textContent);
      $('btnCopyJson').textContent = '✅ 已複製！';
      setTimeout(() => { $('btnCopyJson').textContent = '📋 複製 JSON'; }, 1600);
    };
    $('btnDownloadJson').onclick = () => {
      triggerDownload('102課程_策略設定.json', $('jsonPreviewBox').textContent, 'application/json;charset=utf-8');
    };
    bindLightDismiss(jsonDlg);

    const ruleDlg = $('ruleDialog');
    $('btnOpenGuide').onclick = () => ruleDlg.showModal();
    bindLightDismiss(ruleDlg);

    buildWeightSliders();

    $('btnNormalizeWeights').onclick = () => {
      const keys = getActiveAssetKeys();
      const sum = keys.reduce((a, k) => a + Number(state.customPlan.weights[k] || 0), 0);
      if (sum <= 0) state.customPlan.weights.SPY = 100;
      else {
        let running = 0, maxKey = keys[0];
        for (const k of keys) if ((state.customPlan.weights[k] || 0) > (state.customPlan.weights[maxKey] || 0)) maxKey = k;
        for (const k of keys) {
          const norm = Math.round((Number(state.customPlan.weights[k] || 0) / sum) * 100);
          state.customPlan.weights[k] = norm;
          running += norm;
        }
        state.customPlan.weights[maxKey] += (100 - running);
      }
      state.selectedPlanId = 'p_live_custom';
      recomputeAll(false);
      renderLab();
    };

    $('inpInitial').onchange = (e) => { state.initialCapital = Math.max(10000, Number(e.target.value) || 1000000); recomputeAll(false); renderLab(); };
    $('inpAddition').onchange = (e) => { state.annualAddition = Math.max(0, Number(e.target.value) || 0); recomputeAll(false); renderLab(); };
    $('selCurrencyMode').onchange = (e) => { state.useTwd0050 = e.target.value === 'twd'; recomputeAll(false); renderLab(); };
    $('selExecMode').onchange = (e) => {
      state.customPlan.mode = e.target.value;
      if (state.customPlan.mode === 'cash_dca' && (state.customPlan.weights.TBILL || 0) < 10) state.customPlan.weights.TBILL = 30;
      state.selectedPlanId = 'p_live_custom';
      recomputeAll(false);
      renderLab();
    };
    $('selRebalance').onchange = (e) => { state.customPlan.rebalance = e.target.value; state.selectedPlanId = 'p_live_custom'; recomputeAll(false); renderLab(); };
    $('inpDcaMonths').onchange = (e) => { state.customPlan.dcaMonths = Math.max(6, Math.min(120, Number(e.target.value) || 36)); state.selectedPlanId = 'p_live_custom'; recomputeAll(false); renderLab(); };
    $('chkDcaBoost').onchange = (e) => { state.customPlan.dcaDipBoost = e.target.checked; state.selectedPlanId = 'p_live_custom'; recomputeAll(false); renderLab(); };

    // 攻勢控制
    $('chkAttackEnabled').onchange = (e) => { state.customPlan.attack.enabled = e.target.checked; state.selectedPlanId = 'p_live_custom'; recomputeAll(false); renderLab(); };
    $('selSignalMode').onchange = (e) => { state.customPlan.attack.signalMode = e.target.value; state.selectedPlanId = 'p_live_custom'; recomputeAll(false); renderLab(); };
    $('rngDropPct').oninput = (e) => { state.customPlan.attack.enabled = true; state.customPlan.attack.dropPct = Number(e.target.value); state.selectedPlanId = 'p_live_custom'; recomputeAll(false); renderLab(); };
    for (const btn of document.querySelectorAll('[data-drop-chip]')) {
      btn.onclick = () => {
        const d = Number(btn.dataset.dropChip);
        state.customPlan.attack.enabled = d > 0;
        if (d > 0) state.customPlan.attack.dropPct = d;
        state.selectedPlanId = 'p_live_custom';
        recomputeAll(false);
        renderLab();
      };
    }
    for (const btn of document.querySelectorAll('[data-cut-chip]')) {
      btn.onclick = () => {
        state.customPlan.attack.enabled = true;
        state.customPlan.attack.cutDefensePct = Number(btn.dataset.cutChip);
        state.selectedPlanId = 'p_live_custom';
        recomputeAll(false);
        renderLab();
      };
    }
    for (const btn of document.querySelectorAll('[data-entry-style]')) {
      btn.onclick = () => {
        state.customPlan.attack.enabled = true;
        state.customPlan.attack.entryStyle = btn.dataset.entryStyle === 'staged_10' ? 'staged_10' : 'all_in';
        if (!state.customPlan.attack.pacing) state.customPlan.attack.pacing = { ...ENG.DEFAULT_PACING };
        state.selectedPlanId = 'p_live_custom';
        recomputeAll(false);
        renderLab();
      };
    }
    const updatePacingField = (key, raw, isBool = false) => {
      const cur = ENG.normalizePacing(state.customPlan.attack.pacing);
      cur[key] = isBool ? Boolean(raw) : Number(raw);
      state.customPlan.attack.pacing = ENG.normalizePacing(cur);
      state.customPlan.attack.enabled = true;
      state.customPlan.attack.entryStyle = 'staged_10';
      state.selectedPlanId = 'p_live_custom';
      recomputeAll(false);
      renderLab();
    };
    $('inpPacingFirst').onchange = (e) => updatePacingField('firstUnits', e.target.value);
    $('inpPacingCooldown').onchange = (e) => updatePacingField('cooldownTradingDays', e.target.value);
    $('inpPacingMaxUnits').onchange = (e) => updatePacingField('maxDeployUnits', e.target.value);
    $('inpPacingNearHigh').onchange = (e) => updatePacingField('nearHighStopPct', e.target.value);
    $('inpPacingDropStep').onchange = (e) => updatePacingField('deepDropStepPct', e.target.value);
    $('inpPacingDropUnits').onchange = (e) => updatePacingField('deepDropUnits', e.target.value);
    $('inpPacingSideUnits').onchange = (e) => updatePacingField('sidewaysUnits', e.target.value);
    $('inpPacingRightReb').onchange = (e) => updatePacingField('rightReboundPct', e.target.value);
    $('inpPacingRightUnits').onchange = (e) => updatePacingField('rightUnits', e.target.value);
    $('chkPacingMa60').onchange = (e) => updatePacingField('requireAboveMa60', e.target.checked, true);
    $('selBuyTarget').onchange = (e) => { state.customPlan.attack.buyTarget = e.target.value; state.selectedPlanId = 'p_live_custom'; recomputeAll(false); renderLab(); };
    $('selExitMode').onchange = (e) => { state.customPlan.attack.exitMode = e.target.value; state.selectedPlanId = 'p_live_custom'; recomputeAll(false); renderLab(); };
    $('selSplvDefense').onchange = (e) => {
      state.customPlan.attack.splvAsDefense = e.target.value === 'when_no_bond' ? 'when_no_bond' : 'never';
      state.selectedPlanId = 'p_live_custom';
      recomputeAll(false);
      renderLab();
    };
    $('inpSplvMinGap').onchange = (e) => {
      state.customPlan.attack.splvMinGapPct = Math.max(0, Math.min(25, Number(e.target.value) || 0));
      state.selectedPlanId = 'p_live_custom';
      recomputeAll(false);
      renderLab();
    };

    $('btnSaveCustomPlan').onclick = () => {
      const nameInput = prompt('請為這組自訂戰術命名：', `自訂戰術 #${state.plans.length - 10}`);
      if (!nameInput) return;
      const palette = ['#e11d48', '#7c3aed', '#059669', '#ea580c', '#0284c7'];
      const newId = 'p_saved_' + Date.now();
      const cloned = JSON.parse(JSON.stringify(state.customPlan));
      cloned.id = newId;
      cloned.tier = state.advancedMode ? 'advanced' : 'basic';
      cloned.shortName = nameInput.slice(0, 10);
      cloned.name = nameInput;
      cloned.color = palette[state.plans.length % palette.length];
      state.plans.unshift(cloned);
      state.selectedPlanId = newId;
      state.hiddenPlanIds.delete(newId);
      recomputeAll(false);
      renderLab();
    };

    $('btnCopyContract').onclick = () => {
      navigator.clipboard?.writeText(ENG.describeStrategyRule(state.customPlan));
      $('btnCopyContract').textContent = '✅ 已複製';
      setTimeout(() => { $('btnCopyContract').textContent = '📋 複製文字'; }, 1600);
    };

    // 圖例快捷
    $('btnLegendCompact').onclick = () => { applyCompactLegendPreset(); renderLab(); };
    $('btnLegendAll').onclick = () => { state.hiddenPlanIds.clear(); renderLab(); };

    // 圖表視角切換
    for (const btn of document.querySelectorAll('[data-chart-mode]')) {
      btn.onclick = () => {
        state.chartMode = btn.dataset.chartMode;
        for (const b of document.querySelectorAll('[data-chart-mode]')) b.setAttribute('aria-pressed', String(b === btn));
        renderLegendBar();
        drawMainChart();
      };
    }

    // 主圖表互動
    const canvas = $('mainCanvas');
    canvas.addEventListener('mousemove', (e) => {
      const rect = canvas.getBoundingClientRect();
      const mx = e.clientX - rect.left, my = e.clientY - rect.top;
      if (state.chartMode === 'scatter') {
        const hit = scatterHitBoxes.find(h => Math.hypot(mx - h.x, my - h.y) <= h.r);
        const nextId = hit ? hit.planId : null;
        canvas.style.cursor = hit ? 'pointer' : 'default';
        if (nextId !== hoverScatterPlanId) {
          hoverScatterPlanId = nextId;
          renderFocusBriefBar(nextId || state.selectedPlanId);
          drawMainChart();
        }
        return;
      }
      if (!chartHitBounds) return;
      canvas.style.cursor = 'crosshair';
      const ratio = (mx - chartHitBounds.padL) / Math.max(1, chartHitBounds.pw);
      state.hoverIndex = (ratio >= 0 && ratio <= 1) ? Math.round(ratio * (chartHitBounds.n - 1)) : -1;
      drawMainChart();
    });
    canvas.addEventListener('mouseleave', () => {
      state.hoverIndex = -1;
      hoverScatterPlanId = null;
      renderFocusBriefBar(state.selectedPlanId);
      drawMainChart();
    });
    canvas.addEventListener('click', (e) => {
      if (state.chartMode !== 'scatter') return;
      const rect = canvas.getBoundingClientRect();
      const hit = scatterHitBoxes.find(h => Math.hypot(e.clientX - rect.left - h.x, e.clientY - rect.top - h.y) <= h.r);
      if (hit) { state.selectedPlanId = hit.planId; renderLab(); }
    });

    // 支線三：跑分排行圖點擊跳轉與指標切換
    for (const btn of document.querySelectorAll('[data-race-metric]')) {
      btn.onclick = () => {
        state.raceMetric = btn.dataset.raceMetric;
        for (const b of document.querySelectorAll('[data-race-metric]')) b.setAttribute('aria-pressed', String(b === btn));
        renderHistory();
      };
    }
    $('raceCanvas').addEventListener('click', (e) => {
      const rect = $('raceCanvas').getBoundingClientRect();
      const my = e.clientY - rect.top;
      const hit = raceHitBoxes.find(h => my >= h.y && my <= h.y + h.h);
      if (hit) {
        state.selectedPlanId = hit.planId;
        state.hiddenPlanIds.delete(hit.planId);
        switchView('lab');
      }
    });
    $('rngHistYear').oninput = (e) => { state.histYear = Number(e.target.value); renderHistory(); };
    for (const btn of document.querySelectorAll('[data-yr-preset]')) {
      btn.onclick = () => { state.histYear = Number(btn.dataset.yrPreset); renderHistory(); };
    }
    for (const btn of document.querySelectorAll('[data-hist-cutoff]')) {
      btn.onclick = () => {
        state.historyCutoff = btn.dataset.histCutoff;
        for (const b of document.querySelectorAll('[data-hist-cutoff]')) b.setAttribute('aria-pressed', String(b === btn));
        renderHistory();
      };
    }
    for (const btn of document.querySelectorAll('[data-hist-metric]')) {
      btn.onclick = () => {
        state.historyMetric = btn.dataset.histMetric;
        for (const b of document.querySelectorAll('[data-hist-metric]')) b.setAttribute('aria-pressed', String(b === btn));
        renderHistory();
      };
    }

    // 圖 5：氣泡圖年份區間與排除特定年控制
    $('rngSchoolStart').oninput = (e) => {
      const v = Number(e.target.value);
      state.schoolStartYr = v;
      if (state.schoolEndYr < v) state.schoolEndYr = v;
      renderAssetSchoolPanel();
    };
    $('rngSchoolEnd').oninput = (e) => {
      const v = Number(e.target.value);
      state.schoolEndYr = v;
      if (state.schoolStartYr > v) state.schoolStartYr = v;
      renderAssetSchoolPanel();
    };
    $('chkSchoolGhost').onchange = (e) => {
      state.schoolShowGhost = e.target.checked;
      renderAssetSchoolPanel();
    };
    for (const btn of document.querySelectorAll('[data-school-excl]')) {
      btn.onclick = () => {
        const y = Number(btn.dataset.schoolExcl);
        if (state.schoolExcludeYears.has(y)) state.schoolExcludeYears.delete(y);
        else {
          // 防止把區間內所有年份都排除
          const remainCount = [];
          for (let k = state.schoolStartYr; k <= state.schoolEndYr; k++) {
            if (k !== y && !state.schoolExcludeYears.has(k)) remainCount.push(k);
          }
          if (remainCount.length > 0) state.schoolExcludeYears.add(y);
        }
        renderAssetSchoolPanel();
      };
    }
    $('btnSchoolClearExcl').onclick = () => {
      state.schoolExcludeYears.clear();
      renderAssetSchoolPanel();
    };
    for (const btn of document.querySelectorAll('[data-school-preset]')) {
      btn.onclick = () => {
        const p = btn.dataset.schoolPreset;
        state.schoolExcludeYears.clear();
        if (p === 'full') { state.schoolStartYr = 2000; state.schoolEndYr = 2026; }
        else if (p === 'no_2426') { state.schoolStartYr = 2000; state.schoolEndYr = 2023; }
        else if (p === 'no_2025_end') { state.schoolStartYr = 2000; state.schoolEndYr = 2024; }
        else if (p === 'skip_2025') { state.schoolStartYr = 2000; state.schoolEndYr = 2026; state.schoolExcludeYears.add(2025); }
        else if (p === 'post_gfc') { state.schoolStartYr = 2010; state.schoolEndYr = 2023; }
        renderAssetSchoolPanel();
      };
    }

    // PPT 控制
    $('btnPptPrev').onclick = stepPptBackward;
    $('btnPptNext').onclick = stepPptForward;
    $('btnPptAllLight').onclick = () => { state.spotlightIdx = state.spotlightIdx === -1 ? 0 : -1; renderPpt(); };
    $('btnPptFullscreen').onclick = () => {
      const st = $('pptStage');
      if (!document.fullscreenElement) st.requestFullscreen?.();
      else document.exitFullscreen?.();
    };
    document.addEventListener('keydown', (e) => {
      if (state.view !== 'ppt' || e.target.matches('input, select, textarea, button')) return;
      if (e.key === 'ArrowRight' || e.key === ' ') { e.preventDefault(); stepPptForward(); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); stepPptBackward(); }
    });

    window.addEventListener('resize', () => {
      if (state.view === 'lab') drawMainChart();
      if (state.view === 'ppt') renderPpt();
      if (state.view === 'history') renderHistory();
    });
  }

  recomputeAll(true);
  renderScenarioBar();
  initControls();
  renderLab();
})();
