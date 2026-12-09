(function (root) {
  'use strict';

  const VlxUI = {
    selectedDay: 1,
    teamFilter: 'all',
    dirtyDay: false,
    draftDayMap: {},
    lastPlan: null,
  };

  function $(id) {
    return document.getElementById(id);
  }

  function esc(s) {
    return String(s ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  function clone(v) {
    return JSON.parse(JSON.stringify(v));
  }

  function getCtx() {
    return root.__KhoanCongCtx || null;
  }

  function ensureDraftForDay(state, day) {
    const dKey = String(day);
    const saved = (state && state.vlxAttendance && state.vlxAttendance[dKey]) || {};
    VlxUI.draftDayMap = clone(saved);
    VlxUI.dirtyDay = false;
  }

  function setDirty(flag) {
    VlxUI.dirtyDay = Boolean(flag);
    const badge = $('vlxDirtyBadge');
    if (badge) {
      badge.textContent = VlxUI.dirtyDay ? 'Chưa lưu (bấm Lưu ngày)' : 'Đã lưu đồng bộ';
      badge.className = VlxUI.dirtyDay ? 'tag-warn' : 'tag-ok';
    }
  }

  function getFilteredWorkers(state) {
    const workers = ((state && state.vlxSettings && state.vlxSettings.workers) || []).filter((w) => w.active !== false);
    if (VlxUI.teamFilter === 'all') return workers;
    return workers.filter((w) => w.team === VlxUI.teamFilter);
  }

  function renderVlxOutdatedBanner(state) {
    const el = $('vlxOutdatedBanner');
    if (!el) return;
    if (state && state.vlxRemoteOutdated) {
      el.innerHTML = '<strong>Lưu ý đồng bộ Google Sheets:</strong> Google Apps Script hiện tại chưa cập nhật bản hỗ trợ VLXD. Dữ liệu VLXD vẫn đang được lưu an toàn trên trình duyệt máy này; Kế toán mở tab <strong>Cài đặt → Copy Code.gs</strong> dán lại vào Apps Script (Deploy phiên bản mới) để đồng bộ đa thiết bị.';
      el.classList.remove('hidden');
    } else {
      el.classList.add('hidden');
    }
  }

  function renderVlxLocationDatalist(state) {
    const dl = $('vlxAliasDatalist');
    if (!dl) return;
    const master = root.VlxMasterData || { misaLocations: [] };
    const aliases = ((state && state.vlxSettings && state.vlxSettings.aliases) || []).map((a) => a.alias);
    const combined = [...new Set([...aliases, ...(master.misaLocations || [])])];
    dl.innerHTML = combined.map((x) => `<option value="${esc(x)}"></option>`).join('');
  }

  function renderVlxDayStrip(state) {
    const strip = $('vlxDayStrip');
    if (!strip || !state) return;
    const daysInMonth = state.calc.daysInMonth;
    const totalActive = ((state.vlxSettings && state.vlxSettings.workers) || []).filter((w) => w.active !== false).length;
    const att = state.vlxAttendance || {};
    let html = '';
    for (let d = 1; d <= daysInMonth; d++) {
      const recMap = att[String(d)] || {};
      const filled = Object.values(recMap).filter((r) => r && r.status && r.status !== '').length;
      const cls = [
        'day-btn',
        d === VlxUI.selectedDay ? 'active' : '',
        filled > 0 ? 'has-data' : '',
      ].filter(Boolean).join(' ');
      html += `<button type="button" class="${cls}" data-vlx-day="${d}">
        <span class="d-num">${d}</span>
        <span class="d-sub">${filled > 0 ? `${filled}/${totalActive}` : '—'}</span>
      </button>`;
    }
    strip.innerHTML = html;
    if ($('vlxDayLabel')) $('vlxDayLabel').textContent = `Ngày ${pad2(VlxUI.selectedDay)}/${pad2(state.month)}/${state.year}`;
    if ($('vlxBtnSaveDayNum')) $('vlxBtnSaveDayNum').textContent = String(VlxUI.selectedDay);
  }

  function renderVlxDailyTable(state) {
    const wrap = $('vlxDailyWrap');
    if (!wrap || !state) return;
    const Engine = root.VlxTimeEngine;
    const workers = getFilteredWorkers(state);
    const misaMap = (state.vlxMisaCache && state.vlxMisaCache.byEmpDay) || {};
    const dKey = String(VlxUI.selectedDay);

    if (workers.length === 0) {
      wrap.innerHTML = '<p class="hint">Chưa có nhân sự nào trong nhóm này.</p>';
      return;
    }

    let html = `<table class="vlx-table">
      <thead>
        <tr>
          <th style="width:36px">STT</th>
          <th style="min-width:170px">Nhân sự / Đội</th>
          <th style="min-width:185px">Chấm công ngày</th>
          <th style="min-width:255px">Tăng ca (Sáng · Trưa · Chiều)</th>
          <th style="min-width:240px">Công việc / Địa điểm MISA</th>
          <th style="min-width:140px">Giờ MISA hiện có</th>
        </tr>
      </thead>
      <tbody>`;

    workers.forEach((w, idx) => {
      const rec = VlxUI.draftDayMap[w.empCode] || {};
      const st = rec.status || '';
      const locRes = Engine.resolveLocation(rec, state.vlxSettings);
      let locBadge = '<span class="vlx-loc-pill blank">Mặc định (Trống)</span>';
      if (locRes.status === 'ok' || locRes.status === 'alias_ok') {
        locBadge = `<span class="vlx-loc-pill ok" title="Tên chuẩn trên MISA">✓ ${esc(locRes.resolved)}</span>`;
      } else if (locRes.status === 'needs_mapping' || locRes.status === 'unmapped') {
        locBadge = `<span class="vlx-loc-pill warn">⚠ Chưa map: "${esc(locRes.raw)}"</span>`;
      }

      const misaList = (misaMap[w.empCode] && misaMap[w.empCode][dKey]) || [];
      const misaHtml = misaList.length
        ? misaList.map((p) => `<span class="vlx-misa-time" title="${esc(p.location || 'Không rõ địa điểm')}">${esc(p.time)}${p.location ? ` · ${esc(p.location.slice(0, 14))}` : ''}</span>`).join(' ')
        : '<span class="hint">Chưa có giờ MISA</span>';

      const pill = (val, label, clsExtra = '') =>
        `<button type="button" class="vlx-st-btn ${st === val ? 'active ' + clsExtra : ''}" data-vlx-st="${val}" data-emp="${esc(w.empCode)}">${label}</button>`;

      html += `<tr data-emp-row="${esc(w.empCode)}">
        <td class="num">${idx + 1}</td>
        <td>
          <div class="vlx-emp-name">${esc(w.name)}</div>
          <div class="vlx-emp-meta"><code>${esc(w.empCode)}</code> · ${esc(w.teamLabel)}${w.defaultShiftLoc ? ` · <span title="Địa điểm phân ca cứng trên MISA">[${esc(w.defaultShiftLoc)}]</span>` : ''}</div>
        </td>
        <td>
          <div class="vlx-st-group">
            ${pill('X', 'X · Đủ', 'st-x')}
            ${pill('S', 'S', 'st-half')}
            ${pill('C', 'C', 'st-half')}
            ${pill('0', '0 · Nghỉ', 'st-off')}
            ${pill('AT', 'AT', 'st-at')}
          </div>
          ${st === 'AT' ? `
            <div class="vlx-at-times">
              <input type="text" class="input input-xs vlx-in-customIn" data-emp="${esc(w.empCode)}" placeholder="Vào (vd 07:00)" value="${esc(rec.customIn || '')}" />
              <input type="text" class="input input-xs vlx-in-customOut" data-emp="${esc(w.empCode)}" placeholder="Ra (vd 11:30)" value="${esc(rec.customOut || '')}" />
            </div>` : ''}
        </td>
        <td>
          <div class="vlx-ot-grid">
            <input type="text" class="input input-xs vlx-in-otM" data-emp="${esc(w.empCode)}" placeholder="Sáng (05:30-07:00)" value="${esc(rec.otMorning || '')}" />
            <input type="text" class="input input-xs vlx-in-otN" data-emp="${esc(w.empCode)}" placeholder="Trưa (11:30-13:00)" value="${esc(rec.otNoon || '')}" />
            <input type="text" class="input input-xs vlx-in-otA" data-emp="${esc(w.empCode)}" placeholder="Chiều (16:30-18:00)" value="${esc(rec.otAfternoon || '')}" />
            <button type="button" class="btn btn-outline btn-xs" data-vlx-ot-pick="${esc(w.empCode)}" title="Chọn nhanh khung tăng ca">⚡ Chọn OT</button>
          </div>
        </td>
        <td>
          <div class="vlx-loc-cell">
            <div class="vlx-loc-row">
              <input type="text" list="vlxAliasDatalist" class="input input-xs vlx-in-work" data-emp="${esc(w.empCode)}" placeholder="Ghi chú giấy / tên công trình..." value="${esc(rec.workText || '')}" />
              <button type="button" class="btn btn-outline btn-xs" data-vlx-loc-pick="${esc(w.empCode)}" title="Chọn từ 277 địa điểm MISA">📍 Chọn</button>
            </div>
            <div class="vlx-loc-badge-row">${locBadge}</div>
          </div>
        </td>
        <td>${misaHtml}</td>
      </tr>`;
    });

    html += '</tbody></table>';
    wrap.innerHTML = html;

    // Summary counters
    const allWorkers = ((state.vlxSettings && state.vlxSettings.workers) || []).filter((w) => w.active !== false);
    let cntX = 0, cntHalf = 0, cntOff = 0, cntOt = 0;
    allWorkers.forEach((w) => {
      const r = VlxUI.draftDayMap[w.empCode];
      if (!r) return;
      if (r.status === 'X') cntX++;
      else if (r.status === 'S' || r.status === 'C') cntHalf++;
      else if (r.status === '0') cntOff++;
      if (r.otMorning || r.otNoon || r.otAfternoon) cntOt++;
    });
    if ($('vlxDayStatsBadge')) {
      $('vlxDayStatsBadge').textContent = `Đủ công: ${cntX} · Nửa ngày: ${cntHalf} · Nghỉ: ${cntOff} · Có OT: ${cntOt} / ${allWorkers.length} NV`;
    }
  }

  function renderVlxExportTab(state) {
    const ctx = getCtx();
    if (!state || !ctx || !ctx.isAccountant()) return;
    const Engine = root.VlxTimeEngine;

    // MISA cache status
    if ($('vlxMisaFileStatus')) {
      if (state.vlxMisaCache) {
        $('vlxMisaFileStatus').textContent = `Đã nạp: ${state.vlxMisaCache.filename} (${state.vlxMisaCache.rowCount} bản ghi / ${state.vlxMisaCache.empCount} NV)`;
      } else {
        $('vlxMisaFileStatus').textContent = 'Chưa nạp file Xuất khẩu MISA (tùy chọn — dùng để bù thông minh)';
      }
    }

    // Export options sync
    const daysInMonth = state.calc.daysInMonth;
    if ($('vlxExpFromDay') && !$('vlxExpFromDay').dataset.init) {
      $('vlxExpFromDay').max = daysInMonth;
      $('vlxExpToDay').max = daysInMonth;
      $('vlxExpFromDay').value = 1;
      $('vlxExpToDay').value = daysInMonth;
      $('vlxExpFromDay').dataset.init = '1';
    }
    if ($('vlxOtModeSelect')) {
      $('vlxOtModeSelect').value = (state.vlxSettings && state.vlxSettings.shiftRules && state.vlxSettings.shiftRules.otMode) || 'combine_after_1630';
    }

    const fromD = Math.max(1, Number(($('vlxExpFromDay') && $('vlxExpFromDay').value) || 1));
    const toD = Math.min(daysInMonth, Number(($('vlxExpToDay') && $('vlxExpToDay').value) || daysInMonth));
    const selDays = [];
    for (let d = Math.min(fromD, toD); d <= Math.max(fromD, toD); d++) selDays.push(d);

    const expMode = ($('vlxExpModeSelect') && $('vlxExpModeSelect').value) || 'smart_merge';
    const teamSel = ($('vlxExpTeamSelect') && $('vlxExpTeamSelect').value) || 'all';
    const allowBlank = Boolean($('vlxChkAllowUnmapped') && $('vlxChkAllowUnmapped').checked);

    const plan = Engine.buildMisaExportPlan({
      year: state.year,
      month: state.month,
      vlxSettings: state.vlxSettings,
      vlxAttendance: state.vlxAttendance,
      vlxMisaCache: state.vlxMisaCache,
      mode: expMode,
      selectedDays: selDays,
      selectedTeams: teamSel === 'all' ? null : [teamSel],
      allowUnmappedBlank: allowBlank,
    });
    VlxUI.lastPlan = plan;

    if ($('vlxExportSummaryGrid')) {
      $('vlxExportSummaryGrid').innerHTML = `
        <div class="stat-card"><div class="stat-title">Mốc giờ xuất File 2</div><div class="stat-value">${plan.stats.totalPunches} dòng</div><div class="stat-desc">${plan.stats.workersCount} NV · ${plan.stats.daysCount} ngày</div></div>
        <div class="stat-card"><div class="stat-title">Đổi phân ca File 1</div><div class="stat-value">${plan.stats.shiftChangeCount} ca</div><div class="stat-desc">${plan.stats.shiftChangeCount ? 'Cần tải kèm File 1' : 'Không lệch phân ca cứng'}</div></div>
        <div class="stat-card"><div class="stat-title">Cảnh báo cần xử lý</div><div class="stat-value" style="color:${plan.warnings.length ? '#dc2626' : '#166534'}">${plan.warnings.length}</div><div class="stat-desc">${plan.locationConflicts.length} xung đột địa điểm GPS</div></div>
        <div class="stat-card"><div class="stat-title">Tổng ca có Tăng ca</div><div class="stat-value">${plan.otSummaryRows.length} ca</div><div class="stat-desc">Chế độ: ${plan.otMode === 'combine_after_1630' ? 'Nối sau 16:30' : 'Giữ giờ bấm thật'}</div></div>
      `;
    }

    if ($('btnVlxExportShift')) {
      $('btnVlxExportShift').disabled = plan.shiftChanges.length === 0;
    }

    // Warnings & Conflicts
    if ($('vlxExportWarningsWrap')) {
      let wHtml = '';
      if (plan.warnings.length > 0) {
        wHtml += `<div class="alert-err" style="margin-bottom:10px">
          <strong>Cảnh báo chưa hợp lệ (${plan.warnings.length} mục — tạm bỏ qua khi xuất nếu chưa xử lý):</strong>
          <ul style="margin:6px 0 0 18px;padding:0">
            ${plan.warnings.slice(0, 20).map((w) => `<li>Ngày ${pad2(w.day)} · <strong>${esc(w.empName)}</strong> (${esc(w.empCode)}): ${esc(w.message)} ${w.raw ? `<button type="button" class="btn btn-outline btn-xs" data-vlx-quick-map="${esc(w.raw)}">Map "${esc(w.raw)}" ngay</button>` : ''}</li>`).join('')}
          </ul>
        </div>`;
      }
      if (plan.locationConflicts.length > 0) {
        wHtml += `<div class="alert-warn" style="margin-bottom:10px">
          <strong>Phát hiện ${plan.locationConflicts.length} ngày đã chấm GPS trên MISA khác địa điểm trên giấy:</strong>
          <span class="hint"> (MISA khóa cứng địa điểm GPS cũ — nên xóa dòng GPS cũ trên <code>/timekeeper</code> trước khi nạp file bù hoặc giữ trống địa điểm)</span>
          <ul style="margin:6px 0 0 18px;padding:0">
            ${plan.locationConflicts.slice(0, 15).map((c) => `<li>Ngày ${pad2(c.day)} · <strong>${esc(c.empName)}</strong>: MISA đang gắn <code>${esc(c.misaLocations.join(', '))}</code> ≠ Giấy <code>${esc(c.targetLocation)}</code></li>`).join('')}
          </ul>
        </div>`;
      }
      $('vlxExportWarningsWrap').innerHTML = wHtml;
    }

    // Preview table
    if ($('vlxExportPreviewWrap')) {
      if (plan.punchRows.length === 0) {
        $('vlxExportPreviewWrap').innerHTML = '<p class="hint">Chưa có dòng chấm công nào để xuất theo bộ lọc hiện tại.</p>';
      } else {
        const slice = plan.punchRows.slice(0, 80);
        $('vlxExportPreviewWrap').innerHTML = `<table class="excel-table">
          <thead><tr><th>STT</th><th>Mã NV</th><th>Họ và tên</th><th>Ngày</th><th>Giờ</th><th>Địa điểm làm việc</th></tr></thead>
          <tbody>
            ${slice.map((r, i) => `<tr>
              <td class="num">${i + 1}</td>
              <td><code>${esc(r.empCode)}</code></td>
              <td>${esc(r.empName)}</td>
              <td class="num">${pad2(r.day)}/${pad2(r.month)}/${r.year}</td>
              <td class="num"><strong>${esc(r.timeStr)}</strong></td>
              <td>${r.location ? esc(r.location) : '<span class="hint">(Để trống)</span>'}</td>
            </tr>`).join('')}
          </tbody>
        </table>${plan.punchRows.length > 80 ? `<p class="hint">Đang hiển thị 80/${plan.punchRows.length} dòng đầu tiên.</p>` : ''}`;
      }
    }

    // Alias mapping editor
    renderVlxAliasesEditor(state);
  }

  function renderVlxAliasesEditor(state) {
    const wrap = $('vlxAliasesWrap');
    if (!wrap || !state) return;
    const aliases = (state.vlxSettings && state.vlxSettings.aliases) || [];
    const locs = (root.VlxMasterData && root.VlxMasterData.misaLocations) || [];
    const dlId = 'vlxMisa277List';
    if (!$(dlId)) {
      const dl = document.createElement('datalist');
      dl.id = dlId;
      dl.innerHTML = locs.map((l) => `<option value="${esc(l)}"></option>`).join('');
      document.body.appendChild(dl);
    }

    wrap.innerHTML = `<table class="excel-table">
      <thead><tr><th style="width:180px">Mã viết tắt / Ghi chú giấy</th><th>Tên Địa điểm chuẩn MISA (277 mục)</th><th style="width:180px">Ghi chú</th><th style="width:70px">Xóa</th></tr></thead>
      <tbody>
        ${aliases.map((a, idx) => `<tr>
          <td><input type="text" class="input input-xs vlx-al-key" data-al-idx="${idx}" value="${esc(a.alias)}" /></td>
          <td><input type="text" list="${dlId}" class="input input-xs vlx-al-loc" data-al-idx="${idx}" placeholder="Chọn trong 277 địa điểm MISA..." value="${esc(a.misaLocation || '')}" /></td>
          <td><input type="text" class="input input-xs vlx-al-note" data-al-idx="${idx}" value="${esc(a.note || '')}" /></td>
          <td class="num"><button type="button" class="btn btn-outline btn-xs" data-vlx-del-alias="${idx}">Xóa</button></td>
        </tr>`).join('')}
      </tbody>
    </table>`;
  }

  function openOtPickerModal(empCode) {
    const ctx = getCtx();
    const rec = VlxUI.draftDayMap[empCode] || {};
    const worker = ((ctx.getState().vlxSettings && ctx.getState().vlxSettings.workers) || []).find((w) => w.empCode === empCode);
    const title = `Chọn nhanh Tăng ca — ${worker ? worker.name : empCode} (Ngày ${VlxUI.selectedDay})`;
    const presets = {
      otMorning: ['04:30-07:00', '05:00-07:00', '05:30-07:00', '06:00-07:00', '06:30-07:00'],
      otNoon: ['11:30-13:00', '11:30-12:15', '12:00-13:00'],
      otAfternoon: ['16:30-17:30', '16:30-18:00', '16:30-18:30', '16:30-19:00', '16:30-19:10', '16:30-20:00'],
    };

    const bodyHtml = `
      <div class="field">
        <label>Tăng ca Sáng (trước 07:00)</label>
        <div class="quick-notes" style="margin-bottom:6px">
          ${presets.otMorning.map((p) => `<button type="button" class="pill" data-set-ot="otMorning" data-val="${p}">${p}</button>`).join('')}
          <button type="button" class="pill" data-set-ot="otMorning" data-val="">Xóa</button>
        </div>
        <input type="text" id="mdlOtM" class="input" value="${esc(rec.otMorning || '')}" placeholder="Vd: 05:30-07:00" />
      </div>
      <div class="field">
        <label>Tăng ca Trưa (11:30 – 13:00)</label>
        <div class="quick-notes" style="margin-bottom:6px">
          ${presets.otNoon.map((p) => `<button type="button" class="pill" data-set-ot="otNoon" data-val="${p}">${p}</button>`).join('')}
          <button type="button" class="pill" data-set-ot="otNoon" data-val="">Xóa</button>
        </div>
        <input type="text" id="mdlOtN" class="input" value="${esc(rec.otNoon || '')}" placeholder="Vd: 11:30-13:00" />
      </div>
      <div class="field">
        <label>Tăng ca Chiều (sau 16:30)</label>
        <div class="quick-notes" style="margin-bottom:6px">
          ${presets.otAfternoon.map((p) => `<button type="button" class="pill" data-set-ot="otAfternoon" data-val="${p}">${p}</button>`).join('')}
          <button type="button" class="pill" data-set-ot="otAfternoon" data-val="">Xóa</button>
        </div>
        <input type="text" id="mdlOtA" class="input" value="${esc(rec.otAfternoon || '')}" placeholder="Vd: 16:30-18:30" />
      </div>
      <button type="button" class="btn btn-primary btn-block" id="btnMdlApplyOt">Áp dụng giờ tăng ca</button>
    `;

    ctx.openCustomModal(title, bodyHtml, () => {
      document.querySelectorAll('[data-set-ot]').forEach((b) => {
        b.addEventListener('click', () => {
          const t = b.dataset.setOt;
          const v = b.dataset.val;
          if (t === 'otMorning') $('mdlOtM').value = v;
          if (t === 'otNoon') $('mdlOtN').value = v;
          if (t === 'otAfternoon') $('mdlOtA').value = v;
        });
      });
      $('btnMdlApplyOt').addEventListener('click', () => {
        if (!VlxUI.draftDayMap[empCode]) VlxUI.draftDayMap[empCode] = { status: 'X' };
        VlxUI.draftDayMap[empCode].otMorning = $('mdlOtM').value.trim();
        VlxUI.draftDayMap[empCode].otNoon = $('mdlOtN').value.trim();
        VlxUI.draftDayMap[empCode].otAfternoon = $('mdlOtA').value.trim();
        if (!VlxUI.draftDayMap[empCode].status) VlxUI.draftDayMap[empCode].status = 'X';
        setDirty(true);
        ctx.closeModal();
        renderVlxDailyTable(ctx.getState());
      });
    });
  }

  function openLocationPickerModal(empCode, presetAlias = null) {
    const ctx = getCtx();
    const state = ctx.getState();
    const locs = (root.VlxMasterData && root.VlxMasterData.misaLocations) || [];
    const rec = empCode ? (VlxUI.draftDayMap[empCode] || {}) : {};
    const worker = empCode ? ((state.vlxSettings && state.vlxSettings.workers) || []).find((w) => w.empCode === empCode) : null;
    const rawCode = presetAlias !== null ? presetAlias : (rec.workText || '');

    const title = presetAlias !== null
      ? `Map mã "${presetAlias}" sang Địa điểm chuẩn MISA`
      : `Chọn Địa điểm MISA — ${worker ? worker.name : ''}`;

    const bodyHtml = `
      <div class="field">
        <label>Tìm nhanh trong 277 Địa điểm MISA</label>
        <input type="text" id="mdlLocSearch" class="input" placeholder="Gõ từ khóa (vd: Xưởng, Hải Đội, xe đào, Bê tông, Phước An...)" value="${esc(rec.misaLocation || '')}" />
      </div>
      <div class="field">
        <select id="mdlLocSelect" class="input select-pipe" size="8">
          <option value="">-- Để trống địa điểm (theo phân ca mở) --</option>
          ${locs.map((l) => `<option value="${esc(l)}" ${rec.misaLocation === l ? 'selected' : ''}>${esc(l)}</option>`).join('')}
        </select>
      </div>
      ${rawCode ? `
        <div class="field">
          <label class="chk-inline">
            <input type="checkbox" id="mdlSaveAliasChk" checked />
            Lưu quy tắc vào Từ điển: <code>${esc(rawCode)}</code> → Địa điểm đang chọn (tự dùng cho các ngày sau)
          </label>
        </div>` : ''}
      <button type="button" class="btn btn-primary btn-block" id="btnMdlApplyLoc">Xác nhận Địa điểm</button>
    `;

    ctx.openCustomModal(title, bodyHtml, () => {
      const filterOpts = () => {
        const q = $('mdlLocSearch').value.trim().toLowerCase();
        const filtered = q ? locs.filter((l) => l.toLowerCase().includes(q)) : locs;
        $('mdlLocSelect').innerHTML = `<option value="">-- Để trống địa điểm (theo phân ca mở) --</option>` +
          filtered.map((l) => `<option value="${esc(l)}">${esc(l)}</option>`).join('');
      };
      $('mdlLocSearch').addEventListener('input', filterOpts);
      $('mdlLocSelect').addEventListener('dblclick', () => $('btnMdlApplyLoc').click());
      $('btnMdlApplyLoc').addEventListener('click', async () => {
        const chosen = $('mdlLocSelect').value;
        if (empCode) {
          if (!VlxUI.draftDayMap[empCode]) VlxUI.draftDayMap[empCode] = { status: 'X' };
          VlxUI.draftDayMap[empCode].misaLocation = chosen;
          if (!VlxUI.draftDayMap[empCode].workText && chosen) VlxUI.draftDayMap[empCode].workText = chosen;
          setDirty(true);
        }
        const chk = $('mdlSaveAliasChk');
        if (rawCode && chk && chk.checked && chosen) {
          const nextSettings = clone(state.vlxSettings);
          const idx = nextSettings.aliases.findIndex((a) => a.alias.trim().toLowerCase() === rawCode.trim().toLowerCase());
          if (idx >= 0) nextSettings.aliases[idx].misaLocation = chosen;
          else nextSettings.aliases.push({ alias: rawCode.trim(), misaLocation: chosen, note: 'Tự lưu từ chọn nhanh' });
          const nextState = await root.KhoanCongStorage.saveVlxSettings({
            monthKey: ctx.currentMonthKey(),
            vlxSettings: nextSettings,
            currentState: state,
          });
          ctx.setState(nextState);
        }
        ctx.closeModal();
        ctx.renderAll();
      });
    });
  }

  function openExtraWorkersModal() {
    const ctx = getCtx();
    const state = ctx.getState();
    const curWorkers = (state.vlxSettings && state.vlxSettings.workers) || [];
    const curByCode = new Map(curWorkers.map((w) => [w.empCode, w]));
    const pool = (root.VlxMasterData && root.VlxMasterData.extraWorkersPool) || [];

    const bodyHtml = `
      <p class="hint">33 nhân sự thuộc 3 đội trên bảng giấy đã bật sẵn. Bạn có thể tìm và bật thêm nhân sự từ danh sách 101 NV Nhà máy VLXD:</p>
      <div class="field">
        <input type="text" id="mdlPoolSearch" class="input" placeholder="Tìm theo tên hoặc mã NV (vd: NT202...)..." />
      </div>
      <div id="mdlPoolList" style="max-height:320px;overflow:auto;border:1px solid var(--border-color);border-radius:8px;padding:8px">
        ${pool.map((p) => {
          const existing = curByCode.get(p.empCode);
          const checked = existing ? existing.active !== false : false;
          return `<label class="chk-inline" style="display:flex;justify-content:flex-start;padding:4px 6px;border-bottom:1px solid #f1f5f9" data-pool-txt="${esc((p.name + ' ' + p.empCode + ' ' + p.role).toLowerCase())}">
            <input type="checkbox" class="vlx-pool-chk" data-code="${esc(p.empCode)}" ${checked ? 'checked' : ''} />
            <span><strong>${esc(p.name)}</strong> (<code>${esc(p.empCode)}</code>) · <span class="hint">${esc(p.role)}</span></span>
          </label>`;
        }).join('')}
      </div>
      <button type="button" class="btn btn-primary btn-block" id="btnMdlSavePool" style="margin-top:10px">Lưu danh sách nhân sự VLXD</button>
    `;

    ctx.openCustomModal('Mở rộng danh sách nhân sự Nhà máy VLXD', bodyHtml, () => {
      $('mdlPoolSearch').addEventListener('input', () => {
        const q = $('mdlPoolSearch').value.trim().toLowerCase();
        document.querySelectorAll('#mdlPoolList [data-pool-txt]').forEach((row) => {
          row.style.display = !q || row.dataset.poolTxt.includes(q) ? 'flex' : 'none';
        });
      });
      $('btnMdlSavePool').addEventListener('click', async () => {
        const nextSettings = clone(state.vlxSettings);
        const byCode = new Map(nextSettings.workers.map((w) => [w.empCode, w]));
        document.querySelectorAll('.vlx-pool-chk').forEach((chk) => {
          const code = chk.dataset.code;
          const poolItem = pool.find((x) => x.empCode === code);
          if (!poolItem) return;
          if (chk.checked) {
            if (byCode.has(code)) byCode.get(code).active = true;
            else nextSettings.workers.push({ ...clone(poolItem), active: true });
          } else if (byCode.has(code)) {
            byCode.get(code).active = false;
          }
        });
        const nextState = await root.KhoanCongStorage.saveVlxSettings({
          monthKey: ctx.currentMonthKey(),
          vlxSettings: nextSettings,
          currentState: state,
        });
        ctx.setState(nextState);
        ctx.closeModal();
        ctx.renderAll();
        ctx.toast('Đã cập nhật danh sách nhân sự VLXD.');
      });
    });
  }

  function downloadBinary(bytes, filename, mime) {
    const blob = new Blob([bytes], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  function bindEvents() {
    if (VlxUI.__bound) return;
    VlxUI.__bound = true;

    const ctx = getCtx();
    if (!ctx) return;

    $('vlxDayStrip').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-vlx-day]');
      if (!btn) return;
      VlxUI.selectedDay = Number(btn.dataset.vlxDay);
      ensureDraftForDay(ctx.getState(), VlxUI.selectedDay);
      renderVlxDayStrip(ctx.getState());
      renderVlxDailyTable(ctx.getState());
      setDirty(false);
    });

    $('vlxTeamFilters').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-vlx-team]');
      if (!btn) return;
      VlxUI.teamFilter = btn.dataset.vlxTeam;
      document.querySelectorAll('#vlxTeamFilters [data-vlx-team]').forEach((b) => b.classList.toggle('active', b === btn));
      renderVlxDailyTable(ctx.getState());
    });

    $('vlxDailyWrap').addEventListener('click', (e) => {
      const stBtn = e.target.closest('[data-vlx-st]');
      if (stBtn) {
        const emp = stBtn.dataset.emp;
        const val = stBtn.dataset.vlxSt;
        if (!VlxUI.draftDayMap[emp]) VlxUI.draftDayMap[emp] = {};
        VlxUI.draftDayMap[emp].status = VlxUI.draftDayMap[emp].status === val ? '' : val;
        setDirty(true);
        renderVlxDailyTable(ctx.getState());
        return;
      }
      const otBtn = e.target.closest('[data-vlx-ot-pick]');
      if (otBtn) {
        openOtPickerModal(otBtn.dataset.vlxOtPick);
        return;
      }
      const locBtn = e.target.closest('[data-vlx-loc-pick]');
      if (locBtn) {
        openLocationPickerModal(locBtn.dataset.vlxLocPick, null);
      }
    });

    $('vlxDailyWrap').addEventListener('input', (e) => {
      const inp = e.target;
      const emp = inp.dataset && inp.dataset.emp;
      if (!emp) return;
      if (!VlxUI.draftDayMap[emp]) VlxUI.draftDayMap[emp] = {};
      if (inp.classList.contains('vlx-in-otM')) VlxUI.draftDayMap[emp].otMorning = inp.value;
      else if (inp.classList.contains('vlx-in-otN')) VlxUI.draftDayMap[emp].otNoon = inp.value;
      else if (inp.classList.contains('vlx-in-otA')) VlxUI.draftDayMap[emp].otAfternoon = inp.value;
      else if (inp.classList.contains('vlx-in-customIn')) VlxUI.draftDayMap[emp].customIn = inp.value;
      else if (inp.classList.contains('vlx-in-customOut')) VlxUI.draftDayMap[emp].customOut = inp.value;
      else if (inp.classList.contains('vlx-in-work')) {
        VlxUI.draftDayMap[emp].workText = inp.value;
        VlxUI.draftDayMap[emp].misaLocation = ''; // re-evaluate via alias or exact match
      }
      setDirty(true);
    });

    $('vlxDailyWrap').addEventListener('change', (e) => {
      if (e.target.classList.contains('vlx-in-work')) {
        renderVlxDailyTable(ctx.getState());
      }
    });

    $('btnVlxMarkAllX').addEventListener('click', () => {
      const workers = getFilteredWorkers(ctx.getState());
      workers.forEach((w) => {
        if (!VlxUI.draftDayMap[w.empCode]) VlxUI.draftDayMap[w.empCode] = {};
        VlxUI.draftDayMap[w.empCode].status = 'X';
      });
      setDirty(true);
      renderVlxDailyTable(ctx.getState());
      ctx.toast(`Đã đánh X cho ${workers.length} nhân sự đang lọc (bấm Lưu ngày để ghi nhận).`);
    });

    $('btnVlxCopyPrevDay').addEventListener('click', () => {
      if (VlxUI.selectedDay <= 1) return ctx.toast('Ngày 1 không có ngày trước đó để chép.', true);
      const state = ctx.getState();
      const prevMap = (state.vlxAttendance && state.vlxAttendance[String(VlxUI.selectedDay - 1)]) || {};
      const workers = getFilteredWorkers(state);
      let copied = 0;
      workers.forEach((w) => {
        if (prevMap[w.empCode]) {
          VlxUI.draftDayMap[w.empCode] = clone(prevMap[w.empCode]);
          copied++;
        }
      });
      if (copied === 0) return ctx.toast(`Ngày ${VlxUI.selectedDay - 1} chưa có dữ liệu.`, true);
      setDirty(true);
      renderVlxDailyTable(state);
      ctx.toast(`Đã chép dữ liệu ngày ${VlxUI.selectedDay - 1} cho ${copied} nhân sự.`);
    });

    $('btnVlxSyncKhoanCong').addEventListener('click', async () => {
      try {
        const state = ctx.getState();
        const Engine = root.VlxTimeEngine;
        const syncedDays = Engine.extractKhoanCongAttendance({
          year: state.year,
          month: state.month,
          entries: state.entries,
          khoanWorkers: state.workers,
          vlxWorkers: state.vlxSettings.workers,
        });
        const dayKeys = Object.keys(syncedDays);
        if (dayKeys.length === 0) {
          return ctx.toast(`Tháng ${state.month}/${state.year} chưa có dữ liệu Khoán Cống để đồng bộ.`, true);
        }
        // Merge without overwriting existing OT / explicit custom notes
        const mergedDays = {};
        dayKeys.forEach((dk) => {
          const curDay = clone((state.vlxAttendance && state.vlxAttendance[dk]) || {});
          Object.entries(syncedDays[dk]).forEach(([code, syncRec]) => {
            const old = curDay[code] || {};
            curDay[code] = {
              ...old,
              status: syncRec.status,
              workText: old.workText || syncRec.workText,
              misaLocation: old.misaLocation || syncRec.misaLocation,
              source: 'khoan_sync',
            };
          });
          mergedDays[dk] = curDay;
        });
        const nextState = await root.KhoanCongStorage.saveVlxBatchDays({
          monthKey: ctx.currentMonthKey(),
          daysMap: mergedDays,
          summaryText: `Đồng bộ công Đội Cống từ Khoán Cống (${dayKeys.length} ngày)`,
          currentState: state,
        });
        ctx.setState(nextState);
        ensureDraftForDay(nextState, VlxUI.selectedDay);
        ctx.renderAll();
        ctx.toast(`Đã đồng bộ công Đội Cống cho ${dayKeys.length} ngày từ Khoán Cống!`);
      } catch (err) { ctx.toast(err.message, true); }
    });

    $('btnVlxSaveDay').addEventListener('click', async () => {
      try {
        const state = ctx.getState();
        const nextState = await root.KhoanCongStorage.saveVlxDay({
          monthKey: ctx.currentMonthKey(),
          day: VlxUI.selectedDay,
          records: VlxUI.draftDayMap,
          summaryText: `Lưu chấm công VLXD ngày ${VlxUI.selectedDay}/${state.month}`,
          currentState: state,
        });
        ctx.setState(nextState);
        ensureDraftForDay(nextState, VlxUI.selectedDay);
        ctx.renderAll();
        ctx.toast(`Đã lưu chấm công VLXD ngày ${VlxUI.selectedDay}!`);
      } catch (err) { ctx.toast(err.message, true); }
    });

    $('btnVlxManageWorkers').addEventListener('click', openExtraWorkersModal);

    // Export tab events
    $('btnVlxUploadMisa').addEventListener('click', async () => {
      const inp = $('vlxMisaFileInput');
      const file = inp && inp.files && inp.files[0];
      if (!file) return ctx.toast('Vui lòng chọn file .xlsx Xuất khẩu từ MISA (/timekeeper).', true);
      try {
        const ab = await file.arrayBuffer();
        const parsed = root.VlxTimeEngine.parseMisaTimekeeperBuffer(ab, file.name);
        const nextState = await root.KhoanCongStorage.saveVlxMisaCache({
          monthKey: ctx.currentMonthKey(),
          vlxMisaCache: parsed,
          currentState: ctx.getState(),
        });
        ctx.setState(nextState);
        ctx.renderAll();
        ctx.toast(`Đã nạp file MISA (${parsed.rowCount} bản ghi / ${parsed.empCount} NV).`);
      } catch (err) { ctx.toast(err.message, true); }
    });

    ['vlxExpModeSelect', 'vlxExpTeamSelect', 'vlxExpFromDay', 'vlxExpToDay', 'vlxChkAllowUnmapped'].forEach((id) => {
      if ($(id)) $(id).addEventListener('change', () => renderVlxExportTab(ctx.getState()));
    });

    if ($('vlxOtModeSelect')) {
      $('vlxOtModeSelect').addEventListener('change', async () => {
        const state = ctx.getState();
        const nextSettings = clone(state.vlxSettings);
        nextSettings.shiftRules.otMode = $('vlxOtModeSelect').value;
        const nextState = await root.KhoanCongStorage.saveVlxSettings({
          monthKey: ctx.currentMonthKey(),
          vlxSettings: nextSettings,
          currentState: state,
        });
        ctx.setState(nextState);
        renderVlxExportTab(nextState);
      });
    }

    $('vlxExportWarningsWrap').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-vlx-quick-map]');
      if (btn) openLocationPickerModal(null, btn.dataset.vlxQuickMap);
    });

    $('btnVlxExportTimekeeper').addEventListener('click', async () => {
      try {
        const plan = VlxUI.lastPlan;
        if (!plan || plan.punchRows.length === 0) return ctx.toast('Không có dữ liệu giờ chấm công để xuất.', true);
        const res = await fetch('./template/mau_misa_timekeeper_slim.xlsx');
        if (!res.ok) throw new Error('Không tải được tệp mẫu MISA Dữ liệu chấm công.');
        const tplBuf = await res.arrayBuffer();
        const outBytes = await root.VlxTimeEngine.exportMisaTimekeeperXlsx(tplBuf, plan.punchRows);
        const mm = pad2(plan.month);
        downloadBinary(outBytes, `VLXD_T${mm}_${plan.year}_2_Du_Lieu_Cham_Cong_MISA.xlsx`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        ctx.toast(`Đã xuất ${plan.punchRows.length} mốc chấm công chuẩn MISA!`);
      } catch (err) { ctx.toast(err.message, true); }
    });

    $('btnVlxExportShift').addEventListener('click', async () => {
      try {
        const plan = VlxUI.lastPlan;
        if (!plan || plan.shiftChanges.length === 0) return ctx.toast('Không có nhân sự cần đổi phân ca cứng.', true);
        const res = await fetch('./template/mau_misa_phan_ca.xlsx');
        if (!res.ok) throw new Error('Không tải được tệp mẫu MISA Bảng phân ca.');
        const tplBuf = await res.arrayBuffer();
        const outBytes = await root.VlxTimeEngine.exportMisaShiftXlsx(tplBuf, plan);
        const mm = pad2(plan.month);
        downloadBinary(outBytes, `VLXD_T${mm}_${plan.year}_1_Bang_Phan_Ca_MISA.xlsx`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        ctx.toast(`Đã xuất Bảng phân ca chuẩn MISA (${plan.shiftChanges.length} ca)!`);
      } catch (err) { ctx.toast(err.message, true); }
    });

    $('btnVlxExportSummary').addEventListener('click', async () => {
      try {
        const state = ctx.getState();
        const outBuf = await root.VlxTimeEngine.exportVlxSummaryWorkbook({
          year: state.year,
          month: state.month,
          vlxSettings: state.vlxSettings,
          vlxAttendance: state.vlxAttendance,
          plan: VlxUI.lastPlan,
        });
        downloadBinary(outBuf, `Bang_Cham_Cong_Va_Tang_Ca_VLXD_T${pad2(state.month)}_${state.year}.xlsx`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        ctx.toast('Đã xuất Bảng tổng hợp công & tăng ca VLXD!');
      } catch (err) { ctx.toast(err.message, true); }
    });

    $('btnVlxAddAlias').addEventListener('click', () => {
      const state = ctx.getState();
      state.vlxSettings.aliases.push({ alias: '', misaLocation: '', note: '' });
      renderVlxAliasesEditor(state);
    });

    $('vlxAliasesWrap').addEventListener('click', (e) => {
      const del = e.target.closest('[data-vlx-del-alias]');
      if (!del) return;
      const idx = Number(del.dataset.vlxDelAlias);
      const state = ctx.getState();
      state.vlxSettings.aliases.splice(idx, 1);
      renderVlxAliasesEditor(state);
    });

    $('btnVlxSaveAliases').addEventListener('click', async () => {
      try {
        const state = ctx.getState();
        const keys = [...document.querySelectorAll('.vlx-al-key')];
        const locs = [...document.querySelectorAll('.vlx-al-loc')];
        const notes = [...document.querySelectorAll('.vlx-al-note')];
        const nextAliases = keys.map((k, i) => ({
          alias: k.value.trim(),
          misaLocation: locs[i].value.trim(),
          note: notes[i].value.trim(),
        })).filter((a) => a.alias);
        const nextSettings = clone(state.vlxSettings);
        nextSettings.aliases = nextAliases;
        const nextState = await root.KhoanCongStorage.saveVlxSettings({
          monthKey: ctx.currentMonthKey(),
          vlxSettings: nextSettings,
          currentState: state,
        });
        ctx.setState(nextState);
        ctx.renderAll();
        ctx.toast(`Đã lưu ${nextAliases.length} quy tắc Từ điển Địa điểm!`);
      } catch (err) { ctx.toast(err.message, true); }
    });
  }

  VlxUI.onMonthLoaded = function (state) {
    if (state && VlxUI.selectedDay > state.calc.daysInMonth) VlxUI.selectedDay = 1;
    ensureDraftForDay(state, VlxUI.selectedDay);
    setDirty(false);
    bindEvents();
  };

  VlxUI.render = function (state) {
    if (!state) return;
    bindEvents();
    renderVlxOutdatedBanner(state);
    renderVlxLocationDatalist(state);
    renderVlxDayStrip(state);
    renderVlxDailyTable(state);
    renderVlxExportTab(state);
  };

  root.VlxUI = VlxUI;
})(typeof self !== 'undefined' ? self : this);
