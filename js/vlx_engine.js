(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('xlsx'), require('jszip'), require('exceljs'));
  } else {
    root.VlxTimeEngine = factory(root.XLSX, root.JSZip, root.ExcelJS);
  }
})(typeof self !== 'undefined' ? self : this, function (XLSX, JSZip, ExcelJS) {
  'use strict';

  const DEFAULT_SHIFT_RULES = {
    amIn: '07:00',
    amOut: '11:30',
    pmIn: '13:00',
    pmOut: '16:30',
    otMode: 'standard_with_mau3', // 'standard_with_mau3' | 'combine_after_1630' | 'actual_times'
    congShiftMode: 'theo_doi_khoan', // 'theo_doi_khoan' | 'cong_nhat' | 'cong_khoan' | 'skip_cong_only_ot'
  };

  const SHIFT_FAMILIES = {
    cong_nhat: { am: 'Congnhat_sang', pm: 'Congnhat_chieu', paidRate: 0.5, label: 'Công nhật (Congnhat_sang/chieu)' },
    theo_doi_khoan: { am: 'TheoDoiKhoan_Sang', pm: 'TheoDoiKhoan_Chieu', paidRate: 0, label: 'Theo dõi khoán (TheoDoiKhoan_Sang/Chieu — Giống T11)' },
    cong_khoan: { am: 'Congkhoan_sang', pm: 'Congkhoan_chieu', paidRate: 0.5, label: 'Công khoán (Congkhoan_sang/chieu)' },
  };

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  function round2(n) {
    return Math.round((Number(n) || 0) * 100) / 100;
  }

  function parseTimeToMinutes(str) {
    const s = String(str || '').trim().toLowerCase().replace(/\s+/g, '');
    if (!s) return null;
    const m = s.match(/^(\d{1,2})(?:[:hg'](\d{1,2})?)?h?$/);
    if (!m) return null;
    const h = parseInt(m[1], 10);
    const min = m[2] !== undefined && m[2] !== '' ? parseInt(m[2], 10) : 0;
    if (!Number.isInteger(h) || h < 0 || h > 24 || !Number.isInteger(min) || min < 0 || min > 59) return null;
    if (h === 24 && min > 0) return null;
    return h * 60 + min;
  }

  function minutesToTime(totalMin) {
    if (!Number.isFinite(totalMin)) return '';
    const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(totalMin)));
    return `${pad2(Math.floor(clamped / 60))}:${pad2(clamped % 60)}`;
  }

  function parseOtRange(str, slotHint = 'noon') {
    const s = String(str || '').trim();
    if (!s || s === '-' || s === '—') {
      return { ok: true, empty: true, startMin: null, endMin: null, durationMin: 0, label: '' };
    }
    // Shorthand like "1T", "1T.", "1.5T", "2h" (observed on Page 1 08/12 Đội Cống: "1T.")
    const shMatch = s.match(/^(\d+(?:[.,]\d+)?)\s*(?:t|tiếng|tieng|giờ|gio|h)\.?$/i);
    if (shMatch) {
      const hrs = parseFloat(shMatch[1].replace(',', '.'));
      if (hrs > 0 && hrs <= 12) {
        const dur = Math.round(hrs * 60);
        let startMin = 690; // 11:30 default for noon
        if (slotHint === 'morning') startMin = Math.max(0, 420 - dur);
        else if (slotHint === 'afternoon') startMin = 990;
        const endMin = startMin + dur;
        return {
          ok: true,
          empty: false,
          startMin,
          endMin,
          durationMin: dur,
          label: `${minutesToTime(startMin)}-${minutesToTime(endMin)}`,
        };
      }
    }

    const parts = s.split(/[-–~]/).map((x) => x.trim()).filter(Boolean);
    if (parts.length !== 2) return { ok: false, error: `Sai định dạng giờ tăng ca "${s}" (vd: 05:30-07:00 hoặc 1T)` };
    const startMin = parseTimeToMinutes(parts[0]);
    const endMin = parseTimeToMinutes(parts[1]);
    if (startMin === null || endMin === null || endMin <= startMin) {
      return { ok: false, error: `Khoảng giờ không hợp lệ "${s}"` };
    }
    return {
      ok: true,
      empty: false,
      startMin,
      endMin,
      durationMin: endMin - startMin,
      label: `${minutesToTime(startMin)}-${minutesToTime(endMin)}`,
    };
  }

  // Split OT ranges into MISA's exact 3 columns on MAU_3 (14-col Detailed Timesheet):
  // Band 1: 05:00 - 16:30 (300..990)
  // Band 2: 16:30 - 22:00 (990..1320)
  // Band 3: 22:00 - 05:00 (0..300 and 1320..1440)
  function splitSingleRangeBands(rangeObj) {
    const out = { min05_1630: 0, min1630_22: 0, min22_05: 0 };
    if (!rangeObj || !rangeObj.ok || rangeObj.empty) return out;
    const s = Math.max(0, rangeObj.startMin);
    const e = Math.min(1440, rangeObj.endMin);
    const overlap = (a1, a2, b1, b2) => Math.max(0, Math.min(a2, b2) - Math.max(a1, b1));
    out.min22_05 += overlap(s, e, 0, 300) + overlap(s, e, 1320, 1440);
    out.min05_1630 += overlap(s, e, 300, 990);
    out.min1630_22 += overlap(s, e, 990, 1320);
    return out;
  }

  function splitOtIntoMisaBands(otM, otN, otA) {
    const bM = splitSingleRangeBands(otM);
    const bN = splitSingleRangeBands(otN);
    const bA = splitSingleRangeBands(otA);
    const min05_1630 = bM.min05_1630 + bN.min05_1630 + bA.min05_1630;
    const min1630_22 = bM.min1630_22 + bN.min1630_22 + bA.min1630_22;
    const min22_05 = bM.min22_05 + bN.min22_05 + bA.min22_05;
    const post1630Min = bA.min1630_22 + bA.min22_05;
    return {
      amBands: bM,
      noonBands: bN,
      pmBands: bA,
      min05_1630,
      min1630_22,
      min22_05,
      h05_1630: round2(min05_1630 / 60),
      h1630_22: round2(min1630_22 / 60),
      h22_05: round2(min22_05 / 60),
      totalMin: min05_1630 + min1630_22 + min22_05,
      totalHours: round2((min05_1630 + min1630_22 + min22_05) / 60),
      post1630Min,
      autoEatCount: post1630Min >= 120 ? 1 : 0, // MISA rule: WorkingShiftEatByOverTime 2..10h after PM shift -> 1
    };
  }

  function computeEffectiveEatCount(rec, bandInfo) {
    if (rec && rec.eatCount !== undefined && rec.eatCount !== null && rec.eatCount !== '') {
      const n = Number(rec.eatCount);
      if (Number.isFinite(n) && n >= 0) return n;
    }
    return bandInfo ? bandInfo.autoEatCount : 0;
  }

  function toOADateInt(year, month, day) {
    const utcMs = Date.UTC(Number(year), Number(month) - 1, Number(day));
    return Math.round(utcMs / 86400000 + 25569);
  }

  function colToLetter(colNum) {
    let n = Number(colNum);
    let s = '';
    while (n > 0) {
      const rem = (n - 1) % 26;
      s = String.fromCharCode(65 + rem) + s;
      n = Math.floor((n - 1) / 26);
    }
    return s;
  }

  function xmlEscape(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');
  }

  function normText(s) {
    return String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
  }

  function getMaster() {
    const g = typeof window !== 'undefined' ? window : globalThis;
    return g.VlxMasterData || { misaLocations: [], vehiclesCatalog: [], defaultAliases: [] };
  }

  // Smart parser for handwritten Ghi chú: extracts vehicles, (NT) PM split, project tag, MISA location & provisional flags
  function resolveLocation(rec, vlxSettings, misaLocationsList) {
    const master = getMaster();
    const locs = misaLocationsList || master.misaLocations || [];
    const aliases = (vlxSettings && vlxSettings.aliases) || master.defaultAliases || [];
    const vehicles = master.vehiclesCatalog || [];

    const rawOrig = String((rec && rec.workText) || '').trim();
    const hasNtSuffix = /\(\s*nt\s*\)/i.test(rawOrig);
    const cleanedRaw = rawOrig.replace(/\(\s*nt\s*\)/ig, '').trim();

    let resolvedAm = String((rec && rec.misaLocation) || '').trim();
    let resolvedPm = String((rec && rec.locPm) || '').trim();
    let status = resolvedAm ? 'ok' : 'blank';
    let source = resolvedAm ? 'explicit' : 'blank';
    let provisional = Boolean(rec && rec.provisional);
    let provisionalNote = String((rec && rec.provisionalNote) || '');
    let detectedVehicles = Array.isArray(rec && rec.vehicleCodes) ? [...rec.vehicleCodes] : [];
    let projectTag = String((rec && rec.projectTag) || '');

    // Check alias match on full rawOrig or cleanedRaw
    const nOrig = normText(rawOrig);
    const nClean = normText(cleanedRaw);
    const matchedAlias = aliases.find((a) => normText(a.alias) === nOrig) || (nClean ? aliases.find((a) => normText(a.alias) === nClean) : null);

    if (matchedAlias) {
      if (!resolvedAm && String(matchedAlias.misaLocation || '').trim()) {
        resolvedAm = matchedAlias.misaLocation.trim();
        status = 'alias_ok';
        source = 'alias';
      } else if (!resolvedAm) {
        status = 'needs_mapping';
        source = 'alias_empty';
      }
      if (!resolvedPm && matchedAlias.locPm) resolvedPm = matchedAlias.locPm;
      if (matchedAlias.provisional && !provisional) {
        provisional = true;
        provisionalNote = provisionalNote || matchedAlias.note || '';
      }
      if (Array.isArray(matchedAlias.vehicleCodes) && !detectedVehicles.length) {
        detectedVehicles = [...matchedAlias.vehicleCodes];
      }
      if (matchedAlias.projectTag && !projectTag) projectTag = matchedAlias.projectTag;
    }

    // If still not resolvedAm and cleanedRaw exists: check exact MISA location or leading vehicle shortCodes
    if (!resolvedAm && nClean) {
      const exactLoc = locs.find((l) => normText(l) === nOrig) || locs.find((l) => normText(l) === nClean);
      if (exactLoc) {
        resolvedAm = exactLoc;
        status = 'ok';
        source = 'exact_location';
      } else {
        // Check leading vehicle numbers like "466 - Trà Sơn", "519", "438", "582 HĐ", "956+519"
        const numTokens = cleanedRaw.match(/\b(0,?3|\d{2,4})\b/g) || [];
        const matchedVehs = [];
        for (const tok of numTokens) {
          const cleanTok = tok.replace(',', '');
          const v = vehicles.find((vh) => vh.shortCodes.some((sc) => sc.replace(',', '') === cleanTok));
          if (v && !matchedVehs.includes(v)) matchedVehs.push(v);
        }
        if (matchedVehs.length > 0) {
          resolvedAm = matchedVehs[0].misaLocation;
          status = 'vehicle_ok';
          source = 'vehicle_catalog';
          if (!detectedVehicles.length) detectedVehicles = matchedVehs.map((v) => v.id);
          if (matchedVehs.some((v) => v.provisional) || matchedVehs.length > 1) {
            provisional = true;
            provisionalNote = provisionalNote || (matchedVehs.length > 1
              ? `Chạy ${matchedVehs.length} xe (${matchedVehs.map((v) => v.label).join(' + ')}) — tạm gán ${resolvedAm}, chờ file tổng hợp chuẩn hóa`
              : matchedVehs[0].provisionalNote);
          }
          if (/\bhđ\b|hải đội/i.test(cleanedRaw) && !projectTag) projectTag = 'Hải Đội';
          else if (/trạm/i.test(cleanedRaw) && !projectTag) projectTag = 'Trạm';
        } else if (/\bhđ\b|hải đội/i.test(cleanedRaw)) {
          resolvedAm = 'Hải Đội';
          status = 'alias_ok';
          source = 'smart_hd';
          projectTag = projectTag || 'Hải Đội';
        } else {
          status = 'unmapped';
          source = 'raw_unknown';
        }
      }
    }

    if (hasNtSuffix && !resolvedPm) {
      resolvedPm = 'Xưởng nội thất';
    }
    const effPm = resolvedPm || resolvedAm;

    return {
      resolved: resolvedAm,
      locAm: resolvedAm,
      locPm: effPm,
      pmSplit: Boolean(resolvedAm && effPm && resolvedAm !== effPm),
      status,
      source,
      raw: rawOrig,
      vehicleCodes: detectedVehicles,
      projectTag,
      provisional,
      provisionalNote,
    };
  }

  function extractKhoanCongAttendance({ year, month, entries, khoanWorkers, vlxWorkers }) {
    const congWorkers = (vlxWorkers || []).filter((w) => w.team === 'cong' && w.active !== false);
    const byNormName = new Map();
    congWorkers.forEach((w) => byNormName.set(normText(w.name), w));

    const g = typeof window !== 'undefined' ? window : globalThis;
    const kList = (Array.isArray(khoanWorkers) && khoanWorkers.length)
      ? khoanWorkers
      : ((g.KhoanCongEngine && g.KhoanCongEngine.DEFAULT_WORKERS) || []);
    const khoanIdToNormName = new Map();
    kList.forEach((kw) => khoanIdToNormName.set(kw.id, normText(kw.name)));

    const daysMap = {};
    const daysInMonth = new Date(year, month, 0).getDate();

    for (let d = 1; d <= daysInMonth; d++) {
      const dayEntries = (entries || []).filter((e) => Number(e.day) === d && Number(e.qty) > 0);
      if (dayEntries.length === 0) continue;
      const workerShiftFlags = new Map();
      for (const ent of dayEntries) {
        const sh = ent.shift === 'am' ? 'am' : ent.shift === 'pm' ? 'pm' : 'both';
        for (const wid of (ent.workerIds || [])) {
          const nm = khoanIdToNormName.get(wid);
          const vWorker = nm ? byNormName.get(nm) : null;
          if (!vWorker) continue;
          const cur = workerShiftFlags.get(vWorker.empCode) || { am: false, pm: false, codes: [] };
          if (sh === 'am' || sh === 'both') cur.am = true;
          if (sh === 'pm' || sh === 'both') cur.pm = true;
          if (ent.code && !cur.codes.includes(ent.code)) cur.codes.push(ent.code);
          workerShiftFlags.set(vWorker.empCode, cur);
        }
      }
      if (workerShiftFlags.size > 0) {
        daysMap[String(d)] = {};
        for (const w of congWorkers) {
          const f = workerShiftFlags.get(w.empCode);
          if (!f) {
            daysMap[String(d)][w.empCode] = { status: '0', workText: '', misaLocation: 'Xưởng cống - Nhà máy VLXD', source: 'khoan_sync' };
          } else {
            const st = (f.am && f.pm) ? 'X' : (f.am ? 'S' : 'C');
            daysMap[String(d)][w.empCode] = {
              status: st,
              workText: f.codes.slice(0, 2).join(', '),
              misaLocation: 'Xưởng cống - Nhà máy VLXD',
              source: 'khoan_sync',
            };
          }
        }
      }
    }
    return daysMap;
  }

  function parseMisaTimekeeperBuffer(arrayBuffer, filename) {
    if (!XLSX) throw new Error('Thiếu thư viện XLSX để đọc file MISA.');
    const wb = XLSX.read(arrayBuffer, { type: 'array', cellDates: false });
    const shName = wb.SheetNames[0];
    const sh = wb.Sheets[shName];
    const rows = XLSX.utils.sheet_to_json(sh, { header: 1, defval: '', raw: true });
    let headerIdx = -1;
    let colIdx = {};
    for (let i = 0; i < Math.min(15, rows.length); i++) {
      const r = rows[i].map((c) => normText(c));
      const cCode = r.findIndex((x) => x.includes('mã nhân viên'));
      const cDate = r.findIndex((x) => x === 'ngày chấm công' || x.includes('ngày chấm công'));
      const cTime = r.findIndex((x) => x === 'giờ chấm công' || x.includes('giờ chấm công'));
      if (cCode >= 0 && cDate >= 0 && cTime >= 0) {
        headerIdx = i;
        colIdx = {
          code: cCode,
          name: r.findIndex((x) => x.includes('họ và tên')),
          date: cDate,
          time: cTime,
          loc: r.findIndex((x) => x.includes('địa điểm')),
          src: r.findIndex((x) => x.includes('nguồn dữ liệu')),
        };
        break;
      }
    }
    if (headerIdx === -1) {
      throw new Error('Không nhận dạng được tiêu đề file Xuất khẩu Dữ liệu chấm công MISA.');
    }

    const byEmpDay = {};
    let rowCount = 0;
    let detectedMonth = null;
    for (let i = headerIdx + 1; i < rows.length; i++) {
      const r = rows[i];
      const empCode = String(r[colIdx.code] || '').trim();
      if (!empCode) continue;
      let year = 0, month = 0, day = 0;
      const rawDate = r[colIdx.date];
      if (typeof rawDate === 'number' && rawDate > 20000) {
        const utc = new Date(Math.round((rawDate - 25569) * 86400000));
        year = utc.getUTCFullYear();
        month = utc.getUTCMonth() + 1;
        day = utc.getUTCDate();
      } else {
        const ds = String(rawDate || '').trim();
        const dm = ds.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/) || ds.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
        if (dm) {
          if (dm[1].length === 4) { year = +dm[1]; month = +dm[2]; day = +dm[3]; }
          else { day = +dm[1]; month = +dm[2]; year = +dm[3]; }
        }
      }
      if (!day || !month) continue;
      if (!detectedMonth) detectedMonth = `${year}-${pad2(month)}`;

      let timeStr = '';
      const rawTime = r[colIdx.time];
      if (typeof rawTime === 'number') {
        const mins = Math.round(rawTime * 1440);
        timeStr = minutesToTime(mins);
      } else {
        const tm = String(rawTime || '').trim().match(/^(\d{1,2}):(\d{1,2})/);
        if (tm) timeStr = `${pad2(+tm[1])}:${pad2(+tm[2])}`;
      }
      if (!timeStr) continue;

      const loc = colIdx.loc >= 0 ? String(r[colIdx.loc] || '').trim() : '';
      const src = colIdx.src >= 0 ? String(r[colIdx.src] || '').trim() : '';
      if (!byEmpDay[empCode]) byEmpDay[empCode] = {};
      const dKey = String(day);
      if (!byEmpDay[empCode][dKey]) byEmpDay[empCode][dKey] = [];
      byEmpDay[empCode][dKey].push({ time: timeStr, min: parseTimeToMinutes(timeStr), location: loc, source: src });
      rowCount++;
    }

    Object.values(byEmpDay).forEach((dayObj) => {
      Object.values(dayObj).forEach((arr) => arr.sort((a, b) => a.min - b.min));
    });

    return {
      filename: filename || 'MISA_Timekeeper.xlsx',
      detectedMonth,
      rowCount,
      empCount: Object.keys(byEmpDay).length,
      byEmpDay,
    };
  }

  function classifyExistingPunches(punches) {
    // Matches MISA 08/12/2026 rules: AM in 04:01-11:29 (241..689), AM out 10:00-12:00 (600..720), PM in 12:01-13:30 (721..810), PM out 14:00-23:59 (>=840)
    const list = (punches || []).slice().sort((a, b) => a.min - b.min);
    const amInPunches = list.filter((p) => p.min >= 241 && p.min <= 689);
    const hasAmIn = amInPunches.length > 0;
    const firstAmIn = hasAmIn ? amInPunches[0].min : null;
    const amOutPunches = list.filter((p) => p.min >= 600 && p.min <= 720 && (!hasAmIn || p.min > firstAmIn));
    const hasAmOut = amOutPunches.length > 0;
    const pmInPunches = list.filter((p) => p.min >= 721 && p.min <= 810);
    const hasPmIn = pmInPunches.length > 0;
    const firstPmIn = hasPmIn ? pmInPunches[0].min : null;
    const pmOutPunches = list.filter((p) => p.min >= 840);
    const hasPmOut = pmOutPunches.length > 0;
    const locations = [...new Set(list.map((p) => p.location).filter(Boolean))];
    const hasNoonBoundary = list.some((p) => p.min >= 720 && p.min <= 725); // 12:00..12:05 risk zone
    const isLateAm = firstAmIn !== null && firstAmIn >= 426; // >= 07:06 penalized on MISA
    const isLatePm = firstPmIn !== null && firstPmIn >= 786; // >= 13:06 penalized on MISA
    return {
      count: list.length,
      hasAmIn,
      hasAmOut,
      hasPmIn,
      hasPmOut,
      firstAmIn,
      firstPmIn,
      locations,
      hasNoonBoundary,
      isLateAm,
      isLatePm,
      list,
    };
  }

  function getWorkerShiftFamily(worker, rules) {
    if (worker && worker.team === 'cong') {
      const m = rules.congShiftMode || 'theo_doi_khoan';
      if (m === 'skip_cong_only_ot') return { skipRegular: true, ...SHIFT_FAMILIES.theo_doi_khoan };
      return SHIFT_FAMILIES[m] || SHIFT_FAMILIES.theo_doi_khoan;
    }
    if (worker && worker.shiftFamily && SHIFT_FAMILIES[worker.shiftFamily]) {
      return SHIFT_FAMILIES[worker.shiftFamily];
    }
    return SHIFT_FAMILIES.cong_nhat;
  }

  function buildMisaExportPlan({
    year,
    month,
    vlxSettings,
    vlxAttendance,
    vlxMisaCache,
    mode = 'smart_merge',
    selectedDays = null,
    selectedTeams = null,
    allowUnmappedBlank = false,
  }) {
    const rules = { ...DEFAULT_SHIFT_RULES, ...((vlxSettings && vlxSettings.shiftRules) || {}) };
    const workers = ((vlxSettings && vlxSettings.workers) || []).filter((w) => w.active !== false);
    const misaMap = (vlxMisaCache && vlxMisaCache.byEmpDay) || {};
    const daysInMonth = new Date(year, month, 0).getDate();
    const dayFilter = selectedDays && selectedDays.length ? new Set(selectedDays.map(Number)) : null;
    const teamFilter = selectedTeams && selectedTeams.length ? new Set(selectedTeams) : null;

    const amInMin = parseTimeToMinutes(rules.amIn) ?? 420;
    const amOutMin = parseTimeToMinutes(rules.amOut) ?? 690;
    const pmInMin = parseTimeToMinutes(rules.pmIn) ?? 780;
    const pmOutMin = parseTimeToMinutes(rules.pmOut) ?? 990;

    const punchRows = [];      // For MAU_2 (Dữ liệu chấm công)
    const shiftChanges = [];   // For MAU_1 (Bảng phân ca)
    const detailRows = [];     // For MAU_3 (Bảng chấm công chi tiết 14 cột)
    const warnings = [];
    const misaAnomalies = [];
    const otSummaryRows = [];
    const locationConflicts = [];
    const provisionalMap = new Map();
    const provisionalRows = [];
    const processedStats = {
      workersUsed: new Set(),
      daysUsed: new Set(),
      totalPunches: 0,
      totalDetailRows: 0,
      skippedExisting: 0,
      unmappedCount: 0,
      provisionalCount: 0,
      totalEatCount: 0,
    };

    for (let d = 1; d <= daysInMonth; d++) {
      if (dayFilter && !dayFilter.has(d)) continue;
      const dayAtt = (vlxAttendance && vlxAttendance[String(d)]) || {};
      for (const w of workers) {
        if (teamFilter && !teamFilter.has(w.team)) continue;
        const rec = dayAtt[w.empCode];
        const existingList = (misaMap[w.empCode] && misaMap[w.empCode][String(d)]) || [];
        const existingInfo = classifyExistingPunches(existingList);

        // Anomaly 1: Paper says off ('0') while MISA has Mobile GPS punches!
        if (rec && rec.status === '0' && existingInfo.count > 0) {
          misaAnomalies.push({
            day: d,
            empCode: w.empCode,
            empName: w.name,
            type: 'paper_off_misa_present',
            message: `Giấy chấm Nghỉ (0) nhưng MISA có ${existingInfo.count} lượt chấm (${existingInfo.list.map((p) => p.time).join(', ')})`,
          });
        }

        if (!rec) continue;
        const st = String(rec.status || '').trim();
        const otM = parseOtRange(rec.otMorning, 'morning');
        const otN = parseOtRange(rec.otNoon, 'noon');
        const otA = parseOtRange(rec.otAfternoon, 'afternoon');
        if (!otM.ok || !otN.ok || !otA.ok) {
          warnings.push({
            day: d,
            empCode: w.empCode,
            empName: w.name,
            type: 'invalid_ot',
            message: [otM.error, otN.error, otA.error].filter(Boolean).join('; '),
          });
          continue;
        }

        const bands = splitOtIntoMisaBands(otM, otN, otA);
        const hasAnyOt = bands.totalMin > 0;
        const hasAllowances = Number(rec.ctXa || 0) > 0 || Number(rec.soKm || 0) > 0 || Number(rec.ctXaSang || 0) > 0 || Number(rec.pcAnSang || 0) > 0;

        // Track provisional items even if status === 'K'
        const locRes = resolveLocation(rec, vlxSettings);
        if (locRes.provisional && (st !== '' && st !== '0' || hasAnyOt)) {
          processedStats.provisionalCount++;
          const pKey = `${rec.workText || st} -> ${locRes.locAm}`;
          const prev = provisionalMap.get(pKey) || {
            key: pKey,
            rawText: rec.workText || `(Trạng thái ${st})`,
            mappedAm: locRes.locAm,
            mappedPm: locRes.locPm,
            vehicles: locRes.vehicleCodes,
            projectTag: locRes.projectTag,
            note: locRes.provisionalNote,
            count: 0,
            workers: new Set(),
            days: new Set(),
          };
          prev.count++;
          prev.workers.add(`${w.name} (${w.empCode})`);
          prev.days.add(d);
          provisionalMap.set(pKey, prev);
          provisionalRows.push({
            day: d,
            empCode: w.empCode,
            empName: w.name,
            teamLabel: w.teamLabel,
            status: st,
            rawText: rec.workText || '',
            vehicles: locRes.vehicleCodes.join(', '),
            projectTag: locRes.projectTag || '',
            mappedAm: locRes.locAm,
            mappedPm: locRes.locPm,
            note: locRes.provisionalNote,
          });
        }

        // Skip completely blank or off rows unless they carry OT or allowances
        if ((!st || st === '0') && !hasAnyOt && !hasAllowances) continue;

        // MISA GPS anomalies on active working days
        if ((st === 'X' || st === 'S' || st === 'C') && existingInfo.count > 0) {
          if (existingInfo.hasNoonBoundary) {
            misaAnomalies.push({
              day: d, empCode: w.empCode, empName: w.name, type: 'noon_boundary_1201',
              message: `Có giờ quẹt trưa sát mốc 12:00–12:05 (${existingInfo.list.map((p) => p.time).join(', ')}) — dễ hút nhầm ca sáng/chiều.`,
            });
          }
          if (existingInfo.isLateAm || existingInfo.isLatePm) {
            misaAnomalies.push({
              day: d, empCode: w.empCode, empName: w.name, type: 'late_over_6m',
              message: `Giờ vào MISA trễ >= 6 phút (${existingInfo.list.map((p) => p.time).join(', ')}) — MISA tự trừ công lẻ theo phút.`,
            });
          }
          const missSlots = [];
          if (st === 'X' || st === 'S') {
            if (!existingInfo.hasAmIn) missSlots.push('Vào sáng');
            if (!existingInfo.hasAmOut) missSlots.push('Ra trưa');
          }
          if (st === 'X' || st === 'C') {
            if (!existingInfo.hasPmIn) missSlots.push('Vào chiều');
            if (!existingInfo.hasPmOut) missSlots.push('Ra chiều');
          }
          if (missSlots.length > 0) {
            misaAnomalies.push({
              day: d, empCode: w.empCode, empName: w.name, type: 'misa_missing_half_punch',
              message: `MISA thiếu mốc [${missSlots.join(', ')}] (hiện có: ${existingInfo.list.map((p) => p.time).join(', ')}) — bật Bù thông minh để điền đủ.`,
            });
          }
        }
        if (bands.totalMin >= 120 && bands.post1630Min < 120 && rules.otMode === 'combine_after_1630') {
          misaAnomalies.push({
            day: d, empCode: w.empCode, empName: w.name, type: 'false_eat_risk',
            message: `Tổng OT ${bands.totalHours}h (Sáng/Trưa) nhưng OT sau 16:30 chỉ ${round2(bands.post1630Min / 60)}h — nối giờ sau 16:30 trên File 2 sẽ làm MISA tự nhảy thừa Công ăn ca = 1. Khuyên dùng File 3 (MAU_3 14 cột).`,
          });
        }

        if (mode === 'missing_only' && existingInfo.count > 0) {
          processedStats.skippedExisting++;
          continue;
        }

        let locAm = locRes.locAm;
        let locPm = locRes.locPm;
        if ((locRes.status === 'needs_mapping' || locRes.status === 'unmapped') && st !== 'K') {
          processedStats.unmappedCount++;
          if (!allowUnmappedBlank) {
            warnings.push({
              day: d, empCode: w.empCode, empName: w.name, type: 'unmapped_location',
              raw: locRes.raw,
              message: `Mã/công trình "${locRes.raw}" chưa map sang tên chuẩn MISA.`,
            });
            continue;
          }
          locAm = '';
          locPm = '';
        }

        const shiftFam = getWorkerShiftFamily(w, rules);
        const eatCount = computeEffectiveEatCount(rec, bands);
        if (eatCount > 0) processedStats.totalEatCount += eatCount;

        if (hasAnyOt) {
          otSummaryRows.push({
            day: d,
            empCode: w.empCode,
            empName: w.name,
            teamLabel: w.teamLabel,
            status: st || 'K',
            otMorning: otM.label,
            otNoon: otN.label,
            otAfternoon: otA.label,
            h05_1630: bands.h05_1630,
            h1630_22: bands.h1630_22,
            h22_05: bands.h22_05,
            totalOtHours: bands.totalHours,
            eatCount,
            workText: rec.workText || '',
            vehicles: locRes.vehicleCodes.join(', '),
            misaLocation: locRes.pmSplit ? `Sáng: ${locAm} | Chiều: ${locPm}` : locAm,
          });
        }

        // --- 1. Build MAU_1 Shift Plan Changes ---
        // Emit shift plan change whenever:
        // (a) Worker is Đội Cống and congShiftMode !== 'cong_nhat' (since MISA T12 currently has Congnhat_sang/chieu!)
        // (b) Worker has hard-locked defaultShiftLoc on MISA and today's locAm/locPm differs
        // (c) Worker splits location AM !== PM (e.g. (NT) afternoon transfer -> Congnhat_sang[locAm]; Congnhat_chieu[locPm])
        const defShiftLoc = String(w.defaultShiftLoc || '').trim();
        const needCongShiftOverride = w.team === 'cong' && rules.congShiftMode !== 'cong_nhat' && !shiftFam.skipRegular && (st === 'X' || st === 'S' || st === 'C' || st === 'K');
        const needHardLocOverride = Boolean(defShiftLoc && (locAm !== defShiftLoc || locPm !== defShiftLoc));
        const needSplitLocOverride = Boolean(locRes.pmSplit);

        if (needCongShiftOverride || needHardLocOverride || needSplitLocOverride) {
          shiftChanges.push({
            empCode: w.empCode,
            empName: w.name,
            day: d,
            amShift: shiftFam.am,
            pmShift: shiftFam.pm,
            locAm: (needHardLocOverride || needSplitLocOverride) ? locAm : '',
            locPm: (needHardLocOverride || needSplitLocOverride) ? locPm : '',
            location: locAm,
          });
        }

        // --- 2. Build MAU_3 (14-Column Detailed Timesheet Rows) ---
        const isPaidLeave = st === 'P' || st === 'L' || st === 'CT';
        const wantAmWork = !shiftFam.skipRegular && (st === 'X' || st === 'S' || st === 'AT');
        const wantPmWork = !shiftFam.skipRegular && (st === 'X' || st === 'C');
        const paidRate = shiftFam.paidRate; // 0.5 for Congnhat/Congkhoan, 0 for TheoDoiKhoan

        const ctXa = Number(rec.ctXa || 0);
        const soKm = Number(rec.soKm || 0);
        const ctXaSang = Number(rec.ctXaSang || 0);
        const pcAnSang = Number(rec.pcAnSang || 0);

        const hasMorningOt = !otM.empty;
        const hasNoonOrPmOt = !otN.empty || !otA.empty;

        // Emit AM Shift Row on MAU_3 if worked AM, paid leave, morning OT, or morning allowances
        if (wantAmWork || isPaidLeave || hasMorningOt || ctXaSang > 0 || pcAnSang > 0) {
          // If worker only worked AM (no PM row will be emitted), attach noon/PM OT & allowances here so nothing is dropped
          const willEmitPm = wantPmWork || isPaidLeave || hasNoonOrPmOt || eatCount > 0 || ctXa > 0 || soKm > 0;
          const amOt05_1630 = round2((bands.amBands.min05_1630 + (!willEmitPm ? bands.noonBands.min05_1630 + bands.pmBands.min05_1630 : 0)) / 60);
          const amOt1630_22 = !willEmitPm ? bands.h1630_22 : round2(bands.amBands.min1630_22 / 60);
          const amOt22_05 = round2((bands.amBands.min22_05 + (!willEmitPm ? bands.pmBands.min22_05 : 0)) / 60);
          detailRows.push({
            empCode: w.empCode,
            empName: w.name,
            year,
            month,
            day: d,
            shiftCode: shiftFam.am,
            paidDays: isPaidLeave ? 0.5 : (wantAmWork ? paidRate : 0),
            actualDays: wantAmWork ? 0.5 : 0,
            eatCount: null, // Công ăn ca only lives on PM shift in MISA
            ot05_1630: amOt05_1630,
            ot1630_22: amOt1630_22,
            ot22_05: amOt22_05,
            ctXa: !willEmitPm ? ctXa : 0,
            soKm: !willEmitPm ? soKm : 0,
            ctXaSang,
            pcAnSang,
          });
          processedStats.totalDetailRows++;
        }

        // Emit PM Shift Row on MAU_3 if worked PM, paid leave, noon/PM OT, eatCount > 0, or PM allowances
        if (wantPmWork || isPaidLeave || hasNoonOrPmOt || eatCount > 0 || ctXa > 0 || soKm > 0) {
          const pmOt05_1630 = round2((bands.noonBands.min05_1630 + bands.pmBands.min05_1630) / 60);
          const pmOt1630_22 = round2((bands.noonBands.min1630_22 + bands.pmBands.min1630_22) / 60);
          const pmOt22_05 = round2((bands.noonBands.min22_05 + bands.pmBands.min22_05) / 60);
          detailRows.push({
            empCode: w.empCode,
            empName: w.name,
            year,
            month,
            day: d,
            shiftCode: shiftFam.pm,
            paidDays: isPaidLeave ? 0.5 : (wantPmWork ? paidRate : 0),
            actualDays: wantPmWork ? 0.5 : 0,
            eatCount,
            ot05_1630: pmOt05_1630,
            ot1630_22: pmOt1630_22,
            ot22_05: pmOt22_05,
            ctXa,
            soKm,
            ctXaSang: 0,
            pcAnSang: 0,
          });
          processedStats.totalDetailRows++;
        }

        // --- 3. Build MAU_2 (Raw Timekeeper Punches) ---
        if (shiftFam.skipRegular || st === 'K' || isPaidLeave || !st) {
          if (detailRows.length > 0) {
            processedStats.workersUsed.add(w.empCode);
            processedStats.daysUsed.add(d);
          }
          continue;
        }

        let targetTimes = [];
        if (st === 'AT') {
          const cIn = parseTimeToMinutes(rec.customIn);
          const cOut = parseTimeToMinutes(rec.customOut);
          if (cIn === null && cOut === null) {
            warnings.push({ day: d, empCode: w.empCode, empName: w.name, type: 'at_missing_time', message: 'Ký hiệu "AT" chưa nhập giờ vào/ra cụ thể.' });
            continue;
          }
          if (cIn !== null) targetTimes.push({ slot: 'customIn', min: cIn, loc: locAm });
          if (cOut !== null) targetTimes.push({ slot: 'customOut', min: cOut, loc: locPm });
        } else {
          const wantAm = st === 'X' || st === 'S';
          const wantPm = st === 'X' || st === 'C';

          if (rules.otMode === 'combine_after_1630') {
            if (wantAm) {
              targetTimes.push({ slot: 'amIn', min: amInMin, loc: locAm });
              targetTimes.push({ slot: 'amOut', min: amOutMin, loc: locAm });
            }
            if (wantPm) {
              targetTimes.push({ slot: 'pmIn', min: pmInMin, loc: locPm });
              targetTimes.push({ slot: 'pmOut', min: Math.min(23 * 60 + 59, pmOutMin + bands.totalMin), loc: locPm });
            } else if (wantAm && bands.totalMin > 0) {
              warnings.push({ day: d, empCode: w.empCode, empName: w.name, type: 'am_only_ot', message: `Chỉ làm ca sáng nhưng có ${bands.totalMin}p tăng ca — hãy nạp kèm File 3 (MAU_3 14 cột) để MISA nhận đủ OT.` });
            }
          } else if (rules.otMode === 'actual_times') {
            if (wantAm) {
              targetTimes.push({ slot: 'amIn', min: !otM.empty ? otM.startMin : amInMin, loc: locAm });
              targetTimes.push({ slot: 'amOut', min: amOutMin, loc: locAm });
            }
            if (wantPm) {
              targetTimes.push({ slot: 'pmIn', min: pmInMin, loc: locPm });
              targetTimes.push({ slot: 'pmOut', min: !otA.empty ? otA.endMin : pmOutMin, loc: locPm });
            }
          } else {
            // 'standard_with_mau3' (Recommended: clean shift punches on MAU_2 so MISA gets exact locations without false Công ăn ca, while MAU_3 carries exact 3-band OT + allowances!)
            if (wantAm) {
              targetTimes.push({ slot: 'amIn', min: amInMin, loc: locAm });
              targetTimes.push({ slot: 'amOut', min: amOutMin, loc: locAm });
            }
            if (wantPm) {
              targetTimes.push({ slot: 'pmIn', min: pmInMin, loc: locPm });
              targetTimes.push({ slot: 'pmOut', min: !otA.empty ? otA.endMin : pmOutMin, loc: locPm });
            }
          }
        }

        let emitTimes = targetTimes;
        if (mode === 'smart_merge' && existingInfo.count > 0) {
          emitTimes = targetTimes.filter((t) => {
            if (t.slot === 'amIn') return !existingInfo.hasAmIn;
            if (t.slot === 'amOut') return !existingInfo.hasAmOut;
            if (t.slot === 'pmIn') return !existingInfo.hasPmIn;
            if (t.slot === 'pmOut') {
              if (!existingInfo.hasPmOut) return true;
              const maxMisaPmOut = Math.max(...existingInfo.list.filter((p) => p.min >= 840).map((p) => p.min));
              return t.min > maxMisaPmOut + 5;
            }
            return true;
          });
          if (locAm && existingInfo.locations.some((el) => el !== locAm && el !== locPm)) {
            locationConflicts.push({
              day: d,
              empCode: w.empCode,
              empName: w.name,
              misaLocations: existingInfo.locations,
              targetLocation: locRes.pmSplit ? `${locAm} / ${locPm}` : locAm,
            });
          }
        }

        for (const t of emitTimes) {
          punchRows.push({
            empCode: w.empCode,
            empName: w.name,
            year,
            month,
            day: d,
            minutes: t.min,
            timeStr: minutesToTime(t.min),
            location: t.loc,
          });
          processedStats.totalPunches++;
        }
        if (emitTimes.length > 0 || detailRows.length > 0) {
          processedStats.workersUsed.add(w.empCode);
          processedStats.daysUsed.add(d);
        }
      }
    }

    const provisionalSummary = [...provisionalMap.values()].map((item) => ({
      ...item,
      workers: [...item.workers],
      days: [...item.days].sort((a, b) => a - b),
    }));

    return {
      year,
      month,
      mode,
      otMode: rules.otMode,
      congShiftMode: rules.congShiftMode,
      punchRows,
      shiftChanges,
      detailRows,
      warnings,
      misaAnomalies,
      otSummaryRows,
      locationConflicts,
      provisionalSummary,
      provisionalRows,
      stats: {
        workersCount: processedStats.workersUsed.size,
        daysCount: processedStats.daysUsed.size,
        totalPunches: processedStats.totalPunches,
        totalDetailRows: processedStats.totalDetailRows,
        shiftChangeCount: shiftChanges.length,
        skippedExisting: processedStats.skippedExisting,
        unmappedCount: processedStats.unmappedCount,
        provisionalCount: processedStats.provisionalCount,
        provisionalGroupCount: provisionalSummary.length,
        anomalyCount: misaAnomalies.length,
        totalEatCount: processedStats.totalEatCount,
      },
    };
  }

  function parseExistingSharedStrings(ssRaw) {
    const existingItems = [];
    const siRegex = /<si>([\s\S]*?)<\/si>/g;
    let m;
    while ((m = siRegex.exec(ssRaw)) !== null) {
      const inner = m[1];
      const textParts = [];
      const tRegex = /<t[^>]*>([\s\S]*?)<\/t>/g;
      let tm;
      while ((tm = tRegex.exec(inner)) !== null) {
        textParts.push(tm[1].replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'"));
      }
      existingItems.push(textParts.join(''));
    }
    const ssMap = new Map();
    existingItems.forEach((txt, idx) => {
      if (!ssMap.has(txt)) ssMap.set(txt, idx);
    });
    const extraSiXml = [];
    let nextIdx = existingItems.length;
    function getOrAddSS(txt) {
      const s = String(txt ?? '');
      if (ssMap.has(s)) return ssMap.get(s);
      const idx = nextIdx++;
      ssMap.set(s, idx);
      extraSiXml.push(`<si><t>${xmlEscape(s)}</t></si>`);
      return idx;
    }
    function finalizeSS(extraCountBuffer = 100) {
      let newSs = ssRaw.replace('</sst>', extraSiXml.join('') + '</sst>');
      newSs = newSs.replace(/uniqueCount="\d+"/, `uniqueCount="${nextIdx}"`);
      newSs = newSs.replace(/count="\d+"/, `count="${nextIdx + extraCountBuffer}"`);
      return newSs;
    }
    return { getOrAddSS, finalizeSS };
  }

  async function exportMisaTimekeeperXlsx(templateBuffer, punchRows) {
    if (!JSZip) throw new Error('Thiếu thư viện JSZip.');
    const zip = await JSZip.loadAsync(templateBuffer);
    const ssRaw = await zip.file('xl/sharedStrings.xml').async('string');
    const shRaw = await zip.file('xl/worksheets/sheet1.xml').async('string');
    const { getOrAddSS, finalizeSS } = parseExistingSharedStrings(ssRaw);

    const rowsXml = [];
    let rowNum = 5;
    for (const r of (punchRows || [])) {
      const idxCode = getOrAddSS(r.empCode);
      const idxName = getOrAddSS(r.empName);
      const oaDay = toOADateInt(r.year, r.month, r.day);
      const fracDay = (Number(r.minutes) / 1440).toPrecision(16);
      const locCell = r.location
        ? `<c r="F${rowNum}" s="7" t="s"><v>${getOrAddSS(r.location)}</v></c>`
        : `<c r="F${rowNum}" s="7" />`;
      rowsXml.push(
        `<row r="${rowNum}" spans="1:6" ht="15.75">` +
        `<c r="A${rowNum}" s="5" t="s"><v>${idxCode}</v></c>` +
        `<c r="B${rowNum}" s="5" t="s"><v>${idxName}</v></c>` +
        `<c r="C${rowNum}" s="8" />` +
        `<c r="D${rowNum}" s="9"><v>${oaDay}</v></c>` +
        `<c r="E${rowNum}" s="10"><v>${fracDay}</v></c>` +
        locCell +
        `</row>`
      );
      rowNum++;
    }
    const lastRow = Math.max(5, rowNum - 1);

    const sdStart = shRaw.indexOf('<sheetData>');
    const sdEnd = shRaw.indexOf('</sheetData>');
    if (sdStart < 0 || sdEnd < 0) throw new Error('Template sheet1.xml thiếu <sheetData>.');
    const sdInner = shRaw.slice(sdStart + '<sheetData>'.length, sdEnd);
    const row4End = sdInner.indexOf('</row>', sdInner.indexOf('r="4"'));
    const headerRows = sdInner.slice(0, row4End + '</row>'.length);
    let newSh = shRaw.slice(0, sdStart + '<sheetData>'.length) + headerRows + rowsXml.join('') + shRaw.slice(sdEnd);
    newSh = newSh.replace(/<dimension ref="[^"]+"\s*\/>/, `<dimension ref="A2:F${lastRow}" />`);
    newSh = newSh.replace(/\sspans="1:(?:3\d|2\d|1[7-9])"/g, '');

    zip.file('xl/sharedStrings.xml', finalizeSS(100));
    zip.file('xl/worksheets/sheet1.xml', newSh);
    return await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
  }

  async function exportMisaShiftXlsx(templateBuffer, { year, month, shiftChanges }) {
    if (!JSZip) throw new Error('Thiếu thư viện JSZip.');
    const zip = await JSZip.loadAsync(templateBuffer);
    const ssRaw = await zip.file('xl/sharedStrings.xml').async('string');
    const shRaw = await zip.file('xl/worksheets/sheet1.xml').async('string');
    const { getOrAddSS: addSS, finalizeSS } = parseExistingSharedStrings(ssRaw);

    const days = [...new Set((shiftChanges || []).map((x) => Number(x.day)))].sort((a, b) => a - b);
    const empMap = new Map();
    for (const sc of (shiftChanges || [])) {
      if (!empMap.has(sc.empCode)) empMap.set(sc.empCode, { empCode: sc.empCode, empName: sc.empName, byDay: new Map() });
      empMap.get(sc.empCode).byDay.set(Number(sc.day), sc);
    }

    const totalCols = 2 + days.length;
    const lastColLetter = colToLetter(Math.max(3, totalCols));

    let row4Cells = `<c r="A4" s="6" t="s"><v>${addSS('Mã nhân viên (*)')}</v></c><c r="B4" s="6" t="s"><v>${addSS('Họ và tên')}</v></c>`;
    days.forEach((d, idx) => {
      const colLet = colToLetter(3 + idx);
      const dateStr = `${pad2(d)}/${pad2(month)}/${year}`;
      row4Cells += `<c r="${colLet}4" s="6" t="s"><v>${addSS(dateStr)}</v></c>`;
    });
    const row4Xml = `<row r="4" s="7" customFormat="1" ht="15.75">${row4Cells}</row>`;

    const dataRowsXml = [];
    let rowNum = 5;
    for (const emp of empMap.values()) {
      let cells = `<c r="A${rowNum}" s="1" t="s"><v>${addSS(emp.empCode)}</v></c><c r="B${rowNum}" s="1" t="s"><v>${addSS(emp.empName)}</v></c>`;
      days.forEach((d, idx) => {
        if (emp.byDay.has(d)) {
          const colLet = colToLetter(3 + idx);
          const sc = emp.byDay.get(d);
          const amShift = sc.amShift || 'Congnhat_sang';
          const pmShift = sc.pmShift || 'Congnhat_chieu';
          const lAm = sc.locAm !== undefined ? sc.locAm : (sc.location || '');
          const lPm = sc.locPm !== undefined ? sc.locPm : lAm;
          const p1 = lAm ? `${amShift}[${lAm}]` : amShift;
          const p2 = lPm ? `${pmShift}[${lPm}]` : pmShift;
          const shiftText = `${p1}; ${p2}`;
          cells += `<c r="${colLet}${rowNum}" s="1" t="s"><v>${addSS(shiftText)}</v></c>`;
        }
      });
      dataRowsXml.push(`<row r="${rowNum}" ht="15.75">${cells}</row>`);
      rowNum++;
    }
    const lastRow = Math.max(5, rowNum - 1);

    const sdStart = shRaw.indexOf('<sheetData>');
    const sdEnd = shRaw.indexOf('</sheetData>');
    const sdInner = shRaw.slice(sdStart + '<sheetData>'.length, sdEnd);
    const row3End = sdInner.indexOf('<row r="4"');
    const prefixRows = sdInner.slice(0, row3End);
    let newSh = shRaw.slice(0, sdStart + '<sheetData>'.length) + prefixRows + row4Xml + dataRowsXml.join('') + shRaw.slice(sdEnd);
    newSh = newSh.replace(/<dimension ref="[^"]+"\s*\/>/, `<dimension ref="A1:${lastColLetter}${lastRow}" />`);
    newSh = newSh.replace(/\sspans="1:(?:3\d|2\d|1[7-9])"/g, '');

    zip.file('xl/sharedStrings.xml', finalizeSS(50));
    zip.file('xl/worksheets/sheet1.xml', newSh);
    return await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
  }

  // Zero-Form-Drift XML Patcher for MAU_3 (14-col Nhập khẩu Bảng chấm công chi tiết MISA)
  // Preserves Sheet 'Data' + Sheet 'Tensheet' + <mergeCells> + <dataValidations> + exact styles (s="5" text, s="6" dd/mm/yyyy, s="0" numeric)
  async function exportMisaTimesheetDetailXlsx(templateBuffer, detailRows) {
    if (!JSZip) throw new Error('Thiếu thư viện JSZip.');
    const zip = await JSZip.loadAsync(templateBuffer);
    const ssRaw = await zip.file('xl/sharedStrings.xml').async('string');
    const shRaw = await zip.file('xl/worksheets/sheet1.xml').async('string');
    const { getOrAddSS, finalizeSS } = parseExistingSharedStrings(ssRaw);

    const numCell = (colLet, rNum, val, emitZero = false) => {
      if (val === null || val === undefined || val === '') return `<c r="${colLet}${rNum}" s="0" />`;
      const n = Number(val);
      if (!Number.isFinite(n)) return `<c r="${colLet}${rNum}" s="0" />`;
      if (n === 0 && !emitZero) return `<c r="${colLet}${rNum}" s="0" />`;
      return `<c r="${colLet}${rNum}" s="0"><v>${round2(n)}</v></c>`;
    };

    const rowsXml = [];
    let rowNum = 5;
    for (const r of (detailRows || [])) {
      const oaDay = toOADateInt(r.year, r.month, r.day);
      const shiftCell = r.shiftCode
        ? `<c r="D${rowNum}" s="5" t="s"><v>${getOrAddSS(r.shiftCode)}</v></c>`
        : `<c r="D${rowNum}" s="5" />`;
      rowsXml.push(
        `<row r="${rowNum}" spans="1:14" ht="15.75">` +
        `<c r="A${rowNum}" s="5" t="s"><v>${getOrAddSS(r.empCode)}</v></c>` +
        `<c r="B${rowNum}" s="5" t="s"><v>${getOrAddSS(r.empName)}</v></c>` +
        `<c r="C${rowNum}" s="6"><v>${oaDay}</v></c>` +
        shiftCell +
        numCell('E', rowNum, r.paidDays, true) +
        numCell('F', rowNum, r.actualDays, true) +
        numCell('G', rowNum, r.eatCount, false) +
        numCell('H', rowNum, r.ot05_1630, false) +
        numCell('I', rowNum, r.ot1630_22, false) +
        numCell('J', rowNum, r.ot22_05, false) +
        numCell('K', rowNum, r.ctXa, false) +
        numCell('L', rowNum, r.soKm, false) +
        numCell('M', rowNum, r.ctXaSang, false) +
        numCell('N', rowNum, r.pcAnSang, false) +
        `</row>`
      );
      rowNum++;
    }
    const lastRow = Math.max(5, rowNum - 1);

    const sdStart = shRaw.indexOf('<sheetData>');
    const sdEnd = shRaw.indexOf('</sheetData>');
    if (sdStart < 0 || sdEnd < 0) throw new Error('Template MAU_3 sheet1.xml thiếu <sheetData>.');
    const sdInner = shRaw.slice(sdStart + '<sheetData>'.length, sdEnd);
    const row4End = sdInner.indexOf('</row>', sdInner.indexOf('r="4"'));
    const headerRows = sdInner.slice(0, row4End + '</row>'.length);
    let newSh = shRaw.slice(0, sdStart + '<sheetData>'.length) + headerRows + rowsXml.join('') + shRaw.slice(sdEnd);
    newSh = newSh.replace(/<dimension ref="[^"]+"\s*\/>/, `<dimension ref="A2:N${lastRow}" />`);

    zip.file('xl/sharedStrings.xml', finalizeSS(100));
    zip.file('xl/worksheets/sheet1.xml', newSh);
    return await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
  }

  async function exportVlxSummaryWorkbook({ year, month, vlxSettings, vlxAttendance, vlxApprovals, plan }) {
    if (!ExcelJS) throw new Error('Thiếu thư viện ExcelJS.');
    const wb = new ExcelJS.Workbook();
    const daysInMonth = new Date(year, month, 0).getDate();
    const workers = ((vlxSettings && vlxSettings.workers) || []).filter((w) => w.active !== false);

    const thinBorder = {
      top: { style: 'thin', color: { argb: 'FF000000' } },
      left: { style: 'thin', color: { argb: 'FF000000' } },
      bottom: { style: 'thin', color: { argb: 'FF000000' } },
      right: { style: 'thin', color: { argb: 'FF000000' } },
    };
    const baseFont = { name: 'Times New Roman', size: 11, color: { argb: 'FF000000' } };
    const boldFont = { name: 'Times New Roman', size: 11, bold: true, color: { argb: 'FF000000' } };
    const titleFont = { name: 'Times New Roman', size: 13, bold: true, color: { argb: 'FF000000' } };

    // Sheet 1: Bang Cham Cong VLXD
    const ws1 = wb.addWorksheet('Bang Cham Cong VLXD');
    ws1.getCell('A1').value = `BẢNG CHẤM CÔNG NHÀ MÁY VLXD KIỂU VIỆT - THÁNG ${pad2(month)}/${year}`;
    ws1.getCell('A1').font = titleFont;

    const headers = ['STT', 'Mã NV', 'Họ và tên', 'Tổ / Đội'];
    for (let d = 1; d <= daysInMonth; d++) headers.push(String(d));
    headers.push('Tổng công', 'OT 05-16h30', 'OT 16h30-22h', 'OT 22-05h', 'Tổng giờ OT', 'Công ăn ca', 'CT xa', 'Số km');
    const hRow = ws1.getRow(3);
    headers.forEach((h, i) => {
      const c = hRow.getCell(i + 1);
      c.value = h;
      c.font = boldFont;
      c.border = thinBorder;
      c.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    });

    workers.forEach((w, idx) => {
      const r = ws1.getRow(4 + idx);
      r.getCell(1).value = idx + 1;
      r.getCell(2).value = w.empCode;
      r.getCell(3).value = w.name;
      r.getCell(4).value = w.teamLabel;
      let totalCong = 0;
      let b05 = 0, b16 = 0, b22 = 0, totalEat = 0, totalCtXa = 0, totalKm = 0;
      for (let d = 1; d <= daysInMonth; d++) {
        const rec = (vlxAttendance && vlxAttendance[String(d)] && vlxAttendance[String(d)][w.empCode]) || null;
        const st = rec ? rec.status : '';
        r.getCell(4 + d).value = st || '';
        if (st === 'X' || st === 'P' || st === 'L' || st === 'CT') totalCong += 1;
        else if (st === 'S' || st === 'C') totalCong += 0.5;
        if (rec) {
          const bands = splitOtIntoMisaBands(
            parseOtRange(rec.otMorning, 'morning'),
            parseOtRange(rec.otNoon, 'noon'),
            parseOtRange(rec.otAfternoon, 'afternoon')
          );
          b05 += bands.min05_1630;
          b16 += bands.min1630_22;
          b22 += bands.min22_05;
          if (st && st !== '0' || bands.totalMin > 0) {
            totalEat += computeEffectiveEatCount(rec, bands);
          }
          totalCtXa += Number(rec.ctXa || 0) + Number(rec.ctXaSang || 0);
          totalKm += Number(rec.soKm || 0);
        }
      }
      const base = 4 + daysInMonth;
      r.getCell(base + 1).value = totalCong;
      r.getCell(base + 2).value = round2(b05 / 60);
      r.getCell(base + 3).value = round2(b16 / 60);
      r.getCell(base + 4).value = round2(b22 / 60);
      r.getCell(base + 5).value = round2((b05 + b16 + b22) / 60);
      r.getCell(base + 6).value = totalEat;
      r.getCell(base + 7).value = totalCtXa;
      r.getCell(base + 8).value = totalKm;
      for (let c = 1; c <= base + 8; c++) {
        const cell = r.getCell(c);
        cell.font = baseFont;
        cell.border = thinBorder;
        cell.alignment = { horizontal: (c === 3 || c === 4) ? 'left' : 'center', vertical: 'middle' };
      }
    });
    ws1.getColumn(1).width = 5;
    ws1.getColumn(2).width = 15;
    ws1.getColumn(3).width = 23;
    ws1.getColumn(4).width = 20;
    for (let d = 1; d <= daysInMonth; d++) ws1.getColumn(4 + d).width = 4.2;
    for (let k = 1; k <= 8; k++) ws1.getColumn(4 + daysInMonth + k).width = 11;

    // Sheet 2: Chi Tiet Ca Dia Diem Phu Cap
    const ws2 = wb.addWorksheet('Chi Tiet Ca Dia Diem');
    ws2.getCell('A1').value = `CHI TIẾT CA LÀM VIỆC, PHƯƠNG TIỆN, ĐỊA ĐIỂM SÁNG/CHIỀU & PHỤ CẤP THÁNG ${pad2(month)}/${year}`;
    ws2.getCell('A1').font = titleFont;
    const h2 = ['Ngày', 'Mã NV', 'Họ và tên', 'Tổ / Đội', 'Công', 'OT Sáng', 'OT Trưa', 'OT Chiều', 'OT 05-16h30', 'OT 16h30-22h', 'OT 22-05h', 'Ăn ca', 'Mã xe / Máy', 'Công trình', 'Địa điểm MISA Sáng', 'Địa điểm MISA Chiều', 'CT xa', 'Số km', 'Ghi chú gốc', 'Trạng thái duyệt'];
    h2.forEach((t, i) => {
      const c = ws2.getRow(3).getCell(i + 1);
      c.value = t; c.font = boldFont; c.border = thinBorder;
      c.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    });
    let r2Idx = 4;
    for (let d = 1; d <= daysInMonth; d++) {
      const dayAtt = (vlxAttendance && vlxAttendance[String(d)]) || {};
      const appr = (vlxApprovals && vlxApprovals[String(d)]) || {};
      const apprLabel = appr.status === 'reconciled' ? 'KT đã chốt MISA' : appr.status === 'approved' ? 'GĐNM đã duyệt' : appr.status === 'submitted' ? 'Quản đốc đã ký' : 'Nháp';
      for (const w of workers) {
        const rec = dayAtt[w.empCode];
        if (!rec || (!rec.status && !rec.otMorning && !rec.otNoon && !rec.otAfternoon)) continue;
        const otM = parseOtRange(rec.otMorning, 'morning');
        const otN = parseOtRange(rec.otNoon, 'noon');
        const otA = parseOtRange(rec.otAfternoon, 'afternoon');
        const bands = splitOtIntoMisaBands(otM, otN, otA);
        const locRes = resolveLocation(rec, vlxSettings);
        const eat = (rec.status && rec.status !== '0' || bands.totalMin > 0) ? computeEffectiveEatCount(rec, bands) : 0;
        const r = ws2.getRow(r2Idx++);
        const vals = [
          `${pad2(d)}/${pad2(month)}/${year}`,
          w.empCode, w.name, w.teamLabel, rec.status || '',
          otM.label, otN.label, otA.label,
          bands.h05_1630 || '', bands.h1630_22 || '', bands.h22_05 || '',
          eat || '',
          locRes.vehicleCodes.join(', '),
          locRes.projectTag || '',
          locRes.locAm,
          locRes.locPm,
          Number(rec.ctXa || 0) || '',
          Number(rec.soKm || 0) || '',
          rec.workText || '',
          apprLabel,
        ];
        vals.forEach((v, cIdx) => {
          const cell = r.getCell(cIdx + 1);
          cell.value = v; cell.font = baseFont; cell.border = thinBorder;
          cell.alignment = { horizontal: [2, 3, 12, 13, 14, 15, 18].includes(cIdx) ? 'left' : 'center', vertical: 'middle' };
        });
      }
    }
    [12, 15, 22, 18, 7, 12, 12, 12, 11, 11, 10, 8, 16, 12, 25, 25, 8, 8, 24, 16].forEach((w, i) => { ws2.getColumn(i + 1).width = w; });

    // Sheet 3: Ghi Chu Tam Gan Cho Lam Ro (User Request A3: Note lại để mai làm file tổng hợp chuẩn hóa!)
    const ws3 = wb.addWorksheet('Ghi Chu Tam Gan Cho Lam Ro');
    ws3.getCell('A1').value = `DANH SÁCH CÁC MÃ XE / ĐỊA ĐIỂM ĐANG TẠM ÁNH XẠ (CHỜ CHUẨN HÓA FILE TỔNG HỢP) - THÁNG ${pad2(month)}/${year}`;
    ws3.getCell('A1').font = titleFont;
    const h3 = ['STT', 'Ghi chú gốc trên giấy', 'Phương tiện / Biển số', 'Công trình kèm theo', 'Đang tạm gán Địa điểm MISA', 'Số lượt', 'Các ngày phát sinh', 'Nhân sự liên quan', 'Ghi chú cần làm rõ trong file tổng hợp'];
    h3.forEach((t, i) => {
      const c = ws3.getRow(3).getCell(i + 1);
      c.value = t; c.font = boldFont; c.border = thinBorder;
      c.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    });
    const provList = (plan && plan.provisionalSummary) || [];
    provList.forEach((p, idx) => {
      const r = ws3.getRow(4 + idx);
      const vals = [
        idx + 1,
        p.rawText,
        (p.vehicles || []).join(', '),
        p.projectTag || '',
        p.mappedAm,
        p.count,
        (p.days || []).map(pad2).join(', '),
        (p.workers || []).join('; '),
        p.note,
      ];
      vals.forEach((v, cIdx) => {
        const cell = r.getCell(cIdx + 1);
        cell.value = v; cell.font = baseFont; cell.border = thinBorder;
        cell.alignment = { horizontal: [0, 5].includes(cIdx) ? 'center' : 'left', vertical: 'middle', wrapText: true };
      });
    });
    [6, 22, 20, 16, 24, 9, 20, 32, 48].forEach((w, i) => { ws3.getColumn(i + 1).width = w; });

    // Sheet 4: Canh Bao Doi Chieu MISA vs Giay
    const ws4 = wb.addWorksheet('Doi Chieu MISA vs Giay');
    ws4.getCell('A1').value = `ĐỐI CHIẾU CHÉO DỮ LIỆU MOBILE GPS TRÊN MISA VS BẢNG CHẤM CÔNG GIẤY - THÁNG ${pad2(month)}/${year}`;
    ws4.getCell('A1').font = titleFont;
    const h4 = ['STT', 'Ngày', 'Mã NV', 'Họ và tên', 'Nhóm cảnh báo', 'Chi tiết chênh lệch / Rủi ro tính công MISA'];
    h4.forEach((t, i) => {
      const c = ws4.getRow(3).getCell(i + 1);
      c.value = t; c.font = boldFont; c.border = thinBorder;
      c.alignment = { horizontal: 'center', vertical: 'middle' };
    });
    const ANOMALY_VI = {
      misa_missing_half_punch: 'Thiếu mốc chấm ca trên MISA',
      late_over_6m: 'Quẹt vào trễ >= 6 phút',
      paper_off_misa_present: 'Giấy ghi Nghỉ (0) nhưng có GPS',
      noon_boundary_1201: 'Giờ quẹt sát mốc trưa 12h',
      false_eat_risk: 'Nguy cơ nhảy thừa Công ăn ca',
    };
    const anomList = (plan && plan.misaAnomalies) || [];
    anomList.forEach((a, idx) => {
      const r = ws4.getRow(4 + idx);
      const vals = [idx + 1, `${pad2(a.day)}/${pad2(month)}/${year}`, a.empCode, a.empName, ANOMALY_VI[a.type] || a.type, a.message];
      vals.forEach((v, cIdx) => {
        const cell = r.getCell(cIdx + 1);
        cell.value = v; cell.font = baseFont; cell.border = thinBorder;
        cell.alignment = { horizontal: [0, 1].includes(cIdx) ? 'center' : 'left', vertical: 'middle', wrapText: true };
      });
    });
    [6, 13, 15, 23, 24, 65].forEach((w, i) => { ws4.getColumn(i + 1).width = w; });

    return await wb.xlsx.writeBuffer();
  }

  return {
    DEFAULT_SHIFT_RULES,
    SHIFT_FAMILIES,
    parseTimeToMinutes,
    minutesToTime,
    parseOtRange,
    splitOtIntoMisaBands,
    computeEffectiveEatCount,
    toOADateInt,
    colToLetter,
    resolveLocation,
    extractKhoanCongAttendance,
    parseMisaTimekeeperBuffer,
    classifyExistingPunches,
    getWorkerShiftFamily,
    buildMisaExportPlan,
    exportMisaTimekeeperXlsx,
    exportMisaShiftXlsx,
    exportMisaTimesheetDetailXlsx,
    exportVlxSummaryWorkbook,
  };
});
