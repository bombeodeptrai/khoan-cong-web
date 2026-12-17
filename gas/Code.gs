/**
 * GOOGLE APPS SCRIPT BACKEND CHO WEB APP KHOAN CONG KIEU VIET
 * Huong dan cai dat (1 phut):
 * 1. Tao 1 Google Sheet moi tren Google Drive cong ty.
 * 2. Vao menu: Tien ich mo rong (Extensions) -> Apps Script.
 * 3. Xoa code cu, dan toan bo file nay vao -> Nhan Luu (Ctrl+S).
 * 4. Nhan Trien khai (Deploy) -> Tuy chon trien khai moi (New deployment) -> Loai: Ung dung web (Web app):
 *    - Thuc thi duoi quyen: Toi (Me)
 *    - Nguoi co quyen truy cap: Bat ky ai (Anyone)
 * 5. Copy URL Web App (.../exec) dan vao Tab "Cai dat" (tai khoan Ke toan) tren web.
 */

function jsonOut(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

var SPREADSHEET_TITLE_KV_ = 'Dữ liệu Khoán Công và Chấm Công VLXD - Kiểu Việt';

var SHEET_NAMES_KV_ = {
  summary: 'Tổng hợp Khoán Cống',
  entries: 'Chi tiết sản lượng',
  approvals: 'Duyệt QC',
  audit: 'Nhật ký thay đổi',
  catalog: 'Danh mục & Đơn giá',
  vlxAtt: 'Chấm công VLXD',
  vlxAppr: 'Duyệt VLXD',
  settings: 'Settings',
  bravo: 'BravoCache',
  vlxMisa: 'VlxMisaCache'
};

var DEFAULT_WORKERS_KV_ = [
  { id: 'w1', name: 'Nguyễn Văn Lực', active: true },
  { id: 'w2', name: 'Lê Văn Lộc', active: true },
  { id: 'w3', name: 'Nguyễn Minh Trung', active: true },
  { id: 'w4', name: 'Nguyễn Đình Lâm', active: true },
  { id: 'w5', name: 'Tô Tử Nhơn', active: true },
  { id: 'w6', name: 'Huỳnh Văn Nghĩa', active: true }
];

var DEFAULT_UNIT_PRICES_KV_ = {
  g400_600: 45000,
  g800: 49500,
  g1000: 54000,
  g1200_1500: 67500
};

var DEFAULT_QUOTA_METERS_KV_ = 1560;
var DEFAULT_BONUS_PER_METER_KV_ = 4500;
var DEFAULT_MIN_MONTHLY_WAGE_KV_ = 3000000;

function toIsoStr_(v) {
  if (v instanceof Date) return isNaN(v.getTime()) ? '' : v.toISOString();
  return String(v || '');
}

function toDateVal_(v) {
  if (v instanceof Date) return isNaN(v.getTime()) ? new Date() : v;
  if (!v) return new Date();
  var d = new Date(v);
  return isNaN(d.getTime()) ? String(v) : d;
}

function toOptDateVal_(v) {
  if (v === '' || v === null || v === undefined) return '';
  if (v instanceof Date) return isNaN(v.getTime()) ? '' : v;
  var d = new Date(v);
  return isNaN(d.getTime()) ? String(v) : d;
}

function resolveWorkersList_(cfg) {
  var list = (cfg && Array.isArray(cfg.workers) && cfg.workers.length) ? cfg.workers : DEFAULT_WORKERS_KV_;
  return list;
}

function buildWorkerNameMap_(cfg) {
  var workers = resolveWorkersList_(cfg);
  var shortCounts = {};
  var shorts = [];
  for (var i = 0; i < workers.length; i++) {
    var full = String((workers[i] && workers[i].name) || '').trim();
    var parts = full ? full.split(/\s+/) : [];
    var sName = parts.length ? parts[parts.length - 1] : String(workers[i].id || '');
    shorts.push(sName);
    shortCounts[sName] = (shortCounts[sName] || 0) + 1;
  }
  var map = {};
  for (var j = 0; j < workers.length; j++) {
    var w = workers[j];
    if (!w || !w.id) continue;
    var fullName = String(w.name || '').trim();
    var p = fullName ? fullName.split(/\s+/) : [];
    var s = shorts[j];
    if (shortCounts[s] > 1 && p.length >= 2) {
      s = p.slice(-2).join(' ');
    }
    map[String(w.id)] = s || String(w.id);
  }
  return map;
}

function formatWorkerIdsVi_(wIds, wMap) {
  if (!Array.isArray(wIds) || !wIds.length) return '';
  var out = [];
  for (var i = 0; i < wIds.length; i++) {
    var id = String(wIds[i] || '').trim();
    if (!id) continue;
    out.push((wMap && wMap[id]) ? wMap[id] : id);
  }
  return out.join(', ');
}

function approvalStatusVi_(status) {
  var s = String(status || 'draft');
  if (s === 'approved') return 'Đã QC duyệt';
  if (s === 'pending') return 'Chờ QC duyệt';
  if (s === 'rejected') return 'QC trả lại';
  return 'Chưa gửi duyệt';
}

function normTargetCode_(v) {
  if (v instanceof Date && !isNaN(v.getTime())) return normMonthKey(v);
  var s = String(v || '');
  var m = s.match(/^(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)\s+([A-Z][a-z]{2})\s+\d{2}\s+(\d{4})\b/);
  if (m) {
    var months = { Jan: '01', Feb: '02', Mar: '03', Apr: '04', May: '05', Jun: '06', Jul: '07', Aug: '08', Sep: '09', Oct: '10', Nov: '11', Dec: '12' };
    if (months[m[1]]) return m[2] + '-' + months[m[1]];
  }
  return s;
}

function auditActionVi_(actionType) {
  var raw = String(actionType || '').trim();
  var t = raw.toLowerCase();
  var map = {
    entry_add: 'Thêm mẻ cống',
    add_entry: 'Thêm mẻ cống',
    add_shift_pair: 'Thêm cặp ca sáng/chiều',
    scan_add: 'Quét sổ tay',
    entry_update: 'Sửa mẻ cống',
    update_entry: 'Sửa mẻ cống',
    entry_split: 'Tách ca',
    split_entry: 'Tách ca',
    entry_delete: 'Xóa mẻ cống',
    delete_entry: 'Xóa mẻ cống',
    qc_approve: 'QC duyệt ngày',
    approve_day: 'QC duyệt ngày',
    qc_reject: 'QC trả lại',
    reject_day: 'QC trả lại',
    qc_submit: 'Gửi QC duyệt',
    submit_day: 'Gửi QC duyệt',
    unlock_day: 'Mở khóa duyệt QC',
    save_pipe: 'Lưu quy cách cống',
    remove_pipe: 'Xóa quy cách cống',
    bravo_import: 'Đối chiếu Bravo',
    bravo_upload: 'Nạp file Bravo',
    sync_bravo: 'Đồng bộ Bravo',
    settings_save: 'Lưu cài đặt',
    save_settings: 'Lưu cài đặt',
    vlx_save: 'Chấm công VLXD',
    vlx_attendance: 'Chấm công VLXD',
    vlx_sync: 'Đồng bộ công VLXD',
    vlx_settings: 'Cấu hình VLXD',
    vlx_misa_upload: 'Nạp file MISA',
    vlx_approve: 'Duyệt VLXD',
    vlx_approval: 'Duyệt ngày VLXD'
  };
  return map[t] || raw;
}

function normMonthKey(v) {
  if (v instanceof Date && !isNaN(v.getTime())) {
    return Utilities.formatDate(v, Session.getScriptTimeZone() || 'Asia/Ho_Chi_Minh', 'yyyy-MM');
  }
  var s = String(v || '').trim();
  if (/^\d{4}-\d{2}$/.test(s)) return s;
  var m = s.match(/^(\d{4})-(\d{1,2})(?:-\d{1,2})?/);
  if (m) return m[1] + '-' + ('0' + m[2]).slice(-2);
  return s;
}

function getSheetCompat_(ss, targetName, legacyName, headers, textCols) {
  var sh = ss.getSheetByName(targetName);
  if (!sh && legacyName) {
    sh = ss.getSheetByName(legacyName);
    if (sh) {
      try { sh.setName(targetName); } catch (e) {}
    }
  }
  if (!sh) {
    sh = ss.insertSheet(targetName);
    sh.appendRow(headers);
    sh.setFrozenRows(1);
    for (var i = 0; i < (textCols || []).length; i++) {
      sh.getRange(textCols[i]).setNumberFormat('@');
    }
  }
  return sh;
}

function getOrCreateSheets() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var shEntries = getSheetCompat_(
    ss,
    SHEET_NAMES_KV_.entries,
    'Entries',
    ['Mã mẻ', 'Tháng', 'Ngày', 'Mã cống', 'Quy cách cống', 'ĐK (mm)', 'Dài (m)', 'SL (cái)', 'DS mã CN', 'Ghi chú', 'Cập nhật', 'Công nhân thực hiện', 'Tổng mét (m)'],
    ['B:B']
  );
  var shApprovals = getSheetCompat_(
    ss,
    SHEET_NAMES_KV_.approvals,
    'Approvals',
    ['Tháng', 'Ngày', 'Mã trạng thái', 'Người duyệt', 'Thời gian duyệt', 'Ghi chú QC', 'Trạng thái duyệt'],
    ['A:A']
  );
  var shSettings = getSheetCompat_(ss, SHEET_NAMES_KV_.settings, null, ['key', 'json'], []);
  var shBravo = getSheetCompat_(ss, SHEET_NAMES_KV_.bravo, null, ['monthKey', 'json', 'updatedAt'], ['A:A']);
  var shAudit = getSheetCompat_(
    ss,
    SHEET_NAMES_KV_.audit,
    'AuditLogs',
    ['Mã log', 'Tháng', 'Thời gian', 'Tài khoản', 'Vai trò', 'Người thực hiện', 'Mã thao tác', 'Ngày', 'Mã cống', 'Nội dung thao tác', 'Trước', 'Sau', 'Liên quan tiền', 'Loại thao tác', 'Ảnh hưởng lương'],
    ['B:B']
  );
  var shVlxAtt = getSheetCompat_(
    ss,
    SHEET_NAMES_KV_.vlxAtt,
    'VlxAttendance',
    ['Tháng', 'Ngày', 'Mã NV', 'JSON', 'Cập nhật', 'Ký hiệu chấm công', 'Tăng ca (giờ)', 'Ghi chú'],
    ['A:A']
  );
  var shVlxMisa = getSheetCompat_(ss, SHEET_NAMES_KV_.vlxMisa, null, ['monthKey', 'json', 'updatedAt'], ['A:A']);
  var shVlxAppr = getSheetCompat_(
    ss,
    SHEET_NAMES_KV_.vlxAppr,
    'VlxApprovals',
    ['Tháng', 'Ngày', 'JSON', 'Cập nhật', 'Trạng thái duyệt', 'Người duyệt', 'Ghi chú'],
    ['A:A']
  );
  return {
    shEntries: shEntries,
    shApprovals: shApprovals,
    shSettings: shSettings,
    shBravo: shBravo,
    shAudit: shAudit,
    shVlxAtt: shVlxAtt,
    shVlxMisa: shVlxMisa,
    shVlxAppr: shVlxAppr
  };
}

function readSettings(shSettings) {
  var lastR = shSettings.getLastRow();
  var out = {};
  if (lastR >= 2) {
    var vals = shSettings.getRange(2, 1, lastR - 1, 2).getValues();
    for (var i = 0; i < vals.length; i++) {
      var k = String(vals[i][0] || '').trim();
      var v = String(vals[i][1] || '');
      if (k && v) {
        try { out[k] = JSON.parse(v); } catch (e) {}
      }
    }
  }
  return out;
}

function writeSettingKey(shSettings, key, valObj) {
  var lastR = shSettings.getLastRow();
  var jsonStr = JSON.stringify(valObj);
  if (lastR >= 2) {
    var keys = shSettings.getRange(2, 1, lastR - 1, 1).getValues();
    for (var i = 0; i < keys.length; i++) {
      if (String(keys[i][0] || '').trim() === key) {
        shSettings.getRange(i + 2, 2).setValue(jsonStr);
        return;
      }
    }
  }
  shSettings.appendRow([key, jsonStr]);
}

function readMonthEntries(shEntries, monthKey) {
  var lastR = shEntries.getLastRow();
  var list = [];
  if (lastR < 2) return list;
  var mk = normMonthKey(monthKey);
  var vals = shEntries.getRange(2, 1, lastR - 1, 11).getValues();
  for (var i = 0; i < vals.length; i++) {
    var r = vals[i];
    if (normMonthKey(r[1]) !== mk) continue;
    var wIds = [];
    try { wIds = JSON.parse(String(r[8] || '[]')); } catch (e) {}
    list.push({
      id: String(r[0]),
      day: Number(r[2]),
      code: String(r[3]),
      name: String(r[4]),
      diam: Number(r[5]),
      length: Number(r[6]),
      qty: Number(r[7]),
      workerIds: wIds,
      note: String(r[9] || ''),
      updatedAt: toIsoStr_(r[10])
    });
  }
  return list;
}

function entryRow_(monthKey, ent, ts, wMap) {
  var diam = Number(ent.diam || 0);
  var length = Number(ent.length || 0);
  var qty = Number(ent.qty || 0);
  var wIds = Array.isArray(ent.workerIds) ? ent.workerIds : [];
  var meters = Math.round(length * qty * 100) / 100;
  return [
    String(ent.id || ''),
    normMonthKey(monthKey),
    Number(ent.day || 0),
    String(ent.code || ''),
    String(ent.name || ''),
    diam,
    length,
    qty,
    JSON.stringify(wIds),
    String(ent.note || ''),
    toDateVal_(ts || new Date()),
    formatWorkerIdsVi_(wIds, wMap),
    meters
  ];
}

function readMonthApprovals(shApprovals, monthKey) {
  var lastR = shApprovals.getLastRow();
  var map = {};
  if (lastR < 2) return map;
  var mk = normMonthKey(monthKey);
  var vals = shApprovals.getRange(2, 1, lastR - 1, 6).getValues();
  for (var i = 0; i < vals.length; i++) {
    var r = vals[i];
    if (normMonthKey(r[0]) !== mk) continue;
    map[String(Number(r[1]))] = {
      status: String(r[2] || 'draft'),
      by: String(r[3] || ''),
      at: toIsoStr_(r[4]),
      note: String(r[5] || '')
    };
  }
  return map;
}

function writeMonthApprovals(shApprovals, monthKey, days, approval) {
  var mk = normMonthKey(monthKey);
  shApprovals.getRange('A:A').setNumberFormat('@');
  var lastR = shApprovals.getLastRow();
  var existingRows = lastR >= 2 ? shApprovals.getRange(2, 1, lastR - 1, 2).getValues() : [];
  var touchedRows = [];
  for (var dIdx = 0; dIdx < days.length; dIdx++) {
    var dayNum = Number(days[dIdx]);
    var foundRow = -1;
    for (var i = 0; i < existingRows.length; i++) {
      if (normMonthKey(existingRows[i][0]) === mk && Number(existingRows[i][1]) === dayNum) {
        foundRow = i + 2;
        break;
      }
    }
    var st = String(approval.status || 'draft');
    var rowData = [
      mk,
      dayNum,
      st,
      approval.by || '',
      toDateVal_(approval.at || new Date()),
      approval.note || '',
      approvalStatusVi_(st)
    ];
    if (foundRow > 0) {
      shApprovals.getRange(foundRow, 1, 1, 7).setValues([rowData]);
      touchedRows.push(foundRow);
    } else {
      shApprovals.appendRow(rowData);
      existingRows.push([monthKey, dayNum]);
      touchedRows.push(shApprovals.getLastRow());
    }
  }
  if (touchedRows.length > 0) {
    for (var t = 0; t < touchedRows.length; t++) {
      formatApprovalRows_(shApprovals, touchedRows[t], 1);
    }
  }
}

function readBravoCache(shBravo, monthKey) {
  var lastR = shBravo.getLastRow();
  if (lastR < 2) return null;
  var mk = normMonthKey(monthKey);
  var vals = shBravo.getRange(2, 1, lastR - 1, 2).getValues();
  for (var i = 0; i < vals.length; i++) {
    if (normMonthKey(vals[i][0]) === mk) {
      try { return JSON.parse(String(vals[i][1] || 'null')); } catch (e) { return null; }
    }
  }
  return null;
}

function writeBravoCache(shBravo, monthKey, bravoObj) {
  var mk = normMonthKey(monthKey);
  shBravo.getRange('A:A').setNumberFormat('@');
  var lastR = shBravo.getLastRow();
  var jsonStr = JSON.stringify(bravoObj);
  var nowStr = new Date().toISOString();
  if (lastR >= 2) {
    var keys = shBravo.getRange(2, 1, lastR - 1, 1).getValues();
    for (var i = 0; i < keys.length; i++) {
      if (normMonthKey(keys[i][0]) === mk) {
        shBravo.getRange(i + 2, 2, 1, 2).setValues([[jsonStr, nowStr]]);
        return;
      }
    }
  }
  shBravo.appendRow([mk, jsonStr, nowStr]);
}

function readMonthAuditLogs(shAudit, monthKey) {
  var lastR = shAudit.getLastRow();
  var list = [];
  if (lastR < 2) return list;
  var mk = normMonthKey(monthKey);
  var vals = shAudit.getRange(2, 1, lastR - 1, 13).getValues();
  for (var i = vals.length - 1; i >= 0; i--) {
    var r = vals[i];
    if (normMonthKey(r[1]) !== mk) continue;
    list.push({
      id: String(r[0] || ''),
      monthKey: String(r[1] || ''),
      timestamp: toIsoStr_(r[2]),
      actorUsername: String(r[3] || ''),
      actorRole: String(r[4] || ''),
      actorName: String(r[5] || ''),
      actionType: String(r[6] || ''),
      day: r[7] ? Number(r[7]) : null,
      targetCode: normTargetCode_(r[8]),
      summary: String(r[9] || ''),
      beforeText: String(r[10] || ''),
      afterText: String(r[11] || ''),
      hasMoney: Boolean(r[12])
    });
    if (list.length >= 300) break;
  }
  return list;
}

function appendAuditLog(shAudit, monthKey, log) {
  if (!log) return;
  shAudit.appendRow(auditRow_(monthKey, log));
  formatAuditRows_(shAudit, shAudit.getLastRow(), 1);
}

function auditRow_(monthKey, log) {
  var hasMoney = log.hasMoney ? true : false;
  return [
    log.id || ('log_' + new Date().getTime()),
    monthKey,
    toDateVal_(log.timestamp || new Date()),
    log.actorUsername || '',
    log.actorRole || '',
    log.actorName || '',
    log.actionType || '',
    log.day ? Number(log.day) : '',
    normTargetCode_(log.targetCode || ''),
    log.summary || '',
    log.beforeText || '',
    log.afterText || '',
    hasMoney,
    auditActionVi_(log.actionType || ''),
    hasMoney ? 'Có' : 'Không'
  ];
}

function appendMissingBatchRows_(sheet, rows) {
  var last = sheet.getLastRow();
  var ids = new Set(last > 1 ? sheet.getRange(2, 1, last - 1, 1).getValues().map(function (r) {
    return String(r[0]);
  }) : []);
  var pending = rows.filter(function (r) { return !ids.has(r[0]); });
  if (!pending.length) return 0;
  var extra = last + pending.length - sheet.getMaxRows();
  if (extra > 0) sheet.insertRowsAfter(sheet.getMaxRows(), extra);
  sheet.getRange(last + 1, 1, pending.length, pending[0].length).setValues(pending);
  return pending.length;
}

function saveScannedEntries_(sheets, monthKey, body) {
  var entries = body.entries;
  var audits = body.audits;
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(monthKey) || !Array.isArray(entries) || !entries.length ||
      !Array.isArray(audits) || audits.length !== entries.length) throw new Error('Lô mẻ cống không hợp lệ.');
  var parts = monthKey.split('-');
  var maxDay = new Date(Number(parts[0]), Number(parts[1]), 0).getDate();
  var day = Number(entries[0] && entries[0].day);
  var approvals = readMonthApprovals(sheets.shApprovals, monthKey);
  if (approvals[day] && approvals[day].status === 'approved') throw new Error('Ngày đã khóa sổ.');
  var cfg = readSettings(sheets.shSettings);
  var wMap = buildWorkerNameMap_(cfg);
  var ids = new Set();
  var now = new Date();
  var rows = entries.map(function (ent, index) {
    var id = String(ent && ent.id || '');
    if (!/^scan_[a-z0-9_]+$/.test(id) || ids.has(id) || !Number.isInteger(day) ||
        day < 1 || day > maxDay || Number(ent.day) !== day || !ent.code || !ent.name ||
        !Number.isFinite(ent.qty) || ent.qty <= 0 || !Number.isFinite(ent.diam) || ent.diam <= 0 ||
        !Number.isFinite(ent.length) || ent.length <= 0 || !Array.isArray(ent.workerIds) || !ent.workerIds.length ||
        !audits[index] || audits[index].id !== 'log_' + id) throw new Error('Dòng ' + (index + 1) + ' không hợp lệ.');
    ids.add(id);
    return entryRow_(monthKey, ent, now, wMap);
  });
  var catalog = cfg.pipeCatalog;
  if (!Array.isArray(catalog) || !catalog.length) {
    catalog = Array.isArray(body.initialCatalog) ? body.initialCatalog.slice() : [];
  }
  var codes = new Set(catalog.map(function (item) { return item && item.code; }));
  var changed = false;
  entries.forEach(function (ent) {
    if (codes.has(ent.code)) return;
    catalog.push({ code: ent.code, name: ent.name, diam: ent.diam, length: ent.length, custom: true });
    codes.add(ent.code);
    changed = true;
  });
  if (changed) writeSettingKey(sheets.shSettings, 'pipeCatalog', catalog);
  var prevEntryLast = sheets.shEntries.getLastRow();
  var addedEntries = appendMissingBatchRows_(sheets.shEntries, rows);
  if (addedEntries > 0) formatEntryRows_(sheets.shEntries, prevEntryLast + 1, addedEntries);
  var prevAuditLast = sheets.shAudit.getLastRow();
  var addedAudits = appendMissingBatchRows_(sheets.shAudit, audits.map(function (log) { return auditRow_(monthKey, log); }));
  if (addedAudits > 0) formatAuditRows_(sheets.shAudit, prevAuditLast + 1, addedAudits);
  return changed;
}

function readVlxMonthAttendance(shVlxAtt, monthKey) {
  var lastR = shVlxAtt.getLastRow();
  var out = {};
  if (lastR < 2) return out;
  var mk = normMonthKey(monthKey);
  var vals = shVlxAtt.getRange(2, 1, lastR - 1, 4).getValues();
  for (var i = 0; i < vals.length; i++) {
    var r = vals[i];
    if (normMonthKey(r[0]) !== mk) continue;
    var dKey = String(Number(r[1]));
    var code = String(r[2] || '').trim();
    if (!dKey || !code) continue;
    if (!out[dKey]) out[dKey] = {};
    try { out[dKey][code] = JSON.parse(String(r[3] || '{}')); } catch (e) {}
  }
  return out;
}

function writeVlxDays(shVlxAtt, monthKey, daysMap) {
  var mk = normMonthKey(monthKey);
  shVlxAtt.getRange('A:A').setNumberFormat('@');
  var dayKeys = Object.keys(daysMap || {});
  if (!dayKeys.length) return;
  var targetDayNums = {};
  for (var i = 0; i < dayKeys.length; i++) {
    targetDayNums[Number(dayKeys[i])] = true;
  }
  var lastR = shVlxAtt.getLastRow();
  if (lastR >= 2) {
    var vals = shVlxAtt.getRange(2, 1, lastR - 1, 2).getValues();
    for (var rIdx = vals.length - 1; rIdx >= 0; rIdx--) {
      if (normMonthKey(vals[rIdx][0]) === mk && targetDayNums[Number(vals[rIdx][1])]) {
        shVlxAtt.deleteRow(rIdx + 2);
      }
    }
  }
  var rows = [];
  var ts = new Date();
  for (var dIdx = 0; dIdx < dayKeys.length; dIdx++) {
    var dStr = dayKeys[dIdx];
    var dayNum = Number(dStr);
    var recMap = daysMap[dStr] || {};
    var codes = Object.keys(recMap);
    for (var cIdx = 0; cIdx < codes.length; cIdx++) {
      var empCode = codes[cIdx];
      var rec = recMap[empCode];
      if (!rec) continue;
      rows.push(vlxAttRow_(mk, dayNum, empCode, rec, ts));
    }
  }
  if (rows.length > 0) {
    var startRow = shVlxAtt.getLastRow() + 1;
    ensureMinCols_(shVlxAtt, 8);
    shVlxAtt.getRange(startRow, 1, rows.length, 8).setValues(rows);
    formatVlxAttRows_(shVlxAtt, startRow, rows.length);
  }
}

function vlxAttRow_(mk, dayNum, empCode, rec, ts) {
  var r = rec || {};
  var sym = String(r.symbol || r.mark || r.code || '');
  var otVal = (Number(r.otMorning || 0) + Number(r.otNoon || 0) + Number(r.otAfternoon || 0) + Number(r.otNight || 0)) || Number(r.otHours || r.ot || 0);
  var note = String(r.note || r.reason || '');
  return [mk, dayNum, empCode, JSON.stringify(r), toDateVal_(ts), sym, otVal, note];
}

function readVlxMisaCache(shVlxMisa, monthKey) {
  var lastR = shVlxMisa.getLastRow();
  if (lastR < 2) return null;
  var mk = normMonthKey(monthKey);
  var vals = shVlxMisa.getRange(2, 1, lastR - 1, 2).getValues();
  var parts = [];
  for (var i = 0; i < vals.length; i++) {
    var k = String(vals[i][0] || '').trim();
    if (normMonthKey(k) === mk && k.indexOf('#') === -1) {
      parts.push({ idx: 0, text: String(vals[i][1] || '') });
    } else if (k.indexOf(mk + '#') === 0) {
      var idx = parseInt(k.slice(mk.length + 1), 10);
      if (!isNaN(idx)) parts.push({ idx: idx, text: String(vals[i][1] || '') });
    }
  }
  if (!parts.length) return null;
  parts.sort(function (a, b) { return a.idx - b.idx; });
  var joined = parts.map(function (p) { return p.text; }).join('');
  try { return JSON.parse(joined || 'null'); } catch (e) { return null; }
}

function writeVlxMisaCache(shVlxMisa, monthKey, cacheObj) {
  var mk = normMonthKey(monthKey);
  shVlxMisa.getRange('A:A').setNumberFormat('@');
  var lastR = shVlxMisa.getLastRow();
  if (lastR >= 2) {
    var keys = shVlxMisa.getRange(2, 1, lastR - 1, 1).getValues();
    for (var i = keys.length - 1; i >= 0; i--) {
      var k = String(keys[i][0] || '').trim();
      if ((normMonthKey(k) === mk && k.indexOf('#') === -1) || k.indexOf(mk + '#') === 0) {
        shVlxMisa.deleteRow(i + 2);
      }
    }
  }
  var jsonStr = JSON.stringify(cacheObj);
  var nowStr = new Date().toISOString();
  var chunkSize = 45000;
  var rows = [];
  for (var off = 0, cIdx = 0; off < jsonStr.length || cIdx === 0; off += chunkSize, cIdx++) {
    rows.push([cIdx === 0 ? mk : (mk + '#' + cIdx), jsonStr.slice(off, off + chunkSize), nowStr]);
  }
  shVlxMisa.getRange(shVlxMisa.getLastRow() + 1, 1, rows.length, 3).setValues(rows);
}

function readVlxApprovals(shVlxAppr, monthKey) {
  var lastR = shVlxAppr.getLastRow();
  var out = {};
  if (lastR < 2) return out;
  var mk = normMonthKey(monthKey);
  var vals = shVlxAppr.getRange(2, 1, lastR - 1, 3).getValues();
  for (var i = 0; i < vals.length; i++) {
    if (normMonthKey(vals[i][0]) !== mk) continue;
    var dKey = String(Number(vals[i][1]));
    try { out[dKey] = JSON.parse(String(vals[i][2] || '{}')); } catch (e) {}
  }
  return out;
}

function writeVlxApprovals(shVlxAppr, monthKey, days, approvalObj) {
  var mk = normMonthKey(monthKey);
  shVlxAppr.getRange('A:A').setNumberFormat('@');
  var lastR = shVlxAppr.getLastRow();
  var existing = lastR >= 2 ? shVlxAppr.getRange(2, 1, lastR - 1, 2).getValues() : [];
  var ts = new Date();
  var obj = approvalObj || {};
  var jsonStr = JSON.stringify(obj);
  var statusVi = approvalStatusVi_(obj.status || 'draft');
  var touched = [];
  ensureMinCols_(shVlxAppr, 7);
  for (var idx = 0; idx < days.length; idx++) {
    var dNum = Number(days[idx]);
    var foundRow = -1;
    for (var i = 0; i < existing.length; i++) {
      if (normMonthKey(existing[i][0]) === mk && Number(existing[i][1]) === dNum) {
        foundRow = i + 2;
        break;
      }
    }
    var rowData = [mk, dNum, jsonStr, ts, statusVi, String(obj.by || ''), String(obj.note || '')];
    if (foundRow > 0) {
      shVlxAppr.getRange(foundRow, 1, 1, 7).setValues([rowData]);
      touched.push(foundRow);
    } else {
      shVlxAppr.appendRow(rowData);
      existing.push([mk, dNum]);
      touched.push(shVlxAppr.getLastRow());
    }
  }
  for (var t = 0; t < touched.length; t++) {
    formatVlxApprRows_(shVlxAppr, touched[t], 1);
  }
}

function buildState(sheets, monthKey) {
  var cfg = readSettings(sheets.shSettings);
  return {
    ok: true,
    monthKey: monthKey,
    workers: cfg.workers || null,
    settings: cfg.settings || null,
    pipeCatalog: cfg.pipeCatalog || null,
    entries: readMonthEntries(sheets.shEntries, monthKey),
    approvals: readMonthApprovals(sheets.shApprovals, monthKey),
    bravoCache: readBravoCache(sheets.shBravo, monthKey),
    auditLogs: readMonthAuditLogs(sheets.shAudit, monthKey),
    vlxSettings: cfg.vlxSettings || null,
    vlxAttendance: readVlxMonthAttendance(sheets.shVlxAtt, monthKey),
    vlxMisaCache: readVlxMisaCache(sheets.shVlxMisa, monthKey),
    vlxApprovals: readVlxApprovals(sheets.shVlxAppr, monthKey)
  };
}

function sendAccountantReminderEmail(monthKey, isTest) {
  var sheets = getOrCreateSheets();
  var cfg = readSettings(sheets.shSettings);
  var s = cfg.settings || {};
  var toEmail = String(s.accountantEmail || '').trim();
  if (!toEmail) {
    throw new Error('Chua cau hinh Email Ke toan trong muc Cai dat.');
  }
  var ccEmails = String(s.ccEmails || '').trim();
  var entries = readMonthEntries(sheets.shEntries, monthKey);
  var approvals = readMonthApprovals(sheets.shApprovals, monthKey);

  var daySet = {};
  var totalQty = 0;
  var totalMeters = 0;
  for (var i = 0; i < entries.length; i++) {
    daySet[entries[i].day] = true;
    totalQty += Number(entries[i].qty || 0);
    totalMeters += Number(entries[i].qty || 0) * Number(entries[i].length || 0);
  }
  var daysWithData = Object.keys(daySet).length;
  var approvedCount = 0;
  for (var dKey in daySet) {
    if (approvals[dKey] && approvals[dKey].status === 'approved') approvedCount++;
  }

  var subject = (isTest ? '[TEST] ' : '') + '[Kiểu Việt] Nhắc lịch kết xuất Bravo & tính lương khoán cống tháng ' + monthKey;
  var body =
    'Kính gửi Bộ phận Kế toán - Công ty Kiểu Việt,\n\n' +
    'Hôm nay là kỳ nhắc lịch (ngày 26-27 hàng tháng) để thực hiện kết xuất file thành phẩm từ phần mềm Bravo (thành phẩm XX.Xls) và đối chiếu tính lương khoán đội cống tháng ' + monthKey + '.\n\n' +
    'Tình hình cập nhật hiện tại trên hệ thống:\n' +
    '- Số ngày đã nhập sản lượng: ' + daysWithData + ' ngày (' + totalQty + ' cống / ' + (Math.round(totalMeters * 100) / 100) + ' m)\n' +
    '- Số ngày đã được QC/GĐ nhà máy phê duyệt: ' + approvedCount + '/' + daysWithData + ' ngày\n\n' +
    'Vui lòng mở Web Khoán Công Kiểu Việt (tài khoản Kế toán) để upload file Bravo, kiểm tra đối chiếu và xuất bảng lương Excel.\n\n' +
    'Trân trọng,\nHệ thống Khoán Công Kiểu Việt';

  var opts = ccEmails ? { cc: ccEmails } : {};
  MailApp.sendEmail(toEmail, subject, body, opts);
  return { sentTo: toEmail, cc: ccEmails, monthKey: monthKey };
}

/**
 * Ham chay tu dong hang ngay luc 08:00 sang (qua Google Apps Script Trigger)
 */
function checkAndSendMonthlyReminder() {
  var now = new Date();
  var day = now.getDate();
  var sheets = getOrCreateSheets();
  var cfg = readSettings(sheets.shSettings);
  var s = cfg.settings || {};
  if (s.reminderEnabled === false) return;
  var reminderDays = Array.isArray(s.reminderDays) && s.reminderDays.length ? s.reminderDays : [26, 27];
  if (reminderDays.indexOf(day) === -1) return;

  var dateStr = Utilities.formatDate(now, Session.getScriptTimeZone() || 'Asia/Ho_Chi_Minh', 'yyyy-MM-dd');
  if (cfg.lastReminderSentDate === dateStr) return;

  var monthKey = Utilities.formatDate(now, Session.getScriptTimeZone() || 'Asia/Ho_Chi_Minh', 'yyyy-MM');
  sendAccountantReminderEmail(monthKey, false);
  writeSettingKey(sheets.shSettings, 'lastReminderSentDate', dateStr);
}

function ensureDailyTrigger() {
  var triggers = ScriptApp.getProjectTriggers();
  for (var i = 0; i < triggers.length; i++) {
    if (triggers[i].getHandlerFunction() === 'checkAndSendMonthlyReminder') {
      return { alreadyExists: true };
    }
  }
  ScriptApp.newTrigger('checkAndSendMonthlyReminder').timeBased().everyDays(1).atHour(8).create();
  return { created: true };
}

function doGet(e) {
  try {
    var params = (e && e.parameter) ? e.parameter : {};
    var action = String(params.action || 'state');
    if (action === 'ping') return jsonOut({ ok: true, service: 'khoan-cong-kieu-viet-gas' });
    var monthKey = String(params.month || '');
    var sheets = getOrCreateSheets();

    return jsonOut(buildState(sheets, monthKey));
  } catch (err) {
    return jsonOut({ ok: false, error: err.message });
  }
}

// ==================== GEMINI QUA MÁY CHỦ ====================
// Key Gemini lưu trong Script Properties (GEMINI_API_KEY), không bao giờ trả về trình duyệt.
// App gửi ảnh lên đây, Apps Script gọi Gemini rồi trả kết quả, nên không máy nào phải nhập key.
var GEMINI_API = 'https://generativelanguage.googleapis.com/v1beta';
var GEMINI_FALLBACK = ['gemini-flash-latest', 'gemini-2.5-flash'];

function getGeminiKey_() {
  return String(PropertiesService.getScriptProperties().getProperty('GEMINI_API_KEY') || '').trim();
}

function rankGeminiModels_(models) {
  var ver = function (n) { var m = String(n).match(/gemini-(\d+(?:\.\d+)?)/); return m ? parseFloat(m[1]) : 0; };
  return (models || [])
    .filter(function (m) { return (m.supportedGenerationMethods || []).indexOf('generateContent') !== -1; })
    .map(function (m) { return String(m.name || '').replace(/^models\//, ''); })
    .filter(function (n) { return /flash/i.test(n) && !/(lite|tts|image|audio|live|embedding|thinking|8b)/i.test(n); })
    .map(function (n) { return { n: n, stable: /(preview|exp|-\d{2}-\d{2}|-\d{3,})/i.test(n) ? 0 : 1, latest: /latest/i.test(n) ? 1 : 0, v: ver(n) }; })
    .sort(function (a, b) { return (b.stable - a.stable) || (b.v - a.v) || (a.latest - b.latest); })
    .map(function (x) { return x.n; });
}

function listGeminiModels_(key, useCache) {
  var cache = CacheService.getScriptCache();
  if (useCache) {
    var hit = cache.get('gemini_models_v1');
    if (hit) return JSON.parse(hit);
  }
  var models = [];
  var token = '';
  for (var i = 0; i < 5; i++) {
    var r = UrlFetchApp.fetch(GEMINI_API + '/models?pageSize=200' + (token ? '&pageToken=' + encodeURIComponent(token) : '') + '&key=' + encodeURIComponent(key), { muteHttpExceptions: true });
    if (r.getResponseCode() !== 200) {
      if (i === 0) throw new Error('Key Gemini không hợp lệ (HTTP ' + r.getResponseCode() + ').');
      break;
    }
    var d = JSON.parse(r.getContentText());
    models = models.concat(d.models || []);
    if (!d.nextPageToken) break;
    token = d.nextPageToken;
  }
  var ranked = rankGeminiModels_(models).slice(0, 4);
  var list = ranked.concat(GEMINI_FALLBACK.filter(function (x) { return ranked.indexOf(x) === -1; }));
  if (ranked.length) cache.put('gemini_models_v1', JSON.stringify(list), 6 * 3600);
  return list;
}

function applyFastThinking_(request, model, body) {
  var mode = String((body && body.thinkingMode) || (body && body.pipeScanFast ? 'low' : 'low')).toLowerCase();
  if (mode === 'deep') {
    delete request.generationConfig.thinkingConfig;
    return;
  }
  if (/^gemini-3/i.test(model)) {
    request.generationConfig.thinkingConfig = { thinkingLevel: mode === 'minimal' ? 'MINIMAL' : 'LOW' };
  } else if (/^gemini-2\.5/i.test(model)) {
    request.generationConfig.thinkingConfig = { thinkingBudget: mode === 'minimal' ? 0 : 128 };
  } else {
    delete request.generationConfig.thinkingConfig;
  }
}

function geminiProxy_(body) {
  var started = Date.now();
  var key = getGeminiKey_();
  if (!key) return { ok: false, error: 'Máy chủ chưa có key Gemini.', needKey: true };
  var request = {
    contents: [{ parts: [{ text: String(body.prompt || '') }, { inlineData: { mimeType: String(body.mime || 'image/jpeg'), data: String(body.base64 || '') } }] }],
    generationConfig: { temperature: 0, responseMimeType: 'application/json' },
  };
  var errors = [];
  var props = PropertiesService.getScriptProperties();
  var preferred = props.getProperty('GEMINI_LAST_WORKING_MODEL');
  var candidates = preferred ? [preferred] : listGeminiModels_(key, true);
  var generationMs = 0;
  for (var i = 0; i < candidates.length; i++) {
    var model = candidates[i];
    applyFastThinking_(request, model, body);
    var generationStart = Date.now();
    var r = UrlFetchApp.fetch(GEMINI_API + '/models/' + model + ':generateContent?key=' + encodeURIComponent(key), {
      method: 'post', contentType: 'application/json', payload: JSON.stringify(request), muteHttpExceptions: true,
    });
    var code = r.getResponseCode();
    var txt = r.getContentText();
    if (code === 400 && request.generationConfig.thinkingConfig && /thinking/i.test(txt)) {
      delete request.generationConfig.thinkingConfig;
      r = UrlFetchApp.fetch(GEMINI_API + '/models/' + model + ':generateContent?key=' + encodeURIComponent(key), {
        method: 'post', contentType: 'application/json', payload: JSON.stringify(request), muteHttpExceptions: true,
      });
      code = r.getResponseCode();
      txt = r.getContentText();
    }
    generationMs += Date.now() - generationStart;
    if (code === 200) {
      var data = JSON.parse(txt);
      var parts = (data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts) || [];
      var text = parts.map(function (p) { return p.text || ''; }).join('');
      var usage = data.usageMetadata || {};
      if (text && model !== preferred) props.setProperty('GEMINI_LAST_WORKING_MODEL', model);
      return {
        ok: true,
        model: model,
        text: text,
        timing: {
          generationMs: generationMs,
          serverMs: Date.now() - started,
          attempts: i + 1,
          thoughtsTokens: usage.thoughtsTokenCount || 0,
          outputTokens: usage.candidatesTokenCount || 0,
        },
      };
    }
    var msg = 'HTTP ' + code;
    try { msg = JSON.parse(txt).error.message || msg; } catch (_) {}
    if (code === 429) return { ok: false, error: 'Hết hạn mức miễn phí tạm thời: ' + msg };
    if (code === 400 && /api key/i.test(msg)) return { ok: false, error: 'Key Gemini trên máy chủ không hợp lệ: ' + msg };
    if (/no longer available|not found|not supported/i.test(msg)) CacheService.getScriptCache().remove('gemini_models_v1');
    errors.push(model + ': ' + msg);
    if (i === 0 && preferred) {
      candidates = candidates.concat(listGeminiModels_(key, true).filter(function (candidate) { return candidate !== preferred; }));
    }
  }
  return { ok: false, error: 'Không gọi được model Gemini nào. ' + errors.join(' | ') };
}

// Lưu key lần đầu từ app. Đã có key thì chỉ đổi được khi gửi kèm đúng key cũ.
function setGeminiKey_(body) {
  var key = String(body.key || '').replace(/\s+/g, '').replace(/^["'“”]+|["'“”]+$/g, '');
  if (!key) return { ok: false, error: 'Chưa nhập key.' };
  // Không đoán dạng key: Google tự kiểm tra ở bước dưới.
  var cur = getGeminiKey_();
  if (cur && String(body.currentKey || '').trim() !== cur) return { ok: false, error: 'Máy chủ đã có key. Muốn đổi key, sửa GEMINI_API_KEY trong Script Properties.' };
  listGeminiModels_(key, false); // ném lỗi nếu key sai
  PropertiesService.getScriptProperties().setProperty('GEMINI_API_KEY', key);
  PropertiesService.getScriptProperties().deleteProperty('GEMINI_LAST_WORKING_MODEL');
  CacheService.getScriptCache().remove('gemini_models_v1');
  return { ok: true, hasKey: true };
}

// Chạy hàm này một lần trong trình chỉnh sửa (chọn capQuyenKetNoi → Chạy) để Google hỏi quyền
// "kết nối dịch vụ bên ngoài" mà Gemini cần.
function capQuyenKetNoi() {
  var r = UrlFetchApp.fetch('https://generativelanguage.googleapis.com/', { muteHttpExceptions: true });
  Logger.log('Kết nối ra ngoài được phép, HTTP ' + r.getResponseCode());
}

function doPost(e) {
  // Các lệnh Gemini không đụng tới Sheets, chạy ngoài khóa để không chặn việc lưu công.
  try {
    var pre = JSON.parse((e && e.postData && e.postData.contents) ? e.postData.contents : '{}');
    if (pre.action === 'geminiStatus') return jsonOut({ ok: true, hasKey: Boolean(getGeminiKey_()) });
    if (pre.action === 'geminiProxy') return jsonOut(geminiProxy_(pre));
    if (pre.action === 'setGeminiKey') return jsonOut(setGeminiKey_(pre));
    if (pre.action === 'ping') return jsonOut({ ok: true, service: 'khoan-cong-kieu-viet-gas' });
  } catch (err0) {
    return jsonOut({ ok: false, error: err0.message });
  }
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var raw = (e && e.postData && e.postData.contents) ? e.postData.contents : '{}';
    var body = JSON.parse(raw);
    var action = String(body.action || '');
    var monthKey = normMonthKey(body.monthKey || '');
    if (action === 'formatSheet') {
      var fmtInfo = chuanHoaToanBoSheet();
      return jsonOut({ ok: true, formatted: fmtInfo });
    }
    var sheets = getOrCreateSheets();
    var shE = sheets.shEntries;
    var cfg = readSettings(sheets.shSettings);
    var wMap = buildWorkerNameMap_(cfg);
    var needSummaryRefresh = false;
    var needCatalogRefresh = false;

    if (action === 'addScannedEntries') {
      needCatalogRefresh = saveScannedEntries_(sheets, monthKey, body);
      needSummaryRefresh = true;
    } else if (action === 'addEntry') {
      ensureMinCols_(shE, 13);
      shE.appendRow(entryRow_(monthKey, body.entry || {}, new Date(), wMap));
      formatEntryRows_(shE, shE.getLastRow(), 1);
      needSummaryRefresh = true;
    } else if (action === 'addShiftPair') {
      var pairList = body.entries || [];
      var nowTs = new Date();
      if (pairList.length > 0) {
        ensureMinCols_(shE, 13);
        var pairRows = [];
        for (var pIdx = 0; pIdx < pairList.length; pIdx++) {
          pairRows.push(entryRow_(monthKey, pairList[pIdx] || {}, nowTs, wMap));
        }
        var pairStart = shE.getLastRow() + 1;
        shE.getRange(pairStart, 1, pairRows.length, 13).setValues(pairRows);
        formatEntryRows_(shE, pairStart, pairRows.length);
      }
      needSummaryRefresh = true;
    } else if (action === 'updateEntry') {
      var upd = body.entry;
      var lastR = shE.getLastRow();
      if (lastR >= 2) {
        ensureMinCols_(shE, 13);
        var ids = shE.getRange(2, 1, lastR - 1, 1).getValues();
        for (var i = 0; i < ids.length; i++) {
          if (String(ids[i][0]) === String(upd.id)) {
            shE.getRange(i + 2, 1, 1, 13).setValues([entryRow_(monthKey, upd, new Date(), wMap)]);
            formatEntryRows_(shE, i + 2, 1);
            break;
          }
        }
      }
      needSummaryRefresh = true;
    } else if (action === 'splitEntry') {
      var orig = body.updatedOriginal;
      var added = body.addedEntry;
      var lastR2 = shE.getLastRow();
      ensureMinCols_(shE, 13);
      if (lastR2 >= 2) {
        var ids2 = shE.getRange(2, 1, lastR2 - 1, 1).getValues();
        for (var j = 0; j < ids2.length; j++) {
          if (String(ids2[j][0]) === String(orig.id)) {
            var rowNum = j + 2;
            var origLen = Number(orig.length || shE.getRange(rowNum, 7).getValue() || 0);
            var origQty = Number(orig.qty || 0);
            shE.getRange(rowNum, 8).setValue(origQty);
            shE.getRange(rowNum, 11).setValue(new Date());
            shE.getRange(rowNum, 13).setValue(Math.round(origLen * origQty * 100) / 100);
            formatEntryRows_(shE, rowNum, 1);
            break;
          }
        }
      }
      shE.appendRow(entryRow_(monthKey, added || {}, new Date(), wMap));
      formatEntryRows_(shE, shE.getLastRow(), 1);
      needSummaryRefresh = true;
    } else if (action === 'deleteEntry') {
      var delId = String(body.id || '');
      var lastR3 = shE.getLastRow();
      if (lastR3 >= 2) {
        var ids3 = shE.getRange(2, 1, lastR3 - 1, 1).getValues();
        for (var k = ids3.length - 1; k >= 0; k--) {
          if (String(ids3[k][0]) === delId) {
            shE.deleteRow(k + 2);
            break;
          }
        }
      }
      needSummaryRefresh = true;
    } else if (action === 'replaceDaysEntries') {
      var targetDays = body.days || [];
      var newEntries = body.entries || [];
      var lastR4 = shE.getLastRow();
      if (lastR4 >= 2) {
        var vals4 = shE.getRange(2, 1, lastR4 - 1, 3).getValues();
        for (var rIdx = vals4.length - 1; rIdx >= 0; rIdx--) {
          if (normMonthKey(vals4[rIdx][1]) === normMonthKey(monthKey) && targetDays.indexOf(Number(vals4[rIdx][2])) !== -1) {
            shE.deleteRow(rIdx + 2);
          }
        }
      }
      if (newEntries.length > 0) {
        ensureMinCols_(shE, 13);
        var rowsToAppend = [];
        var ts = new Date();
        for (var m = 0; m < newEntries.length; m++) {
          rowsToAppend.push(entryRow_(monthKey, newEntries[m] || {}, ts, wMap));
        }
        var repStart = shE.getLastRow() + 1;
        shE.getRange(repStart, 1, rowsToAppend.length, 13).setValues(rowsToAppend);
        formatEntryRows_(shE, repStart, rowsToAppend.length);
      }
      needSummaryRefresh = true;
    } else if (action === 'setApprovals') {
      writeMonthApprovals(sheets.shApprovals, monthKey, body.days || [], body.approval || {});
      needSummaryRefresh = true;
    } else if (action === 'saveSettings') {
      if (body.workers) writeSettingKey(sheets.shSettings, 'workers', body.workers);
      if (body.settings) writeSettingKey(sheets.shSettings, 'settings', body.settings);
      if (body.pipeCatalog) writeSettingKey(sheets.shSettings, 'pipeCatalog', body.pipeCatalog);
      needSummaryRefresh = true;
      needCatalogRefresh = true;
    } else if (action === 'saveBravoCache') {
      writeBravoCache(sheets.shBravo, monthKey, body.bravoCache || null);
    } else if (action === 'saveVlxDay') {
      var oneDayMap = {};
      oneDayMap[String(Number(body.day))] = body.records || {};
      writeVlxDays(sheets.shVlxAtt, monthKey, oneDayMap);
    } else if (action === 'saveVlxBatchDays') {
      writeVlxDays(sheets.shVlxAtt, monthKey, body.daysMap || {});
    } else if (action === 'saveVlxSettings') {
      if (body.vlxSettings) writeSettingKey(sheets.shSettings, 'vlxSettings', body.vlxSettings);
    } else if (action === 'saveVlxMisaCache') {
      writeVlxMisaCache(sheets.shVlxMisa, monthKey, body.vlxMisaCache || null);
    } else if (action === 'setVlxApproval') {
      writeVlxApprovals(sheets.shVlxAppr, monthKey, body.days || [], body.approval || {});
    } else if (action === 'sendReminderNow') {
      var sentInfo = sendAccountantReminderEmail(monthKey, true);
      return jsonOut({ ok: true, sent: sentInfo });
    } else if (action === 'setupTrigger') {
      var trigInfo = ensureDailyTrigger();
      return jsonOut({ ok: true, trigger: trigInfo });
    } else {
      return jsonOut({ ok: false, error: 'Action khong hop le: ' + action });
    }

    if (body.audit) {
      appendAuditLog(sheets.shAudit, monthKey, body.audit);
    }
    if (needSummaryRefresh || needCatalogRefresh) {
      rebuildSummarySheets_(SpreadsheetApp.getActiveSpreadsheet(), sheets, { skipCatalog: !needCatalogRefresh });
    }

    return jsonOut(buildState(sheets, monthKey));
  } catch (err) {
    return jsonOut({ ok: false, error: err.message });
  } finally {
    lock.releaseLock();
  }
}

// ==================== CHUẨN HÓA FORM GOOGLE SHEET KIỂU VIỆT ====================

function ensureMinCols_(sh, numCols) {
  var maxC = sh.getMaxColumns();
  if (maxC < numCols) sh.insertColumnsAfter(maxC, numCols - maxC);
}

function getBorderSolid_() {
  return (typeof SpreadsheetApp !== 'undefined' && SpreadsheetApp.BorderStyle) ? SpreadsheetApp.BorderStyle.SOLID : 'SOLID';
}

function styleRangeKieuViet_(range) {
  range
    .setFontFamily('Times New Roman')
    .setFontSize(11)
    .setFontWeight('normal')
    .setFontStyle('normal')
    .setBackground('#ffffff')
    .setFontColor('#000000')
    .setVerticalAlignment('middle')
    .setBorder(true, true, true, true, true, true, '#000000', getBorderSolid_());
}

function setupSheetLayout_(sh, headers, widths, hiddenCols) {
  ensureMinCols_(sh, headers.length);
  sh.getRange(1, 1, 1, headers.length).setValues([headers]);
  var hRange = sh.getRange(1, 1, 1, headers.length);
  styleRangeKieuViet_(hRange);
  hRange.setFontWeight('bold').setHorizontalAlignment('center').setWrap(true);
  try { sh.setRowHeight(1, 30); } catch (e) {}
  try { sh.setFrozenRows(1); } catch (e) {}
  for (var i = 0; i < widths.length; i++) {
    try { sh.setColumnWidth(i + 1, widths[i]); } catch (e) {}
  }
  try { sh.showColumns(1, sh.getMaxColumns()); } catch (e) {}
  for (var h = 0; h < (hiddenCols || []).length; h++) {
    try { sh.hideColumns(hiddenCols[h]); } catch (e) {}
  }
}

function formatEntryRows_(sh, startRow, numRows) {
  if (!numRows || numRows <= 0 || startRow < 2) return;
  ensureMinCols_(sh, 13);
  var rng = sh.getRange(startRow, 1, numRows, 13);
  styleRangeKieuViet_(rng);
  sh.getRange(startRow, 2, numRows, 1).setNumberFormat('@').setHorizontalAlignment('center');
  sh.getRange(startRow, 3, numRows, 1).setNumberFormat('#,##0').setHorizontalAlignment('center');
  sh.getRange(startRow, 4, numRows, 1).setHorizontalAlignment('left');
  sh.getRange(startRow, 5, numRows, 1).setHorizontalAlignment('left').setWrap(true);
  sh.getRange(startRow, 6, numRows, 1).setNumberFormat('#,##0').setHorizontalAlignment('right');
  sh.getRange(startRow, 7, numRows, 1).setNumberFormat('0.00').setHorizontalAlignment('right');
  sh.getRange(startRow, 8, numRows, 1).setNumberFormat('#,##0').setHorizontalAlignment('right');
  sh.getRange(startRow, 10, numRows, 1).setHorizontalAlignment('left').setWrap(true);
  sh.getRange(startRow, 11, numRows, 1).setNumberFormat('dd/MM/yyyy HH:mm').setHorizontalAlignment('center');
  sh.getRange(startRow, 12, numRows, 1).setHorizontalAlignment('left').setWrap(true);
  sh.getRange(startRow, 13, numRows, 1).setNumberFormat('#,##0.00').setHorizontalAlignment('right');
}

function formatApprovalRows_(sh, startRow, numRows) {
  if (!numRows || numRows <= 0 || startRow < 2) return;
  ensureMinCols_(sh, 7);
  styleRangeKieuViet_(sh.getRange(startRow, 1, numRows, 7));
  sh.getRange(startRow, 1, numRows, 1).setNumberFormat('@').setHorizontalAlignment('center');
  sh.getRange(startRow, 2, numRows, 1).setNumberFormat('#,##0').setHorizontalAlignment('center');
  sh.getRange(startRow, 4, numRows, 1).setHorizontalAlignment('left');
  sh.getRange(startRow, 5, numRows, 1).setNumberFormat('dd/MM/yyyy HH:mm').setHorizontalAlignment('center');
  sh.getRange(startRow, 6, numRows, 1).setHorizontalAlignment('left').setWrap(true);
  sh.getRange(startRow, 7, numRows, 1).setHorizontalAlignment('center');
}

function formatAuditRows_(sh, startRow, numRows) {
  if (!numRows || numRows <= 0 || startRow < 2) return;
  ensureMinCols_(sh, 15);
  styleRangeKieuViet_(sh.getRange(startRow, 1, numRows, 15));
  sh.getRange(startRow, 2, numRows, 1).setNumberFormat('@').setHorizontalAlignment('center');
  sh.getRange(startRow, 3, numRows, 1).setNumberFormat('dd/MM/yyyy HH:mm').setHorizontalAlignment('center');
  sh.getRange(startRow, 6, numRows, 1).setHorizontalAlignment('left');
  sh.getRange(startRow, 8, numRows, 1).setNumberFormat('#,##0').setHorizontalAlignment('center');
  sh.getRange(startRow, 9, numRows, 1).setNumberFormat('@').setHorizontalAlignment('left');
  sh.getRange(startRow, 10, numRows, 3).setHorizontalAlignment('left').setWrap(true);
  sh.getRange(startRow, 14, numRows, 2).setHorizontalAlignment('center');
}

function formatVlxAttRows_(sh, startRow, numRows) {
  if (!numRows || numRows <= 0 || startRow < 2) return;
  ensureMinCols_(sh, 8);
  styleRangeKieuViet_(sh.getRange(startRow, 1, numRows, 8));
  sh.getRange(startRow, 1, numRows, 1).setNumberFormat('@').setHorizontalAlignment('center');
  sh.getRange(startRow, 2, numRows, 1).setNumberFormat('#,##0').setHorizontalAlignment('center');
  sh.getRange(startRow, 3, numRows, 1).setHorizontalAlignment('center');
  sh.getRange(startRow, 5, numRows, 1).setNumberFormat('dd/MM/yyyy HH:mm').setHorizontalAlignment('center');
  sh.getRange(startRow, 6, numRows, 1).setHorizontalAlignment('center');
  sh.getRange(startRow, 7, numRows, 1).setNumberFormat('0.00').setHorizontalAlignment('right');
  sh.getRange(startRow, 8, numRows, 1).setHorizontalAlignment('left').setWrap(true);
}

function formatVlxApprRows_(sh, startRow, numRows) {
  if (!numRows || numRows <= 0 || startRow < 2) return;
  ensureMinCols_(sh, 7);
  styleRangeKieuViet_(sh.getRange(startRow, 1, numRows, 7));
  sh.getRange(startRow, 1, numRows, 1).setNumberFormat('@').setHorizontalAlignment('center');
  sh.getRange(startRow, 2, numRows, 1).setNumberFormat('#,##0').setHorizontalAlignment('center');
  sh.getRange(startRow, 4, numRows, 1).setNumberFormat('dd/MM/yyyy HH:mm').setHorizontalAlignment('center');
  sh.getRange(startRow, 5, numRows, 1).setHorizontalAlignment('center');
  sh.getRange(startRow, 6, numRows, 2).setHorizontalAlignment('left').setWrap(true);
}

function getGroupIdxFromDiam_(diam) {
  var d = Number(diam || 0);
  if (d <= 600) return 0;
  if (d === 800) return 1;
  if (d === 1000) return 2;
  return 3;
}

function getUnitPriceFromCfg_(gIdx, unitPrices) {
  var keys = ['g400_600', 'g800', 'g1000', 'g1200_1500'];
  var p = unitPrices || DEFAULT_UNIT_PRICES_KV_;
  return Number(p[keys[gIdx]] != null ? p[keys[gIdx]] : DEFAULT_UNIT_PRICES_KV_[keys[gIdx]]) || 0;
}

function computeMonthStatsKV_(monthKey, entries, approvals, cfg) {
  var workedIds = {};
  for (var ew = 0; ew < (entries || []).length; ew++) {
    var ewEnt = entries[ew];
    if (Number(ewEnt.qty) > 0 && Array.isArray(ewEnt.workerIds)) {
      for (var ewi = 0; ewi < ewEnt.workerIds.length; ewi++) {
        workedIds[String(ewEnt.workerIds[ewi])] = true;
      }
    }
  }
  var activeWorkers = [];
  var allW = resolveWorkersList_(cfg);
  for (var wi = 0; wi < allW.length; wi++) {
    if (allW[wi] && (allW[wi].active !== false || workedIds[String(allW[wi].id)])) {
      activeWorkers.push(allW[wi]);
    }
  }
  var activeSet = {};
  var workerDayWorked = {};
  for (var ai = 0; ai < activeWorkers.length; ai++) {
    var wid = String(activeWorkers[ai].id);
    activeSet[wid] = true;
    workerDayWorked[wid] = {};
  }
  var st = (cfg && cfg.settings) || {};
  var unitPrices = st.unitPrices || DEFAULT_UNIT_PRICES_KV_;
  var quotaMeters = st.quotaMeters != null ? Number(st.quotaMeters) : DEFAULT_QUOTA_METERS_KV_;
  var bonusPerMeter = st.bonusPerMeter != null ? Number(st.bonusPerMeter) : DEFAULT_BONUS_PER_METER_KV_;
  var minMonthlyWage = st.minMonthlyWage != null ? Number(st.minMonthlyWage) : DEFAULT_MIN_MONTHLY_WAGE_KV_;

  var parts = String(monthKey || '').split('-');
  var yr = Number(parts[0]) || new Date().getFullYear();
  var mo = Number(parts[1]) || 1;
  var numDays = new Date(yr, mo, 0).getDate();

  var batches = [];
  var daysWithData = 0;
  var approvedDays = 0;

  for (var d = 1; d <= numDays; d++) {
    var dayAppr = approvals[String(d)] || { status: 'draft' };
    var rawDayEntries = [];
    for (var ei = 0; ei < entries.length; ei++) {
      if (Number(entries[ei].day) === d && Number(entries[ei].qty) > 0) rawDayEntries.push(entries[ei]);
    }
    if (!rawDayEntries.length) continue;
    daysWithData++;
    if (dayAppr.status === 'approved') approvedDays++;

    var shiftMap = {};
    var shiftKeys = [];
    for (var ri = 0; ri < rawDayEntries.length; ri++) {
      var ent = rawDayEntries[ri];
      var crewMap = {};
      var wIds = Array.isArray(ent.workerIds) ? ent.workerIds : [];
      for (var ci = 0; ci < wIds.length; ci++) {
        if (activeSet[String(wIds[ci])]) crewMap[String(wIds[ci])] = true;
      }
      var uniqueCrew = Object.keys(crewMap).sort();
      var sig = uniqueCrew.join(',');
      if (!shiftMap[sig]) {
        shiftMap[sig] = { crew: uniqueCrew, items: [] };
        shiftKeys.push(sig);
      }
      shiftMap[sig].items.push({
        groupIdx: getGroupIdxFromDiam_(ent.diam),
        length: Number(ent.length || 0),
        qty: Number(ent.qty || 0)
      });
    }

    for (var sk = 0; sk < shiftKeys.length; sk++) {
      var shift = shiftMap[shiftKeys[sk]];
      var grpLists = [[], [], [], []];
      var maxRows = 1;
      for (var g = 0; g < 4; g++) {
        var byLen = {};
        for (var ii = 0; ii < shift.items.length; ii++) {
          var it = shift.items[ii];
          if (it.groupIdx !== g) continue;
          var lk = String(it.length);
          byLen[lk] = (byLen[lk] || 0) + it.qty;
        }
        var lenKeys = Object.keys(byLen).sort(function (a, b) { return Number(b) - Number(a); });
        for (var lki = 0; lki < lenKeys.length; lki++) {
          grpLists[g].push({ length: Number(lenKeys[lki]), qty: byLen[lenKeys[lki]] });
        }
        if (grpLists[g].length > maxRows) maxRows = grpLists[g].length;
      }
      var attendance = {};
      for (var aw = 0; aw < activeWorkers.length; aw++) {
        var aid = String(activeWorkers[aw].id);
        var present = shift.crew.indexOf(aid) !== -1;
        attendance[aid] = present ? 1 : 0;
        if (present) workerDayWorked[aid][String(d)] = true;
      }
      var workerCount = shift.crew.length;
      for (var r = 0; r < maxRows; r++) {
        var rowQty = 0;
        var rowMeters = 0;
        var rowAmount = 0;
        for (var g2 = 0; g2 < 4; g2++) {
          if (r < grpLists[g2].length) {
            var cell = grpLists[g2][r];
            var m = cell.qty * cell.length;
            rowQty += cell.qty;
            rowMeters += m;
            rowAmount += m * getUnitPriceFromCfg_(g2, unitPrices);
          }
        }
        rowMeters = Math.round(rowMeters * 10000) / 10000;
        rowAmount = Math.round(rowAmount * 100) / 100;
        batches.push({
          totalQty: rowQty,
          totalMeters: rowMeters,
          amount: rowAmount,
          attendance: attendance,
          perWorkerPay: workerCount > 0 ? rowAmount / workerCount : 0
        });
      }
    }
  }

  var totalQty = 0, totalMeters = 0, totalAmount = 0;
  for (var bi = 0; bi < batches.length; bi++) {
    totalQty += batches[bi].totalQty;
    totalMeters += batches[bi].totalMeters;
    totalAmount += batches[bi].amount;
  }
  totalMeters = Math.round(totalMeters * 10000) / 10000;
  totalAmount = Math.round(totalAmount * 100) / 100;
  var overMeters = Math.round((totalMeters - quotaMeters) * 10000) / 10000;
  var totalBonus = overMeters > 0 ? Math.round(overMeters * bonusPerMeter * 100) / 100 : 0;
  var participatingCount = 0;
  for (var wp = 0; wp < activeWorkers.length; wp++) {
    if (Object.keys(workerDayWorked[String(activeWorkers[wp].id)]).length > 0) participatingCount++;
  }
  var bonusPerWorker = participatingCount > 0 ? totalBonus / participatingCount : 0;

  var workerSummary = [];
  var totalMinTopUp = 0;
  var totalWorkerIncome = 0;
  for (var wi2 = 0; wi2 < activeWorkers.length; wi2++) {
    var w = activeWorkers[wi2];
    var wid2 = String(w.id);
    var pieceWage = 0;
    for (var bi2 = 0; bi2 < batches.length; bi2++) {
      if (batches[bi2].attendance[wid2] > 0) pieceWage += batches[bi2].attendance[wid2] * batches[bi2].perWorkerPay;
    }
    var daysWorked = Object.keys(workerDayWorked[wid2]).length;
    var workerBonus = daysWorked > 0 ? bonusPerWorker : 0;
    var rawInc = pieceWage + workerBonus;
    var topUp = (daysWorked > 0 && minMonthlyWage > 0 && rawInc < minMonthlyWage) ? (minMonthlyWage - rawInc) : 0;
    var pw = Math.round(pieceWage);
    var bw = Math.round(workerBonus);
    var tu = Math.round(topUp);
    var totInc = Math.round(rawInc + topUp);
    totalMinTopUp += tu;
    totalWorkerIncome += totInc;
    workerSummary.push({
      id: wid2,
      name: String(w.name || wid2),
      daysWorked: daysWorked,
      pieceWage: pw,
      bonusWage: bw,
      minTopUp: tu,
      totalIncome: totInc
    });
  }

  return {
    monthKey: monthKey,
    daysWithData: daysWithData,
    approvedDays: approvedDays,
    entryCount: entries.length,
    totalQty: totalQty,
    totalMeters: totalMeters,
    quotaMeters: quotaMeters,
    overMeters: overMeters > 0 ? overMeters : 0,
    totalAmount: Math.round(totalAmount),
    totalBonus: Math.round(totalBonus),
    minMonthlyWage: minMonthlyWage,
    totalMinTopUp: Math.round(totalMinTopUp),
    totalIncome: Math.round(totalWorkerIncome),
    workerSummary: workerSummary
  };
}

function rebuildKhoanCongSummary_(ss, sheets, cfg) {
  var sh = getSheetCompat_(ss, SHEET_NAMES_KV_.summary, null, ['TỔNG HỢP KHOÁN CỐNG'], []);
  sh.clear();
  try { sh.setHiddenGridlines(true); } catch (e) {}

  var lastE = sheets.shEntries.getLastRow();
  var byMonthEntries = {};
  if (lastE >= 2) {
    var eVals = sheets.shEntries.getRange(2, 1, lastE - 1, 11).getValues();
    for (var i = 0; i < eVals.length; i++) {
      var r = eVals[i];
      var mk = normMonthKey(r[1]);
      if (!/^\d{4}-\d{2}$/.test(mk)) continue;
      if (!byMonthEntries[mk]) byMonthEntries[mk] = [];
      var wIds = [];
      try { wIds = JSON.parse(String(r[8] || '[]')); } catch (e) {}
      byMonthEntries[mk].push({
        day: Number(r[2] || 0),
        diam: Number(r[5] || 0),
        length: Number(r[6] || 0),
        qty: Number(r[7] || 0),
        workerIds: wIds
      });
    }
  }

  var lastA = sheets.shApprovals.getLastRow();
  var byMonthAppr = {};
  if (lastA >= 2) {
    var aVals = sheets.shApprovals.getRange(2, 1, lastA - 1, 6).getValues();
    for (var j = 0; j < aVals.length; j++) {
      var ar = aVals[j];
      var amk = normMonthKey(ar[0]);
      if (!/^\d{4}-\d{2}$/.test(amk)) continue;
      if (!byMonthAppr[amk]) byMonthAppr[amk] = {};
      byMonthAppr[amk][String(Number(ar[1]))] = { status: String(ar[2] || 'draft') };
    }
  }

  var months = Object.keys(byMonthEntries).sort(function (a, b) { return b.localeCompare(a); });
  var widths = [90, 195, 85, 115, 130, 130, 135, 145, 145, 145, 155];
  ensureMinCols_(sh, 11);
  for (var wc = 0; wc < widths.length; wc++) {
    try { sh.setColumnWidth(wc + 1, widths[wc]); } catch (e) {}
  }

  var tz = (typeof Session !== 'undefined' && Session.getScriptTimeZone()) || 'Asia/Ho_Chi_Minh';
  var nowText = (typeof Utilities !== 'undefined')
    ? Utilities.formatDate(new Date(), tz, 'dd/MM/yyyy HH:mm')
    : new Date().toISOString().slice(0, 16).replace('T', ' ');

  sh.getRange('A1:K1').merge().setValue('CÔNG TY CỔ PHẦN NỘI THẤT VÀ VẬT LIỆU XÂY DỰNG KIỂU VIỆT')
    .setFontFamily('Times New Roman').setFontSize(12).setFontWeight('bold').setFontColor('#000000').setBackground('#ffffff').setHorizontalAlignment('left');
  sh.getRange('A2:K2').merge().setValue('BẢNG TỔNG HỢP SẢN LƯỢNG VÀ LƯƠNG KHOÁN ĐỘI CỐNG')
    .setFontFamily('Times New Roman').setFontSize(13).setFontWeight('bold').setFontColor('#000000').setBackground('#ffffff').setHorizontalAlignment('center');
  sh.getRange('A3:K3').merge().setValue('Cập nhật tự động từ phần mềm Khoán Công · ' + nowText)
    .setFontFamily('Times New Roman').setFontSize(10).setFontStyle('italic').setFontColor('#000000').setBackground('#ffffff').setHorizontalAlignment('center');

  var curRow = 5;
  sh.getRange(curRow, 1, 1, 11).merge().setValue('I. TỔNG HỢP SẢN LƯỢNG VÀ GIÁ TRỊ KHOÁN THEO THÁNG')
    .setFontFamily('Times New Roman').setFontSize(11).setFontWeight('bold').setFontColor('#000000').setBackground('#ffffff');
  curRow++;

  var hdr1 = ['Tháng', 'Tiến độ QC duyệt', 'Số mẻ', 'Sản lượng (cái)', 'Tổng mét (m)', 'Định mức (m)', 'Vượt ĐM (m)', 'Tiền khoán (đồng)', 'Thưởng vượt ĐM (đồng)', 'Bù tối thiểu (đồng)', 'Tổng thu nhập (đồng)'];
  sh.getRange(curRow, 1, 1, 11).setValues([hdr1]);
  styleRangeKieuViet_(sh.getRange(curRow, 1, 1, 11));
  sh.getRange(curRow, 1, 1, 11).setFontWeight('bold').setHorizontalAlignment('center').setWrap(true);
  try { sh.setRowHeight(curRow, 30); } catch (e) {}
  curRow++;

  var statsList = [];
  for (var mi = 0; mi < months.length; mi++) {
    statsList.push(computeMonthStatsKV_(months[mi], byMonthEntries[months[mi]], byMonthAppr[months[mi]] || {}, cfg));
  }

  if (statsList.length > 0) {
    var rows1 = [];
    var sumQty = 0, sumMeters = 0, sumOver = 0, sumAmt = 0, sumBonus = 0, sumTopUp = 0, sumInc = 0, sumBatches = 0;
    for (var si = 0; si < statsList.length; si++) {
      var s = statsList[si];
      sumBatches += s.entryCount;
      sumQty += s.totalQty;
      sumMeters += s.totalMeters;
      sumOver += s.overMeters;
      sumAmt += s.totalAmount;
      sumBonus += s.totalBonus;
      sumTopUp += s.totalMinTopUp;
      sumInc += s.totalIncome;
      rows1.push([
        s.monthKey,
        s.approvedDays + '/' + s.daysWithData + ' ngày',
        s.entryCount,
        s.totalQty,
        s.totalMeters,
        s.quotaMeters,
        s.overMeters,
        s.totalAmount,
        s.totalBonus,
        s.totalMinTopUp,
        s.totalIncome
      ]);
    }
    rows1.push([
      'TỔNG CỘNG',
      '',
      sumBatches,
      sumQty,
      Math.round(sumMeters * 100) / 100,
      '',
      Math.round(sumOver * 100) / 100,
      sumAmt,
      sumBonus,
      sumTopUp,
      sumInc
    ]);
    var t1Start = curRow;
    sh.getRange(t1Start, 1, rows1.length, 11).setValues(rows1);
    styleRangeKieuViet_(sh.getRange(t1Start, 1, rows1.length, 11));
    sh.getRange(t1Start, 1, rows1.length, 1).setNumberFormat('@').setHorizontalAlignment('center');
    sh.getRange(t1Start, 2, rows1.length, 1).setHorizontalAlignment('center');
    sh.getRange(t1Start, 3, rows1.length, 2).setNumberFormat('#,##0').setHorizontalAlignment('right');
    sh.getRange(t1Start, 5, rows1.length, 3).setNumberFormat('#,##0.00').setHorizontalAlignment('right');
    sh.getRange(t1Start, 8, rows1.length, 4).setNumberFormat('#,##0').setHorizontalAlignment('right');
    sh.getRange(t1Start + rows1.length - 1, 1, 1, 11).setFontWeight('bold');
    curRow = t1Start + rows1.length + 1;
  } else {
    sh.getRange(curRow, 1, 1, 11).merge().setValue('Chưa có dữ liệu sản lượng cống nào.');
    styleRangeKieuViet_(sh.getRange(curRow, 1, 1, 11));
    sh.getRange(curRow, 1).setHorizontalAlignment('center').setFontStyle('italic');
    curRow += 2;
  }

  for (var mIdx = 0; mIdx < statsList.length; mIdx++) {
    var ms = statsList[mIdx];
    sh.getRange(curRow, 1, 1, 8).merge().setValue('II.' + (mIdx + 1) + '. BẢNG LƯƠNG KHOÁN CHI TIẾT CÔNG NHÂN THÁNG ' + ms.monthKey)
      .setFontFamily('Times New Roman').setFontSize(11).setFontWeight('bold').setFontColor('#000000').setBackground('#ffffff');
    curRow++;

    var hdrW = ['STT', 'Họ và tên công nhân', 'Mã NV', 'Số ngày công', 'Lương khoán (đồng)', 'Thưởng vượt ĐM (đồng)', 'Bù tối thiểu (đồng)', 'Tổng thu nhập (đồng)'];
    sh.getRange(curRow, 1, 1, 8).setValues([hdrW]);
    styleRangeKieuViet_(sh.getRange(curRow, 1, 1, 8));
    sh.getRange(curRow, 1, 1, 8).setFontWeight('bold').setHorizontalAlignment('center').setWrap(true);
    try { sh.setRowHeight(curRow, 28); } catch (e) {}
    curRow++;

    var wRows = [];
    var wTotPiece = 0, wTotBonus = 0, wTotTopUp = 0, wTotInc = 0, wTotDays = 0;
    for (var wi3 = 0; wi3 < ms.workerSummary.length; wi3++) {
      var ws = ms.workerSummary[wi3];
      wTotDays += ws.daysWorked;
      wTotPiece += ws.pieceWage;
      wTotBonus += ws.bonusWage;
      wTotTopUp += ws.minTopUp;
      wTotInc += ws.totalIncome;
      wRows.push([wi3 + 1, ws.name, ws.id, ws.daysWorked, ws.pieceWage, ws.bonusWage, ws.minTopUp, ws.totalIncome]);
    }
    wRows.push(['', 'TỔNG CỘNG', '', wTotDays, wTotPiece, wTotBonus, wTotTopUp, wTotInc]);
    var wStart = curRow;
    sh.getRange(wStart, 1, wRows.length, 8).setValues(wRows);
    styleRangeKieuViet_(sh.getRange(wStart, 1, wRows.length, 8));
    sh.getRange(wStart, 1, wRows.length, 1).setNumberFormat('#,##0').setHorizontalAlignment('center');
    sh.getRange(wStart, 2, wRows.length, 1).setHorizontalAlignment('left');
    sh.getRange(wStart, 3, wRows.length, 2).setHorizontalAlignment('center');
    sh.getRange(wStart, 4, wRows.length, 1).setNumberFormat('#,##0');
    sh.getRange(wStart, 5, wRows.length, 4).setNumberFormat('#,##0').setHorizontalAlignment('right');
    sh.getRange(wStart + wRows.length - 1, 1, 1, 8).setFontWeight('bold');
    curRow = wStart + wRows.length + 1;
  }
  return sh;
}

function rebuildCatalogSheet_(ss, cfg) {
  var sh = getSheetCompat_(ss, SHEET_NAMES_KV_.catalog, null, ['DANH MỤC VÀ ĐƠN GIÁ'], []);
  sh.clear();
  try { sh.setHiddenGridlines(true); } catch (e) {}
  ensureMinCols_(sh, 6);
  var widths = [70, 195, 250, 95, 95, 130];
  for (var i = 0; i < widths.length; i++) {
    try { sh.setColumnWidth(i + 1, widths[i]); } catch (e) {}
  }

  sh.getRange('A1:F1').merge().setValue('DANH MỤC CÔNG NHÂN, ĐƠN GIÁ VÀ QUY CÁCH CỐNG - KIỂU VIỆT')
    .setFontFamily('Times New Roman').setFontSize(12).setFontWeight('bold').setFontColor('#000000').setBackground('#ffffff').setHorizontalAlignment('center');

  var curRow = 3;
  sh.getRange(curRow, 1, 1, 4).merge().setValue('I. DANH SÁCH CÔNG NHÂN ĐỘI CỐNG')
    .setFontFamily('Times New Roman').setFontSize(11).setFontWeight('bold').setFontColor('#000000').setBackground('#ffffff');
  curRow++;
  sh.getRange(curRow, 1, 1, 4).setValues([['STT', 'Mã công nhân', 'Họ và tên', 'Trạng thái']]);
  styleRangeKieuViet_(sh.getRange(curRow, 1, 1, 4));
  sh.getRange(curRow, 1, 1, 4).setFontWeight('bold').setHorizontalAlignment('center');
  curRow++;

  var workers = resolveWorkersList_(cfg);
  var wRows = [];
  for (var wi = 0; wi < workers.length; wi++) {
    var w = workers[wi] || {};
    wRows.push([wi + 1, String(w.id || ''), String(w.name || ''), w.active === false ? 'Ngưng hoạt động' : 'Đang làm việc']);
  }
  if (wRows.length > 0) {
    sh.getRange(curRow, 1, wRows.length, 4).setValues(wRows);
    styleRangeKieuViet_(sh.getRange(curRow, 1, wRows.length, 4));
    sh.getRange(curRow, 1, wRows.length, 2).setHorizontalAlignment('center');
    sh.getRange(curRow, 4, wRows.length, 1).setHorizontalAlignment('center');
    curRow += wRows.length + 1;
  }

  var st = (cfg && cfg.settings) || {};
  var up = st.unitPrices || DEFAULT_UNIT_PRICES_KV_;
  var qm = st.quotaMeters != null ? Number(st.quotaMeters) : DEFAULT_QUOTA_METERS_KV_;
  var bm = st.bonusPerMeter != null ? Number(st.bonusPerMeter) : DEFAULT_BONUS_PER_METER_KV_;
  var mw = st.minMonthlyWage != null ? Number(st.minMonthlyWage) : DEFAULT_MIN_MONTHLY_WAGE_KV_;

  sh.getRange(curRow, 1, 1, 4).merge().setValue('II. ĐƠN GIÁ VÀ ĐỊNH MỨC KHOÁN CỐNG')
    .setFontFamily('Times New Roman').setFontSize(11).setFontWeight('bold').setFontColor('#000000').setBackground('#ffffff');
  curRow++;
  sh.getRange(curRow, 1, 1, 4).setValues([['STT', 'Hạng mục', 'Giá trị áp dụng', 'Đơn vị']]);
  styleRangeKieuViet_(sh.getRange(curRow, 1, 1, 4));
  sh.getRange(curRow, 1, 1, 4).setFontWeight('bold').setHorizontalAlignment('center');
  curRow++;
  var pRows = [
    [1, 'Đơn giá cống D400 - D600', Number(up.g400_600 != null ? up.g400_600 : 45000), 'đồng/mét'],
    [2, 'Đơn giá cống D800', Number(up.g800 != null ? up.g800 : 49500), 'đồng/mét'],
    [3, 'Đơn giá cống D1000', Number(up.g1000 != null ? up.g1000 : 54000), 'đồng/mét'],
    [4, 'Đơn giá cống D1200 - D1500', Number(up.g1200_1500 != null ? up.g1200_1500 : 67500), 'đồng/mét'],
    [5, 'Định mức khoán tháng', qm, 'mét/tháng'],
    [6, 'Đơn giá thưởng vượt định mức', bm, 'đồng/mét'],
    [7, 'Lương tối thiểu / người tham gia', mw, 'đồng/người/tháng']
  ];
  sh.getRange(curRow, 1, pRows.length, 4).setValues(pRows);
  styleRangeKieuViet_(sh.getRange(curRow, 1, pRows.length, 4));
  sh.getRange(curRow, 1, pRows.length, 1).setHorizontalAlignment('center');
  sh.getRange(curRow, 3, pRows.length, 1).setNumberFormat('#,##0').setHorizontalAlignment('right');
  sh.getRange(curRow, 4, pRows.length, 1).setHorizontalAlignment('center');
  curRow += pRows.length + 1;

  var catalog = (cfg && Array.isArray(cfg.pipeCatalog)) ? cfg.pipeCatalog : [];
  sh.getRange(curRow, 1, 1, 6).merge().setValue('III. DANH MỤC QUY CÁCH CỐNG ĐÃ LƯU (' + catalog.length + ' mã)')
    .setFontFamily('Times New Roman').setFontSize(11).setFontWeight('bold').setFontColor('#000000').setBackground('#ffffff');
  curRow++;
  sh.getRange(curRow, 1, 1, 6).setValues([['STT', 'Mã cống', 'Tên quy cách cống', 'ĐK (mm)', 'Dài (m)', 'Phân loại']]);
  styleRangeKieuViet_(sh.getRange(curRow, 1, 1, 6));
  sh.getRange(curRow, 1, 1, 6).setFontWeight('bold').setHorizontalAlignment('center');
  curRow++;
  if (catalog.length > 0) {
    var cRows = [];
    for (var ci = 0; ci < catalog.length; ci++) {
      var c = catalog[ci] || {};
      cRows.push([ci + 1, String(c.code || ''), String(c.name || ''), Number(c.diam || 0), Number(c.length || 0), c.custom ? 'Thêm mới' : 'Chuẩn']);
    }
    sh.getRange(curRow, 1, cRows.length, 6).setValues(cRows);
    styleRangeKieuViet_(sh.getRange(curRow, 1, cRows.length, 6));
    sh.getRange(curRow, 1, cRows.length, 1).setHorizontalAlignment('center');
    sh.getRange(curRow, 4, cRows.length, 1).setNumberFormat('#,##0').setHorizontalAlignment('right');
    sh.getRange(curRow, 5, cRows.length, 1).setNumberFormat('0.00').setHorizontalAlignment('right');
    sh.getRange(curRow, 6, cRows.length, 1).setHorizontalAlignment('center');
  }
  return sh;
}

function rebuildSummarySheets_(ss, sheets, optOpts) {
  var cfg = readSettings(sheets.shSettings);
  rebuildKhoanCongSummary_(ss, sheets, cfg);
  if (!optOpts || !optOpts.skipCatalog) {
    rebuildCatalogSheet_(ss, cfg);
  }
}

function chuanHoaToanBoSheet() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  try { ss.rename(SPREADSHEET_TITLE_KV_); } catch (e) {}

  var sheets = getOrCreateSheets();
  var cfg = readSettings(sheets.shSettings);
  var wMap = buildWorkerNameMap_(cfg);

  // 1. Chi tiết sản lượng
  var shE = sheets.shEntries;
  setupSheetLayout_(
    shE,
    ['Mã mẻ', 'Tháng', 'Ngày', 'Mã cống', 'Quy cách cống', 'ĐK (mm)', 'Dài (m)', 'SL (cái)', 'DS mã CN', 'Ghi chú', 'Cập nhật', 'Công nhân thực hiện', 'Tổng mét (m)'],
    [130, 88, 58, 155, 240, 72, 70, 72, 160, 210, 132, 245, 108],
    [1, 9]
  );
  var lastE = shE.getLastRow();
  if (lastE >= 2) {
    var eCols = Math.min(11, shE.getLastColumn());
    var rawE = shE.getRange(2, 1, lastE - 1, eCols).getValues();
    var outE = [];
    for (var i = 0; i < rawE.length; i++) {
      var r = rawE[i];
      var wIds = [];
      try { wIds = JSON.parse(String(r[8] || '[]')); } catch (e) {}
      var len = Number(r[6] || 0);
      var qty = Number(r[7] || 0);
      outE.push([
        String(r[0] || ''),
        normMonthKey(r[1]),
        Number(r[2] || 0),
        String(r[3] || ''),
        String(r[4] || ''),
        Number(r[5] || 0),
        len,
        qty,
        String(r[8] || '[]'),
        String(r[9] || ''),
        toOptDateVal_(r[10]),
        formatWorkerIdsVi_(wIds, wMap),
        Math.round(len * qty * 100) / 100
      ]);
    }
    shE.getRange(2, 1, outE.length, 13).setValues(outE);
    formatEntryRows_(shE, 2, outE.length);
  }

  // 2. Duyệt QC
  var shA = sheets.shApprovals;
  setupSheetLayout_(
    shA,
    ['Tháng', 'Ngày', 'Mã trạng thái', 'Người duyệt', 'Thời gian duyệt', 'Ghi chú QC', 'Trạng thái duyệt'],
    [88, 62, 110, 195, 138, 280, 140],
    [3]
  );
  var lastA = shA.getLastRow();
  if (lastA >= 2) {
    var aCols = Math.min(6, shA.getLastColumn());
    var rawA = shA.getRange(2, 1, lastA - 1, aCols).getValues();
    var outA = [];
    for (var j = 0; j < rawA.length; j++) {
      var ar = rawA[j];
      var st = String(ar[2] || 'draft');
      outA.push([normMonthKey(ar[0]), Number(ar[1] || 0), st, String(ar[3] || ''), toOptDateVal_(ar[4]), String(ar[5] || ''), approvalStatusVi_(st)]);
    }
    shA.getRange(2, 1, outA.length, 7).setValues(outA);
    formatApprovalRows_(shA, 2, outA.length);
  }

  // 3. Nhật ký thay đổi
  var shL = sheets.shAudit;
  setupSheetLayout_(
    shL,
    ['Mã log', 'Tháng', 'Thời gian', 'Tài khoản', 'Vai trò', 'Người thực hiện', 'Mã thao tác', 'Ngày', 'Mã cống', 'Nội dung thao tác', 'Trước', 'Sau', 'Liên quan tiền', 'Loại thao tác', 'Ảnh hưởng lương'],
    [130, 86, 135, 110, 95, 170, 110, 58, 135, 310, 210, 210, 90, 135, 115],
    [1, 4, 5, 7, 13]
  );
  var lastL = shL.getLastRow();
  if (lastL >= 2) {
    var lCols = Math.min(13, shL.getLastColumn());
    var rawL = shL.getRange(2, 1, lastL - 1, lCols).getValues();
    var outL = [];
    for (var k = 0; k < rawL.length; k++) {
      var lr = rawL[k];
      var hasMoney = Boolean(lr[12]);
      outL.push([
        String(lr[0] || ''),
        normMonthKey(lr[1]),
        toOptDateVal_(lr[2]),
        String(lr[3] || ''),
        String(lr[4] || ''),
        String(lr[5] || ''),
        String(lr[6] || ''),
        lr[7] ? Number(lr[7]) : '',
        normTargetCode_(lr[8]),
        String(lr[9] || ''),
        String(lr[10] || ''),
        String(lr[11] || ''),
        hasMoney,
        auditActionVi_(lr[6] || ''),
        hasMoney ? 'Có' : 'Không'
      ]);
    }
    shL.getRange(2, 1, outL.length, 15).setValues(outL);
    formatAuditRows_(shL, 2, outL.length);
  }

  // 4. Chấm công VLXD & Duyệt VLXD
  var shVA = sheets.shVlxAtt;
  setupSheetLayout_(
    shVA,
    ['Tháng', 'Ngày', 'Mã NV', 'JSON', 'Cập nhật', 'Ký hiệu chấm công', 'Tăng ca (giờ)', 'Ghi chú'],
    [86, 58, 105, 150, 135, 130, 105, 240],
    [4]
  );
  var lastVA = shVA.getLastRow();
  if (lastVA >= 2) {
    var rawVA = shVA.getRange(2, 1, lastVA - 1, Math.min(5, shVA.getLastColumn())).getValues();
    var outVA = [];
    for (var vi = 0; vi < rawVA.length; vi++) {
      var vr = rawVA[vi];
      var vObj = {};
      try { vObj = JSON.parse(String(vr[3] || '{}')); } catch (e) {}
      outVA.push(vlxAttRow_(normMonthKey(vr[0]), Number(vr[1] || 0), String(vr[2] || ''), vObj, vr[4]));
    }
    shVA.getRange(2, 1, outVA.length, 8).setValues(outVA);
    formatVlxAttRows_(shVA, 2, outVA.length);
  }

  var shVP = sheets.shVlxAppr;
  setupSheetLayout_(
    shVP,
    ['Tháng', 'Ngày', 'JSON', 'Cập nhật', 'Trạng thái duyệt', 'Người duyệt', 'Ghi chú'],
    [86, 58, 150, 135, 135, 175, 240],
    [3]
  );
  var lastVP = shVP.getLastRow();
  if (lastVP >= 2) {
    var rawVP = shVP.getRange(2, 1, lastVP - 1, Math.min(4, shVP.getLastColumn())).getValues();
    var outVP = [];
    for (var pi = 0; pi < rawVP.length; pi++) {
      var pr = rawVP[pi];
      var pObj = {};
      try { pObj = JSON.parse(String(pr[2] || '{}')); } catch (e) {}
      outVP.push([normMonthKey(pr[0]), Number(pr[1] || 0), String(pr[2] || '{}'), toOptDateVal_(pr[3]), approvalStatusVi_(pObj.status || 'draft'), String(pObj.by || ''), String(pObj.note || '')]);
    }
    shVP.getRange(2, 1, outVP.length, 7).setValues(outVP);
    formatVlxApprRows_(shVP, 2, outVP.length);
  }

  // 5. Ẩn 3 sheet kỹ thuật (JSON cấu hình & cache Bravo/MISA, không lộ mật khẩu tài khoản)
  var techSheets = [sheets.shSettings, sheets.shBravo, sheets.shVlxMisa];
  for (var tsIdx = 0; tsIdx < techSheets.length; tsIdx++) {
    try { techSheets[tsIdx].hideSheet(); } catch (e) {}
  }

  // 6. Dựng sheet Tổng hợp & Danh mục
  var shSum = rebuildKhoanCongSummary_(ss, sheets, cfg);
  var shCat = rebuildCatalogSheet_(ss, cfg);

  // 7. Sắp xếp lại thứ tự tab
  var ordered = [shSum, shE, shA, shL, shCat, shVA, shVP, sheets.shSettings, sheets.shBravo, sheets.shVlxMisa];
  for (var oi = 0; oi < ordered.length; oi++) {
    try {
      ss.setActiveSheet(ordered[oi]);
      ss.moveActiveSheet(oi + 1);
    } catch (e) {}
  }
  try { ss.setActiveSheet(shSum); } catch (e) {}

  // 8. Xóa Trang tính1 / Sheet1 rỗng nếu còn thừa
  var emptyNames = ['Trang tính1', 'Sheet1'];
  for (var en = 0; en < emptyNames.length; en++) {
    var shEmpty = ss.getSheetByName(emptyNames[en]);
    if (shEmpty && shEmpty.getLastRow() === 0 && ss.getSheets().length > 1) {
      try { ss.deleteSheet(shEmpty); } catch (e) {}
    }
  }

  return {
    title: SPREADSHEET_TITLE_KV_,
    entriesCount: Math.max(0, lastE - 1),
    approvalsCount: Math.max(0, lastA - 1),
    auditCount: Math.max(0, lastL - 1)
  };
}
