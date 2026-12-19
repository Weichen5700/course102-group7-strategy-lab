// 102 課程全組別 PK 戰情室 & 上台 PPT 互動簡報系統 — 主應用邏輯
(function () {
  'use strict';

  const DATA = window.COURSE102_DATA;
  const ENG = window.Course102Engine;

  const ASSET_LABELS = {
    SPY: { short: 'SPY 美股大盤', tag: '市值核心' },
    TW0050_USD: { short: '0050 台灣50', tag: '台股半導體' },
    QQQ: { short: 'QQQ 那斯達克', tag: '科技攻擊箭頭' },
    SPMO: { short: 'SPMO 動能因子', tag: '動能學派' },
    SPLV: { short: 'SPLV 低波因子', tag: '低波學派' },
    TBILL: { short: '1-3月 T-Bill', tag: '短債現金彈藥' },
    IEF: { short: 'IEF 7-10年美債', tag: '傳統中長債' },
    GLD: { short: 'GLD 實體黃金', tag: '實質避險' },
    PDBC: { short: 'PDBC 大宗商品', tag: '抗惡性通膨' }
  };

  // 全域狀態
  const state = {
    view: 'lab', // 'lab' | 'ppt' | 'history'
    scenarioId: 'g7_main',
    initialCapital: 1000000,
    annualAddition: 0,
    useTwd0050: false,
    chartMode: 'nav', // 'nav' | 'scatter' | 'dd'
    plans: ENG.getDefaultPlans(),
    customPlan: {
      id: 'p_live_custom',
      name: '★ 我的即時自訂戰術（隨調隨算）',
      category: '即時自訂',
      color: '#e11d48',
      dashed: false,
      rebalance: 'YE',
      mode: 'lump',
      dcaMonths: 36,
      dcaDipBoost: true,
      weights: { SPY: 30, TW0050_USD: 30, QQQ: 0, SPMO: 0, SPLV: 0, TBILL: 20, IEF: 0, GLD: 20, PDBC: 0 },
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
    hoverIndex: -1,
    // PPT 狀態
    slideIdx: 0,
    spotlightIdx: 0, // -1 表示全部展開無單獨聚光燈, 0..N-1 表示聚焦第幾個重點
    pptChallengeDrop: 38,
    pptChallengeDual: false,
    pptChallengeTarget: 'pro_rata',
    // History 表狀態
    historyCutoff: 'teacher' // 'teacher' (12/11) | 'nov30' (11/30)
  };

  const $ = (id) => document.getElementById(id);
  const fmtUsd = (n) => '$' + Math.round(n).toLocaleString('en-US');
  const fmtWan = (n) => '$' + (n / 10000).toFixed(1) + '萬';
  const fmtPct = (n) => (n > 0 ? '+' : '') + Number(n).toFixed(2) + '%';

  function getScenario() {
    return DATA.scenarios.find(s => s.id === state.scenarioId) || DATA.scenarios[0];
  }

  function getAllActivePlans() {
    return [state.customPlan, ...state.plans].map(p => ({
      ...p,
      initialCapital: state.initialCapital,
      annualAddition: state.annualAddition,
      useTwd0050: state.useTwd0050
    }));
  }

  function recomputeAll() {
    const sc = getScenario();
    const allPlans = getAllActivePlans();
    state.results = allPlans.map(p => ENG.runBacktest(DATA, sc, p));
    if (!state.results.some(r => r.planId === state.selectedPlanId)) {
      state.selectedPlanId = state.results[0].planId;
    }
  }

  function getSelectedResult() {
    return state.results.find(r => r.planId === state.selectedPlanId) || state.results[0];
  }

  function getSpyBenchmarkResult() {
    return state.results.find(r => r.planId === 'p_spy100') || state.results[1];
  }

  // =====================================================
  // 檢視切換 (支援 View Transitions API 平滑過場)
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
  // 支線／組別題目列渲染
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
        recomputeAll();
        renderScenarioBar();
        if (state.view === 'lab') renderLab();
        if (state.view === 'ppt') renderPpt();
        if (state.view === 'history') renderHistory();
      };
    }
  }

  // =====================================================
  // 戰情室主畫面渲染
  // =====================================================
  function renderLab() {
    const sc = getScenario();
    const sel = getSelectedResult();
    const spy = getSpyBenchmarkResult();

    // 1. 頂部題目濃縮大標與 A/B/C 三大問題
    $('heroBadge').textContent = sc.badge + (state.useTwd0050 ? ' · 0050採原幣口徑' : ' · 全程美元真實匯率計價');
    $('heroTitle').textContent = sc.title;
    $('heroTags').innerHTML = sc.macroTags.map(t => `<span class="macro-tag">${t}</span>`).join('');
    $('qaA').textContent = sc.summaryA;
    $('qaB').textContent = sc.summaryB;
    $('qaC').textContent = sc.summaryC;

    // 2. 四大 KPI 計分板
    const diffSpy = sel.finalUsd - spy.finalUsd;
    const diffSign = diffSpy >= 0 ? '+' : '-';
    $('kpiInvested').textContent = fmtUsd(sel.totalInvested);
    $('kpiInvestedSub').textContent = state.annualAddition > 0
      ? `期初 ${fmtWan(state.initialCapital)} ＋ 每年追加 ${fmtWan(state.annualAddition)}`
      : `區間：${sc.periodLabel}（單筆本金）`;

    $('kpiFinal').textContent = fmtUsd(sel.finalUsd);
    $('kpiFinalSub').innerHTML = `淨賺 <strong>${fmtUsd(sel.netProfitUsd)}</strong>（較純 SPY <span class="${diffSpy >= 0 ? 'pos' : 'neg'}">${diffSign}${fmtUsd(Math.abs(diffSpy))}</span>）`;

    $('kpiCagr').textContent = fmtPct(sel.cagrPct);
    $('kpiCagrSub').textContent = `總報酬 ${fmtPct(sel.totalReturnPct)} · 夏普 ${sel.sharpe} · 卡瑪 ${sel.calmar}`;

    $('kpiMdd').textContent = sel.mddPct.toFixed(2) + '%';
    $('kpiMddSub').textContent = `谷底 ${sel.mddTroughDate} · ${sel.recoveryDays != null ? `耗時 ${sel.recoveryDays} 天回前高` : '期末尚未創高'}`;

    $('kpiScore').textContent = sel.score + ' 分';
    $('kpiScoreSub').textContent = `${sel.name.slice(0, 22)}（攻擊觸發 ${sel.trades.filter(t => t.type === 'attack').length} 次）`;

    // 3. 左側自訂控制台狀態同步
    syncControlPanel();

    // 4. 圖表標題與繪製
    $('chartStrategyTitle').textContent = `目前聚焦：${sel.name}`;
    drawMainChart();

    // 5. 逐年拿到多少錢卡片帶
    $('yearlyTitle').textContent = `💰 逐年資產結算：選中策略在每一年底實際拿到多少錢？（${sel.name}）`;
    $('yearlyStrip').innerHTML = sel.yearly.map(y => `
      <div class="yr-box ${y.tradeCount > 0 ? 'has-attack' : ''}">
        <div class="yr-title">
          <span>${y.year}</span>
          ${y.tradeCount > 0 ? '<span title="當年有執行神龍戰術">⚡戰術</span>' : ''}
        </div>
        <div class="yr-money">${fmtWan(y.balanceUsd)}</div>
        <div class="yr-ret ${y.returnPct >= 0 ? 'pos' : 'neg'}">${fmtPct(y.returnPct)}</div>
      </div>
    `).join('');

    // 6. 攻擊與收割戰報時間軸
    renderTradeTimeline(sel);

    // 7. 策略總表渲染（點擊列即時連動）
    renderStrategyTable(spy);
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

    // 權重列表
    let sum = 0;
    for (const k of ENG.ASSET_KEYS) {
      const val = Number(cp.weights[k] || 0);
      sum += val;
      const rEl = $(`rng_${k}`);
      const nEl = $(`num_${k}`);
      if (rEl) rEl.value = val;
      if (nEl) nEl.value = val;
    }
    const sumEl = $('weightSumText');
    sumEl.textContent = `合計：${sum}%` + (sum !== 100 ? `（系統自動依比例正規化為 100%）` : '（完美配平）');
    sumEl.style.color = sum === 100 ? '#15803d' : '#b45309';

    // 神龍攻擊設定
    const atk = cp.attack;
    $('chkAttackEnabled').checked = Boolean(atk.enabled);
    $('attackInnerControls').style.opacity = atk.enabled ? '1' : '0.45';
    $('selSignalMode').value = atk.signalMode;
    $('rngDropPct').value = atk.dropPct;
    $('lblDropPct').textContent = `-${atk.dropPct}%`;
    for (const btn of document.querySelectorAll('[data-drop-chip]')) {
      btn.setAttribute('aria-pressed', String(Number(btn.dataset.dropChip) === Number(atk.dropPct) && atk.enabled));
    }
    for (const btn of document.querySelectorAll('[data-cut-chip]')) {
      btn.setAttribute('aria-pressed', String(Number(btn.dataset.cutChip) === Number(atk.cutDefensePct)));
    }
    $('selBuyTarget').value = atk.buyTarget;
    $('selExitMode').value = atk.exitMode;

    const customRes = state.results.find(r => r.planId === 'p_live_custom');
    const atkCount = customRes ? customRes.trades.filter(t => t.type === 'attack').length : 0;
    $('liveTriggerBadge').textContent = atk.enabled
      ? (atkCount > 0 ? `⚡ 此區間發動 ${atkCount} 次攻擊` : `⚠️ 此區間 0 次觸發（門檻過深踏空！）`)
      : '已關閉動態攻擊';
    $('liveTriggerBadge').style.background = !atk.enabled ? '#e2e8f0' : (atkCount > 0 ? '#dcfce7' : '#fee2e2');
    $('liveTriggerBadge').style.color = !atk.enabled ? '#475569' : (atkCount > 0 ? '#15803d' : '#b91c1c');

    $('contractText').textContent = ENG.describeStrategyRule(cp);
  }

  function renderTradeTimeline(sel) {
    const box = $('tradeTimeline');
    $('tradeSectionTitle').textContent = `⚡ 動態攻擊與收割戰報明細（${sel.name} · 共 ${sel.trades.length} 筆動作）`;
    if (!sel.trades.length) {
      const planObj = getAllActivePlans().find(p => p.id === sel.planId);
      if (planObj?.attack?.enabled) {
        box.innerHTML = `<div class="trade-item"><div><strong>⚠️ 本區間未觸發任何神龍攻擊（0 次成交）</strong><div style="font-size:0.84rem;color:#475569;">原因：您設定的觸發跌幅門檻（-${planObj.attack.dropPct}%）深於本區間監控指標的實際最大跌幅（例如 2020 年 SPY 最大僅跌 -33.72%、2022 年跌 -24.50%）。建議點擊左側「-28%」或「-30%」或改開「台美雙引擎各自觸發」挑戰看看！</div></div></div>`;
      } else {
        box.innerHTML = `<div style="font-size:0.85rem;color:#64748b;">此策略為靜態配置／例行再平衡策略，期間無額外動態攻擊移轉動作。</div>`;
      }
      return;
    }
    box.innerHTML = sel.trades.map(t => `
      <div class="trade-item ${t.type === 'harvest' ? 'is-harvest' : ''}">
        <div class="trade-date">${t.date}</div>
        <div>
          <strong>${t.type === 'harvest' ? '🛡️ ' : '⚡ '}${t.title}</strong>
          <div style="font-size:0.83rem;color:#334155;">${t.detail}（當日帳戶總資產：<strong>${fmtUsd(t.portfolioUsd)}</strong>）</div>
        </div>
      </div>
    `).join('');
  }

  function renderStrategyTable(spy) {
    const tbody = $('strategyTableBody');
    tbody.innerHTML = state.results.map(r => {
      const isSel = r.planId === state.selectedPlanId;
      const diff = r.finalUsd - spy.finalUsd;
      const scoreCls = r.score >= 70 ? 'score-high' : (r.score >= 55 ? 'score-mid' : 'score-low');
      const atkCount = r.trades.filter(t => t.type === 'attack').length;
      return `
        <tr class="strat-row ${isSel ? 'is-selected' : ''}" data-pid="${r.planId}">
          <th scope="row">
            <span style="display:inline-block;inline-size:10px;block-size:10px;border-radius:50%;background:${r.color};margin-inline-end:6px;"></span>
            ${r.name}
          </th>
          <td data-label="戰鬥評分"><span class="score-pill ${scoreCls}">${r.score} 分</span></td>
          <td data-label="期末實拿美金"><strong>${fmtUsd(r.finalUsd)}</strong></td>
          <td data-label="較純 SPY 差額" class="${diff >= 0 ? 'pos' : 'neg'}">${diff >= 0 ? '+' : '-'}${fmtWan(Math.abs(diff))}</td>
          <td data-label="年化報酬 CAGR" class="${r.cagrPct >= 0 ? 'pos' : 'neg'}"><strong>${fmtPct(r.cagrPct)}</strong></td>
          <td data-label="最大回撤 MDD" class="neg">${r.mddPct.toFixed(2)}%</td>
          <td data-label="夏普 / 卡瑪">${r.sharpe.toFixed(2)} / ${r.calmar.toFixed(2)}</td>
          <td data-label="攻擊次數">${atkCount > 0 ? `⚡ ${atkCount} 次` : '0 次'}</td>
          <td data-label="套用至編輯器">
            <button type="button" class="btn" style="padding:0.2rem 0.55rem;font-size:0.76rem;" data-clone="${r.planId}">載入微調</button>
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
        state.selectedPlanId = tr.dataset.pid;
        renderLab();
      };
    }
  }

  function loadPlanIntoCustom(planId) {
    const src = getAllActivePlans().find(p => p.id === planId);
    if (!src) return;
    state.customPlan.rebalance = src.rebalance || 'YE';
    state.customPlan.mode = src.mode || 'lump';
    state.customPlan.dcaMonths = src.dcaMonths || 36;
    state.customPlan.dcaDipBoost = Boolean(src.dcaDipBoost);
    state.customPlan.weights = {};
    for (const k of ENG.ASSET_KEYS) {
      state.customPlan.weights[k] = Number(src.weights?.[k] || 0);
    }
    state.customPlan.attack = {
      enabled: Boolean(src.attack?.enabled),
      signalMode: src.attack?.signalMode || 'spy',
      dropPct: Number(src.attack?.dropPct || 30),
      cutDefensePct: Number(src.attack?.cutDefensePct || 100),
      buyTarget: src.attack?.buyTarget || 'pro_rata',
      exitMode: src.attack?.exitMode || 'prev_peak'
    };
    state.selectedPlanId = 'p_live_custom';
    recomputeAll();
    renderLab();
  }

  // =====================================================
  // Canvas 高解析三視角互動圖表繪製（含點擊落點與游標查價）
  // =====================================================
  let scatterHitBoxes = [];

  function drawMainChart() {
    const canvas = $('mainCanvas');
    if (!canvas) return;
    const rect = canvas.parentElement.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const W = Math.max(320, Math.floor(rect.width));
    const H = Math.max(280, Math.floor(rect.height));
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);

    if (state.chartMode === 'scatter') {
      drawScatterPlot(ctx, W, H);
    } else {
      drawTimeSeriesPlot(ctx, W, H, state.chartMode);
    }
  }

  function drawTimeSeriesPlot(ctx, W, H, mode) {
    scatterHitBoxes = [];
    const padL = 72, padR = 26, padT = 26, padB = 38;
    const pw = W - padL - padR;
    const ph = H - padT - padB;
    const sel = getSelectedResult();
    const dates = sel.chartDates;
    const n = dates.length;

    // 挑選要畫出的代表性曲線 + 目前選中曲線 + 自訂曲線
    const showIds = new Set(['p_spy100', 'p_0050_100', 'p_73_ief', 'p_s4_drg38', 'p_gold_king', 'p_mom_qqq_attack', 'p_live_custom', state.selectedPlanId]);
    const visibleResults = state.results.filter(r => showIds.has(r.planId));

    let minY = Infinity, maxY = -Infinity;
    for (const r of visibleResults) {
      const arr = mode === 'nav' ? r.chartNav : r.chartDd;
      for (const v of arr) {
        if (v < minY) minY = v;
        if (v > maxY) maxY = v;
      }
    }
    if (mode === 'nav') {
      minY = Math.min(minY * 0.92, state.initialCapital * 0.65);
      maxY = maxY * 1.06;
    } else {
      minY = Math.min(-38, minY * 1.08);
      maxY = 2;
    }

    const xOf = (i) => padL + (i / Math.max(1, n - 1)) * pw;
    const yOf = (v) => padT + ph - ((v - minY) / Math.max(1e-6, maxY - minY)) * ph;

    // 網格線
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 1;
    ctx.fillStyle = '#475569';
    ctx.font = '11px "Microsoft JhengHei", sans-serif';
    ctx.textAlign = 'right';
    const steps = 5;
    for (let k = 0; k <= steps; k++) {
      const val = minY + ((maxY - minY) * k) / steps;
      const yp = yOf(val);
      ctx.beginPath();
      ctx.moveTo(padL, yp);
      ctx.lineTo(padL + pw, yp);
      ctx.stroke();
      const lbl = mode === 'nav' ? fmtWan(val) : `${val.toFixed(0)}%`;
      ctx.fillText(lbl, padL - 8, yp + 4);
    }

    // X 軸年份刻度
    ctx.textAlign = 'center';
    let lastYr = '';
    let lastXp = -999;
    for (let i = 0; i < n; i++) {
      const yr = dates[i].slice(0, 4);
      if (yr !== lastYr) {
        const xp = xOf(i);
        if (xp - lastXp > 44) {
          ctx.fillText(yr, xp, padT + ph + 20);
          ctx.beginPath();
          ctx.moveTo(xp, padT + ph);
          ctx.lineTo(xp, padT + ph + 5);
          ctx.stroke();
          lastXp = xp;
        }
        lastYr = yr;
      }
    }

    // 先畫非選中線，最後畫選中線確保在最上層高亮
    const ordered = [
      ...visibleResults.filter(r => r.planId !== state.selectedPlanId),
      ...visibleResults.filter(r => r.planId === state.selectedPlanId)
    ];

    for (const r of ordered) {
      const isSel = r.planId === state.selectedPlanId;
      const arr = mode === 'nav' ? r.chartNav : r.chartDd;
      ctx.save();
      ctx.strokeStyle = r.color;
      ctx.lineWidth = isSel ? 3.6 : 1.6;
      ctx.globalAlpha = isSel ? 1.0 : 0.42;
      if (r.dashed && !isSel) ctx.setLineDash([5, 4]);
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const xp = xOf(i), yp = yOf(arr[i]);
        if (i === 0) ctx.moveTo(xp, yp);
        else ctx.lineTo(xp, yp);
      }
      ctx.stroke();
      ctx.restore();
    }

    // 在選中曲線上標記發動攻擊點 (⚡) 與收割點 (🛡️)
    if (sel.trades.length > 0) {
      const arr = mode === 'nav' ? sel.chartNav : sel.chartDd;
      for (const tr of sel.trades) {
        const ym = tr.date.slice(0, 7);
        const idx = dates.findIndex(d => d.slice(0, 7) >= ym);
        if (idx >= 0) {
          const xp = xOf(idx), yp = yOf(arr[idx]);
          ctx.save();
          ctx.beginPath();
          ctx.arc(xp, yp, 6.5, 0, Math.PI * 2);
          ctx.fillStyle = tr.type === 'harvest' ? '#15803d' : '#f59e0b';
          ctx.fill();
          ctx.lineWidth = 2;
          ctx.strokeStyle = '#ffffff';
          ctx.stroke();
          ctx.restore();
        }
      }
    }

    // 游標十字線與即時浮動提示
    const tip = $('chartTooltip');
    if (state.hoverIndex >= 0 && state.hoverIndex < n) {
      const hi = state.hoverIndex;
      const xp = xOf(hi);
      ctx.save();
      ctx.strokeStyle = '#0f172a';
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(xp, padT);
      ctx.lineTo(xp, padT + ph);
      ctx.stroke();
      ctx.restore();

      const spy = getSpyBenchmarkResult();
      const valSel = mode === 'nav' ? fmtUsd(sel.chartNav[hi]) : `${sel.chartDd[hi]}%`;
      const valSpy = mode === 'nav' ? fmtUsd(spy.chartNav[hi]) : `${spy.chartDd[hi]}%`;
      tip.hidden = false;
      tip.innerHTML = `<div><strong>📅 ${dates[hi]}</strong></div>
        <div style="color:#fde68a;">● ${sel.name.slice(0, 18)}：<strong>${valSel}</strong></div>
        <div style="color:#93c5fd;">● 純 SPY 基準：${valSpy}</div>
        <div style="font-size:0.74rem;color:#cbd5e1;">當時防禦部位占比：${sel.chartDefRatio[hi]}%</div>`;
    } else {
      tip.hidden = true;
    }
  }

  function drawScatterPlot(ctx, W, H) {
    scatterHitBoxes = [];
    const padL = 68, padR = 36, padT = 30, padB = 42;
    const pw = W - padL - padR;
    const ph = H - padT - padB;

    const absMdds = state.results.map(r => Math.abs(r.mddPct));
    const cagrs = state.results.map(r => r.cagrPct);
    const minX = Math.max(5, Math.floor(Math.min(...absMdds) - 4));
    const maxX = Math.ceil(Math.max(...absMdds) + 4);
    const minY = Math.floor(Math.min(...cagrs) - 2);
    const maxY = Math.ceil(Math.max(...cagrs) + 2.5);

    const xOf = (m) => padL + ((m - minX) / Math.max(1, maxX - minX)) * pw;
    const yOf = (c) => padT + ph - ((c - minY) / Math.max(1, maxY - minY)) * ph;

    // 畫雙贏聖杯綠色象限 (以純 SPY 為十字準星)
    const spy = getSpyBenchmarkResult();
    const sx = xOf(Math.abs(spy.mddPct));
    const sy = yOf(spy.cagrPct);
    ctx.fillStyle = 'rgba(220, 252, 231, 0.65)';
    ctx.fillRect(padL, padT, Math.max(0, sx - padL), Math.max(0, sy - padT));
    ctx.fillStyle = '#15803d';
    ctx.font = 'bold 12px "Microsoft JhengHei", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('★ 雙贏超額象限（年化報酬勝過 SPY 且股災回撤更淺）', padL + 10, padT + 18);

    // 網格與座標軸
    ctx.strokeStyle = '#e2e8f0';
    ctx.fillStyle = '#475569';
    ctx.font = '11px "Microsoft JhengHei", sans-serif';
    for (let k = 0; k <= 5; k++) {
      const xv = minX + ((maxX - minX) * k) / 5;
      const xp = xOf(xv);
      ctx.beginPath(); ctx.moveTo(xp, padT); ctx.lineTo(xp, padT + ph); ctx.stroke();
      ctx.textAlign = 'center';
      ctx.fillText(`-${xv.toFixed(0)}%`, xp, padT + ph + 18);

      const yv = minY + ((maxY - minY) * k) / 5;
      const yp = yOf(yv);
      ctx.beginPath(); ctx.moveTo(padL, yp); ctx.lineTo(padL + pw, yp); ctx.stroke();
      ctx.textAlign = 'right';
      ctx.fillText(`${yv.toFixed(1)}%`, padL - 8, yp + 4);
    }

    ctx.textAlign = 'center';
    ctx.font = 'bold 11px "Microsoft JhengHei", sans-serif';
    ctx.fillText('最大回撤 MDD（越靠左越抗跌）', padL + pw / 2, H - 6);

    // SPY 十字參考虛線
    ctx.save();
    ctx.strokeStyle = '#2563eb';
    ctx.setLineDash([4, 4]);
    ctx.globalAlpha = 0.55;
    ctx.beginPath(); ctx.moveTo(sx, padT); ctx.lineTo(sx, padT + ph); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(padL, sy); ctx.lineTo(padL + pw, sy); ctx.stroke();
    ctx.restore();

    // 繪製各策略落點與分數標籤
    for (const r of state.results) {
      const isSel = r.planId === state.selectedPlanId;
      const xp = xOf(Math.abs(r.mddPct));
      const yp = yOf(r.cagrPct);
      const rad = isSel ? 9.5 : 6.5;
      scatterHitBoxes.push({ planId: r.planId, x: xp, y: yp, r: 12 });

      ctx.save();
      ctx.beginPath();
      ctx.arc(xp, yp, rad, 0, Math.PI * 2);
      ctx.fillStyle = r.color;
      ctx.fill();
      ctx.lineWidth = isSel ? 3 : 1.5;
      ctx.strokeStyle = isSel ? '#0f172a' : '#ffffff';
      ctx.stroke();

      ctx.fillStyle = isSel ? '#0f172a' : '#334155';
      ctx.font = `${isSel ? 'bold 12px' : '11px'} "Microsoft JhengHei", sans-serif`;
      ctx.textAlign = xp > padL + pw * 0.72 ? 'right' : 'left';
      const offset = xp > padL + pw * 0.72 ? -12 : 11;
      const shortLbl = r.name.replace(/^策略[0-9A-Z]+：/, '').slice(0, 16);
      ctx.fillText(`${shortLbl} (${r.score}分)`, xp + offset, yp + 4);
      ctx.restore();
    }
    $('chartTooltip').hidden = true;
  }

  // =====================================================
  // 🎬 PPT 上台簡報播放模式（含逐步聚光燈 Highlight 動畫 + 現場挑戰模擬器）
  // =====================================================
  function buildSlides() {
    const sc7 = DATA.scenarios[0];
    const rSpy = ENG.runBacktest(DATA, sc7, ENG.getDefaultPlans()[0]);
    const r0050 = ENG.runBacktest(DATA, sc7, ENG.getDefaultPlans()[1]);
    const r73Ief = ENG.runBacktest(DATA, sc7, ENG.getDefaultPlans()[3]);
    const r73Tb = ENG.runBacktest(DATA, sc7, ENG.getDefaultPlans()[4]);
    const rS4_38 = ENG.runBacktest(DATA, sc7, ENG.getDefaultPlans()[6]);
    const rGoldKing = ENG.runBacktest(DATA, sc7, ENG.getDefaultPlans()[8]);
    const rMomKing = ENG.runBacktest(DATA, sc7, ENG.getDefaultPlans()[9]);
    const rCashDca = ENG.runBacktest(DATA, sc7, ENG.getDefaultPlans()[11]);

    // Slide 6 現場互動挑戰計算
    const challengePlan = {
      id: 'ppt_chal',
      name: '簡報現場挑戰策略',
      initialCapital: 1000000,
      rebalance: 'YE',
      mode: 'lump',
      weights: { SPY: 30, TW0050_USD: 30, TBILL: 20, GLD: 20 },
      attack: {
        enabled: state.pptChallengeDrop > 0,
        signalMode: state.pptChallengeDual ? 'dual' : 'spy',
        dropPct: state.pptChallengeDrop || 38,
        cutDefensePct: 100,
        buyTarget: state.pptChallengeTarget,
        exitMode: 'prev_peak'
      }
    };
    const rChal = ENG.runBacktest(DATA, sc7, challengePlan);

    return [
      {
        kicker: 'Slide 01 / 08 · 第七組開場破題（2020/01 – 2026/11）',
        title: '一張 27 年跨資產報酬表，傳遞了哪三個顛覆直覺的投資真相？',
        loadPlanId: 'p_spy100',
        points: [
          {
            tag: '真相 01 · 風水輪流轉',
            title: '沒有永遠連霸的單一資產（均值回歸鐵律）',
            num: '2000–02 SPY 連跌三年 vs 2023–26 AI 狂潮',
            body: '單押美股 SPY 雖在 2020–2026 翻至 $250.4 萬，卻得承受 -33.7% 熔斷；單押台股 0050 雖衝上 $447.7 萬（USD），2022 年卻一度腰斬回撤 -43.14%！'
          },
          {
            tag: '真相 02 · 2022 股債雙殺警鐘',
            title: '傳統中長債 IEF 只防「降息股災」，防不了「通膨暴力升息」',
            num: '2022 年 SPY -18.2% · IEF 同步暴跌 -15.2%',
            body: '2000、2008、2020 降息救市時 IEF 大漲 +10%~+18% 完美護盤；但 2022 俄烏戰爭引爆惡性通膨，股債竟然齊跌！'
          },
          {
            tag: '真相 03 · 老師挑選標的的深意',
            title: '為何表上特別放「1-3月 T-Bill、PDBC 與 GLD」？',
            num: '2022 唯三抗跌：PDBC +19.2% · 短債 +1.4% · GLD -0.8%',
            body: '這正是教材用心良苦之處：面對全天候宏觀風暴，防禦端必須納入零存續期短債與實質資產（黃金／大宗商品），才能補齊傳統股債拼圖！'
          }
        ]
      },
      {
        kicker: 'Slide 02 / 08 · 資料來源嚴格查核報告',
        title: '右側財表資料來源正確嗎？程式逐年比對揪出「四大隱藏眉角」',
        loadPlanId: 'p_0050_100',
        points: [
          {
            tag: '查核 01 · 時間戳記破案',
            title: '表上「2026 年」其實是 2026/12/11 截圖，非題目 2026/11！',
            num: '12/11 SPY +4.23% vs 11/30 題目截止 +8.32%',
            body: '經日線掃描，表列 SPY 4.23%、短債 3.49%、IEF -1.05%、GLD -14.01% 小數點後兩位 100% 吻合 2026/12/11 收盤！本組同步備妥 11/30 與 12/11 雙口徑數據。'
          },
          {
            tag: '查核 02 · 匯率與早期拼接陷阱',
            title: '0050 為「新臺幣原幣」未扣美元匯差，且 2000–02 漏計股息',
            num: '0050 原幣 $491 萬 vs 折算真實美金 $448 萬',
            body: '題目給 100 萬「美金」，必須計入台幣貶值匯差才嚴謹！另查出 0050 在 2003 掛牌前（2000–2002）是直接貼加權價格指數 (^TWII)，漏計當年股息。'
          },
          {
            tag: '查核 03 · 代理指數全數解碼',
            title: '為何短債在 2010–2015 出現 -0.04% ~ -0.13% 負報酬？',
            num: '100% 吻合 BIL ETF（零利率扣除 0.14% 管理費）',
            body: '其餘掛牌前數據亦全數驗證：IEF 2000–02 來自 VFITX；PDBC 2007–14 來自姊妹基金 DBC；2005–2025 所有 ETF 含息總報酬準確率達 99.9%+！'
          }
        ]
      },
      {
        kicker: 'Slide 03 / 08 · 競賽必答問題 A',
        title: '問題 A：股債共舞的策略，真的可以應付股災嗎？',
        loadPlanId: 'p_73_tbill',
        points: [
          {
            tag: '實證對決 · 82 / 73 / 55 法則',
            title: '短債（1-3M T-Bill）全面擊敗傳統中長債（IEF）！',
            num: `73 短債 ${fmtWan(r73Tb.finalUsd)} > 73 中長債 ${fmtWan(r73Ief.finalUsd)}`,
            body: '在 2020–2026 七年間，無論 82、73 或 55 法則，搭配短債期末皆多賺 $9 萬～$17.5 萬美金，且 55 短債將最大回撤從大盤 -33.7% 壓低至僅 -17.14%！'
          },
          {
            tag: '情境拆解 · 兩場股災不同命',
            title: '2020 降息股災兩者皆贏，2022 升息股災唯有短債生還',
            num: 'IEF 波段最大回撤高達 -23.92%（至今未回前高）',
            body: '當你要在股災底部「賣債買股」時，中長債自己在 2022 年也跌了兩成（抄底子彈縮水）；短債則全程零回撤並於 2023–26 每年貢獻 4%~5.2% 高息！'
          },
          {
            tag: '問題 A 標準結論',
            title: '能應付股災，但現代股債共舞必須「以短債為核心防線」',
            num: '回撤砍半（-33.7% ➔ -17%~-23%），抱得住才拿得到複利',
            body: '股債共舞真正的價值是防止投資人在 2020/03 或 2022/10 恐慌斷頭，並為「神龍擺尾」儲備隨時可發射的滿額現金彈藥。'
          }
        ]
      },
      {
        kicker: 'Slide 04 / 08 · 競賽必答問題 B & 高現金支線',
        title: '問題 B：可以穩定獲利嗎？直覺雙核心與高現金定期定額實證',
        loadPlanId: 'p_cash_dca_smart',
        points: [
          {
            tag: '策略 4 · 台美雙股 + 短中雙債',
            title: '30% SPY + 30% 0050 + 20% 短債 + 20% IEF（每年再平衡）',
            num: `期末 ${fmtWan(rS4_38.finalUsd)} · 年化 ${rS4_38.cagrPct}% · 7 年中 6 年正報酬`,
            body: '橫跨疫情、俄烏戰爭、關稅戰，年化波動度壓低至 12.2%（不到單押股票的一半），夏普比率從純 SPY 的 0.65 大幅躍升至 0.80！'
          },
          {
            tag: '高現金支線 · 心態最穩打法',
            title: '永久保留 30% 短債高現金底倉 + 定期定額 + 股災 3.5 倍加速扣款',
            num: `期末 ${fmtWan(rCashDca.finalUsd)}（反超單筆梭哈純 SPY 的 ${fmtWan(rSpy.finalUsd)}！）`,
            body: '未投入現金停泊於 T-Bill 領息不閒置；平時每月紀律扣款，遇股市跌破 -20% 自動啟動 3.5 倍扣款抄底、創高後補回 30% 現金墊，MDD 僅 -24.16%！'
          }
        ]
      },
      {
        kicker: 'Slide 05 / 08 · 挑戰書上經典「跌 38% 神龍擺尾」',
        title: '震撼發現：為何書上「大盤跌 38% 發動攻擊」在第七組區間 0 次觸發？',
        loadPlanId: 'p_s4_drg38',
        points: [
          {
            tag: '盲點解剖 01 · 央行救市變快了',
            title: '2020 新冠熔斷 SPY 止步於 -33.72%，差 4.3% 飲恨踏空！',
            num: '2008 海嘯跌 -55.2% vs 2020 熔斷跌 -33.7% vs 2022 跌 -24.5%',
            body: '書上 -38% 法則源於 2000 網路泡沫 (-47%) 與 2008 金融海嘯 (-55%)；但在現代聯準會極速印鈔救市下，死守 SPY -38% 會整整七年一槍未發！'
          },
          {
            tag: '盲點解剖 02 · 被忽略的另一具引擎',
            title: '2022 年 SPY 雖沒跌到 38%，但台股 0050 (USD) 跌了 -43.14%！',
            num: '單盯美股 = 0 次觸發；台美雙引擎各自監控 = 精準抄底台積電大底！',
            body: '只要將規則升級為「台美各自計算回撤，誰跌破門檻就割債去買誰」，即便維持 -38%，2022/09 也能精準抄底 0050 並大賺 +76% 反彈！'
          }
        ]
      },
      {
        kicker: 'Slide 06 / 08 · 現場互動實測：發動攻擊的最佳比例',
        title: '現場挑戰：跌多少發動攻擊？割多少過去？轉買誰爆發力最強？',
        loadPlanId: 'p_gold_king',
        isInteractiveChallenge: true,
        challengeResult: rChal,
        points: [
          {
            tag: '現場試算結果（100萬美金 · 股60/短債20/金20基底）',
            title: `設定：跌 -${state.pptChallengeDrop}% 發動（${state.pptChallengeDual ? '台美雙引擎各自觸發' : '單看美股 SPY'}）➔ 買入 ${state.pptChallengeTarget === 'pro_rata' ? '原股票比例' : state.pptChallengeTarget}`,
            num: `期末實拿：${fmtUsd(rChal.finalUsd)}（CAGR ${rChal.cagrPct}% · MDD ${rChal.mddPct}%）`,
            body: `在此設定下共發動 ${rChal.trades.filter(t => t.type === 'attack').length} 次攻擊（總動作 ${rChal.trades.length} 筆），較靜態不攻擊多創造顯著超額報酬！點擊上方按鈕現場切換給全班看！`
          },
          {
            tag: '實證黃金律',
            title: '現代市場最佳攻擊甜蜜點：「-28% ~ -30%」＋「回到前高割回」',
            num: '2020/03/20 熔斷谷底前一日進場 · 2020/08/10 回前高鎖利 +51%',
            body: '優先割出零回撤的短債 T-Bill 發動攻擊，既不會在 -15% 小修正過早打光彈藥，也不會像 -38% 苦等不到進場點。'
          }
        ]
      },
      {
        kicker: 'Slide 07 / 08 · 競賽必答問題 C（超額報酬 Alpha 王牌）',
        title: '問題 C：加入何種資產與學派戰術，能拿到輾壓大盤的超額報酬？',
        loadPlanId: 'p_mom_qqq_attack',
        points: [
          {
            tag: '王牌方案 1 · 黃金取代中長債 + 雙引擎神龍',
            title: '30% SPY + 30% 0050 + 20% 短債 + 20% GLD（跌 28% 雙引擎抄底）',
            num: `期末 ${fmtUsd(rGoldKing.finalUsd)}（贏純 SPY +$72.1 萬 · MDD 僅 ${rGoldKing.mddPct}%）`,
            body: 'GLD 在 2020 印鈔 (+24.8%)、2022 雙殺 (-0.8%) 與 2023–25 央行購金潮完勝 IEF，夏普比率突破 1.004！'
          },
          {
            tag: '王牌方案 2 · 動能學派 SPMO + 科技箭頭 QQQ',
            title: '平時 40% SPMO(動能) + 30% 0050 + 15% 短債 + 15% 金 ➔ 跌 28% 全割攻 QQQ',
            num: `期末 ${fmtUsd(rMomKing.finalUsd)}（年化 ${rMomKing.cagrPct}% · MDD 僅 ${rMomKing.mddPct}% · 評分 83 分全場第一！）`,
            body: '結合先前美股研究體會：移除拖累牛市的低波 SPLV，平時用動能學派 SPMO 汰弱留強，股災時把防禦池割去買反彈最猛的 QQQ，回前高即收割！'
          }
        ]
      },
      {
        kicker: 'Slide 08 / 08 · 支線二全組別制霸總結（第 1 組～第 9 組全題庫橫掃）',
        title: '把其他組的作業也全算了！跨四組歷史區間「通殺全場」的終極驗證',
        loadPlanId: 'p_gold_king',
        points: DATA.scenarios.slice(0, 4).map(scItem => {
          const rS = ENG.runBacktest(DATA, scItem, ENG.getDefaultPlans()[0]);
          const rG = ENG.runBacktest(DATA, scItem, ENG.getDefaultPlans()[8]);
          const rM = ENG.runBacktest(DATA, scItem, ENG.getDefaultPlans()[9]);
          return {
            tag: scItem.badge,
            title: scItem.shortTitle,
            num: `純SPY ${fmtWan(rS.finalUsd)} ➔ 黃金雙神龍 ${fmtWan(rG.finalUsd)} / 動能王牌 ${fmtWan(rM.finalUsd)}`,
            body: `純 SPY 最大回撤 ${rS.mddPct}%；動能+QQQ神龍王牌回撤僅 ${rM.mddPct}%，在全部四個組別區間達成「期末賺更多且股災跌更少」雙重完勝！`
          };
        })
      }
    ];
  }

  function renderPpt() {
    const slides = buildSlides();
    state.slideIdx = Math.max(0, Math.min(slides.length - 1, state.slideIdx));
    const sl = slides[state.slideIdx];
    if (state.spotlightIdx >= sl.points.length) state.spotlightIdx = 0;

    $('pptCounter').textContent = `投影片 ${state.slideIdx + 1} / ${slides.length}`;
    $('pptDots').innerHTML = slides.map((_, idx) =>
      `<button type="button" class="ppt-dot" data-sidx="${idx}" aria-label="跳至第 ${idx + 1} 頁" ${idx === state.slideIdx ? 'aria-current="step"' : ''}></button>`
    ).join('');
    for (const d of $('pptDots').querySelectorAll('[data-sidx]')) {
      d.onclick = () => {
        state.slideIdx = Number(d.dataset.sidx);
        state.spotlightIdx = 0;
        renderPpt();
      };
    }

    $('pptKicker').textContent = sl.kicker;
    $('pptTitle').textContent = sl.title;

    const stage = $('pptStage');
    stage.classList.toggle('has-spotlight', state.spotlightIdx >= 0);

    // Slide 6 互動挑戰小面板
    const liveBox = $('pptLiveChallenge');
    if (sl.isInteractiveChallenge) {
      liveBox.hidden = false;
      liveBox.innerHTML = `
        <div style="display:flex;flex-wrap:wrap;gap:0.75rem;align-items:center;justify-content:space-between;">
          <div>
            <strong style="color:#fbbf24;">🎛️ 簡報現場互動挑戰：點擊切換「發動攻擊門檻」與「攻擊箭頭」</strong>
            <div style="font-size:0.82rem;color:#cbd5e1;">讓全班親眼看到 -38% 踏空 vs -28% 雙引擎與轉買 QQQ/SPMO 的威力</div>
          </div>
          <div style="display:flex;flex-wrap:wrap;gap:0.4rem;">
            ${[38, 30, 28, 20].map(d => `<button type="button" class="chip" data-ppt-drop="${d}" aria-pressed="${state.pptChallengeDrop === d}">跌 -${d}% ${d === 38 ? '(書上)' : ''}</button>`).join('')}
            <button type="button" class="chip" data-ppt-dual="1" aria-pressed="${state.pptChallengeDual}">台美雙引擎各自觸發</button>
            ${[['pro_rata', '買原股'], ['QQQ', '攻 QQQ'], ['SPMO', '攻 SPMO']].map(([k, lbl]) =>
              `<button type="button" class="chip" data-ppt-target="${k}" aria-pressed="${state.pptChallengeTarget === k}">${lbl}</button>`
            ).join('')}
          </div>
        </div>
      `;
      for (const b of liveBox.querySelectorAll('[data-ppt-drop]')) {
        b.onclick = () => { state.pptChallengeDrop = Number(b.dataset.pptDrop); renderPpt(); };
      }
      for (const b of liveBox.querySelectorAll('[data-ppt-dual]')) {
        b.onclick = () => { state.pptChallengeDual = !state.pptChallengeDual; renderPpt(); };
      }
      for (const b of liveBox.querySelectorAll('[data-ppt-target]')) {
        b.onclick = () => { state.pptChallengeTarget = b.dataset.pptTarget; renderPpt(); };
      }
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

    $('btnPptOpenLab').onclick = () => {
      if (sl.loadPlanId) {
        state.selectedPlanId = sl.loadPlanId;
        loadPlanIntoCustom(sl.loadPlanId);
      }
      switchView('lab');
    };
  }

  function stepPptForward() {
    const slides = buildSlides();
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
      const slides = buildSlides();
      state.spotlightIdx = slides[state.slideIdx].points.length - 1;
      renderPpt();
    }
  }

  // =====================================================
  // 📚 支線三：2000–2026 歷史報酬總表 & 學派圖鑑 & 全組別橫向對比
  // =====================================================
  function renderHistory() {
    // 1. 九大資產學派圖鑑與實戰體會
    $('schoolGrid').innerHTML = DATA.assets.map(a => `
      <article class="school-card" style="border-block-start-color:${a.color};">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:0.5rem;">
          <span class="school-badge">${a.school}</span>
          <small style="color:#64748b;font-weight:700;">ETF掛牌：${a.inception}</small>
        </div>
        <h3 style="margin:0.2rem 0 0.35rem;font-size:1.02rem;color:#0f172a;">${a.name}</h3>
        <div style="font-size:0.77rem;color:#475569;margin-block-end:0.45rem;">📌 資料來源：${a.proxyNote}</div>
        <p style="margin:0;font-size:0.85rem;color:#1e293b;background:#f8fafc;padding:0.55rem 0.7rem;border-radius:8px;border-inline-start:3px solid ${a.color};">
          <strong>💡 實戰體會：</strong>${a.insight}
        </p>
      </article>
    `).join('');

    // 2. 支線二全組別橫向 PK 一覽表
    const keyPlans = ENG.getDefaultPlans();
    const gCols = DATA.scenarios;
    $('allGroupsHead').innerHTML = `<tr><th>策略名稱</th>${gCols.map(g => `<th>${g.shortTitle}<br><small style="font-weight:600;color:#64748b;">期末實拿 / MDD</small></th>`).join('')}</tr>`;
    $('allGroupsBody').innerHTML = keyPlans.map(p => {
      const cells = gCols.map(g => {
        const res = ENG.runBacktest(DATA, g, { ...p, initialCapital: 1000000, useTwd0050: state.useTwd0050 });
        return `<td data-label="${g.shortTitle}"><strong>${fmtWan(res.finalUsd)}</strong> <span style="font-size:0.76rem;color:#64748b;">(${fmtPct(res.cagrPct)})</span><br><span class="neg" style="font-size:0.77rem;">MDD ${res.mddPct}%</span></td>`;
      }).join('');
      return `<tr class="strat-row" data-jump-plan="${p.id}"><th scope="row">${p.name}</th>${cells}</tr>`;
    }).join('');

    for (const tr of $('allGroupsBody').querySelectorAll('[data-jump-plan]')) {
      tr.onclick = () => {
        state.selectedPlanId = tr.dataset.jumpPlan;
        switchView('lab');
      };
    }

    // 3. 2000–2026 完整 27 年年度報酬矩陣（保留老師原始六大欄位 + 擴充 QQQ / SPMO / SPLV / 0050_USD）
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

    $('historyTableBody').innerHTML = DATA.annualTable.map(row => {
      const ext = useNov ? row.expanded_nov30 : row.expanded_dec11;
      const t = row.teacher;
      const is2026 = row.year === 2026;
      const cSpy = useNov && is2026 ? ext.SPY : t.SPY;
      const c0050 = useNov && is2026 ? ext.TW0050_TWD : t['0050'];
      const cTb = useNov && is2026 ? ext.TBILL : t.TBILL;
      const cIef = useNov && is2026 ? ext.IEF : t.IEF;
      const cPdbc = useNov && is2026 ? ext.PDBC : t.PDBC;
      const cGld = useNov && is2026 ? ext.GLD : t.GLD;
      const yrLabel = is2026 ? (useNov ? '2026 (至11/30題目)' : '2026 (課堂原表12/11)') : String(row.year);
      const cell = (val, label) => `<td data-label="${label}" style="${heatBg(val)}">${val != null ? fmtPct(val) : '—'}</td>`;
      return `
        <tr>
          <th scope="row">${yrLabel}</th>
          ${cell(cSpy, 'SPY (原表)')}
          ${cell(c0050, '0050 (原表TWD)')}
          ${cell(cTb, '1-3月T-Bill (原表)')}
          ${cell(cIef, 'IEF (原表)')}
          ${cell(cPdbc, 'PDBC (原表)')}
          ${cell(cGld, 'GLD (原表)')}
          ${cell(ext.TW0050_USD, '0050 (USD真實匯率)')}
          ${cell(ext.QQQ, 'QQQ (科技成長)')}
          ${cell(ext.SPMO, 'SPMO (動能學派)')}
          ${cell(ext.SPLV, 'SPLV (低波學派)')}
        </tr>
      `;
    }).join('');
  }

  // =====================================================
  // 匯出下載中心（Markdown 完整報告 / CSV 數據表 / JSON 策略配置）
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

  function exportMarkdownReport() {
    const sc = getScenario();
    const sel = getSelectedResult();
    const spy = getSpyBenchmarkResult();
    const planObj = getAllActivePlans().find(p => p.id === sel.planId) || state.customPlan;

    const lines = [
      `# 102 課程 PK 競賽分析報告 — ${sc.title}`,
      ``,
      `- **回測區間**：\`${DATA.dates[sc.startIdx]}\` 至 \`${DATA.dates[sc.endIdx]}\`（${sc.periodLabel}）`,
      `- **投入本金**：${fmtUsd(sel.totalInvested)}（期初 ${fmtUsd(state.initialCapital)}，每年追加 ${fmtUsd(state.annualAddition)}）`,
      `- **主推聚焦策略**：**${sel.name}**`,
      `- **策略執行契約**：${ENG.describeStrategyRule(planObj)}`,
      ``,
      `## 一、三大競賽問題核心解答`,
      `- **A. 股債共舞的策略，可以應付股災嗎？**`,
      `  ${sc.summaryA}`,
      `- **B. 可以穩定獲利嗎？**`,
      `  ${sc.summaryB}`,
      `- **C. 可以加入何種資產、戰術調整，以獲得超額報酬？**`,
      `  ${sc.summaryC}`,
      ``,
      `## 二、聚焦策略逐年資產結算（哪一年拿到多少錢）`,
      `| 年份 | 年底帳戶實拿資產 (USD) | 當年度報酬率 | 戰術動作次數 |`,
      `| :--- | ---: | ---: | :---: |`,
      ...sel.yearly.map(y => `| ${y.year} | ${fmtUsd(y.balanceUsd)} | ${fmtPct(y.returnPct)} | ${y.tradeCount} |`),
      ``,
      `## 三、同區間各策略績效排行榜`,
      `| 策略名稱 | 戰鬥評分 | 期末實拿 (USD) | 較純 SPY 差額 | 年化 CAGR | 最大回撤 MDD | 夏普 | 卡瑪 | 攻擊次數 |`,
      `| :--- | :---: | ---: | ---: | ---: | ---: | ---: | ---: | :---: |`,
      ...state.results.map(r => {
        const d = r.finalUsd - spy.finalUsd;
        return `| ${r.name} | ${r.score} | ${fmtUsd(r.finalUsd)} | ${d >= 0 ? '+' : '-'}${fmtUsd(Math.abs(d))} | ${fmtPct(r.cagrPct)} | ${r.mddPct}% | ${r.sharpe} | ${r.calmar} | ${r.trades.filter(t => t.type === 'attack').length} |`;
      }),
      ``,
      `## 四、神龍擺尾動態攻擊與收割紀錄`,
      ...(sel.trades.length
        ? sel.trades.map(t => `- **${t.date}** 【${t.title}】：${t.detail}（帳戶總值：${fmtUsd(t.portfolioUsd)}）`)
        : [`- 本策略於此區間無動態攻擊觸發紀錄。`])
    ];
    triggerDownload(`102課程報告_${sc.id}_${sel.planId}.md`, lines.join('\n'), 'text/markdown;charset=utf-8');
  }

  function exportCsvData() {
    const sc = getScenario();
    const spy = getSpyBenchmarkResult();
    const rows = [
      ['題目區間', sc.title, '起日', DATA.dates[sc.startIdx], '迄日', DATA.dates[sc.endIdx]],
      [],
      ['策略代碼', '策略名稱', '戰鬥評分', '總投入美金', '期末實拿美金', '淨利美金', '較純SPY差額', '總報酬率(%)', '年化報酬CAGR(%)', '最大回撤MDD(%)', '年化波動度(%)', '夏普比率', '卡瑪比率', '谷底日期', '回本日期', '攻擊觸發次數']
    ];
    for (const r of state.results) {
      rows.push([
        r.planId, r.name, r.score, r.totalInvested, r.finalUsd, r.netProfitUsd,
        r.finalUsd - spy.finalUsd, r.totalReturnPct, r.cagrPct, r.mddPct, r.volPct,
        r.sharpe, r.calmar, r.mddTroughDate, r.mddRecoveryDate,
        r.trades.filter(t => t.type === 'attack').length
      ]);
    }
    rows.push([], ['=== 目前選中策略逐年拿到多少錢 ===', getSelectedResult().name], ['年份', '年底帳戶美金', '當年報酬率(%)', '當年戰術動作數']);
    for (const y of getSelectedResult().yearly) {
      rows.push([y.year, y.balanceUsd, y.returnPct, y.tradeCount]);
    }
    const csvText = '\uFEFF' + rows.map(r => r.map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\r\n');
    triggerDownload(`102課程回測數據_${sc.id}.csv`, csvText, 'text/csv;charset=utf-8');
  }

  function exportStrategyJson() {
    const payload = {
      exportedAt: new Date().toISOString(),
      scenarioId: state.scenarioId,
      initialCapital: state.initialCapital,
      annualAddition: state.annualAddition,
      customPlan: state.customPlan,
      contractText: ENG.describeStrategyRule(state.customPlan),
      savedPlans: state.plans
    };
    triggerDownload('102課程_我的投資策略配置.json', JSON.stringify(payload, null, 2), 'application/json;charset=utf-8');
  }

  // =====================================================
  // 初始化 DOM 控制項與事件綁定
  // =====================================================
  function initControls() {
    // 導覽列切換
    for (const btn of document.querySelectorAll('.nav-btn[data-view]')) {
      btn.onclick = () => switchView(btn.dataset.view);
    }

    // 匯出按鈕
    $('btnExportMd').onclick = exportMarkdownReport;
    $('btnExportCsv').onclick = exportCsvData;
    $('btnExportJson').onclick = exportStrategyJson;

    // 動態建立 9 大資產權重滑桿
    const wBox = $('weightSliders');
    wBox.innerHTML = ENG.ASSET_KEYS.map(k => {
      const info = ASSET_LABELS[k];
      const val = state.customPlan.weights[k] || 0;
      return `
        <div class="weight-item">
          <div class="weight-name">
            <strong>${info.short}</strong>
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
      recomputeAll();
      renderLab();
    };
    for (const k of ENG.ASSET_KEYS) {
      $(`rng_${k}`).oninput = (e) => onWeightEdit(k, e.target.value);
      $(`num_${k}`).onchange = (e) => onWeightEdit(k, e.target.value);
    }

    // 一鍵配平 100%
    $('btnNormalizeWeights').onclick = () => {
      let sum = ENG.ASSET_KEYS.reduce((a, k) => a + Number(state.customPlan.weights[k] || 0), 0);
      if (sum <= 0) {
        state.customPlan.weights.SPY = 100;
      } else {
        let running = 0;
        let maxKey = 'SPY';
        for (const k of ENG.ASSET_KEYS) {
          if ((state.customPlan.weights[k] || 0) > (state.customPlan.weights[maxKey] || 0)) maxKey = k;
        }
        for (const k of ENG.ASSET_KEYS) {
          const norm = Math.round((Number(state.customPlan.weights[k] || 0) / sum) * 100);
          state.customPlan.weights[k] = norm;
          running += norm;
        }
        state.customPlan.weights[maxKey] += (100 - running);
      }
      state.selectedPlanId = 'p_live_custom';
      recomputeAll();
      renderLab();
    };

    // 資金與模式輸入
    $('inpInitial').onchange = (e) => {
      state.initialCapital = Math.max(10000, Number(e.target.value) || 1000000);
      recomputeAll();
      renderLab();
    };
    $('inpAddition').onchange = (e) => {
      state.annualAddition = Math.max(0, Number(e.target.value) || 0);
      recomputeAll();
      renderLab();
    };
    $('selCurrencyMode').onchange = (e) => {
      state.useTwd0050 = e.target.value === 'twd';
      recomputeAll();
      renderLab();
    };
    $('selExecMode').onchange = (e) => {
      state.customPlan.mode = e.target.value;
      if (state.customPlan.mode === 'cash_dca' && (state.customPlan.weights.TBILL || 0) < 10) {
        state.customPlan.weights.TBILL = 30;
      }
      state.selectedPlanId = 'p_live_custom';
      recomputeAll();
      renderLab();
    };
    $('selRebalance').onchange = (e) => {
      state.customPlan.rebalance = e.target.value;
      state.selectedPlanId = 'p_live_custom';
      recomputeAll();
      renderLab();
    };
    $('inpDcaMonths').onchange = (e) => {
      state.customPlan.dcaMonths = Math.max(6, Math.min(120, Number(e.target.value) || 36));
      state.selectedPlanId = 'p_live_custom';
      recomputeAll();
      renderLab();
    };
    $('chkDcaBoost').onchange = (e) => {
      state.customPlan.dcaDipBoost = e.target.checked;
      state.selectedPlanId = 'p_live_custom';
      recomputeAll();
      renderLab();
    };

    // 神龍攻擊控制項
    $('chkAttackEnabled').onchange = (e) => {
      state.customPlan.attack.enabled = e.target.checked;
      state.selectedPlanId = 'p_live_custom';
      recomputeAll();
      renderLab();
    };
    $('selSignalMode').onchange = (e) => {
      state.customPlan.attack.signalMode = e.target.value;
      state.selectedPlanId = 'p_live_custom';
      recomputeAll();
      renderLab();
    };
    $('rngDropPct').oninput = (e) => {
      state.customPlan.attack.enabled = true;
      state.customPlan.attack.dropPct = Number(e.target.value);
      state.selectedPlanId = 'p_live_custom';
      recomputeAll();
      renderLab();
    };
    for (const btn of document.querySelectorAll('[data-drop-chip]')) {
      btn.onclick = () => {
        const d = Number(btn.dataset.dropChip);
        if (d === 0) {
          state.customPlan.attack.enabled = false;
        } else {
          state.customPlan.attack.enabled = true;
          state.customPlan.attack.dropPct = d;
        }
        state.selectedPlanId = 'p_live_custom';
        recomputeAll();
        renderLab();
      };
    }
    for (const btn of document.querySelectorAll('[data-cut-chip]')) {
      btn.onclick = () => {
        state.customPlan.attack.enabled = true;
        state.customPlan.attack.cutDefensePct = Number(btn.dataset.cutChip);
        state.selectedPlanId = 'p_live_custom';
        recomputeAll();
        renderLab();
      };
    }
    $('selBuyTarget').onchange = (e) => {
      state.customPlan.attack.buyTarget = e.target.value;
      state.selectedPlanId = 'p_live_custom';
      recomputeAll();
      renderLab();
    };
    $('selExitMode').onchange = (e) => {
      state.customPlan.attack.exitMode = e.target.value;
      state.selectedPlanId = 'p_live_custom';
      recomputeAll();
      renderLab();
    };

    // 儲存自訂方案至比較列表
    $('btnSaveCustomPlan').onclick = () => {
      const nameInput = prompt('請為這組自訂戰術命名（將加入下方排行榜同場比較）：', `自訂戰術 #${state.plans.length - 10}`);
      if (!nameInput) return;
      const palette = ['#e11d48', '#7c3aed', '#059669', '#ea580c', '#0284c7'];
      const newId = 'p_saved_' + Date.now();
      const cloned = JSON.parse(JSON.stringify(state.customPlan));
      cloned.id = newId;
      cloned.name = nameInput;
      cloned.color = palette[state.plans.length % palette.length];
      state.plans.unshift(cloned);
      state.selectedPlanId = newId;
      recomputeAll();
      renderLab();
    };

    // 複製策略契約文字
    $('btnCopyContract').onclick = () => {
      const txt = ENG.describeStrategyRule(state.customPlan);
      navigator.clipboard?.writeText(txt);
      $('btnCopyContract').textContent = '✅ 已複製契約條文！';
      setTimeout(() => { $('btnCopyContract').textContent = '📋 複製策略條文寫入報告'; }, 1800);
    };

    // 圖表視角切換
    for (const btn of document.querySelectorAll('[data-chart-mode]')) {
      btn.onclick = () => {
        state.chartMode = btn.dataset.chartMode;
        for (const b of document.querySelectorAll('[data-chart-mode]')) {
          b.setAttribute('aria-pressed', String(b === btn));
        }
        drawMainChart();
      };
    }

    // Canvas 互動（游標查價 & 點擊散佈圖圓點切換策略）
    const canvas = $('mainCanvas');
    canvas.addEventListener('mousemove', (e) => {
      const rect = canvas.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      if (state.chartMode === 'scatter') {
        const hit = scatterHitBoxes.find(h => Math.hypot(mx - h.x, my - h.y) <= h.r);
        canvas.style.cursor = hit ? 'pointer' : 'default';
        return;
      }
      canvas.style.cursor = 'crosshair';
      const padL = 72, padR = 26;
      const pw = rect.width - padL - padR;
      const n = getSelectedResult().chartDates.length;
      const ratio = (mx - padL) / Math.max(1, pw);
      if (ratio >= 0 && ratio <= 1) {
        state.hoverIndex = Math.round(ratio * (n - 1));
      } else {
        state.hoverIndex = -1;
      }
      drawMainChart();
    });
    canvas.addEventListener('mouseleave', () => {
      state.hoverIndex = -1;
      drawMainChart();
    });
    canvas.addEventListener('click', (e) => {
      if (state.chartMode !== 'scatter') return;
      const rect = canvas.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      const hit = scatterHitBoxes.find(h => Math.hypot(mx - h.x, my - h.y) <= h.r);
      if (hit) {
        state.selectedPlanId = hit.planId;
        renderLab();
      }
    });
    window.addEventListener('resize', () => {
      if (state.view === 'lab') drawMainChart();
    });

    // PPT 控制項與鍵盤快捷鍵
    $('btnPptPrev').onclick = stepPptBackward;
    $('btnPptNext').onclick = stepPptForward;
    $('btnPptAllLight').onclick = () => {
      state.spotlightIdx = state.spotlightIdx === -1 ? 0 : -1;
      renderPpt();
    };
    $('btnPptFullscreen').onclick = () => {
      const stage = $('pptStage');
      if (!document.fullscreenElement) stage.requestFullscreen?.();
      else document.exitFullscreen?.();
    };
    document.addEventListener('keydown', (e) => {
      if (state.view !== 'ppt') return;
      if (e.target.matches('input, select, textarea, button')) return;
      if (e.key === 'ArrowRight' || e.key === ' ') {
        e.preventDefault();
        stepPptForward();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        stepPptBackward();
      }
    });

    // 支線三歷史表口徑切換
    for (const btn of document.querySelectorAll('[data-hist-cutoff]')) {
      btn.onclick = () => {
        state.historyCutoff = btn.dataset.histCutoff;
        for (const b of document.querySelectorAll('[data-hist-cutoff]')) {
          b.setAttribute('aria-pressed', String(b === btn));
        }
        renderHistory();
      };
    }

    // 規則說明 Dialog (遵循 Modern Web Guidance light-dismiss fallback)
    const dlg = $('ruleDialog');
    $('btnOpenGuide').onclick = () => dlg.showModal();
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

  // 啟動
  recomputeAll();
  renderScenarioBar();
  initControls();
  renderLab();
})();
