// 102 課程全組別 PK 戰情室 — 前端毫秒級逐日回測與動態攻擊模擬引擎
(function (global) {
  'use strict';

  const ASSET_KEYS = ['SPY', 'TW0050_USD', 'TBILL', 'IEF', 'GLD', 'PDBC', 'QQQ', 'SPMO', 'SPLV'];
  const BASIC_ASSET_KEYS = ['SPY', 'TW0050_USD', 'TBILL', 'IEF', 'GLD', 'PDBC'];
  const ADVANCED_ASSET_KEYS = ['QQQ', 'SPMO', 'SPLV'];
  const DEFENSE_ORDER = ['TBILL', 'IEF', 'GLD', 'PDBC', 'SPLV'];
  const EQUITY_SET = new Set(['SPY', 'TW0050_USD', 'TW0050_TWD', 'QQQ', 'SPMO', 'SPLV']);

  const DEFAULT_PACING = {
    totalUnits: 10,
    maxDeployUnits: 9,
    firstUnits: 3,
    cooldownTradingDays: 21,
    deepDropStepPct: 8,
    deepDropUnits: 3,
    sidewaysUnits: 1,
    rightReboundPct: 12,
    requireAboveMa60: true,
    rightUnits: 2,
    nearHighStopPct: 5
  };

  function normalizePacing(raw) {
    const r = raw || {};
    const totalUnits = Math.max(2, Math.min(20, Math.round(Number(r.totalUnits ?? DEFAULT_PACING.totalUnits) || 10)));
    const maxDeployUnits = Math.max(1, Math.min(totalUnits, Math.round(Number(r.maxDeployUnits ?? DEFAULT_PACING.maxDeployUnits) || totalUnits)));
    const firstUnits = Math.max(1, Math.min(maxDeployUnits, Math.round(Number(r.firstUnits ?? DEFAULT_PACING.firstUnits) || 1)));
    const cooldownTradingDays = Math.max(1, Math.min(126, Math.round(Number(r.cooldownTradingDays ?? DEFAULT_PACING.cooldownTradingDays) || 21)));
    const deepDropStepPct = Math.max(1, Math.min(30, Number(r.deepDropStepPct ?? DEFAULT_PACING.deepDropStepPct) || 8));
    const deepDropUnits = Math.max(1, Math.min(totalUnits, Math.round(Number(r.deepDropUnits ?? DEFAULT_PACING.deepDropUnits) || 3)));
    const sidewaysUnits = Math.max(0, Math.min(totalUnits, Math.round(Number(r.sidewaysUnits ?? DEFAULT_PACING.sidewaysUnits) ?? 1)));
    const rightReboundPct = Math.max(2, Math.min(40, Number(r.rightReboundPct ?? DEFAULT_PACING.rightReboundPct) || 12));
    const requireAboveMa60 = r.requireAboveMa60 !== undefined ? Boolean(r.requireAboveMa60) : DEFAULT_PACING.requireAboveMa60;
    const rightUnits = Math.max(1, Math.min(totalUnits, Math.round(Number(r.rightUnits ?? DEFAULT_PACING.rightUnits) || 2)));
    const nearHighStopPct = Math.max(0, Math.min(25, Number(r.nearHighStopPct ?? DEFAULT_PACING.nearHighStopPct) ?? 5));
    return {
      totalUnits,
      maxDeployUnits,
      firstUnits,
      cooldownTradingDays,
      deepDropStepPct,
      deepDropUnits,
      sidewaysUnits,
      rightReboundPct,
      requireAboveMa60,
      rightUnits,
      nearHighStopPct
    };
  }

  function isSplvDefenseActive(plan, weights) {
    if (plan?.attack?.splvAsDefense !== 'when_no_bond') return false;
    const hasBond = Number(weights?.TBILL || 0) > 1e-9 || Number(weights?.IEF || 0) > 1e-9;
    return !hasBond && Number(weights?.SPLV || 0) > 1e-9;
  }

  function getDefenseKeyOrder(plan, weights) {
    const order = ['TBILL', 'IEF', 'GLD', 'PDBC'];
    if (isSplvDefenseActive(plan, weights)) order.push('SPLV');
    return order;
  }

  function isAboveMa60(arr, idx) {
    const start = Math.max(0, idx - 59);
    let sum = 0;
    const count = idx - start + 1;
    for (let k = start; k <= idx; k++) sum += arr[k];
    return count > 0 ? arr[idx] >= (sum / count) * (1 - 1e-9) : true;
  }

  function resolveKey(key, useTwd0050) {
    if (key === 'TW0050_USD' && useTwd0050) return 'TW0050_TWD';
    return key;
  }

  /**
   * 執行單一策略於指定區間 [startIdx, endIdx] 之逐日精確回測
   * @param {Object} data - window.COURSE102_DATA
   * @param {Object} scenario - { startIdx, endIdx, ... }
   * @param {Object} plan - 策略設定：
   *   {
   *     id, name, category, color, dashed,
   *     initialCapital: 1000000,
   *     annualAddition: 0,
   *     useTwd0050: false,
   *     rebalance: 'YE' | 'QE' | 'NONE',
   *     mode: 'lump' | 'cash_dca',
   *     dcaMonths: 36,
   *     dcaDipBoost: false,
   *     weights: { SPY: 30, TW0050_USD: 30, TBILL: 20, IEF: 20, ... }, // 合計 100
   *     attack: {
   *       enabled: false,
   *       signalMode: 'spy' | 'dual', // 'spy': 單看 SPY; 'dual': 台美/雙核心各自獨立監控
   *       dropPct: 30,                // 累積下跌幾 % 發動攻擊 (例: 38, 30, 28, 25, 20)
   *       cutDefensePct: 100,         // 願意割多少比例的防禦資產過去 (25 ~ 100, 或 95 代表留5%底倉)
   *       buyTarget: 'pro_rata' | 'SPY' | 'QQQ' | 'SPMO' | 'TW0050_USD',
   *       exitMode: 'prev_peak' | 'peak_plus_10' | 'rebound_50'
   *     }
   *   }
   */
  function runBacktest(data, scenario, plan) {
    const dates = data.dates;
    const sIdx = scenario.startIdx;
    const eIdx = scenario.endIdx;
    const len = eIdx - sIdx + 1;
    const initCap = Number(plan.initialCapital) > 0 ? Number(plan.initialCapital) : 1000000;
    const annualAdd = Number(plan.annualAddition) >= 0 ? Number(plan.annualAddition) : 0;
    const useTwd = Boolean(plan.useTwd0050);

    // 正規化權重 (0 ~ 1)
    const rawW = {};
    let wSum = 0;
    for (const k of ASSET_KEYS) {
      const v = Math.max(0, Number(plan.weights?.[k] || 0));
      rawW[k] = v;
      wSum += v;
    }
    if (wSum <= 1e-9) {
      rawW.SPY = 100;
      wSum = 100;
    }
    const activeKeys = ASSET_KEYS.filter(k => rawW[k] > 0 || (plan.attack?.enabled && plan.attack?.buyTarget === k) || (plan.mode === 'cash_dca' && k === 'TBILL'));
    const cols = activeKeys.map(k => resolveKey(k, useTwd));
    const wBase = activeKeys.map(k => rawW[k] / wSum);
    const seriesArr = cols.map(c => data.series[c]);
    const tbillArr = data.series.TBILL;
    const spyArr = data.series.SPY;
    const twArr = data.series[useTwd ? 'TW0050_TWD' : 'TW0050_USD'];

    const nav = new Float64Array(len);
    const ddArr = new Float64Array(len);
    const defRatioArr = new Float64Array(len);
    let totalInvested = initCap;
    const trades = [];

    // 計算哪些 activeKeys 屬於防禦池 (預設 TBILL -> IEF -> GLD -> PDBC；僅在無債且允許時納入 SPLV 放最後)
    const defOrderIdx = [];
    for (const dk of getDefenseKeyOrder(plan, rawW)) {
      const pos = activeKeys.indexOf(dk);
      if (pos >= 0 && wBase[pos] > 0) defOrderIdx.push(pos);
    }
    const origDefShare = defOrderIdx.reduce((acc, idx) => acc + wBase[idx], 0);
    const splvPos = activeKeys.indexOf('SPLV');
    const splvArr = data.series.SPLV;
    const splvMinGapFrac = Math.max(0, Number(plan.attack?.splvMinGapPct || 0)) / 100;

    // 計算股票目標分配權重
    function getAttackBuyWeights(specificKey) {
      const out = new Float64Array(activeKeys.length);
      if (specificKey && specificKey !== 'pro_rata') {
        const idx = activeKeys.indexOf(specificKey);
        if (idx >= 0) {
          out[idx] = 1.0;
          return out;
        }
      }
      let eqSum = 0;
      for (let j = 0; j < activeKeys.length; j++) {
        if (!defOrderIdx.includes(j)) eqSum += wBase[j];
      }
      if (eqSum > 1e-9) {
        for (let j = 0; j < activeKeys.length; j++) {
          if (!defOrderIdx.includes(j)) out[j] = wBase[j] / eqSum;
        }
      } else {
        const spyPos = activeKeys.indexOf('SPY');
        if (spyPos >= 0) out[spyPos] = 1.0;
        else out[0] = 1.0;
      }
      return out;
    }

    const holdings = new Float64Array(activeKeys.length);
    const isCashDca = plan.mode === 'cash_dca';
    const tbillPos = activeKeys.indexOf('TBILL');

    // 高現金保留 + 定期定額 (DCA) 初始化
    let cashFloorRatio = 0;
    let dcaPlannedMonths = 0;
    let baseMonthlyBuy = 0;
    let dcaEqWeights = new Float64Array(activeKeys.length);
    let dcaBoostActive = false;
    let dcaSpyPeak = spyArr[sIdx];
    let dcaTwPeak = twArr[sIdx];
    const dcaSchedule = [];

    if (isCashDca && tbillPos >= 0) {
      holdings[tbillPos] = initCap;
      cashFloorRatio = wBase[tbillPos]; // 以使用者設定的 TBILL 比重作為永久保留高現金安全墊
      const investableRatio = Math.max(0, 1.0 - cashFloorRatio);
      dcaPlannedMonths = Math.max(6, Number(plan.dcaMonths) || 36);
      baseMonthlyBuy = (initCap * investableRatio) / dcaPlannedMonths;
      if (investableRatio > 1e-9) {
        for (let j = 0; j < activeKeys.length; j++) {
          if (j !== tbillPos) dcaEqWeights[j] = wBase[j] / investableRatio;
        }
      }
    } else {
      for (let j = 0; j < activeKeys.length; j++) {
        holdings[j] = initCap * wBase[j];
      }
    }

    nav[0] = initCap;
    ddArr[0] = 0;
    defRatioArr[0] = isCashDca ? 1.0 : origDefShare;

    let navPeak = initCap;
    let mdd = 0;
    let mddPeakIdx = sIdx;
    let mddTroughIdx = sIdx;
    let curPeakIdx = sIdx;

    // 神龍擺尾攻擊狀態機
    const atk = plan.attack || {};
    const atkEnabled = Boolean(atk.enabled) && !isCashDca && origDefShare > 1e-6 && Number(atk.dropPct) > 0;
    const dropThresh = Number(atk.dropPct || 30) / 100;
    const cutFrac = Math.min(1.0, Math.max(0.05, Number(atk.cutDefensePct || 100) / 100));
    const exitMode = atk.exitMode || 'prev_peak';
    const isStaged = atk.entryStyle === 'staged_10';
    const pacing = normalizePacing(atk.pacing);
    const isDual = atk.signalMode === 'dual' && activeKeys.includes('TW0050_USD') && rawW.TW0050_USD > 0 && activeKeys.includes('SPY') && rawW.SPY > 0;

    // 單引擎狀態
    let singleActive = false;
    let singleRunPeak = spyArr[sIdx];
    let singleRunPeakIdx = sIdx;
    let singleCyclePeak = spyArr[sIdx];
    let singleCycleLow = spyArr[sIdx];
    let singleBudgetUsd = 0;
    let singleUnits = 0;
    let singleLastStep = -9999;
    let singleLastEntryPrice = 0;

    // 雙引擎狀態 (SPY & 0050 各自監控)
    const dualEngines = [
      { label: '美股 SPY', key: 'SPY', arr: spyArr, pos: activeKeys.indexOf('SPY'), active: false, peak: spyArr[sIdx], peakIdx: sIdx, cyclePeak: 0, low: 0, budgetUsd: 0, units: 0, lastStep: -9999, lastEntryPrice: 0 },
      { label: '台股 0050', key: 'TW0050_USD', arr: twArr, pos: activeKeys.indexOf('TW0050_USD'), active: false, peak: twArr[sIdx], peakIdx: sIdx, cyclePeak: 0, low: 0, budgetUsd: 0, units: 0, lastStep: -9999, lastEntryPrice: 0 }
    ];

    for (let step = 1; step < len; step++) {
      const i = sIdx + step;
      const prev = i - 1;
      const dStr = dates[i];
      const prevStr = dates[prev];
      const isNewYear = dStr.slice(0, 4) !== prevStr.slice(0, 4);
      const isNewMonth = dStr.slice(0, 7) !== prevStr.slice(0, 7);
      const curMonth = Number(dStr.slice(5, 7));
      const prevMonth = Number(prevStr.slice(5, 7));
      const isQuarterEnd = isNewMonth && (prevMonth === 3 || prevMonth === 6 || prevMonth === 9 || prevMonth === 12);

      // 1. 每日漲跌更新持倉市值
      let totalVal = 0;
      for (let j = 0; j < activeKeys.length; j++) {
        holdings[j] *= seriesArr[j][i] / seriesArr[j][prev];
        totalVal += holdings[j];
      }

      // 年度初追加投入 (若有設定 annualAddition > 0)
      if (isNewYear && annualAdd > 0) {
        totalInvested += annualAdd;
        if (isCashDca && tbillPos >= 0) {
          holdings[tbillPos] += annualAdd;
        } else {
          for (let j = 0; j < activeKeys.length; j++) {
            holdings[j] += annualAdd * wBase[j];
          }
        }
        totalVal += annualAdd;
      }

      nav[step] = totalVal;

      // 更新淨值回撤 (若無追加款為標準淨值回撤；若有追加款則以時間加權單位淨值計算回撤避免入金掩蓋跌幅)
      // 計算當日防禦資產占比
      let curDefVal = 0;
      if (isCashDca && tbillPos >= 0) {
        curDefVal = holdings[tbillPos];
      } else {
        for (const di of defOrderIdx) curDefVal += holdings[di];
      }
      defRatioArr[step] = totalVal > 0 ? curDefVal / totalVal : 0;

      // 2A. 高現金保留 + 定期定額邏輯
      if (isCashDca && tbillPos >= 0) {
        if (spyArr[i] > dcaSpyPeak) dcaSpyPeak = spyArr[i];
        if (twArr[i] > dcaTwPeak) dcaTwPeak = twArr[i];
        const worstDd = Math.min(spyArr[i] / dcaSpyPeak - 1, twArr[i] / dcaTwPeak - 1);

        if (dcaBoostActive && plan.dcaDipBoost && worstDd >= -0.02) {
          const targetCash = totalVal * cashFloorRatio;
          if (holdings[tbillPos] < targetCash) {
            const need = targetCash - holdings[tbillPos];
            const eqTot = totalVal - holdings[tbillPos];
            if (eqTot > need && need > 100) {
              const scale = (eqTot - need) / eqTot;
              for (let j = 0; j < activeKeys.length; j++) {
                if (j !== tbillPos) holdings[j] *= scale;
              }
              holdings[tbillPos] += need;
              trades.push({
                date: dStr,
                type: 'harvest',
                title: '股市重返前高 · 補回高現金安全墊',
                detail: `將抄底獲利撥回 $${Math.round(need).toLocaleString()} 至短債現金池，恢復 ${Math.round(cashFloorRatio * 100)}% 現金底倉`,
                amountUsd: Math.round(need),
                portfolioUsd: Math.round(totalVal)
              });
            }
          }
          dcaBoostActive = false;
        }

        if (isNewMonth || step === 1) {
          const minKeep = initCap * cashFloorRatio * (plan.dcaDipBoost && worstDd <= -0.20 ? 0.35 : 1.0);
          const avail = Math.max(0, holdings[tbillPos] - minKeep);
          let buyAmt = baseMonthlyBuy;
          if (plan.dcaDipBoost && worstDd <= -0.20) {
            buyAmt = baseMonthlyBuy * 3.5;
            if (!dcaBoostActive) {
              trades.push({
                date: dStr,
                type: 'attack',
                title: `股災加速扣款 (${(worstDd * 100).toFixed(1)}%)`,
                detail: `股市跌破 -20%，定期定額自動放大 3.5 倍並動用部分現金安全墊加速建倉`,
                amountUsd: Math.round(Math.min(avail, buyAmt)),
                portfolioUsd: Math.round(totalVal)
              });
            }
            dcaBoostActive = true;
          }
          const actualBuy = Math.min(avail, buyAmt);
          if (actualBuy > 50) {
            const isBoosted = Boolean(plan.dcaDipBoost && worstDd <= -0.20);
            holdings[tbillPos] -= actualBuy;
            const split = {};
            for (let j = 0; j < activeKeys.length; j++) {
              if (j !== tbillPos && dcaEqWeights[j] > 0) {
                const amt = actualBuy * dcaEqWeights[j];
                holdings[j] += amt;
                split[activeKeys[j]] = Math.round(amt);
              }
            }
            dcaSchedule.push({
              no: dcaSchedule.length + 1,
              date: dStr,
              amountUsd: Math.round(actualBuy),
              boosted: isBoosted,
              marketDdPct: Number((worstDd * 100).toFixed(2)),
              cashAfterUsd: Math.round(holdings[tbillPos]),
              portfolioUsd: Math.round(totalVal),
              split
            });
          }
        }
      }

      // 2B. 神龍擺尾動態攻擊狀態機（支援一次打完 all_in 與分批 10 份制 staged_10）
      let anyAttackActive = false;
      if (atkEnabled) {
        const sellFromDefense = (amt, engDd = null, peakIdxRef = -1) => {
          let rem = amt;
          let sold = 0;
          let skippedSplv = false;
          for (const di of defOrderIdx) {
            if (rem <= 0) break;
            if (di === splvPos && splvMinGapFrac > 0 && engDd !== null && peakIdxRef >= 0) {
              const splvDd = splvArr[i] / splvArr[peakIdxRef] - 1;
              if (splvDd - engDd < splvMinGapFrac - 1e-9) {
                skippedSplv = true;
                continue;
              }
            }
            const sell = Math.min(holdings[di], rem);
            holdings[di] -= sell;
            sold += sell;
            rem -= sell;
          }
          return { sold, skippedSplv };
        };
        const getCurrDef = () => {
          let d = 0;
          for (const di of defOrderIdx) d += holdings[di];
          return d;
        };
        const checkStagedStep = (sVal, cyclePeak, cycleLow, lastStep, lastEntryPrice, unitsDeployed, arr) => {
          if (unitsDeployed >= pacing.maxDeployUnits) return null;
          if (step - lastStep < pacing.cooldownTradingDays) return null;
          const ddFromPeak = sVal / cyclePeak - 1;
          if (pacing.nearHighStopPct > 0 && ddFromPeak > -(pacing.nearHighStopPct / 100)) return null;
          const dropFromLast = lastEntryPrice > 0 ? (sVal / lastEntryPrice - 1) : 0;
          const rebound = cycleLow > 0 ? (sVal / cycleLow - 1) : 0;
          if (dropFromLast <= -(pacing.deepDropStepPct / 100) + 1e-9) {
            return {
              units: pacing.deepDropUnits,
              tag: '深跌加碼',
              note: `滿 ${step - lastStep} 交易日較前筆再跌 ${(dropFromLast * 100).toFixed(1)}%`
            };
          }
          const maOk = !pacing.requireAboveMa60 || isAboveMa60(arr, i);
          if (rebound >= (pacing.rightReboundPct / 100) - 1e-9 && maOk) {
            return {
              units: pacing.rightUnits,
              tag: '右側加速',
              note: `距低點反彈 +${(rebound * 100).toFixed(1)}%${pacing.requireAboveMa60 ? ' 且站上 MA60' : ''}`
            };
          }
          if (pacing.sidewaysUnits > 0) {
            return {
              units: pacing.sidewaysUnits,
              tag: '橫盤微加',
              note: `滿 ${step - lastStep} 交易日仍處水下 ${(ddFromPeak * 100).toFixed(1)}%`
            };
          }
          return null;
        };

        if (!isDual) {
          const sVal = spyArr[i];
          if (!singleActive) {
            if (sVal > singleRunPeak) { singleRunPeak = sVal; singleRunPeakIdx = i; }
            const dd = sVal / singleRunPeak - 1;
            if (dd <= -dropThresh + 1e-9) {
              const currDef = getCurrDef();
              const desiredRemDef = totalVal * origDefShare * (1 - cutFrac);
              const maxPoolUsd = Math.max(0, currDef - desiredRemDef);
              singleBudgetUsd = maxPoolUsd;
              singleUnits = 0;

              if (!isStaged) {
                if (maxPoolUsd > 10) {
                  const { sold, skippedSplv } = sellFromDefense(maxPoolUsd, dd, singleRunPeakIdx);
                  if (sold > 10) {
                    singleActive = true;
                    singleCyclePeak = singleRunPeak;
                    singleCycleLow = sVal;
                    const buyW = getAttackBuyWeights(atk.buyTarget);
                    for (let j = 0; j < activeKeys.length; j++) {
                      holdings[j] += sold * buyW[j];
                    }
                    const targetLabel = atk.buyTarget === 'pro_rata' ? '原股票組合' : atk.buyTarget;
                    trades.push({
                      date: dStr,
                      type: 'attack',
                      title: `發動神龍攻擊（SPY 跌 ${(dd * 100).toFixed(1)}%）`,
                      detail: `割出防禦部位（$${Math.round(sold).toLocaleString()}${skippedSplv ? '；SPLV 未達抗跌差濾網先保留' : ''}），轉買 ${targetLabel}`,
                      amountUsd: Math.round(sold),
                      portfolioUsd: Math.round(totalVal)
                    });
                  }
                }
              } else {
                const u = Math.min(pacing.firstUnits, pacing.maxDeployUnits);
                const want = Math.min(maxPoolUsd, singleBudgetUsd * (u / pacing.totalUnits));
                if (want > 10) {
                  const { sold, skippedSplv } = sellFromDefense(want, dd, singleRunPeakIdx);
                  if (sold > 10) {
                    singleActive = true;
                    singleCyclePeak = singleRunPeak;
                    singleCycleLow = sVal;
                    const buyW = getAttackBuyWeights(atk.buyTarget);
                    for (let j = 0; j < activeKeys.length; j++) holdings[j] += sold * buyW[j];
                    singleUnits = u;
                    singleLastStep = step;
                    singleLastEntryPrice = sVal;
                    const targetLabel = atk.buyTarget === 'pro_rata' ? '原股票組合' : atk.buyTarget;
                    trades.push({
                      date: dStr,
                      type: 'attack',
                      title: `[首槍試探] SPY 跌 ${(dd * 100).toFixed(1)}%（${singleUnits}/${pacing.totalUnits} 份）`,
                      detail: `先打 ${u}/${pacing.totalUnits} 份防禦資金（$${Math.round(sold).toLocaleString()}${skippedSplv ? '；SPLV 先保留' : ''}）轉買 ${targetLabel}，進入 ${pacing.cooldownTradingDays} 日觀察期`,
                      amountUsd: Math.round(sold),
                      portfolioUsd: Math.round(totalVal)
                    });
                  }
                }
              }
            }
          } else {
            if (sVal < singleCycleLow) singleCycleLow = sVal;
            const rebound = sVal / singleCycleLow - 1;
            let hitExit = false;
            let reason = '';
            if (exitMode === 'prev_peak' && sVal >= singleCyclePeak * (1 - 1e-9)) {
              hitExit = true;
              reason = `大盤重返前高（自谷底反彈 +${(rebound * 100).toFixed(1)}%），${isStaged ? `累計打入 ${singleUnits}/${pacing.totalUnits} 份後` : ''}獲利收割歸還防禦池`;
            } else if (exitMode === 'peak_plus_10' && sVal >= singleCyclePeak * (1.10 - 1e-9)) {
              hitExit = true;
              reason = `大盤突破前高 +10%（自谷底反彈 +${(rebound * 100).toFixed(1)}%），${isStaged ? `累計打入 ${singleUnits}/${pacing.totalUnits} 份後` : ''}獲利收割歸還防禦池`;
            } else if (exitMode === 'rebound_50' && rebound >= 0.50 - 1e-9) {
              hitExit = true;
              reason = `大盤自谷底強彈 +${(rebound * 100).toFixed(1)}%（達 +50% 目標），${isStaged ? `累計打入 ${singleUnits}/${pacing.totalUnits} 份後` : ''}獲利收割歸還防禦池`;
            }
            if (hitExit) {
              for (let j = 0; j < activeKeys.length; j++) holdings[j] = totalVal * wBase[j];
              singleActive = false;
              singleRunPeak = sVal;
              singleRunPeakIdx = i;
              singleUnits = 0;
              singleBudgetUsd = 0;
              trades.push({
                date: dStr,
                type: 'harvest',
                title: '收割勝利果實 · 恢復原股債比',
                detail: reason,
                amountUsd: Math.round(totalVal * origDefShare),
                portfolioUsd: Math.round(totalVal)
              });
            } else if (isStaged) {
              const sig = checkStagedStep(sVal, singleCyclePeak, singleCycleLow, singleLastStep, singleLastEntryPrice, singleUnits, spyArr);
              if (sig) {
                const currDef = getCurrDef();
                const keepFloor = totalVal * origDefShare * (1 - cutFrac);
                const avail = Math.max(0, currDef - keepFloor);
                const u = Math.min(sig.units, pacing.maxDeployUnits - singleUnits);
                const want = Math.min(avail, singleBudgetUsd * (u / pacing.totalUnits));
                if (want > 10) {
                  const curDd = sVal / singleCyclePeak - 1;
                  const { sold, skippedSplv } = sellFromDefense(want, curDd, singleRunPeakIdx);
                  if (sold > 10) {
                    const buyW = getAttackBuyWeights(atk.buyTarget);
                    for (let j = 0; j < activeKeys.length; j++) holdings[j] += sold * buyW[j];
                    singleUnits += u;
                    singleLastStep = step;
                    singleLastEntryPrice = sVal;
                    const targetLabel = atk.buyTarget === 'pro_rata' ? '原股票組合' : atk.buyTarget;
                    trades.push({
                      date: dStr,
                      type: 'attack',
                      title: `[${sig.tag}] +${u} 份（累計 ${singleUnits}/${pacing.totalUnits} 份）`,
                      detail: `${sig.note}，動用 $${Math.round(sold).toLocaleString()}${skippedSplv ? '（SPLV 先保留）' : ''} 買進 ${targetLabel}`,
                      amountUsd: Math.round(sold),
                      portfolioUsd: Math.round(totalVal)
                    });
                  }
                }
              }
            }
          }
          anyAttackActive = singleActive;
        } else {
          // 台美雙引擎各自監控觸發
          for (const eng of dualEngines) {
            if (eng.pos < 0) continue;
            const sVal = eng.arr[i];
            if (!eng.active) {
              if (sVal > eng.peak) { eng.peak = sVal; eng.peakIdx = i; }
              const dd = sVal / eng.peak - 1;
              if (dd <= -dropThresh + 1e-9) {
                const otherAct = dualEngines.some(o => o !== eng && o.active);
                const currDef = getCurrDef();
                const keepFloor = totalVal * origDefShare * (1 - cutFrac);
                const targetIdx = (atk.buyTarget && atk.buyTarget !== 'pro_rata' && activeKeys.indexOf(atk.buyTarget) >= 0)
                  ? activeKeys.indexOf(atk.buyTarget)
                  : eng.pos;
                const tgtLabel = atk.buyTarget === 'pro_rata' || !atk.buyTarget ? eng.label : atk.buyTarget;

                if (!isStaged) {
                  // 單一市場觸發動用一半防禦預算 * cutFrac；若兩市場同時觸發則動用全部 * cutFrac
                  const usedFrac = otherAct ? cutFrac : (0.5 * cutFrac);
                  const desiredRemDef = totalVal * origDefShare * (1 - usedFrac);
                  const transferUsd = Math.max(0, currDef - desiredRemDef);
                  if (transferUsd > 10) {
                    const { sold, skippedSplv } = sellFromDefense(transferUsd, dd, eng.peakIdx);
                    if (sold > 10) {
                      holdings[targetIdx] += sold;
                      eng.active = true;
                      eng.cyclePeak = eng.peak;
                      eng.low = sVal;
                      trades.push({
                        date: dStr,
                        type: 'attack',
                        title: `[${eng.label}] 跌 ${(dd * 100).toFixed(1)}% · 獨立發動攻擊`,
                        detail: `割出防禦資金 $${Math.round(sold).toLocaleString()}${skippedSplv ? '（SPLV 未達抗跌差濾網先保留）' : ''} 精準抄底 ${tgtLabel}`,
                        amountUsd: Math.round(sold),
                        portfolioUsd: Math.round(totalVal)
                      });
                    }
                  }
                } else {
                  const otherReserved = dualEngines.reduce((acc, o) => {
                    if (o === eng || !o.active) return acc;
                    const remU = Math.max(0, pacing.maxDeployUnits - o.units);
                    return acc + o.budgetUsd * (remU / pacing.totalUnits);
                  }, 0);
                  const availPool = Math.max(0, currDef - otherReserved - keepFloor);
                  const cycleBudget = otherAct ? availPool : Math.min(availPool, Math.max(0, currDef * 0.5 * cutFrac));
                  const u = Math.min(pacing.firstUnits, pacing.maxDeployUnits);
                  const want = Math.min(availPool, cycleBudget * (u / pacing.totalUnits));
                  if (want > 10) {
                    const { sold, skippedSplv } = sellFromDefense(want, dd, eng.peakIdx);
                    if (sold > 10) {
                      holdings[targetIdx] += sold;
                      eng.active = true;
                      eng.cyclePeak = eng.peak;
                      eng.low = sVal;
                      eng.budgetUsd = cycleBudget;
                      eng.units = u;
                      eng.lastStep = step;
                      eng.lastEntryPrice = sVal;
                      trades.push({
                        date: dStr,
                        type: 'attack',
                        title: `[${eng.label} · 首槍試探] 跌 ${(dd * 100).toFixed(1)}%（${eng.units}/${pacing.totalUnits} 份）`,
                        detail: `先打 ${u}/${pacing.totalUnits} 份防禦資金（$${Math.round(sold).toLocaleString()}${skippedSplv ? '；SPLV 先保留' : ''}）買進 ${tgtLabel}，進入 ${pacing.cooldownTradingDays} 日觀察期`,
                        amountUsd: Math.round(sold),
                        portfolioUsd: Math.round(totalVal)
                      });
                    }
                  }
                }
              }
            } else {
              if (sVal < eng.low) eng.low = sVal;
              const rebound = sVal / eng.low - 1;
              let hitExit = false;
              if (exitMode === 'prev_peak' && sVal >= eng.cyclePeak * (1 - 1e-9)) hitExit = true;
              else if (exitMode === 'peak_plus_10' && sVal >= eng.cyclePeak * (1.10 - 1e-9)) hitExit = true;
              else if (exitMode === 'rebound_50' && rebound >= 0.50 - 1e-9) hitExit = true;

              if (hitExit) {
                const usedUnitsNote = isStaged ? `累計打 ${eng.units}/${pacing.totalUnits} 份後，` : '';
                eng.active = false;
                eng.peak = sVal;
                eng.peakIdx = i;
                eng.units = 0;
                eng.budgetUsd = 0;
                const targetIdx = (atk.buyTarget && atk.buyTarget !== 'pro_rata' && activeKeys.indexOf(atk.buyTarget) >= 0)
                  ? activeKeys.indexOf(atk.buyTarget)
                  : eng.pos;
                const excess = Math.max(0, holdings[targetIdx] - totalVal * wBase[targetIdx]);
                if (excess > 10) {
                  holdings[targetIdx] -= excess;
                  for (const di of defOrderIdx) {
                    holdings[di] += excess * (wBase[di] / origDefShare);
                  }
                }
                if (!dualEngines.some(o => o.active)) {
                  for (let j = 0; j < activeKeys.length; j++) holdings[j] = totalVal * wBase[j];
                }
                trades.push({
                  date: dStr,
                  type: 'harvest',
                  title: `[${eng.label}] 達標收割（反彈 +${(rebound * 100).toFixed(1)}%）`,
                  detail: `${usedUnitsNote}${eng.label} 重返目標水位，將超額獲利割回防禦池鎖定勝果`,
                  amountUsd: Math.round(excess),
                  portfolioUsd: Math.round(totalVal)
                });
              } else if (isStaged) {
                const sig = checkStagedStep(sVal, eng.cyclePeak, eng.low, eng.lastStep, eng.lastEntryPrice, eng.units, eng.arr);
                if (sig) {
                  const currDef = getCurrDef();
                  const keepFloor = totalVal * origDefShare * (1 - cutFrac);
                  const otherReserved = dualEngines.reduce((acc, o) => {
                    if (o === eng || !o.active) return acc;
                    const remU = Math.max(0, pacing.maxDeployUnits - o.units);
                    return acc + o.budgetUsd * (remU / pacing.totalUnits);
                  }, 0);
                  const avail = Math.max(0, currDef - otherReserved - keepFloor);
                  const u = Math.min(sig.units, pacing.maxDeployUnits - eng.units);
                  const want = Math.min(avail, eng.budgetUsd * (u / pacing.totalUnits));
                  if (want > 10) {
                    const curDd = sVal / eng.cyclePeak - 1;
                    const { sold, skippedSplv } = sellFromDefense(want, curDd, eng.peakIdx);
                    if (sold > 10) {
                      const targetIdx = (atk.buyTarget && atk.buyTarget !== 'pro_rata' && activeKeys.indexOf(atk.buyTarget) >= 0)
                        ? activeKeys.indexOf(atk.buyTarget)
                        : eng.pos;
                      const tgtLabel = atk.buyTarget === 'pro_rata' || !atk.buyTarget ? eng.label : atk.buyTarget;
                      holdings[targetIdx] += sold;
                      eng.units += u;
                      eng.lastStep = step;
                      eng.lastEntryPrice = sVal;
                      trades.push({
                        date: dStr,
                        type: 'attack',
                        title: `[${eng.label} · ${sig.tag}] +${u} 份（累計 ${eng.units}/${pacing.totalUnits} 份）`,
                        detail: `${sig.note}，動用 $${Math.round(sold).toLocaleString()}${skippedSplv ? '（SPLV 先保留）' : ''} 買進 ${tgtLabel}`,
                        amountUsd: Math.round(sold),
                        portfolioUsd: Math.round(totalVal)
                      });
                    }
                  }
                }
              }
            }
          }
          anyAttackActive = dualEngines.some(e => e.active);
        }
      }

      // 3. 例行再平衡 (僅在未發動神龍鎖定且非 DCA 模式時於年底/季底執行)
      if (!isCashDca && !anyAttackActive && step < len - 1) {
        const nextDate = dates[i + 1];
        const isYearEnd = dStr.slice(0, 4) !== nextDate.slice(0, 4);
        const nextM = Number(nextDate.slice(5, 7));
        const isQEnd = (curMonth !== nextM) && (curMonth === 3 || curMonth === 6 || curMonth === 9 || curMonth === 12);
        if ((plan.rebalance === 'YE' && isYearEnd) || (plan.rebalance === 'QE' && isQEnd)) {
          for (let j = 0; j < activeKeys.length; j++) {
            holdings[j] = totalVal * wBase[j];
          }
        }
      }
    }

    // 計算時間加權單位淨值 (Time-Weighted Unit NAV) 以精確計算 CAGR、波動度、MDD 與 Sharpe
    const unitNav = new Float64Array(len);
    unitNav[0] = 1.0;
    for (let step = 1; step < len; step++) {
      const i = sIdx + step;
      const isNewYear = dates[i].slice(0, 4) !== dates[i - 1].slice(0, 4);
      const addFlow = (isNewYear && annualAdd > 0) ? annualAdd : 0;
      const prevVal = nav[step - 1];
      const todayOrganic = nav[step] - addFlow;
      unitNav[step] = unitNav[step - 1] * (prevVal > 0 ? todayOrganic / prevVal : 1.0);

      if (unitNav[step] > navPeak) {
        navPeak = unitNav[step];
        curPeakIdx = i;
      }
      if (step === 1) {
        navPeak = Math.max(1.0, unitNav[1]);
        curPeakIdx = unitNav[1] >= 1.0 ? i : sIdx;
      }
      const curDd = unitNav[step] / navPeak - 1.0;
      ddArr[step] = curDd;
      if (curDd < mdd) {
        mdd = curDd;
        mddPeakIdx = curPeakIdx;
        mddTroughIdx = i;
      }
    }
    // 修正 navPeak 初始化 (unitNav[0] = 1.0)
    navPeak = 1.0;
    curPeakIdx = sIdx;
    mdd = 0;
    mddPeakIdx = sIdx;
    mddTroughIdx = sIdx;
    for (let step = 1; step < len; step++) {
      const i = sIdx + step;
      if (unitNav[step] >= navPeak) {
        navPeak = unitNav[step];
        curPeakIdx = i;
      }
      const curDd = unitNav[step] / navPeak - 1.0;
      ddArr[step] = curDd;
      if (curDd < mdd) {
        mdd = curDd;
        mddPeakIdx = curPeakIdx;
        mddTroughIdx = i;
      }
    }

    // 尋找回本日期
    const peakUnitVal = unitNav[mddPeakIdx - sIdx];
    let recIdx = -1;
    for (let step = mddTroughIdx - sIdx + 1; step < len; step++) {
      if (unitNav[step] >= peakUnitVal * (1 - 1e-9)) {
        recIdx = sIdx + step;
        break;
      }
    }
    const daysTotal = (Date.parse(dates[eIdx]) - Date.parse(dates[sIdx])) / 86400000;
    const years = Math.max(0.1, daysTotal / 365.2425);
    const totalUnitReturn = unitNav[len - 1] - 1.0;
    const cagr = Math.pow(unitNav[len - 1], 1 / years) - 1.0;

    // 週頻波動度與 Sharpe (每 5 個交易日取樣消除台美跨時區同日非同步偏差)
    const wkRets = [];
    const wkExcess = [];
    for (let step = 5; step < len; step += 5) {
      const r = unitNav[step] / unitNav[step - 5] - 1.0;
      const rf = tbillArr[sIdx + step] / tbillArr[sIdx + step - 5] - 1.0;
      wkRets.push(r);
      wkExcess.push(r - rf);
    }
    const meanR = wkRets.reduce((a, b) => a + b, 0) / Math.max(1, wkRets.length);
    const varR = wkRets.reduce((a, b) => a + (b - meanR) ** 2, 0) / Math.max(1, wkRets.length - 1);
    const vol = Math.sqrt(varR * (252 / 5));
    const meanEx = wkExcess.reduce((a, b) => a + b, 0) / Math.max(1, wkExcess.length);
    const sharpe = vol > 1e-9 ? (meanEx * (252 / 5)) / vol : 0;
    const calmar = Math.abs(mdd) > 1e-9 ? cagr / Math.abs(mdd) : 0;

    // 綜合戰鬥評分 (0 ~ 100 分：綜合年化報酬、回撤控制、夏普與卡瑪效率)
    const rawScore = Math.min(99, Math.max(25, Math.round(
      35 + (cagr * 100) * 1.65 - Math.max(0, (Math.abs(mdd) * 100 - 15)) * 0.95 + sharpe * 14 + Math.min(12, calmar * 10)
    )));

    // 逐年拿到多少錢 + 當年度真實日線最大回撤 MDD (Intra-Year Peak-to-Trough Drawdown)
    const yearly = [];
    let yrStartStep = 0;
    let yrPeakVal = unitNav[0];
    let yrPeakDate = dates[sIdx];
    let yrMdd = 0;
    let yrMddPeakDate = dates[sIdx];
    let yrMddTroughDate = dates[sIdx];
    for (let step = 1; step < len; step++) {
      const i = sIdx + step;
      if (unitNav[step] >= yrPeakVal) {
        yrPeakVal = unitNav[step];
        yrPeakDate = dates[i];
      }
      const d = unitNav[step] / yrPeakVal - 1.0;
      if (d < yrMdd) {
        yrMdd = d;
        yrMddPeakDate = yrPeakDate;
        yrMddTroughDate = dates[i];
      }
      const isLast = step === len - 1;
      const nextIsNewYr = !isLast && dates[i + 1].slice(0, 4) !== dates[i].slice(0, 4);
      if (nextIsNewYr || isLast) {
        const yr = dates[i].slice(0, 4);
        const endBalance = nav[step];
        const unitRet = (unitNav[step] / unitNav[yrStartStep] - 1.0) * 100;
        const yrTrades = trades.filter(t => t.date.startsWith(yr));
        yearly.push({
          year: isLast && dates[i].slice(5, 7) !== '12' ? `${yr} (至${dates[i].slice(5, 7)}月)` : yr,
          rawYear: yr,
          balanceUsd: Math.round(endBalance),
          returnPct: Number(unitRet.toFixed(2)),
          mddPct: Number((yrMdd * 100).toFixed(2)),
          mddPeakDate: yrMddPeakDate,
          mddTroughDate: yrMddTroughDate,
          tradeCount: yrTrades.length
        });
        yrStartStep = step;
        yrPeakVal = unitNav[step];
        yrPeakDate = dates[i];
        yrMdd = 0;
        yrMddPeakDate = dates[i];
        yrMddTroughDate = dates[i];
      }
    }

    // 月底抽樣點供流暢繪圖 (含起點、每月月底、谷底與終點)
    const sampleIndices = [0];
    for (let step = 1; step < len - 1; step++) {
      const i = sIdx + step;
      if (dates[i].slice(0, 7) !== dates[i + 1].slice(0, 7)) {
        sampleIndices.push(step);
      }
    }
    if (sampleIndices[sampleIndices.length - 1] !== len - 1) sampleIndices.push(len - 1);

    const perAssetMonthlyUsd = {};
    if (isCashDca && tbillPos >= 0) {
      for (let j = 0; j < activeKeys.length; j++) {
        if (j !== tbillPos && dcaEqWeights[j] > 0) {
          perAssetMonthlyUsd[activeKeys[j]] = Math.round(baseMonthlyBuy * dcaEqWeights[j]);
        }
      }
    }
    const principalDoneIdx = dcaSchedule.reduce((last, s, idx) => (s.amountUsd >= baseMonthlyBuy * 0.25 ? idx : last), -1);
    const principalMonths = principalDoneIdx >= 0 ? principalDoneIdx + 1 : dcaSchedule.length;
    const interestReinvestMonths = Math.max(0, dcaSchedule.length - principalMonths);
    const dcaSummary = (isCashDca && tbillPos >= 0) ? {
      cashFloorPct: Number((cashFloorRatio * 100).toFixed(2)),
      cashFloorUsd: Math.round(initCap * cashFloorRatio),
      dcaPoolUsd: Math.round(initCap * (1 - cashFloorRatio)),
      plannedMonths: dcaPlannedMonths,
      principalMonths,
      principalEndDate: principalDoneIdx >= 0 ? dcaSchedule[principalDoneIdx].date : null,
      interestReinvestMonths,
      actualMonths: dcaSchedule.length,
      baseMonthlyUsd: Math.round(baseMonthlyBuy),
      boostMultiplier: plan.dcaDipBoost ? 3.5 : 1,
      boostMonthlyUsd: Math.round(baseMonthlyBuy * (plan.dcaDipBoost ? 3.5 : 1)),
      boostCount: dcaSchedule.filter(s => s.boosted && s.amountUsd >= baseMonthlyBuy * 0.25).length,
      totalDeployedUsd: Math.round(dcaSchedule.reduce((a, s) => a + s.amountUsd, 0)),
      firstDate: dcaSchedule[0]?.date || null,
      lastDate: dcaSchedule[dcaSchedule.length - 1]?.date || null,
      endingCashUsd: Math.round(holdings[tbillPos]),
      perAssetMonthlyUsd,
      schedule: dcaSchedule
    } : null;

    return {
      planId: plan.id,
      name: plan.name,
      shortName: plan.shortName || plan.name.slice(0, 14),
      tier: plan.tier || 'basic',
      category: plan.category || '自訂策略',
      color: plan.color || '#0ea5e9',
      dashed: Boolean(plan.dashed),
      initialCapital: initCap,
      annualAddition: annualAdd,
      totalInvested: Math.round(totalInvested),
      finalUsd: Math.round(nav[len - 1]),
      netProfitUsd: Math.round(nav[len - 1] - totalInvested),
      totalReturnPct: Number((totalUnitReturn * 100).toFixed(2)),
      cagrPct: Number((cagr * 100).toFixed(2)),
      mddPct: Number((mdd * 100).toFixed(2)),
      volPct: Number((vol * 100).toFixed(2)),
      sharpe: Number(sharpe.toFixed(3)),
      calmar: Number(calmar.toFixed(3)),
      score: rawScore,
      mddPeakDate: dates[mddPeakIdx],
      mddTroughDate: dates[mddTroughIdx],
      mddRecoveryDate: recIdx >= 0 ? dates[recIdx] : '尚未回到前高',
      recoveryDays: recIdx >= 0 ? Math.round((Date.parse(dates[recIdx]) - Date.parse(dates[mddPeakIdx])) / 86400000) : null,
      trades,
      dcaSummary,
      yearly,
      chartDates: sampleIndices.map(st => dates[sIdx + st]),
      chartNav: sampleIndices.map(st => Math.round(nav[st])),
      chartDd: sampleIndices.map(st => Number((ddArr[st] * 100).toFixed(2))),
      chartDefRatio: sampleIndices.map(st => Number((defRatioArr[st] * 100).toFixed(1)))
    };
  }

  /**
   * 預設經典與進階策略庫（涵蓋使用者要求的全部基礎策略、支線、動能/低波學派與神龍攻擊組）
   */
  function getDefaultPlans() {
    return [
      {
        id: 'p_spy100',
        tier: 'basic',
        shortName: '全押 SPY',
        name: '策略1：100% 全押 SPY',
        category: '核心基準',
        color: '#2563eb',
        dashed: false,
        rebalance: 'NONE',
        mode: 'lump',
        weights: { SPY: 100 },
        attack: { enabled: false, signalMode: 'spy', dropPct: 38, cutDefensePct: 100, buyTarget: 'pro_rata', exitMode: 'prev_peak' }
      },
      {
        id: 'p_0050_100',
        tier: 'basic',
        shortName: '全押 0050',
        name: '策略2：100% 全押 0050',
        category: '核心基準',
        color: '#dc2626',
        dashed: true,
        rebalance: 'NONE',
        mode: 'lump',
        weights: { TW0050_USD: 100 },
        attack: { enabled: false, signalMode: 'spy', dropPct: 38, cutDefensePct: 100, buyTarget: 'pro_rata', exitMode: 'prev_peak' }
      },
      {
        id: 'p_82_tbill',
        tier: 'basic',
        shortName: '82 法則 (短債)',
        name: '策略3A：82法則（80% SPY + 20% 短債）',
        category: '股債平衡',
        color: '#0284c7',
        dashed: false,
        rebalance: 'YE',
        mode: 'lump',
        weights: { SPY: 80, TBILL: 20 },
        attack: { enabled: false, signalMode: 'spy', dropPct: 38, cutDefensePct: 100, buyTarget: 'pro_rata', exitMode: 'prev_peak' }
      },
      {
        id: 'p_73_ief',
        tier: 'basic',
        shortName: '73 法則 (中債)',
        name: '策略3B：73法則（SPY 70% + IEF 30%）',
        category: '股債平衡',
        color: '#94a3b8',
        dashed: true,
        rebalance: 'YE',
        mode: 'lump',
        weights: { SPY: 70, IEF: 30 },
        attack: { enabled: false, signalMode: 'spy', dropPct: 38, cutDefensePct: 100, buyTarget: 'pro_rata', exitMode: 'prev_peak' }
      },
      {
        id: 'p_73_tbill',
        tier: 'basic',
        shortName: '73 法則 (短債)',
        name: '策略3C：73法則（SPY 70% + 短債 30%）',
        category: '股債平衡',
        color: '#475569',
        dashed: false,
        rebalance: 'YE',
        mode: 'lump',
        weights: { SPY: 70, TBILL: 30 },
        attack: { enabled: false, signalMode: 'spy', dropPct: 38, cutDefensePct: 100, buyTarget: 'pro_rata', exitMode: 'prev_peak' }
      },
      {
        id: 'p_55_tbill',
        tier: 'basic',
        shortName: '55 法則 (短債)',
        name: '策略3D：55法則（SPY 50% + 短債 50%）',
        category: '股債平衡',
        color: '#64748b',
        dashed: true,
        rebalance: 'YE',
        mode: 'lump',
        weights: { SPY: 50, TBILL: 50 },
        attack: { enabled: false, signalMode: 'spy', dropPct: 38, cutDefensePct: 100, buyTarget: 'pro_rata', exitMode: 'prev_peak' }
      },
      {
        id: 'p_s4_drg38',
        tier: 'basic',
        shortName: '策略4 (-38%未動)',
        name: '策略4（雙股雙債 · 跌38%未觸發）',
        category: '策略4與動態攻勢',
        color: '#6b7280',
        dashed: true,
        rebalance: 'YE',
        mode: 'lump',
        weights: { SPY: 30, TW0050_USD: 30, TBILL: 20, IEF: 20 },
        attack: { enabled: true, signalMode: 'spy', dropPct: 38, cutDefensePct: 100, buyTarget: 'pro_rata', exitMode: 'prev_peak' }
      },
      {
        id: 'p_s4_dual30',
        tier: 'basic',
        shortName: '策略4 (雙引擎-30%)',
        name: '策略4（雙股雙債 · 跌30%抄底）',
        category: '策略4與動態攻勢',
        color: '#059669',
        dashed: false,
        rebalance: 'YE',
        mode: 'lump',
        weights: { SPY: 30, TW0050_USD: 30, TBILL: 20, IEF: 20 },
        attack: { enabled: true, signalMode: 'dual', dropPct: 30, cutDefensePct: 100, buyTarget: 'pro_rata', exitMode: 'prev_peak' }
      },
      {
        id: 'p_gold_king',
        tier: 'basic',
        shortName: '黃金王牌 (-28%)',
        name: '★ 黃金王牌（股60/短債20/金20 · -28%）',
        category: '黃金與超額王牌',
        color: '#d97706',
        dashed: false,
        rebalance: 'YE',
        mode: 'lump',
        weights: { SPY: 30, TW0050_USD: 30, TBILL: 20, GLD: 20 },
        attack: { enabled: true, signalMode: 'dual', dropPct: 28, cutDefensePct: 100, buyTarget: 'pro_rata', exitMode: 'prev_peak', entryStyle: 'all_in', pacing: { ...DEFAULT_PACING } }
      },
      {
        id: 'p_gold_staged10',
        tier: 'basic',
        shortName: '黃金王牌 (分批10份)',
        name: '★ 黃金王牌 分批版（10份制 · 留1份底倉）',
        category: '黃金與超額王牌',
        color: '#ea580c',
        dashed: true,
        rebalance: 'YE',
        mode: 'lump',
        weights: { SPY: 30, TW0050_USD: 30, TBILL: 20, GLD: 20 },
        attack: { enabled: true, signalMode: 'dual', dropPct: 28, cutDefensePct: 100, buyTarget: 'pro_rata', exitMode: 'prev_peak', entryStyle: 'staged_10', pacing: { ...DEFAULT_PACING } }
      },
      {
        id: 'p_cash_dca_smart',
        tier: 'basic',
        shortName: '高現金 30% + DCA',
        name: '支線：30%短債現金 + 定期定額',
        category: '高現金定期定額',
        color: '#0891b2',
        dashed: false,
        rebalance: 'NONE',
        mode: 'cash_dca',
        dcaMonths: 36,
        dcaDipBoost: true,
        weights: { SPY: 35, TW0050_USD: 35, TBILL: 30 },
        attack: { enabled: false, signalMode: 'spy', dropPct: 30, cutDefensePct: 100, buyTarget: 'pro_rata', exitMode: 'prev_peak' }
      },
      {
        id: 'p_mom_qqq_attack',
        tier: 'advanced',
        shortName: '動能王牌→攻QQQ',
        name: '★ 動能王牌（SPMO40/0050 30 · 攻QQQ）',
        category: '進階學派（動能/科技）',
        color: '#7c3aed',
        dashed: false,
        rebalance: 'YE',
        mode: 'lump',
        weights: { SPMO: 40, TW0050_USD: 30, TBILL: 15, GLD: 15 },
        attack: { enabled: true, signalMode: 'spy', dropPct: 28, cutDefensePct: 100, buyTarget: 'QQQ', exitMode: 'prev_peak' }
      },
      {
        id: 'p_lowvol_compare',
        tier: 'advanced',
        shortName: '低波對照 (SPLV)',
        name: '低波對照（SPY40/SPLV40/債20）',
        category: '進階學派（低波對照）',
        color: '#0d9488',
        dashed: true,
        rebalance: 'YE',
        mode: 'lump',
        weights: { SPY: 40, SPLV: 40, TBILL: 10, IEF: 10 },
        attack: { enabled: false, signalMode: 'spy', dropPct: 30, cutDefensePct: 100, buyTarget: 'pro_rata', exitMode: 'prev_peak' }
      },
      {
        id: 'p_adv_tri_pure',
        tier: 'advanced',
        shortName: '三學派純股 (無債)',
        name: '進階三學派純股（SPMO34/QQQ33/SPLV33）',
        category: '進階學派（三因子）',
        color: '#db2777',
        dashed: true,
        rebalance: 'YE',
        mode: 'lump',
        weights: { SPMO: 34, QQQ: 33, SPLV: 33 },
        attack: { enabled: false, signalMode: 'spy', dropPct: 28, cutDefensePct: 95, buyTarget: 'QQQ', exitMode: 'prev_peak' }
      },
      {
        id: 'p_adv_tri_dragon',
        tier: 'advanced',
        shortName: '三學派+短債(-28%)',
        name: '★ 進階三學派攻勢（SPMO30/QQQ30/SPLV20/短債20）',
        category: '進階學派（三因子）',
        color: '#4f46e5',
        dashed: false,
        rebalance: 'YE',
        mode: 'lump',
        weights: { SPMO: 30, QQQ: 30, SPLV: 20, TBILL: 20 },
        attack: { enabled: true, signalMode: 'spy', dropPct: 28, cutDefensePct: 95, buyTarget: 'QQQ', exitMode: 'prev_peak' }
      },
      {
        id: 'p_adv_gold_splv_static',
        tier: 'advanced',
        shortName: '無債金+低波(靜態)',
        name: '無債黃金低波（30/30/金20/SPLV20 · 靜態）',
        category: '進階學派（低波取代債券）',
        color: '#0f766e',
        dashed: true,
        rebalance: 'YE',
        mode: 'lump',
        weights: { SPY: 30, TW0050_USD: 30, GLD: 20, SPLV: 20 },
        attack: { enabled: false, signalMode: 'dual', dropPct: 28, cutDefensePct: 100, buyTarget: 'QQQ', exitMode: 'prev_peak', splvAsDefense: 'when_no_bond', splvMinGapPct: 0 }
      },
      {
        id: 'p_adv_gold_splv_qqq',
        tier: 'advanced',
        shortName: '無債金+低波→攻QQQ',
        name: '★ 無債黃金低波攻勢（30/30/金20/SPLV20 → 攻QQQ）',
        category: '進階學派（低波取代債券）',
        color: '#b45309',
        dashed: false,
        rebalance: 'YE',
        mode: 'lump',
        weights: { SPY: 30, TW0050_USD: 30, GLD: 20, SPLV: 20 },
        attack: { enabled: true, signalMode: 'dual', dropPct: 28, cutDefensePct: 100, buyTarget: 'QQQ', exitMode: 'prev_peak', entryStyle: 'all_in', splvAsDefense: 'when_no_bond', splvMinGapPct: 0 }
      }
    ];
  }

  function describeDefenseSellPlan(plan) {
    const labelOf = { TBILL: '短債', IEF: '中債', GLD: '黃金', PDBC: '商品', SPLV: '低波SPLV' };
    let sum = 0;
    for (const k of ASSET_KEYS) sum += Math.max(0, Number(plan?.weights?.[k] || 0));
    if (sum <= 0) return { totalDefPct: 0, sellPct: 0, keepPct: 0, poolText: '無', sellText: '無防禦部位', splvActive: false };

    const cutFrac = Math.min(1, Math.max(0.05, Number(plan?.attack?.cutDefensePct || 100) / 100));
    const pool = [];
    let totalDef = 0;
    const defKeys = getDefenseKeyOrder(plan, plan?.weights);
    for (const dk of defKeys) {
      const raw = Math.max(0, Number(plan?.weights?.[dk] || 0));
      if (raw > 0) {
        const pct = (raw / sum) * 100;
        pool.push({ key: dk, name: labelOf[dk], pct });
        totalDef += pct;
      }
    }
    if (!pool.length) return { totalDefPct: 0, sellPct: 0, keepPct: 0, poolText: '無', sellText: '無防禦部位', splvActive: false };

    const sellTarget = totalDef * cutFrac;
    const keepPct = Math.max(0, totalDef - sellTarget);
    let rem = sellTarget;
    const sold = [];
    for (const item of pool) {
      if (rem <= 0.01) break;
      const take = Math.min(item.pct, rem);
      sold.push(`${item.name} ${Number(take.toFixed(1))}%`);
      rem -= take;
    }
    return {
      totalDefPct: Number(totalDef.toFixed(1)),
      sellPct: Number(sellTarget.toFixed(1)),
      keepPct: Number(keepPct.toFixed(1)),
      poolText: pool.map(p => `${p.name} ${Number(p.pct.toFixed(1))}%`).join('＋'),
      sellText: sold.join('＋'),
      splvActive: defKeys.includes('SPLV')
    };
  }

  function buildAttackStepsSummary(plan) {
    if (plan.mode === 'cash_dca') {
      const cashW = Number(plan.weights?.TBILL || 30);
      return {
        step1: `保留 ${cashW}% 短債生息`,
        step2: `其餘分 ${plan.dcaMonths || 36} 月投入`,
        step3: plan.dcaDipBoost ? '跌 20% 加速 3.5 倍' : '穩定紀律扣款'
      };
    }
    if (!plan.attack?.enabled) {
      return {
        step1: '不啟動抄底',
        step2: '維持原本配置',
        step3: plan.rebalance === 'NONE' ? '買進持有' : (plan.rebalance === 'QE' ? '每季底再平衡' : '每年底再平衡')
      };
    }
    const atk = plan.attack;
    const sellInfo = describeDefenseSellPlan(plan);
    const tgtShort = { pro_rata: '原股', SPY: 'SPY', TW0050_USD: '0050', QQQ: 'QQQ', SPMO: 'SPMO' }[atk.buyTarget] || '原股';
    const exitShort = { prev_peak: '回前高割回', peak_plus_10: '創高+10%割回', rebound_50: '反彈50%割回' }[atk.exitMode] || '回前高割回';
    if (atk.entryStyle === 'staged_10') {
      const p = normalizePacing(atk.pacing);
      const keepU = p.totalUnits - p.maxDeployUnits;
      return {
        step1: `${atk.signalMode === 'dual' ? '台或美' : 'SPY'} 跌 -${atk.dropPct}%`,
        step2: `分${p.totalUnits}份首${p.firstUnits} · 深+${p.deepDropUnits}/橫+${p.sidewaysUnits}/右+${p.rightUnits}`,
        step3: `${keepU > 0 ? `留${keepU}份 · ` : ''}${exitShort}`
      };
    }
    return {
      step1: `${atk.signalMode === 'dual' ? '台或美' : 'SPY'} 跌 -${atk.dropPct}%`,
      step2: `割 ${atk.cutDefensePct}%（${sellInfo.sellText}）買 ${tgtShort}`,
      step3: exitShort
    };
  }

  /**
   * 自動產生可寫入報告的白話文策略條文（解決發動攻擊不知如何表述之痛點）
   */
  function describeStrategyRule(plan) {
    const labelOf = { SPY: 'SPY', TW0050_USD: '0050', TBILL: '短債', IEF: '中債', GLD: '黃金', PDBC: '商品', QQQ: 'QQQ', SPMO: 'SPMO', SPLV: 'SPLV' };
    const parts = [];
    for (const k of ASSET_KEYS) {
      const w = Number(plan.weights?.[k] || 0);
      if (w > 0) parts.push(`${labelOf[k] || k} ${w}%`);
    }
    const allocText = parts.join('＋');
    if (plan.mode === 'cash_dca') {
      const cashW = Number(plan.weights?.TBILL || 30);
      return `平常把錢放短債領息，留 ${cashW}% 當現金墊；其餘分 ${plan.dcaMonths || 36} 個月慢慢買進（${allocText}）。${plan.dcaDipBoost ? '遇到股市跌超過 20%，就加快 3.5 倍買進。' : ''}`;
    }
    const rebShort = { YE: '每年底調回', QE: '每季底調回', NONE: '放著不動' }[plan.rebalance] || '每年底調回';
    if (!plan.attack?.enabled) {
      return `平常這樣放：${allocText}（${rebShort}），不額外抄底。`;
    }
    const atk = plan.attack;
    const sellInfo = describeDefenseSellPlan(plan);
    const who = atk.signalMode === 'dual' ? '台股或美股' : '美股 SPY';
    const buyWhat = { pro_rata: '股票', SPY: 'SPY', TW0050_USD: '0050', QQQ: 'QQQ', SPMO: 'SPMO' }[atk.buyTarget] || '股票';
    const whenBack = { prev_peak: '等回到高點', peak_plus_10: '等創高再漲 10%', rebound_50: '等從低點反彈 50%' }[atk.exitMode] || '等回到高點';
    const keepNote = sellInfo.keepPct > 0 ? `，留 ${sellInfo.keepPct}% 底倉` : '';
    const splvRuleNote = sellInfo.splvActive
      ? `（無債券，允許 SPLV 排最後進防禦池${Number(atk.splvMinGapPct || 0) > 0 ? `且須比大盤少跌 ≥${atk.splvMinGapPct}%` : ''}）`
      : '';
    if (atk.entryStyle === 'staged_10') {
      const p = normalizePacing(atk.pacing);
      const keepU = p.totalUnits - p.maxDeployUnits;
      const capText = keepU > 0 ? `最多打 ${p.maxDeployUnits} 份、留 ${keepU} 份底倉` : `最高打滿 ${p.totalUnits} 份`;
      const stopText = p.nearHighStopPct > 0 ? `，距前高 ${p.nearHighStopPct}% 內停手不追高` : '';
      return `平常：${allocText}（${rebShort}）。大跌時（分批 ${p.totalUnits} 份制）：只要${who}跌達 ${atk.dropPct}%，先從可割額度（${atk.cutDefensePct}%：${sellInfo.sellText}${keepNote}${splvRuleNote}）打 ${p.firstUnits} 份買${buyWhat}；每冷卻 ${p.cooldownTradingDays} 交易日檢視——再跌 ${p.deepDropStepPct}% 補 ${p.deepDropUnits} 份、橫盤補 ${p.sidewaysUnits} 份、距低點反彈 ${p.rightReboundPct}%${p.requireAboveMa60 ? ' 且站上 MA60 季線' : ''}補 ${p.rightUnits} 份（${capText}${stopText}）；${whenBack}收割換回來。`;
    }
    return `平常：${allocText}（${rebShort}）。大跌時：只要${who}跌達 ${atk.dropPct}%，就割 ${atk.cutDefensePct}%（先賣 ${sellInfo.sellText}${keepNote}${splvRuleNote}）轉去買${buyWhat}；${whenBack}再換回來。`;
  }

  global.Course102Engine = {
    ASSET_KEYS,
    BASIC_ASSET_KEYS,
    ADVANCED_ASSET_KEYS,
    DEFENSE_ORDER,
    EQUITY_SET,
    DEFAULT_PACING,
    normalizePacing,
    isSplvDefenseActive,
    runBacktest,
    getDefaultPlans,
    describeDefenseSellPlan,
    buildAttackStepsSummary,
    describeStrategyRule
  };
})(typeof window !== 'undefined' ? window : globalThis);
