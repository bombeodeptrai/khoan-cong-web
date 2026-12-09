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
    otMode: 'combine_after_1630', // 'combine_after_1630' | 'actual_times'
  };

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  function parseTimeToMinutes(str) {
    const s = String(str || '').trim().toLowerCase().replace(/\s+/g, '');
    if (!s) return null;
    const m = s.match(/^(\d{1,2})(?:[:hg](\d{1,2})?)?$/);
    if (!m) return null;
    const h = parseInt(m[1], 10);
    const min = m[2] !== undefined && m[2] !== '' ? parseInt(m[2], 10) : 0;
    if (!Number.isInteger(h) || h < 0 || h > 23 || !Number.isInteger(min) || min < 0 || min > 59) return null;
    return h * 60 + min;
  }

  function minutesToTime(totalMin) {
    if (!Number.isFinite(totalMin)) return '';
    const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(totalMin)));
    return `${pad2(Math.floor(clamped / 60))}:${pad2(clamped % 60)}`;
  }

  function parseOtRange(str) {
    const s = String(str || '').trim();
    if (!s) return { ok: true, empty: true, startMin: null, endMin: null, durationMin: 0, label: '' };
    const parts = s.split(/[-–~]/).map((x) => x.trim()).filter(Boolean);
    if (parts.length !== 2) return { ok: false, error: `Sai định dạng giờ tăng ca "${s}" (vd: 05:30-07:00)` };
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

  function resolveLocation(rec, vlxSettings, misaLocationsList) {
    const explicit = String((rec && rec.misaLocation) || '').trim();
    if (explicit) {
      return { resolved: explicit, status: 'ok', source: 'explicit' };
    }
    const raw = String((rec && rec.workText) || '').trim();
    if (!raw) {
      return { resolved: '', status: 'blank', source: 'blank' };
    }
    const nRaw = normText(raw);
    const g = typeof window !== 'undefined' ? window : globalThis;
    const locs = misaLocationsList || (g.VlxMasterData && g.VlxMasterData.misaLocations) || [];
    const exactLoc = locs.find((l) => normText(l) === nRaw);
    if (exactLoc) {
      return { resolved: exactLoc, status: 'ok', source: 'exact_location' };
    }
    const aliases = (vlxSettings && vlxSettings.aliases) || [];
    const matchedAlias = aliases.find((a) => normText(a.alias) === nRaw);
    if (matchedAlias) {
      if (String(matchedAlias.misaLocation || '').trim()) {
        return { resolved: matchedAlias.misaLocation.trim(), status: 'alias_ok', source: 'alias', alias: matchedAlias.alias };
      }
      return { resolved: '', status: 'needs_mapping', source: 'alias_empty', raw, alias: matchedAlias.alias };
    }
    return { resolved: '', status: 'unmapped', source: 'raw_unknown', raw };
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
    // Also map dynamic workers from KhoanCong state if present in global scope via optional argument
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

    // Sort punches per day ascending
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
    // Matches MISA 08/12/2026 rules: AM in 04:01-11:29, AM out 10:00-12:00, PM in 12:01-13:30, PM out 14:00-23:59
    const list = (punches || []).slice().sort((a, b) => a.min - b.min);
    const hasAmIn = list.some((p) => p.min >= 241 && p.min <= 689);
    const hasAmOut = list.some((p) => p.min >= 600 && p.min <= 720 && (!hasAmIn || p.min > list[0].min));
    const hasPmIn = list.some((p) => p.min >= 721 && p.min <= 810);
    const hasPmOut = list.some((p) => p.min >= 840);
    const locations = [...new Set(list.map((p) => p.location).filter(Boolean))];
    return { count: list.length, hasAmIn, hasAmOut, hasPmIn, hasPmOut, locations, list };
  }

  function buildMisaExportPlan({ year, month, vlxSettings, vlxAttendance, vlxMisaCache, mode = 'smart_merge', selectedDays = null, selectedTeams = null, allowUnmappedBlank = false }) {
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

    const punchRows = [];
    const shiftChanges = []; // { empCode, empName, day, location }
    const warnings = [];
    const otSummaryRows = [];
    const locationConflicts = [];
    const processedStats = { workersUsed: new Set(), daysUsed: new Set(), totalPunches: 0, skippedExisting: 0, unmappedCount: 0 };

    for (let d = 1; d <= daysInMonth; d++) {
      if (dayFilter && !dayFilter.has(d)) continue;
      const dayAtt = (vlxAttendance && vlxAttendance[String(d)]) || {};
      for (const w of workers) {
        if (teamFilter && !teamFilter.has(w.team)) continue;
        const rec = dayAtt[w.empCode];
        if (!rec || !rec.status || rec.status === '0') continue;

        const existingList = (misaMap[w.empCode] && misaMap[w.empCode][String(d)]) || [];
        const existingInfo = classifyExistingPunches(existingList);
        if (mode === 'missing_only' && existingInfo.count > 0) {
          processedStats.skippedExisting++;
          continue;
        }

        const otM = parseOtRange(rec.otMorning);
        const otN = parseOtRange(rec.otNoon);
        const otA = parseOtRange(rec.otAfternoon);
        if (!otM.ok || !otN.ok || !otA.ok) {
          warnings.push({ day: d, empCode: w.empCode, empName: w.name, type: 'invalid_ot', message: [otM.error, otN.error, otA.error].filter(Boolean).join('; ') });
          continue;
        }

        const locRes = resolveLocation(rec, vlxSettings);
        let targetLoc = locRes.resolved;
        if (locRes.status === 'needs_mapping' || locRes.status === 'unmapped') {
          processedStats.unmappedCount++;
          if (!allowUnmappedBlank) {
            warnings.push({
              day: d, empCode: w.empCode, empName: w.name, type: 'unmapped_location',
              raw: locRes.raw,
              message: `Mã/công trình "${locRes.raw}" chưa map sang tên chuẩn MISA.`,
            });
            continue;
          }
          targetLoc = '';
        }

        let targetTimes = [];
        const totalOtMin = otM.durationMin + otN.durationMin + otA.durationMin;

        if (rec.status === 'AT') {
          const cIn = parseTimeToMinutes(rec.customIn);
          const cOut = parseTimeToMinutes(rec.customOut);
          if (cIn === null && cOut === null) {
            warnings.push({ day: d, empCode: w.empCode, empName: w.name, type: 'at_missing_time', message: 'Ký hiệu "AT" chưa nhập giờ vào/ra cụ thể.' });
            continue;
          }
          if (cIn !== null) targetTimes.push({ slot: 'customIn', min: cIn });
          if (cOut !== null) targetTimes.push({ slot: 'customOut', min: cOut });
        } else {
          const wantAm = rec.status === 'X' || rec.status === 'S';
          const wantPm = rec.status === 'X' || rec.status === 'C';

          if (rules.otMode === 'combine_after_1630') {
            if (wantAm) {
              targetTimes.push({ slot: 'amIn', min: amInMin });
              targetTimes.push({ slot: 'amOut', min: amOutMin });
            }
            if (wantPm) {
              targetTimes.push({ slot: 'pmIn', min: pmInMin });
              targetTimes.push({ slot: 'pmOut', min: Math.min(23 * 60 + 59, pmOutMin + totalOtMin) });
            } else if (wantAm && totalOtMin > 0) {
              // Morning-only with OT -> still keep morning out + note
              warnings.push({ day: d, empCode: w.empCode, empName: w.name, type: 'am_only_ot', message: `Chỉ làm ca sáng nhưng có ${totalOtMin}p tăng ca (cần kiểm tra thêm ca chiều hoặc nhập tay OT).` });
            }
          } else {
            // actual_times
            if (wantAm) {
              targetTimes.push({ slot: 'amIn', min: !otM.empty ? otM.startMin : amInMin });
              targetTimes.push({ slot: 'amOut', min: amOutMin });
            }
            if (wantPm) {
              targetTimes.push({ slot: 'pmIn', min: pmInMin });
              targetTimes.push({ slot: 'pmOut', min: !otA.empty ? otA.endMin : pmOutMin });
            }
          }
        }

        if (totalOtMin > 0) {
          otSummaryRows.push({
            day: d,
            empCode: w.empCode,
            empName: w.name,
            teamLabel: w.teamLabel,
            status: rec.status,
            otMorning: otM.label,
            otNoon: otN.label,
            otAfternoon: otA.label,
            totalOtHours: Math.round((totalOtMin / 60) * 100) / 100,
            workText: rec.workText || '',
            misaLocation: targetLoc,
          });
        }

        // Smart merge filtering against MISA existing punches
        let emitTimes = targetTimes;
        if (mode === 'smart_merge' && existingInfo.count > 0) {
          emitTimes = targetTimes.filter((t) => {
            if (t.slot === 'amIn') return !existingInfo.hasAmIn;
            if (t.slot === 'amOut') return !existingInfo.hasAmOut;
            if (t.slot === 'pmIn') return !existingInfo.hasPmIn;
            if (t.slot === 'pmOut') {
              if (!existingInfo.hasPmOut) return true;
              const maxMisaPmOut = Math.max(...existingInfo.list.filter((p) => p.min >= 840).map((p) => p.min));
              return t.min > maxMisaPmOut + 5; // Emit extended OT punch if paper OT > MISA punch
            }
            return true;
          });
          if (targetLoc && existingInfo.locations.some((el) => el !== targetLoc)) {
            locationConflicts.push({
              day: d,
              empCode: w.empCode,
              empName: w.name,
              misaLocations: existingInfo.locations,
              targetLocation: targetLoc,
            });
          }
        }

        // Check hard-locked shift location on MISA
        const defShiftLoc = String(w.defaultShiftLoc || '').trim();
        if (defShiftLoc && targetLoc !== defShiftLoc) {
          shiftChanges.push({
            empCode: w.empCode,
            empName: w.name,
            day: d,
            location: targetLoc, // empty string clears lock, non-empty updates [Location]
          });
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
            location: targetLoc,
          });
          processedStats.totalPunches++;
        }
        if (emitTimes.length > 0) {
          processedStats.workersUsed.add(w.empCode);
          processedStats.daysUsed.add(d);
        }
      }
    }

    return {
      year,
      month,
      mode,
      otMode: rules.otMode,
      punchRows,
      shiftChanges,
      warnings,
      otSummaryRows,
      locationConflicts,
      stats: {
        workersCount: processedStats.workersUsed.size,
        daysCount: processedStats.daysUsed.size,
        totalPunches: processedStats.totalPunches,
        shiftChangeCount: shiftChanges.length,
        skippedExisting: processedStats.skippedExisting,
        unmappedCount: processedStats.unmappedCount,
      },
    };
  }

  async function exportMisaTimekeeperXlsx(templateBuffer, punchRows) {
    if (!JSZip) throw new Error('Thiếu thư viện JSZip.');
    const zip = await JSZip.loadAsync(templateBuffer);
    const ssRaw = await zip.file('xl/sharedStrings.xml').async('string');
    const shRaw = await zip.file('xl/worksheets/sheet1.xml').async('string');

    // Parse existing sharedStrings items preserving exact original XML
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

    // Build rows 5..N using exact template styles (A:5, B:5, C:8, D:9, E:10, F:7)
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

    // Update sharedStrings.xml
    let newSs = ssRaw.replace('</sst>', extraSiXml.join('') + '</sst>');
    newSs = newSs.replace(/uniqueCount="\d+"/, `uniqueCount="${nextIdx}"`);
    newSs = newSs.replace(/count="\d+"/, `count="${nextIdx + 100}"`);

    // Keep rows 2 and 4 from template, replace everything after row 4 inside <sheetData>...</sheetData>
    const sdStart = shRaw.indexOf('<sheetData>');
    const sdEnd = shRaw.indexOf('</sheetData>');
    if (sdStart < 0 || sdEnd < 0) throw new Error('Template sheet1.xml thiếu <sheetData>.');
    const sdInner = shRaw.slice(sdStart + '<sheetData>'.length, sdEnd);
    const row4End = sdInner.indexOf('</row>', sdInner.indexOf('r="4"'));
    const headerRows = sdInner.slice(0, row4End + '</row>'.length);
    let newSh = shRaw.slice(0, sdStart + '<sheetData>'.length) + headerRows + rowsXml.join('') + shRaw.slice(sdEnd);
    newSh = newSh.replace(/<dimension ref="[^"]+" \/>/, `<dimension ref="A2:F${lastRow}" />`);
    newSh = newSh.replace(/\sspans="1:(?:3\d|2\d|1[7-9])"/g, '');

    zip.file('xl/sharedStrings.xml', newSs);
    zip.file('xl/worksheets/sheet1.xml', newSh);
    return await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
  }

  async function exportMisaShiftXlsx(templateBuffer, { year, month, shiftChanges }) {
    if (!JSZip) throw new Error('Thiếu thư viện JSZip.');
    const zip = await JSZip.loadAsync(templateBuffer);
    const ssRaw = await zip.file('xl/sharedStrings.xml').async('string');
    const shRaw = await zip.file('xl/worksheets/sheet1.xml').async('string');

    const siRegex = /<si>[\s\S]*?<\/si>/g;
    const origMatches = ssRaw.match(siRegex) || [];
    let nextIdx = origMatches.length;
    const ssMap = new Map();
    const extraSiXml = [];
    function addSS(txt) {
      const s = String(txt ?? '');
      if (ssMap.has(s)) return ssMap.get(s);
      const idx = nextIdx++;
      ssMap.set(s, idx);
      extraSiXml.push(`<si><t>${xmlEscape(s)}</t></si>`);
      return idx;
    }

    const days = [...new Set((shiftChanges || []).map((x) => Number(x.day)))].sort((a, b) => a - b);
    const empMap = new Map();
    for (const sc of (shiftChanges || [])) {
      if (!empMap.has(sc.empCode)) empMap.set(sc.empCode, { empCode: sc.empCode, empName: sc.empName, byDay: new Map() });
      empMap.get(sc.empCode).byDay.set(Number(sc.day), sc.location);
    }

    const totalCols = 2 + days.length;
    const lastColLetter = colToLetter(Math.max(3, totalCols));

    // Row 4 headers: A4(s="6", v="2"), B4(s="6", v="3"), C4.. = DD/MM/YYYY
    let row4Cells = `<c r="A4" s="6" t="s"><v>2</v></c><c r="B4" s="6" t="s"><v>3</v></c>`;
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
          const loc = emp.byDay.get(d);
          const shiftText = loc ? `Congnhat_sang[${loc}]; Congnhat_chieu[${loc}]` : `Congnhat_sang; Congnhat_chieu`;
          cells += `<c r="${colLet}${rowNum}" s="1" t="s"><v>${addSS(shiftText)}</v></c>`;
        }
      });
      dataRowsXml.push(`<row r="${rowNum}" ht="15.75">${cells}</row>`);
      rowNum++;
    }
    const lastRow = Math.max(5, rowNum - 1);

    let newSs = ssRaw.replace('</sst>', extraSiXml.join('') + '</sst>');
    newSs = newSs.replace(/uniqueCount="\d+"/, `uniqueCount="${nextIdx}"`);
    newSs = newSs.replace(/count="\d+"/, `count="${nextIdx + 20}"`);

    const sdStart = shRaw.indexOf('<sheetData>');
    const sdEnd = shRaw.indexOf('</sheetData>');
    const sdInner = shRaw.slice(sdStart + '<sheetData>'.length, sdEnd);
    const row3End = sdInner.indexOf('<row r="4"');
    const prefixRows = sdInner.slice(0, row3End);
    let newSh = shRaw.slice(0, sdStart + '<sheetData>'.length) + prefixRows + row4Xml + dataRowsXml.join('') + shRaw.slice(sdEnd);
    newSh = newSh.replace(/<dimension ref="[^"]+" \/>/, `<dimension ref="A1:${lastColLetter}${lastRow}" />`);
    newSh = newSh.replace(/\sspans="1:(?:3\d|2\d|1[7-9])"/g, '');

    zip.file('xl/sharedStrings.xml', newSs);
    zip.file('xl/worksheets/sheet1.xml', newSh);
    return await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
  }

  async function exportVlxSummaryWorkbook({ year, month, vlxSettings, vlxAttendance, plan }) {
    if (!ExcelJS) throw new Error('Thiếu thư viện ExcelJS.');
    const wb = new ExcelJS.Workbook();
    const daysInMonth = new Date(year, month, 0).getDate();
    const workers = ((vlxSettings && vlxSettings.workers) || []).filter((w) => w.active !== false);

    // Sheet 1: Tong hop cham cong VLXD (Times New Roman 11, white background, black thin border)
    const ws1 = wb.addWorksheet('Bang_Cham_Cong_VLXD');
    const thinBorder = {
      top: { style: 'thin', color: { argb: 'FF000000' } },
      left: { style: 'thin', color: { argb: 'FF000000' } },
      bottom: { style: 'thin', color: { argb: 'FF000000' } },
      right: { style: 'thin', color: { argb: 'FF000000' } },
    };
    const baseFont = { name: 'Times New Roman', size: 11, color: { argb: 'FF000000' } };
    const boldFont = { name: 'Times New Roman', size: 11, bold: true, color: { argb: 'FF000000' } };

    ws1.getCell('A1').value = `BẢNG CHẤM CÔNG NHÀ MÁY VLXD KIỂU VIỆT - THÁNG ${pad2(month)}/${year}`;
    ws1.getCell('A1').font = { name: 'Times New Roman', size: 13, bold: true, color: { argb: 'FF000000' } };

    const headers = ['STT', 'Mã NV', 'Họ và tên', 'Tổ / Đội'];
    for (let d = 1; d <= daysInMonth; d++) headers.push(String(d));
    headers.push('Tổng công', 'Tổng giờ OT');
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
      let totalOtMin = 0;
      for (let d = 1; d <= daysInMonth; d++) {
        const rec = (vlxAttendance && vlxAttendance[String(d)] && vlxAttendance[String(d)][w.empCode]) || null;
        const st = rec ? rec.status : '';
        r.getCell(4 + d).value = st || '';
        if (st === 'X') totalCong += 1;
        else if (st === 'S' || st === 'C') totalCong += 0.5;
        if (rec) {
          totalOtMin += (parseOtRange(rec.otMorning).durationMin || 0) + (parseOtRange(rec.otNoon).durationMin || 0) + (parseOtRange(rec.otAfternoon).durationMin || 0);
        }
      }
      r.getCell(4 + daysInMonth + 1).value = totalCong;
      r.getCell(4 + daysInMonth + 2).value = Math.round((totalOtMin / 60) * 100) / 100;
      for (let c = 1; c <= 4 + daysInMonth + 2; c++) {
        const cell = r.getCell(c);
        cell.font = baseFont;
        cell.border = thinBorder;
        cell.alignment = { horizontal: (c === 3 || c === 4) ? 'left' : 'center', vertical: 'middle' };
      }
    });
    ws1.getColumn(1).width = 5;
    ws1.getColumn(2).width = 14;
    ws1.getColumn(3).width = 22;
    ws1.getColumn(4).width = 20;
    for (let d = 1; d <= daysInMonth; d++) ws1.getColumn(4 + d).width = 4.5;
    ws1.getColumn(4 + daysInMonth + 1).width = 11;
    ws1.getColumn(4 + daysInMonth + 2).width = 12;

    // Sheet 2: Chi tiet tang ca & cong trinh
    const ws2 = wb.addWorksheet('Chi_Tiet_Tang_Ca_Dia_Diem');
    ws2.getCell('A1').value = `CHI TIẾT TĂNG CA & ĐỊA ĐIỂM LÀM VIỆC THÁNG ${pad2(month)}/${year}`;
    ws2.getCell('A1').font = { name: 'Times New Roman', size: 13, bold: true, color: { argb: 'FF000000' } };
    const h2 = ['Ngày', 'Mã NV', 'Họ và tên', 'Tổ / Đội', 'Công', 'OT Sáng', 'OT Trưa', 'OT Chiều', 'Tổng giờ OT', 'Ghi chú giấy', 'Địa điểm MISA'];
    h2.forEach((t, i) => {
      const c = ws2.getRow(3).getCell(i + 1);
      c.value = t; c.font = boldFont; c.border = thinBorder;
      c.alignment = { horizontal: 'center', vertical: 'middle' };
    });
    const otList = (plan && plan.otSummaryRows) || [];
    otList.forEach((item, i) => {
      const r = ws2.getRow(4 + i);
      const vals = [
        `${pad2(item.day)}/${pad2(month)}/${year}`,
        item.empCode, item.empName, item.teamLabel, item.status,
        item.otMorning, item.otNoon, item.otAfternoon, item.totalOtHours,
        item.workText, item.misaLocation,
      ];
      vals.forEach((v, cIdx) => {
        const cell = r.getCell(cIdx + 1);
        cell.value = v; cell.font = baseFont; cell.border = thinBorder;
        cell.alignment = { horizontal: (cIdx === 2 || cIdx === 3 || cIdx === 9 || cIdx === 10) ? 'left' : 'center', vertical: 'middle' };
      });
    });
    [12, 13, 22, 18, 7, 13, 13, 13, 12, 22, 30].forEach((w, i) => { ws2.getColumn(i + 1).width = w; });

    return await wb.xlsx.writeBuffer();
  }

  return {
    DEFAULT_SHIFT_RULES,
    parseTimeToMinutes,
    minutesToTime,
    parseOtRange,
    toOADateInt,
    colToLetter,
    resolveLocation,
    extractKhoanCongAttendance,
    parseMisaTimekeeperBuffer,
    classifyExistingPunches,
    buildMisaExportPlan,
    exportMisaTimekeeperXlsx,
    exportMisaShiftXlsx,
    exportVlxSummaryWorkbook,
  };
});
