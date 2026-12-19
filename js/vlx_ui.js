(function (root) {
  'use strict';

  const VlxUI = {
    selectedDay: 1,
    teamFilter: 'all',
    dirtyDay: false,
    draftDayMap: {},
    lastPlan: null,
    showAllowances: false,
    previewTab: 'mau3',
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

  function isDayLockedForForeman(state, day) {
    const ctx = getCtx();
    const appr = (state && state.vlxApprovals && state.vlxApprovals[String(day)]) || {};
    const locked = appr.status === 'approved' || appr.status === 'reconciled';
    if (!locked) return false;
    if (ctx && (ctx.isAccountant() || (ctx.isQC && ctx.isQC()))) return false;
    return true;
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
      el.innerHTML = '<strong>Lưu ý đồng bộ Google Sheets:</strong> Google Apps Script hiện tại chưa cập nhật bản hỗ trợ VLXD v2. Dữ liệu VLXD vẫn đang được lưu an toàn trên trình duyệt máy này; Kế toán mở tab <strong>Cài đặt → Copy Code.gs</strong> dán lại vào Apps Script (Deploy phiên bản mới) để đồng bộ đa thiết bị.';
      el.classList.remove('hidden');
    } else {
      el.classList.add('hidden');
    }
  }

  function renderVlxLocationDatalist(state) {
    const dl = $('vlxAliasDatalist');
    if (!dl) return;
    const master = root.VlxMasterData || { misaLocations: [], vehiclesCatalog: [] };
    const aliases = ((state && state.vlxSettings && state.vlxSettings.aliases) || []).map((a) => a.alias);
    const vehCodes = (master.vehiclesCatalog || []).map((v) => v.shortCodes[0]);
    const combined = [...new Set([...aliases, ...vehCodes, ...(master.misaLocations || [])])].filter(Boolean);
    dl.innerHTML = combined.map((x) => `<option value="${esc(x)}"></option>`).join('');
  }

  function renderVlxDayStrip(state) {
    const strip = $('vlxDayStrip');
    if (!strip || !state) return;
    const daysInMonth = state.calc.daysInMonth;
    const totalActive = ((state.vlxSettings && state.vlxSettings.workers) || []).filter((w) => w.active !== false).length;
    const att = state.vlxAttendance || {};
    const apprs = state.vlxApprovals || {};
    let html = '';
    for (let d = 1; d <= daysInMonth; d++) {
      const recMap = att[String(d)] || {};
      const filled = Object.values(recMap).filter((r) => r && (r.status || r.otMorning || r.otNoon || r.otAfternoon)).length;
      const ap = apprs[String(d)] || {};
      const apprCls = (ap.status === 'approved' || ap.status === 'reconciled')
        ? 'vlx-appr-approved'
        : (ap.status === 'submitted' ? 'vlx-appr-submitted' : '');
      const cls = [
        'day-btn',
        d === VlxUI.selectedDay ? 'active' : '',
        filled > 0 ? 'has-data' : '',
        apprCls,
      ].filter(Boolean).join(' ');
      const mark = ap.status === 'reconciled' ? '✓✓' : ap.status === 'approved' ? '✓' : '';
      html += `<button type="button" class="${cls}" data-vlx-day="${d}">
        <span class="d-num">${d}${mark ? ` <small>${mark}</small>` : ''}</span>
        <span class="d-sub">${filled > 0 ? `${filled}/${totalActive}` : '—'}</span>
      </button>`;
    }
    strip.innerHTML = html;
    const dowNames = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
    const dow = dowNames[new Date(state.year, state.month - 1, VlxUI.selectedDay).getDay()];
    if ($('vlxDayLabel')) {
      $('vlxDayLabel').textContent = `Ngày ${pad2(VlxUI.selectedDay)}/${pad2(state.month)}/${state.year} (${dow}${dow === 'CN' ? ' · tính công theo phân ca' : ''})`;
    }
    if ($('vlxBtnSaveDayNum')) $('vlxBtnSaveDayNum').textContent = String(VlxUI.selectedDay);
    renderVlxApprovalBar(state);
  }

  function renderVlxApprovalBar(state) {
    const bar = $('vlxApprovalBar');
    if (!bar || !state) return;
    const ctx = getCtx();
    const ap = (state.vlxApprovals && state.vlxApprovals[String(VlxUI.selectedDay)]) || { status: 'draft' };
    const st = ap.status || 'draft';

    const s1Cls = ['submitted', 'approved', 'reconciled'].includes(st) ? 'done' : 'wait';
    const s2Cls = ['approved', 'reconciled'].includes(st) ? 'done' : (st === 'submitted' ? 'wait' : '');
    const s3Cls = st === 'reconciled' ? 'done' : (st === 'approved' ? 'wait' : '');

    const isQC = ctx && ctx.isQC && ctx.isQC();
    const isAcc = ctx && ctx.isAccountant && ctx.isAccountant();
    const isFore = ctx && ctx.isForeman && ctx.isForeman();

    const pendingDays = [];
    for (let d = 1; d <= state.calc.daysInMonth; d++) {
      const dap = (state.vlxApprovals && state.vlxApprovals[String(d)]) || {};
      if (dap.status === 'submitted') pendingDays.push(d);
    }

    let btns = '';
    if (isFore && st === 'draft') {
      btns += `<button type="button" class="btn btn-accent btn-xs" data-vlx-appr-act="submit">✍ Quản đốc ký &amp; Gửi GĐNM duyệt</button>`;
    }
    if (isQC && (st === 'draft' || st === 'submitted')) {
      btns += `<button type="button" class="btn btn-success btn-xs" data-vlx-appr-act="approve">✓ GĐ Nhà máy phê duyệt ngày ${VlxUI.selectedDay}</button>`;
    }
    if (isQC && pendingDays.length > 1) {
      btns += `<button type="button" class="btn btn-outline btn-xs" data-vlx-appr-act="approve_all" data-days="${pendingDays.join(',')}">✓ Duyệt cả ${pendingDays.length} ngày chờ</button>`;
    }
    if (isAcc && st === 'approved') {
      btns += `<button type="button" class="btn btn-primary btn-xs" data-vlx-appr-act="reconcile">🔒 Kế toán chốt công</button>`;
    } else if (isAcc && st !== 'reconciled') {
      btns += `<span class="hint">Chờ GĐ Nhà máy duyệt trước khi chốt</span>`;
    }
    if ((isQC || isAcc) && (st === 'approved' || st === 'reconciled' || st === 'submitted')) {
      btns += `<button type="button" class="btn btn-outline btn-xs" data-vlx-appr-act="reopen">↩ Mở khóa sửa lại</button>`;
    }

    bar.innerHTML = `
      <div class="vlx-sign-steps">
        <strong>Trạng thái ký duyệt tờ giấy:</strong>
        <span class="vlx-sign-pill ${s1Cls}">1. Trưởng BP: ${esc(ap.foremanBy || 'Nguyễn Thanh Tùng')} ${s1Cls === 'done' ? '✓' : '(Đang nhập)'}</span>
        <span>→</span>
        <span class="vlx-sign-pill ${s2Cls}">2. GĐ Nhà máy: ${esc(ap.gdnmBy || 'Nguyễn Bảo Lai')} ${s2Cls === 'done' ? '✓' : '(Chờ ký)'}</span>
        <span>→</span>
        <span class="vlx-sign-pill ${s3Cls}">3. Kế toán chốt ${s3Cls === 'done' ? `(${esc(ap.accBy || 'Đã chốt')}) ✓` : ''}</span>
      </div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center">${btns}</div>
    `;
  }

  // Các khung giờ tăng ca chọn nhanh (dùng chung cho ô chọn trong bảng và hộp thoại ⚡ OT).
  const OT_PRESETS = {
    otMorning: ['04:30-07:00', '05:00-07:00', '05:30-07:00', '06:00-07:00', '06:30-07:00'],
    otNoon: ['11:30-13:00', '11:30-12:30', '11:30-12:15', '12:00-13:00', '1T'],
    otAfternoon: ['16:30-17:00', '16:30-17:30', '16:30-18:00', '16:30-18:30', '16:30-19:00', '16:30-19:10', '16:30-20:00', '16:30-21:00'],
  };

  function otSelectHtml(cls, field, label, empCode, value, disAttr) {
    const cur = String(value || '').trim();
    const opts = [...OT_PRESETS[field]];
    if (cur && !opts.includes(cur)) opts.unshift(cur);
    return `<select ${disAttr} class="input input-xs vlx-ot-sel ${cls}" data-emp="${esc(empCode)}" title="Tăng ca ${label}">
      <option value="">${label}: —</option>
      ${opts.map((p) => `<option value="${esc(p)}" ${p === cur ? 'selected' : ''}>${label} ${esc(p)}</option>`).join('')}
      <option value="__other__">${label}: giờ khác…</option>
    </select>`;
  }

  // Hai ô chọn giờ "Từ – Đến" để khỏi gõ tay khung giờ lẻ.
  function otTimePairHtml(targetId, value) {
    const m = String(value || '').match(/^(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})$/);
    const from = m ? `${m[1].padStart(2, '0')}:${m[2]}` : '';
    const to = m ? `${m[3].padStart(2, '0')}:${m[4]}` : '';
    return `<div class="vlx-at-times" style="margin-top:4px">
      <span class="hint">hoặc chọn giờ: từ</span>
      <input type="time" step="300" class="input input-xs" data-ot-from="${targetId}" value="${from}" />
      <span class="hint">đến</span>
      <input type="time" step="300" class="input input-xs" data-ot-to="${targetId}" value="${to}" />
    </div>`;
  }

  function vehicleById(id) {
    const vehicles = (root.VlxMasterData && root.VlxMasterData.vehiclesCatalog) || [];
    return vehicles.find((v) => v.id === id) || null;
  }

  function vehicleDisplay(ids) {
    return (ids || []).map((id) => {
      const v = vehicleById(id);
      return v ? `${v.shortCodes[0]} · ${v.typeName}` : id;
    }).join(' + ');
  }

  // Sao chép toàn bộ ô nhập của dòng phía trên (trong danh sách đang lọc) xuống dòng này.
  const COPY_FIELDS = ['status', 'otMorning', 'otNoon', 'otAfternoon', 'customIn', 'customOut', 'workText', 'misaLocation',
    'locPm', 'pmSplit', 'vehicleCodes', 'provisional', 'provisionalNote', 'eatCount', 'ctXa', 'soKm', 'ctXaSang', 'pcAnSang'];

  function copyRowFromAbove(state, empCode) {
    const workers = getFilteredWorkers(state);
    const idx = workers.findIndex((w) => w.empCode === empCode);
    if (idx <= 0) return false;
    const src = VlxUI.draftDayMap[workers[idx - 1].empCode];
    if (!src) return false;
    const dst = { ...(VlxUI.draftDayMap[empCode] || {}) };
    COPY_FIELDS.forEach((k) => {
      if (src[k] === undefined) delete dst[k];
      else dst[k] = clone(src[k]);
    });
    VlxUI.draftDayMap[empCode] = dst;
    return true;
  }

  function renderVlxDailyTable(state) {
    const wrap = $('vlxDailyWrap');
    if (!wrap || !state) return;
    const Engine = root.VlxTimeEngine;
    const ctx = getCtx();
    const isAcc = ctx && ctx.isAccountant && ctx.isAccountant();
    const locked = isDayLockedForForeman(state, VlxUI.selectedDay);
    const workers = getFilteredWorkers(state);
    const misaMap = (state.vlxMisaCache && state.vlxMisaCache.byEmpDay) || {};
    const dKey = String(VlxUI.selectedDay);
    const showAllow = VlxUI.showAllowances;

    if (workers.length === 0) {
      const noneAtAll = !((state.vlxSettings && state.vlxSettings.workers) || []).length;
      wrap.innerHTML = noneAtAll
        ? '<p class="hint">Chưa có danh sách nhân sự VLXD trên máy này. <button type="button" class="btn btn-primary btn-sm" data-vlx-open-staff="1">👥 Nhập file danh sách nhân sự</button></p>'
        : '<p class="hint">Chưa có nhân sự nào trong nhóm này.</p>';
      const b = wrap.querySelector('[data-vlx-open-staff]');
      if (b) b.addEventListener('click', openExtraWorkersModal);
      return;
    }

    let html = `<table class="vlx-table">
      <thead>
        <tr>
          <th style="width:34px">STT</th>
          <th class="vlx-sticky-emp" style="min-width:165px">Nhân sự / Đội</th>
          <th style="min-width:205px">Chấm công ngày</th>
          <th style="min-width:245px">Tăng ca (Sáng · Trưa · Chiều)</th>
          <th style="min-width:285px">Phương tiện · Công việc · Địa điểm</th>
          ${showAllow ? '<th style="min-width:185px">Ăn ca · Phụ cấp CT xa</th>' : ''}
          <th style="min-width:135px">Giờ chấm máy hiện có</th>
          ${isAcc ? '<th style="width:42px;text-align:center" title="Dấu tick rà soát của Kế toán">/</th>' : ''}
        </tr>
      </thead>
      <tbody>`;

    workers.forEach((w, idx) => {
      const rec = VlxUI.draftDayMap[w.empCode] || {};
      const st = rec.status || '';
      const locRes = Engine.resolveLocation(rec, state.vlxSettings);
      const otM = Engine.parseOtRange(rec.otMorning, 'morning');
      const otN = Engine.parseOtRange(rec.otNoon, 'noon');
      const otA = Engine.parseOtRange(rec.otAfternoon, 'afternoon');
      const bands = Engine.splitOtIntoMisaBands(otM, otN, otA);
      const eatVal = Engine.computeEffectiveEatCount(rec, bands);
      const hasAllow = eatVal > 0 || Number(rec.ctXa || 0) > 0 || Number(rec.soKm || 0) > 0 || Number(rec.ctXaSang || 0) > 0 || Number(rec.pcAnSang || 0) > 0;

      const badges = [];
      if (locRes.vehicleCodes && locRes.vehicleCodes.length) {
        badges.push(`<span class="vlx-loc-pill veh" title="Phương tiện / Máy móc">🚛 ${esc(locRes.vehicleCodes.join(' + '))}</span>`);
      }
      if (locRes.pmSplit) {
        badges.push(`<span class="vlx-loc-pill split" title="Tách địa điểm Sáng ≠ Chiều">☀ ${esc(locRes.locAm)} → 🌇 ${esc(locRes.locPm)}</span>`);
      } else if (locRes.status === 'ok' || locRes.status === 'alias_ok' || locRes.status === 'vehicle_ok') {
        badges.push(`<span class="vlx-loc-pill ok" title="Địa điểm chấm công">✓ ${esc(locRes.locAm)}</span>`);
      } else if (locRes.status === 'needs_mapping' || locRes.status === 'unmapped') {
        badges.push(`<span class="vlx-loc-pill warn">⚠ Chưa map: "${esc(locRes.raw)}"</span>`);
      } else {
        badges.push('<span class="vlx-loc-pill blank">Mặc định (Trống)</span>');
      }
      if (locRes.provisional) {
        badges.push(`<span class="vlx-loc-pill prov" title="${esc(locRes.provisionalNote || 'Tạm ánh xạ — chờ file tổng hợp làm rõ')}">📌 Tạm gán</span>`);
      }
      if (!showAllow && hasAllow) {
        const allowTags = [];
        if (eatVal > 0) allowTags.push(`Ăn ca:${eatVal}`);
        if (Number(rec.ctXa || 0) > 0) allowTags.push(`CT xa:${rec.ctXa}`);
        if (Number(rec.soKm || 0) > 0) allowTags.push(`${rec.soKm}km`);
        badges.push(`<span class="vlx-loc-pill ok" style="background:#ecfdf5">🍱 ${esc(allowTags.join(' · '))}</span>`);
      }

      const misaList = (misaMap[w.empCode] && misaMap[w.empCode][dKey]) || [];
      const misaInfo = Engine.classifyExistingPunches(misaList);
      let misaHtml = '<span class="hint">Chưa có giờ chấm máy</span>';
      if (misaList.length) {
        const paperOffConflict = st === '0';
        misaHtml = misaList.map((p) => {
          const risky = (p.min >= 720 && p.min <= 725) || paperOffConflict;
          return `<span class="vlx-misa-time ${risky ? 'warn-time' : ''}" title="${esc((p.location || 'Không rõ ĐĐ') + (p.source ? ' · ' + p.source : ''))}">${esc(p.time)}${p.location ? ` · ${esc(p.location.slice(0, 12))}` : ''}</span>`;
        }).join(' ');
        if (paperOffConflict) {
          misaHtml += '<div style="color:#b91c1c;font-size:10.5px;font-weight:700;margin-top:2px">⚠ Giấy ghi 0 nhưng có GPS!</div>';
        } else if (misaInfo.isLateAm || misaInfo.isLatePm) {
          misaHtml += '<div style="color:#b45309;font-size:10.5px;margin-top:2px">⚠ Trễ >= 6p (trừ công lẻ)</div>';
        }
      }

      const disAttr = locked ? 'disabled' : '';
      const pill = (val, label, clsExtra = '', titleTxt = '') =>
        `<button type="button" ${disAttr} class="vlx-st-btn ${st === val ? 'active ' + clsExtra : ''}" data-vlx-st="${val}" data-emp="${esc(w.empCode)}" title="${esc(titleTxt)}">${label}</button>`;

      const isNtPm = locRes.locPm === 'Xưởng nội thất';

      html += `<tr data-emp-row="${esc(w.empCode)}">
        <td class="num">${idx + 1}${idx > 0 ? `<button type="button" ${disAttr} class="btn btn-outline btn-xs vlx-copy-above" data-vlx-copy-above="${esc(w.empCode)}" title="Chép toàn bộ dòng trên xuống dòng này">⤓ Như trên</button>` : ''}</td>
        <td class="vlx-sticky-emp">
          <div class="vlx-emp-name">${esc(w.name)}</div>
          <div class="vlx-emp-meta"><code>${esc(w.empCode)}</code> · ${esc(w.teamLabel)}${w.defaultShiftLoc ? ` · <span title="Địa điểm phân ca cố định">[${esc(w.defaultShiftLoc)}]</span>` : ''}</div>
        </td>
        <td>
          <div class="vlx-st-group">
            ${pill('X', 'X · Đủ', 'st-x', 'Làm đủ ngày (Sáng + Chiều)')}
            ${pill('S', 'S', 'st-half', 'Làm nửa ngày Ca Sáng')}
            ${pill('C', 'C', 'st-half', 'Làm nửa ngày Ca Chiều')}
            ${pill('K', 'K', 'st-khoan', 'Làm khoán / Chỉ xuất giờ Tăng ca phụ')}
            ${pill('0', '0 · Nghỉ', 'st-off', 'Nghỉ không lương')}
            ${pill('P', 'P', 'st-leave', 'Nghỉ phép hưởng lương')}
            ${pill('CT', 'CT', 'st-leave', 'Đi công tác')}
            ${pill('AT', 'AT', 'st-at', 'Giờ vào/ra tùy chỉnh')}
          </div>
          ${st === 'AT' ? `
            <div class="vlx-at-times">
              <input type="time" step="300" ${disAttr} class="input input-xs vlx-in-customIn" data-emp="${esc(w.empCode)}" title="Giờ vào" value="${esc(rec.customIn || '')}" />
              <input type="time" step="300" ${disAttr} class="input input-xs vlx-in-customOut" data-emp="${esc(w.empCode)}" title="Giờ ra" value="${esc(rec.customOut || '')}" />
            </div>` : ''}
        </td>
        <td>
          <div class="vlx-ot-grid">
            ${otSelectHtml('vlx-in-otM', 'otMorning', 'Sáng', w.empCode, rec.otMorning, disAttr)}
            ${otSelectHtml('vlx-in-otN', 'otNoon', 'Trưa', w.empCode, rec.otNoon, disAttr)}
            ${otSelectHtml('vlx-in-otA', 'otAfternoon', 'Chiều', w.empCode, rec.otAfternoon, disAttr)}
            <button type="button" ${disAttr} class="btn btn-outline btn-xs" data-vlx-ot-pick="${esc(w.empCode)}" title="Chọn nhanh khung tăng ca và xem tổng giờ">⚡ OT${bands.totalHours ? ` (${bands.totalHours}h)` : ''}</button>
          </div>
        </td>
        <td>
          <div class="vlx-loc-cell">
            <div class="vlx-loc-row">
              <span class="vlx-field-ico" title="Phương tiện">🚛</span>
              <input type="text" ${disAttr} autocomplete="off" data-kv-combo="vlxVehicle" class="input input-xs vlx-in-veh" data-emp="${esc(w.empCode)}" placeholder="${esc(locRes.vehicleCodes && locRes.vehicleCodes.length && !(rec.vehicleCodes || []).length ? `Tự nhận: ${vehicleDisplay(locRes.vehicleCodes)}` : 'Phương tiện (gõ 466, bơm, đào...)')}" value="${esc(vehicleDisplay(rec.vehicleCodes))}" />
            </div>
            <div class="vlx-loc-row">
              <span class="vlx-field-ico" title="Công việc">🛠</span>
              <input type="text" ${disAttr} list="vlxAliasDatalist" class="input input-xs vlx-in-work" data-emp="${esc(w.empCode)}" placeholder="Công việc / ghi chú trên giấy" value="${esc(rec.workText || '')}" />
              <button type="button" ${disAttr} class="btn btn-outline btn-xs ${isNtPm ? 'btn-accent' : ''}" data-vlx-nt-toggle="${esc(w.empCode)}" title="Gạt nhanh (NT): Chiều chuyển sang Xưởng nội thất">(NT)</button>
            </div>
            <div class="vlx-loc-row">
              <span class="vlx-field-ico" title="Địa điểm / công trình">📍</span>
              <input type="text" ${disAttr} autocomplete="off" data-kv-combo="vlxLocation" class="input input-xs vlx-in-loc" data-emp="${esc(w.empCode)}" placeholder="${esc(!rec.misaLocation && locRes.locAm ? `Tự nhận: ${locRes.locAm}` : 'Tìm công trình / địa điểm...')}" value="${esc(rec.misaLocation || '')}" />
              <button type="button" ${disAttr} class="btn btn-outline btn-xs" data-vlx-loc-pick="${esc(w.empCode)}" title="Chọn 2 xe, địa điểm chiều khác sáng, đánh dấu tạm gán">⋯</button>
            </div>
            <div class="vlx-loc-badge-row">${badges.join('')}</div>
          </div>
        </td>
        ${showAllow ? `
        <td>
          <div class="vlx-allow-grid">
            <input type="number" ${disAttr} min="0" step="1" class="input input-xs vlx-in-eat" data-emp="${esc(w.empCode)}" title="Công ăn ca (Tự động = 1 khi OT sau 16:30 >= 2h)" placeholder="Ăn(${bands.autoEatCount})" value="${rec.eatCount !== null && rec.eatCount !== undefined ? esc(rec.eatCount) : ''}" />
            <input type="number" ${disAttr} min="0" step="1" class="input input-xs vlx-in-ctxa" data-emp="${esc(w.empCode)}" title="Công trình xa" placeholder="CT xa" value="${rec.ctXa ? esc(rec.ctXa) : ''}" />
            <input type="number" ${disAttr} min="0" step="1" class="input input-xs vlx-in-sokm" data-emp="${esc(w.empCode)}" title="Số km tính phụ cấp đi đường" placeholder="Số km" value="${rec.soKm ? esc(rec.soKm) : ''}" />
            <input type="number" ${disAttr} min="0" step="1" class="input input-xs vlx-in-ctxasang" data-emp="${esc(w.empCode)}" title="Công trình xa sáng" placeholder="Xa sáng" value="${rec.ctXaSang ? esc(rec.ctXaSang) : ''}" />
            <input type="number" ${disAttr} min="0" step="1" class="input input-xs vlx-in-pcansang" data-emp="${esc(w.empCode)}" title="Phụ cấp ăn sáng" placeholder="Ăn sáng" value="${rec.pcAnSang ? esc(rec.pcAnSang) : ''}" />
          </div>
        </td>` : ''}
        <td>${misaHtml}</td>
        ${isAcc ? `<td class="num"><input type="checkbox" class="vlx-chk-acc" data-emp="${esc(w.empCode)}" title="Đánh dấu / đã kiểm" ${rec.checkedByAcc ? 'checked' : ''} /></td>` : ''}
      </tr>`;
    });

    html += '</tbody></table>';
    wrap.innerHTML = html;

    const allWorkers = ((state.vlxSettings && state.vlxSettings.workers) || []).filter((w) => w.active !== false);
    let cntX = 0, cntHalf = 0, cntKhoan = 0, cntOff = 0, cntOt = 0, cntProv = 0;
    allWorkers.forEach((w) => {
      const r = VlxUI.draftDayMap[w.empCode];
      if (!r) return;
      if (r.status === 'X' || r.status === 'P' || r.status === 'CT') cntX++;
      else if (r.status === 'S' || r.status === 'C') cntHalf++;
      else if (r.status === 'K') cntKhoan++;
      else if (r.status === '0') cntOff++;
      if (r.otMorning || r.otNoon || r.otAfternoon) cntOt++;
      const lr = Engine.resolveLocation(r, state.vlxSettings);
      if (lr.provisional && (r.status && r.status !== '0')) cntProv++;
    });
    if ($('vlxDayStatsBadge')) {
      $('vlxDayStatsBadge').textContent = `Đủ công: ${cntX}${cntKhoan ? ` · Khoán(K): ${cntKhoan}` : ''} · Nửa: ${cntHalf} · Nghỉ: ${cntOff} · Có OT: ${cntOt}${cntProv ? ` · Tạm gán: ${cntProv}` : ''} / ${allWorkers.length} NV`;
    }
  }

  function renderVlxExportTab(state) {
    const ctx = getCtx();
    if (!state || !ctx || !ctx.isAccountant()) return;
    const Engine = root.VlxTimeEngine;

    if ($('vlxMisaFileStatus')) {
      if (state.vlxMisaCache) {
        $('vlxMisaFileStatus').textContent = `Đã nạp: ${state.vlxMisaCache.filename} (${state.vlxMisaCache.rowCount} bản ghi / ${state.vlxMisaCache.empCount} NV)`;
      } else {
        $('vlxMisaFileStatus').textContent = 'Chưa nạp file Xuất khẩu MISA (tùy chọn — dùng để bù thông minh)';
      }
    }

    const daysInMonth = state.calc.daysInMonth;
    if ($('vlxExpFromDay') && (!$('vlxExpFromDay').dataset.init || Number($('vlxExpToDay').max) !== daysInMonth)) {
      $('vlxExpFromDay').max = daysInMonth;
      $('vlxExpToDay').max = daysInMonth;
      $('vlxExpFromDay').value = 1;
      // Default to max populated day if < daysInMonth, or daysInMonth
      const popDays = Object.keys(state.vlxAttendance || {}).map(Number).filter((d) => d >= 1 && d <= daysInMonth);
      $('vlxExpToDay').value = popDays.length ? Math.max(...popDays) : daysInMonth;
      $('vlxExpFromDay').dataset.init = '1';
    }
    const rules = (state.vlxSettings && state.vlxSettings.shiftRules) || {};
    if ($('vlxOtModeSelect')) $('vlxOtModeSelect').value = rules.otMode || 'standard_with_mau3';
    if ($('vlxCongShiftModeSelect')) $('vlxCongShiftModeSelect').value = rules.congShiftMode || 'theo_doi_khoan';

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
        <div class="stat-card"><div class="stat-title">Dòng ca File 3 (14 cột)</div><div class="stat-value">${plan.stats.totalDetailRows} ca</div><div class="stat-desc">${plan.otSummaryRows.length} ca OT · ${plan.stats.totalEatCount} suất ăn ca</div></div>
        <div class="stat-card"><div class="stat-title">Mốc giờ xuất File 2</div><div class="stat-value">${plan.stats.totalPunches} dòng</div><div class="stat-desc">${plan.stats.workersCount} NV · ${plan.stats.daysCount} ngày</div></div>
        <div class="stat-card"><div class="stat-title">Đổi phân ca File 1</div><div class="stat-value">${plan.stats.shiftChangeCount} ngày-NV</div><div class="stat-desc">${plan.stats.shiftChangeCount ? 'Cần nạp File 1 trước' : 'Không đổi phân ca'}</div></div>
        <div class="stat-card"><div class="stat-title">Mã tạm gán / Cảnh báo</div><div class="stat-value" style="color:${plan.warnings.length ? '#dc2626' : '#b45309'}">${plan.stats.provisionalGroupCount} nhóm</div><div class="stat-desc">${plan.warnings.length} lỗi chưa map · ${plan.stats.anomalyCount} lệch GPS</div></div>
      `;
    }

    if ($('btnVlxExportShift')) $('btnVlxExportShift').disabled = plan.shiftChanges.length === 0;
    if ($('btnVlxExportDetail')) $('btnVlxExportDetail').disabled = plan.detailRows.length === 0;

    if ($('vlxExportWarningsWrap')) {
      let wHtml = '';
      const attMap = state.vlxAttendance || {};
      const apprMap = state.vlxApprovals || {};
      const popSelDays = selDays.filter((d) => Object.values(attMap[String(d)] || {}).some((r) => r && (r.status || r.otMorning || r.otNoon || r.otAfternoon)));
      const apprSelDays = popSelDays.filter((d) => ['approved', 'reconciled'].includes((apprMap[String(d)] || {}).status));
      if (popSelDays.length > 0 && apprSelDays.length < popSelDays.length) {
        wHtml += `<div class="alert-warn" style="margin-bottom:10px">
          <strong>⚠ Lưu ý hiệu lực phê duyệt:</strong> Mới có <strong>${apprSelDays.length}/${popSelDays.length}</strong> ngày chấm công trong khoảng lọc được <strong>GĐ Nhà máy phê duyệt</strong>. Nên hoàn tất duyệt tại Tab 9 trước khi chốt đẩy lên MISA.
        </div>`;
      }
      if (plan.warnings.length > 0) {
        wHtml += `<div class="alert-err" style="margin-bottom:10px">
          <strong>Cảnh báo chưa hợp lệ (${plan.warnings.length} mục — cần xử lý trước khi xuất):</strong>
          <ul style="margin:6px 0 0 18px;padding:0">
            ${plan.warnings.slice(0, 20).map((w) => `<li>Ngày ${pad2(w.day)} · <strong>${esc(w.empName)}</strong> (${esc(w.empCode)}): ${esc(w.message)} ${w.raw ? `<button type="button" class="btn btn-outline btn-xs" data-vlx-quick-map="${esc(w.raw)}">Map "${esc(w.raw)}" ngay</button>` : ''}</li>`).join('')}
          </ul>
        </div>`;
      }
      if (plan.locationConflicts.length > 0) {
        wHtml += `<div class="alert-warn" style="margin-bottom:10px">
          <strong>Lưu ý ${plan.locationConflicts.length} ngày đã chấm Mobile GPS trên MISA khác địa điểm trên giấy:</strong>
          <span class="hint"> (MISA ưu tiên địa điểm dòng GPS cũ — kiểm tra tại tab <em>Đối chiếu MISA vs Giấy</em> bên dưới)</span>
        </div>`;
      }
      $('vlxExportWarningsWrap').innerHTML = wHtml;
    }

    renderVlxProvisionalSection(plan);
    renderVlxPreviewSection(plan);
    renderVlxAliasesEditor(state);
  }

  function renderVlxProvisionalSection(plan) {
    const wrap = $('vlxProvisionalWrap');
    if (!wrap) return;
    const list = (plan && plan.provisionalSummary) || [];
    if (list.length === 0) {
      wrap.innerHTML = '<p class="hint">Không có mã tạm ánh xạ nào trong khoảng ngày đang lọc.</p>';
      return;
    }
    wrap.innerHTML = `<table class="excel-table">
      <thead>
        <tr>
          <th style="width:40px">STT</th>
          <th>Ghi chú gốc trên giấy</th>
          <th>Phương tiện / Biển số</th>
          <th>Công trình</th>
          <th>Đang tạm gán Địa điểm MISA</th>
          <th style="width:70px">Số lượt</th>
          <th>Các ngày</th>
          <th>Nhân sự</th>
          <th>Ghi chú chờ làm rõ trong File tổng hợp</th>
          <th style="width:90px">Sửa nhanh</th>
        </tr>
      </thead>
      <tbody>
        ${list.map((p, i) => `<tr>
          <td class="num">${i + 1}</td>
          <td><strong>${esc(p.rawText)}</strong></td>
          <td>${p.vehicles && p.vehicles.length ? `<code>${esc(p.vehicles.join(', '))}</code>` : '—'}</td>
          <td>${esc(p.projectTag || '—')}</td>
          <td><span class="vlx-loc-pill prov">📌 ${esc(p.mappedAm)}</span></td>
          <td class="num"><strong>${p.count}</strong></td>
          <td>${esc(p.days.map(pad2).join(', '))}</td>
          <td style="font-size:11.5px">${esc(p.workers.join('; '))}</td>
          <td style="font-size:11.5px;color:#92400e">${esc(p.note)}</td>
          <td class="num">${p.rawText && !p.rawText.startsWith('(') ? `<button type="button" class="btn btn-outline btn-xs" data-vlx-quick-map="${esc(p.rawText)}">Đổi ĐĐ</button>` : '—'}</td>
        </tr>`).join('')}
      </tbody>
    </table>`;
  }

  function renderVlxPreviewSection(plan) {
    const wrap = $('vlxExportPreviewWrap');
    if (!wrap || !plan) return;
    const pv = VlxUI.previewTab || 'mau3';

    if (pv === 'mau3') {
      if (!plan.detailRows.length) {
        wrap.innerHTML = '<p class="hint">Chưa có dòng dữ liệu nào cho File 3 (MAU_3 - 14 cột).</p>';
        return;
      }
      const slice = plan.detailRows.slice(0, 100);
      wrap.innerHTML = `<table class="excel-table">
        <thead>
          <tr>
            <th>STT</th><th>Mã NV (*)</th><th>Họ và tên</th><th>Ngày (*)</th><th>Ca làm việc</th>
            <th>Công HL</th><th>Công TT</th><th>Ăn ca</th>
            <th>OT 05-16:30</th><th>OT 16:30-22</th><th>OT 22-05</th>
            <th>CT xa</th><th>Số km</th><th>CT xa sáng</th><th>PC ăn sáng</th>
          </tr>
        </thead>
        <tbody>
          ${slice.map((r, i) => `<tr>
            <td class="num">${i + 1}</td>
            <td><code>${esc(r.empCode)}</code></td>
            <td>${esc(r.empName)}</td>
            <td class="num">${pad2(r.day)}/${pad2(r.month)}/${r.year}</td>
            <td><code>${esc(r.shiftCode)}</code></td>
            <td class="num">${r.paidDays}</td>
            <td class="num">${r.actualDays}</td>
            <td class="num">${r.eatCount ? `<strong>${r.eatCount}</strong>` : ''}</td>
            <td class="num">${r.ot05_1630 ? `<strong>${r.ot05_1630}</strong>` : ''}</td>
            <td class="num">${r.ot1630_22 ? `<strong>${r.ot1630_22}</strong>` : ''}</td>
            <td class="num">${r.ot22_05 ? `<strong>${r.ot22_05}</strong>` : ''}</td>
            <td class="num">${r.ctXa || ''}</td>
            <td class="num">${r.soKm || ''}</td>
            <td class="num">${r.ctXaSang || ''}</td>
            <td class="num">${r.pcAnSang || ''}</td>
          </tr>`).join('')}
        </tbody>
      </table>${plan.detailRows.length > 100 ? `<p class="hint">Đang hiển thị 100/${plan.detailRows.length} dòng ca đầu tiên.</p>` : ''}`;
    } else if (pv === 'mau2') {
      if (!plan.punchRows.length) {
        wrap.innerHTML = '<p class="hint">Chưa có dòng giờ quẹt nào cho File 2 (MAU_2).</p>';
        return;
      }
      const slice = plan.punchRows.slice(0, 100);
      wrap.innerHTML = `<table class="excel-table">
        <thead><tr><th>STT</th><th>Mã NV</th><th>Họ và tên</th><th>Ngày</th><th>Giờ chấm công</th><th>Địa điểm làm việc</th></tr></thead>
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
      </table>${plan.punchRows.length > 100 ? `<p class="hint">Đang hiển thị 100/${plan.punchRows.length} dòng đầu tiên.</p>` : ''}`;
    } else if (pv === 'mau1') {
      if (!plan.shiftChanges.length) {
        wrap.innerHTML = '<p class="hint">Không có dòng đổi phân ca nào cần xuất ở File 1 (MAU_1).</p>';
        return;
      }
      wrap.innerHTML = `<table class="excel-table">
        <thead><tr><th>STT</th><th>Mã NV</th><th>Họ và tên</th><th>Ngày</th><th>Chuỗi Phân ca sẽ ghi lên MISA</th></tr></thead>
        <tbody>
          ${plan.shiftChanges.slice(0, 100).map((sc, i) => {
            const p1 = sc.locAm ? `${sc.amShift}[${sc.locAm}]` : sc.amShift;
            const p2 = sc.locPm ? `${sc.pmShift}[${sc.locPm}]` : sc.pmShift;
            return `<tr>
              <td class="num">${i + 1}</td>
              <td><code>${esc(sc.empCode)}</code></td>
              <td>${esc(sc.empName)}</td>
              <td class="num">${pad2(sc.day)}/${pad2(plan.month)}/${plan.year}</td>
              <td><code>${esc(`${p1}; ${p2}`)}</code></td>
            </tr>`;
          }).join('')}
        </tbody>
      </table>`;
    } else {
      const list = plan.misaAnomalies || [];
      if (!list.length) {
        wrap.innerHTML = '<p class="hint">Không phát hiện xung đột giữa giờ Mobile GPS MISA và Bảng giấy trong khoảng ngày này.</p>';
        return;
      }
      const ANOMALY_TYPE_META = {
        misa_missing_half_punch: { label: 'Thiếu mốc chấm ca trên MISA', cls: 'tag-warn' },
        late_over_6m:            { label: 'Quẹt vào trễ >= 6 phút',       cls: 'tag-warn' },
        paper_off_misa_present:  { label: 'Giấy ghi Nghỉ (0) nhưng có GPS', cls: 'tag-err' },
        noon_boundary_1201:      { label: 'Giờ quẹt sát mốc trưa 12h',    cls: 'tag-warn' },
        false_eat_risk:          { label: 'Nguy cơ nhảy thừa Công ăn ca', cls: 'tag-err' },
      };
      wrap.innerHTML = `<table class="excel-table">
        <thead><tr><th>STT</th><th>Ngày</th><th>Mã NV</th><th>Họ và tên</th><th>Loại cảnh báo</th><th>Chi tiết đối chiếu</th></tr></thead>
        <tbody>
          ${list.map((a, i) => {
            const am = ANOMALY_TYPE_META[a.type] || { label: a.type, cls: 'tag-info' };
            return `<tr>
            <td class="num">${i + 1}</td>
            <td class="num">${pad2(a.day)}/${pad2(plan.month)}/${plan.year}</td>
            <td><code>${esc(a.empCode)}</code></td>
            <td><strong>${esc(a.empName)}</strong></td>
            <td><span class="${am.cls}">${esc(am.label)}</span></td>
            <td>${esc(a.message)}</td>
          </tr>`;
          }).join('')}
        </tbody>
      </table>`;
    }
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
      <thead>
        <tr>
          <th style="width:155px">Mã tắt / Ghi chú giấy</th>
          <th>Địa điểm MISA Ca Sáng</th>
          <th style="width:190px">Địa điểm Ca Chiều (nếu đổi)</th>
          <th style="width:72px">Tạm gán</th>
          <th>Ghi chú / Biển số xe</th>
          <th style="width:60px">Xóa</th>
        </tr>
      </thead>
      <tbody>
        ${aliases.map((a, idx) => `<tr>
          <td><input type="text" class="input input-xs vlx-al-key" data-al-idx="${idx}" value="${esc(a.alias)}" /></td>
          <td><input type="text" list="${dlId}" class="input input-xs vlx-al-loc" data-al-idx="${idx}" placeholder="Chọn trong 279 địa điểm MISA..." value="${esc(a.misaLocation || '')}" /></td>
          <td><input type="text" list="${dlId}" class="input input-xs vlx-al-locpm" data-al-idx="${idx}" placeholder="Để trống nếu giống Sáng" value="${esc(a.locPm || '')}" /></td>
          <td class="num"><input type="checkbox" class="vlx-al-prov" data-al-idx="${idx}" ${a.provisional ? 'checked' : ''} /></td>
          <td><input type="text" class="input input-xs vlx-al-note" data-al-idx="${idx}" value="${esc(a.note || '')}" /></td>
          <td class="num"><button type="button" class="btn btn-outline btn-xs" data-vlx-del-alias="${idx}">Xóa</button></td>
        </tr>`).join('')}
      </tbody>
    </table>`;
  }

  function openOtPickerModal(empCode) {
    const ctx = getCtx();
    const Engine = root.VlxTimeEngine;
    const rec = VlxUI.draftDayMap[empCode] || {};
    const worker = ((ctx.getState().vlxSettings && ctx.getState().vlxSettings.workers) || []).find((w) => w.empCode === empCode);
    const title = `Chọn nhanh Tăng ca & Ăn ca — ${worker ? worker.name : empCode} (Ngày ${VlxUI.selectedDay})`;
    const presets = {
      otMorning: ['04:30-07:00', '05:00-07:00', '05:30-07:00', '06:00-07:00', '06:30-07:00'],
      otNoon: ['11:30-13:00', '11:30-12:30', '11:30-12:15', '12:00-13:00'],
      otAfternoon: ['16:30-17:00', '16:30-17:30', '16:30-18:00', '16:30-18:30', '16:30-19:00', '16:30-19:10', '16:30-20:00'],
    };

    const bodyHtml = `
      <div class="field">
        <label>Tăng ca Sáng (trước 07:00 — tự cắt 04:30-05:00 vào khung đêm 22-05h)</label>
        <div class="quick-notes" style="margin-bottom:6px">
          ${presets.otMorning.map((p) => `<button type="button" class="pill" data-set-ot="otMorning" data-val="${p}">${p}</button>`).join('')}
          <button type="button" class="pill" data-set-ot="otMorning" data-val="">Xóa</button>
        </div>
        <input type="text" id="mdlOtM" class="input" value="${esc(rec.otMorning || '')}" placeholder="Vd: 05:30-07:00" />
        ${otTimePairHtml('mdlOtM', rec.otMorning)}
      </div>
      <div class="field">
        <label>Tăng ca Trưa (11:30 – 13:00 hoặc gõ 1T = 1 tiếng)</label>
        <div class="quick-notes" style="margin-bottom:6px">
          ${presets.otNoon.map((p) => `<button type="button" class="pill" data-set-ot="otNoon" data-val="${p}">${p}</button>`).join('')}
          <button type="button" class="pill" data-set-ot="otNoon" data-val="">Xóa</button>
        </div>
        <input type="text" id="mdlOtN" class="input" value="${esc(rec.otNoon || '')}" placeholder="Vd: 11:30-13:00 hoặc 1T" />
        ${otTimePairHtml('mdlOtN', rec.otNoon)}
      </div>
      <div class="field">
        <label>Tăng ca Chiều / Tối (sau 16:30 — từ 18:30 trở đi tự tính Công ăn ca = 1)</label>
        <div class="quick-notes" style="margin-bottom:6px">
          ${presets.otAfternoon.map((p) => `<button type="button" class="pill" data-set-ot="otAfternoon" data-val="${p}">${p}</button>`).join('')}
          <button type="button" class="pill" data-set-ot="otAfternoon" data-val="">Xóa</button>
        </div>
        <input type="text" id="mdlOtA" class="input" value="${esc(rec.otAfternoon || '')}" placeholder="Vd: 16:30-19:00" />
        ${otTimePairHtml('mdlOtA', rec.otAfternoon)}
      </div>
      <div id="mdlOtBandPreview" class="pipe-preview" style="margin-bottom:10px"></div>
      <button type="button" class="btn btn-primary btn-block" id="btnMdlApplyOt">Áp dụng giờ tăng ca</button>
    `;

    ctx.openCustomModal(title, bodyHtml, () => {
      const updatePreview = () => {
        const b = Engine.splitOtIntoMisaBands(
          Engine.parseOtRange($('mdlOtM').value, 'morning'),
          Engine.parseOtRange($('mdlOtN').value, 'noon'),
          Engine.parseOtRange($('mdlOtA').value, 'afternoon')
        );
        $('mdlOtBandPreview').innerHTML = `<strong>Bóc tách giờ tăng ca:</strong> Tổng <strong>${b.totalHours}h</strong> · Khung 05:00-16:30: <strong>${b.h05_1630}h</strong> · Khung 16:30-22:00: <strong>${b.h1630_22}h</strong> · Khung 22:00-05:00: <strong>${b.h22_05}h</strong> · Công ăn ca tự động: <strong>${b.autoEatCount}</strong>`;
      };
      updatePreview();
      ['mdlOtM', 'mdlOtN', 'mdlOtA'].forEach((id) => $(id).addEventListener('input', updatePreview));
      document.querySelectorAll('[data-ot-from], [data-ot-to]').forEach((tInp) => {
        tInp.addEventListener('change', () => {
          const target = tInp.dataset.otFrom || tInp.dataset.otTo;
          const from = document.querySelector(`[data-ot-from="${target}"]`).value;
          const to = document.querySelector(`[data-ot-to="${target}"]`).value;
          if (from && to) {
            $(target).value = `${from}-${to}`;
            updatePreview();
          }
        });
      });
      document.querySelectorAll('[data-set-ot]').forEach((b) => {
        b.addEventListener('click', () => {
          const t = b.dataset.setOt;
          const v = b.dataset.val;
          if (t === 'otMorning') $('mdlOtM').value = v;
          if (t === 'otNoon') $('mdlOtN').value = v;
          if (t === 'otAfternoon') $('mdlOtA').value = v;
          updatePreview();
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
    const master = root.VlxMasterData || { misaLocations: [], vehiclesCatalog: [] };
    const locs = master.misaLocations || [];
    const vehicles = master.vehiclesCatalog || [];
    const rec = empCode ? (VlxUI.draftDayMap[empCode] || {}) : {};
    const locRes = empCode ? root.VlxTimeEngine.resolveLocation(rec, state.vlxSettings) : { locAm: '', locPm: '', vehicleCodes: [] };
    const worker = empCode ? ((state.vlxSettings && state.vlxSettings.workers) || []).find((w) => w.empCode === empCode) : null;
    const rawCode = presetAlias !== null ? presetAlias : (rec.workText || '');

    const title = presetAlias !== null
      ? `Map mã "${presetAlias}" sang địa điểm chuẩn`
      : `Chọn Phương tiện & Địa điểm Sáng/Chiều — ${worker ? worker.name : ''}`;

    const curVehs = new Set(locRes.vehicleCodes || []);

    const bodyHtml = `
      ${empCode ? `
      <div class="field">
        <label>1) Chọn Phương tiện / Máy móc (tối đa 2 xe nếu chạy 2 xe trong ngày)</label>
        <select id="mdlVehSelect" class="input" multiple size="4">
          ${vehicles.map((v) => `<option value="${esc(v.id)}" data-loc="${esc(v.misaLocation)}" data-prov="${v.provisional ? '1' : ''}" data-pnote="${esc(v.provisionalNote || '')}" ${curVehs.has(v.id) ? 'selected' : ''}>[${esc(v.shortCodes[0])}] ${esc(v.label)} → ${esc(v.misaLocation)}${v.provisional ? ' (Tạm gán)' : ''}</option>`).join('')}
        </select>
        <span class="hint">Giữ Ctrl để chọn 2 xe (vd: 956 + 519 hoặc 466 + 956).</span>
      </div>` : ''}
      <div class="field">
        <label>2) Tìm &amp; chọn địa điểm Ca Sáng (279 địa điểm)</label>
        <input type="text" id="mdlLocSearch" class="input" placeholder="Gõ tìm nhanh (vd: Hải Đội, Tổ bơm, xe đào, Xưởng...)" value="" style="margin-bottom:6px" />
        <select id="mdlLocSelect" class="input select-pipe" size="6">
          <option value="">-- Để trống địa điểm --</option>
          ${locs.map((l) => `<option value="${esc(l)}" ${locRes.locAm === l ? 'selected' : ''}>${esc(l)}</option>`).join('')}
        </select>
      </div>
      <div class="field">
        <label>3) Địa điểm Ca Chiều (nếu chiều đổi xưởng/công trình, vd: Xưởng nội thất)</label>
        <select id="mdlLocPmSelect" class="input">
          <option value="">-- Giống Địa điểm Ca Sáng --</option>
          ${locs.map((l) => `<option value="${esc(l)}" ${(locRes.pmSplit && locRes.locPm === l) ? 'selected' : ''}>${esc(l)}</option>`).join('')}
        </select>
      </div>
      <div class="field">
        <label class="chk-inline">
          <input type="checkbox" id="mdlProvChk" ${locRes.provisional ? 'checked' : ''} />
          Đánh dấu <strong>📌 Tạm gán (Note lại để làm rõ trong File tổng hợp)</strong>
        </label>
        <input type="text" id="mdlProvNote" class="input input-xs" style="margin-top:4px" placeholder="Ghi chú lý do tạm gán (tùy chọn)..." value="${esc(locRes.provisionalNote || '')}" />
      </div>
      ${rawCode ? `
        <div class="field">
          <label class="chk-inline">
            <input type="checkbox" id="mdlSaveAliasChk" checked />
            Lưu quy tắc vào Từ điển cho mã: <code>${esc(rawCode)}</code>
          </label>
        </div>` : ''}
      <button type="button" class="btn btn-primary btn-block" id="btnMdlApplyLoc">Xác nhận Lưu</button>
    `;

    ctx.openCustomModal(title, bodyHtml, () => {
      if ($('mdlVehSelect')) {
        $('mdlVehSelect').addEventListener('change', () => {
          const selOpts = [...$('mdlVehSelect').selectedOptions];
          if (selOpts.length > 0) {
            const firstLoc = selOpts[0].dataset.loc;
            if (firstLoc) $('mdlLocSelect').value = firstLoc;
            if (selOpts.some((o) => o.dataset.prov === '1') || selOpts.length > 1) {
              $('mdlProvChk').checked = true;
              if (!$('mdlProvNote').value) $('mdlProvNote').value = selOpts[0].dataset.pnote || 'Chạy đa phương tiện — tạm gán chờ chuẩn hóa';
            }
          }
        });
      }
      $('mdlLocSearch').addEventListener('input', () => {
        const q = stripVn($('mdlLocSearch').value);
        const toks = q ? q.split(' ') : [];
        const curVal = $('mdlLocSelect').value;
        const filtered = toks.length ? locs.filter((l) => { const h = stripVn(l); return toks.every((t) => h.includes(t)); }) : locs;
        $('mdlLocSelect').innerHTML = `<option value="">-- Để trống địa điểm --</option>` +
          filtered.map((l) => `<option value="${esc(l)}" ${l === curVal ? 'selected' : ''}>${esc(l)}</option>`).join('');
      });
      $('mdlLocSelect').addEventListener('dblclick', () => $('btnMdlApplyLoc').click());
      $('btnMdlApplyLoc').addEventListener('click', async () => {
        const chosenAm = $('mdlLocSelect').value;
        const chosenPm = $('mdlLocPmSelect').value;
        const isProv = $('mdlProvChk').checked;
        const pNote = $('mdlProvNote').value.trim();
        const vehIds = $('mdlVehSelect') ? [...$('mdlVehSelect').selectedOptions].map((o) => o.value) : [];

        if (empCode) {
          if (!VlxUI.draftDayMap[empCode]) VlxUI.draftDayMap[empCode] = { status: 'X' };
          const r = VlxUI.draftDayMap[empCode];
          r.misaLocation = chosenAm;
          r.locPm = chosenPm;
          r.pmSplit = Boolean(chosenPm && chosenPm !== chosenAm);
          r.vehicleCodes = vehIds;
          r.provisional = isProv;
          r.provisionalNote = pNote;
          if (!r.workText && chosenAm) r.workText = chosenAm;
          setDirty(true);
        }
        const chk = $('mdlSaveAliasChk');
        if (rawCode && chk && chk.checked && chosenAm) {
          const nextSettings = clone(state.vlxSettings);
          const idx = nextSettings.aliases.findIndex((a) => a.alias.trim().toLowerCase() === rawCode.trim().toLowerCase());
          const entry = {
            alias: rawCode.trim(),
            misaLocation: chosenAm,
            locPm: chosenPm || '',
            vehicleCodes: vehIds,
            provisional: isProv,
            note: pNote || 'Cập nhật từ hộp thoại chọn nhanh',
          };
          if (idx >= 0) nextSettings.aliases[idx] = { ...nextSettings.aliases[idx], ...entry };
          else nextSettings.aliases.push(entry);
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

  // ==================== AI HANDWRITTEN IMAGE / PDF OCR SCANNER ====================
  function stripVn(str) {
    return String(str || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd')
      .replace(/Đ/g, 'D')
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function matchWorkerByName(rawName, workers) {
    const target = stripVn(rawName);
    if (!target) return null;
    let exact = workers.find((w) => stripVn(w.name) === target);
    if (exact) return exact;
    // Handle shorthand like "Ng Thành Phong" -> "Nguyen Thanh Phong"
    const expanded = target.replace(/^ng\s+/, 'nguyen ');
    exact = workers.find((w) => stripVn(w.name) === expanded);
    if (exact) return exact;
    // Match by last 2 tokens
    const toks = expanded.split(' ');
    if (toks.length >= 2) {
      const tail2 = toks.slice(-2).join(' ');
      const cands = workers.filter((w) => stripVn(w.name).endsWith(tail2));
      if (cands.length === 1) return cands[0];
    }
    return null;
  }

  function buildVlxOcrPrompt(customDict) {
    const master = root.VlxMasterData || { vehiclesCatalog: [], defaultWorkers: [] };
    const workerNames = (master.defaultWorkers || []).map((w) => w.name).join(', ');
    const vehLines = (master.vehiclesCatalog || []).map((v) => `- ${v.typeName}: ${v.plate} (viết tắt: ${v.shortCodes.join(', ')})`).join('\n');
    return `Bạn là chuyên gia số hóa Bảng chấm công viết tay của Nhà máy VLXD Công ty Kiểu Việt.
Hãy trích xuất chính xác toàn bộ các dòng công nhân có dữ liệu trong ảnh bảng chấm công.
Danh sách công nhân chuẩn để đối chiếu tên viết tay (như "Ng Thành Phong" -> "Nguyễn Thành Phong"; lưu ý Đội Cống nét viết tay của anh Tùng chữ "Lộc" dấu mũ ô rất dễ nhầm thành móc râu chữ "Lực", cần soi kỹ "Lê Văn Lộc" vs "Nguyễn Văn Lực"):
${workerNames}

QUY TẮC BẮT BUỘC:
1. Cột Ngày công: "X" (đi làm), "0" (nghỉ), hoặc "" (trống).
2. Cột Tăng ca Sáng / Trưa / Chiều: chuẩn hóa về định dạng HH:mm-HH:mm (ví dụ "5h-7h" -> "05:00-07:00", "4h30-7h" -> "04:30-07:00", "11h30-13h" -> "11:30-13:00", "16h30-19h10" -> "16:30-19:10") hoặc giữ "1T" nếu ghi "1T". Nếu gạch ngang "-" hoặc trống thì trả về "".
3. Cột Ghi chú: giữ nguyên nội dung chữ viết tay (ví dụ: "466", "438", "519", "956 + 519", "03. HĐ", "Xe 582 HĐ", "Xe 552 HĐ", "Ctr, HĐ, đóng Cừ", "đổ gối (NT)", "bơm ngang", "Cẩu cống 1500"...). Nếu ở cột Chiều có chữ "(NT)" thì ghép "(NT)" vào cuối ghi_chu.
Danh mục biển số xe nội bộ để nhận diện đúng chữ số viết tay (lưu ý 438 rất dễ nhầm thành 458, Xe 582 dễ nhầm thành K2 582):
${vehLines}
Từ điển bổ sung: [${customDict || ''}]

CHỈ TRẢ VỀ MẢNG JSON HỢP LỆ:
[{"stt":1,"ho_ten":"...","ngay_cong":"X","ca_sang":"","ca_trua":"","ca_chieu":"","ghi_chu":""}]`;
  }

  async function ensurePdfJsLoaded() {
    if (root.pdfjsLib) return root.pdfjsLib;
    await new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js';
      s.onload = resolve;
      s.onerror = () => reject(new Error('Không tải được thư viện đọc PDF trực tuyến. Bạn có thể chụp/xuất trang PDF ra ảnh PNG/JPG để quét.'));
      document.head.appendChild(s);
    });
    root.pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
    return root.pdfjsLib;
  }

  function openAiOcrModal() {
    const ctx = getCtx();
    const state = ctx.getState();
    const savedKey = localStorage.getItem('gemini_api_key') || '';
    const savedDict = localStorage.getItem('ai_custom_dictionary') || 'Hải Đội, Cẩu cống 1500, đổ gối (NT), bơm ngang, Xúc lật, Thợ máy';

    const bodyHtml = `
      <div class="field-row" style="gap:8px">
        <div class="field" id="mdlOcrKeyField" style="flex:2;margin-bottom:6px">
          <label id="mdlOcrKeyLabel">Gemini API Key (dùng chung với App Chấm công AI)</label>
          <input type="password" id="mdlOcrApiKey" class="input input-xs" placeholder="AIzaSy..." value="${esc(savedKey)}" />
        </div>
        <div class="field" style="flex:1;margin-bottom:6px">
          <label>Áp dụng vào ngày</label>
          <input type="number" id="mdlOcrTargetDay" class="input input-xs" min="1" max="${state.calc.daysInMonth}" value="${VlxUI.selectedDay}" />
        </div>
      </div>
      <div class="field" style="margin-bottom:8px">
        <label>Từ điển ngữ cảnh AI tự học</label>
        <input type="text" id="mdlOcrDict" class="input input-xs" value="${esc(savedDict)}" />
      </div>
      <div class="field" style="margin-bottom:8px">
        <label>Chọn ảnh từ Thư viện (.jpg, .png), tệp scan (.pdf) hoặc Chụp mới</label>
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
          <input type="file" id="mdlOcrFile" accept="image/*,.pdf" style="max-width:100%" />
          <button type="button" class="btn btn-outline btn-xs" id="btnMdlOcrCamera" title="Mở máy ảnh chụp trực tiếp bảng chấm công">📷 Chụp mới</button>
          <input type="file" id="mdlOcrCamera" accept="image/*" capture="environment" class="hidden" />
          <select id="mdlOcrPdfPage" class="input input-xs hidden" style="width:130px"></select>
          <button type="button" class="btn btn-primary btn-sm" id="btnMdlRunOcr">🤖 Bắt đầu AI Đọc chữ viết tay</button>
        </div>
      </div>
      <div id="mdlOcrStatus" class="hint" style="margin-bottom:8px"></div>
      <div id="mdlOcrPreviewArea" class="hidden" style="display:grid;grid-template-columns:1fr 1.3fr;gap:10px;max-height:360px;overflow:auto;border:1px solid var(--kv-border);border-radius:8px;padding:8px">
        <div><img id="mdlOcrImg" style="width:100%;border:1px solid #e5e7eb;border-radius:6px" alt="Ảnh chấm công" /></div>
        <div id="mdlOcrTableWrap"></div>
      </div>
      <button type="button" class="btn btn-success btn-block hidden" id="btnMdlApplyOcr" style="margin-top:10px">✓ Đổ kết quả vào Bảng chấm công Ngày đang chọn</button>
    `;

    ctx.openCustomModal('📷 AI Quét Ảnh / PDF Bảng Chấm Công Viết Tay (33 Xe & 101 NV VLXD)', bodyHtml, () => {
      let currentBase64 = '';
      let currentMime = 'image/png';
      let serverHasKey = false;
      // Máy chủ đã lưu key Gemini thì ẩn ô nhập key, chỉ còn nút Đổi key.
      const keyUI = root.GeminiClient && root.GeminiClient.mountServerKeyUI ? root.GeminiClient.mountServerKeyUI($('mdlOcrKeyField'), (has) => { serverHasKey = has; }) : null;
      let pdfDoc = null;
      let extractedRows = [];

      const renderPdfPageToImg = async (pageNum) => {
        if (!pdfDoc) return;
        $('mdlOcrStatus').textContent = `Đang dựng hình trang ${pageNum}/${pdfDoc.numPages}...`;
        const page = await pdfDoc.getPage(pageNum);
        const vp0 = page.getViewport({ scale: 1.8 });
        // Auto-rotate landscape scan upright if width > height
        const rotation = vp0.width > vp0.height ? 270 : 0;
        const vp = page.getViewport({ scale: 1.8, rotation });
        const canvas = document.createElement('canvas');
        canvas.width = vp.width;
        canvas.height = vp.height;
        await page.render({ canvasContext: canvas.getContext('2d'), viewport: vp }).promise;
        const dataUrl = canvas.toDataURL('image/jpeg', 0.9);
        currentBase64 = dataUrl.split(',')[1];
        currentMime = 'image/jpeg';
        $('mdlOcrImg').src = dataUrl;
        $('mdlOcrPreviewArea').classList.remove('hidden');
        $('mdlOcrStatus').textContent = `Đã dựng xong trang ${pageNum}/${pdfDoc.numPages}. Bấm "Bắt đầu AI Đọc chữ viết tay".`;
      };

      const handleOcrPickedFile = async (f) => {
        if (!f) return;
        if (f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf')) {
          try {
            const pdfjs = await ensurePdfJsLoaded();
            const ab = await f.arrayBuffer();
            pdfDoc = await pdfjs.getDocument({ data: ab }).promise;
            const sel = $('mdlOcrPdfPage');
            sel.innerHTML = Array.from({ length: pdfDoc.numPages }, (_, i) => `<option value="${i + 1}">Trang PDF ${i + 1}/${pdfDoc.numPages}</option>`).join('');
            sel.classList.remove('hidden');
            await renderPdfPageToImg(1);
          } catch (err) {
            $('mdlOcrStatus').textContent = '⚠ ' + err.message;
          }
        } else {
          pdfDoc = null;
          $('mdlOcrPdfPage').classList.add('hidden');
          const reader = new FileReader();
          reader.onload = () => {
            const dataUrl = String(reader.result);
            currentBase64 = dataUrl.split(',')[1];
            currentMime = f.type || 'image/jpeg';
            $('mdlOcrImg').src = dataUrl;
            $('mdlOcrPreviewArea').classList.remove('hidden');
            $('mdlOcrStatus').textContent = `Đã nạp ảnh "${f.name}". Bấm "Bắt đầu AI Đọc chữ viết tay".`;
          };
          reader.readAsDataURL(f);
        }
      };
      $('mdlOcrFile').addEventListener('change', (ev) => handleOcrPickedFile(ev.target.files && ev.target.files[0]));
      $('btnMdlOcrCamera').addEventListener('click', () => $('mdlOcrCamera').click());
      $('mdlOcrCamera').addEventListener('change', (ev) => handleOcrPickedFile(ev.target.files && ev.target.files[0]));

      $('mdlOcrPdfPage').addEventListener('change', () => renderPdfPageToImg(Number($('mdlOcrPdfPage').value)));

      $('btnMdlRunOcr').addEventListener('click', async () => {
        const key = $('mdlOcrApiKey') ? $('mdlOcrApiKey').value.trim() : '';
        const dict = $('mdlOcrDict').value.trim();
        if (!key && !serverHasKey) return ctx.toast('Vui lòng nhập Gemini API Key trước khi quét.', true);
        if (!currentBase64) return ctx.toast('Vui lòng chọn ảnh hoặc file PDF bảng chấm công.', true);
        if (key) localStorage.setItem('gemini_api_key', key);
        localStorage.setItem('ai_custom_dictionary', dict);

        $('btnMdlRunOcr').disabled = true;
        $('mdlOcrStatus').textContent = '⏳ AI Gemini đang đọc chữ viết tay và đối chiếu 33 biển số xe...';
        try {
          const prompt = buildVlxOcrPrompt(dict);
          const { json: parsed } = await root.GeminiClient.readImageJsonAuto({
            key, prompt, base64: currentBase64, mime: currentMime, expect: 'array',
          });
          if (!Array.isArray(parsed)) throw new Error('AI trả về sai định dạng.');
          if (keyUI && !serverHasKey) keyUI.refresh();

          const allPool = [
            ...((state.vlxSettings && state.vlxSettings.workers) || []),
            ...((root.VlxMasterData && root.VlxMasterData.extraWorkersPool) || []),
          ];
          extractedRows = parsed.map((r) => {
            const matched = matchWorkerByName(r.ho_ten, allPool);
            return {
              ho_ten: r.ho_ten || '',
              empCode: matched ? matched.empCode : '',
              matchedName: matched ? matched.name : '',
              status: String(r.ngay_cong || '').trim().toUpperCase(),
              otM: String(r.ca_sang || '').trim(),
              otN: String(r.ca_trua || '').trim(),
              otA: String(r.ca_chieu || '').trim(),
              work: String(r.ghi_chu || '').trim(),
            };
          });

          $('mdlOcrTableWrap').innerHTML = `<table class="excel-table" style="font-size:11.5px">
            <thead><tr><th>Tên đọc được</th><th>Khớp Mã NV</th><th>Công</th><th>Sáng</th><th>Trưa</th><th>Chiều</th><th>Ghi chú</th></tr></thead>
            <tbody>
              ${extractedRows.map((r, idx) => `<tr>
                <td>${esc(r.ho_ten)}</td>
                <td>${r.empCode ? `<span class="tag-ok">${esc(r.empCode)}</span>` : '<span class="tag-err">Chưa khớp</span>'}</td>
                <td><input class="input input-xs ocr-st" data-idx="${idx}" value="${esc(r.status)}" style="width:42px" /></td>
                <td><input class="input input-xs ocr-m" data-idx="${idx}" value="${esc(r.otM)}" style="width:75px" /></td>
                <td><input class="input input-xs ocr-n" data-idx="${idx}" value="${esc(r.otN)}" style="width:75px" /></td>
                <td><input class="input input-xs ocr-a" data-idx="${idx}" value="${esc(r.otA)}" style="width:75px" /></td>
                <td><input class="input input-xs ocr-w" data-idx="${idx}" value="${esc(r.work)}" style="width:120px" /></td>
              </tr>`).join('')}
            </tbody>
          </table>`;
          $('btnMdlApplyOcr').classList.remove('hidden');
          $('mdlOcrStatus').textContent = `✓ Đã trích xuất ${extractedRows.length} dòng (${extractedRows.filter((x) => x.empCode).length} khớp mã nhân viên). Kiểm tra và bấm Đổ kết quả.`;
        } catch (err) {
          $('mdlOcrStatus').textContent = '❌ Lỗi AI OCR: ' + err.message;
        } finally {
          $('btnMdlRunOcr').disabled = false;
        }
      });

      $('btnMdlApplyOcr').addEventListener('click', () => {
        const targetDay = Math.max(1, Math.min(state.calc.daysInMonth, Number($('mdlOcrTargetDay').value) || VlxUI.selectedDay));
        if (targetDay !== VlxUI.selectedDay) {
          VlxUI.selectedDay = targetDay;
          ensureDraftForDay(state, targetDay);
        }
        let applied = 0;
        document.querySelectorAll('#mdlOcrTableWrap tbody tr').forEach((tr, idx) => {
          const item = extractedRows[idx];
          if (!item || !item.empCode) return;
          const stVal = tr.querySelector('.ocr-st').value.trim().toUpperCase();
          const mVal = tr.querySelector('.ocr-m').value.trim();
          const nVal = tr.querySelector('.ocr-n').value.trim();
          const aVal = tr.querySelector('.ocr-a').value.trim();
          const wVal = tr.querySelector('.ocr-w').value.trim();
          const cur = VlxUI.draftDayMap[item.empCode] || {};
          VlxUI.draftDayMap[item.empCode] = {
            ...cur,
            status: stVal || (mVal || nVal || aVal ? 'K' : ''),
            otMorning: mVal,
            otNoon: nVal,
            otAfternoon: aVal,
            workText: wVal,
            misaLocation: '',
            locPm: '',
          };
          applied++;
        });
        setDirty(true);
        ctx.closeModal();
        renderVlxDayStrip(state);
        renderVlxDailyTable(state);
        ctx.toast(`Đã đổ ${applied} dòng AI vào Ngày ${targetDay} (bấm Lưu ngày để ghi nhận)!`);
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
      <div class="field" style="border:1px dashed var(--kv-border);border-radius:8px;padding:8px;margin-bottom:8px">
        <label>👥 Nhập file danh sách nhân sự (.json, lưu trên máy này)</label>
        <input type="file" id="mdlStaffFile" accept=".json,application/json" />
        <div id="mdlStaffStatus" class="hint"></div>
      </div>
      <p class="hint">${curWorkers.filter((w) => w.active !== false).length} nhân sự đang bật. Bạn có thể tìm và bật thêm nhân sự từ danh sách ${pool.length} NV Nhà máy VLXD:</p>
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
      $('mdlStaffFile').addEventListener('change', async (ev) => {
        const f = ev.target.files && ev.target.files[0];
        if (!f) return;
        try {
          const data = JSON.parse(await f.text());
          const list = Array.isArray(data) ? { defaultWorkers: data, extraWorkersPool: [] } : data;
          const ok = (w) => w && w.empCode && w.name;
          const def = (list.defaultWorkers || []).filter(ok);
          const extra = (list.extraWorkersPool || []).filter(ok);
          if (!def.length) throw new Error('File không có danh sách defaultWorkers (cần empCode và name).');
          localStorage.setItem('kv_staff_master_v1', JSON.stringify({ defaultWorkers: def, extraWorkersPool: extra }));
          root.VlxMasterData.defaultWorkers = def;
          root.VlxMasterData.extraWorkersPool = extra;
          const nextSettings = clone(state.vlxSettings);
          const have = new Set((nextSettings.workers || []).map((w) => w.empCode));
          nextSettings.workers = [...(nextSettings.workers || []), ...def.filter((w) => !have.has(w.empCode)).map(clone)];
          const nextState = await root.KhoanCongStorage.saveVlxSettings({
            monthKey: ctx.currentMonthKey(), vlxSettings: nextSettings, currentState: state,
          });
          ctx.setState(nextState);
          ctx.closeModal();
          ctx.renderAll();
          ctx.toast(`Đã nhập ${def.length} nhân sự (+${extra.length} trong danh sách mở rộng).`);
        } catch (err) {
          $('mdlStaffStatus').textContent = '❌ ' + err.message;
        }
      });
      $('mdlPoolSearch').addEventListener('input', () => {
        const q = stripVn($('mdlPoolSearch').value);
        const toks = q ? q.split(' ') : [];
        document.querySelectorAll('#mdlPoolList [data-pool-txt]').forEach((row) => {
          const hay = stripVn(row.dataset.poolTxt);
          row.style.display = !toks.length || toks.every((t) => hay.includes(t)) ? 'flex' : 'none';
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

    if ($('vlxApprovalBar')) {
      $('vlxApprovalBar').addEventListener('click', async (e) => {
        const btn = e.target.closest('[data-vlx-appr-act]');
        if (!btn) return;
        const act = btn.dataset.vlxApprAct;
        const state = ctx.getState();
        const ses = (ctx.getSession && ctx.getSession()) || {};
        const actor = ses.operatorName || ses.username || 'Cán bộ';
        const cur = clone((state.vlxApprovals && state.vlxApprovals[String(VlxUI.selectedDay)]) || {});
        const nowIso = new Date().toISOString();
        try {
          let targetDays = [VlxUI.selectedDay];
          let nextAppr = { ...cur };
          if (act === 'submit') {
            nextAppr = { ...cur, status: 'submitted', foremanBy: actor, foremanAt: nowIso };
          } else if (act === 'approve') {
            nextAppr = { ...cur, status: 'approved', foremanBy: cur.foremanBy || 'Nguyễn Thanh Tùng', gdnmBy: actor, gdnmAt: nowIso };
          } else if (act === 'approve_all') {
            targetDays = String(btn.dataset.days || '').split(',').map(Number).filter(Boolean);
            nextAppr = { ...cur, status: 'approved', foremanBy: cur.foremanBy || 'Nguyễn Thanh Tùng', gdnmBy: actor, gdnmAt: nowIso };
          } else if (act === 'reconcile') {
            nextAppr = { ...cur, status: 'reconciled', foremanBy: cur.foremanBy || 'Nguyễn Thanh Tùng', gdnmBy: cur.gdnmBy || 'Nguyễn Bảo Lai', accBy: actor, accAt: nowIso };
          } else if (act === 'reopen') {
            nextAppr = { ...cur, status: 'draft' };
          }
          const nextState = await root.KhoanCongStorage.setVlxApproval({
            monthKey: ctx.currentMonthKey(),
            days: targetDays,
            approval: nextAppr,
            currentState: state,
          });
          ctx.setState(nextState);
          ctx.renderAll();
          ctx.toast(`Đã cập nhật trạng thái ký duyệt ngày ${targetDays.join(', ')}!`);
        } catch (err) { ctx.toast(err.message, true); }
      });
    }

    $('vlxTeamFilters').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-vlx-team]');
      if (!btn) return;
      VlxUI.teamFilter = btn.dataset.vlxTeam;
      document.querySelectorAll('#vlxTeamFilters [data-vlx-team]').forEach((b) => b.classList.toggle('active', b === btn));
      renderVlxDailyTable(ctx.getState());
    });

    if ($('chkVlxShowAllowances')) {
      $('chkVlxShowAllowances').addEventListener('change', (e) => {
        VlxUI.showAllowances = e.target.checked;
        renderVlxDailyTable(ctx.getState());
      });
    }

    $('vlxDailyWrap').addEventListener('click', (e) => {
      const stBtn = e.target.closest('[data-vlx-st]');
      if (stBtn) {
        if (stBtn.disabled) return;
        const emp = stBtn.dataset.emp;
        const val = stBtn.dataset.vlxSt;
        if (!VlxUI.draftDayMap[emp]) VlxUI.draftDayMap[emp] = {};
        VlxUI.draftDayMap[emp].status = VlxUI.draftDayMap[emp].status === val ? '' : val;
        setDirty(true);
        renderVlxDailyTable(ctx.getState());
        return;
      }
      const ntBtn = e.target.closest('[data-vlx-nt-toggle]');
      if (ntBtn) {
        if (ntBtn.disabled) return;
        const emp = ntBtn.dataset.vlxNtToggle;
        if (!VlxUI.draftDayMap[emp]) VlxUI.draftDayMap[emp] = { status: 'X' };
        const r = VlxUI.draftDayMap[emp];
        if (r.locPm === 'Xưởng nội thất') {
          r.locPm = '';
          r.pmSplit = false;
          r.workText = String(r.workText || '').replace(/\s*\(\s*NT\s*\)/ig, '').trim();
        } else {
          r.locPm = 'Xưởng nội thất';
          r.pmSplit = true;
          if (!/\(\s*nt\s*\)/i.test(r.workText || '')) {
            r.workText = [r.workText, '(NT)'].filter(Boolean).join(' ');
          }
        }
        setDirty(true);
        renderVlxDailyTable(ctx.getState());
        return;
      }
      const otBtn = e.target.closest('[data-vlx-ot-pick]');
      if (otBtn && !otBtn.disabled) {
        openOtPickerModal(otBtn.dataset.vlxOtPick);
        return;
      }
      const locBtn = e.target.closest('[data-vlx-loc-pick]');
      if (locBtn && !locBtn.disabled) {
        openLocationPickerModal(locBtn.dataset.vlxLocPick, null);
        return;
      }
      const copyBtn = e.target.closest('[data-vlx-copy-above]');
      if (copyBtn && !copyBtn.disabled) {
        if (copyRowFromAbove(ctx.getState(), copyBtn.dataset.vlxCopyAbove)) {
          setDirty(true);
          renderVlxDailyTable(ctx.getState());
        } else {
          ctx.toast('Dòng phía trên chưa có dữ liệu để chép.', true);
        }
      }
    });

    if (root.KvCombo) {
      const master = () => root.VlxMasterData || { misaLocations: [], vehiclesCatalog: [] };
      root.KvCombo.register('vlxVehicle', {
        clearLabel: '— Không dùng phương tiện —',
        options: () => (master().vehiclesCatalog || []).map((v) => ({
          value: v.id,
          label: `${v.shortCodes[0]} · ${v.typeName}`,
          hint: `${v.plate} → ${v.misaLocation}${v.provisional ? ' (tạm gán)' : ''}`,
          keywords: `${v.shortCodes.join(' ')} ${v.plate} ${v.label} ${v.misaLocation}`,
        })),
        onPick: (inp, opt) => {
          const emp = inp.dataset.emp;
          if (!VlxUI.draftDayMap[emp]) VlxUI.draftDayMap[emp] = {};
          const r = VlxUI.draftDayMap[emp];
          const oldVeh = (r.vehicleCodes || []).map(vehicleById).filter(Boolean);
          if (!opt) {
            r.vehicleCodes = [];
            if (oldVeh.length && oldVeh.some((v) => v.misaLocation === r.misaLocation)) {
              r.misaLocation = '';
              r.provisional = false;
              r.provisionalNote = '';
            }
          } else {
            const v = vehicleById(opt.value);
            r.vehicleCodes = [opt.value];
            // Chưa chọn địa điểm (hoặc địa điểm đang theo xe cũ) thì lấy địa điểm của xe.
            if (v && (!r.misaLocation || oldVeh.some((o) => o.misaLocation === r.misaLocation))) {
              r.misaLocation = v.misaLocation;
              r.provisional = Boolean(v.provisional);
              r.provisionalNote = v.provisional ? (v.provisionalNote || '') : '';
            }
            if (!r.status) r.status = 'X';
          }
          setDirty(true);
          renderVlxDailyTable(ctx.getState());
        },
      });
      root.KvCombo.register('vlxLocation', {
        clearLabel: '— Để trống (tự nhận theo xe / ghi chú) —',
        options: () => (master().misaLocations || []).map((l) => ({ value: l, label: l })),
        onPick: (inp, opt) => {
          const emp = inp.dataset.emp;
          if (!VlxUI.draftDayMap[emp]) VlxUI.draftDayMap[emp] = {};
          const r = VlxUI.draftDayMap[emp];
          r.misaLocation = opt ? opt.value : '';
          if (r.locPm && r.locPm === r.misaLocation) { r.locPm = ''; r.pmSplit = false; }
          if (opt && !r.status) r.status = 'X';
          setDirty(true);
          renderVlxDailyTable(ctx.getState());
        },
      });
    }

    $('vlxDailyWrap').addEventListener('input', (e) => {
      const inp = e.target;
      const emp = inp.dataset && inp.dataset.emp;
      if (!emp) return;
      if (inp.dataset.kvCombo) return; // Ô chọn có tìm kiếm chỉ ghi khi người dùng chọn xong.
      if (inp.value === '__other__') return; // "giờ khác…" mở hộp thoại ở sự kiện change.
      if (!VlxUI.draftDayMap[emp]) VlxUI.draftDayMap[emp] = {};
      const r = VlxUI.draftDayMap[emp];
      if (inp.classList.contains('vlx-in-otM')) r.otMorning = inp.value;
      else if (inp.classList.contains('vlx-in-otN')) r.otNoon = inp.value;
      else if (inp.classList.contains('vlx-in-otA')) r.otAfternoon = inp.value;
      else if (inp.classList.contains('vlx-in-customIn')) r.customIn = inp.value;
      else if (inp.classList.contains('vlx-in-customOut')) r.customOut = inp.value;
      else if (inp.classList.contains('vlx-in-eat')) r.eatCount = inp.value === '' ? null : Number(inp.value);
      else if (inp.classList.contains('vlx-in-ctxa')) r.ctXa = Number(inp.value || 0);
      else if (inp.classList.contains('vlx-in-sokm')) r.soKm = Number(inp.value || 0);
      else if (inp.classList.contains('vlx-in-ctxasang')) r.ctXaSang = Number(inp.value || 0);
      else if (inp.classList.contains('vlx-in-pcansang')) r.pcAnSang = Number(inp.value || 0);
      else if (inp.classList.contains('vlx-in-work')) {
        // Công việc / ghi chú giờ tách riêng: không xóa phương tiện và địa điểm đã chọn.
        r.workText = inp.value;
      }
      setDirty(true);
    });

    $('vlxDailyWrap').addEventListener('change', (e) => {
      const inp = e.target;
      if (inp.classList.contains('vlx-ot-sel')) {
        if (inp.value === '__other__') {
          const emp = inp.dataset.emp;
          renderVlxDailyTable(ctx.getState());
          openOtPickerModal(emp);
          return;
        }
        const r = VlxUI.draftDayMap[inp.dataset.emp];
        if (r && inp.value && !r.status) r.status = 'X';
        renderVlxDailyTable(ctx.getState());
      } else if (inp.classList.contains('vlx-in-work')) {
        renderVlxDailyTable(ctx.getState());
      } else if (inp.classList.contains('vlx-chk-acc')) {
        const emp = inp.dataset.emp;
        if (!VlxUI.draftDayMap[emp]) VlxUI.draftDayMap[emp] = {};
        VlxUI.draftDayMap[emp].checkedByAcc = inp.checked;
        setDirty(true);
      }
    });

    $('btnVlxMarkAllX').addEventListener('click', () => {
      if (isDayLockedForForeman(ctx.getState(), VlxUI.selectedDay)) {
        return ctx.toast('Ngày này đã được GĐ Nhà máy duyệt khóa. Liên hệ GĐNM/Kế toán để mở khóa.', true);
      }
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
      if (isDayLockedForForeman(ctx.getState(), VlxUI.selectedDay)) {
        return ctx.toast('Ngày này đã được GĐ Nhà máy duyệt khóa.', true);
      }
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

    if ($('btnVlxLoadDecSeed')) {
      $('btnVlxLoadDecSeed').addEventListener('click', () => {
        ctx.openCustomModal(
          'Xác nhận nạp lại dữ liệu 24 tờ scan T12 (01–08/12/2026)',
          `<p style="margin:0 0 12px;font-size:13.5px">Thao tác này sẽ nạp và <strong>ghi đè dữ liệu chấm công các ngày 01/12–08/12/2026</strong> bằng bộ gốc 264 bản ghi từ 24 tờ scan tháng 12.</p>
          <div style="display:flex;gap:8px;justify-content:flex-end">
            <button type="button" class="btn btn-outline" id="btnCancelDecSeed">Hủy</button>
            <button type="button" class="btn btn-primary" id="btnConfirmDecSeed">Xác nhận nạp dữ liệu</button>
          </div>`,
          () => {
            $('btnCancelDecSeed').addEventListener('click', () => ctx.closeModal());
            $('btnConfirmDecSeed').addEventListener('click', async () => {
              $('btnConfirmDecSeed').disabled = true;
              try {
                const res = await fetch('./data/dec2026_vlx_01_08.json');
                if (!res.ok) throw new Error('Không tìm thấy gói dữ liệu 24 tờ scan T12.');
                const payload = await res.json();
                root.KhoanCongStorage.seedVlxLocalMonth({ ...payload, force: true });
                const nextState = await root.KhoanCongStorage.saveVlxBatchDays({
                  monthKey: '2026-12',
                  daysMap: payload.vlxAttendance,
                  summaryText: 'Nạp dữ liệu chuẩn 24 trang scan T12 (01/12–08/12/2026)',
                  currentState: ctx.getState(),
                });
                ctx.closeModal();
                if (ctx.currentMonthKey() === '2026-12') {
                  ctx.setState(nextState);
                  ensureDraftForDay(nextState, VlxUI.selectedDay);
                  ctx.renderAll();
                }
                ctx.toast('Đã nạp đầy đủ 264 bản ghi của 24 tờ scan Tháng 12 (01/12–08/12/2026)!');
              } catch (err) {
                $('btnConfirmDecSeed').disabled = false;
                ctx.toast(err.message, true);
              }
            });
          }
        );
      });
    }

    if ($('btnVlxAiOcr')) {
      $('btnVlxAiOcr').addEventListener('click', openAiOcrModal);
    }

    $('btnVlxSaveDay').addEventListener('click', async () => {
      try {
        const state = ctx.getState();
        if (isDayLockedForForeman(state, VlxUI.selectedDay)) {
          return ctx.toast('Ngày này đã được GĐ Nhà máy duyệt khóa.', true);
        }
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

    if ($('vlxCongShiftModeSelect')) {
      $('vlxCongShiftModeSelect').addEventListener('change', async () => {
        const state = ctx.getState();
        const nextSettings = clone(state.vlxSettings);
        nextSettings.shiftRules.congShiftMode = $('vlxCongShiftModeSelect').value;
        const nextState = await root.KhoanCongStorage.saveVlxSettings({
          monthKey: ctx.currentMonthKey(),
          vlxSettings: nextSettings,
          currentState: state,
        });
        ctx.setState(nextState);
        renderVlxExportTab(nextState);
      });
    }

    if ($('vlxPreviewTabs')) {
      $('vlxPreviewTabs').addEventListener('click', (e) => {
        const btn = e.target.closest('[data-vlx-pv]');
        if (!btn) return;
        VlxUI.previewTab = btn.dataset.vlxPv;
        document.querySelectorAll('#vlxPreviewTabs [data-vlx-pv]').forEach((b) => b.classList.toggle('active', b === btn));
        if (VlxUI.lastPlan) renderVlxPreviewSection(VlxUI.lastPlan);
      });
    }

    const handleQuickMapClick = (e) => {
      const btn = e.target.closest('[data-vlx-quick-map]');
      if (btn) openLocationPickerModal(null, btn.dataset.vlxQuickMap);
    };
    $('vlxExportWarningsWrap').addEventListener('click', handleQuickMapClick);
    if ($('vlxProvisionalWrap')) $('vlxProvisionalWrap').addEventListener('click', handleQuickMapClick);

    $('btnVlxExportTimekeeper').addEventListener('click', async () => {
      try {
        const plan = VlxUI.lastPlan;
        if (!plan || plan.punchRows.length === 0) return ctx.toast('Không có dữ liệu giờ chấm công để xuất ở File 2.', true);
        const res = await fetch('./template/mau_misa_timekeeper_slim.xlsx');
        if (!res.ok) throw new Error('Không tải được tệp mẫu MISA Dữ liệu chấm công.');
        const tplBuf = await res.arrayBuffer();
        const outBytes = await root.VlxTimeEngine.exportMisaTimekeeperXlsx(tplBuf, plan.punchRows);
        const mm = pad2(plan.month);
        downloadBinary(outBytes, `VLXD_T${mm}_${plan.year}_2_Du_Lieu_Cham_Cong_MISA.xlsx`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        ctx.toast(`Đã xuất File 2 (${plan.punchRows.length} mốc giờ chấm công chuẩn MISA)!`);
      } catch (err) { ctx.toast(err.message, true); }
    });

    $('btnVlxExportShift').addEventListener('click', async () => {
      try {
        const plan = VlxUI.lastPlan;
        if (!plan || plan.shiftChanges.length === 0) return ctx.toast('Không có nhân sự cần đổi phân ca ở File 1.', true);
        const res = await fetch('./template/mau_misa_phan_ca.xlsx');
        if (!res.ok) throw new Error('Không tải được tệp mẫu MISA Bảng phân ca.');
        const tplBuf = await res.arrayBuffer();
        const outBytes = await root.VlxTimeEngine.exportMisaShiftXlsx(tplBuf, plan);
        const mm = pad2(plan.month);
        downloadBinary(outBytes, `VLXD_T${mm}_${plan.year}_1_Bang_Phan_Ca_MISA.xlsx`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        ctx.toast(`Đã xuất File 1: Bảng phân ca chuẩn MISA (${plan.shiftChanges.length} ngày-NV)!`);
      } catch (err) { ctx.toast(err.message, true); }
    });

    if ($('btnVlxExportDetail')) {
      $('btnVlxExportDetail').addEventListener('click', async () => {
        try {
          const plan = VlxUI.lastPlan;
          if (!plan || plan.detailRows.length === 0) return ctx.toast('Không có dữ liệu ca chi tiết để xuất ở File 3.', true);
          const res = await fetch('./template/mau_misa_bang_cong_chi_tiet_slim.xlsx');
          if (!res.ok) throw new Error('Không tải được tệp mẫu MISA Bảng chấm công chi tiết 14 cột.');
          const tplBuf = await res.arrayBuffer();
          const outBytes = await root.VlxTimeEngine.exportMisaTimesheetDetailXlsx(tplBuf, plan.detailRows);
          const mm = pad2(plan.month);
          downloadBinary(outBytes, `VLXD_T${mm}_${plan.year}_3_Bang_Cham_Cong_Chi_Tiet_14Cot_MISA.xlsx`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
          ctx.toast(`Đã xuất File 3: Bảng chấm công chi tiết 14 cột MISA (${plan.detailRows.length} dòng ca)!`);
        } catch (err) { ctx.toast(err.message, true); }
      });
    }

    $('btnVlxExportSummary').addEventListener('click', async () => {
      try {
        const state = ctx.getState();
        const outBuf = await root.VlxTimeEngine.exportVlxSummaryWorkbook({
          year: state.year,
          month: state.month,
          vlxSettings: state.vlxSettings,
          vlxAttendance: state.vlxAttendance,
          vlxApprovals: state.vlxApprovals,
          plan: VlxUI.lastPlan,
        });
        downloadBinary(outBuf, `Bang Cham Cong Va Ghi Chu Tam Gan VLXD T${pad2(state.month)}.${state.year}.xlsx`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        ctx.toast('Đã xuất Bảng tổng hợp 4 Sheet (kèm Sheet Ghi chú tạm gán chờ chuẩn hóa)!');
      } catch (err) { ctx.toast(err.message, true); }
    });

    $('btnVlxAddAlias').addEventListener('click', () => {
      const state = ctx.getState();
      state.vlxSettings.aliases.unshift({ alias: '', misaLocation: '', locPm: '', provisional: false, note: '' });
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
        const locPms = [...document.querySelectorAll('.vlx-al-locpm')];
        const provs = [...document.querySelectorAll('.vlx-al-prov')];
        const notes = [...document.querySelectorAll('.vlx-al-note')];
        const nextAliases = keys.map((k, i) => ({
          ...(state.vlxSettings.aliases[i] || {}),
          alias: k.value.trim(),
          misaLocation: locs[i].value.trim(),
          locPm: locPms[i] ? locPms[i].value.trim() : '',
          provisional: provs[i] ? provs[i].checked : false,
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
    if ($('vlxExpFromDay')) delete $('vlxExpFromDay').dataset.init;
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
