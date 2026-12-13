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

function getOrCreateSheets() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var shEntries = ss.getSheetByName('Entries');
  if (!shEntries) {
    shEntries = ss.insertSheet('Entries');
    shEntries.appendRow(['id', 'monthKey', 'day', 'code', 'name', 'diam', 'length', 'qty', 'workerIds', 'note', 'updatedAt']);
    shEntries.setFrozenRows(1);
    shEntries.getRange('B:B').setNumberFormat('@');
  }
  var shApprovals = ss.getSheetByName('Approvals');
  if (!shApprovals) {
    shApprovals = ss.insertSheet('Approvals');
    shApprovals.appendRow(['monthKey', 'day', 'status', 'by', 'at', 'note']);
    shApprovals.setFrozenRows(1);
    shApprovals.getRange('A:A').setNumberFormat('@');
  }
  var shSettings = ss.getSheetByName('Settings');
  if (!shSettings) {
    shSettings = ss.insertSheet('Settings');
    shSettings.appendRow(['key', 'json']);
    shSettings.setFrozenRows(1);
  }
  var shBravo = ss.getSheetByName('BravoCache');
  if (!shBravo) {
    shBravo = ss.insertSheet('BravoCache');
    shBravo.appendRow(['monthKey', 'json', 'updatedAt']);
    shBravo.setFrozenRows(1);
    shBravo.getRange('A:A').setNumberFormat('@');
  }
  var shAudit = ss.getSheetByName('AuditLogs');
  if (!shAudit) {
    shAudit = ss.insertSheet('AuditLogs');
    shAudit.appendRow(['id', 'monthKey', 'timestamp', 'actorUsername', 'actorRole', 'actorName', 'actionType', 'day', 'targetCode', 'summary', 'beforeText', 'afterText', 'hasMoney']);
    shAudit.setFrozenRows(1);
    shAudit.getRange('B:B').setNumberFormat('@');
  }
  var shVlxAtt = ss.getSheetByName('VlxAttendance');
  if (!shVlxAtt) {
    shVlxAtt = ss.insertSheet('VlxAttendance');
    shVlxAtt.appendRow(['monthKey', 'day', 'empCode', 'json', 'updatedAt']);
    shVlxAtt.setFrozenRows(1);
    shVlxAtt.getRange('A:A').setNumberFormat('@');
  }
  var shVlxMisa = ss.getSheetByName('VlxMisaCache');
  if (!shVlxMisa) {
    shVlxMisa = ss.insertSheet('VlxMisaCache');
    shVlxMisa.appendRow(['monthKey', 'json', 'updatedAt']);
    shVlxMisa.setFrozenRows(1);
    shVlxMisa.getRange('A:A').setNumberFormat('@');
  }
  var shVlxAppr = ss.getSheetByName('VlxApprovals');
  if (!shVlxAppr) {
    shVlxAppr = ss.insertSheet('VlxApprovals');
    shVlxAppr.appendRow(['monthKey', 'day', 'json', 'updatedAt']);
    shVlxAppr.setFrozenRows(1);
    shVlxAppr.getRange('A:A').setNumberFormat('@');
  }
  return { shEntries: shEntries, shApprovals: shApprovals, shSettings: shSettings, shBravo: shBravo, shAudit: shAudit, shVlxAtt: shVlxAtt, shVlxMisa: shVlxMisa, shVlxAppr: shVlxAppr };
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
      updatedAt: String(r[10] || '')
    });
  }
  return list;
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
      at: String(r[4] || ''),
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
  for (var dIdx = 0; dIdx < days.length; dIdx++) {
    var dayNum = Number(days[dIdx]);
    var foundRow = -1;
    for (var i = 0; i < existingRows.length; i++) {
      if (normMonthKey(existingRows[i][0]) === mk && Number(existingRows[i][1]) === dayNum) {
        foundRow = i + 2;
        break;
      }
    }
    var rowData = [mk, dayNum, approval.status, approval.by || '', approval.at || new Date().toISOString(), approval.note || ''];
    if (foundRow > 0) {
      shApprovals.getRange(foundRow, 1, 1, 6).setValues([rowData]);
    } else {
      shApprovals.appendRow(rowData);
      existingRows.push([monthKey, dayNum]);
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
      timestamp: String(r[2] || ''),
      actorUsername: String(r[3] || ''),
      actorRole: String(r[4] || ''),
      actorName: String(r[5] || ''),
      actionType: String(r[6] || ''),
      day: r[7] ? Number(r[7]) : null,
      targetCode: String(r[8] || ''),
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
}

function auditRow_(monthKey, log) {
  return [
    log.id || ('log_' + new Date().getTime()),
    monthKey,
    log.timestamp || new Date().toISOString(),
    log.actorUsername || '',
    log.actorRole || '',
    log.actorName || '',
    log.actionType || '',
    log.day ? Number(log.day) : '',
    log.targetCode || '',
    log.summary || '',
    log.beforeText || '',
    log.afterText || '',
    log.hasMoney ? true : false
  ];
}

function appendMissingBatchRows_(sheet, rows) {
  var last = sheet.getLastRow();
  var ids = new Set(last > 1 ? sheet.getRange(2, 1, last - 1, 1).getValues().map(function (r) {
    return String(r[0]);
  }) : []);
  var pending = rows.filter(function (r) { return !ids.has(r[0]); });
  if (!pending.length) return;
  var extra = last + pending.length - sheet.getMaxRows();
  if (extra > 0) sheet.insertRowsAfter(sheet.getMaxRows(), extra);
  sheet.getRange(last + 1, 1, pending.length, pending[0].length).setValues(pending);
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
  var ids = new Set();
  var now = new Date().toISOString();
  var rows = entries.map(function (ent, index) {
    var id = String(ent && ent.id || '');
    if (!/^scan_[a-z0-9_]+$/.test(id) || ids.has(id) || !Number.isInteger(day) ||
        day < 1 || day > maxDay || Number(ent.day) !== day || !ent.code || !ent.name ||
        !Number.isFinite(ent.qty) || ent.qty <= 0 || !Number.isFinite(ent.diam) || ent.diam <= 0 ||
        !Number.isFinite(ent.length) || ent.length <= 0 || !Array.isArray(ent.workerIds) || !ent.workerIds.length ||
        !audits[index] || audits[index].id !== 'log_' + id) throw new Error('Dòng ' + (index + 1) + ' không hợp lệ.');
    ids.add(id);
    return [id, monthKey, day, ent.code, ent.name, ent.diam, ent.length, ent.qty,
      JSON.stringify(ent.workerIds), ent.note || '', now];
  });
  var catalog = readSettings(sheets.shSettings).pipeCatalog;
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
  appendMissingBatchRows_(sheets.shEntries, rows);
  appendMissingBatchRows_(sheets.shAudit, audits.map(function (log) { return auditRow_(monthKey, log); }));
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
  var ts = new Date().toISOString();
  for (var dIdx = 0; dIdx < dayKeys.length; dIdx++) {
    var dStr = dayKeys[dIdx];
    var dayNum = Number(dStr);
    var recMap = daysMap[dStr] || {};
    var codes = Object.keys(recMap);
    for (var cIdx = 0; cIdx < codes.length; cIdx++) {
      var empCode = codes[cIdx];
      var rec = recMap[empCode];
      if (!rec) continue;
      rows.push([mk, dayNum, empCode, JSON.stringify(rec), ts]);
    }
  }
  if (rows.length > 0) {
    shVlxAtt.getRange(shVlxAtt.getLastRow() + 1, 1, rows.length, 5).setValues(rows);
  }
}

function readVlxMisaCache(shVlxMisa, monthKey) {
  return readBravoCache(shVlxMisa, monthKey);
}

function writeVlxMisaCache(shVlxMisa, monthKey, cacheObj) {
  writeBravoCache(shVlxMisa, monthKey, cacheObj);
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
  var ts = new Date().toISOString();
  var jsonStr = JSON.stringify(approvalObj || {});
  for (var idx = 0; idx < days.length; idx++) {
    var dNum = Number(days[idx]);
    var foundRow = -1;
    for (var i = 0; i < existing.length; i++) {
      if (normMonthKey(existing[i][0]) === mk && Number(existing[i][1]) === dNum) {
        foundRow = i + 2;
        break;
      }
    }
    if (foundRow > 0) {
      shVlxAppr.getRange(foundRow, 1, 1, 4).setValues([[mk, dNum, jsonStr, ts]]);
    } else {
      shVlxAppr.appendRow([mk, dNum, jsonStr, ts]);
      existing.push([mk, dNum]);
    }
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
    var sheets = getOrCreateSheets();
    var shE = sheets.shEntries;

    if (action === 'addScannedEntries') {
      saveScannedEntries_(sheets, monthKey, body);
    } else if (action === 'addEntry') {
      var ent = body.entry;
      shE.appendRow([
        ent.id, monthKey, Number(ent.day), ent.code, ent.name,
        Number(ent.diam), Number(ent.length), Number(ent.qty),
        JSON.stringify(ent.workerIds || []), ent.note || '', new Date().toISOString()
      ]);
    } else if (action === 'addShiftPair') {
      var pairList = body.entries || [];
      var nowTs = new Date().toISOString();
      for (var pIdx = 0; pIdx < pairList.length; pIdx++) {
        var pe = pairList[pIdx];
        shE.appendRow([
          pe.id, monthKey, Number(pe.day), pe.code, pe.name,
          Number(pe.diam), Number(pe.length), Number(pe.qty),
          JSON.stringify(pe.workerIds || []), pe.note || '', nowTs
        ]);
      }
    } else if (action === 'updateEntry') {
      var upd = body.entry;
      var lastR = shE.getLastRow();
      if (lastR >= 2) {
        var ids = shE.getRange(2, 1, lastR - 1, 1).getValues();
        for (var i = 0; i < ids.length; i++) {
          if (String(ids[i][0]) === String(upd.id)) {
            shE.getRange(i + 2, 1, 1, 11).setValues([[
              upd.id, monthKey, Number(upd.day), upd.code, upd.name,
              Number(upd.diam), Number(upd.length), Number(upd.qty),
              JSON.stringify(upd.workerIds || []), upd.note || '', new Date().toISOString()
            ]]);
            break;
          }
        }
      }
    } else if (action === 'splitEntry') {
      var orig = body.updatedOriginal;
      var added = body.addedEntry;
      var lastR2 = shE.getLastRow();
      if (lastR2 >= 2) {
        var ids2 = shE.getRange(2, 1, lastR2 - 1, 1).getValues();
        for (var j = 0; j < ids2.length; j++) {
          if (String(ids2[j][0]) === String(orig.id)) {
            shE.getRange(j + 2, 8).setValue(Number(orig.qty));
            shE.getRange(j + 2, 11).setValue(new Date().toISOString());
            break;
          }
        }
      }
      shE.appendRow([
        added.id, monthKey, Number(added.day), added.code, added.name,
        Number(added.diam), Number(added.length), Number(added.qty),
        JSON.stringify(added.workerIds || []), added.note || '', new Date().toISOString()
      ]);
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
        var rowsToAppend = [];
        var ts = new Date().toISOString();
        for (var m = 0; m < newEntries.length; m++) {
          var ne = newEntries[m];
          rowsToAppend.push([
            ne.id, monthKey, Number(ne.day), ne.code, ne.name,
            Number(ne.diam), Number(ne.length), Number(ne.qty),
            JSON.stringify(ne.workerIds || []), ne.note || '', ts
          ]);
        }
        shE.getRange(shE.getLastRow() + 1, 1, rowsToAppend.length, 11).setValues(rowsToAppend);
      }
    } else if (action === 'setApprovals') {
      writeMonthApprovals(sheets.shApprovals, monthKey, body.days || [], body.approval || {});
    } else if (action === 'saveSettings') {
      if (body.workers) writeSettingKey(sheets.shSettings, 'workers', body.workers);
      if (body.settings) writeSettingKey(sheets.shSettings, 'settings', body.settings);
      if (body.pipeCatalog) writeSettingKey(sheets.shSettings, 'pipeCatalog', body.pipeCatalog);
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

    return jsonOut(buildState(sheets, monthKey));
  } catch (err) {
    return jsonOut({ ok: false, error: err.message });
  } finally {
    lock.releaseLock();
  }
}
