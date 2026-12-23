// 102 課程全組別 PK 戰情室 — 高解析互動圖表與跑分視覺化引擎
(function (global) {
  'use strict';

  const FONT = '"Microsoft JhengHei", "PingFang TC", "Noto Sans TC", sans-serif';
  const fmtWan = (n) => '$' + (n / 10000).toFixed(1) + '萬';
  const fmtPct = (n, d = 1) => (n > 0 ? '+' : '') + Number(n).toFixed(d) + '%';

  function prepCanvas(canvas, minH = 260) {
    if (!canvas || !canvas.parentElement) return null;
    const rect = canvas.parentElement.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const W = Math.max(300, Math.floor(rect.width));
    const H = Math.max(minH, Math.floor(rect.height));
    if (canvas.width !== W * dpr || canvas.height !== H * dpr) {
      canvas.width = W * dpr;
      canvas.height = H * dpr;
    }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    return { ctx, W, H };
  }

  /**
   * 簡易垂直標籤防重疊演算法（確保每條曲線右端文字都不會互疊）
   */
  function resolveLabelPositions(items, minGap, topBound, bottomBound) {
    const sorted = items.map(it => ({ ...it, drawY: it.y })).sort((a, b) => a.drawY - b.drawY);
    for (let i = 1; i < sorted.length; i++) {
      if (sorted[i].drawY - sorted[i - 1].drawY < minGap) {
        sorted[i].drawY = sorted[i - 1].drawY + minGap;
      }
    }
    if (sorted.length > 0 && sorted[sorted.length - 1].drawY > bottomBound) {
      sorted[sorted.length - 1].drawY = bottomBound;
      for (let i = sorted.length - 2; i >= 0; i--) {
        if (sorted[i + 1].drawY - sorted[i].drawY < minGap) {
          sorted[i].drawY = sorted[i + 1].drawY - minGap;
        }
      }
    }
    if (sorted.length > 0 && sorted[0].drawY < topBound) {
      sorted[0].drawY = topBound;
      for (let i = 1; i < sorted.length; i++) {
        if (sorted[i].drawY - sorted[i - 1].drawY < minGap) {
          sorted[i].drawY = Math.min(bottomBound, sorted[i - 1].drawY + minGap);
        }
      }
    }
    return sorted;
  }

  function roundRect(ctx, x, y, w, h, r) {
    const rad = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.arcTo(x + w, y, x + w, y + h, rad);
    ctx.arcTo(x + w, y + h, x, y + h, rad);
    ctx.arcTo(x, y + h, x, y, rad);
    ctx.arcTo(x, y, x + w, y, rad);
    ctx.closePath();
  }

  // =========================================================
  // 1. 主戰情室：多線淨值 / 回撤曲線（含右端直接標示防重疊名稱）
  // =========================================================
  function drawTimeSeries(canvas, opts) {
    const env = prepCanvas(canvas, 340);
    if (!env) return { hitBounds: null };
    const { ctx, W, H } = env;
    const { visibleResults, selectedPlanId, hoverPlanId, mode, initialCapital, hoverIndex } = opts;

    const focusId = hoverPlanId || selectedPlanId;
    const rightGutter = W < 540 ? 22 : 176;
    const padL = 68, padR = rightGutter, padT = 22, padB = 36;
    const pw = W - padL - padR;
    const ph = H - padT - padB;

    if (!visibleResults.length) {
      ctx.fillStyle = '#64748b';
      ctx.font = `14px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.fillText('請在下方圖例至少勾選一條策略曲線', W / 2, H / 2);
      return { hitBounds: null };
    }

    const dates = visibleResults[0].chartDates;
    const n = dates.length;
    let minY = Infinity, maxY = -Infinity;
    for (const r of visibleResults) {
      const arr = mode === 'nav' ? r.chartNav : r.chartDd;
      for (const v of arr) {
        if (v < minY) minY = v;
        if (v > maxY) maxY = v;
      }
    }
    if (mode === 'nav') {
      minY = Math.min(minY * 0.93, initialCapital * 0.72);
      maxY = maxY * 1.07;
    } else {
      minY = Math.min(-36, minY * 1.08);
      maxY = 2;
    }

    const xOf = (i) => padL + (i / Math.max(1, n - 1)) * pw;
    const yOf = (v) => padT + ph - ((v - minY) / Math.max(1e-6, maxY - minY)) * ph;

    // 繪製背景網格
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 1;
    ctx.fillStyle = '#475569';
    ctx.font = `11px ${FONT}`;
    ctx.textAlign = 'right';
    for (let k = 0; k <= 5; k++) {
      const val = minY + ((maxY - minY) * k) / 5;
      const yp = yOf(val);
      ctx.beginPath();
      ctx.moveTo(padL, yp);
      ctx.lineTo(padL + pw, yp);
      ctx.stroke();
      ctx.fillText(mode === 'nav' ? fmtWan(val) : `${val.toFixed(0)}%`, padL - 8, yp + 4);
    }

    // 繪製本金基準線或 0% 基準線
    const refVal = mode === 'nav' ? initialCapital : 0;
    if (refVal >= minY && refVal <= maxY) {
      ctx.save();
      ctx.strokeStyle = '#94a3b8';
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(padL, yOf(refVal));
      ctx.lineTo(padL + pw, yOf(refVal));
      ctx.stroke();
      ctx.restore();
    }

    // X 軸年份
    ctx.textAlign = 'center';
    let lastYr = '', lastXp = -999;
    for (let i = 0; i < n; i++) {
      const yr = dates[i].slice(0, 4);
      if (yr !== lastYr) {
        const xp = xOf(i);
        if (xp - lastXp > 48) {
          ctx.fillStyle = '#475569';
          ctx.fillText(yr, xp, padT + ph + 21);
          lastXp = xp;
        }
        lastYr = yr;
      }
    }

    // 依聚焦狀態排序（聚焦線最上層、其餘柔和淡化方便辨識）
    const ordered = [
      ...visibleResults.filter(r => r.planId !== focusId),
      ...visibleResults.filter(r => r.planId === focusId)
    ];

    const endLabels = [];
    for (const r of ordered) {
      const isFocus = r.planId === focusId;
      const arr = mode === 'nav' ? r.chartNav : r.chartDd;
      ctx.save();
      ctx.strokeStyle = r.color;
      ctx.lineWidth = isFocus ? 3.8 : 2.1;
      ctx.globalAlpha = isFocus ? 1.0 : (hoverPlanId ? 0.25 : 0.72);
      if (r.dashed && !isFocus) ctx.setLineDash([6, 4]);
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const xp = xOf(i), yp = yOf(arr[i]);
        if (i === 0) ctx.moveTo(xp, yp);
        else ctx.lineTo(xp, yp);
      }
      ctx.stroke();

      // 終點圓點
      const ex = xOf(n - 1), ey = yOf(arr[n - 1]);
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.arc(ex, ey, isFocus ? 5 : 3.5, 0, Math.PI * 2);
      ctx.fillStyle = r.color;
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();
      ctx.restore();

      endLabels.push({
        planId: r.planId,
        y: ey,
        color: r.color,
        isFocus,
        text: r.shortName,
        valText: mode === 'nav' ? fmtWan(r.finalUsd) : `${r.mddPct.toFixed(1)}%`
      });
    }

    // 在右側直接畫出每條線的名稱與期末數值（桌面版寬度足夠時）
    if (W >= 540) {
      const placed = resolveLabelPositions(endLabels, 22, padT + 8, padT + ph - 4);
      for (const lb of placed) {
        const lx = padL + pw + 10;
        // 連線指引
        ctx.save();
        ctx.strokeStyle = lb.color;
        ctx.globalAlpha = lb.isFocus ? 0.9 : 0.4;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(padL + pw + 2, lb.y);
        ctx.lineTo(lx - 2, lb.drawY);
        ctx.stroke();

        // 背景膠囊（讓標籤清晰不雜亂）
        const fullTxt = `${lb.text}  ${lb.valText}`;
        ctx.font = `${lb.isFocus ? 'bold 11.5px' : '11px'} ${FONT}`;
        const tw = ctx.measureText(fullTxt).width;
        if (lb.isFocus) {
          ctx.globalAlpha = 1;
          ctx.fillStyle = lb.color;
          roundRect(ctx, lx, lb.drawY - 10, Math.min(rightGutter - 14, tw + 12), 20, 5);
          ctx.fill();
          ctx.fillStyle = '#ffffff';
          ctx.textAlign = 'left';
          ctx.fillText(fullTxt, lx + 6, lb.drawY + 4);
        } else {
          ctx.globalAlpha = hoverPlanId ? 0.45 : 0.95;
          ctx.fillStyle = lb.color;
          ctx.beginPath();
          ctx.arc(lx + 4, lb.drawY, 3.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#1e293b';
          ctx.textAlign = 'left';
          ctx.fillText(fullTxt, lx + 11, lb.drawY + 4);
        }
        ctx.restore();
      }
    }

    // 聚焦線上的攻擊 ⚡ 與收割 🛡️ 標記
    const focusRes = visibleResults.find(r => r.planId === focusId);
    if (focusRes && focusRes.trades.length > 0) {
      const arr = mode === 'nav' ? focusRes.chartNav : focusRes.chartDd;
      for (const tr of focusRes.trades) {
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

    // 滑鼠十字查價線
    if (hoverIndex >= 0 && hoverIndex < n) {
      const xp = xOf(hoverIndex);
      ctx.save();
      ctx.strokeStyle = '#0f172a';
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(xp, padT);
      ctx.lineTo(xp, padT + ph);
      ctx.stroke();
      ctx.restore();
    }

    return { hitBounds: { padL, pw, n } };
  }

  // =========================================================
  // 2. 主戰情室：戰鬥分數與風險落點圖（雙贏象限）
  // =========================================================
  function drawScatter(canvas, opts) {
    const env = prepCanvas(canvas, 340);
    if (!env) return [];
    const { ctx, W, H } = env;
    const { results, selectedPlanId, spyBenchmark } = opts;
    const padL = 66, padR = 40, padT = 28, padB = 42;
    const pw = W - padL - padR;
    const ph = H - padT - padB;

    const absMdds = results.map(r => Math.abs(r.mddPct));
    const cagrs = results.map(r => r.cagrPct);
    const minX = Math.max(5, Math.floor(Math.min(...absMdds) - 4));
    const maxX = Math.ceil(Math.max(...absMdds) + 5);
    const minY = Math.floor(Math.min(...cagrs) - 2);
    const maxY = Math.ceil(Math.max(...cagrs) + 2.5);

    const xOf = (m) => padL + ((m - minX) / Math.max(1, maxX - minX)) * pw;
    const yOf = (c) => padT + ph - ((c - minY) / Math.max(1, maxY - minY)) * ph;

    // 雙贏綠色象限
    const sx = xOf(Math.abs(spyBenchmark.mddPct));
    const sy = yOf(spyBenchmark.cagrPct);
    ctx.fillStyle = 'rgba(220, 252, 231, 0.72)';
    ctx.fillRect(padL, padT, Math.max(0, sx - padL), Math.max(0, sy - padT));
    ctx.fillStyle = '#15803d';
    ctx.font = `bold 12px ${FONT}`;
    ctx.textAlign = 'left';
    ctx.fillText('★ 雙贏象限（報酬贏 SPY 且跌更少）', padL + 10, padT + 18);

    // 格線
    ctx.strokeStyle = '#e2e8f0';
    ctx.fillStyle = '#475569';
    ctx.font = `11px ${FONT}`;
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
    ctx.font = `bold 11.5px ${FONT}`;
    ctx.fillStyle = '#334155';
    ctx.fillText('← 越靠左越抗跌（最大回撤 MDD）', padL + pw / 2, H - 6);

    // SPY 十字參考線
    ctx.save();
    ctx.strokeStyle = '#2563eb';
    ctx.setLineDash([4, 4]);
    ctx.globalAlpha = 0.5;
    ctx.beginPath(); ctx.moveTo(sx, padT); ctx.lineTo(sx, padT + ph); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(padL, sy); ctx.lineTo(padL + pw, sy); ctx.stroke();
    ctx.restore();

    const hits = [];
    for (const r of results) {
      const isSel = r.planId === selectedPlanId;
      const xp = xOf(Math.abs(r.mddPct));
      const yp = yOf(r.cagrPct);
      const rad = isSel ? 13 : Math.max(7, Math.min(12, 5 + (r.score - 45) / 8));
      hits.push({ planId: r.planId, x: xp, y: yp, r: rad + 5 });

      ctx.save();
      ctx.beginPath();
      ctx.arc(xp, yp, rad, 0, Math.PI * 2);
      ctx.fillStyle = r.color;
      ctx.fill();
      ctx.lineWidth = isSel ? 3 : 1.5;
      ctx.strokeStyle = isSel ? '#0f172a' : '#ffffff';
      ctx.stroke();

      // 圓點內標註戰鬥分數
      ctx.fillStyle = '#ffffff';
      ctx.font = `bold 9.5px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.fillText(String(r.score), xp, yp + 3.5);

      ctx.fillStyle = isSel ? '#0f172a' : '#334155';
      ctx.font = `${isSel ? 'bold 12px' : '11px'} ${FONT}`;
      ctx.textAlign = xp > padL + pw * 0.72 ? 'right' : 'left';
      const off = xp > padL + pw * 0.72 ? -(rad + 5) : (rad + 5);
      ctx.fillText(`${r.shortName} (${fmtWan(r.finalUsd)})`, xp + off, yp + 4);
      ctx.restore();
    }
    return hits;
  }

  // =========================================================
  // 3. 支線三核心：策略「綜合跑分排行榜」橫向長條圖
  // =========================================================
  function drawScoreRaceChart(canvas, items, metric = 'score') {
    const rowH = 34;
    const minH = Math.max(300, items.length * rowH + 62);
    const env = prepCanvas(canvas, minH);
    if (!env) return [];
    const { ctx, W, H } = env;

    const sorted = [...items].sort((a, b) => {
      if (metric === 'score') return b.score - a.score;
      if (metric === 'final') return b.finalUsd - a.finalUsd;
      if (metric === 'cagr') return b.cagrPct - a.cagrPct;
      return Math.abs(a.mddPct) - Math.abs(b.mddPct); // mdd: 越淺排越前面
    });

    const padL = W < 540 ? 115 : 170;
    const padR = W < 540 ? 85 : 145;
    const padT = 34, padB = 22;
    const pw = Math.max(100, W - padL - padR);
    const ph = H - padT - padB;
    const stepH = ph / Math.max(1, sorted.length);
    const barH = Math.min(24, stepH - 8);

    const valOf = (r) => {
      if (metric === 'score') return r.score;
      if (metric === 'final') return r.finalUsd;
      if (metric === 'cagr') return Math.max(0, r.cagrPct);
      return Math.abs(r.mddPct);
    };
    const maxVal = Math.max(...sorted.map(valOf), 1) * 1.05;

    ctx.fillStyle = '#0f172a';
    ctx.font = `bold 12px ${FONT}`;
    ctx.textAlign = 'left';
    const titleMap = {
      score: '排名（綜合戰鬥評分：兼顧報酬、抗跌與夏普效率）',
      final: '排名（期初 100 萬美金 ➔ 期末實際拿到多少錢）',
      cagr: '排名（年均複合成長率 CAGR，越高複利越猛）',
      mdd: '排名（最大回撤 MDD，條越短代表股災跌越少！）'
    };
    ctx.fillText(titleMap[metric] || '', 12, 20);

    const hits = [];
    sorted.forEach((r, idx) => {
      const y = padT + idx * stepH + (stepH - barH) / 2;
      const v = valOf(r);
      const bw = Math.max(6, (v / maxVal) * pw);
      hits.push({ planId: r.planId, y: y - 2, h: barH + 4 });

      // 標籤
      ctx.fillStyle = idx === 0 ? '#b45309' : '#1e293b';
      ctx.font = `${idx < 3 ? 'bold ' : ''}12px ${FONT}`;
      ctx.textAlign = 'right';
      const rankPrefix = idx === 0 ? '🥇 ' : idx === 1 ? '🥈 ' : idx === 2 ? '🥉 ' : `${idx + 1}. `;
      ctx.fillText(`${rankPrefix}${r.shortName}`, padL - 10, y + barH * 0.72);

      // 背景軌道
      ctx.fillStyle = '#f1f5f9';
      roundRect(ctx, padL, y, pw, barH, 6);
      ctx.fill();

      // 主長條
      ctx.fillStyle = r.color;
      roundRect(ctx, padL, y, bw, barH, 6);
      ctx.fill();

      // 條尾數值標籤
      ctx.fillStyle = '#0f172a';
      ctx.font = `bold 11.5px ${FONT}`;
      ctx.textAlign = 'left';
      let txt = '';
      if (metric === 'score') txt = `${r.score} 分  (${fmtWan(r.finalUsd)})`;
      else if (metric === 'final') txt = `${fmtWan(r.finalUsd)}  (${r.score}分)`;
      else if (metric === 'cagr') txt = `${fmtPct(r.cagrPct)}  (${fmtWan(r.finalUsd)})`;
      else txt = `${r.mddPct.toFixed(1)}%  (${fmtWan(r.finalUsd)})`;
      ctx.fillText(txt, padL + bw + 8, y + barH * 0.72);
    });
    return hits;
  }

  // =========================================================
  // 4. 支線三 & Slide 8：跨組別區間分組對比長條圖
  // =========================================================
  function drawGroupedPeriodBars(canvas, groups, dark = false) {
    const env = prepCanvas(canvas, 300);
    if (!env) return;
    const { ctx, W, H } = env;
    const padL = 64, padR = 20, padT = 52, padB = 42;
    const pw = W - padL - padR;
    const ph = H - padT - padB;

    const seriesMeta = groups[0]?.bars || [];
    let maxVal = 0;
    for (const g of groups) {
      for (const b of g.bars) maxVal = Math.max(maxVal, b.value);
    }
    maxVal = Math.max(1000000, maxVal * 1.15);
    const yOf = (v) => padT + ph - (v / maxVal) * ph;

    // 頂部圖例（寬度不足時自動換行防裁切）
    let lx = padL, ly = 20;
    ctx.font = `bold 11px ${FONT}`;
    ctx.textAlign = 'left';
    for (const bm of seriesMeta) {
      const itemW = ctx.measureText(bm.label).width + 28;
      if (lx + itemW > W - 12 && lx > padL) {
        lx = padL;
        ly += 16;
      }
      ctx.fillStyle = bm.color;
      roundRect(ctx, lx, ly - 10, 11, 11, 3);
      ctx.fill();
      ctx.fillStyle = dark ? '#e2e8f0' : '#1e293b';
      ctx.fillText(bm.label, lx + 15, ly);
      lx += itemW;
    }

    // 網格
    ctx.strokeStyle = dark ? 'rgba(255,255,255,0.12)' : '#e2e8f0';
    ctx.fillStyle = dark ? '#94a3b8' : '#475569';
    ctx.font = `11px ${FONT}`;
    ctx.textAlign = 'right';
    for (let k = 0; k <= 4; k++) {
      const v = (maxVal * k) / 4;
      const yp = yOf(v);
      ctx.beginPath(); ctx.moveTo(padL, yp); ctx.lineTo(padL + pw, yp); ctx.stroke();
      ctx.fillText(fmtWan(v), padL - 8, yp + 4);
    }

    const groupW = pw / Math.max(1, groups.length);
    const barGap = 4;
    const m = Math.max(1, seriesMeta.length);
    const barW = Math.min(38, (groupW * 0.72 - (m - 1) * barGap) / m);
    const totalBarsW = m * barW + (m - 1) * barGap;

    groups.forEach((g, gi) => {
      const startX = padL + gi * groupW + (groupW - totalBarsW) / 2;
      g.bars.forEach((b, bi) => {
        const x = startX + bi * (barW + barGap);
        const y = yOf(b.value);
        const h = Math.max(2, padT + ph - y);
        ctx.fillStyle = b.color;
        roundRect(ctx, x, y, barW, h, 4);
        ctx.fill();

        if (barW >= 18) {
          ctx.fillStyle = dark ? '#f8fafc' : '#0f172a';
          ctx.font = `bold 9.5px ${FONT}`;
          ctx.textAlign = 'center';
          ctx.fillText(`${Math.round(b.value / 10000)}萬`, x + barW / 2, y - 5);
        }
      });

      ctx.fillStyle = dark ? '#f8fafc' : '#1e293b';
      ctx.font = `bold 11.5px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.fillText(g.label, padL + gi * groupW + groupW / 2, padT + ph + 20);
      if (g.subLabel) {
        ctx.fillStyle = dark ? '#94a3b8' : '#64748b';
        ctx.font = `10px ${FONT}`;
        ctx.fillText(g.subLabel, padL + gi * groupW + groupW / 2, padT + ph + 34);
      }
    });
  }

  // =========================================================
  // 5. 支線三 & PPT Slide 1：單一年度資產報酬競賽圖（正負雙向長條）
  // =========================================================
  function drawAssetYearRaceChart(canvas, annualRow, includeAdvanced, useNov30, dark = false) {
    const env = prepCanvas(canvas, 290);
    if (!env) return;
    const { ctx, W, H } = env;
    const t = annualRow.teacher;
    const ext = useNov30 ? annualRow.expanded_nov30 : annualRow.expanded_dec11;
    const is2026 = annualRow.year === 2026;

    const bars = [
      { label: 'SPY 美股', val: is2026 && useNov30 ? ext.SPY : t.SPY, color: '#2563eb' },
      { label: '0050 (原幣)', val: is2026 && useNov30 ? ext.TW0050_TWD : t['0050'], color: '#dc2626' },
      { label: '0050 (美金)', val: ext.TW0050_USD, color: '#ef4444' },
      { label: 'T-Bill 短債', val: is2026 && useNov30 ? ext.TBILL : t.TBILL, color: '#64748b' },
      { label: 'IEF 中長債', val: is2026 && useNov30 ? ext.IEF : t.IEF, color: '#0284c7' },
      { label: 'GLD 黃金', val: is2026 && useNov30 ? ext.GLD : t.GLD, color: '#d97706' },
      { label: 'PDBC 商品', val: is2026 && useNov30 ? ext.PDBC : t.PDBC, color: '#65a30d' }
    ];
    if (includeAdvanced) {
      bars.push(
        { label: 'QQQ 科技', val: ext.QQQ, color: '#7c3aed' },
        { label: 'SPMO 動能', val: ext.SPMO, color: '#db2777' },
        { label: 'SPLV 低波', val: ext.SPLV, color: '#0d9488' }
      );
    }

    const valid = bars.filter(b => b.val != null && !Number.isNaN(b.val)).sort((a, b) => b.val - a.val);
    const padL = 56, padR = 20, padT = 36, padB = 54;
    const pw = W - padL - padR;
    const ph = H - padT - padB;
    const maxAbs = Math.max(20, ...valid.map(b => Math.abs(b.val))) * 1.18;
    const yMin = Math.min(-10, Math.min(...valid.map(b => b.val)) * 1.18);
    const yMax = Math.max(10, Math.max(...valid.map(b => b.val)) * 1.18);
    const yOf = (v) => padT + ph - ((v - yMin) / Math.max(1, yMax - yMin)) * ph;
    const zeroY = yOf(0);

    // 0% 軸線與參考格線
    ctx.strokeStyle = dark ? 'rgba(255,255,255,0.14)' : '#e2e8f0';
    ctx.fillStyle = dark ? '#94a3b8' : '#64748b';
    ctx.font = `11px ${FONT}`;
    ctx.textAlign = 'right';
    const step = maxAbs > 45 ? 20 : 10;
    for (let v = Math.floor(yMin / step) * step; v <= yMax; v += step) {
      const yp = yOf(v);
      ctx.beginPath(); ctx.moveTo(padL, yp); ctx.lineTo(padL + pw, yp); ctx.stroke();
      ctx.fillText(`${v}%`, padL - 7, yp + 4);
    }
    ctx.strokeStyle = dark ? '#f8fafc' : '#334155';
    ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(padL, zeroY); ctx.lineTo(padL + pw, zeroY); ctx.stroke();

    const slotW = pw / Math.max(1, valid.length);
    const barW = Math.min(44, slotW * 0.64);
    valid.forEach((b, idx) => {
      const x = padL + idx * slotW + (slotW - barW) / 2;
      const yVal = yOf(b.val);
      const top = Math.min(zeroY, yVal);
      const h = Math.max(2, Math.abs(zeroY - yVal));
      ctx.fillStyle = b.color;
      roundRect(ctx, x, top, barW, h, 4);
      ctx.fill();

      ctx.fillStyle = b.val >= 0 ? (dark ? '#4ade80' : '#15803d') : (dark ? '#f87171' : '#b91c1c');
      ctx.font = `bold 11px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.fillText(fmtPct(b.val, 1), x + barW / 2, b.val >= 0 ? top - 6 : top + h + 13);

      ctx.fillStyle = dark ? '#e2e8f0' : '#1e293b';
      ctx.font = `bold 10.5px ${FONT}`;
      const words = b.label.split(' ');
      ctx.fillText(words[0], x + barW / 2, padT + ph + 18);
      if (words[1]) {
        ctx.fillStyle = dark ? '#94a3b8' : '#64748b';
        ctx.font = `10px ${FONT}`;
        ctx.fillText(words[1], x + barW / 2, padT + ph + 32);
      }
    });

    ctx.fillStyle = dark ? '#fbbf24' : '#0f172a';
    ctx.font = `bold 13px ${FONT}`;
    ctx.textAlign = 'left';
    const suffix = is2026 ? (useNov30 ? '（截至 2026/11/30 題目口徑）' : '（課堂原表 2026/12/11 口徑）') : '';
    ctx.fillText(`${annualRow.year} 年度各資產報酬率排名${suffix}`, padL, 20);
  }

  // =========================================================
  // 6. 支線三：27 年（2000–2026）單一資產百萬成長曲線（含直接標示）
  // =========================================================
  function drawAsset27YrGrowthChart(canvas, data, includeAdvanced) {
    const env = prepCanvas(canvas, 340);
    if (!env) return;
    const { ctx, W, H } = env;
    const keys = includeAdvanced
      ? ['SPY', 'TW0050_USD', 'TBILL', 'IEF', 'GLD', 'PDBC', 'QQQ', 'SPMO', 'SPLV']
      : ['SPY', 'TW0050_USD', 'TBILL', 'IEF', 'GLD', 'PDBC'];
    const assetMap = Object.fromEntries(data.assets.map(a => [a.key, a]));

    // 每季抽樣讓繪圖極速且平滑
    const idxs = [];
    for (let i = 0; i < data.dates.length; i += 20) idxs.push(i);
    if (idxs[idxs.length - 1] !== data.dates.length - 1) idxs.push(data.dates.length - 1);

    const seriesList = keys.map(k => {
      const s = data.series[k];
      const base = s[0] || 1;
      const vals = idxs.map(i => (s[i] / base) * 1000000);
      return { key: k, name: assetMap[k].name.split(' ')[0], color: assetMap[k].color, vals, end: vals[vals.length - 1] };
    });

    const rightGutter = W < 540 ? 20 : 155;
    const padL = 66, padR = rightGutter, padT = 26, padB = 34;
    const pw = W - padL - padR;
    const ph = H - padT - padB;
    const maxV = Math.max(...seriesList.map(s => Math.max(...s.vals))) * 1.06;
    const xOf = (idxPos) => padL + (idxPos / Math.max(1, idxs.length - 1)) * pw;
    const yOf = (v) => padT + ph - (v / maxV) * ph;

    ctx.strokeStyle = '#e2e8f0';
    ctx.fillStyle = '#475569';
    ctx.font = `11px ${FONT}`;
    ctx.textAlign = 'right';
    for (let k = 0; k <= 5; k++) {
      const v = (maxV * k) / 5;
      const yp = yOf(v);
      ctx.beginPath(); ctx.moveTo(padL, yp); ctx.lineTo(padL + pw, yp); ctx.stroke();
      ctx.fillText(fmtWan(v), padL - 8, yp + 4);
    }
    ctx.textAlign = 'center';
    for (let i = 0; i < idxs.length; i += Math.max(1, Math.floor(idxs.length / 7))) {
      ctx.fillText(data.dates[idxs[i]].slice(0, 4), xOf(i), padT + ph + 20);
    }

    const endLabels = [];
    for (const s of seriesList) {
      ctx.save();
      ctx.strokeStyle = s.color;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      s.vals.forEach((v, i) => {
        if (i === 0) ctx.moveTo(xOf(i), yOf(v));
        else ctx.lineTo(xOf(i), yOf(v));
      });
      ctx.stroke();
      ctx.restore();
      endLabels.push({ y: yOf(s.end), color: s.color, text: `${s.name} ${fmtWan(s.end)}` });
    }

    if (W >= 540) {
      const placed = resolveLabelPositions(endLabels, 19, padT + 8, padT + ph - 6);
      for (const lb of placed) {
        ctx.fillStyle = lb.color;
        ctx.font = `bold 11px ${FONT}`;
        ctx.textAlign = 'left';
        ctx.fillText(`● ${lb.text}`, padL + pw + 8, lb.drawY + 4);
      }
    }
  }

  // =========================================================
  // 7. 支線三：九大資產學派「波動度 vs 年化報酬」跑分氣泡圖（支援起訖年份、排除單一年與基準殘影箭頭）
  // =========================================================
  function calcAssetWindowStats(data, key, startYr, endYr, excludeYears) {
    const s = data.series[key];
    const dates = data.dates;
    const excl = excludeYears instanceof Set ? excludeYears : new Set(excludeYears || []);
    const nav = [1];
    let dayCount = 0;
    for (let i = 1; i < dates.length; i++) {
      const y = Number(dates[i].slice(0, 4));
      if (y < startYr || y > endYr || excl.has(y)) continue;
      nav.push(nav[nav.length - 1] * (s[i] / s[i - 1]));
      dayCount++;
    }
    const yrs = Math.max(0.05, dayCount / 252);
    const cagr = dayCount > 0 ? (Math.pow(nav[nav.length - 1], 1 / yrs) - 1) * 100 : 0;
    const rets = [];
    for (let i = 5; i < nav.length; i += 5) rets.push(nav[i] / nav[i - 5] - 1);
    const mean = rets.reduce((x, y) => x + y, 0) / Math.max(1, rets.length);
    const vari = rets.reduce((x, y) => x + (y - mean) ** 2, 0) / Math.max(1, rets.length - 1);
    const vol = Math.sqrt(vari * (252 / 5)) * 100;
    return { cagr, vol, dayCount, totalReturnPct: (nav[nav.length - 1] - 1) * 100 };
  }

  function drawAssetSchoolScatter(canvas, data, includeAdvanced, opts = {}) {
    const env = prepCanvas(canvas, 370);
    if (!env) return [];
    const { ctx, W, H } = env;
    const basicSet = new Set(['SPY', 'TW0050_USD', 'TBILL', 'IEF', 'GLD', 'PDBC']);
    const list = data.assets.filter(a => includeAdvanced || basicSet.has(a.key));
    const startYr = Number(opts.startYr || 2000);
    const endYr = Number(opts.endYr || 2026);
    const excludeYears = opts.excludeYears instanceof Set ? opts.excludeYears : new Set(opts.excludeYears || []);
    const showGhost = opts.showGhost !== false && (startYr !== 2000 || endYr !== 2026 || excludeYears.size > 0);

    const stats = list.map(a => {
      const cur = calcAssetWindowStats(data, a.key, startYr, endYr, excludeYears);
      const base = calcAssetWindowStats(data, a.key, 2000, 2026, new Set());
      return {
        ...a,
        cagr: cur.cagr,
        vol: cur.vol,
        dayCount: cur.dayCount,
        baseCagr: base.cagr,
        baseVol: base.vol,
        diffCagr: cur.cagr - base.cagr,
        diffVol: cur.vol - base.vol,
        isAdv: !basicSet.has(a.key)
      };
    });

    const allVols = stats.flatMap(x => showGhost ? [x.vol, x.baseVol] : [x.vol]);
    const allCagrs = stats.flatMap(x => showGhost ? [x.cagr, x.baseCagr] : [x.cagr]);
    const padL = 62, padR = 56, padT = 30, padB = 44;
    const pw = W - padL - padR;
    const ph = H - padT - padB;
    const maxVol = Math.max(24, ...allVols) * 1.15;
    const minCagrRaw = Math.min(0, ...allCagrs);
    const minCagr = minCagrRaw < 0 ? Math.floor(minCagrRaw - 1.5) : 0;
    const maxCagr = Math.max(12, ...allCagrs) * 1.18;
    const cagrSpan = Math.max(1, maxCagr - minCagr);
    const xOf = (v) => padL + (v / maxVol) * pw;
    const yOf = (c) => padT + ph - ((c - minCagr) / cagrSpan) * ph;

    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 1;
    ctx.fillStyle = '#475569';
    ctx.font = `11px ${FONT}`;
    for (let k = 0; k <= 4; k++) {
      const xv = (maxVol * k) / 4;
      ctx.beginPath(); ctx.moveTo(xOf(xv), padT); ctx.lineTo(xOf(xv), padT + ph); ctx.stroke();
      ctx.textAlign = 'center';
      ctx.fillText(`${xv.toFixed(0)}%`, xOf(xv), padT + ph + 18);
      const yv = minCagr + (cagrSpan * k) / 4;
      ctx.beginPath(); ctx.moveTo(padL, yOf(yv)); ctx.lineTo(padL + pw, yOf(yv)); ctx.stroke();
      ctx.textAlign = 'right';
      ctx.fillText(`${yv.toFixed(1)}%`, padL - 8, yOf(yv) + 4);
    }

    // 0% 水平參考線（當包含負報酬年份時特別醒目）
    if (minCagr < 0) {
      ctx.save();
      ctx.strokeStyle = '#64748b';
      ctx.setLineDash([5, 4]);
      ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(padL, yOf(0)); ctx.lineTo(padL + pw, yOf(0)); ctx.stroke();
      ctx.restore();
    }

    ctx.textAlign = 'center';
    ctx.font = `bold 11.5px ${FONT}`;
    ctx.fillStyle = '#334155';
    ctx.fillText('年化波動度（越靠左越穩，越靠上賺越快）', padL + pw / 2, H - 8);

    // 若啟用殘影對比：先畫 2000–2026 基準淡點與偏移箭頭
    if (showGhost) {
      for (const st of stats) {
        const bx = xOf(st.baseVol), by = yOf(st.baseCagr);
        const xp = xOf(st.vol), yp = yOf(st.cagr);
        ctx.save();
        ctx.strokeStyle = st.color;
        ctx.globalAlpha = 0.5;
        ctx.setLineDash([4, 3]);
        ctx.lineWidth = 1.8;
        ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(xp, yp); ctx.stroke();
        ctx.setLineDash([]);
        // 基準空心淡圓點
        ctx.beginPath();
        ctx.arc(bx, by, st.isAdv ? 7 : 6, 0, Math.PI * 2);
        ctx.fillStyle = '#ffffff';
        ctx.globalAlpha = 0.85;
        ctx.fill();
        ctx.strokeStyle = st.color;
        ctx.lineWidth = 2;
        ctx.stroke();
        // 小箭頭方向指示
        const ang = Math.atan2(yp - by, xp - bx);
        const dist = Math.hypot(xp - bx, yp - by);
        if (dist > 18) {
          const ax = xp - Math.cos(ang) * 12;
          const ay = yp - Math.sin(ang) * 12;
          ctx.fillStyle = st.color;
          ctx.globalAlpha = 0.78;
          ctx.beginPath();
          ctx.moveTo(ax, ay);
          ctx.lineTo(ax - Math.cos(ang - 0.55) * 6, ay - Math.sin(ang - 0.55) * 6);
          ctx.lineTo(ax - Math.cos(ang + 0.55) * 6, ay - Math.sin(ang + 0.55) * 6);
          ctx.closePath();
          ctx.fill();
        }
        ctx.restore();
      }
      // 圖例說明小標
      ctx.save();
      ctx.textAlign = 'right';
      ctx.font = `11px ${FONT}`;
      ctx.fillStyle = '#475569';
      ctx.fillText('○ 空心淡點＝2000–2026 全期基準　● 實心點＝目前篩選區間', padL + pw, 16);
      ctx.restore();
    }

    // 第一層：先畫全部實心氣泡（確保後畫的文字標籤永遠不會被圓點蓋住）
    const dotBoxes = [];
    for (const st of stats) {
      const xp = xOf(st.vol), yp = yOf(st.cagr);
      const rad = st.isAdv ? 11 : 9;
      dotBoxes.push({ l: xp - rad - 3, r: xp + rad + 3, t: yp - rad - 3, b: yp + rad + 3 });
      if (showGhost) {
        const bx = xOf(st.baseVol), by = yOf(st.baseCagr);
        const br = st.isAdv ? 7 : 6;
        dotBoxes.push({ l: bx - br - 2, r: bx + br + 2, t: by - br - 2, b: by + br + 2 });
      }
      ctx.save();
      ctx.beginPath();
      ctx.arc(xp, yp, rad, 0, Math.PI * 2);
      ctx.fillStyle = st.color;
      ctx.fill();
      ctx.lineWidth = st.isAdv ? 3 : 1.8;
      ctx.strokeStyle = st.isAdv ? '#0f172a' : '#ffffff';
      ctx.stroke();
      ctx.restore();
    }

    // 第二層：智慧 8 方向避障繪製文字標籤（同時避開其他文字框與圓點）
    const placedBoxes = [];
    const overlapArea = (a, b) => {
      const ix = Math.max(0, Math.min(a.r, b.r) - Math.max(a.l, b.l));
      const iy = Math.max(0, Math.min(a.b, b.b) - Math.max(a.t, b.t));
      return ix * iy;
    };
    // 高處氣泡優先放上方，低處優先放下方，減少互相爭奪中間區域
    const labelOrder = [...stats].sort((a, b) => b.cagr - a.cagr);
    for (const st of labelOrder) {
      const xp = xOf(st.vol), yp = yOf(st.cagr);
      ctx.save();
      ctx.font = `bold 11px ${FONT}`;
      const tag = st.isAdv ? `★${st.name.split(' ')[0]}` : st.name.split(' ')[0];
      const text = showGhost
        ? `${tag} ${st.cagr.toFixed(1)}% (${st.diffCagr >= 0 ? '+' : ''}${st.diffCagr.toFixed(1)})`
        : `${tag} (${st.cagr.toFixed(1)}%)`;
      const tw = ctx.measureText(text).width;
      const th = 14;
      const candidates = [
        { tx: xp, ty: yp - 16, align: 'center' },
        { tx: xp, ty: yp + 24, align: 'center' },
        { tx: xp + 15, ty: yp + 4, align: 'left' },
        { tx: xp - 15, ty: yp + 4, align: 'right' },
        { tx: xp + 14, ty: yp - 12, align: 'left' },
        { tx: xp - 14, ty: yp - 12, align: 'right' },
        { tx: xp + 14, ty: yp + 20, align: 'left' },
        { tx: xp - 14, ty: yp + 20, align: 'right' },
        { tx: xp, ty: yp - 30, align: 'center' },
        { tx: xp, ty: yp + 38, align: 'center' }
      ];
      let chosen = candidates[0];
      let bestPenalty = Infinity;
      let chosenBox = null;
      for (let ci = 0; ci < candidates.length; ci++) {
        const c = candidates[ci];
        const left = c.align === 'center' ? c.tx - tw / 2 : (c.align === 'right' ? c.tx - tw : c.tx);
        const top = c.ty - th + 3;
        const box = { l: left - 2, r: left + tw + 2, t: top, b: top + th };
        let penalty = ci * 0.5;
        if (box.l < padL + 2) penalty += 10000 + (padL + 2 - box.l) * 50;
        if (box.r > W - 6) penalty += 10000 + (box.r - (W - 6)) * 50;
        if (box.t < (showGhost ? 22 : padT - 8)) penalty += 10000;
        if (box.b > padT + ph - 2) penalty += 10000;
        for (const pb of placedBoxes) penalty += overlapArea(box, pb) * 20;
        for (const db of dotBoxes) penalty += overlapArea(box, db) * 8;
        if (penalty < bestPenalty) { bestPenalty = penalty; chosen = c; chosenBox = box; }
      }
      placedBoxes.push(chosenBox);

      const cl = chosen.align === 'center' ? chosen.tx - tw / 2 : (chosen.align === 'right' ? chosen.tx - tw : chosen.tx);
      ctx.textAlign = chosen.align;
      ctx.fillStyle = 'rgba(255,255,255,0.92)';
      ctx.fillRect(cl - 2, chosen.ty - 10, tw + 4, 14);
      ctx.fillStyle = '#0f172a';
      ctx.fillText(text, chosen.tx, chosen.ty);
      ctx.restore();
    }
    return stats;
  }

  // =========================================================
  // 8. PPT 簡報專用高對比深色資料圖表（讓每一頁簡報都有硬核資料圖表！）
  // =========================================================
  function drawPptSlideChart(canvas, slideIdx, ctxData) {
    const env = prepCanvas(canvas, 250);
    if (!env) return;
    const { ctx, W, H } = env;
    const { data, sc7, results7, chalStatic, chalLive, chalDrop, chalDual, chalTarget, groupSweep } = ctxData;

    if (slideIdx === 0) {
      // Slide 1: 2022 股債雙殺年度報酬大對決
      const row2022 = data.annualTable.find(r => r.year === 2022);
      drawAssetYearRaceChart(canvas, row2022, false, false, true);
      return;
    }

    if (slideIdx === 1) {
      // Slide 2: 2026 老師原表 (12/11) vs 題目截止 (11/30) 差異長條圖
      const r26 = data.annualTable.find(r => r.year === 2026);
      const padL = 62, padR = 24, padT = 44, padB = 42;
      const pw = W - padL - padR, ph = H - padT - padB;
      const pairs = [
        { lbl: 'SPY', a: r26.teacher.SPY, b: r26.expanded_nov30.SPY },
        { lbl: '0050(原幣)', a: r26.teacher['0050'], b: r26.expanded_nov30.TW0050_TWD },
        { lbl: '0050(美金)', a: r26.expanded_dec11.TW0050_USD, b: r26.expanded_nov30.TW0050_USD },
        { lbl: 'T-Bill', a: r26.teacher.TBILL, b: r26.expanded_nov30.TBILL },
        { lbl: 'IEF', a: r26.teacher.IEF, b: r26.expanded_nov30.IEF },
        { lbl: 'GLD', a: r26.teacher.GLD, b: r26.expanded_nov30.GLD },
        { lbl: 'PDBC', a: r26.teacher.PDBC, b: r26.expanded_nov30.PDBC }
      ];
      const yMin = -22, yMax = 58;
      const yOf = (v) => padT + ph - ((v - yMin) / (yMax - yMin)) * ph;
      const zeroY = yOf(0);
      ctx.fillStyle = '#fbbf24'; ctx.font = `bold 12px ${FONT}`; ctx.textAlign = 'left';
      ctx.fillText('2026 查核：原表 (12/11) vs 題目 (11/30)', padL, 18);
      ctx.fillStyle = '#94a3b8'; roundRect(ctx, padL, 25, 11, 11, 2); ctx.fill();
      ctx.fillStyle = '#e2e8f0'; ctx.font = `10.5px ${FONT}`; ctx.fillText('原表 12/11', padL + 15, 34);
      ctx.fillStyle = '#38bdf8'; roundRect(ctx, padL + 84, 25, 11, 11, 2); ctx.fill();
      ctx.fillStyle = '#e2e8f0'; ctx.fillText('題目 11/30', padL + 99, 34);

      ctx.strokeStyle = 'rgba(255,255,255,0.14)'; ctx.fillStyle = '#94a3b8'; ctx.textAlign = 'right';
      for (const v of [-20, 0, 20, 40]) {
        ctx.beginPath(); ctx.moveTo(padL, yOf(v)); ctx.lineTo(padL + pw, yOf(v)); ctx.stroke();
        ctx.fillText(`${v}%`, padL - 7, yOf(v) + 4);
      }
      const gw = pw / pairs.length;
      const bw = Math.min(26, gw * 0.34);
      pairs.forEach((p, idx) => {
        const cx = padL + idx * gw + gw / 2;
        [[p.a, '#94a3b8', -bw - 2], [p.b, '#38bdf8', 2]].forEach(([val, col, dx]) => {
          const yv = yOf(val);
          ctx.fillStyle = col;
          roundRect(ctx, cx + dx, Math.min(zeroY, yv), bw, Math.max(2, Math.abs(zeroY - yv)), 3);
          ctx.fill();
          ctx.fillStyle = '#f8fafc'; ctx.font = `bold 9.5px ${FONT}`; ctx.textAlign = 'center';
          ctx.fillText(fmtPct(val, 1), cx + dx + bw / 2, val >= 0 ? Math.min(zeroY, yv) - 4 : Math.max(zeroY, yv) + 11);
        });
        ctx.fillStyle = '#e2e8f0'; ctx.font = `bold 11px ${FONT}`; ctx.textAlign = 'center';
        ctx.fillText(p.lbl, cx, padT + ph + 20);
      });
      return;
    }

    if (slideIdx === 2) {
      // Slide 3 (問題 A): 82 / 73 / 55 短債 vs 中長債 期末實拿與回撤
      const pairs = [
        { label: '82 法則', sub: '80%股+20%債', a: results7.p_82_tbill, b: { finalUsd: results7.p_82_ief_val } },
        { label: '73 法則', sub: '70%股+30%債', a: results7.p_73_tbill, b: results7.p_73_ief },
        { label: '55 法則', sub: '50%股+50%債', a: results7.p_55_tbill, b: { finalUsd: results7.p_55_ief_val } }
      ];
      drawGroupedPeriodBars(canvas, pairs.map(p => ({
        label: p.label,
        subLabel: p.sub,
        bars: [
          { label: '短債 T-Bill（抗升息勝）', value: p.a.finalUsd, color: '#38bdf8' },
          { label: '中長債 IEF（2022重挫）', value: p.b.finalUsd, color: '#64748b' }
        ]
      })), true);
      return;
    }

    if (slideIdx === 3) {
      // Slide 4 (問題 B + 高現金): 逐年資產階梯比較（策略4 vs 高現金DCA vs 純SPY）
      const sSpy = results7.p_spy100;
      const s4 = results7.p_s4_drg38;
      const sDca = results7.p_cash_dca_smart;
      drawGroupedPeriodBars(canvas, sSpy.yearly.map((y, idx) => ({
        label: y.rawYear,
        subLabel: '',
        bars: [
          { label: '策略4（雙股雙債）', value: s4.yearly[idx]?.balanceUsd || 0, color: '#94a3b8' },
          { label: '30%現金+DCA加速', value: sDca.yearly[idx]?.balanceUsd || 0, color: '#22d3ee' },
          { label: '全押 SPY', value: y.balanceUsd, color: '#3b82f6' }
        ]
      })), true);
      return;
    }

    if (slideIdx === 4) {
      // Slide 5 (挑戰書上 -38%): SPY vs 0050(USD) 回撤解剖圖 + -38% / -30% / -28% 門檻線！
      const padL = 56, padR = 76, padT = 36, padB = 34;
      const pw = W - padL - padR, ph = H - padT - padB;
      const dates = results7.p_spy100.chartDates;
      const ddSpy = results7.p_spy100.chartDd;
      const dd0050 = results7.p_0050_100.chartDd;
      const n = dates.length;
      const yMin = -48, yMax = 2;
      const xOf = (i) => padL + (i / Math.max(1, n - 1)) * pw;
      const yOf = (v) => padT + ph - ((v - yMin) / (yMax - yMin)) * ph;

      ctx.fillStyle = '#fbbf24'; ctx.font = `bold 12px ${FONT}`; ctx.textAlign = 'left';
      ctx.fillText('2020–2026 回撤解剖：為何 SPY 錯過 -38%，而 0050 跌破？', padL, 20);

      // 水平觸發門檻線（調整垂直間距避免 -28% 與 -30% 貼太近）
      [[-28, '#38bdf8', '-28% 推薦', -3], [-30, '#4ade80', '-30% 改良', 11], [-38, '#f87171', '-38% 書上', 4]].forEach(([lvl, col, lbl, dy]) => {
        ctx.save();
        ctx.strokeStyle = col; ctx.lineWidth = 1.6; ctx.setLineDash([6, 4]);
        ctx.beginPath(); ctx.moveTo(padL, yOf(lvl)); ctx.lineTo(padL + pw, yOf(lvl)); ctx.stroke();
        ctx.fillStyle = col; ctx.font = `bold 11px ${FONT}`; ctx.textAlign = 'left';
        ctx.fillText(lbl, padL + pw + 6, yOf(lvl) + dy);
        ctx.restore();
      });

      // Y 軸
      ctx.fillStyle = '#94a3b8'; ctx.font = `10.5px ${FONT}`; ctx.textAlign = 'right';
      for (const v of [0, -10, -20, -30, -40]) ctx.fillText(`${v}%`, padL - 7, yOf(v) + 4);

      // 曲線
      [[ddSpy, '#60a5fa', 'SPY (2020日內低點-33.7%)'], [dd0050, '#fb7185', '0050 USD (2022跌-43.1%)']].forEach(([arr, col], k) => {
        ctx.save();
        ctx.strokeStyle = col; ctx.lineWidth = 2.6;
        ctx.beginPath();
        arr.forEach((v, i) => { if (i === 0) ctx.moveTo(xOf(i), yOf(v)); else ctx.lineTo(xOf(i), yOf(v)); });
        ctx.stroke();
        ctx.fillStyle = col; ctx.font = `bold 10.5px ${FONT}`; ctx.textAlign = 'left';
        ctx.fillText(k === 0 ? '● SPY 回撤' : '● 0050(USD) 回撤', padL + 10 + k * 120, padT + ph + 24);
        ctx.restore();
      });
      // X 軸年份
      ctx.fillStyle = '#94a3b8'; ctx.font = `10.5px ${FONT}`; ctx.textAlign = 'center';
      for (let i = 0; i < n; i += Math.max(1, Math.floor(n / 6))) ctx.fillText(dates[i].slice(0, 4), xOf(i), padT + ph + 12);
      return;
    }

    if (slideIdx === 5) {
      // Slide 6 (現場互動挑戰): 靜態基底 vs 現場動態攻擊 雙線即時對決
      const padL = 62, padR = 128, padT = 36, padB = 34;
      const pw = W - padL - padR, ph = H - padT - padB;
      const dates = chalLive.chartDates;
      const n = dates.length;
      const maxV = Math.max(...chalLive.chartNav, ...chalStatic.chartNav) * 1.08;
      const minV = Math.min(...chalLive.chartNav, ...chalStatic.chartNav) * 0.9;
      const xOf = (i) => padL + (i / Math.max(1, n - 1)) * pw;
      const yOf = (v) => padT + ph - ((v - minV) / Math.max(1, maxV - minV)) * ph;

      ctx.fillStyle = '#fbbf24'; ctx.font = `bold 12px ${FONT}`; ctx.textAlign = 'left';
      const diff = chalLive.finalUsd - chalStatic.finalUsd;
      ctx.fillText(`現場即時PK：跌-${chalDrop}%（${chalDual ? '雙引擎' : '單看SPY'}）攻${chalTarget === 'pro_rata' ? '原股' : chalTarget}  |  較靜態多賺 ${diff >= 0 ? '+' : ''}${fmtWan(diff)}`, padL, 20);

      ctx.strokeStyle = 'rgba(255,255,255,0.12)'; ctx.fillStyle = '#94a3b8'; ctx.font = `10.5px ${FONT}`; ctx.textAlign = 'right';
      for (let k = 0; k <= 4; k++) {
        const v = minV + ((maxV - minV) * k) / 4;
        ctx.beginPath(); ctx.moveTo(padL, yOf(v)); ctx.lineTo(padL + pw, yOf(v)); ctx.stroke();
        ctx.fillText(fmtWan(v), padL - 7, yOf(v) + 4);
      }
      ctx.textAlign = 'center';
      for (let i = 0; i < n; i += Math.max(1, Math.floor(n / 6))) ctx.fillText(dates[i].slice(0, 4), xOf(i), padT + ph + 18);

      // 靜態虛線
      ctx.save(); ctx.strokeStyle = '#94a3b8'; ctx.lineWidth = 2; ctx.setLineDash([5, 4]);
      ctx.beginPath(); chalStatic.chartNav.forEach((v, i) => { if (i === 0) ctx.moveTo(xOf(i), yOf(v)); else ctx.lineTo(xOf(i), yOf(v)); });
      ctx.stroke(); ctx.restore();
      // 現場攻擊實線
      ctx.save(); ctx.strokeStyle = '#fbbf24'; ctx.lineWidth = 3.5;
      ctx.beginPath(); chalLive.chartNav.forEach((v, i) => { if (i === 0) ctx.moveTo(xOf(i), yOf(v)); else ctx.lineTo(xOf(i), yOf(v)); });
      ctx.stroke(); ctx.restore();

      // 攻擊點
      chalLive.trades.forEach(tr => {
        const idx = dates.findIndex(d => d.slice(0, 7) >= tr.date.slice(0, 7));
        if (idx >= 0) {
          ctx.beginPath(); ctx.arc(xOf(idx), yOf(chalLive.chartNav[idx]), 6, 0, Math.PI * 2);
          ctx.fillStyle = tr.type === 'harvest' ? '#4ade80' : '#f97316'; ctx.fill();
          ctx.strokeStyle = '#0f172a'; ctx.lineWidth = 1.5; ctx.stroke();
        }
      });

      // 右端文字
      ctx.font = `bold 11.5px ${FONT}`; ctx.textAlign = 'left';
      ctx.fillStyle = '#fbbf24'; ctx.fillText(`⚡攻擊 ${fmtWan(chalLive.finalUsd)}`, padL + pw + 8, yOf(chalLive.finalUsd) + 4);
      ctx.fillStyle = '#cbd5e1'; ctx.fillText(`靜態 ${fmtWan(chalStatic.finalUsd)}`, padL + pw + 8, yOf(chalStatic.finalUsd) + 18);
      return;
    }

    if (slideIdx === 6) {
      // Slide 7 (問題 C): 王牌跑分大比拚橫向長條圖
      const items = [
        results7.p_spy100,
        results7.p_s4_drg38,
        results7.p_s4_dual30,
        results7.p_gold_king,
        results7.p_mom_qqq_attack
      ].filter(Boolean);
      const padL = 152, padR = 128, padT = 34, padB = 18;
      const pw = Math.max(80, W - padL - padR);
      const stepH = (H - padT - padB) / items.length;
      const maxF = Math.max(...items.map(i => i.finalUsd)) * 1.05;
      ctx.fillStyle = '#fbbf24'; ctx.font = `bold 12px ${FONT}`; ctx.textAlign = 'left';
      ctx.fillText('第七組期末實拿美金 ＆ 戰鬥評分比較（100 萬美金起）', 18, 20);
      items.sort((a, b) => b.finalUsd - a.finalUsd).forEach((it, idx) => {
        const y = padT + idx * stepH + 6;
        const bh = Math.min(26, stepH - 12);
        const bw = (it.finalUsd / maxF) * pw;
        ctx.fillStyle = '#f8fafc'; ctx.font = `bold 11.5px ${FONT}`; ctx.textAlign = 'right';
        ctx.fillText(it.shortName, padL - 10, y + bh * 0.72);
        ctx.fillStyle = 'rgba(255,255,255,0.1)'; roundRect(ctx, padL, y, pw, bh, 5); ctx.fill();
        ctx.fillStyle = it.color; roundRect(ctx, padL, y, bw, bh, 5); ctx.fill();
        ctx.fillStyle = '#fde68a'; ctx.textAlign = 'left';
        ctx.fillText(`${fmtWan(it.finalUsd)} · ${it.score}分`, padL + bw + 8, y + bh * 0.72);
      });
      return;
    }

    // Slide 8: 四大組別橫掃分組長條圖
    if (groupSweep && groupSweep.length) {
      drawGroupedPeriodBars(canvas, groupSweep, true);
    }
  }

  global.Course102Charts = {
    drawTimeSeries,
    drawScatter,
    drawScoreRaceChart,
    drawGroupedPeriodBars,
    drawAssetYearRaceChart,
    drawAsset27YrGrowthChart,
    drawAssetSchoolScatter,
    drawPptSlideChart
  };
})(typeof window !== 'undefined' ? window : globalThis);
