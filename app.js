const Engine = window.KhoanCongEngine;
const Storage = window.KhoanCongStorage;

let state = null;
let session = null; // { role: 'foreman'|'qc'|'accountant', operatorName: string }
let selectedDay = 1;
let diamFilter = 'all';
let pipeMode = 'preset'; // 'preset' | 'custom'
let shiftMode = 'full';  // 'full' | 'split'
let selectedCrew = new Set();
let amCrew = new Set();
let pmCrew = new Set();
let loadMonthSeq = 0;

const $ = (id) => document.getElementById(id);

function foldSearch(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/(\d),(\d)/g, '$1.$2')
    .replace(/[-_/()[\]·]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function matchesSearchTokens(haystack, query) {
  const q = foldSearch(query);
  if (!q) return true;
  const h = foldSearch(haystack);
  return q.split(' ').every((tok) => h.includes(tok));
}

function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function fmtNum(n, dec = 0) {
  const num = Number(n || 0);
  return num.toLocaleString('vi-VN', { minimumFractionDigits: dec, maximumFractionDigits: dec });
}

function toast(msg, isErr = false) {
  const el = $('toast');
  el.textContent = msg;
  el.className = isErr ? 'toast err' : 'toast';
  clearTimeout(window.__toastTimer);
  window.__toastTimer = setTimeout(() => el.classList.add('hidden'), 3600);
}

function currentMonthKey() {
  return $('monthInput').value;
}

function isAccountant() {
  return session && session.role === 'accountant';
}
function isQC() {
  return session && session.role === 'qc';
}
function isForeman() {
  return session && session.role === 'foreman';
}

function statusMeta(st) {
  switch (st) {
    case 'approved': return { text: 'QC đã duyệt', cls: 'tag-ok', dayCls: 'st-approved' };
    case 'pending':  return { text: 'Chờ QC duyệt', cls: 'tag-info', dayCls: 'st-pending' };
    case 'rejected': return { text: 'QC trả lại', cls: 'tag-err', dayCls: 'st-rejected' };
    default:         return { text: 'Nháp (chưa gửi)', cls: 'tag-warn', dayCls: 'st-draft' };
  }
}

function syncMonthControls(mk) {
  if (!mk) return;
  $('monthInput').value = mk;
  const [yy, mm] = String(mk).split('-');
  if (mm && $('monthNumSelect')) $('monthNumSelect').value = mm;
  if (yy && $('yearNumSelect')) {
    if (![...$('yearNumSelect').options].some((o) => o.value === yy)) {
      const opt = document.createElement('option');
      opt.value = yy;
      opt.textContent = yy;
      $('yearNumSelect').appendChild(opt);
    }
    $('yearNumSelect').value = yy;
  }
}

async function loadMonth(monthKey, opts = {}) {
  const mySeq = ++loadMonthSeq;
  const silent = Boolean(opts && opts.silent);
  syncMonthControls(monthKey);
  const banner = $('monthLoadingBanner');
  const mainEl = document.querySelector('main.container');
  if (!silent) {
    const [yy, mm] = String(monthKey || '').split('-');
    if (banner) {
      banner.textContent = `⏳ Đang tải dữ liệu Tháng ${mm || ''}/${yy || ''}...`;
      banner.classList.remove('hidden');
    }
    if (mainEl) mainEl.classList.add('is-loading-month');
  }
  try {
    const nextState = await Storage.loadState(monthKey);
    if (mySeq !== loadMonthSeq) return;
    state = nextState;
    syncMonthControls(state.monthKey);
    if (selectedDay > state.calc.daysInMonth) selectedDay = 1;
    const activeWorkers = state.workers.filter((w) => w.active !== false);
    const syncCrewSet = (set) => {
      if (set.size === 0) activeWorkers.forEach((w) => set.add(w.id));
      else {
        const filtered = [...set].filter((id) => activeWorkers.some((w) => w.id === id));
        set.clear();
        (filtered.length ? filtered : activeWorkers.map((w) => w.id)).forEach((id) => set.add(id));
      }
    };
    syncCrewSet(selectedCrew);
    syncCrewSet(amCrew);
    syncCrewSet(pmCrew);
    if (window.VlxUI) window.VlxUI.onMonthLoaded(state);
    applyRoleAccess();
    if (tabParam) {
      const targetBtn = document.querySelector(`.tab[data-tab="${tabParam}"]`);
      if (targetBtn && !targetBtn.classList.contains('hidden')) switchTab(tabParam);
    }
    renderAll();
  } finally {
    if (mySeq === loadMonthSeq) {
      if (banner) banner.classList.add('hidden');
      if (mainEl) mainEl.classList.remove('is-loading-month');
    }
  }
}

function applyRoleAccess() {
  const roleInfo = session ? Engine.ROLE_META[session.role] : null;
  const opName = session && session.operatorName ? session.operatorName : '';
  const hasPrefix = /^(Quản đốc|QC|GĐ Nhà máy|Kế toán)\b/i.test(opName);
  $('currentRoleLabel').textContent = roleInfo
    ? (hasPrefix ? opName : `${roleInfo.short}${opName ? ` · ${opName}` : ''}`)
    : 'Đăng nhập';

  const acc = isAccountant();
  $('tabBtnBravo').classList.toggle('hidden', !acc);
  $('tabBtnPayroll').classList.toggle('hidden', !acc);
  $('tabBtnSettings').classList.toggle('hidden', !acc);
  if ($('tabBtnVlxExport')) $('tabBtnVlxExport').classList.toggle('hidden', !acc);

  // QC starts on Calendar tab; Foreman starts on Daily tab
  const activeTabBtn = document.querySelector('.tab.active');
  if (!activeTabBtn || activeTabBtn.classList.contains('hidden')) {
    switchTab(isQC() ? 'calendar' : 'daily');
  }
}

function renderAll() {
  if (!state) return;
  renderSyncBadge();
  renderReminderBanner();
  renderStatsGrid();
  renderDayStrip();
  renderCrewChips();
  renderPipeSelect();
  renderDayEntries();
  renderQuickDayExcel();
  renderDayHistory();
  renderCalendarGrid();
  renderFullExcel();
  renderAuditHistory();
  renderWorkflowAndGuide();
  if (isAccountant()) {
    renderReconcile();
    renderPayroll();
    renderSettings();
  }
  if (window.VlxUI) window.VlxUI.render(state);
}

function renderSyncBadge() {
  const isGas = state.mode === 'google_sheets';
  const badge = $('syncModeBadge');
  badge.textContent = isGas ? 'Đồng bộ Google Sheets' : 'Lưu trên máy';
  badge.className = isGas ? 'kv-sync-pill synced' : 'kv-sync-pill';
  $('gasStatusHint').textContent = isGas ? 'Đang kết nối Google Sheets (đa thiết bị)' : 'Đang lưu Local trên trình duyệt';
  $('gasUrlInput').value = Storage.getApiUrl();
}

function renderReminderBanner() {
  const now = new Date();
  const todayDay = now.getDate();
  const rDays = (state.settings && state.settings.reminderDays) || [26, 27];
  const el = $('reminderBanner');
  if (rDays.includes(todayDay)) {
    const emailTxt = state.settings.accountantEmail ? ` (${esc(state.settings.accountantEmail)})` : '';
    el.innerHTML = `<div><strong>Nhắc lịch kỳ ngày ${todayDay} hàng tháng:</strong> Đã đến kỳ Kế toán${emailTxt} kết xuất file thành phẩm từ <strong>Bravo</strong> để đối chiếu và tính lương tháng ${state.month}/${state.year}.</div>
      ${isAccountant() ? '<button type="button" class="btn btn-accent btn-sm" id="btnJumpBravo">Đi tới Đối chiếu Bravo</button>' : ''}`;
    el.classList.remove('hidden');
    const jump = $('btnJumpBravo');
    if (jump) jump.addEventListener('click', () => switchTab('bravo'));
  } else {
    el.classList.add('hidden');
  }
}

function renderStatsGrid() {
  const activeTabBtn = document.querySelector('.tab.active');
  const curTab = activeTabBtn ? activeTabBtn.dataset.tab : 'daily';
  if ((curTab === 'vlx_daily' || curTab === 'vlx_export') && window.VlxTimeEngine) {
    const att = state.vlxAttendance || {};
    const apprs = state.vlxApprovals || {};
    const workers = ((state.vlxSettings && state.vlxSettings.workers) || []).filter((w) => w.active !== false);
    const dayKeys = Object.keys(att).filter((dk) => Object.values(att[dk] || {}).some((r) => r && (r.status || r.otMorning || r.otNoon || r.otAfternoon)));
    let totalCong = 0, totalOtMin = 0, approvedVlxDays = 0, submittedVlxDays = 0;
    dayKeys.forEach((dk) => {
      const apSt = (apprs[dk] && apprs[dk].status) || 'draft';
      if (apSt === 'approved' || apSt === 'reconciled') approvedVlxDays++;
      else if (apSt === 'submitted') submittedVlxDays++;
      workers.forEach((w) => {
        const r = att[dk] && att[dk][w.empCode];
        if (!r) return;
        if (r.status === 'X' || r.status === 'P' || r.status === 'L' || r.status === 'CT') totalCong += 1;
        else if (r.status === 'S' || r.status === 'C') totalCong += 0.5;
        totalOtMin += (window.VlxTimeEngine.parseOtRange(r.otMorning, 'morning').durationMin || 0)
          + (window.VlxTimeEngine.parseOtRange(r.otNoon, 'noon').durationMin || 0)
          + (window.VlxTimeEngine.parseOtRange(r.otAfternoon, 'afternoon').durationMin || 0);
      });
    });
    const misaTxt = state.vlxMisaCache
      ? `${fmtNum(state.vlxMisaCache.rowCount)} lượt (${state.vlxMisaCache.empCount} NV)`
      : 'Chưa nạp file MISA';
    $('statsGrid').innerHTML = `
      <div class="stat-card">
        <div class="stat-title">Số ngày chấm công VLXD</div>
        <div class="stat-value">${dayKeys.length} ngày · ${workers.length} NV</div>
        <div class="stat-desc">Kỳ tháng ${state.month}/${state.year} (4 tổ đội VLXD)</div>
      </div>
      <div class="stat-card">
        <div class="stat-title">Tổng công &amp; Giờ tăng ca</div>
        <div class="stat-value">${fmtNum(totalCong, 1)} công · ${fmtNum(totalOtMin / 60, 1)}h OT</div>
        <div class="stat-desc">Tự tách chuẩn 3 khung giờ MISA</div>
      </div>
      <div class="stat-card">
        <div class="stat-title">Tiến độ GĐ Nhà máy duyệt</div>
        <div class="stat-value">${approvedVlxDays}/${dayKeys.length} ngày</div>
        <div class="stat-desc">Quản đốc đã ký chờ duyệt: ${submittedVlxDays} ngày</div>
      </div>
      <div class="stat-card">
        <div class="stat-title">Dữ liệu đối chiếu MISA</div>
        <div class="stat-value">${esc(misaTxt)}</div>
        <div class="stat-desc">Xuất đủ 3 mẫu MAU_1 · MAU_2 · MAU_3</div>
      </div>
    `;
    return;
  }

  const payrollOnlyApproved = curTab === 'payroll' && $('chkOnlyApprovedPayroll') && $('chkOnlyApprovedPayroll').checked;
  const s = payrollOnlyApproved ? getPayrollCalc().summary : state.calc.summary;
  const ap = state.calc.approvalStats;
  const rec = state.reconciliation;

  if (!isAccountant()) {
    // Storekeeper / Foreman & QC DO NOT see unit prices or money!
    const quota = Number(s.quotaMeters || 1560);
    const pct = quota > 0 ? Math.min(100, Math.round((s.totalMeters / quota) * 100)) : 0;
    const remain = Math.max(0, quota - s.totalMeters);
    const quotaTxt = s.overMeters > 0
      ? `Vượt ĐM (${fmtNum(quota)}m): <strong>+${fmtNum(s.overMeters, 2)} m</strong>`
      : `Còn ${fmtNum(remain, 2)} m đạt ĐM ${fmtNum(quota)} m (${pct}%)`;
    $('statsGrid').innerHTML = `
      <div class="stat-card">
        <div class="stat-title">Tổng số cống đã nhập</div>
        <div class="stat-value">${fmtNum(s.totalQty)} cái</div>
        <div class="stat-desc">${ap.daysWithData} ngày có sản lượng trong tháng ${state.month}/${state.year}</div>
      </div>
      <div class="stat-card">
        <div class="stat-title">Tổng mét dài &amp; Tiến độ vượt ĐM</div>
        <div class="stat-value">${fmtNum(s.totalMeters, 2)} m</div>
        <div class="stat-desc">QC duyệt: ${fmtNum(ap.approvedMeters, 2)} m · ${quotaTxt}</div>
        <div class="kv-quota-bar-wrap"><div class="kv-quota-bar-fill ${s.overMeters > 0 ? 'over' : ''}" style="width:${pct}%"></div></div>
      </div>
      <div class="stat-card">
        <div class="stat-title">Tiến độ QC / GĐ duyệt</div>
        <div class="stat-value">${ap.approvedDays}/${ap.daysWithData} ngày</div>
        <div class="stat-desc">Chờ duyệt: ${ap.pendingDays} · Trả lại: ${ap.rejectedDays} · Nháp: ${ap.draftDays}</div>
      </div>
      <div class="stat-card">
        <div class="stat-title">Lịch nhắc kết xuất Bravo</div>
        <div class="stat-value">Ngày ${(state.settings.reminderDays || [26, 27]).join(' – ')}</div>
        <div class="stat-desc">Nhắc qua email cho Kế toán hàng tháng</div>
      </div>
    `;
    return;
  }

  const recText = rec
    ? (rec.diffDays === 0 ? `Khớp 100% (${rec.matchedDays} ngày)` : `Lệch ${rec.diffDays} ngày (${rec.deltaQty > 0 ? '+' : ''}${rec.deltaQty} cái)`)
    : 'Chưa upload Bravo';
  const partCnt = s.participatingWorkers ?? state.workers.filter((w) => w.active !== false).length;
  const bonusDesc = s.overMeters > 0
    ? `Thưởng vượt: ${fmtNum(s.totalBonus)} đ (÷ ${partCnt} người có công = ${fmtNum(s.bonusPerWorker)} đ/người)`
    : `Thưởng vượt: 0 đ · Sàn tối thiểu: ${fmtNum(s.minMonthlyWage)} đ/người`;
  const filterNote = payrollOnlyApproved ? ' · Đang lọc ngày QC duyệt' : '';
  $('statsGrid').innerHTML = `
    <div class="stat-card">
      <div class="stat-title">Sản lượng &amp; Mét dài${filterNote}</div>
      <div class="stat-value">${fmtNum(s.totalQty)} cái · ${fmtNum(s.totalMeters, 2)} m</div>
      <div class="stat-desc">QC đã duyệt: ${fmtNum(ap.approvedDays)}/${ap.daysWithData} ngày (${fmtNum(ap.approvedMeters, 2)} m)</div>
    </div>
    <div class="stat-card">
      <div class="stat-title">Tiền khoán tháng${payrollOnlyApproved ? ' (đã duyệt)' : ' (tạm tính)'}</div>
      <div class="stat-value">${fmtNum(s.totalAmount)} đ</div>
      <div class="stat-desc">Đã duyệt hiệu lực: ${fmtNum(ap.approvedAmount)} đ</div>
    </div>
    <div class="stat-card">
      <div class="stat-title">Vượt định mức (${fmtNum(s.quotaMeters)}m)</div>
      <div class="stat-value">${s.overMeters > 0 ? `+${fmtNum(s.overMeters, 2)} m` : 'Chưa vượt'}</div>
      <div class="stat-desc">${bonusDesc}</div>
    </div>
    <div class="stat-card">
      <div class="stat-title">Đối chiếu Bravo</div>
      <div class="stat-value">${esc(recText)}</div>
      <div class="stat-desc">Lịch nhắc mail: ngày ${(state.settings.reminderDays || [26, 27]).join(', ')}</div>
    </div>
  `;
}

function renderDayStrip() {
  const numDays = state.calc.daysInMonth;
  let html = '';
  for (let d = 1; d <= numDays; d++) {
    const dayEntries = state.entries.filter((e) => Number(e.day) === d);
    const qty = dayEntries.reduce((s, e) => s + Number(e.qty), 0);
    const appr = state.approvals[String(d)] || { status: 'draft' };
    const st = qty > 0 ? statusMeta(appr.status) : { dayCls: '', text: '' };
    const shortSt = appr.status === 'approved' ? 'Đã duyệt' : appr.status === 'pending' ? 'Chờ QC' : appr.status === 'rejected' ? 'Trả lại' : (qty > 0 ? 'Nháp' : '');
    const cls = ['day-btn', d === selectedDay ? 'active' : '', st.dayCls].join(' ');
    html += `<button type="button" class="${cls}" data-day="${d}">
      <span class="dnum">${d}</span>
      <span class="dsub">${qty > 0 ? `${qty} cái` : '—'}</span>
      ${shortSt ? `<span class="dst">${shortSt}</span>` : ''}
    </button>`;
  }
  $('dayStrip').innerHTML = html;
  const activeDayBtn = $('dayStrip').querySelector('.day-btn.active');
  if (activeDayBtn) {
    $('dayStrip').scrollLeft = Math.max(0, activeDayBtn.offsetLeft - ($('dayStrip').clientWidth - activeDayBtn.offsetWidth) / 2);
  }
  $('selectedDayLabel').textContent = `Ngày ${String(selectedDay).padStart(2, '0')}/${String(state.month).padStart(2, '0')}/${state.year}`;
  $('formDayNum').textContent = selectedDay;
  $('btnDayNum').textContent = selectedDay;
  $('listDayNum').textContent = selectedDay;
  $('quickExcelDayNum').textContent = selectedDay;

  const curAppr = state.approvals[String(selectedDay)] || { status: 'draft' };
  const curMeta = statusMeta(curAppr.status);
  $('dayApprovalBadge').textContent = curMeta.text;
  $('dayApprovalBadge').className = curMeta.cls;

  // Lock form if approved or if user is QC (QC inspects & approves, doesn't enter production)
  const lockedByApproval = curAppr.status === 'approved';
  const readOnlyMode = isQC() || lockedByApproval;
  $('entryFormCard').classList.toggle('hidden', isQC());
  if (lockedByApproval) {
    $('dayLockedNotice').innerHTML = `Ngày ${selectedDay} đã được <strong>${esc(curAppr.by || 'QC / GĐNM')}</strong> phê duyệt có hiệu lực. Không thể sửa trừ khi QC trả lại.`;
    $('dayLockedNotice').classList.remove('hidden');
  } else if (curAppr.status === 'rejected') {
    $('dayLockedNotice').innerHTML = `Ngày ${selectedDay} bị <strong>${esc(curAppr.by || 'QC')}</strong> trả lại yêu cầu sửa${curAppr.note ? `: "${esc(curAppr.note)}"` : '.'}`;
    $('dayLockedNotice').classList.remove('hidden');
  } else {
    $('dayLockedNotice').classList.add('hidden');
  }
  $('btnAddEntry').disabled = readOnlyMode;
  if ($('btnKcScan')) $('btnKcScan').disabled = readOnlyMode;
  updateDayCheckBar();
}

function renderCrewChipList(containerEl, crewSet, attrName) {
  const activeWorkers = state.workers.filter((w) => w.active !== false);
  containerEl.innerHTML = activeWorkers
    .map((w) => {
      const on = crewSet.has(w.id);
      return `<button type="button" class="crew-chip ${on ? 'on' : ''}" ${attrName}="${esc(w.id)}">${on ? '✓ ' : ''}${esc(w.name)}</button>`;
    })
    .join('');
}

function renderCrewChips() {
  $('selectedCrewCount').textContent = selectedCrew.size;
  renderCrewChipList($('crewChips'), selectedCrew, 'data-wid');
  $('amCrewCount').textContent = amCrew.size;
  renderCrewChipList($('amCrewChips'), amCrew, 'data-amwid');
  $('pmCrewCount').textContent = pmCrew.size;
  renderCrewChipList($('pmCrewChips'), pmCrew, 'data-pmwid');
  updateDayCheckBar();
}

function getSelectedPipeSpec() {
  if (pipeMode === 'custom') {
    const built = Engine.buildCustomPipe({
      diam: $('customDiam').value,
      spec: $('customSpec').value,
      length: $('customLength').value,
      suffix: $('customSuffix').value,
    });
    return built;
  }
  const code = $('pipeSelect').value;
  const catalog = (state && state.pipeCatalog) || Engine.KNOWN_PIPE_CODES;
  const item = catalog.find((p) => p.code === code);
  if (!item) return { ok: false, error: 'Chưa chọn mã cống.' };
  return { ok: true, code: item.code, name: item.name, diam: item.diam, length: item.length };
}

function renderPipeSelect() {
  const kw = $('pipeSearch').value;
  const list = state.pipeCatalog.filter((p) => {
    if (diamFilter !== 'all') {
      if (diamFilter === '1200') {
        if (p.diam < 1200) return false;
      } else if (Number(p.diam) !== Number(diamFilter)) return false;
    }
    if (kw && !matchesSearchTokens(`${p.code} ${p.name} ${p.length}m D${p.diam}`, kw)) return false;
    return true;
  });

  const builtInSet = new Set(Engine.KNOWN_PIPE_CODES.map((b) => b.code));
  const prevVal = $('pipeSelect').value;
  $('pipeSelect').innerHTML = list
    .map((p) => {
      const isCustom = Boolean(p.custom) || !builtInSet.has(p.code);
      return `<option value="${esc(p.code)}">${esc(p.code)} — dài ${p.length}m${isCustom ? ' [Đã lưu]' : ''} (${esc(p.name)})</option>`;
    })
    .join('');
  if (list.some((p) => p.code === prevVal)) $('pipeSelect').value = prevVal;
  else if (list.length > 0) $('pipeSelect').selectedIndex = 0;
  updatePipePreview();
}

function updateCustomSaveHint() {
  const hint = $('customSaveStatus');
  if (!hint) return;
  if (pipeMode !== 'custom') {
    hint.textContent = '';
    return;
  }
  const spec = getSelectedPipeSpec();
  if (!spec.ok) {
    hint.textContent = '';
    return;
  }
  const catalog = (state && state.pipeCatalog) || Engine.KNOWN_PIPE_CODES;
  const exists = catalog.some((p) => p.code === spec.code);
  hint.textContent = exists ? 'Mã này đã có trong danh sách chọn nhanh.' : `Sẽ tạo mã: ${spec.code}`;
  const btnNow = $('btnSaveCustomPipeNow');
  if (btnNow) btnNow.disabled = exists;
}

function updatePipePreview() {
  const spec = getSelectedPipeSpec();
  const rmBtn = $('btnRemoveCustomPipe');
  if (rmBtn) {
    const builtInSet = new Set(Engine.KNOWN_PIPE_CODES.map((b) => b.code));
    const catalog = (state && state.pipeCatalog) || [];
    const selItem = pipeMode === 'preset' ? catalog.find((p) => p.code === $('pipeSelect').value) : null;
    const canRemove = Boolean(selItem && (selItem.custom || !builtInSet.has(selItem.code)) && !isQC());
    rmBtn.classList.toggle('hidden', !canRemove);
  }
  updateCustomSaveHint();
  if (!spec.ok) {
    $('pipePreview').textContent = spec.error;
    updateDayCheckBar();
    return;
  }
  const q = shiftMode === 'split'
    ? (Number($('amQtyInput').value || 0) + Number($('pmQtyInput').value || 0))
    : Number($('qtyInput').value || 0);
  const m = q * spec.length;
  if (isAccountant() && state && state.settings) {
    const price = Engine.getUnitPrice(Engine.getGroupIndex(spec.diam), state.settings.unitPrices);
    $('pipePreview').textContent = `Mã: ${spec.code} · D${spec.diam} · Dài ${spec.length}m → ${fmtNum(m, 2)}m (Đơn giá: ${fmtNum(price)} đ/m = ${fmtNum(m * price)} đ)`;
  } else {
    // Foreman & QC do NOT see unit prices or money
    $('pipePreview').textContent = `Mã: ${spec.code} · Đường kính D${spec.diam} · Chiều dài ${spec.length}m × ${fmtNum(q)} cái = ${fmtNum(m, 2)} m`;
  }
  updateDayCheckBar();
}

function updateDayCheckBar() {
  if (!state) return;
  const dayEntries = state.entries.filter((e) => Number(e.day) === selectedDay);
  const curQty = dayEntries.reduce((s, e) => s + Number(e.qty || 0), 0);
  const curMet = dayEntries.reduce((s, e) => s + Number(e.qty || 0) * Number(e.length || 0), 0);

  let addQty = 0;
  if (shiftMode === 'split') {
    const qAm = Math.max(0, Number($('amQtyInput').value || 0));
    const qPm = Math.max(0, Number($('pmQtyInput').value || 0));
    addQty = qAm + qPm;
    const spec = getSelectedPipeSpec();
    const len = spec.ok ? spec.length : 0;
    const addM = addQty * len;
    $('shiftCombinePreview').textContent =
      `Ca sáng: ${fmtNum(qAm)} cái (${amCrew.size} công) + Ca chiều: ${fmtNum(qPm)} cái (${pmCrew.size} công) = Tổng mẻ này: ${fmtNum(addQty)} cái (${fmtNum(addM, 2)} m) · Tổng ngày ${selectedDay} sau lưu: ${fmtNum(curQty + addQty)} cái`;
  } else {
    addQty = Math.max(0, Number($('qtyInput').value || 0));
  }

  const projected = curQty + addQty;
  $('dayCheckSummaryText').textContent = `Đã lưu ngày ${selectedDay}: ${fmtNum(curQty)} cái (${fmtNum(curMet, 2)} m) · Đang nhập: +${fmtNum(addQty)} → Dự kiến: ${fmtNum(projected)} cái`;

  const expRaw = $('expectedDayTotalInput').value.trim();
  const bar = $('dayCheckBar');
  const badge = $('dayCheckMatchBadge');
  bar.classList.remove('match-ok', 'match-err');
  if (!expRaw) {
    badge.className = 'tag-info';
    badge.textContent = 'Nhập số để dò khớp';
    return;
  }
  const exp = Number(expRaw);
  const deltaSaved = curQty - exp;
  const deltaProj = projected - exp;
  if (curQty === exp) {
    bar.classList.add('match-ok');
    badge.className = 'tag-ok';
    badge.textContent = `✓ Đã lưu khớp đủ ${fmtNum(exp)} cái`;
  } else if (projected === exp) {
    bar.classList.add('match-ok');
    badge.className = 'tag-ok';
    badge.textContent = `✓ Sau khi lưu khớp đủ ${fmtNum(exp)} cái`;
  } else {
    bar.classList.add('match-err');
    badge.className = 'tag-err';
    const sign = deltaProj > 0 ? '+' : '';
    badge.textContent = `Lệch ${sign}${fmtNum(deltaProj)} cái (đã lưu ${fmtNum(deltaSaved > 0 ? deltaSaved : curQty)} / ${fmtNum(exp)})`;
  }
}

function detectEntryShift(entry) {
  if (entry.shift === 'am' || entry.shift === 'pm' || entry.shift === 'full') return entry.shift;
  const note = String(entry.note || '');
  if (/\[Ca sáng/i.test(note) || /^Ca sáng\b/i.test(note)) return 'am';
  if (/\[Ca chiều/i.test(note) || /^Ca chiều\b/i.test(note)) return 'pm';
  return 'full';
}

function renderDayShiftBreakdown(dayEntries) {
  const el = $('dayShiftBreakdown');
  if (!dayEntries || dayEntries.length === 0) {
    el.innerHTML = '';
    return;
  }
  const byPipe = new Map();
  let fullTot = 0, amTot = 0, pmTot = 0;
  for (const e of dayEntries) {
    const sh = detectEntryShift(e);
    const q = Number(e.qty || 0);
    if (sh === 'am') amTot += q;
    else if (sh === 'pm') pmTot += q;
    else fullTot += q;

    const cur = byPipe.get(e.code) || { code: e.code, total: 0, am: 0, pm: 0, full: 0 };
    cur.total += q;
    if (sh === 'am') cur.am += q;
    else if (sh === 'pm') cur.pm += q;
    else cur.full += q;
    byPipe.set(e.code, cur);
  }

  const pipeLines = [...byPipe.values()].map((p) => {
    const parts = [];
    if (p.full > 0) parts.push(`Cả ngày ${fmtNum(p.full)}`);
    if (p.am > 0) parts.push(`Sáng ${fmtNum(p.am)}`);
    if (p.pm > 0) parts.push(`Chiều ${fmtNum(p.pm)}`);
    return `<span><strong>${esc(p.code)}</strong>: Tổng <strong>${fmtNum(p.total)} cái</strong> (${parts.join(' · ')})</span>`;
  }).join(' | ');

  const shiftLine = `Phân ca ngày ${selectedDay}: Cả ngày ${fmtNum(fullTot)} · Ca sáng ${fmtNum(amTot)} · Ca chiều ${fmtNum(pmTot)} → Tổng ${fmtNum(fullTot + amTot + pmTot)} cái`;
  el.innerHTML = `<div><strong>Kiểm tra tổng ngày ${selectedDay}:</strong> ${shiftLine}</div><div>${pipeLines}</div>`;
}

function renderDayEntries() {
  const activeWorkers = state.workers.filter((w) => w.active !== false);
  const wMap = new Map(state.workers.map((w) => [w.id, w.name]));
  const dayEntries = state.entries.filter((e) => Number(e.day) === selectedDay);
  const curAppr = state.approvals[String(selectedDay)] || { status: 'draft' };
  const isLocked = curAppr.status === 'approved';

  const totQty = dayEntries.reduce((s, e) => s + Number(e.qty), 0);
  const totMet = dayEntries.reduce((s, e) => s + Number(e.qty) * Number(e.length), 0);
  $('daySummaryBadge').textContent = `${fmtNum(totQty)} cái · ${fmtNum(totMet, 2)} m`;
  renderDayShiftBreakdown(dayEntries);
  updateDayCheckBar();

  if (dayEntries.length === 0) {
    $('dayEntriesList').innerHTML = `<p class="hint">Chưa có mẻ cống nào trong ngày ${selectedDay}.</p>`;
  } else {
    $('dayEntriesList').innerHTML = dayEntries
      .map((e) => {
        const m = Number(e.qty) * Number(e.length);
        const crewIds = e.workerIds || [];
        const absent = activeWorkers.filter((w) => !crewIds.includes(w.id)).map((w) => w.name.split(' ').slice(-1)[0]);
        const crewTag = absent.length === 0
          ? `<span class="tag-ok">Đủ ${crewIds.length}/${activeWorkers.length} người</span>`
          : `<span class="tag-warn">${crewIds.length}/${activeWorkers.length} người (Nghỉ: ${esc(absent.join(', '))})</span>`;
        const workerNames = crewIds.map((id) => wMap.get(id) || id).join(', ');
        const moneyInfo = isAccountant()
          ? ` · ${fmtNum(m * Engine.getUnitPrice(Engine.getGroupIndex(e.diam), state.settings.unitPrices))} đ`
          : '';
        const canEdit = !isQC() && !isLocked;
        const sh = detectEntryShift(e);
        const shiftBadge = sh === 'am'
          ? '<span class="tag-warn">Ca sáng</span> '
          : sh === 'pm'
            ? '<span class="tag-info">Ca chiều</span> '
            : '';

        return `<div class="entry-card" data-eid="${esc(e.id)}">
          <div class="entry-top">
            <div>
              <div class="entry-title">${shiftBadge}${esc(e.code)} × ${fmtNum(e.qty)} cái (${fmtNum(m, 2)} m)</div>
              <div class="entry-meta">${esc(e.name)}${moneyInfo}${e.note ? ` · <em>${esc(e.note)}</em>` : ''}</div>
            </div>
            ${crewTag}
          </div>
          <div class="entry-crew">Nhân công: ${esc(workerNames)}</div>
          ${canEdit ? `<div class="entry-actions">
            <button type="button" class="btn btn-outline btn-sm" data-action="edit" data-eid="${esc(e.id)}">Sửa SL / Người</button>
            ${Number(e.qty) > 1 ? `<button type="button" class="btn btn-outline btn-sm" data-action="split" data-eid="${esc(e.id)}">Tách kíp</button>` : ''}
            <button type="button" class="btn btn-danger btn-sm" data-action="delete" data-eid="${esc(e.id)}">Xóa</button>
          </div>` : ''}
        </div>`;
      })
      .join('');
  }

  // Approval action bar for the selected day
  const bar = $('dayApprovalActions');
  if (dayEntries.length === 0) {
    bar.innerHTML = '<span class="hint">Nhập ít nhất 1 mẻ cống để gửi QC kiểm tra &amp; phê duyệt.</span>';
    return;
  }
  if (isForeman() || isAccountant()) {
    if (curAppr.status === 'approved') {
      bar.innerHTML = `<span class="tag-ok">Đã được QC/GĐ phê duyệt (${esc(curAppr.by || 'QC')})</span>`;
    } else {
      bar.innerHTML = `<button type="button" class="btn btn-accent" id="btnSubmitDayQc">Gửi QC duyệt khối lượng ngày ${selectedDay}</button>`;
      $('btnSubmitDayQc').addEventListener('click', () => handleSubmitDay(selectedDay));
    }
  }
  if (isQC()) {
    if (curAppr.status === 'approved') {
      bar.innerHTML = `<button type="button" class="btn btn-outline" id="btnQcUnlockDay">🔓 Mở khóa ngày ${selectedDay} để sửa lại</button>`;
      $('btnQcUnlockDay').addEventListener('click', () => openRejectModal(selectedDay, true));
    } else if (curAppr.status === 'pending') {
      bar.innerHTML = `
        <button type="button" class="btn btn-success" id="btnQcApproveDay">✓ Phê duyệt ngày ${selectedDay}</button>
        <button type="button" class="btn btn-danger" id="btnQcRejectDay">✕ Trả lại yêu cầu sửa</button>
      `;
      $('btnQcApproveDay').addEventListener('click', () => handleQcApprove([selectedDay]));
      $('btnQcRejectDay').addEventListener('click', () => openRejectModal(selectedDay, false));
    } else {
      bar.innerHTML = `<span class="tag-warn">Chờ Quản đốc kiểm tra xong và bấm "Gửi QC duyệt" ngày ${selectedDay}.</span>`;
    }
  }
}

function buildExcelGridHtml(batches, showMoney) {
  if (batches.length === 0) return '<p class="hint">Chưa có dữ liệu để hiển thị dạng Excel.</p>';
  const p = state.settings.unitPrices;
  let sumQ = [0, 0, 0, 0], sumM = [0, 0, 0, 0], totC = 0, totM = 0, totPay = 0;

  const rowsHtml = batches.map((b) => {
    b.groups.forEach((g, idx) => {
      if (g) { sumQ[idx] += g.qty; sumM[idx] += g.qty * g.length; }
    });
    totC += b.totalQty;
    totM += b.totalMeters;
    totPay += b.amount;
    const gCell = (g) => g ? `<td class="num">${fmtNum(g.qty)}</td><td class="num">${fmtNum(g.length, 2)}</td>` : '<td></td><td></td>';
    const gMet = (g) => g ? fmtNum(g.qty * g.length, 2) : '—';
    const st = statusMeta(b.approvalStatus);

    return `<tr>
      <td class="ctr"><strong>${esc(b.key)}</strong></td>
      ${gCell(b.groups[0])}${gCell(b.groups[1])}${gCell(b.groups[2])}${gCell(b.groups[3])}
      <td class="num">${gMet(b.groups[0])}</td>
      <td class="num">${gMet(b.groups[1])}</td>
      <td class="num">${gMet(b.groups[2])}</td>
      <td class="num">${gMet(b.groups[3])}</td>
      <td class="num"><strong>${fmtNum(b.totalQty)}</strong></td>
      <td class="num"><strong>${fmtNum(b.totalMeters, 2)}</strong></td>
      ${showMoney ? `<td class="num">${fmtNum(b.amount)}</td><td class="ctr">${b.workerCount}</td><td class="num">${fmtNum(b.perWorkerPay)}</td>` : `<td class="ctr">${b.workerCount}</td>`}
      <td class="ctr"><span class="${st.cls}">${st.text}</span></td>
    </tr>`;
  }).join('');

  return `<table class="excel-grid">
    <thead>
      <tr class="excel-col-letters">
        <th>A</th><th>B</th><th>C</th><th>D</th><th>E</th><th>F</th><th>G</th><th>H</th><th>I</th>
        <th>J</th><th>K</th><th>L</th><th>M</th><th>N</th><th>O</th>
        ${showMoney ? '<th>P</th><th>Q</th><th>R</th>' : '<th>P</th>'}<th>QC</th>
      </tr>
      <tr class="excel-hdr">
        <th rowspan="2">Đợt/Ngày</th>
        <th colspan="8">Số lượng &amp; Chiều dài sản xuất</th>
        <th colspan="4">Số mét sản xuất theo nhóm</th>
        <th rowspan="2">Tổng cống</th>
        <th rowspan="2">Tổng mét</th>
        ${showMoney ? '<th rowspan="2">Thành tiền</th><th rowspan="2">Số NC</th><th rowspan="2">Lương/NC</th>' : '<th rowspan="2">Số NC</th>'}
        <th rowspan="2">Duyệt QC</th>
      </tr>
      <tr class="excel-subhdr">
        <th>SL 400-600</th><th>Mét</th>
        <th>SL 800</th><th>Mét</th>
        <th>SL 1000</th><th>Mét</th>
        <th>SL 1200-1500</th><th>Mét</th>
        <th>400-600 ${showMoney ? `(${fmtNum(p.g400_600)})` : ''}</th>
        <th>800 ${showMoney ? `(${fmtNum(p.g800)})` : ''}</th>
        <th>1000 ${showMoney ? `(${fmtNum(p.g1000)})` : ''}</th>
        <th>1200-1500 ${showMoney ? `(${fmtNum(p.g1200_1500)})` : ''}</th>
      </tr>
    </thead>
    <tbody>
      ${rowsHtml}
      <tr class="excel-total">
        <td class="ctr">TỔNG</td>
        <td class="num">${fmtNum(sumQ[0])}</td><td></td>
        <td class="num">${fmtNum(sumQ[1])}</td><td></td>
        <td class="num">${fmtNum(sumQ[2])}</td><td></td>
        <td class="num">${fmtNum(sumQ[3])}</td><td></td>
        <td class="num">${fmtNum(sumM[0], 2)}</td>
        <td class="num">${fmtNum(sumM[1], 2)}</td>
        <td class="num">${fmtNum(sumM[2], 2)}</td>
        <td class="num">${fmtNum(sumM[3], 2)}</td>
        <td class="num">${fmtNum(totC)}</td>
        <td class="num">${fmtNum(totM, 2)}</td>
        ${showMoney ? `<td class="num">${fmtNum(totPay)}</td><td></td><td></td>` : '<td></td>'}
        <td></td>
      </tr>
    </tbody>
  </table>`;
}

function renderQuickDayExcel() {
  const dayBatches = state.calc.batches.filter((b) => b.day === selectedDay && b.totalQty > 0);
  $('quickDayExcelWrap').innerHTML = buildExcelGridHtml(dayBatches, isAccountant());
}

function renderFullExcel() {
  const onlyNonEmpty = $('chkExcelOnlyNonEmpty').checked;
  const list = onlyNonEmpty ? state.calc.batches.filter((b) => b.totalQty > 0) : state.calc.batches;
  const s = state.calc.summary;
  const banner = $('excelQuotaBanner');
  if (banner) {
    const quota = Number(s.quotaMeters || 1560);
    const overText = s.overMeters > 0
      ? `Vượt định mức: <strong>+${fmtNum(s.overMeters, 2)} m</strong>`
      : `Còn thiếu <strong>${fmtNum(Math.max(0, quota - s.totalMeters), 2)} m</strong> để vượt định mức ${fmtNum(quota)} m`;
    if (isAccountant()) {
      const rate = Number(state.settings.bonusPerMeter || 4500);
      const cnt = s.participatingWorkers ?? state.workers.filter((w) => w.active !== false).length;
      banner.innerHTML = `<strong>Tổng sản lượng tháng:</strong> ${fmtNum(s.totalMeters, 2)} m · <strong>Định mức:</strong> ${fmtNum(quota)} m · ${overText} · <strong>Thưởng vượt:</strong> ${s.overMeters > 0 ? `${fmtNum(s.overMeters, 2)} m × ${fmtNum(rate)} đ/m = ${fmtNum(s.totalBonus)} đ (÷ ${cnt} người có công = ${fmtNum(s.bonusPerWorker)} đ/người)` : '0 đ'} · <strong>Lương tối thiểu:</strong> ${fmtNum(s.minMonthlyWage)} đ/người có công.`;
    } else {
      banner.innerHTML = `<strong>Tổng sản lượng tháng:</strong> ${fmtNum(s.totalMeters, 2)} m · <strong>Định mức quy định:</strong> ${fmtNum(quota)} m · ${overText}.`;
    }
  }
  $('fullExcelWrap').innerHTML = buildExcelGridHtml(list, isAccountant());
}

function renderCalendarGrid() {
  const numDays = state.calc.daysInMonth;
  const rDays = (state.settings && state.settings.reminderDays) || [26, 27];
  const pendingDays = [];
  const dowLabels = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];

  if ($('calendarWeekdays')) {
    $('calendarWeekdays').innerHTML = dowLabels
      .map((lbl, idx) => `<div class="cal-weekday ${idx === 6 ? 'is-sun' : ''}">${lbl}</div>`)
      .join('');
  }

  const firstDow = (new Date(state.year, state.month - 1, 1).getDay() + 6) % 7;
  let html = '';
  for (let pad = 0; pad < firstDow; pad++) {
    html += '<div class="cal-cell-empty" aria-hidden="true"></div>';
  }
  for (let d = 1; d <= numDays; d++) {
    const dowIdx = (firstDow + d - 1) % 7;
    const dowShort = dowLabels[dowIdx];
    const dayEntries = state.entries.filter((e) => Number(e.day) === d);
    const qty = dayEntries.reduce((s, e) => s + Number(e.qty), 0);
    const meters = dayEntries.reduce((s, e) => s + Number(e.qty) * Number(e.length), 0);
    const appr = state.approvals[String(d)] || { status: 'draft' };
    if (qty > 0 && appr.status === 'pending') pendingDays.push(d);

    const st = qty > 0 ? statusMeta(appr.status) : { text: 'Chưa nhập', cls: 'hint', dayCls: '' };
    const isRemind = rDays.includes(d);

    let actions = `<button type="button" class="btn btn-outline btn-sm" data-cal-open="${d}">Xem ngày ${d}</button>`;
    if (qty > 0 && (isForeman() || isAccountant()) && appr.status !== 'approved') {
      actions += `<button type="button" class="btn btn-accent btn-sm" data-cal-submit="${d}">Gửi QC</button>`;
    }
    if (qty > 0 && isQC()) {
      if (appr.status === 'approved') {
        actions += `<button type="button" class="btn btn-outline btn-sm" data-cal-unlock="${d}">🔓 Mở khóa</button>`;
      } else if (appr.status === 'pending') {
        actions += `<button type="button" class="btn btn-success btn-sm" data-cal-approve="${d}">Duyệt</button>`;
        actions += `<button type="button" class="btn btn-danger btn-sm" data-cal-reject="${d}">Trả lại</button>`;
      }
    }

    html += `<div class="cal-cell ${st.dayCls} ${isRemind ? 'is-remind' : ''}">
      <div class="cal-top">
        <span class="cal-day">${dowShort} · Ngày ${d}${isRemind ? ' 🔔' : ''}</span>
        <span class="${st.cls}">${st.text}</span>
      </div>
      <div class="cal-qty">${qty > 0 ? `${fmtNum(qty)} cái · ${fmtNum(meters, 2)} m` : 'Không phát sinh'}</div>
      ${isRemind ? '<div class="hint">Kỳ nhắc mail Bravo</div>' : ''}
      ${appr.status === 'rejected' && appr.note ? `<div class="cal-note">Lý do: ${esc(appr.note)}</div>` : ''}
      <div class="entry-actions" style="margin-top:4px">${actions}</div>
    </div>`;
  }

  $('calendarGrid').innerHTML = html;
  const btnAll = $('btnQcApproveAllPending');
  btnAll.classList.toggle('hidden', !(isQC() && pendingDays.length > 0));
  btnAll.dataset.days = pendingDays.join(',');
  btnAll.textContent = `QC duyệt tất cả (${pendingDays.length} ngày chờ duyệt)`;
}

function renderReconcile() {
  const meta = state.bravoMeta;
  const rec = state.reconciliation;
  if (!meta || !rec) {
    $('bravoFileInfo').textContent = 'Chưa upload file Bravo cho tháng này';
    $('btnSyncAllBravo').classList.add('hidden');
    $('bravoWarnings').classList.add('hidden');
    $('reconcileSummary').innerHTML = '';
    $('reconcileTableWrap').innerHTML = '<p class="hint">Upload file thành phẩm xuất từ Bravo (.Xls hoặc .xlsx) để đối chiếu tự động từng ngày.</p>';
    return;
  }

  $('bravoFileInfo').textContent = `${meta.filename} (${meta.rowCount} dòng SX001)`;
  $('btnSyncAllBravo').classList.remove('hidden');

  const warnList = [...(meta.warnings || []), ...(rec.monthMismatch ? [`File Bravo đang là tháng ${rec.bravoMonth}, khác tháng đang chọn!`] : [])];
  if (warnList.length > 0) {
    $('bravoWarnings').classList.remove('hidden');
    $('bravoWarnings').innerHTML = warnList.map((w) => `<div>⚠ ${esc(w)}</div>`).join('');
  } else {
    $('bravoWarnings').classList.add('hidden');
  }

  $('reconcileSummary').innerHTML = `
    <div class="rec-box ${rec.diffDays === 0 ? 'ok' : 'err'}">
      <div class="lbl">Kết quả so sánh</div>
      <div class="val">${rec.diffDays === 0 ? 'KHỚP 100%' : `LỆCH ${rec.diffDays} NGÀY`}</div>
    </div>
    <div class="rec-box">
      <div class="lbl">App Nhà máy VLXD nhập</div>
      <div class="val">${fmtNum(rec.appTotalQty)} cái · ${fmtNum(rec.appTotalMeters, 2)} m</div>
    </div>
    <div class="rec-box">
      <div class="lbl">Bravo xuất ra</div>
      <div class="val">${fmtNum(rec.bravoTotalQty)} cái · ${fmtNum(rec.bravoTotalMeters, 2)} m</div>
    </div>
    <div class="rec-box ${rec.deltaQty === 0 && rec.deltaMeters === 0 ? 'ok' : 'err'}">
      <div class="lbl">Chênh lệch (App − Bravo)</div>
      <div class="val">${rec.deltaQty > 0 ? '+' : ''}${fmtNum(rec.deltaQty)} cái · ${rec.deltaMeters > 0 ? '+' : ''}${fmtNum(rec.deltaMeters, 2)} m</div>
    </div>
  `;

  const onlyDiff = $('chkOnlyDiff').checked;
  const rows = rec.days.filter((d) => !onlyDiff || d.status === 'DIFF');
  $('reconcileTableWrap').innerHTML = `<table class="std-table">
    <thead>
      <tr><th>Ngày</th><th>Duyệt QC</th><th>So Bravo</th><th class="num">App</th><th class="num">Bravo</th><th>Chi tiết từng mã cống</th><th>Thao tác</th></tr>
    </thead>
    <tbody>
      ${rows.map((d) => {
        const qcm = statusMeta(d.approvalStatus);
        const stTag = d.status === 'DIFF' ? '<span class="tag-err">LỆCH</span>' : d.status === 'MATCH' ? '<span class="tag-ok">KHỚP</span>' : '<span class="hint">Trống</span>';
        const detail = d.items.map((it) => it.status === 'MATCH' ? `<span>${esc(it.code)}: ${it.appQty}</span>` : `<span class="tag-err">${esc(it.code)}: App=${it.appQty} vs Bravo=${it.bravoQty} (${it.deltaQty > 0 ? '+' : ''}${it.deltaQty})</span>`).join(' · ');
        return `<tr class="${d.status === 'DIFF' ? 'row-diff' : ''}">
          <td><strong>Ngày ${d.day}</strong></td>
          <td>${d.appQty > 0 ? `<span class="${qcm.cls}">${qcm.text}</span>` : '—'}</td>
          <td>${stTag}</td>
          <td class="num">${fmtNum(d.appQty)} / ${fmtNum(d.appMeters, 2)}m</td>
          <td class="num">${fmtNum(d.bravoQty)} / ${fmtNum(d.bravoMeters, 2)}m</td>
          <td>${detail || '—'}</td>
          <td>
            <button type="button" class="btn btn-outline btn-sm" data-goto-day="${d.day}">Mở ngày ${d.day}</button>
            ${d.status === 'DIFF' && d.approvalStatus !== 'approved' ? `<button type="button" class="btn btn-outline btn-sm" data-sync-day="${d.day}">Lấy theo Bravo</button>` : ''}
          </td>
        </tr>`;
      }).join('')}
    </tbody>
  </table>`;
}

function getPayrollCalc() {
  const onlyApproved = $('chkOnlyApprovedPayroll').checked;
  return Engine.calculateMonth({
    year: state.year,
    month: state.month,
    entries: state.entries,
    workers: state.workers,
    settings: state.settings,
    approvals: state.approvals,
    includeEmptyDays: true,
    onlyApproved,
  });
}

function renderPayroll() {
  const ap = state.calc.approvalStats;
  const warn = $('payrollApprovalWarn');
  if (ap.daysWithData === 0) {
    warn.textContent = 'Chưa có dữ liệu sản lượng nào trong tháng.';
    warn.classList.remove('hidden');
  } else if (ap.approvedDays < ap.daysWithData) {
    warn.innerHTML = `⚠ Lưu ý hiệu lực: Mới có <strong>${ap.approvedDays}/${ap.daysWithData}</strong> ngày được QC / Giám đốc nhà máy phê duyệt (còn ${ap.pendingDays} chờ duyệt, ${ap.draftDays} nháp, ${ap.rejectedDays} trả lại). Tích "Chỉ tính các ngày QC đã phê duyệt" để chốt số liệu chính thức.`;
    warn.classList.remove('hidden');
  } else {
    warn.classList.add('hidden');
  }

  const calc = getPayrollCalc();
  const { workerSummary, summary, batches } = calc;
  const bonusRate = Number(state.settings.bonusPerMeter ?? 4500);
  const fBanner = $('payrollFormulaBanner');
  if (fBanner) {
    const partCnt = summary.participatingWorkers ?? workerSummary.filter((w) => w.daysWorked > 0).length;
    const overPart = summary.overMeters > 0
      ? `+${fmtNum(summary.overMeters, 2)} m × ${fmtNum(bonusRate)} đ/m = <strong>${fmtNum(summary.totalBonus)} đ</strong> (÷ ${partCnt} người có đi làm = <strong>${fmtNum(summary.bonusPerWorker)} đ/người</strong>)`
      : `Chưa vượt định mức (0 đ)`;
    fBanner.innerHTML = `<strong>Quy chế tính lương:</strong> Định mức <strong>${fmtNum(summary.quotaMeters)} m</strong> · Vượt ĐM: ${overPart} · Lương tháng &le; <strong>${fmtNum(summary.minMonthlyWage)} đ/người</strong> có tham gia sản xuất sẽ được tính hưởng đủ <strong>${fmtNum(summary.minMonthlyWage)} đ</strong>.`;
  }

  $('workerPayrollWrap').innerHTML = `<table class="std-table">
    <thead>
      <tr>
        <th>STT</th>
        <th>Họ và tên</th>
        <th class="num">Số ngày công</th>
        <th class="num">Lương khoán (đ)</th>
        <th class="num">Lương vượt (${fmtNum(Math.max(0, summary.overMeters), 2)}m)</th>
        <th class="num">Bù tối thiểu (&le; ${fmtNum(summary.minMonthlyWage)}đ)</th>
        <th class="num">Tổng thu nhập (đ)</th>
      </tr>
    </thead>
    <tbody>
      ${workerSummary.map((w, i) => `<tr>
        <td>${i + 1}</td><td><strong>${esc(w.name)}</strong></td>
        <td class="num">${fmtNum(w.daysWorked)}</td><td class="num">${fmtNum(w.pieceWage)}</td>
        <td class="num">${fmtNum(w.bonusWage)}</td>
        <td class="num">${w.minTopUp > 0 ? fmtNum(w.minTopUp) : '0'}</td>
        <td class="num"><strong>${fmtNum(w.totalIncome)}</strong></td>
      </tr>`).join('')}
      <tr class="row-total">
        <td colspan="2">TỔNG CỘNG</td><td class="num">${fmtNum(summary.totalDaysWorked)}</td>
        <td class="num">${fmtNum(summary.totalWorkerPieceWage)}</td>
        <td class="num">${fmtNum(summary.totalBonus)}</td>
        <td class="num">${fmtNum(summary.totalMinTopUp)}</td>
        <td class="num">${fmtNum(summary.totalWorkerIncome)}</td>
      </tr>
    </tbody>
  </table>`;

  const nonEmpty = batches.filter((b) => b.totalQty > 0);
  const activeDaysCount = new Set(nonEmpty.map((b) => b.day)).size;
  $('batchCountHint').textContent = `${nonEmpty.length} đợt sản xuất (${activeDaysCount} ngày · ${fmtNum(summary.totalQty)} cái · ${fmtNum(summary.totalMeters, 2)} m)`;
  $('batchesTableWrap').innerHTML = buildExcelGridHtml(nonEmpty, true);
}

const AUDIT_META = {
  ADD_ENTRY:       { label: 'Nhập mẻ mới',        cls: 'tag-ok' },
  ADD_SHIFT_PAIR:  { label: 'Nhập ca sáng/chiều', cls: 'tag-ok' },
  SCAN_ADD:        { label: 'Quét ảnh sổ tay',    cls: 'tag-ok' },
  UPDATE_ENTRY:    { label: 'Sửa SL / người',     cls: 'tag-info' },
  SPLIT_ENTRY:     { label: 'Tách kíp',           cls: 'tag-warn' },
  DELETE_ENTRY:    { label: 'Xóa mẻ',             cls: 'tag-err' },
  SUBMIT_DAY:      { label: 'Gửi QC duyệt',       cls: 'tag-info' },
  APPROVE_DAY:     { label: 'QC đã duyệt',        cls: 'tag-ok' },
  REJECT_DAY:      { label: 'QC trả lại',         cls: 'tag-err' },
  UNLOCK_DAY:      { label: 'QC mở khóa duyệt',   cls: 'tag-warn' },
  SAVE_PIPE:       { label: 'Lưu mã cống nhanh',  cls: 'tag-ok' },
  REMOVE_PIPE:     { label: 'Xóa mã cống tự lưu', cls: 'tag-warn' },
  BRAVO_UPLOAD:    { label: 'Nạp file Bravo',     cls: 'tag-info' },
  SYNC_BRAVO:      { label: 'Đồng bộ Bravo',      cls: 'tag-warn' },
  SAVE_SETTINGS:   { label: 'Lưu cài đặt',        cls: 'tag-info' },
  VLX_ATTENDANCE:  { label: 'Chấm công VLXD',     cls: 'tag-ok' },
  VLX_SYNC:        { label: 'Đồng bộ công VLXD',  cls: 'tag-info' },
  VLX_SETTINGS:    { label: 'Cấu hình VLXD',      cls: 'tag-info' },
  VLX_MISA_UPLOAD: { label: 'Nạp file MISA',      cls: 'tag-info' },
  VLX_APPROVAL:    { label: 'Duyệt ngày VLXD',    cls: 'tag-ok' },
};

function fmtTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return esc(iso);
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  return `${hh}:${mi}:${ss} · ${dd}/${mm}`;
}

function getAuditLogsSafe() {
  const logs = Array.isArray(state.auditLogs) ? state.auditLogs : [];
  if (isAccountant()) return logs;
  return logs.map((l) => l.hasMoney
    ? { ...l, summary: 'Kế toán cập nhật cấu hình hệ thống', beforeText: '—', afterText: 'Đã cập nhật' }
    : l);
}

function renderDayHistory() {
  $('dayHistoryNum').textContent = selectedDay;
  const list = getAuditLogsSafe().filter((l) => Number(l.day) === Number(selectedDay));
  if (list.length === 0) {
    $('dayHistoryWrap').innerHTML = `<p class="hint" style="margin:0">Chưa có thao tác nào được ghi nhận cho ngày ${selectedDay}.</p>`;
    return;
  }
  $('dayHistoryWrap').innerHTML = `<div class="day-history-list">
    ${list.slice(0, 8).map((l) => {
      const m = AUDIT_META[l.actionType] || { label: l.actionType, cls: 'tag-info' };
      const roleShort = (Engine.ROLE_META[l.actorRole] && Engine.ROLE_META[l.actorRole].short) || l.actorRole || '';
      return `<div class="day-history-row">
        <div>
          <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
            <span class="${m.cls}">${esc(m.label)}</span>
            <strong>${esc(l.actorName || l.actorUsername)}</strong>
            <span class="hint">(${esc(l.actorUsername)} · ${esc(roleShort)})</span>
          </div>
          <div style="margin-top:4px">${esc(l.summary)}</div>
          ${l.beforeText || l.afterText ? `<div class="diff-arrow" style="margin-top:4px">
            <span class="diff-before">${esc(l.beforeText || '—')}</span>
            <span>→</span>
            <span class="diff-after">${esc(l.afterText || '—')}</span>
          </div>` : ''}
        </div>
        <span class="dh-time">${fmtTime(l.timestamp)}</span>
      </div>`;
    }).join('')}
  </div>`;
}

function getFilteredHistory() {
  const logs = getAuditLogsSafe();
  const dVal = $('histDayFilter').value;
  const tVal = $('histTypeFilter').value;
  const rVal = $('histRoleFilter').value;
  const kw = $('histSearchInput').value;

  return logs.filter((l) => {
    if (dVal !== 'all' && Number(l.day) !== Number(dVal)) return false;
    if (tVal !== 'all' && l.actionType !== tVal) return false;
    if (rVal !== 'all' && l.actorRole !== rVal) return false;
    if (kw) {
      const m = AUDIT_META[l.actionType] || { label: l.actionType };
      const hay = `${l.actorName} ${l.actorUsername} ${m.label} ${l.targetCode} ${l.summary} ${l.beforeText} ${l.afterText}`;
      if (!matchesSearchTokens(hay, kw)) return false;
    }
    return true;
  });
}

function renderAuditHistory() {
  const curDay = $('histDayFilter').value || 'all';
  const daysOpt = [`<option value="all">Tất cả ngày (${state.month}/${state.year})</option>`];
  for (let d = 1; d <= state.calc.daysInMonth; d++) {
    daysOpt.push(`<option value="${d}">Ngày ${d}</option>`);
  }
  $('histDayFilter').innerHTML = daysOpt.join('');
  $('histDayFilter').value = curDay;

  const allLogs = getAuditLogsSafe();
  const addCnt = allLogs.filter((l) => ['ADD_ENTRY', 'ADD_SHIFT_PAIR', 'SCAN_ADD'].includes(l.actionType)).length;
  const editCnt = allLogs.filter((l) => ['UPDATE_ENTRY', 'SPLIT_ENTRY', 'DELETE_ENTRY'].includes(l.actionType)).length;
  const qcCnt = allLogs.filter((l) => ['SUBMIT_DAY', 'APPROVE_DAY', 'REJECT_DAY', 'UNLOCK_DAY'].includes(l.actionType)).length;

  $('historyCounters').innerHTML = `
    <div class="hc-pill"><span>Tổng lượt ghi nhận</span><strong>${fmtNum(allLogs.length)}</strong></div>
    <div class="hc-pill"><span>Nhập mẻ cống mới</span><strong>${fmtNum(addCnt)}</strong></div>
    <div class="hc-pill"><span>Sửa / Tách kíp / Xóa</span><strong>${fmtNum(editCnt)}</strong></div>
    <div class="hc-pill"><span>Gửi &amp; Phê duyệt QC</span><strong>${fmtNum(qcCnt)}</strong></div>
  `;

  const rows = getFilteredHistory();
  if (rows.length === 0) {
    $('historyTableWrap').innerHTML = '<p class="hint">Chưa có lịch sử thao tác nào khớp bộ lọc.</p>';
    return;
  }

  $('historyTableWrap').innerHTML = `<table class="std-table">
    <thead>
      <tr>
        <th>Thời gian</th>
        <th>Người thực hiện</th>
        <th>Thao tác</th>
        <th class="num">Ngày</th>
        <th>Chi tiết thay đổi</th>
        <th>Trước → Sau</th>
      </tr>
    </thead>
    <tbody>
      ${rows.map((l) => {
        const m = AUDIT_META[l.actionType] || { label: l.actionType, cls: 'tag-info' };
        const roleMeta = Engine.ROLE_META[l.actorRole];
        const roleLabel = roleMeta ? roleMeta.short : l.actorRole;
        return `<tr>
          <td style="white-space:nowrap">${fmtTime(l.timestamp)}</td>
          <td>
            <strong>${esc(l.actorName || l.actorUsername)}</strong>
            <div class="hint">${esc(l.actorUsername)} · ${esc(roleLabel)}</div>
          </td>
          <td><span class="${m.cls}">${esc(m.label)}</span></td>
          <td class="num">${l.day ? `Ngày ${l.day}` : '—'}</td>
          <td>${esc(l.summary)}</td>
          <td>
            <div class="diff-arrow">
              <span class="diff-before">${esc(l.beforeText || '—')}</span>
              <span>→</span>
              <span class="diff-after">${esc(l.afterText || '—')}</span>
            </div>
          </td>
        </tr>`;
      }).join('')}
    </tbody>
  </table>`;
}

function renderWorkflowAndGuide() {
  const ap = state.calc.approvalStats;
  const s = state.calc.summary;
  const rec = state.reconciliation;
  const nowDay = new Date().getDate();
  const rDays = (state.settings && state.settings.reminderDays) || [26, 27];
  const isRemWindow = rDays.includes(nowDay);

  const steps = [
    {
      num: 'Bước 1',
      title: 'Nhập sản lượng & nhân công ngày',
      role: 'Quản đốc · Nhà máy VLXD (kieuvietqd)',
      active: ap.daysWithData === 0 || ap.draftDays > 0 || ap.rejectedDays > 0,
      desc: 'Chọn ngày, tích nhân công làm mẻ đó, chọn mã cống có sẵn hoặc tự nhập chiều dài công trình. Xem lại dạng Excel rồi bấm Gửi QC duyệt.',
      live: ap.daysWithData > 0 ? `Đã nhập ${ap.daysWithData} ngày (${fmtNum(s.totalQty)} cái · ${fmtNum(s.totalMeters, 2)} m)` : 'Chưa nhập ngày nào trong tháng',
      jumpTab: 'daily',
      jumpLabel: 'Vào 1. Nhập ngày',
    },
    {
      num: 'Bước 2',
      title: 'QC / GĐNM kiểm tra & Phê duyệt',
      role: 'QC / GĐNM (kieuvietqc)',
      active: ap.pendingDays > 0,
      warn: ap.rejectedDays > 0,
      desc: 'Mở Lịch hoặc Bảng Excel kiểm tra khối lượng thực tế. Bấm Phê duyệt để chốt hiệu lực và khóa chỉnh sửa; nếu sai bấm Trả lại kèm lý do.',
      live: `Đã duyệt: ${ap.approvedDays}/${ap.daysWithData} ngày · Chờ duyệt: ${ap.pendingDays} · Trả lại: ${ap.rejectedDays}`,
      jumpTab: 'calendar',
      jumpLabel: 'Vào 2. Lịch & Duyệt QC',
    },
    {
      num: 'Bước 3',
      title: `Nhắc lịch tự động ngày ${rDays.join('–')}`,
      role: 'Apps Script Tự động',
      active: isRemWindow,
      warn: isRemWindow,
      desc: `08:00 ngày ${rDays.join(' và ')} hàng tháng hệ thống tự gửi email nhắc Kế toán kiểm tra các ngày chưa duyệt và kết xuất file Bravo.`,
      live: isRemWindow ? `Đang trong kỳ nhắc ngày ${nowDay}!` : `Kỳ nhắc tiếp theo: ngày ${rDays.join(', ')} hàng tháng`,
      jumpTab: isAccountant() ? 'settings' : 'history',
      jumpLabel: isAccountant() ? 'Cấu hình nhắc mail' : 'Xem nhật ký thao tác',
    },
    {
      num: 'Bước 4',
      title: 'Upload Bravo & So sánh kiểm tra',
      role: 'Kế toán (kieuvietkt)',
      active: Boolean(rec && rec.diffDays > 0),
      desc: 'Kế toán xuất file thành phẩm (.xls/.xlsx) từ Bravo, tải lên hệ thống để tự động so sánh từng ngày, phát hiện chênh lệch và đồng bộ nhanh.',
      live: rec ? (rec.diffDays === 0 ? `Khớp Bravo 100% (${rec.matchedDays} ngày)` : `Lệch ${rec.diffDays} ngày giữa App và Bravo`) : 'Chưa tải file Bravo cho tháng này',
      jumpTab: isAccountant() ? 'bravo' : 'excelview',
      jumpLabel: isAccountant() ? 'Vào 6. Đối chiếu Bravo' : 'Xem 3. Bảng Excel',
    },
    {
      num: 'Bước 5',
      title: 'Tổng hợp công & Tải Excel lương',
      role: 'Kế toán (kieuvietkt)',
      active: ap.approvedDays > 0 && Boolean(rec),
      desc: 'Tính lương khoán theo từng đợt làm việc, vượt định mức 1.560 m × 4.500 đ/m chia đều cho công nhân có đi làm trong tháng, đảm bảo tối thiểu 3.000.000 đ/người có công và xuất Excel (.xlsx).',
      live: `Sản lượng đã QC duyệt hiệu lực: ${fmtNum(ap.approvedMeters, 2)} m`,
      jumpTab: isAccountant() ? 'payroll' : 'guide',
      jumpLabel: isAccountant() ? 'Vào 7. Tính lương & Xuất Excel' : 'Hoàn tất quy trình',
    },
  ];

  $('workflowLiveBoard').innerHTML = `
    <div class="wf-pipeline">
      ${steps.map((st) => `
        <div class="wf-step ${st.active ? 'active-step' : ''} ${st.warn ? 'warn-step' : ''}">
          <div>
            <div class="wf-step-num">${esc(st.num)}</div>
            <div class="wf-step-title">${esc(st.title)}</div>
            <div style="margin:6px 0"><span class="wf-step-role">${esc(st.role)}</span></div>
            <p class="wf-step-desc">${esc(st.desc)}</p>
          </div>
          <div>
            <div class="wf-step-live">${esc(st.live)}</div>
            <button type="button" class="btn btn-outline btn-sm btn-block" style="margin-top:6px" data-wf-jump="${esc(st.jumpTab)}">${esc(st.jumpLabel)}</button>
          </div>
        </div>
      `).join('')}
    </div>
    <div class="wf-lifecycle">
      <strong>Vòng đời dữ liệu 1 ngày:</strong>
      <span class="tag-warn">Nháp (Quản đốc đang nhập)</span>
      <span class="wf-arrow">→</span>
      <span class="tag-info">Chờ QC duyệt (Quản đốc bấm Gửi QC)</span>
      <span class="wf-arrow">→</span>
      <span class="tag-ok">QC đã duyệt (Khóa chỉnh sửa · Có hiệu lực)</span>
      <span class="wf-arrow">hoặc</span>
      <span class="tag-err">QC trả lại (Mở khóa kèm lý do → Quản đốc sửa)</span>
    </div>
  `;

  const guides = [
    {
      role: 'Bước 1 · Quản đốc / Nhà máy VLXD (kieuvietqd)',
      img: './assets/guide-thukho.png',
      title: 'Nhập sản lượng ngày, chiều dài công trình & Gửi QC',
      steps: [
        'Đăng nhập bằng tài khoản kieuvietqd, chọn Kỳ tháng và Ngày cập nhật trên thanh ngày 1–31.',
        'Tích chọn các công nhân tham gia mẻ sản xuất (mặc định đủ 6 người, ai nghỉ thì bấm tắt tên).',
        'Chọn Mã cống có sẵn hoặc bấm "Tự nhập chiều dài" để tạo nhanh mã cống theo kích thước công trình (vd: 3,2m).',
        'Nhập số lượng, bấm Lưu mẻ cống, rà lại tại mục "Kiểm tra nhanh dạng Excel" ngay bên dưới rồi bấm "Gửi QC duyệt".',
      ],
      tip: 'Quản đốc không xem đơn giá/lương; khi QC đã duyệt thì ngày đó tự động khóa để bảo vệ số liệu.',
    },
    {
      role: 'Bước 2 · QC / Giám đốc nhà máy (kieuvietqc)',
      img: './assets/guide-qc.png',
      title: 'Kiểm tra khối lượng & Phê duyệt hiệu lực theo ngày',
      steps: [
        'Đăng nhập bằng tài khoản kieuvietqc, hệ thống mở ngay tab "2. Lịch & Duyệt QC".',
        'Đối chiếu số lượng và số mét từng ngày trên Lịch hoặc mở tab "3. Xem dạng Excel" để rà từng nhóm đường kính.',
        'Bấm "✓ Duyệt" ở từng ngày hoặc "QC duyệt tất cả ngày chờ duyệt" để chốt khối lượng có hiệu lực.',
        'Nếu phát hiện sai số, bấm "Trả lại" và nhập rõ lý do để Quản đốc mở khóa chỉnh sửa lại.',
      ],
      tip: 'Kết quả chỉ có hiệu lực tính lương chính thức khi được QC / Giám đốc nhà máy phê duyệt.',
    },
    {
      role: 'Bước 3 · Toàn bộ 3 bộ phận (Theo dõi minh bạch)',
      img: './assets/guide-history.png',
      title: 'Tra cứu Lịch sử nhập, sửa Trước → Sau & Phê duyệt',
      steps: [
        'Mọi thao tác thêm mẻ mới, sửa số lượng/nhân công, tách kíp, xóa mẻ, QC duyệt/trả lại đều tự động ghi nhật ký.',
        'Ngay dưới bảng Excel của từng ngày đều có khung "Lịch sử nhập & chỉnh sửa" của riêng ngày đó.',
        'Mở tab "4. Lịch sử thay đổi" để lọc theo Ngày, Loại thao tác, Bộ phận hoặc tải file .csv lưu trữ.',
      ],
      tip: 'Mỗi dòng lịch sử lưu rõ: Tài khoản thực hiện, Thời gian, Nội dung và giá trị Trước → Sau.',
    },
    {
      role: 'Bước 4 · Kế toán (kieuvietkt)',
      img: './assets/guide-ketoan.png',
      title: 'Nhận mail nhắc ngày 26–27, Đối chiếu Bravo & Xuất Excel lương',
      steps: [
        'Ngày 26–27 hàng tháng nhận email nhắc tự động qua Google Apps Script để xuất file từ Bravo.',
        'Mở tab "6. Đối chiếu Bravo", chọn file .xls/.xlsx từ Bravo tải lên để hệ thống tự so sánh từng ngày và tô đỏ ngày lệch.',
        'Mở tab "7. Tính lương & Tải Excel", chọn lọc "Chỉ tính các ngày QC đã phê duyệt" rồi bấm "Tải file Excel (.xlsx)".',
        'Trong tab "8. Cài đặt", Kế toán cập nhật đơn giá, định mức, mật khẩu 3 bộ phận và cấu hình gửi mail.',
      ],
      tip: 'Chỉ tài khoản Kế toán mới xem được bảng đơn giá, bảng lương và cấu hình kết nối Google Sheets.',
    },
  ];

  $('visualGuideGrid').innerHTML = guides.map((g, idx) => `
    <div class="guide-card">
      <div class="guide-shot-wrap" data-zoom-guide="${idx}" title="Bấm để phóng to hình ảnh">
        <img src="${esc(g.img)}" alt="${esc(g.title)}" onerror="this.parentNode.style.display='none'" />
        <span class="guide-zoom-badge">Phóng to ảnh</span>
      </div>
      <div class="guide-body">
        <span class="tag-info" style="align-self:flex-start">${esc(g.role)}</span>
        <h3>${esc(g.title)}</h3>
        <ol class="guide-steps">
          ${g.steps.map((st) => `<li>${esc(st)}</li>`).join('')}
        </ol>
        <div class="guide-tip">${esc(g.tip)}</div>
      </div>
    </div>
  `).join('');

  window.__kvGuidesData = guides;

  if ($('extraFeatureGuideCard')) {
    $('extraFeatureGuideCard').innerHTML = `
      <div class="card-head">
        <div>
          <h2>Hướng dẫn nhanh: Quét ảnh sổ ghi tay AI &amp; Chấm công Nhà máy VLXD (Tab 9 – 10)</h2>
          <span class="hint">Tối ưu cho thao tác trên điện thoại của Quản đốc và xuất biểu mẫu chuẩn MISA AMIS của Kế toán</span>
        </div>
      </div>
      <div class="grid-2">
        <div class="shift-panel shift-pm">
          <div class="shift-panel-head"><strong>📷 1. Quét ảnh sổ ghi tay bằng AI (Tab 1 &amp; Tab 9)</strong><span class="tag-ok">Điện thoại &amp; Máy tính</span></div>
          <ol class="guide-steps">
            <li>Ở Tab 1, bấm <strong>"📷 Quét ảnh sổ ghi tay"</strong> → bấm <strong>Chọn tệp</strong> để lấy ảnh từ Thư viện hoặc <strong>📷 Chụp mới</strong> để mở máy ảnh chụp trực tiếp trang sổ.</li>
            <li>Bấm <strong>"🤖 AI đọc ảnh"</strong> (hoặc <strong>"🎯 Đọc kỹ lại"</strong> nếu nét chữ mờ): AI tự nhận ngày, tổ công nhân đi làm/nghỉ và từng dòng cống (kể cả ký hiệu KĐÂ).</li>
            <li>Kiểm tra đối chiếu tổng số cái với dòng tổng trên sổ, chỉnh sửa hoặc bấm <strong>✕</strong> bỏ dòng dư rồi bấm <strong>Lưu vào ngày đã chọn</strong>.</li>
          </ol>
        </div>
        <div class="shift-panel shift-am">
          <div class="shift-panel-head"><strong>🏭 2. Chấm công 33 NV VLXD &amp; Xuất MISA (Tab 9 – Tab 10)</strong><span class="tag-info">Quy trình 3 cấp ký</span></div>
          <ol class="guide-steps">
            <li><strong>Tab 9 (Quản đốc):</strong> Chọn ngày, bấm <strong>"↻ Lấy công Đội Cống từ Khoán Cống"</strong> hoặc chấm X/S/C/K, chọn khung Tăng ca Sáng/Trưa/Chiều, xe &amp; công trình rồi bấm <strong>Lưu chấm công ngày</strong> và <strong>Quản đốc ký</strong>.</li>
            <li><strong>Tab 9 (GĐ Nhà máy):</strong> Kiểm tra và bấm <strong>"✓ GĐ Nhà máy phê duyệt"</strong> để khóa ngày chấm công.</li>
            <li><strong>Tab 10 (Kế toán):</strong> Đối chiếu giờ GPS tự đồng bộ từ MISA, rà soát cảnh báo lệch và tải đủ 3 tệp nhập khẩu MISA (Phân ca · Dữ liệu chấm công · Bảng công chi tiết 14 cột).</li>
          </ol>
        </div>
      </div>
    `;
  }
}

function openLightbox(idx) {
  const g = (window.__kvGuidesData || [])[idx];
  if (!g) return;
  $('lightboxTitle').textContent = `${g.role} — ${g.title}`;
  $('lightboxImg').src = g.img;
  $('lightboxCaption').textContent = g.tip;
  $('lightboxBackdrop').classList.remove('hidden');
}

function captureSettingsFormDraft() {
  if (!state) return;
  const rows = [...$('workersEditor').querySelectorAll('.worker-row')];
  if (rows.length === state.workers.length) {
    state.workers = rows.map((row, idx) => ({
      ...state.workers[idx],
      name: row.querySelector('.w-name').value,
      active: row.querySelector('.w-active').checked,
    }));
  }
  if (!state.settings) return;
  const s = state.settings;
  if ($('setPrice0') && $('setPrice0').value !== '') s.unitPrices.g400_600 = Number($('setPrice0').value);
  if ($('setPrice1') && $('setPrice1').value !== '') s.unitPrices.g800 = Number($('setPrice1').value);
  if ($('setPrice2') && $('setPrice2').value !== '') s.unitPrices.g1000 = Number($('setPrice2').value);
  if ($('setPrice3') && $('setPrice3').value !== '') s.unitPrices.g1200_1500 = Number($('setPrice3').value);
  if ($('setQuota') && $('setQuota').value !== '') s.quotaMeters = Number($('setQuota').value);
  if ($('setBonusRate') && $('setBonusRate').value !== '') s.bonusPerMeter = Number($('setBonusRate').value);
  if ($('setMinWage') && $('setMinWage').value !== '') s.minMonthlyWage = Number($('setMinWage').value);
  if ($('setAccEmail')) s.accountantEmail = $('setAccEmail').value;
  if ($('setCcEmails')) s.ccEmails = $('setCcEmails').value;
  if ($('setReminderDays')) {
    const parsedDays = $('setReminderDays').value.split(',').map((x) => parseInt(x.trim(), 10)).filter((n) => n >= 1 && n <= 31);
    if (parsedDays.length) s.reminderDays = parsedDays;
  }
  if ($('setReminderEnabled')) s.reminderEnabled = $('setReminderEnabled').checked;
  if (s.roleAccounts) {
    if ($('passForeman') && $('passForeman').value) s.roleAccounts.foreman.password = $('passForeman').value;
    if ($('passQc') && $('passQc').value) s.roleAccounts.qc.password = $('passQc').value;
    if ($('passAccountant') && $('passAccountant').value) s.roleAccounts.accountant.password = $('passAccountant').value;
  }
}

function renderSettings() {
  const coreIds = new Set((Engine.DEFAULT_WORKERS || []).map((w) => w.id));
  const usedInMonth = new Set();
  for (const e of (state.entries || [])) {
    (e.workerIds || []).forEach((id) => usedInMonth.add(id));
  }
  $('workersEditor').innerHTML = state.workers
    .map((w, idx) => {
      const canRemove = !coreIds.has(w.id) && !usedInMonth.has(w.id);
      return `<div class="worker-row" data-idx="${idx}">
        <input type="text" class="input w-name" value="${esc(w.name)}" />
        <label class="chk-inline" style="white-space:nowrap"><input type="checkbox" class="w-active" ${w.active !== false ? 'checked' : ''} /> Hoạt động</label>
        ${canRemove ? `<button type="button" class="btn btn-danger btn-sm" data-del-worker="${idx}" title="Xóa dòng nhân sự mới thêm">✕</button>` : ''}
      </div>`;
    })
    .join('');

  const s = state.settings;
  $('setPrice0').value = s.unitPrices.g400_600;
  $('setPrice1').value = s.unitPrices.g800;
  $('setPrice2').value = s.unitPrices.g1000;
  $('setPrice3').value = s.unitPrices.g1200_1500;
  $('setQuota').value = s.quotaMeters;
  $('setBonusRate').value = s.bonusPerMeter;
  $('setMinWage').value = s.minMonthlyWage ?? 3000000;

  $('setAccEmail').value = s.accountantEmail || '';
  $('setCcEmails').value = s.ccEmails || '';
  $('setReminderDays').value = (s.reminderDays || [26, 27]).join(', ');
  $('setReminderEnabled').checked = s.reminderEnabled !== false;

  $('passForeman').value = (s.roleAccounts && s.roleAccounts.foreman && s.roleAccounts.foreman.password) || 'kieuviet123';
  $('passQc').value = (s.roleAccounts && s.roleAccounts.qc && s.roleAccounts.qc.password) || 'kieuviet123';
  $('passAccountant').value = (s.roleAccounts && s.roleAccounts.accountant && s.roleAccounts.accountant.password) || 'kieuviet123';
}

// ==================== MODALS & ACTIONS ====================
function openModal(title, bodyHtml) {
  $('modalTitle').textContent = title;
  $('modalBody').innerHTML = bodyHtml;
  $('modalBackdrop').classList.remove('hidden');
  $('modalBody').scrollTop = 0;
  $('modalBackdrop').scrollTop = 0;
}
function closeModal() { $('modalBackdrop').classList.add('hidden'); }

function openEditModal(entryId) {
  const e = state.entries.find((x) => x.id === entryId);
  if (!e) return;
  const activeWorkers = state.workers.filter((w) => w.active !== false);
  const crewSet = new Set(e.workerIds || []);

  openModal(
    `Sửa mẻ ${e.code} (Ngày ${e.day})`,
    `<div class="field"><label>Số lượng (cái)</label><input type="number" id="modalQty" class="input" value="${e.qty}" min="0.5" step="0.5" /></div>
    <div class="field"><label>Công nhân tham gia</label><div class="crew-chips" id="modalCrewChips">
      ${activeWorkers.map((w) => `<button type="button" class="crew-chip ${crewSet.has(w.id) ? 'on' : ''}" data-mwid="${esc(w.id)}">${esc(w.name)}</button>`).join('')}
    </div></div>
    <div class="field"><label>Ghi chú</label><input type="text" id="modalNote" class="input" value="${esc(e.note || '')}" /></div>
    <button type="button" class="btn btn-primary btn-block" id="btnSaveEdit">Lưu thay đổi</button>`
  );
  $('modalCrewChips').addEventListener('click', (ev) => {
    const btn = ev.target.closest('[data-mwid]');
    if (btn) btn.classList.toggle('on');
  });
  $('btnSaveEdit').addEventListener('click', async () => {
    const qty = Number($('modalQty').value);
    const workerIds = [...$('modalCrewChips').querySelectorAll('.crew-chip.on')].map((b) => b.dataset.mwid);
    const note = $('modalNote').value;
    try {
      state = await Storage.updateEntry({ monthKey: currentMonthKey(), id: e.id, qty, workerIds, note, currentState: state });
      closeModal();
      renderAll();
      toast('Đã cập nhật mẻ cống.');
    } catch (err) { toast(err.message, true); }
  });
}

function openSplitModal(entryId) {
  const e = state.entries.find((x) => x.id === entryId);
  if (!e) return;
  const activeWorkers = state.workers.filter((w) => w.active !== false);
  const crewSet = new Set(e.workerIds || []);

  openModal(
    `Tách kíp cho ${e.code} (hiện có ${e.qty} cái)`,
    `<p class="hint">Dùng khi cùng 1 loại cống nhưng chia 2 kíp khác số người (vd: 7 cái làm 6 người, 5 cái làm 5 người).</p>
    <div class="field"><label>Số lượng tách sang kíp mới (nhỏ hơn ${e.qty})</label>
      <input type="number" id="splitQty" class="input" value="${Math.floor(e.qty / 2) || 0.5}" min="0.5" max="${e.qty - 0.5}" step="0.5" />
    </div>
    <div class="field"><label>Công nhân làm kíp tách này</label><div class="crew-chips" id="splitCrewChips">
      ${activeWorkers.map((w) => `<button type="button" class="crew-chip ${crewSet.has(w.id) ? 'on' : ''}" data-swid="${esc(w.id)}">${esc(w.name)}</button>`).join('')}
    </div></div>
    <button type="button" class="btn btn-primary btn-block" id="btnConfirmSplit">Xác nhận tách kíp</button>`
  );
  $('splitCrewChips').addEventListener('click', (ev) => {
    const btn = ev.target.closest('[data-swid]');
    if (btn) btn.classList.toggle('on');
  });
  $('btnConfirmSplit').addEventListener('click', async () => {
    const splitQty = Number($('splitQty').value);
    const workerIds = [...$('splitCrewChips').querySelectorAll('.crew-chip.on')].map((b) => b.dataset.swid);
    try {
      state = await Storage.splitEntry({ monthKey: currentMonthKey(), id: e.id, splitQty, workerIds, currentState: state });
      closeModal();
      renderAll();
      toast('Đã tách kíp thành công.');
    } catch (err) { toast(err.message, true); }
  });
}

function openDeleteEntryModal(entryId) {
  const e = state.entries.find((x) => x.id === entryId);
  if (!e) return;
  const m = Number(e.qty || 0) * Number(e.length || 0);
  openModal(
    `Xác nhận xóa mẻ cống (Ngày ${e.day})`,
    `<p style="margin:0 0 12px;font-size:13.5px">Bạn có chắc chắn muốn xóa mẻ <strong>${esc(e.code)}</strong> — <strong>${fmtNum(e.qty)} cái (${fmtNum(m, 2)} m)</strong> khỏi Ngày ${e.day}/${state.month}/${state.year}?</p>
    <div style="display:flex;gap:8px;justify-content:flex-end">
      <button type="button" class="btn btn-outline" id="btnCancelDeleteEntry">Hủy giữ lại</button>
      <button type="button" class="btn btn-danger" id="btnConfirmDeleteEntry">Xác nhận xóa mẻ cống</button>
    </div>`
  );
  $('btnCancelDeleteEntry').addEventListener('click', closeModal);
  $('btnConfirmDeleteEntry').addEventListener('click', async () => {
    $('btnConfirmDeleteEntry').disabled = true;
    try {
      state = await Storage.deleteEntry({ monthKey: currentMonthKey(), id: e.id, currentState: state });
      closeModal();
      renderAll();
      toast(`Đã xóa mẻ ${e.code} (${e.qty} cái) ở ngày ${e.day}.`);
    } catch (err) {
      $('btnConfirmDeleteEntry').disabled = false;
      toast(err.message, true);
    }
  });
}

function openRejectModal(day, isUnlock = false) {
  const prevAppr = state.approvals[String(day)] || { status: 'draft' };
  const title = isUnlock ? `Mở khóa phê duyệt Ngày ${day}` : `Trả lại khối lượng Ngày ${day}`;
  const label = isUnlock
    ? 'Lý do mở khóa ngày đã duyệt (bắt buộc nhập để lưu nhật ký kiểm soát)'
    : 'Lý do trả lại để Quản đốc (Nhà máy VLXD) sửa (bắt buộc nhập)';
  const btnTxt = isUnlock ? `🔓 Xác nhận mở khóa ngày ${day}` : `✕ Xác nhận trả lại ngày ${day}`;
  openModal(
    title,
    `<div class="field"><label>${label}</label>
      <input type="text" id="rejectReasonInput" class="input" placeholder="Vd: Sai số lượng D600-4m hoặc thiếu người..." />
    </div>
    <button type="button" class="btn btn-danger btn-block" id="btnConfirmReject">${btnTxt}</button>`
  );
  setTimeout(() => { if ($('rejectReasonInput')) $('rejectReasonInput').focus(); }, 40);
  $('btnConfirmReject').addEventListener('click', async () => {
    const note = $('rejectReasonInput').value.trim();
    if (!note) {
      $('rejectReasonInput').focus();
      return toast(isUnlock ? 'Vui lòng nhập lý do mở khóa ngày đã duyệt.' : 'Vui lòng nhập rõ lý do trả lại để Quản đốc sửa.', true);
    }
    try {
      state = await Storage.setDayApproval({
        monthKey: currentMonthKey(),
        days: [day],
        status: 'rejected',
        by: (session && session.operatorName) || 'QC / GĐNM',
        note,
        isUnlock,
        prevStatus: prevAppr.status,
      });
      closeModal();
      renderAll();
      toast(isUnlock ? `Đã mở khóa ngày ${day} để chỉnh sửa.` : `Đã trả lại ngày ${day}.`);
    } catch (err) { toast(err.message, true); }
  });
}

async function handleSubmitDay(day) {
  const dayEntries = state.entries.filter((e) => Number(e.day) === Number(day) && Number(e.qty) > 0);
  if (dayEntries.length === 0) return toast(`Ngày ${day} chưa có mẻ cống nào để gửi duyệt.`, true);
  try {
    state = await Storage.setDayApproval({
      monthKey: currentMonthKey(),
      days: [day],
      status: 'pending',
      by: (session && session.operatorName) || 'Quản đốc',
      note: '',
    });
    renderAll();
    toast(`Đã gửi ngày ${day} cho QC phê duyệt.`);
  } catch (err) { toast(err.message, true); }
}

async function handleQcApprove(days) {
  const validDays = (days || []).filter((d) => {
    const hasEntries = state.entries.some((e) => Number(e.day) === Number(d) && Number(e.qty) > 0);
    const st = (state.approvals[String(d)] || {}).status || 'draft';
    return hasEntries && st === 'pending';
  });
  if (validDays.length === 0) {
    return toast('Chỉ phê duyệt được các ngày có sản lượng đã được Quản đốc gửi QC duyệt.', true);
  }
  try {
    state = await Storage.setDayApproval({
      monthKey: currentMonthKey(),
      days: validDays,
      status: 'approved',
      by: (session && session.operatorName) || 'QC / GĐNM',
      note: '',
    });
    renderAll();
    toast(`QC đã phê duyệt ${validDays.length} ngày!`);
  } catch (err) { toast(err.message, true); }
}

// ==================== LOGIN FLOW ====================
function syncQuickAccountPills(usernameVal, opVal) {
  const normU = String(usernameVal || '').trim().toLowerCase();
  const normOp = String(opVal || '').trim();
  document.querySelectorAll('#loginQuickAccounts .account-pill').forEach((b) => {
    const matchName = normOp && b.dataset.pickName === normOp;
    const matchUserOnly = !matchName && b.dataset.pickUser === normU && !Engine.ROLE_OPERATORS.some((o) => o.value === normOp && o.username === normU);
    b.classList.toggle('active', Boolean(matchName || matchUserOnly));
  });
}

function toggleCustomNameWrap(show) {
  $('loginNameCustomWrap').classList.toggle('hidden', !show);
}

function openLoginModal(canClose = true) {
  $('btnCloseLogin').classList.toggle('hidden', !canClose);
  $('btnLogout').classList.toggle('hidden', !session);
  const curUser = (session && session.username) || 'kieuvietqd';
  const curOp = (session && session.operatorName) || 'Quản đốc - Anh Tùng';
  const isPreset = Engine.ROLE_OPERATORS.some((o) => o.value === curOp);

  $('loginOperatorSelect').value = isPreset ? curOp : '__custom__';
  toggleCustomNameWrap(!isPreset);
  $('loginNameInput').value = isPreset ? '' : curOp;

  $('loginUsernameInput').value = curUser;
  $('loginPasswordInput').value = '';
  $('loginPasswordInput').type = 'password';
  $('btnTogglePw').textContent = 'Hiện';
  $('rememberLoginChk').checked = session ? session.remember !== false : true;
  syncQuickAccountPills(curUser, curOp);
  $('loginBackdrop').classList.remove('hidden');
  setTimeout(() => $('loginPasswordInput').focus(), 50);
}

$('btnOpenLogin').addEventListener('click', () => openLoginModal(Boolean(session)));
$('btnCloseLogin').addEventListener('click', () => $('loginBackdrop').classList.add('hidden'));

$('btnLogout').addEventListener('click', () => {
  session = null;
  Storage.setSavedSession(null);
  applyRoleAccess();
  if (tabParam) {
    const targetBtn = document.querySelector(`.tab[data-tab="${tabParam}"]`);
    if (targetBtn && !targetBtn.classList.contains('hidden')) switchTab(tabParam);
  }
  renderAll();
  openLoginModal(false);
  toast('Đã đăng xuất. Vui lòng đăng nhập lại.');
});

$('loginOperatorSelect').addEventListener('change', (e) => {
  const val = e.target.value;
  if (val === '__custom__') {
    toggleCustomNameWrap(true);
    $('loginNameInput').focus();
    syncQuickAccountPills($('loginUsernameInput').value, '');
    return;
  }
  toggleCustomNameWrap(false);
  const found = Engine.ROLE_OPERATORS.find((o) => o.value === val);
  if (found) {
    $('loginUsernameInput').value = found.username;
    syncQuickAccountPills(found.username, found.value);
  }
});

$('loginUsernameInput').addEventListener('input', (e) => {
  const norm = e.target.value.trim().toLowerCase();
  const curOpt = Engine.ROLE_OPERATORS.find((o) => o.value === $('loginOperatorSelect').value);
  if ($('loginOperatorSelect').value !== '__custom__' && (!curOpt || curOpt.username !== norm)) {
    const firstMatch = Engine.ROLE_OPERATORS.find((o) => o.username === norm);
    if (firstMatch) $('loginOperatorSelect').value = firstMatch.value;
  }
  syncQuickAccountPills(norm, $('loginOperatorSelect').value);
});

$('loginQuickAccounts').addEventListener('click', (e) => {
  const btn = e.target.closest('[data-pick-user]');
  if (!btn) return;
  const pickUser = btn.dataset.pickUser;
  const pickName = btn.dataset.pickName || '';
  $('loginUsernameInput').value = pickUser;
  if (pickName) {
    $('loginOperatorSelect').value = pickName;
    toggleCustomNameWrap(false);
  }
  syncQuickAccountPills(pickUser, pickName);
  $('loginPasswordInput').focus();
});

$('btnTogglePw').addEventListener('click', () => {
  const inp = $('loginPasswordInput');
  const show = inp.type === 'password';
  inp.type = show ? 'text' : 'password';
  $('btnTogglePw').textContent = show ? 'Ẩn' : 'Hiện';
});

$('loginForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const username = $('loginUsernameInput').value.trim();
  const password = $('loginPasswordInput').value;
  const accounts = (state && state.settings && state.settings.roleAccounts) || Engine.DEFAULT_SETTINGS.roleAccounts;
  const matched = Engine.authenticateUser(username, password, accounts);
  if (!matched) {
    return toast('Sai tên tài khoản hoặc mật khẩu. Vui lòng kiểm tra lại.', true);
  }
  const selOp = $('loginOperatorSelect').value;
  let opName = '';
  if (selOp === '__custom__') {
    const rawCustom = $('loginNameInput').value.trim().replace(/^(Quản đốc|QC|GĐ Nhà máy|Kế toán)\s*[-·:]\s*/i, '').trim();
    const rolePrefix = Engine.ROLE_META[matched.role].short;
    opName = rawCustom ? `${rolePrefix} - ${rawCustom}` : rolePrefix;
  } else {
    const presetObj = Engine.ROLE_OPERATORS.find((o) => o.value === selOp);
    if (presetObj && presetObj.username === matched.username) {
      opName = presetObj.value;
    } else {
      const autoMatch = Engine.ROLE_OPERATORS.find((o) => o.username === matched.username);
      opName = autoMatch ? autoMatch.value : Engine.ROLE_META[matched.role].short;
      $('loginOperatorSelect').value = autoMatch ? autoMatch.value : '__custom__';
    }
  }
  const remember = $('rememberLoginChk').checked;
  session = { role: matched.role, username: matched.username, operatorName: opName, remember };
  Storage.setSavedSession(session, remember);
  $('loginBackdrop').classList.add('hidden');
  applyRoleAccess();
  if (tabParam) {
    const targetBtn = document.querySelector(`.tab[data-tab="${tabParam}"]`);
    if (targetBtn && !targetBtn.classList.contains('hidden')) switchTab(tabParam);
  }
  renderAll();
  toast(`Đăng nhập thành công (${opName}): ${Engine.ROLE_META[matched.role].label}`);
});

// ==================== EVENT BINDINGS ====================
function switchTab(tabName) {
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.dataset.tab === tabName));
  document.querySelectorAll('.tab-panel').forEach((p) => p.classList.toggle('active', p.id === `tab-${tabName}`));
  if (state) renderStatsGrid();
}

$('tabBar').addEventListener('click', (e) => {
  const btn = e.target.closest('.tab');
  if (btn && !btn.classList.contains('hidden')) switchTab(btn.dataset.tab);
});

$('btnGotoFullExcel').addEventListener('click', () => switchTab('excelview'));
$('btnGotoFullHistory').addEventListener('click', () => switchTab('history'));

['histDayFilter', 'histTypeFilter', 'histRoleFilter', 'histSearchInput'].forEach((id) => {
  $(id).addEventListener(id === 'histSearchInput' ? 'input' : 'change', renderAuditHistory);
});

$('btnExportHistoryCsv').addEventListener('click', () => {
  const rows = getFilteredHistory();
  if (rows.length === 0) return toast('Không có dữ liệu lịch sử để tải.', true);
  const escCsv = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = [['Thoi gian', 'Tai khoan', 'Nguoi thao tac', 'Bo phan', 'Thao tac', 'Ngay', 'Noi dung', 'Truoc', 'Sau'].map(escCsv).join(',')];
  rows.forEach((l) => {
    const m = AUDIT_META[l.actionType] || { label: l.actionType };
    const rLabel = (Engine.ROLE_META[l.actorRole] && Engine.ROLE_META[l.actorRole].short) || l.actorRole;
    lines.push([fmtTime(l.timestamp), l.actorUsername, l.actorName, rLabel, m.label, l.day || '', l.summary, l.beforeText, l.afterText].map(escCsv).join(','));
  });
  const blob = new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `lich_su_khoan_cong_${state.monthKey}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast(`Đã tải lịch sử (${rows.length} dòng).`);
});

$('workflowLiveBoard').addEventListener('click', (e) => {
  const btn = e.target.closest('[data-wf-jump]');
  if (btn) switchTab(btn.dataset.wfJump);
});

$('visualGuideGrid').addEventListener('click', (e) => {
  const card = e.target.closest('[data-zoom-guide]');
  if (card) openLightbox(Number(card.dataset.zoomGuide));
});

$('btnCloseLightbox').addEventListener('click', () => $('lightboxBackdrop').classList.add('hidden'));
$('lightboxBackdrop').addEventListener('click', (e) => {
  if (e.target === $('lightboxBackdrop')) $('lightboxBackdrop').classList.add('hidden');
});

const onMonthYearChange = () => {
  const nextMk = `${$('yearNumSelect').value}-${$('monthNumSelect').value}`;
  $('monthInput').value = nextMk;
  loadMonth(nextMk).catch((err) => toast(err.message, true));
};
$('monthNumSelect').addEventListener('change', onMonthYearChange);
$('yearNumSelect').addEventListener('change', onMonthYearChange);
$('monthInput').addEventListener('change', () => {
  loadMonth($('monthInput').value).catch((err) => toast(err.message, true));
});

$('dayStrip').addEventListener('click', (e) => {
  const btn = e.target.closest('[data-day]');
  if (!btn) return;
  selectedDay = Number(btn.dataset.day);
  renderDayStrip();
  renderDayEntries();
  renderQuickDayExcel();
  renderDayHistory();
});

$('crewChips').addEventListener('click', (e) => {
  const btn = e.target.closest('[data-wid]');
  if (!btn) return;
  const wid = btn.dataset.wid;
  if (selectedCrew.has(wid)) selectedCrew.delete(wid);
  else selectedCrew.add(wid);
  renderCrewChips();
});

$('btnToggleAllWorkers').addEventListener('click', () => {
  const activeWorkers = state.workers.filter((w) => w.active !== false);
  if (selectedCrew.size === activeWorkers.length) selectedCrew.clear();
  else activeWorkers.forEach((w) => selectedCrew.add(w.id));
  renderCrewChips();
});

$('shiftFullBtn').addEventListener('click', () => {
  shiftMode = 'full';
  $('shiftFullBtn').classList.add('active');
  $('shiftSplitBtn').classList.remove('active');
  $('fullCrewField').classList.remove('hidden');
  $('fullQtyNoteBox').classList.remove('hidden');
  $('splitShiftBox').classList.add('hidden');
  $('btnAddEntry').innerHTML = `+ Lưu mẻ cống vào ngày <span id="btnDayNum">${selectedDay}</span>`;
  updatePipePreview();
});

$('shiftSplitBtn').addEventListener('click', () => {
  shiftMode = 'split';
  $('shiftSplitBtn').classList.add('active');
  $('shiftFullBtn').classList.remove('active');
  $('fullCrewField').classList.add('hidden');
  $('fullQtyNoteBox').classList.add('hidden');
  $('splitShiftBox').classList.remove('hidden');
  $('btnAddEntry').innerHTML = `+ Lưu Ca sáng &amp; Ca chiều vào ngày <span id="btnDayNum">${selectedDay}</span>`;
  updatePipePreview();
});

$('amCrewChips').addEventListener('click', (e) => {
  const btn = e.target.closest('[data-amwid]');
  if (!btn) return;
  const wid = btn.dataset.amwid;
  if (amCrew.has(wid)) amCrew.delete(wid);
  else amCrew.add(wid);
  renderCrewChips();
});

$('pmCrewChips').addEventListener('click', (e) => {
  const btn = e.target.closest('[data-pmwid]');
  if (!btn) return;
  const wid = btn.dataset.pmwid;
  if (pmCrew.has(wid)) pmCrew.delete(wid);
  else pmCrew.add(wid);
  renderCrewChips();
});

$('quickNotePills').addEventListener('click', (e) => {
  const btn = e.target.closest('[data-qnote]');
  if (!btn) return;
  const val = btn.dataset.qnote;
  const cur = $('noteInput').value.trim();
  $('noteInput').value = cur ? `${cur} · ${val}` : val;
});

['amQtyInput', 'pmQtyInput', 'expectedDayTotalInput'].forEach((id) => {
  $(id).addEventListener('input', updatePipePreview);
});

$('modePresetBtn').addEventListener('click', () => {
  pipeMode = 'preset';
  $('modePresetBtn').classList.add('active');
  $('modeCustomBtn').classList.remove('active');
  $('presetPipeBox').classList.remove('hidden');
  $('customPipeBox').classList.add('hidden');
  updatePipePreview();
});

$('modeCustomBtn').addEventListener('click', () => {
  pipeMode = 'custom';
  $('modeCustomBtn').classList.add('active');
  $('modePresetBtn').classList.remove('active');
  $('customPipeBox').classList.remove('hidden');
  $('presetPipeBox').classList.add('hidden');
  updatePipePreview();
});

['customDiam', 'customLength', 'customSpec', 'customSuffix'].forEach((id) => {
  $(id).addEventListener('input', updatePipePreview);
  $(id).addEventListener('change', updatePipePreview);
});

$('btnSaveCustomPipeNow').addEventListener('click', async () => {
  if (!state) return toast('Đang tải dữ liệu từ Google Sheets, vui lòng đợi giây lát...', true);
  const spec = getSelectedPipeSpec();
  if (!spec.ok) return toast(spec.error, true);
  try {
    state = await Storage.saveCustomPipe({
      monthKey: currentMonthKey(),
      code: spec.code,
      name: spec.name,
      currentState: state,
    });
    diamFilter = 'all';
    document.querySelectorAll('#diamFilters .pill').forEach((p) => p.classList.toggle('active', p.dataset.diam === 'all'));
    $('pipeSearch').value = '';
    pipeMode = 'preset';
    $('modePresetBtn').classList.add('active');
    $('modeCustomBtn').classList.remove('active');
    $('presetPipeBox').classList.remove('hidden');
    $('customPipeBox').classList.add('hidden');
    renderAll();
    $('pipeSelect').value = spec.code;
    updatePipePreview();
    toast(`Đã lưu nhanh ${spec.code} vào danh sách "Mã cống có sẵn"!`);
  } catch (err) { toast(err.message, true); }
});

$('btnRemoveCustomPipe').addEventListener('click', async () => {
  const code = $('pipeSelect').value;
  if (!code) return;
  try {
    state = await Storage.removeCustomPipe({
      monthKey: currentMonthKey(),
      code,
      currentState: state,
    });
    renderAll();
    toast(`Đã xóa mã tự lưu ${code} khỏi danh sách.`);
  } catch (err) { toast(err.message, true); }
});

$('diamFilters').addEventListener('click', (e) => {
  const btn = e.target.closest('[data-diam]');
  if (!btn) return;
  diamFilter = btn.dataset.diam;
  document.querySelectorAll('#diamFilters .pill').forEach((p) => p.classList.toggle('active', p.dataset.diam === diamFilter));
  renderPipeSelect();
});

$('pipeSearch').addEventListener('input', renderPipeSelect);
$('pipeSelect').addEventListener('change', updatePipePreview);
$('qtyInput').addEventListener('input', updatePipePreview);

$('btnQtyMinus').addEventListener('click', () => {
  $('qtyInput').value = Math.max(1, Number($('qtyInput').value || 1) - 1);
  updatePipePreview();
});
$('btnQtyPlus').addEventListener('click', () => {
  $('qtyInput').value = Number($('qtyInput').value || 0) + 1;
  updatePipePreview();
});

$('btnAddEntry').addEventListener('click', async () => {
  const spec = getSelectedPipeSpec();
  if (!spec.ok) return toast(spec.error, true);
  const saveToCatalog = pipeMode === 'custom' ? $('chkSaveCustomPipe').checked : true;
  try {
    if (shiftMode === 'split') {
      const amQty = Number($('amQtyInput').value || 0);
      const pmQty = Number($('pmQtyInput').value || 0);
      state = await Storage.addShiftPair({
        monthKey: currentMonthKey(),
        day: selectedDay,
        code: spec.code,
        name: spec.name,
        amQty,
        amWorkerIds: [...amCrew],
        amNote: $('amNoteInput').value,
        pmQty,
        pmWorkerIds: [...pmCrew],
        pmNote: $('pmNoteInput').value,
        commonNote: $('splitCommonNote').value,
        saveToCatalog,
        currentState: state,
      });
      $('amNoteInput').value = '';
      $('pmNoteInput').value = '';
      $('splitCommonNote').value = '';
      renderAll();
      if (pipeMode === 'custom' && saveToCatalog) $('pipeSelect').value = spec.code;
      toast(`Đã lưu Ca sáng (${amQty}) + Ca chiều (${pmQty}) = ${amQty + pmQty} cái ${spec.code} vào ngày ${selectedDay}`);
      return;
    }

    const qty = Number($('qtyInput').value);
    const note = $('noteInput').value;
    state = await Storage.addEntry({
      monthKey: currentMonthKey(),
      day: selectedDay,
      code: spec.code,
      name: spec.name,
      qty,
      workerIds: [...selectedCrew],
      note,
      saveToCatalog,
      currentState: state,
    });
    $('noteInput').value = '';
    renderAll();
    if (pipeMode === 'custom' && saveToCatalog) $('pipeSelect').value = spec.code;
    toast(`Đã lưu ${qty} cái ${spec.code} vào ngày ${selectedDay}`);
  } catch (err) { toast(err.message, true); }
});

$('dayEntriesList').addEventListener('click', async (e) => {
  const btn = e.target.closest('[data-action]');
  if (!btn) return;
  const action = btn.dataset.action;
  const eid = btn.dataset.eid;
  if (action === 'edit') return openEditModal(eid);
  if (action === 'split') return openSplitModal(eid);
  if (action === 'delete') {
    return openDeleteEntryModal(eid);
  }
});

$('calendarGrid').addEventListener('click', (e) => {
  const openBtn = e.target.closest('[data-cal-open]');
  if (openBtn) {
    selectedDay = Number(openBtn.dataset.calOpen);
    switchTab('daily');
    renderDayStrip();
    renderDayEntries();
    renderQuickDayExcel();
    renderDayHistory();
    return;
  }
  const subBtn = e.target.closest('[data-cal-submit]');
  if (subBtn) return handleSubmitDay(Number(subBtn.dataset.calSubmit));
  const appBtn = e.target.closest('[data-cal-approve]');
  if (appBtn) return handleQcApprove([Number(appBtn.dataset.calApprove)]);
  const rejBtn = e.target.closest('[data-cal-reject]');
  if (rejBtn) return openRejectModal(Number(rejBtn.dataset.calReject), false);
  const unlBtn = e.target.closest('[data-cal-unlock]');
  if (unlBtn) return openRejectModal(Number(unlBtn.dataset.calUnlock), true);
});

$('btnQcApproveAllPending').addEventListener('click', () => {
  const raw = $('btnQcApproveAllPending').dataset.days || '';
  const days = raw.split(',').map(Number).filter((d) => d > 0);
  if (days.length > 0) handleQcApprove(days);
});

$('chkExcelOnlyNonEmpty').addEventListener('change', renderFullExcel);
$('chkOnlyApprovedPayroll').addEventListener('change', () => {
  renderPayroll();
  renderStatsGrid();
});

$('btnUploadBravo').addEventListener('click', async () => {
  const file = $('bravoFileInput').files[0];
  if (!file) return toast('Hãy chọn file .Xls hoặc .xlsx từ Bravo.', true);
  try {
    const ab = await file.arrayBuffer();
    const parsed = Engine.parseBravoArrayBuffer(ab, file.name);
    if (!parsed.ok) throw new Error(parsed.errors.join(' | '));
    state = await Storage.saveBravoCache({ monthKey: currentMonthKey(), bravoParsed: parsed });
    renderAll();
    toast('Đã đối chiếu xong với file Bravo.');
  } catch (err) { toast(err.message, true); }
});

$('chkOnlyDiff').addEventListener('change', renderReconcile);

$('reconcileTableWrap').addEventListener('click', async (e) => {
  const goBtn = e.target.closest('[data-goto-day]');
  if (goBtn) {
    selectedDay = Number(goBtn.dataset.gotoDay);
    switchTab('daily');
    renderDayStrip();
    renderDayEntries();
    renderQuickDayExcel();
    renderDayHistory();
    return;
  }
  const syncBtn = e.target.closest('[data-sync-day]');
  if (syncBtn) {
    const day = Number(syncBtn.dataset.syncDay);
    try {
      state = await Storage.syncBravoDays({ monthKey: currentMonthKey(), day, currentState: state });
      renderAll();
      toast(`Đã đồng bộ ngày ${day} theo Bravo (đủ tổ).`);
    } catch (err) { toast(err.message, true); }
  }
});

$('btnSyncAllBravo').addEventListener('click', async () => {
  try {
    state = await Storage.syncBravoDays({ monthKey: currentMonthKey(), currentState: state });
    renderAll();
    toast('Đã nạp toàn bộ sản lượng từ Bravo (mặc định đủ 6 người).');
  } catch (err) { toast(err.message, true); }
});

$('btnExportExcel').addEventListener('click', async () => {
  try {
    toast('Đang tạo file Excel...');
    const res = await fetch('./template/mau_khoan_cong.xlsx');
    if (!res.ok) throw new Error('Không tải được file mẫu Excel.');
    const tplBuf = await res.arrayBuffer();
    const calc = getPayrollCalc();
    const onlyApp = $('chkOnlyApprovedPayroll').checked;
    const entriesForExport = onlyApp
      ? state.entries.filter((e) => (state.approvals[String(e.day)] || {}).status === 'approved')
      : state.entries;

    const outBuf = await Engine.exportKhoanCongBuffer({
      templateBuffer: tplBuf,
      year: state.year,
      month: state.month,
      calcResult: calc,
      workers: state.workers,
      settings: state.settings,
      entries: entriesForExport,
      preparedBy: (session && session.operatorName) || '',
    });
    const blob = new Blob([outBuf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const mm = String(state.month).padStart(2, '0');
    a.href = url;
    a.download = `BANG TONG HOP LUONG KHOAN CONG THANG ${mm}.${state.year}.xlsx`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    toast('Đã xuất file Excel thành công!');
  } catch (err) {
    toast('Lỗi xuất Excel: ' + err.message, true);
  }
});

$('btnAddWorker').addEventListener('click', () => {
  captureSettingsFormDraft();
  state.workers.push({ id: `w_${Date.now()}`, name: 'Nhân công mới', active: true });
  renderSettings();
});

$('workersEditor').addEventListener('click', (e) => {
  const delBtn = e.target.closest('[data-del-worker]');
  if (!delBtn) return;
  captureSettingsFormDraft();
  const idx = Number(delBtn.dataset.delWorker);
  if (idx >= 0 && idx < state.workers.length) {
    state.workers.splice(idx, 1);
    renderSettings();
  }
});

if ($('btnToggleSettingsPw')) {
  $('btnToggleSettingsPw').addEventListener('click', () => {
    const ids = ['passForeman', 'passQc', 'passAccountant'];
    const show = $(ids[0]) && $(ids[0]).type === 'password';
    ids.forEach((id) => { if ($(id)) $(id).type = show ? 'text' : 'password'; });
    $('btnToggleSettingsPw').textContent = show ? 'Ẩn mật khẩu' : 'Hiện mật khẩu';
  });
}

$('btnSaveSettings').addEventListener('click', async () => {
  const rows = [...$('workersEditor').querySelectorAll('.worker-row')];
  const workers = rows.map((row, idx) => ({
    id: state.workers[idx].id,
    name: row.querySelector('.w-name').value.trim(),
    active: row.querySelector('.w-active').checked,
  })).filter((w) => w.name);

  const reminderDays = $('setReminderDays').value.split(',').map((x) => parseInt(x.trim(), 10)).filter((n) => n >= 1 && n <= 31);
  const settings = {
    unitPrices: {
      g400_600: Number($('setPrice0').value),
      g800: Number($('setPrice1').value),
      g1000: Number($('setPrice2').value),
      g1200_1500: Number($('setPrice3').value),
    },
    quotaMeters: Number($('setQuota').value),
    bonusPerMeter: Number($('setBonusRate').value),
    minMonthlyWage: Number($('setMinWage').value),
    accountantEmail: $('setAccEmail').value.trim(),
    ccEmails: $('setCcEmails').value.trim(),
    reminderDays: reminderDays.length ? reminderDays : [26, 27],
    reminderEnabled: $('setReminderEnabled').checked,
    roleAccounts: {
      foreman: {
        username: 'kieuvietqd',
        password: $('passForeman').value.trim() || 'kieuviet123',
      },
      qc: {
        username: 'kieuvietqc',
        password: $('passQc').value.trim() || 'kieuviet123',
      },
      accountant: {
        username: 'kieuvietkt',
        password: $('passAccountant').value.trim() || 'kieuviet123',
      },
    },
  };
  try {
    state = await Storage.saveSettings({ monthKey: currentMonthKey(), workers, settings, currentState: state });
    renderAll();
    toast('Đã lưu toàn bộ cài đặt.');
  } catch (err) { toast(err.message, true); }
});

$('btnTestReminderEmail').addEventListener('click', async () => {
  try {
    const r = await Storage.sendReminderTest(currentMonthKey());
    toast(`Đã gửi email nhắc thử tới ${r.sent.sentTo}`);
  } catch (err) { toast(err.message, true); }
});

$('btnSetupTrigger').addEventListener('click', async () => {
  try {
    await Storage.setupReminderTrigger();
    toast('Đã cài lịch tự động 08:00 hàng ngày trên Google Apps Script!');
  } catch (err) { toast(err.message, true); }
});

$('btnConnectGas').addEventListener('click', async () => {
  const url = $('gasUrlInput').value.trim();
  if (!url) return toast('Vui lòng dán URL Google Apps Script.', true);
  try {
    toast('Đang kiểm tra kết nối...');
    await Storage.pingRemote(url);
    Storage.setApiUrl(url);
    await loadMonth(currentMonthKey());
    toast('Đã kết nối đồng bộ Google Sheets!');
  } catch (err) { toast('Kết nối thất bại: ' + err.message, true); }
});

$('btnDisconnectGas').addEventListener('click', async () => {
  Storage.setApiUrl('');
  await loadMonth(currentMonthKey());
  toast('Đã chuyển về lưu Local trên máy.');
});

$('btnCopyGasCode').addEventListener('click', async () => {
  try {
    const res = await fetch('./gas/Code.gs');
    const txt = await res.text();
    await navigator.clipboard.writeText(txt);
    toast('Đã copy toàn bộ Code.gs vào bộ nhớ tạm!');
  } catch { toast('Không copy tự động được.', true); }
});

$('btnCopyShareLink').addEventListener('click', async () => {
  const apiUrl = Storage.getApiUrl();
  if (!apiUrl) return toast('Cần kết nối URL Google Apps Script trước.', true);
  const shareUrl = `${window.location.origin}${window.location.pathname}?api=${encodeURIComponent(apiUrl)}`;
  try {
    await navigator.clipboard.writeText(shareUrl);
    toast('Đã copy link gửi cho Quản đốc & QC!');
  } catch { prompt('Copy link dưới đây:', shareUrl); }
});

$('btnCloseModal').addEventListener('click', closeModal);
$('modalBackdrop').addEventListener('click', (e) => {
  if (e.target === $('modalBackdrop')) closeModal();
});

document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if ($('lightboxBackdrop') && !$('lightboxBackdrop').classList.contains('hidden')) {
    $('lightboxBackdrop').classList.add('hidden');
  } else if ($('modalBackdrop') && !$('modalBackdrop').classList.contains('hidden')) {
    closeModal();
  } else if ($('loginBackdrop') && !$('loginBackdrop').classList.contains('hidden') && !$('btnCloseLogin').classList.contains('hidden')) {
    $('loginBackdrop').classList.add('hidden');
  }
});

window.__KhoanCongCtx = {
  getState: () => state,
  setState: (s) => { state = s; },
  renderAll: () => renderAll(),
  currentMonthKey: () => currentMonthKey(),
  isForeman: () => isForeman(),
  isQC: () => isQC(),
  isAccountant: () => isAccountant(),
  getSession: () => session,
  getSelectedDay: () => selectedDay,
  selectDay: (d) => {
    const n = Number(d);
    if (n >= 1 && n <= state.calc.daysInMonth) selectedDay = n;
  },
  toast: (m, err) => toast(m, err),
  closeModal: () => closeModal(),
  openCustomModal: (title, html, onReady) => {
    openModal(title, html);
    if (typeof onReady === 'function') onReady();
  },
};

// ==================== INIT ====================
const urlParams = new URLSearchParams(window.location.search);
const apiParam = urlParams.get('api');
if (apiParam === 'local') Storage.setApiUrl('');
else if (apiParam) {
  Storage.setApiUrl(apiParam);
  // Không để link Google Sheets nằm lại trên thanh địa chỉ / lịch sử trình duyệt.
  try {
    const clean = new URL(window.location.href);
    clean.searchParams.delete('api');
    history.replaceState(null, '', clean.pathname + clean.search + clean.hash);
  } catch {}
}

const sampleParam = urlParams.get('sample');
const tabParam = urlParams.get('tab');
const nowCalDate = new Date();
const curCalendarMonthKey = `${nowCalDate.getFullYear()}-${String(nowCalDate.getMonth() + 1).padStart(2, '0')}`;
const initMonth = urlParams.get('month')
  || (sampleParam === 'oct2026' ? '2026-10' : sampleParam === 'nov2026' ? '2026-11' : curCalendarMonthKey);
if (!urlParams.get('month') && initMonth === curCalendarMonthKey) {
  selectedDay = nowCalDate.getDate();
  if (window.VlxUI) window.VlxUI.selectedDay = nowCalDate.getDate();
}
$('monthInput').value = initMonth;
const [initY, initM] = initMonth.split('-');
if (initM) $('monthNumSelect').value = initM;
if (initY && $('yearNumSelect')) {
  if (![...$('yearNumSelect').options].some((o) => o.value === initY)) {
    const opt = document.createElement('option');
    opt.value = initY;
    opt.textContent = initY;
    $('yearNumSelect').appendChild(opt);
  }
  $('yearNumSelect').value = initY;
}
session = Storage.getSavedSession();

(async () => {
  const isLocal = !Storage.getApiUrl();
  if (isLocal) {
    const samples = [
      { key: '2026-10', flag: 'khoan_cong_oct_seeded_v1', url: './data/oct2026_sample.json', force: sampleParam === 'oct2026' },
      { key: '2026-11', flag: 'khoan_cong_nov_seeded_v1', url: './data/nov2026_sample.json', force: sampleParam === 'nov2026' },
    ];
    for (const sp of samples) {
      const shouldSeed = sp.force || (!localStorage.getItem(sp.flag) && Storage.isLocalMonthEmpty(sp.key));
      if (!shouldSeed) continue;
      try {
        const res = await fetch(sp.url);
        if (res.ok) {
          const payload = await res.json();
          Storage.seedLocalMonth(payload);
          localStorage.setItem(sp.flag, '1');
        }
      } catch {}
    }
  }
  // Auto-seed December 2026 VLXD 24-page dataset (01/12-08/12) into local mirror if empty
  try {
    const forceVlxDec = sampleParam === 'dec2026vlx';
    if (forceVlxDec || (!localStorage.getItem('vlx_dec2026_seeded_v2') && Storage.isLocalVlxMonthEmpty('2026-12'))) {
      const resVlx = await fetch('./data/dec2026_vlx_01_08.json');
      if (resVlx.ok) {
        const vlxSeed = await resVlx.json();
        Storage.seedVlxLocalMonth({ ...vlxSeed, force: forceVlxDec });
        localStorage.setItem('vlx_dec2026_seeded_v2', '1');
      }
    }
  } catch {}
  // Instant <50ms optimistic render from local cache before remote Google Apps Script cold-start
  if (Storage.getApiUrl() && Storage.loadLocalStateSync) {
    state = Storage.loadLocalStateSync(initMonth);
    if (window.VlxUI) window.VlxUI.onMonthLoaded(state);
    applyRoleAccess();
    if (tabParam) {
      const targetBtn = document.querySelector(`.tab[data-tab="${tabParam}"]`);
      if (targetBtn && !targetBtn.classList.contains('hidden')) switchTab(tabParam);
    }
    renderAll();
    if (!session) openLoginModal(false);
    // Sync Google Sheets silently in background without blocking UI
    loadMonth(initMonth, { silent: true }).catch(() => {});
    return;
  }
  await loadMonth(initMonth);
  if (tabParam) {
    const targetBtn = document.querySelector(`.tab[data-tab="${tabParam}"]`);
    if (targetBtn && !targetBtn.classList.contains('hidden')) switchTab(tabParam);
  }
  if (!session) openLoginModal(false);
  else if (sampleParam === 'oct2026' || sampleParam === 'nov2026') {
    toast(`Đã nạp dữ liệu ${initMonth} để đối chiếu!`);
  }
})().catch((err) => toast(err.message, true));
