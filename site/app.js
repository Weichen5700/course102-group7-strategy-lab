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
    QQQ: { short: 'QQQ 那斯達克', tag: '進階 · 科技箭頭' },
    SPMO: { short: 'SPMO 動能因子', tag: '進階 · 動能學派' },
    SPLV: { short: 'SPLV 低波因子', tag: '進階 · 低波學派' }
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
        exitMode: 'prev_peak'
      }
    },
    selectedPlanId: 'p_live_custom',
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
    historyCutoff: 'teacher' // 'teacher' (12/11) | 'nov30' (11/30)
  };

  let scatterHitBoxes = [];
  let raceHitBoxes = [];
  let chartHitBounds = null;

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
    // 精簡顯示 4 條最關鍵的線，避免一開畫面線太多看不清楚！
    state.hiddenPlanIds.clear();
    const keep = new Set(['p_live_custom', 'p_spy100', 'p_0050_100', 'p_gold_king']);
    if (state.advancedMode) keep.add('p_mom_qqq_attack');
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
      if (nextView === 'lab') renderLab();
      if (nextView === 'ppt') renderPpt();
      if (nextView === 'history') renderHistory();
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
    $('lblAllocMode').textContent = state.advancedMode
      ? '2. 資產比重（進階版 9 標的 · 含因子學派）'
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
  function renderLab() {
    const sc = getScenario();
    const sel = getSelectedResult();
    const spy = getSpyBenchmarkResult();

    // Hero
    $('heroBadge').textContent = sc.badge + (state.useTwd0050 ? ' · 0050 原幣口徑' : ' · 全程美金匯率計價');
    $('heroTitle').textContent = sc.title;
    $('heroTags').innerHTML = sc.macroTags.map(t => `<span class="macro-tag">${t}</span>`).join('');
    $('qaA').textContent = sc.summaryA;
    $('qaB').textContent = sc.summaryB;
    $('qaC').textContent = sc.summaryC;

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

    // 圖表標題 + 互動圖例列
    $('chartStrategyTitle').textContent = `目前聚焦：${sel.name}`;
    renderLegendBar();
    drawMainChart();

    // 逐年結算
    $('yearlyTitle').textContent = `💰 逐年實拿金額（${sel.shortName}）`;
    $('yearlyStrip').innerHTML = sel.yearly.map(y => `
      <div class="yr-box ${y.tradeCount > 0 ? 'has-attack' : ''}">
        <div class="yr-title"><span>${y.year}</span>${y.tradeCount > 0 ? '<span>⚡</span>' : ''}</div>
        <div class="yr-money">${fmtWan(y.balanceUsd)}</div>
        <div class="yr-ret ${y.returnPct >= 0 ? 'pos' : 'neg'}">${fmtPct(y.returnPct)}</div>
      </div>
    `).join('');

    renderTradeTimeline(sel);
    renderStrategyTable(spy);
  }

  function renderLegendBar() {
    const bar = $('chartLegendBar');
    $('legendToolbar').hidden = state.chartMode === 'scatter';
    bar.innerHTML = state.results.map(r => {
      const isHidden = state.hiddenPlanIds.has(r.planId);
      const isFocus = r.planId === state.selectedPlanId;
      return `
        <button type="button" class="legend-pill ${isFocus ? 'is-focused' : ''} ${isHidden ? 'is-hidden' : ''}" data-leg="${r.planId}" title="點擊顯示／隱藏；雙擊或點表格切換主聚焦">
          <span class="legend-swatch ${r.dashed ? 'is-dashed' : ''}" style="color:${r.color};"></span>
          <span>${r.shortName}</span>
          <span style="color:${r.color};font-weight:800;">${fmtWan(r.finalUsd)}</span>
        </button>
      `;
    }).join('');

    for (const pill of bar.querySelectorAll('[data-leg]')) {
      const pid = pill.dataset.leg;
      pill.onmouseenter = () => {
        if (state.hiddenPlanIds.has(pid)) return;
        state.hoverPlanId = pid;
        drawMainChart();
      };
      pill.onmouseleave = () => {
        state.hoverPlanId = null;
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

    for (const btn of document.querySelectorAll('[data-drop-chip]')) {
      const d = Number(btn.dataset.dropChip);
      const active = d === 0 ? !atk.enabled : (atk.enabled && Number(atk.dropPct) === d);
      btn.setAttribute('aria-pressed', String(active));
    }
    for (const btn of document.querySelectorAll('[data-cut-chip]')) {
      btn.setAttribute('aria-pressed', String(Number(btn.dataset.cutChip) === Number(atk.cutDefensePct)));
    }

    const customRes = state.results.find(r => r.planId === 'p_live_custom');
    const atkCount = customRes ? customRes.trades.filter(t => t.type === 'attack').length : 0;
    const badge = $('liveTriggerBadge');
    badge.textContent = !atk.enabled ? '未啟用' : (atkCount > 0 ? `⚡ 觸發 ${atkCount} 次` : '⚠️ 0 次踏空');
    badge.style.background = !atk.enabled ? '#e2e8f0' : (atkCount > 0 ? '#dcfce7' : '#fee2e2');
    badge.style.color = !atk.enabled ? '#475569' : (atkCount > 0 ? '#15803d' : '#b91c1c');

    $('contractText').textContent = ENG.describeStrategyRule(cp);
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
          <td data-label="戰鬥評分"><span class="score-pill ${scoreCls}">${r.score} 分</span></td>
          <td data-label="期末實拿"><strong>${fmtUsd(r.finalUsd)}</strong></td>
          <td data-label="較純 SPY" class="${diff >= 0 ? 'pos' : 'neg'}">${diff >= 0 ? '+' : '-'}${fmtWan(Math.abs(diff))}</td>
          <td data-label="年化 CAGR" class="${r.cagrPct >= 0 ? 'pos' : 'neg'}"><strong>${fmtPct(r.cagrPct)}</strong></td>
          <td data-label="最大回撤" class="neg">${r.mddPct.toFixed(2)}%</td>
          <td data-label="夏普 / 卡瑪">${r.sharpe.toFixed(2)} / ${r.calmar.toFixed(2)}</td>
          <td data-label="攻擊次數">${atkCount > 0 ? `⚡ ${atkCount} 次` : '0 次'}</td>
          <td data-label="微調">
            <button type="button" class="btn" style="padding:0.18rem 0.5rem;font-size:0.75rem;" data-clone="${r.planId}">載入微調</button>
          </td>
        </tr>
      `;
    }).join('');

    for (const tr of tbody.querySelectorAll('tr.strat-row')) {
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
      exitMode: src.attack?.exitMode || 'prev_peak'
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
        selectedPlanId: state.selectedPlanId,
        spyBenchmark: getSpyBenchmarkResult()
      });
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
      const rowsHtml = visibleResults.slice(0, 6).map(r => {
        const val = state.chartMode === 'nav' ? fmtUsd(r.chartNav[hi]) : `${r.chartDd[hi]}%`;
        return `<div style="display:flex;justify-content:space-between;gap:12px;"><span style="color:${r.color};">● ${r.shortName}</span><strong>${val}</strong></div>`;
      }).join('');
      tip.hidden = false;
      tip.innerHTML = `<div style="margin-block-end:3px;border-block-end:1px solid rgba(255,255,255,0.2);padding-block-end:2px;"><strong>📅 ${dt}</strong></div>${rowsHtml}`;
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
        kicker: 'Slide 01 / 08 · 第七組破題',
        title: '左圖看 2022 股債雙殺：老師為何精心挑出 PDBC 與短債？',
        caption: '數據來源：課堂 2000–2026 年度報酬表（2022 年股債齊跌，唯獨商品 PDBC +19.2% 與短債 +1.4% 逆勢上漲）',
        loadPlanId: 'p_spy100',
        points: [
          { tag: '數據鐵證 01', title: '單一資產無永遠贏家', num: '2022 年 SPY -18.2% · 0050(USD) -29.1%', body: '從左側長條圖可一眼看到：2022 年股市與中債 IEF（-15.2%）全面重挫，沒有單一商品能無條件年年領先。' },
          { tag: '數據鐵證 02', title: 'PDBC 是老師用心挑的抗通膨王牌', num: '2022 年 PDBC 逆勢狂飆 +19.24%', body: '面對惡性通膨與能源衝擊，大宗商品 PDBC、短債 T-Bill（+1.38%）與黃金 GLD（-0.77%）成了唯三護盤英雄！' }
        ]
      },
      {
        kicker: 'Slide 02 / 08 · 財表資料來源嚴格查核',
        title: '課堂原表的「2026 年」其實是 12/11 截圖，非題目 11/30！',
        caption: '灰色條為原表 (2026/12/11 YTD)；藍色條為左側題目指定截止日 (2026/11/30 YTD)',
        loadPlanId: 'p_0050_100',
        points: [
          { tag: '查核破案 01', title: '2026 時間戳記落差', num: 'SPY：原表 +4.2% vs 題目 +8.3%', body: '12 月上旬急跌造成兩口徑差距；系統與下載之 .md 報告已同時保留原表與題目雙口徑供課堂核對。' },
          { tag: '查核破案 02', title: '匯率與早期代理全數解碼', num: '0050 2026 原幣 +50.7% vs 美金 +42.7%', body: '原表 2005–2025 準確率 99.9%+；短債 2010–15 負報酬證實為 BIL 內扣費，IEF 掛牌前吻合 VFITX，PDBC 吻合 DBC。' }
        ]
      },
      {
        kicker: 'Slide 03 / 08 · 競賽必答問題 A',
        title: '股債共舞能應付股災嗎？可以，但「短債」完勝「中長債」！',
        caption: '第七組（2020/01–2026/11）百萬美金實證：82 / 73 / 55 法則配短債全面領先 IEF',
        loadPlanId: 'p_73_tbill',
        points: [
          { tag: '對決結果', title: '三組配比短債全數勝出', num: `73 短債 ${fmtWan(map.p_73_tbill.finalUsd)} > 中債 ${fmtWan(map.p_73_ief.finalUsd)}`, body: '2020 降息股災兩者皆保護得不錯，但 2022 暴力升息重創 IEF（波段最大跌 -23.9%），短債則全程零回撤並生高息。' },
          { tag: '核心結論', title: '防禦端要穩，才能發動抄底', num: '55 短債 MDD 僅 -17.14%（大盤 -33.7%）', body: '股災底部需要「不會縮水的現金彈藥」，1-3 月 T-Bill 是現代股債共舞最可靠的壓艙石。' }
        ]
      },
      {
        kicker: 'Slide 04 / 08 · 競賽必答問題 B & 高現金支線',
        title: '可以穩定獲利嗎？逐年金額實證「穩健翻倍 ＋ 高現金反超」',
        caption: '每年底帳戶實際拿到多少美金（單位：萬美元），高現金 DCA 支線穩步爬升並在後段反超純 SPY',
        loadPlanId: 'p_cash_dca_smart',
        points: [
          { tag: '策略 4 穩健表現', title: '7 年中 6 年正報酬', num: `波動度砍半（12.2%）· 期末 ${fmtWan(map.p_s4_drg38.finalUsd)}`, body: '台美雙核心 60% 搭配 40% 債券年度再平衡，夏普比率達 0.80，大幅降低投資人半途恐慌砍倉的機率。' },
          { tag: '高現金定期定額支線', title: '抱著 30% 現金也能贏純 SPY！', num: `期末 ${fmtWan(map.p_cash_dca_smart.finalUsd)} > 純 SPY ${fmtWan(map.p_spy100.finalUsd)}`, body: '閒置現金停泊 T-Bill 賺 4%~5% 利息，遇跌破 -20% 啟動 3.5 倍加速扣款，兼具心態安定與報酬勝出。' }
        ]
      },
      {
        kicker: 'Slide 05 / 08 · 挑戰書上經典「跌 38%」',
        title: '一圖看懂：為何書上「跌 38% 發動」在第七組 0 次觸發？',
        caption: '紅線為書上 -38% 門檻：SPY 2020 止於 -33.7%、2022 止於 -24.5%；台股 0050(USD) 卻跌破 -43.1%！',
        loadPlanId: 'p_s4_drg38',
        points: [
          { tag: '盲點 01', title: '央行救市加速，SPY 差一點點踏空', num: '2020 SPY 最大 -33.72%（距 -38% 差 4.3%）', body: '書上 -38% 取材自 2000/2008 世紀大崩盤；但現代無限印鈔讓 V 轉變快，死守 SPY -38% 會七年一槍未發。' },
          { tag: '盲點 02', title: '改看「台美雙引擎」救活 -38%！', num: '2022/09 台股 0050(USD) 觸發 -38% 買點', body: '兩市場各自監控回撤，就能精準在台積電大底啟動抄底，吃到後續 +76% 反彈！' }
        ]
      },
      {
        kicker: 'Slide 06 / 08 · 現場互動挑戰台',
        title: '即時實測：跌多少發動？割幾成防禦？攻誰最賺？',
        caption: '黃線＝現場動態攻勢（橙點攻擊／綠點收割）；灰虛線＝不攻擊靜態基底',
        loadPlanId: 'p_gold_king',
        isInteractiveChallenge: true,
        points: [
          { tag: '即時跑分結果', title: `跌 -${state.pptChallengeDrop}% · 割 ${state.pptChallengeCut}% · ${state.pptChallengeDual ? '雙引擎' : '單看SPY'}`, num: `期末 ${fmtWan(chalLive.finalUsd)} · 評分 ${chalLive.score} 分`, body: `較靜態基底（${fmtWan(chalStatic.finalUsd)}）差距 ${chalLive.finalUsd >= chalStatic.finalUsd ? '+' : ''}${fmtWan(chalLive.finalUsd - chalStatic.finalUsd)}，共發動 ${chalLive.trades.filter(t => t.type === 'attack').length} 次抄底攻擊！` },
          { tag: '實證甜蜜點', title: '-28% ~ -30% ＋ 回到前高割回', num: 'MDD 控制在 -24.7% 內', body: '建議在簡報現場點點看「跌 -38% 單看 SPY」vs「跌 -28% 雙引擎」的曲線分叉，說服力瞬間爆表！' }
        ]
      },
      {
        kicker: 'Slide 07 / 08 · 競賽必答問題 C（超額報酬）',
        title: '加入「黃金 GLD」與「動能 SPMO 攻 QQQ」雙王牌制霸',
        caption: '第七組（100萬美金起）各主力策略期末實拿美金與戰鬥評分排行',
        loadPlanId: 'p_mom_qqq_attack',
        points: [
          { tag: '基本版王牌', title: '黃金取代 IEF ＋ 雙引擎(-28%)', num: `期末 ${fmtWan(map.p_gold_king.finalUsd)} · ${map.p_gold_king.score} 分`, body: '完全只用老師給的 6 大標的（股60/短債20/黃金20），就能贏純 SPY 超過 +70 萬美金且 MDD 更低！' },
          { tag: '進階學派王牌', title: 'SPMO 動能 ＋ 跌深攻 QQQ', num: `期末 ${fmtWan(map.p_mom_qqq_attack.finalUsd)} · ${map.p_mom_qqq_attack.score} 分全場第一`, body: '結合先前研究心得：用強者恆強的 SPMO 取代拖累牛市的低波 SPLV，股災再割防禦池去買反彈最猛的 QQQ！' }
        ]
      },
      {
        kicker: 'Slide 08 / 08 · 全組別四區間橫掃總結',
        title: '不只贏第七組！第 1～9 組全部四個歷史區間一網打盡',
        caption: '黃金王牌與動能王牌在全部四種課堂題目情境皆大幅擊敗純 SPY 與傳統靜態配置',
        loadPlanId: 'p_gold_king',
        points: [
          { tag: '橫掃驗證', title: '四組區間「報酬更高、回撤更淺」', num: 'G1-2 / G3-4 / G7 / G8-9 全線制霸', body: '無論終點落在 2023/01 低谷或 2026/11 高峰，短債彈藥庫 ＋ 黃金 ＋ 雙引擎攻勢都展現極佳穿越週期能力。' },
          { tag: '上台總結金句', title: '選對防禦彈藥，敢在恐慌時扣板機', num: '先求不重傷，再靠紀律攻勢放大勝果', body: '歡迎切至「互動回測室」或「跑分總覽」讓老師與同學現場點選任意比例試算！' }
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
    $('pptStage').classList.toggle('has-spotlight', state.spotlightIdx >= 0);

    const liveBox = $('pptLiveChallenge');
    if (sl.isInteractiveChallenge) {
      liveBox.hidden = false;
      liveBox.innerHTML = `
        <div style="display:flex;flex-wrap:wrap;gap:0.35rem;align-items:center;">
          ${[38, 30, 28, 20].map(d => `<button type="button" class="chip" data-ppt-drop="${d}" aria-pressed="${state.pptChallengeDrop === d}">跌-${d}%</button>`).join('')}
          ${[50, 100].map(c => `<button type="button" class="chip" data-ppt-cut="${c}" aria-pressed="${state.pptChallengeCut === c}">割${c}%</button>`).join('')}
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

    // 圖 5：資產學派風險報酬氣泡圖
    CHARTS.drawAssetSchoolScatter($('assetSchoolCanvas'), DATA, state.advancedMode);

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
    const heatBg = (v) => {
      if (v == null || Number.isNaN(v)) return '';
      if (v >= 30) return 'background:#bbf7d0;color:#14532d;font-weight:800;';
      if (v >= 10) return 'background:#dcfce7;color:#166534;';
      if (v > 0) return 'background:#f0fdf4;color:#15803d;';
      if (v <= -25) return 'background:#fecaca;color:#7f1d1d;font-weight:800;';
      if (v <= -10) return 'background:#fee2e2;color:#991b1b;';
      return 'background:#fef2f2;color:#b91c1c;';
    };
    $('historyTableBody').innerHTML = DATA.annualTable.map(r => {
      const ext = useNov ? r.expanded_nov30 : r.expanded_dec11;
      const t = r.teacher;
      const is26 = r.year === 2026;
      const cell = (v) => `<td style="${heatBg(v)}">${v != null ? fmtPct(v) : '—'}</td>`;
      return `<tr>
        <th scope="row">${is26 ? (useNov ? '2026 (11/30)' : '2026 (12/11原表)') : r.year}</th>
        ${cell(useNov && is26 ? ext.SPY : t.SPY)}
        ${cell(useNov && is26 ? ext.TW0050_TWD : t['0050'])}
        ${cell(useNov && is26 ? ext.TBILL : t.TBILL)}
        ${cell(useNov && is26 ? ext.IEF : t.IEF)}
        ${cell(useNov && is26 ? ext.PDBC : t.PDBC)}
        ${cell(useNov && is26 ? ext.GLD : t.GLD)}
        ${cell(ext.TW0050_USD)}
        ${cell(ext.QQQ)}
        ${cell(ext.SPMO)}
        ${cell(ext.SPLV)}
      </tr>`;
    }).join('');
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
        }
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
      `- **聚焦策略**：**${sel.name}**（綜合戰鬥評分：**${sel.score} 分**）`,
      `- **白話策略說明**：${ENG.describeStrategyRule(planObj)}`,
      ``,
      `## 一、三大競賽問題核心解答`,
      `- **A. 股債共舞的策略，可以應付股災嗎？**\n  ${sc.summaryA}`,
      `- **B. 可以穩定獲利嗎？**\n  ${sc.summaryB}`,
      `- **C. 可以加入何種資產、戰術調整，以獲得超額報酬？**\n  ${sc.summaryC}`,
      ``,
      `## 二、聚焦策略逐年實拿金額`,
      `| 年份 | 年底帳戶實拿 (USD) | 當年度報酬率 | 戰術動作次數 |`,
      `| :--- | ---: | ---: | :---: |`,
      ...sel.yearly.map(y => `| ${y.year} | ${fmtUsd(y.balanceUsd)} | ${fmtPct(y.returnPct)} | ${y.tradeCount} |`),
      ``,
      `## 三、同區間策略戰鬥評分排行榜`,
      `| 策略名稱 | 戰鬥評分 | 期末實拿 (USD) | 較純 SPY 差額 | 年化 CAGR | 最大回撤 MDD | 夏普 | 卡瑪 | 攻擊次數 |`,
      `| :--- | :---: | ---: | ---: | ---: | ---: | ---: | ---: | :---: |`,
      ...state.results.map(r => {
        const d = r.finalUsd - spy.finalUsd;
        return `| ${r.name} | ${r.score} | ${fmtUsd(r.finalUsd)} | ${d >= 0 ? '+' : '-'}${fmtUsd(Math.abs(d))} | ${fmtPct(r.cagrPct)} | ${r.mddPct}% | ${r.sharpe} | ${r.calmar} | ${r.trades.filter(t => t.type === 'attack').length} |`;
      }),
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
      })()
    ];

    triggerDownload(`102課程完整報告_${sc.id}_${sel.planId}.md`, lines.join('\n'), 'text/markdown;charset=utf-8');
  }

  function exportCsvData() {
    const sc = getScenario();
    const spy = getSpyBenchmarkResult();
    const rows = [
      ['題目區間', sc.title, '起日', DATA.dates[sc.startIdx], '迄日', DATA.dates[sc.endIdx]],
      [],
      ['策略代碼', '策略名稱', '模式', '戰鬥評分', '總投入美金', '期末實拿美金', '淨利美金', '較純SPY差額', '總報酬(%)', '年化CAGR(%)', '最大回撤MDD(%)', '夏普', '卡瑪', '攻擊次數']
    ];
    for (const r of state.results) {
      rows.push([
        r.planId, r.name, r.tier === 'advanced' ? '進階' : '基本', r.score,
        r.totalInvested, r.finalUsd, r.netProfitUsd, r.finalUsd - spy.finalUsd,
        r.totalReturnPct, r.cagrPct, r.mddPct, r.sharpe, r.calmar,
        r.trades.filter(t => t.type === 'attack').length
      ]);
    }
    rows.push([], ['=== 原始 2000-2026 課堂附表 ==='], ['年份', 'SPY', '0050(台幣原表)', '1-3月T-Bill', 'IEF', 'PDBC', 'GLD', '0050(USD)', 'QQQ', 'SPMO', 'SPLV']);
    for (const r of DATA.annualTable) {
      const t = r.teacher, e = r.expanded_dec11;
      rows.push([r.year, t.SPY, t['0050'], t.TBILL, t.IEF, t.PDBC, t.GLD, e.TW0050_USD, e.QQQ, e.SPMO, e.SPLV]);
    }
    const csvText = '\uFEFF' + rows.map(r => r.map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\r\n');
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

  function initControls() {
    for (const btn of document.querySelectorAll('.nav-btn[data-view]')) {
      btn.onclick = () => switchView(btn.dataset.view);
    }

    $('btnModeBasic').onclick = () => setAdvancedMode(false);
    $('btnModeAdvanced').onclick = () => setAdvancedMode(true);

    $('btnExportMd').onclick = exportMarkdownReport;
    $('btnExportCsv').onclick = exportCsvData;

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
    $('selBuyTarget').onchange = (e) => { state.customPlan.attack.buyTarget = e.target.value; state.selectedPlanId = 'p_live_custom'; recomputeAll(false); renderLab(); };
    $('selExitMode').onchange = (e) => { state.customPlan.attack.exitMode = e.target.value; state.selectedPlanId = 'p_live_custom'; recomputeAll(false); renderLab(); };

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
        canvas.style.cursor = hit ? 'pointer' : 'default';
        return;
      }
      if (!chartHitBounds) return;
      canvas.style.cursor = 'crosshair';
      const ratio = (mx - chartHitBounds.padL) / Math.max(1, chartHitBounds.pw);
      state.hoverIndex = (ratio >= 0 && ratio <= 1) ? Math.round(ratio * (chartHitBounds.n - 1)) : -1;
      drawMainChart();
    });
    canvas.addEventListener('mouseleave', () => { state.hoverIndex = -1; drawMainChart(); });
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
