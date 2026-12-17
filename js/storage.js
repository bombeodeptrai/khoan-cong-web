(function (root) {
  'use strict';

  const LS_DB_KEY = 'khoan_cong_db_v1';
  const LS_API_KEY = 'khoan_cong_gas_url_v1';
  const LS_ROLE_KEY = 'khoan_cong_session_v2';
  const DEFAULT_API_URL = 'https://script.google.com/macros/s/AKfycbw3wfApEHe1JLgPdIJLb4MFPytY_ei-9XpKVto2Ay2ZrX3XooCE_oYjuwkc5kC_ImrA/exec';

  function clone(v) {
    return JSON.parse(JSON.stringify(v));
  }

  function getEngine() {
    return root.KhoanCongEngine;
  }

  function getApiUrl() {
    try {
      const saved = localStorage.getItem(LS_API_KEY);
      if (saved === '__LOCAL__') return '';
      return (saved && saved.trim()) ? saved.trim() : DEFAULT_API_URL;
    } catch { return DEFAULT_API_URL; }
  }

  function setApiUrl(url) {
    const clean = String(url || '').trim();
    if (clean) localStorage.setItem(LS_API_KEY, clean);
    else localStorage.setItem(LS_API_KEY, '__LOCAL__');
    return clean;
  }

  function getSavedSession() {
    try {
      const raw = localStorage.getItem(LS_ROLE_KEY) || sessionStorage.getItem(LS_ROLE_KEY);
      if (raw) return JSON.parse(raw);
    } catch {}
    return null;
  }

  function setSavedSession(session, remember = true) {
    if (session) {
      const payload = { ...session, remember: Boolean(remember) };
      const val = JSON.stringify(payload);
      sessionStorage.setItem(LS_ROLE_KEY, val);
      if (remember) localStorage.setItem(LS_ROLE_KEY, val);
      else localStorage.removeItem(LS_ROLE_KEY);
    } else {
      sessionStorage.removeItem(LS_ROLE_KEY);
      localStorage.removeItem(LS_ROLE_KEY);
    }
  }

  function mergeSettings(rawSettings) {
    const def = getEngine().DEFAULT_SETTINGS;
    const rawAcc = (rawSettings && rawSettings.roleAccounts) || {};
    return {
      ...clone(def),
      ...(rawSettings || {}),
      unitPrices: { ...def.unitPrices, ...((rawSettings && rawSettings.unitPrices) || {}) },
      roleAccounts: {
        foreman: { ...def.roleAccounts.foreman, ...(rawAcc.foreman || {}) },
        qc: { ...def.roleAccounts.qc, ...(rawAcc.qc || {}) },
        accountant: { ...def.roleAccounts.accountant, ...(rawAcc.accountant || {}) },
      },
      reminderDays: Array.isArray(rawSettings && rawSettings.reminderDays) && rawSettings.reminderDays.length
        ? rawSettings.reminderDays
        : [...def.reminderDays],
    };
  }

  function getDefaultVlxSettings() {
    const m = root.VlxMasterData || { defaultWorkers: [], defaultAliases: [] };
    return {
      workers: clone(m.defaultWorkers || []),
      aliases: clone(m.defaultAliases || []),
      shiftRules: {
        amIn: '07:00',
        amOut: '11:30',
        pmIn: '13:00',
        pmOut: '16:30',
        otMode: 'standard_with_mau3',
        congShiftMode: 'theo_doi_khoan',
      },
      workerDefaults: {},
    };
  }

  function mergeVlxSettings(raw) {
    const def = getDefaultVlxSettings();
    if (!raw || typeof raw !== 'object') return def;
    let mergedAliases = def.aliases;
    if (Array.isArray(raw.aliases) && raw.aliases.length) {
      const byKey = new Map();
      def.aliases.forEach((a) => byKey.set(String(a.alias || '').trim().toLowerCase(), clone(a)));
      raw.aliases.forEach((a) => {
        const k = String((a && a.alias) || '').trim().toLowerCase();
        if (!k) return;
        const base = byKey.get(k) || {};
        byKey.set(k, {
          ...base,
          ...clone(a),
          misaLocation: String(a.misaLocation || '').trim() || base.misaLocation || '',
        });
      });
      mergedAliases = [...byKey.values()];
    }
    return {
      workers: Array.isArray(raw.workers) && raw.workers.length ? clone(raw.workers) : def.workers,
      aliases: mergedAliases,
      shiftRules: { ...def.shiftRules, ...(raw.shiftRules || {}) },
      workerDefaults: raw.workerDefaults && typeof raw.workerDefaults === 'object' ? clone(raw.workerDefaults) : {},
    };
  }

  function mergePipeCatalog(rawCatalog, builtInCatalog) {
    const builtIn = Array.isArray(builtInCatalog) ? clone(builtInCatalog) : [];
    if (!Array.isArray(rawCatalog) || rawCatalog.length === 0) return builtIn;
    const seen = new Set();
    const out = [];
    for (const item of builtIn) {
      if (!item || !item.code) continue;
      const key = String(item.code).trim().toUpperCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(item);
    }
    for (const item of rawCatalog) {
      if (!item || !item.code) continue;
      const key = String(item.code).trim().toUpperCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(clone(item));
    }
    return out;
  }

  function loadLocalDb() {
    const eng = getEngine();
    try {
      const raw = localStorage.getItem(LS_DB_KEY);
      if (raw) {
        const db = JSON.parse(raw);
        if (!db.workers) db.workers = clone(eng.DEFAULT_WORKERS);
        db.settings = mergeSettings(db.settings);
        db.pipeCatalog = mergePipeCatalog(db.pipeCatalog, eng.KNOWN_PIPE_CODES);
        db.vlxSettings = mergeVlxSettings(db.vlxSettings);
        if (!db.months) db.months = {};
        return db;
      }
    } catch {}
    const init = {
      workers: clone(eng.DEFAULT_WORKERS),
      settings: mergeSettings(null),
      pipeCatalog: clone(eng.KNOWN_PIPE_CODES),
      vlxSettings: getDefaultVlxSettings(),
      months: {},
    };
    localStorage.setItem(LS_DB_KEY, JSON.stringify(init));
    return init;
  }

  function saveLocalDb(db) {
    localStorage.setItem(LS_DB_KEY, JSON.stringify(db));
  }

  function parseMonthKey(monthKey) {
    const m = String(monthKey || '').match(/^(\d{4})-(\d{2})$/);
    if (m) return { year: parseInt(m[1], 10), month: parseInt(m[2], 10), monthKey: `${m[1]}-${m[2]}` };
    const now = new Date();
    const y = now.getFullYear();
    const mo = now.getMonth() + 1;
    return { year: y, month: mo, monthKey: `${y}-${String(mo).padStart(2, '0')}` };
  }

  function buildAuditRecord({ actionType, day = null, targetCode = '', summary = '', beforeText = '', afterText = '', hasMoney = false }) {
    const ses = getSavedSession() || {};
    return {
      id: `log_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      timestamp: new Date().toISOString(),
      actorUsername: ses.username || 'system',
      actorRole: ses.role || 'foreman',
      actorName: ses.operatorName || ses.username || 'Hệ thống',
      actionType,
      day: day ? Number(day) : null,
      targetCode: String(targetCode || ''),
      summary: String(summary || ''),
      beforeText: String(beforeText || ''),
      afterText: String(afterText || ''),
      hasMoney: Boolean(hasMoney),
    };
  }

  function pushLocalAudit(db, mk, audit) {
    if (!db.months[mk]) db.months[mk] = { entries: [], bravoCache: null, approvals: {}, auditLogs: [] };
    if (!Array.isArray(db.months[mk].auditLogs)) db.months[mk].auditLogs = [];
    db.months[mk].auditLogs.unshift(audit);
    if (db.months[mk].auditLogs.length > 500) db.months[mk].auditLogs = db.months[mk].auditLogs.slice(0, 500);
  }

  function hydrateState({ monthKey, workers, settings, pipeCatalog, entries, bravoCache, approvals, auditLogs, vlxSettings, vlxAttendance, vlxMisaCache, vlxApprovals, vlxRemoteOutdated, mode }) {
    const eng = getEngine();
    const { year, month, monthKey: mk } = parseMonthKey(monthKey);
    const wList = workers && workers.length ? workers : clone(eng.DEFAULT_WORKERS);
    const sObj = mergeSettings(settings);
    const pCat = mergePipeCatalog(pipeCatalog, eng.KNOWN_PIPE_CODES);
    const entList = entries || [];
    const apprMap = approvals || {};
    const localMirror = loadLocalDb();
    const localMonth = (localMirror.months && localMirror.months[mk]) || {};
    const effVlxSettings = mergeVlxSettings(vlxSettings || localMirror.vlxSettings);
    const effVlxAtt = (vlxAttendance && Object.keys(vlxAttendance).length)
      ? vlxAttendance
      : (localMonth.vlxAttendance || {});
    const effVlxMisa = vlxMisaCache || localMonth.vlxMisaCache || null;
    const effVlxAppr = (vlxApprovals && Object.keys(vlxApprovals).length)
      ? vlxApprovals
      : (localMonth.vlxApprovals || {});

    const calc = eng.calculateMonth({
      year,
      month,
      entries: entList,
      workers: wList,
      settings: sObj,
      approvals: apprMap,
      includeEmptyDays: true,
    });
    const reconciliation = bravoCache
      ? eng.reconcileWithBravo({ year, month, entries: entList, bravoParsed: bravoCache, approvals: apprMap })
      : null;

    return {
      mode,
      monthKey: mk,
      year,
      month,
      workers: wList,
      settings: sObj,
      pipeCatalog: pCat,
      entries: entList,
      approvals: apprMap,
      auditLogs: Array.isArray(auditLogs) ? auditLogs : [],
      bravoCache: bravoCache || null,
      bravoMeta: bravoCache
        ? {
            filename: bravoCache.filename,
            uploadedAt: bravoCache.uploadedAt,
            rowCount: bravoCache.rowCount,
            totalQty: bravoCache.totalQty,
            totalMeters: bravoCache.totalMeters,
            warnings: bravoCache.warnings || [],
          }
        : null,
      calc,
      reconciliation,
      vlxSettings: effVlxSettings,
      vlxAttendance: effVlxAtt,
      vlxMisaCache: effVlxMisa,
      vlxApprovals: effVlxAppr,
      vlxRemoteOutdated: Boolean(vlxRemoteOutdated),
    };
  }

  async function remoteGet(apiUrl, params) {
    const u = new URL(apiUrl);
    Object.entries(params).forEach(([k, v]) => u.searchParams.set(k, v));
    const res = await fetch(u.toString(), { method: 'GET' });
    const data = await res.json();
    if (!data.ok) throw new Error(data.error || 'Lỗi Google Apps Script');
    return data;
  }

  async function remotePost(apiUrl, body) {
    const res = await fetch(apiUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(body),
    });
    const data = await res.json();
    if (!data.ok) throw new Error(data.error || 'Lỗi Google Apps Script');
    return data;
  }

  async function pingRemote(apiUrl) {
    const clean = String(apiUrl || '').trim();
    if (!clean) throw new Error('Chưa nhập URL Google Apps Script.');
    return await remoteGet(clean, { action: 'ping' });
  }

  function loadLocalStateSync(monthKey) {
    const { monthKey: mk } = parseMonthKey(monthKey);
    const db = loadLocalDb();
    const m = db.months[mk] || { entries: [], bravoCache: null, approvals: {}, auditLogs: [] };
    return hydrateState({
      monthKey: mk,
      workers: db.workers,
      settings: db.settings,
      pipeCatalog: db.pipeCatalog,
      entries: m.entries,
      approvals: m.approvals || {},
      auditLogs: m.auditLogs || [],
      bravoCache: m.bravoCache,
      vlxSettings: db.vlxSettings,
      vlxAttendance: m.vlxAttendance || {},
      vlxMisaCache: m.vlxMisaCache || null,
      vlxApprovals: m.vlxApprovals || {},
      mode: getApiUrl() ? 'google_sheets' : 'local',
    });
  }

  async function loadState(monthKey) {
    const { monthKey: mk } = parseMonthKey(monthKey);
    const apiUrl = getApiUrl();
    if (apiUrl) {
      const data = await remoteGet(apiUrl, { action: 'state', month: mk });
      return hydrateState({ ...data, monthKey: mk, mode: 'google_sheets' });
    }
    return loadLocalStateSync(mk);
  }

  function ensureCatalogEntry(catalog, pipeObj, shouldSave) {
    const base = Array.isArray(catalog) ? clone(catalog) : clone(getEngine().KNOWN_PIPE_CODES);
    if (!shouldSave || base.some((p) => p.code === pipeObj.code)) {
      return { catalog: base, changed: false };
    }
    base.push({
      code: pipeObj.code,
      name: pipeObj.name,
      diam: pipeObj.diam,
      length: pipeObj.length,
      custom: true,
    });
    return { catalog: base, changed: true };
  }

  function ensureEditableDay(currentState, day) {
    const appr = (currentState && currentState.approvals && currentState.approvals[String(day)]) || {};
    if (appr.status === 'approved') {
      throw new Error(`Ngày ${day} đã được QC/GĐ phê duyệt khóa sổ. Cần QC trả lại nếu muốn sửa.`);
    }
  }

  function prepareEntry({ monthKey, day, code, name, qty, workerIds, note, currentState, id }) {
    const eng = getEngine();
    const { year, month, monthKey: mk } = parseMonthKey(monthKey);
    const maxDay = new Date(year, month, 0).getDate();
    const d = parseInt(day, 10);
    const q = Number(qty);
    if (!Number.isInteger(d) || d < 1 || d > maxDay) throw new Error(`Ngày không hợp lệ (1..${maxDay}).`);
    ensureEditableDay(currentState, d);
    if (!Number.isFinite(q) || q <= 0) throw new Error('Số lượng cống phải lớn hơn 0.');

    const cleanCode = String(code || '').trim().toUpperCase();
    const cleanName = String(name || cleanCode).trim();
    const parsed = eng.parsePipeCode(cleanCode, cleanName);
    if (!parsed.ok) throw new Error(parsed.error);
    if (!Array.isArray(workerIds) || workerIds.length === 0) throw new Error('Phải chọn ít nhất 1 nhân công.');

    const entry = {
      id: id || `e_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      day: d,
      code: cleanCode,
      name: cleanName,
      diam: parsed.diam,
      length: parsed.length,
      qty: q,
      workerIds: [...workerIds],
      note: String(note || '').trim(),
      updatedAt: new Date().toISOString(),
    };

    const totalM = Math.round(q * parsed.length * 100) / 100;
    const audit = buildAuditRecord({
      actionType: 'ADD_ENTRY',
      day: d,
      targetCode: cleanCode,
      summary: `Nhập mới ${q} cái ${cleanCode} (${totalM}m) · ${workerIds.length} NC`,
      beforeText: 'Chưa có',
      afterText: `SL: ${q} cái · Dài ${parsed.length}m · ${workerIds.length} NC${entry.note ? ` · ${entry.note}` : ''}`,
    });

    return { entry, audit, monthKey: mk };
  }

  async function addEntry(input) {
    const { entry, audit, monthKey: mk } = prepareEntry(input);
    const { currentState, saveToCatalog = true } = input;
    const pipe = { code: entry.code, name: entry.name, diam: entry.diam, length: entry.length };
    const apiUrl = getApiUrl();
    if (apiUrl) {
      const { catalog: nextCat, changed } = ensureCatalogEntry(currentState.pipeCatalog, pipe, saveToCatalog);
      if (changed) {
        await remotePost(apiUrl, { action: 'saveSettings', monthKey: mk, pipeCatalog: nextCat });
      }
      const data = await remotePost(apiUrl, { action: 'addEntry', monthKey: mk, entry, audit });
      return hydrateState({ ...data, monthKey: mk, mode: 'google_sheets' });
    }

    const db = loadLocalDb();
    if (!db.months[mk]) db.months[mk] = { entries: [], bravoCache: null, approvals: {}, auditLogs: [] };
    db.months[mk].entries.push(entry);
    const { catalog: nextCat, changed } = ensureCatalogEntry(db.pipeCatalog, pipe, saveToCatalog);
    if (changed) db.pipeCatalog = nextCat;
    pushLocalAudit(db, mk, audit);
    saveLocalDb(db);
    return loadState(mk);
  }

  async function addScannedEntries({ monthKey, day, rows, workerIds, currentState, batchId }) {
    const { monthKey: mk } = parseMonthKey(monthKey);
    if (!rows.length) throw new Error('Chưa có mẻ cống để lưu.');
    const prepared = rows.map((row, index) => prepareEntry({
      ...row, monthKey: mk, day, workerIds, currentState, id: `${batchId}_${index}`,
    }));
    const entries = prepared.map(({ entry }) => entry);
    const audits = prepared.map(({ entry, audit }) => ({ ...audit, id: `log_${entry.id}` }));
    const apiUrl = getApiUrl();
    const addToCatalog = (catalog) => entries.reduce((next, entry) =>
      ensureCatalogEntry(next, entry, true).catalog, catalog);
    if (apiUrl) {
      const data = await remotePost(apiUrl, {
        action: 'addScannedEntries', monthKey: mk, entries, audits,
        initialCatalog: currentState.pipeCatalog,
      });
      return hydrateState({ ...data, monthKey: mk, mode: 'google_sheets' });
    }

    const db = loadLocalDb();
    const month = db.months[mk] ||= { entries: [], bravoCache: null, approvals: {}, auditLogs: [] };
    const existing = new Set(month.entries.map((entry) => entry.id));
    entries.forEach((entry, index) => {
      if (existing.has(entry.id)) return;
      month.entries.push(entry);
      pushLocalAudit(db, mk, audits[index]);
    });
    db.pipeCatalog = addToCatalog(db.pipeCatalog);
    saveLocalDb(db);
    return loadState(mk);
  }

  async function addShiftPair({
    monthKey,
    day,
    code,
    name,
    amQty,
    amWorkerIds,
    amNote,
    pmQty,
    pmWorkerIds,
    pmNote,
    commonNote,
    saveToCatalog = true,
    currentState,
  }) {
    const eng = getEngine();
    const { year, month, monthKey: mk } = parseMonthKey(monthKey);
    const maxDay = new Date(year, month, 0).getDate();
    const d = parseInt(day, 10);
    if (!Number.isInteger(d) || d < 1 || d > maxDay) throw new Error(`Ngày không hợp lệ (1..${maxDay}).`);
    ensureEditableDay(currentState, d);

    const qAm = Number(amQty || 0);
    const qPm = Number(pmQty || 0);
    if ((!Number.isFinite(qAm) || qAm <= 0) && (!Number.isFinite(qPm) || qPm <= 0)) {
      throw new Error('Phải nhập số lượng lớn hơn 0 cho ít nhất Ca sáng hoặc Ca chiều.');
    }
    if (qAm > 0 && (!Array.isArray(amWorkerIds) || amWorkerIds.length === 0)) {
      throw new Error('Phải chọn ít nhất 1 nhân công cho Ca sáng.');
    }
    if (qPm > 0 && (!Array.isArray(pmWorkerIds) || pmWorkerIds.length === 0)) {
      throw new Error('Phải chọn ít nhất 1 nhân công cho Ca chiều.');
    }

    const cleanCode = String(code || '').trim().toUpperCase();
    const cleanName = String(name || cleanCode).trim();
    const parsed = eng.parsePipeCode(cleanCode, cleanName);
    if (!parsed.ok) throw new Error(parsed.error);

    const sumPair = Math.round((Math.max(0, qAm) + Math.max(0, qPm)) * 10000) / 10000;
    const totalM = Math.round(sumPair * parsed.length * 100) / 100;
    const baseCommon = String(commonNote || '').trim();
    const nowIso = new Date().toISOString();
    const newEntries = [];

    if (qAm > 0) {
      const amTag = `[Ca sáng · ${amWorkerIds.length} công]`;
      const amUser = String(amNote || '').trim();
      const pairRef = qPm > 0 ? `(Sáng ${qAm} + Chiều ${qPm} = ${sumPair} cái)` : '';
      const fullAmNote = [amTag, amUser, pairRef, baseCommon].filter(Boolean).join(' · ');
      newEntries.push({
        id: `e_${Date.now()}_am_${Math.random().toString(36).slice(2, 6)}`,
        day: d,
        code: cleanCode,
        name: cleanName,
        diam: parsed.diam,
        length: parsed.length,
        qty: qAm,
        workerIds: [...amWorkerIds],
        shift: 'am',
        note: fullAmNote,
        updatedAt: nowIso,
      });
    }

    if (qPm > 0) {
      const pmTag = `[Ca chiều · ${pmWorkerIds.length} công]`;
      const pmUser = String(pmNote || '').trim();
      const pairRef = qAm > 0 ? `(Sáng ${qAm} + Chiều ${qPm} = ${sumPair} cái)` : '';
      const fullPmNote = [pmTag, pmUser, pairRef, baseCommon].filter(Boolean).join(' · ');
      newEntries.push({
        id: `e_${Date.now()}_pm_${Math.random().toString(36).slice(2, 6)}`,
        day: d,
        code: cleanCode,
        name: cleanName,
        diam: parsed.diam,
        length: parsed.length,
        qty: qPm,
        workerIds: [...pmWorkerIds],
        shift: 'pm',
        note: fullPmNote,
        updatedAt: nowIso,
      });
    }

    const shiftSummaryParts = [];
    if (qAm > 0) shiftSummaryParts.push(`Sáng ${qAm} cái (${amWorkerIds.length} công)`);
    if (qPm > 0) shiftSummaryParts.push(`Chiều ${qPm} cái (${pmWorkerIds.length} công)`);
    const audit = buildAuditRecord({
      actionType: 'ADD_ENTRY',
      day: d,
      targetCode: cleanCode,
      summary: `Nhập theo ca ${cleanCode}: ${shiftSummaryParts.join(' + ')} = Tổng ${sumPair} cái (${totalM}m)`,
      beforeText: 'Chưa có',
      afterText: `${shiftSummaryParts.join(' + ')} = ${sumPair} cái${baseCommon ? ` · ${baseCommon}` : ''}`,
    });

    const apiUrl = getApiUrl();
    if (apiUrl) {
      const { catalog: nextCat, changed } = ensureCatalogEntry(currentState.pipeCatalog, {
        code: cleanCode, name: cleanName, diam: parsed.diam, length: parsed.length,
      }, saveToCatalog);
      if (changed) {
        await remotePost(apiUrl, { action: 'saveSettings', monthKey: mk, pipeCatalog: nextCat });
      }
      const data = await remotePost(apiUrl, { action: 'addShiftPair', monthKey: mk, entries: newEntries, audit });
      return hydrateState({ ...data, monthKey: mk, mode: 'google_sheets' });
    }

    const db = loadLocalDb();
    if (!db.months[mk]) db.months[mk] = { entries: [], bravoCache: null, approvals: {}, auditLogs: [] };
    db.months[mk].entries.push(...newEntries);
    const { catalog: nextCat, changed } = ensureCatalogEntry(db.pipeCatalog, {
      code: cleanCode, name: cleanName, diam: parsed.diam, length: parsed.length,
    }, saveToCatalog);
    if (changed) db.pipeCatalog = nextCat;
    pushLocalAudit(db, mk, audit);
    saveLocalDb(db);
    return loadState(mk);
  }

  async function updateEntry({ monthKey, id, qty, workerIds, note, currentState }) {
    const { monthKey: mk } = parseMonthKey(monthKey);
    const cur = (currentState.entries || []).find((e) => e.id === id);
    if (!cur) throw new Error('Không tìm thấy dòng sản lượng.');
    ensureEditableDay(currentState, cur.day);

    const q = Number(qty);
    if (!Number.isFinite(q) || q <= 0) throw new Error('Số lượng phải lớn hơn 0.');
    if (!Array.isArray(workerIds) || workerIds.length === 0) throw new Error('Phải chọn ít nhất 1 nhân công.');

    const cleanNote = String(note || '').trim();
    const audit = buildAuditRecord({
      actionType: 'UPDATE_ENTRY',
      day: cur.day,
      targetCode: cur.code,
      summary: `Sửa ${cur.code}: ${cur.qty} → ${q} cái · ${(cur.workerIds || []).length} → ${workerIds.length} NC`,
      beforeText: `SL: ${cur.qty} cái · ${(cur.workerIds || []).length} NC${cur.note ? ` · ${cur.note}` : ''}`,
      afterText: `SL: ${q} cái · ${workerIds.length} NC${cleanNote ? ` · ${cleanNote}` : ''}`,
    });

    const apiUrl = getApiUrl();
    if (apiUrl) {
      const updated = { ...cur, qty: q, workerIds: [...workerIds], note: cleanNote };
      const data = await remotePost(apiUrl, { action: 'updateEntry', monthKey: mk, entry: updated, audit });
      return hydrateState({ ...data, monthKey: mk, mode: 'google_sheets' });
    }

    const db = loadLocalDb();
    const m = db.months[mk];
    const idx = m ? m.entries.findIndex((e) => e.id === id) : -1;
    if (idx === -1) throw new Error('Không tìm thấy dòng sản lượng.');
    m.entries[idx] = { ...m.entries[idx], qty: q, workerIds: [...workerIds], note: cleanNote, updatedAt: new Date().toISOString() };
    pushLocalAudit(db, mk, audit);
    saveLocalDb(db);
    return loadState(mk);
  }

  async function splitEntry({ monthKey, id, splitQty, workerIds, currentState }) {
    const { monthKey: mk } = parseMonthKey(monthKey);
    const sq = Number(splitQty);
    const cur = (currentState.entries || []).find((e) => e.id === id);
    if (!cur) throw new Error('Không tìm thấy dòng sản lượng.');
    ensureEditableDay(currentState, cur.day);
    if (!Number.isFinite(sq) || sq <= 0 || sq >= cur.qty) throw new Error(`Số lượng tách phải lớn hơn 0 và nhỏ hơn ${cur.qty}.`);
    if (!Array.isArray(workerIds) || workerIds.length === 0) throw new Error('Phải chọn ít nhất 1 nhân công.');

    const updatedOriginal = { ...cur, qty: Math.round((cur.qty - sq) * 10000) / 10000 };
    const addedEntry = {
      ...cur,
      id: `e_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      qty: sq,
      workerIds: [...workerIds],
      note: cur.note ? `${cur.note} (Tách kíp)` : 'Tách kíp',
      updatedAt: new Date().toISOString(),
    };

    const audit = buildAuditRecord({
      actionType: 'SPLIT_ENTRY',
      day: cur.day,
      targetCode: cur.code,
      summary: `Tách kíp ${cur.code}: ${updatedOriginal.qty} cái (${(cur.workerIds || []).length} NC) + ${sq} cái (${workerIds.length} NC)`,
      beforeText: `1 kíp ${cur.qty} cái (${(cur.workerIds || []).length} NC)`,
      afterText: `Kíp 1: ${updatedOriginal.qty} cái · Kíp 2: ${sq} cái (${workerIds.length} NC)`,
    });

    const apiUrl = getApiUrl();
    if (apiUrl) {
      const data = await remotePost(apiUrl, { action: 'splitEntry', monthKey: mk, updatedOriginal, addedEntry, audit });
      return hydrateState({ ...data, monthKey: mk, mode: 'google_sheets' });
    }

    const db = loadLocalDb();
    const m = db.months[mk];
    const idx = m.entries.findIndex((e) => e.id === id);
    m.entries[idx].qty = updatedOriginal.qty;
    m.entries.splice(idx + 1, 0, addedEntry);
    pushLocalAudit(db, mk, audit);
    saveLocalDb(db);
    return loadState(mk);
  }

  async function deleteEntry({ monthKey, id, currentState }) {
    const { monthKey: mk } = parseMonthKey(monthKey);
    const cur = (currentState && currentState.entries || []).find((e) => e.id === id);
    if (cur) ensureEditableDay(currentState, cur.day);

    const audit = cur
      ? buildAuditRecord({
          actionType: 'DELETE_ENTRY',
          day: cur.day,
          targetCode: cur.code,
          summary: `Xóa mẻ ${cur.code} (${cur.qty} cái) ở ngày ${cur.day}`,
          beforeText: `SL: ${cur.qty} cái · ${(cur.workerIds || []).length} NC`,
          afterText: 'Đã xóa khỏi ngày',
        })
      : null;

    const apiUrl = getApiUrl();
    if (apiUrl) {
      const data = await remotePost(apiUrl, { action: 'deleteEntry', monthKey: mk, id, audit });
      return hydrateState({ ...data, monthKey: mk, mode: 'google_sheets' });
    }
    const db = loadLocalDb();
    if (db.months[mk]) {
      db.months[mk].entries = db.months[mk].entries.filter((e) => e.id !== id);
      if (audit) pushLocalAudit(db, mk, audit);
      saveLocalDb(db);
    }
    return loadState(mk);
  }

  async function setDayApproval({ monthKey, days, status, by, note, isUnlock = false, prevStatus = '' }) {
    const { monthKey: mk } = parseMonthKey(monthKey);
    const dayList = (Array.isArray(days) ? days : [days]).map((d) => Number(d)).filter((d) => d >= 1);
    const record = {
      status, // 'draft' | 'pending' | 'approved' | 'rejected'
      by: String(by || ''),
      at: new Date().toISOString(),
      note: String(note || '').trim(),
    };

    const actionLabel = isUnlock
      ? 'QC mở khóa ngày đã duyệt'
      : (status === 'approved' ? 'QC phê duyệt khóa sổ' : status === 'rejected' ? 'QC trả lại yêu cầu sửa' : 'Gửi QC duyệt');
    const actType = isUnlock
      ? 'UNLOCK_DAY'
      : (status === 'approved' ? 'APPROVE_DAY' : status === 'rejected' ? 'REJECT_DAY' : 'SUBMIT_DAY');
    const beforeLabel = isUnlock || prevStatus === 'approved'
      ? 'Đã duyệt & Khóa sổ'
      : (status === 'pending' ? 'Nháp / Cần duyệt' : 'Chờ QC duyệt');
    const afterLabel = isUnlock
      ? `Mở khóa sửa lại (${record.note || 'Kiểm tra lại'})`
      : (status === 'approved' ? 'Đã duyệt & Khóa sổ' : status === 'rejected' ? `Trả lại (${record.note || 'Kiểm tra lại'})` : 'Chờ QC duyệt');
    const audit = buildAuditRecord({
      actionType: actType,
      day: dayList.length === 1 ? dayList[0] : null,
      targetCode: dayList.map((d) => `N${d}`).join(','),
      summary: `${actionLabel} (${dayList.length === 1 ? `Ngày ${dayList[0]}` : `${dayList.length} ngày: ${dayList.join(', ')}`})${record.note ? ` · Lý do: ${record.note}` : ''}`,
      beforeText: beforeLabel,
      afterText: afterLabel,
    });

    const apiUrl = getApiUrl();
    if (apiUrl) {
      const data = await remotePost(apiUrl, { action: 'setApprovals', monthKey: mk, days: dayList, approval: record, audit });
      return hydrateState({ ...data, monthKey: mk, mode: 'google_sheets' });
    }

    const db = loadLocalDb();
    if (!db.months[mk]) db.months[mk] = { entries: [], bravoCache: null, approvals: {}, auditLogs: [] };
    if (!db.months[mk].approvals) db.months[mk].approvals = {};
    dayList.forEach((d) => { db.months[mk].approvals[String(d)] = { ...record }; });
    pushLocalAudit(db, mk, audit);
    saveLocalDb(db);
    return loadState(mk);
  }

  async function saveBravoCache({ monthKey, bravoParsed }) {
    const { monthKey: mk } = parseMonthKey(monthKey);
    const payload = { ...bravoParsed, uploadedAt: new Date().toISOString() };
    const audit = buildAuditRecord({
      actionType: 'BRAVO_UPLOAD',
      targetCode: payload.filename || 'Bravo',
      summary: `Upload đối chiếu Bravo (${payload.filename}): ${payload.totalQty} cái · ${payload.totalMeters} m`,
      beforeText: 'Chưa nạp / bản cũ',
      afterText: `${payload.rowCount || 0} dòng · ${payload.totalQty} cái · ${payload.totalMeters} m`,
    });
    const apiUrl = getApiUrl();
    if (apiUrl) {
      const data = await remotePost(apiUrl, { action: 'saveBravoCache', monthKey: mk, bravoCache: payload, audit });
      return hydrateState({ ...data, monthKey: mk, mode: 'google_sheets' });
    }
    const db = loadLocalDb();
    if (!db.months[mk]) db.months[mk] = { entries: [], bravoCache: null, approvals: {}, auditLogs: [] };
    db.months[mk].bravoCache = payload;
    pushLocalAudit(db, mk, audit);
    saveLocalDb(db);
    return loadState(mk);
  }

  async function syncBravoDays({ monthKey, day, currentState }) {
    const { monthKey: mk } = parseMonthKey(monthKey);
    const bravo = currentState.bravoCache;
    if (!bravo || !Array.isArray(bravo.records)) throw new Error('Chưa upload file Bravo.');
    const activeIds = (currentState.workers || []).filter((w) => w.active !== false).map((w) => w.id);
    const targetDays = day ? [Number(day)] : [...new Set(bravo.records.map((r) => Number(r.day)))];

    const newEntries = [];
    let seq = 0;
    for (const d of targetDays) {
      for (const r of bravo.records.filter((x) => Number(x.day) === d)) {
        newEntries.push({
          id: `e_${Date.now()}_${seq++}_${Math.random().toString(36).slice(2, 5)}`,
          day: r.day,
          code: r.code,
          name: r.name,
          diam: r.diam,
          length: r.length,
          qty: r.qty,
          workerIds: [...activeIds],
          note: 'Nạp từ Bravo',
          updatedAt: new Date().toISOString(),
        });
      }
    }

    const audit = buildAuditRecord({
      actionType: 'SYNC_BRAVO',
      day: day ? Number(day) : null,
      targetCode: day ? `Ngày ${day}` : `${targetDays.length} ngày`,
      summary: `Đồng bộ sản lượng từ Bravo (${day ? `Ngày ${day}` : `${targetDays.length} ngày`}, ${newEntries.length} mẻ)`,
      beforeText: 'Dữ liệu nhập thủ công',
      afterText: `Nạp ${newEntries.length} dòng từ Bravo`,
    });

    const apiUrl = getApiUrl();
    if (apiUrl) {
      const data = await remotePost(apiUrl, { action: 'replaceDaysEntries', monthKey: mk, days: targetDays, entries: newEntries, audit });
      return hydrateState({ ...data, monthKey: mk, mode: 'google_sheets' });
    }

    const db = loadLocalDb();
    if (!db.months[mk]) db.months[mk] = { entries: [], bravoCache: null, approvals: {}, auditLogs: [] };
    const daySet = new Set(targetDays);
    db.months[mk].entries = db.months[mk].entries.filter((e) => !daySet.has(Number(e.day))).concat(newEntries);
    pushLocalAudit(db, mk, audit);
    saveLocalDb(db);
    return loadState(mk);
  }

  async function saveSettings({ monthKey, workers, settings, newPipe, currentState }) {
    const eng = getEngine();
    const { monthKey: mk } = parseMonthKey(monthKey);
    let nextCatalog = currentState.pipeCatalog ? clone(currentState.pipeCatalog) : clone(eng.KNOWN_PIPE_CODES);
    if (newPipe && newPipe.code) {
      const code = String(newPipe.code).trim().toUpperCase();
      const name = String(newPipe.name || `Cống ${code}`).trim();
      const parsed = eng.parsePipeCode(code, name);
      if (!parsed.ok) throw new Error(parsed.error);
      if (!nextCatalog.some((p) => p.code === code)) {
        nextCatalog.push({ code, name, diam: parsed.diam, length: parsed.length });
      }
    }

    const mergedSettings = settings ? mergeSettings(settings) : undefined;
    const audit = buildAuditRecord({
      actionType: 'SAVE_SETTINGS',
      targetCode: 'Cài đặt',
      summary: 'Kế toán cập nhật cấu hình đơn giá, định mức, nhân sự & lịch nhắc mail',
      beforeText: 'Cấu hình cũ',
      afterText: `Nhắc ngày ${(mergedSettings && mergedSettings.reminderDays || [26, 27]).join(', ')} · ${(workers || currentState.workers || []).length} nhân sự`,
      hasMoney: true,
    });
    const apiUrl = getApiUrl();
    if (apiUrl) {
      const data = await remotePost(apiUrl, {
        action: 'saveSettings',
        monthKey: mk,
        workers: workers || undefined,
        settings: mergedSettings,
        pipeCatalog: newPipe ? nextCatalog : undefined,
        audit,
      });
      return hydrateState({ ...data, monthKey: mk, mode: 'google_sheets' });
    }

    const db = loadLocalDb();
    if (workers) db.workers = workers;
    if (mergedSettings) db.settings = mergedSettings;
    if (newPipe) db.pipeCatalog = nextCatalog;
    pushLocalAudit(db, mk, audit);
    saveLocalDb(db);
    return loadState(mk);
  }

  async function saveCustomPipe({ monthKey, code, name, currentState }) {
    const eng = getEngine();
    const { monthKey: mk } = parseMonthKey(monthKey);
    const cleanCode = String(code || '').trim().toUpperCase();
    const cleanName = String(name || cleanCode).trim();
    const parsed = eng.parsePipeCode(cleanCode, cleanName);
    if (!parsed.ok) throw new Error(parsed.error);

    const audit = buildAuditRecord({
      actionType: 'SAVE_PIPE',
      targetCode: cleanCode,
      summary: `Lưu nhanh mã cống ${cleanCode} (D${parsed.diam}, dài ${parsed.length}m) vào danh sách`,
      beforeText: 'Tự nhập thủ công',
      afterText: `Có sẵn trong danh sách (${cleanCode})`,
    });

    const apiUrl = getApiUrl();
    if (apiUrl) {
      const { catalog: nextCat, changed } = ensureCatalogEntry(currentState.pipeCatalog, {
        code: cleanCode, name: cleanName, diam: parsed.diam, length: parsed.length,
      }, true);
      if (!changed) return currentState;
      const data = await remotePost(apiUrl, {
        action: 'saveSettings',
        monthKey: mk,
        pipeCatalog: nextCat,
        audit,
      });
      return hydrateState({ ...data, monthKey: mk, mode: 'google_sheets' });
    }

    const db = loadLocalDb();
    const { catalog: nextCat, changed } = ensureCatalogEntry(db.pipeCatalog, {
      code: cleanCode, name: cleanName, diam: parsed.diam, length: parsed.length,
    }, true);
    if (!changed) return loadState(mk);
    db.pipeCatalog = nextCat;
    pushLocalAudit(db, mk, audit);
    saveLocalDb(db);
    return loadState(mk);
  }

  async function removeCustomPipe({ monthKey, code, currentState }) {
    const eng = getEngine();
    const { monthKey: mk } = parseMonthKey(monthKey);
    const cleanCode = String(code || '').trim().toUpperCase();
    const builtInCodes = new Set(eng.KNOWN_PIPE_CODES.map((p) => p.code));
    if (builtInCodes.has(cleanCode)) {
      throw new Error('Không thể xóa mã cống chuẩn mặc định của công ty.');
    }

    const audit = buildAuditRecord({
      actionType: 'REMOVE_PIPE',
      targetCode: cleanCode,
      summary: `Xóa mã cống tự lưu ${cleanCode} khỏi danh sách chọn nhanh`,
      beforeText: cleanCode,
      afterText: 'Đã xóa khỏi danh sách chọn nhanh',
    });

    const apiUrl = getApiUrl();
    if (apiUrl) {
      const nextCat = (currentState.pipeCatalog || []).filter((p) => p.code !== cleanCode);
      const data = await remotePost(apiUrl, {
        action: 'saveSettings',
        monthKey: mk,
        pipeCatalog: nextCat,
        audit,
      });
      return hydrateState({ ...data, monthKey: mk, mode: 'google_sheets' });
    }

    const db = loadLocalDb();
    db.pipeCatalog = (db.pipeCatalog || []).filter((p) => p.code !== cleanCode);
    pushLocalAudit(db, mk, audit);
    saveLocalDb(db);
    return loadState(mk);
  }

  async function sendReminderTest(monthKey) {
    const { monthKey: mk } = parseMonthKey(monthKey);
    const apiUrl = getApiUrl();
    if (!apiUrl) throw new Error('Chức năng gửi mail tự động cần kết nối Google Apps Script ở mục Cài đặt.');
    return await remotePost(apiUrl, { action: 'sendReminderNow', monthKey: mk });
  }

  async function setupReminderTrigger() {
    const apiUrl = getApiUrl();
    if (!apiUrl) throw new Error('Cần kết nối Google Apps Script trước.');
    return await remotePost(apiUrl, { action: 'setupTrigger' });
  }

  function isLocalMonthEmpty(monthKey) {
    const { monthKey: mk } = parseMonthKey(monthKey);
    const db = loadLocalDb();
    const m = db.months[mk];
    return !m || !Array.isArray(m.entries) || m.entries.length === 0;
  }

  function seedLocalMonth({ monthKey, entries, approvals, auditLogs }) {
    const { monthKey: mk } = parseMonthKey(monthKey);
    const db = loadLocalDb();
    db.months[mk] = {
      entries: Array.isArray(entries) ? clone(entries) : [],
      bravoCache: db.months[mk] ? db.months[mk].bravoCache : null,
      approvals: approvals ? clone(approvals) : {},
      auditLogs: Array.isArray(auditLogs) ? clone(auditLogs) : [],
    };
    saveLocalDb(db);
  }

  async function saveVlxDay({ monthKey, day, records, summaryText, currentState }) {
    const { monthKey: mk } = parseMonthKey(monthKey);
    const d = Number(day);
    const cleanMap = records ? clone(records) : {};
    const db = loadLocalDb();
    if (!db.months[mk]) db.months[mk] = { entries: [], bravoCache: null, approvals: {}, auditLogs: [] };
    if (!db.months[mk].vlxAttendance) db.months[mk].vlxAttendance = {};
    db.months[mk].vlxAttendance[String(d)] = cleanMap;

    const audit = buildAuditRecord({
      actionType: 'VLX_ATTENDANCE',
      day: d,
      targetCode: `VLXD-N${d}`,
      summary: summaryText || `Cập nhật chấm công VLXD ngày ${d}`,
      beforeText: 'Bản trước',
      afterText: `${Object.keys(cleanMap).length} nhân sự ngày ${d}`,
    });
    pushLocalAudit(db, mk, audit);
    saveLocalDb(db);

    const apiUrl = getApiUrl();
    if (apiUrl) {
      try {
        const data = await remotePost(apiUrl, { action: 'saveVlxDay', monthKey: mk, day: d, records: cleanMap, audit });
        return hydrateState({ ...data, monthKey: mk, mode: 'google_sheets' });
      } catch (err) {
        if (String(err.message || '').includes('Action khong hop le')) {
          return hydrateState({ ...(currentState || {}), vlxAttendance: db.months[mk].vlxAttendance, vlxRemoteOutdated: true, monthKey: mk, mode: 'google_sheets' });
        }
        throw err;
      }
    }
    return loadState(mk);
  }

  async function saveVlxBatchDays({ monthKey, daysMap, summaryText, currentState }) {
    const { monthKey: mk } = parseMonthKey(monthKey);
    const cleanDays = daysMap ? clone(daysMap) : {};
    const db = loadLocalDb();
    if (!db.months[mk]) db.months[mk] = { entries: [], bravoCache: null, approvals: {}, auditLogs: [] };
    if (!db.months[mk].vlxAttendance) db.months[mk].vlxAttendance = {};
    Object.keys(cleanDays).forEach((dKey) => {
      db.months[mk].vlxAttendance[String(Number(dKey))] = cleanDays[dKey];
    });

    const audit = buildAuditRecord({
      actionType: 'VLX_SYNC',
      targetCode: 'VLXD',
      summary: summaryText || `Đồng bộ hàng loạt ${Object.keys(cleanDays).length} ngày VLXD`,
      beforeText: 'Dữ liệu cũ',
      afterText: `${Object.keys(cleanDays).length} ngày đã cập nhật`,
    });
    pushLocalAudit(db, mk, audit);
    saveLocalDb(db);

    const apiUrl = getApiUrl();
    if (apiUrl) {
      try {
        const data = await remotePost(apiUrl, { action: 'saveVlxBatchDays', monthKey: mk, daysMap: cleanDays, audit });
        return hydrateState({ ...data, monthKey: mk, mode: 'google_sheets' });
      } catch (err) {
        if (String(err.message || '').includes('Action khong hop le')) {
          return hydrateState({ ...(currentState || {}), vlxAttendance: db.months[mk].vlxAttendance, vlxRemoteOutdated: true, monthKey: mk, mode: 'google_sheets' });
        }
        throw err;
      }
    }
    return loadState(mk);
  }

  async function saveVlxSettings({ monthKey, vlxSettings, currentState }) {
    const { monthKey: mk } = parseMonthKey(monthKey);
    const merged = mergeVlxSettings(vlxSettings);
    const db = loadLocalDb();
    db.vlxSettings = merged;
    const otModeVi = {
      standard_with_mau3: 'Chuẩn ca + Mẫu 3 (14 cột)',
      combine_after_1630: 'Gộp nối tiếp sau 16:30',
      actual_times: 'Giữ giờ thật theo giấy',
    }[merged.shiftRules.otMode] || merged.shiftRules.otMode;
    const audit = buildAuditRecord({
      actionType: 'VLX_SETTINGS',
      targetCode: 'VLXD-CFG',
      summary: `Cập nhật cấu hình VLXD (${merged.workers.filter((w) => w.active !== false).length} NV, ${merged.aliases.length} từ điển địa điểm)`,
      beforeText: 'Cấu hình cũ',
      afterText: `Chế độ OT: ${otModeVi}`,
    });
    pushLocalAudit(db, mk, audit);
    saveLocalDb(db);

    const apiUrl = getApiUrl();
    if (apiUrl) {
      try {
        const data = await remotePost(apiUrl, { action: 'saveVlxSettings', monthKey: mk, vlxSettings: merged, audit });
        return hydrateState({ ...data, monthKey: mk, mode: 'google_sheets' });
      } catch (err) {
        if (String(err.message || '').includes('Action khong hop le')) {
          return hydrateState({ ...(currentState || {}), vlxSettings: merged, vlxRemoteOutdated: true, monthKey: mk, mode: 'google_sheets' });
        }
        throw err;
      }
    }
    return loadState(mk);
  }

  async function saveVlxMisaCache({ monthKey, vlxMisaCache, currentState }) {
    const { monthKey: mk } = parseMonthKey(monthKey);
    const payload = vlxMisaCache ? { ...clone(vlxMisaCache), uploadedAt: new Date().toISOString() } : null;
    const db = loadLocalDb();
    if (!db.months[mk]) db.months[mk] = { entries: [], bravoCache: null, approvals: {}, auditLogs: [] };
    db.months[mk].vlxMisaCache = payload;
    const audit = buildAuditRecord({
      actionType: 'VLX_MISA_UPLOAD',
      targetCode: payload ? payload.filename : 'Clear',
      summary: payload ? `Nạp file đối chiếu MISA (${payload.filename}): ${payload.rowCount} dòng` : 'Xóa bộ nhớ file MISA',
      beforeText: 'Bản cũ',
      afterText: payload ? `${payload.rowCount} bản ghi MISA` : 'Trống',
    });
    pushLocalAudit(db, mk, audit);
    saveLocalDb(db);

    const apiUrl = getApiUrl();
    if (apiUrl) {
      try {
        const data = await remotePost(apiUrl, { action: 'saveVlxMisaCache', monthKey: mk, vlxMisaCache: payload, audit });
        return hydrateState({ ...data, monthKey: mk, mode: 'google_sheets' });
      } catch (err) {
        if (String(err.message || '').includes('Action khong hop le')) {
          return hydrateState({ ...(currentState || {}), vlxMisaCache: payload, vlxRemoteOutdated: true, monthKey: mk, mode: 'google_sheets' });
        }
        throw err;
      }
    }
    return loadState(mk);
  }

  function isLocalVlxMonthEmpty(monthKey) {
    const { monthKey: mk } = parseMonthKey(monthKey);
    const db = loadLocalDb();
    const m = db.months[mk];
    return !m || !m.vlxAttendance || Object.keys(m.vlxAttendance).length === 0;
  }

  function seedVlxLocalMonth({ monthKey, vlxAttendance, vlxApprovals, vlxMisaCache, force = false }) {
    const { monthKey: mk } = parseMonthKey(monthKey);
    const db = loadLocalDb();
    if (!db.months[mk]) db.months[mk] = { entries: [], bravoCache: null, approvals: {}, auditLogs: [] };
    if (force || !db.months[mk].vlxAttendance || Object.keys(db.months[mk].vlxAttendance).length === 0) {
      db.months[mk].vlxAttendance = clone(vlxAttendance || {});
    }
    if (force || !db.months[mk].vlxApprovals || Object.keys(db.months[mk].vlxApprovals).length === 0) {
      db.months[mk].vlxApprovals = clone(vlxApprovals || {});
    }
    if ((force || !db.months[mk].vlxMisaCache) && vlxMisaCache) {
      db.months[mk].vlxMisaCache = clone(vlxMisaCache);
    }
    saveLocalDb(db);
  }

  async function setVlxApproval({ monthKey, days, approval, summaryText, currentState }) {
    const { monthKey: mk } = parseMonthKey(monthKey);
    const dayList = (days || []).map(Number).filter((n) => n >= 1 && n <= 31);
    if (!dayList.length) throw new Error('Chưa chọn ngày để cập nhật phê duyệt.');
    const cleanAppr = clone(approval || {});
    const db = loadLocalDb();
    if (!db.months[mk]) db.months[mk] = { entries: [], bravoCache: null, approvals: {}, auditLogs: [] };
    if (!db.months[mk].vlxApprovals) db.months[mk].vlxApprovals = {};
    dayList.forEach((d) => {
      db.months[mk].vlxApprovals[String(d)] = cleanAppr;
    });
    const vlxStVi = {
      draft: 'Mở khóa sửa lại',
      submitted: 'Quản đốc đã ký gửi duyệt',
      approved: 'GĐ Nhà máy đã phê duyệt',
      reconciled: 'Kế toán đã chốt công',
    }[cleanAppr.status] || cleanAppr.status;
    const prevFirst = (currentState && currentState.vlxApprovals && currentState.vlxApprovals[String(dayList[0])] && currentState.vlxApprovals[String(dayList[0])].status) || 'draft';
    const prevStVi = {
      draft: 'Đang nhập (Nháp)',
      submitted: 'Quản đốc đã ký',
      approved: 'GĐ Nhà máy đã duyệt',
      reconciled: 'Kế toán đã chốt',
    }[prevFirst] || prevFirst;
    const audit = buildAuditRecord({
      actionType: 'VLX_APPROVAL',
      day: dayList.length === 1 ? dayList[0] : null,
      targetCode: `VLXD-N${dayList.join(',')}`,
      summary: summaryText || `${vlxStVi} cho ngày ${dayList.join(', ')}`,
      beforeText: prevStVi,
      afterText: `${vlxStVi}${cleanAppr.note ? ` · ${cleanAppr.note}` : ''}`,
    });
    pushLocalAudit(db, mk, audit);
    saveLocalDb(db);

    const apiUrl = getApiUrl();
    if (apiUrl) {
      try {
        const data = await remotePost(apiUrl, { action: 'setVlxApproval', monthKey: mk, days: dayList, approval: cleanAppr, audit });
        return hydrateState({ ...data, monthKey: mk, mode: 'google_sheets' });
      } catch (err) {
        if (String(err.message || '').includes('Action khong hop le')) {
          return hydrateState({ ...(currentState || {}), vlxApprovals: db.months[mk].vlxApprovals, vlxRemoteOutdated: true, monthKey: mk, mode: 'google_sheets' });
        }
        throw err;
      }
    }
    return loadState(mk);
  }

  root.KhoanCongStorage = {
    getApiUrl,
    setApiUrl,
    getSavedSession,
    setSavedSession,
    pingRemote,
    loadLocalStateSync,
    loadState,
    addEntry,
    addScannedEntries,
    addShiftPair,
    updateEntry,
    splitEntry,
    deleteEntry,
    setDayApproval,
    saveBravoCache,
    syncBravoDays,
    saveSettings,
    saveCustomPipe,
    removeCustomPipe,
    sendReminderTest,
    setupReminderTrigger,
    isLocalMonthEmpty,
    seedLocalMonth,
    isLocalVlxMonthEmpty,
    seedVlxLocalMonth,
    saveVlxDay,
    saveVlxBatchDays,
    saveVlxSettings,
    saveVlxMisaCache,
    setVlxApproval,
  };
})(typeof self !== 'undefined' ? self : this);
