(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(null);
  } else {
    root.KcScan = factory(root);
  }
})(typeof self !== 'undefined' ? self : this, function (root) {
  'use strict';

  // ==================== QUÉT ẢNH SỔ GHI TAY KHOÁN CỐNG ====================
  // Sổ ghi tay của thủ kho có dạng:
  //   Ngày 07-12-2026 / Tổng 16 cái (Nghĩa nghỉ)
  //   D600 - #5 - 3m - 2 cái (KĐÂ)      ("#" là chữ H viết tay, KĐÂ = không đầu âm)
  //   * Lâm . Lực . Lộc . Trung . Nhơn   (tổ làm trong ngày)

  function fold(s) {
    return String(s || '')
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/đ/g, 'd')
      .replace(/Đ/g, 'D')
      .toLowerCase()
      .replace(/\s+/g, ' ')
      .trim();
  }

  function toNum(v) {
    const n = parseFloat(String(v ?? '').replace(',', '.'));
    return Number.isFinite(n) ? n : null;
  }

  function normSpec(spec) {
    const s = String(spec || '').toUpperCase().replace(/[#\s]/g, (c) => (c === '#' ? 'H' : ''));
    if (/^\d+$/.test(s)) return `H${s}`;
    return s || 'H30';
  }

  // Đọc một dòng chữ kiểu "D600 - #5 - 2,78m - 1 cái (KĐÂ)".
  function parseLine(line) {
    const raw = String(line || '').trim();
    // Chữ chép từ Google Lens / Google Docs hay lẫn chữ o với số 0 ("D6oo") và dấu "–".
    const f = fold(raw)
      .replace(/#/g, 'h')
      .replace(/[–—]/g, '-')
      .replace(/\bd\s*([0-9o]{3,4})\b/g, (m0, n) => `d${n.replace(/o/g, '0')}`);
    const m = f.match(/d\s*(\d{3,4})\s*[-–.:\s]*\s*(h\s*\d{1,2}|c|mau)\s*[-–.:\s]*\s*(\d+(?:[.,]\d+)?)\s*m\b\s*[-–.:\s]*\s*(\d+(?:[.,]\d+)?)/);
    if (!m) return null;
    return {
      diam: parseInt(m[1], 10),
      spec: normSpec(m[2]),
      length: toNum(m[3]),
      qty: toNum(m[4]),
      kda: /k\s*d\s*a|khong dau am|\bka\b/.test(f),
      rawText: raw,
    };
  }

  function parseHeader(text) {
    const f = fold(text);
    const out = { date: null, total: null, absent: [], crew: [] };
    const dm = f.match(/ngay\s*(\d{1,2})\s*[-/.]\s*(\d{1,2})\s*[-/.]\s*(\d{2,4})/);
    if (dm) out.date = { d: +dm[1], m: +dm[2], y: +dm[3] < 100 ? 2000 + +dm[3] : +dm[3] };
    const tm = f.match(/tong\s*(\d+)/);
    if (tm) out.total = +tm[1];
    const am = String(text || '').match(/\(([^)]*?)\s+ngh[iỉĩ]\s*\)/i);
    if (am) out.absent = am[1].split(/[,.;+]/).map((x) => x.trim()).filter(Boolean);
    const crewLine = String(text || '').split(/\r?\n/).find((l) => /^\s*[*x×•]/i.test(l) && !/^\s*x?\s*d\s*\d/i.test(fold(l)));
    if (crewLine) out.crew = crewLine.replace(/^\s*[*x×•]\s*/i, '').split(/[,.;+\-]/).map((x) => x.trim()).filter(Boolean);
    return out;
  }

  // Chuyển cả trang chữ (gõ tay hoặc AI trả về dạng chữ) thành dữ liệu.
  function parseText(text) {
    const lines = String(text || '').split(/\r?\n/);
    const items = lines.map(parseLine).filter(Boolean);
    return { ...parseHeader(text), items };
  }

  // Chuẩn hóa JSON AI trả về về cùng dạng với parseText.
  function normalizeAiResult(obj) {
    const o = obj || {};
    const out = { date: null, total: null, absent: [], crew: [], items: [] };
    const dm = String(o.ngay || '').match(/(\d{1,2})\s*[-/.]\s*(\d{1,2})\s*[-/.]\s*(\d{2,4})/);
    if (dm) out.date = { d: +dm[1], m: +dm[2], y: +dm[3] < 100 ? 2000 + +dm[3] : +dm[3] };
    out.total = toNum(o.tong);
    out.absent = (Array.isArray(o.vang) ? o.vang : []).map(String).filter(Boolean);
    out.crew = (Array.isArray(o.to_lam) ? o.to_lam : []).map(String).filter(Boolean);
    (Array.isArray(o.dong) ? o.dong : []).forEach((r) => {
      let it = {
        diam: parseInt(r.duong_kinh, 10),
        spec: normSpec(r.tai),
        length: toNum(r.dai_m),
        qty: toNum(r.so_luong),
        kda: Boolean(r.khong_dau_am),
        rawText: String(r.nguyen_van || ''),
      };
      // Thiếu trường thì thử đọc lại từ nguyên văn.
      if ((!it.diam || !it.length || !it.qty) && it.rawText) {
        const p = parseLine(it.rawText);
        if (p) it = { ...p, kda: it.kda || p.kda };
      }
      if (it.diam && it.length && it.qty) out.items.push(it);
    });
    return out;
  }

  function parseCatalogCode(code) {
    const m = String(code || '').toUpperCase().match(/^D(\d+)-([A-Z0-9]+)-(\d+(?:\.\d+)?)M(.*)$/);
    if (!m) return null;
    return { diam: +m[1], spec: m[2], length: +m[3], kda: /KDA|KA/.test(m[4]) };
  }

  // Tìm mã cống có sẵn trong danh mục; không có thì dựng mã mới đúng quy tắc của app.
  function matchPipe(item, catalog, buildCustomPipe) {
    const list = Array.isArray(catalog) ? catalog : [];
    const hit = list.find((p) => {
      const c = parseCatalogCode(p.code);
      return c && c.diam === item.diam && c.spec === item.spec && Math.abs(c.length - item.length) < 0.001 && c.kda === Boolean(item.kda);
    });
    if (hit) return { ok: true, code: hit.code, name: hit.name, isNew: false };
    if (typeof buildCustomPipe !== 'function') return { ok: false, error: 'Không có hàm dựng mã cống' };
    const built = buildCustomPipe({ diam: item.diam, spec: item.spec, length: item.length, suffix: item.kda ? 'KDA' : '' });
    if (!built.ok) return built;
    return { ok: true, code: built.code, name: built.name, isNew: true };
  }

  // Ghép tên viết tắt ("Lâm", "Lực") với danh sách tổ. Ưu tiên khớp tên gọi có dấu, sau đó tới không dấu.
  function matchWorkers(names, workers) {
    const list = (workers || []).filter((w) => w.active !== false);
    const ids = [];
    const unmatched = [];
    (names || []).forEach((raw) => {
      const n = String(raw || '').trim();
      if (!n) return;
      const lower = n.toLowerCase();
      const fn = fold(n);
      let cands = list.filter((w) => w.name.toLowerCase() === lower || w.name.toLowerCase().endsWith(` ${lower}`));
      if (cands.length !== 1) cands = list.filter((w) => fold(w.name) === fn || fold(w.name).endsWith(` ${fn}`));
      if (cands.length === 1) {
        if (!ids.includes(cands[0].id)) ids.push(cands[0].id);
      } else {
        unmatched.push(n);
      }
    });
    return { ids, unmatched };
  }

  // Ví dụ minh họa định dạng cho AI. Cố ý KHÁC 2 trang sổ mẫu dùng để đo độ chính xác,
  // để kết quả đo không bị "chép đáp án".
  const SAMPLE_1 = {
    ngay: '03/11/2026', tong: 11, vang: ['Lộc'],
    dong: [
      { duong_kinh: 400, tai: 'H10', dai_m: 4, so_luong: 2, khong_dau_am: false, nguyen_van: 'D400 - #10 - 4m - 2 cái' },
      { duong_kinh: 1000, tai: 'H30', dai_m: 3, so_luong: 4, khong_dau_am: false, nguyen_van: 'D1000 - #30 - 3m - 4 cái' },
      { duong_kinh: 600, tai: 'H10', dai_m: 2, so_luong: 5, khong_dau_am: true, nguyen_van: 'D600 - #10 - 2m - 5 cái (KĐÂ)' },
    ],
    to_lam: ['Lâm', 'Lực', 'Nghĩa', 'Trung', 'Nhơn'],
  };

  function buildPrompt(workerNames, extraHint) {
    return `Bạn đọc ảnh chụp sổ ghi tay sản lượng đúc cống của Đội Cống, Nhà máy VLXD Kiểu Việt.
Mỗi trang là một ngày, viết theo mẫu:
- Dòng đầu: "Ngày dd-mm-yyyy".
- Dòng hai: "Tổng N cái", có thể kèm "(Tên nghỉ)" là người vắng.
- Mỗi dòng cống: "D<đường kính> - #<tải> - <dài>m - <số> cái", có thể kèm "(KĐÂ)" = không đầu âm.
  Ký hiệu "#" là chữ H viết tay: "#5" = H5, "#30" = H30, "#10" = H10. Đường kính chỉ có 400, 600, 800, 1000, 1200, 1500.
  Chiều dài có thể lẻ như "2,78m" (dấu phẩy là dấu thập phân). Chú ý phân biệt chữ số 1 và 4, 3 và 8, 6 và 0.
- Dòng cuối bắt đầu bằng "*" hoặc "x": tên gọi của tổ làm trong ngày, cách nhau bằng dấu chấm.
Tổ hiện có: ${workerNames}. Tên trên sổ thường chỉ là tên gọi (Lâm, Lộc, Lực, Trung, Nhơn, Nghĩa).
Lưu ý đặc biệt nét chữ viết tay của anh Tùng: chữ "Lộc" viết nhanh nét mũ "ô" đôi khi lệch sang phải trông rất giống móc râu chữ "ư" của "Lực". Bắt buộc soi kỹ dấu mũ "ô" trên đầu chữ (Lộc) khác với móc râu "ư" bên hông phải (Lực), đồng thời đối chiếu chéo với ghi chú "(... nghỉ)" ở đầu trang (người đã ghi nghỉ tuyệt đối không có trong to_lam).
Kiểm tra lại: tổng số cái của các dòng phải bằng số "Tổng". Nếu không bằng, đọc lại các chữ số.
${extraHint ? `Ghi chú thêm: ${extraHint}\n` : ''}
CHỈ TRẢ VỀ MỘT ĐỐI TƯỢNG JSON, không kèm chữ khác. Ví dụ đúng cho một trang sổ:
${JSON.stringify(SAMPLE_1)}`;
  }

  // Đáp án chuẩn của 2 trang sổ mẫu (đọc bằng mắt, cộng dòng khớp tổng ghi trên sổ).
  const ANSWER_KEY = [
    {
      file: 'so_07_12_2026.png', date: { d: 7, m: 12, y: 2026 }, total: 16, absent: ['Nghĩa'],
      rows: [[600, 'H5', 3, 2, true], [600, 'H30', 2, 3, true], [600, 'H5', 2.78, 1, false], [600, 'H5', 4, 4, false], [800, 'H30', 1, 3, false], [800, 'H5', 4, 3, false]],
      crew: ['Lâm', 'Lực', 'Lộc', 'Trung', 'Nhơn'],
    },
    {
      file: 'so_09_12_2026.png', date: { d: 9, m: 12, y: 2026 }, total: 27, absent: [],
      rows: [[600, 'H5', 3, 4, true], [600, 'H5', 4, 1, false], [600, 'H30', 2, 6, true], [600, 'H30', 3, 2, false], [600, 'H30', 4, 5, false], [800, 'H5', 4, 1, false], [800, 'H30', 1, 6, false], [1200, 'H30', 2, 2, false]],
      crew: ['Lâm', 'Lộc', 'Lực', 'Nghĩa', 'Trung', 'Nhơn'],
    },
  ];

  // Chấm một kết quả đọc (đã chuẩn hóa) theo đáp án: dòng đúng trọn vẹn, từng con số, KĐÂ, tên tổ, ngày, tổng.
  function scoreAgainst(parsed, key) {
    const got = (parsed.items || []).map((i) => [i.diam, i.spec, i.length, i.qty, Boolean(i.kda)]);
    const used = new Set();
    const rowDetail = key.rows.map((er) => {
      let best = -1, bestIdx = -1;
      got.forEach((g, gi) => {
        if (used.has(gi)) return;
        const f = [0, 1, 2, 3].filter((k) => g[k] === er[k]).length;
        if (f > best) { best = f; bestIdx = gi; }
      });
      if (bestIdx >= 0) used.add(bestIdx);
      const g = bestIdx >= 0 ? got[bestIdx] : null;
      return { expect: er, got: g, numbersOk: Math.max(0, best), kdaOk: Boolean(g) && g[4] === er[4] };
    });
    const extraRows = got.length - used.size;
    const crewNorm = (arr) => (arr || []).map((n) => String(n).trim().toLowerCase());
    const gotCrew = crewNorm(parsed.crew);
    const crewOk = crewNorm(key.crew).filter((n) => gotCrew.includes(n)).length;
    return {
      rowsOk: rowDetail.filter((r) => r.numbersOk === 4 && r.kdaOk).length,
      rows: key.rows.length,
      numbersOk: rowDetail.reduce((s, r) => s + r.numbersOk, 0),
      numbers: key.rows.length * 4,
      kdaOk: rowDetail.filter((r) => r.kdaOk).length,
      crewOk,
      crew: key.crew.length,
      crewExtra: gotCrew.filter((n) => !crewNorm(key.crew).includes(n)),
      dateOk: Boolean(parsed.date) && parsed.date.d === key.date.d && parsed.date.m === key.date.m && parsed.date.y === key.date.y,
      totalOk: parsed.total === key.total,
      extraRows,
      rowDetail,
    };
  }

  if (!root) {
    return { fold, parseLine, parseText, normalizeAiResult, matchPipe, matchWorkers, parseCatalogCode, buildPrompt, ANSWER_KEY, scoreAgainst };
  }

  // ---------------- Phần giao diện (chỉ chạy trên trình duyệt) ----------------
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const DIAMS = [400, 600, 800, 1000, 1200, 1500];

  function downscaleImage(dataUrl, maxSide = 1280) {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = Math.round(img.width * scale);
        c.height = Math.round(img.height * scale);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        resolve(c.toDataURL('image/jpeg', 0.82));
      };
      img.onerror = () => resolve(dataUrl);
      img.src = dataUrl;
    });
  }

  let lastModel = '';
  async function callGemini(key, prompt, base64, mime, thinkingMode = 'minimal') {
    const response = await root.GeminiClient.readImageJsonAuto({ key, prompt, base64, mime, expect: 'object', thinkingMode });
    lastModel = response.model;
    return response;
  }

  function openScanModal() {
    const ctx = root.__KhoanCongCtx;
    const Engine = root.KhoanCongEngine;
    const Storage = root.KhoanCongStorage;
    if (!ctx || !Engine || !Storage) return;
    const state = ctx.getState();
    const workers = (state.workers || []).filter((w) => w.active !== false);
    const savedKey = localStorage.getItem('gemini_api_key') || '';

    const bodyHtml = `
      <div class="field" id="kcScanKeyField" style="margin-bottom:8px">
        <label id="kcScanKeyLabel">Gemini API Key (dùng chung với nút quét của Chấm công VLXD)</label>
        <input type="password" id="kcScanKey" class="input input-xs" placeholder="AIzaSy..." value="${esc(savedKey)}" />
      </div>
      <div class="field" style="margin-bottom:8px">
        <label>Chọn ảnh từ Thư viện / Máy (.jpg, .png) hoặc Chụp mới</label>
        <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap">
          <input type="file" id="kcScanFile" accept="image/*" style="max-width:100%" />
          <button type="button" class="btn btn-outline btn-xs" id="kcScanCameraBtn" title="Mở máy ảnh chụp trực tiếp trang sổ">📷 Chụp mới</button>
          <input type="file" id="kcScanCamera" accept="image/*" capture="environment" class="hidden" />
        </div>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:8px">
        <button type="button" class="btn btn-primary btn-sm" id="kcScanRunAi">🤖 AI đọc ảnh</button>
        <button type="button" class="btn btn-outline btn-sm" id="kcScanRunFast" hidden title="Chạy lại bằng chế độ suy nghĩ sâu nếu chữ quá mờ hoặc bị lệch tổng">🎯 Đọc kỹ lại</button>
        <button type="button" class="btn btn-outline btn-sm ${/^(localhost|127\.0\.0\.1)$/.test(location.hostname) ? '' : 'hidden'}" id="kcScanBench" title="Cho AI đọc 2 trang sổ mẫu rồi chấm theo đáp án chuẩn, không lưu gì vào bảng công">🎯 Đo độ chính xác trên 2 trang mẫu</button>
        <button type="button" class="btn btn-outline btn-sm" id="kcScanToggleText">⌨ Dán chữ chép từ Google Lens</button>
      </div>
      <div id="kcScanTextBox" class="hidden" style="margin-bottom:8px">
        <div class="hint" style="margin-bottom:4px">Trên điện thoại: mở Google Lens (hoặc Google Ảnh) → chụp trang sổ → Văn bản → Sao chép tất cả, rồi dán vào ô dưới. Có thể gõ tay theo mẫu.</div>
        <textarea id="kcScanText" class="input" rows="7" placeholder="Ngày 07-12-2026&#10;Tổng 16 cái (Nghĩa nghỉ)&#10;D600 - #5 - 3m - 2 cái (KĐÂ)&#10;D600 - #5 - 2,78m - 1 cái&#10;* Lâm . Lực . Lộc . Trung . Nhơn"></textarea>
        <button type="button" class="btn btn-outline btn-sm" id="kcScanParseText" style="margin-top:6px">Phân tích chữ đã gõ</button>
      </div>
      <div id="kcScanStatus" class="hint" style="margin-bottom:8px"></div>
      <div class="kc-scan-grid">
        <div>
          <img id="kcScanImg" class="hidden" alt="Ảnh trang sổ" title="Bấm vào ảnh để phóng to / thu gọn" />
          <div id="kcScanImgHint" class="hint hidden" style="font-size:11px;text-align:center;margin-top:3px">Chạm vào ảnh để phóng to / thu gọn · Vuốt lên để xem bảng kết quả bên dưới</div>
        </div>
        <div id="kcScanResult"></div>
      </div>
      <button type="button" class="btn btn-success btn-block hidden" id="kcScanApply" style="margin-top:10px">✓ Lưu các mẻ cống này vào ngày đã chọn</button>
    `;

    ctx.openCustomModal('📷 Quét ảnh sổ ghi tay Khoán cống', bodyHtml, () => {
      let imgBase64 = '';
      let result = null;
      let pendingSave = null;
      let serverHasKey = false;
      const keyUI = root.GeminiClient && root.GeminiClient.mountServerKeyUI ? root.GeminiClient.mountServerKeyUI($('kcScanKeyField'), (has) => {
        serverHasKey = has;
        $('kcScanRunFast').hidden = !has;
      }) : null;

      const renderResult = () => {
        if (!result) return;
        const crewSet = new Set(result.crewIds);
        const sum = result.items.reduce((s, it) => s + (Number(it.qty) || 0), 0);
        const totalOk = result.total === null || result.total === sum;
        const dateTxt = result.date ? `${String(result.date.d).padStart(2, '0')}/${String(result.date.m).padStart(2, '0')}/${result.date.y}` : 'không đọc được';
        const monthOk = !result.date || (result.date.m === state.month && result.date.y === state.year);
        $('kcScanResult').innerHTML = `
          <div class="field-row" style="gap:8px;align-items:flex-end">
            <div class="field" style="margin-bottom:6px">
              <label>Ngày trên sổ: <strong>${esc(dateTxt)}</strong> → lưu vào ngày</label>
              <input type="number" id="kcScanDay" class="input input-xs" min="1" max="${state.calc.daysInMonth}" value="${result.day}" style="width:90px" />
            </div>
            <div class="hint" style="margin-bottom:10px">Tháng đang mở: ${state.month}/${state.year}${monthOk ? '' : ' <strong style="color:#b91c1c">⚠ khác tháng trên sổ</strong>'}</div>
          </div>
          <div class="field" style="margin-bottom:6px">
            <label>Tổ làm (bấm để bật/tắt)${result.unmatched.length ? ` · <span style="color:#b91c1c">Chưa khớp: ${esc(result.unmatched.join(', '))}</span>` : ''}${result.absent.length ? ` · Nghỉ: ${esc(result.absent.join(', '))}` : ''}</label>
            ${(() => {
              const lucW = workers.find((w) => /\bLực$/i.test(w.name));
              const locW = workers.find((w) => /\bLộc$/i.test(w.name));
              if (lucW && locW && crewSet.has(lucW.id) !== crewSet.has(locW.id)) {
                const working = crewSet.has(locW.id) ? 'Lộc đi làm · Lực nghỉ' : 'Lực đi làm · Lộc nghỉ';
                return `<div class="tag-warn" style="margin-bottom:6px;display:inline-block">⚠ Kiểm tra kỹ nét chữ anh Tùng (Lộc / Lực): đang nhận <strong>${working}</strong></div>`;
              }
              return '';
            })()}
            <div class="crew-chips">
              ${workers.map((w) => `<button type="button" class="crew-chip ${crewSet.has(w.id) ? 'on' : ''}" data-kc-crew="${esc(w.id)}">${crewSet.has(w.id) ? '✓ ' : ''}${esc(w.name)}</button>`).join('')}
            </div>
          </div>
          <div class="table-wrap">
          <table class="excel-table kc-scan-table" style="font-size:12px">
            <thead><tr><th>Đ.kính</th><th>Tải</th><th>Dài (m)</th><th>SL</th><th>KĐÂ</th><th>Mã cống</th><th>Xóa</th></tr></thead>
            <tbody>
              ${result.items.map((it, i) => `<tr data-kc-row="${i}">
                <td><select class="input input-xs" data-kc-f="diam">${DIAMS.map((d) => `<option value="${d}" ${d === it.diam ? 'selected' : ''}>D${d}</option>`).join('')}</select></td>
                <td><input class="input input-xs" data-kc-f="spec" value="${esc(it.spec)}" style="width:54px" /></td>
                <td><input class="input input-xs" data-kc-f="length" type="number" step="0.01" value="${esc(it.length)}" style="width:66px" /></td>
                <td><input class="input input-xs" data-kc-f="qty" type="number" step="0.5" min="0" value="${esc(it.qty)}" style="width:56px" /></td>
                <td style="text-align:center"><input type="checkbox" data-kc-f="kda" ${it.kda ? 'checked' : ''} /></td>
                <td class="kc-code-cell">${it.match && it.match.ok ? `<code>${esc(it.match.code)}</code>${it.match.isNew ? ' <span class="tag-warn">mã mới</span>' : ''}` : `<span class="tag-err">${esc((it.match && it.match.error) || 'Lỗi')}</span>`}${it.rawText ? `<div class="hint" style="font-size:10.5px;white-space:normal">${esc(it.rawText)}</div>` : ''}</td>
                <td class="kc-del-cell"><button type="button" class="btn btn-danger btn-xs" data-kc-del="${i}" title="Bỏ dòng này khỏi kết quả quét (chưa lưu gì)">✕</button></td>
              </tr>`).join('')}
            </tbody>
          </table>
          </div>
          <button type="button" class="btn btn-outline btn-xs" id="kcScanAddRow" style="margin-top:6px">+ Thêm dòng</button>
          <div class="pipe-preview" style="margin-top:8px">
            Cộng các dòng: <strong>${sum} cái</strong>${result.total !== null ? ` · Sổ ghi tổng: <strong>${result.total} cái</strong> ${totalOk ? '<span class="tag-ok">Khớp</span>' : '<span class="tag-err">Lệch, kiểm tra lại</span>'}` : ''}
          </div>`;
        $('kcScanApply').classList.toggle('hidden', result.items.length === 0);
      };

      const readRowsFromTable = () => {
        if (!result) return;
        document.querySelectorAll('#kcScanResult [data-kc-row]').forEach((tr) => {
          const it = result.items[Number(tr.dataset.kcRow)];
          if (!it) return;
          it.diam = Number(tr.querySelector('[data-kc-f="diam"]').value);
          it.spec = normSpec(tr.querySelector('[data-kc-f="spec"]').value);
          it.length = toNum(tr.querySelector('[data-kc-f="length"]').value);
          it.qty = toNum(tr.querySelector('[data-kc-f="qty"]').value);
          it.kda = tr.querySelector('[data-kc-f="kda"]').checked;
        });
        const dayInp = $('kcScanDay');
        if (dayInp) result.day = Math.max(1, Math.min(state.calc.daysInMonth, Number(dayInp.value) || result.day));
      };

      const rematch = () => {
        const cat = ctx.getState().pipeCatalog || Engine.KNOWN_PIPE_CODES;
        result.items.forEach((it) => {
          it.match = it.length && it.qty ? matchPipe(it, cat, Engine.buildCustomPipe) : { ok: false, error: 'Thiếu dài / số lượng' };
        });
      };

      const loadParsed = (parsed) => {
        const wm = matchWorkers(parsed.crew, workers);
        const curDay = (ctx.getSelectedDay && ctx.getSelectedDay()) || 1;
        result = {
          ...parsed,
          crewIds: wm.ids.length ? wm.ids : workers.map((w) => w.id),
          unmatched: wm.unmatched,
          day: parsed.date && parsed.date.m === state.month && parsed.date.y === state.year ? parsed.date.d : curDay,
        };
        rematch();
        renderResult();
        if (window.innerWidth <= 760 && $('kcScanResult')) {
          setTimeout(() => {
            const resEl = $('kcScanResult');
            if (resEl) resEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
          }, 60);
        }
      };

      if (root.GeminiClient && root.GeminiClient.warmupServer) root.GeminiClient.warmupServer();
      let prepareMs = 0;
      let loadToken = 0;
      const handlePickedImage = async (f) => {
        if (root.GeminiClient && root.GeminiClient.warmupServer) root.GeminiClient.warmupServer();
        imgBase64 = '';
        if (!f) return;
        const myToken = ++loadToken;
        const start = performance.now();
        const url = URL.createObjectURL(f);
        $('kcScanStatus').textContent = 'Đang chuẩn bị ảnh…';
        try {
          const small = await downscaleImage(url);
          if (myToken !== loadToken || !$('kcScanImg')) return;
          imgBase64 = small.split(',')[1] || '';
          if (!imgBase64) throw new Error('Không mở được ảnh.');
          prepareMs = Math.round(performance.now() - start);
          $('kcScanImg').src = small;
          $('kcScanImg').classList.remove('hidden', 'expanded');
          if ($('kcScanImgHint')) $('kcScanImgHint').classList.remove('hidden');
          $('kcScanStatus').textContent = `Đã nạp ảnh "${f.name}". Bấm "AI đọc ảnh".`;
        } catch (err) {
          if (myToken === loadToken && $('kcScanStatus')) $('kcScanStatus').textContent = err.message;
        } finally {
          URL.revokeObjectURL(url);
        }
      };
      $('kcScanFile').addEventListener('change', (ev) => handlePickedImage(ev.target.files?.[0]));
      $('kcScanCameraBtn').addEventListener('click', () => $('kcScanCamera').click());
      $('kcScanCamera').addEventListener('change', (ev) => handlePickedImage(ev.target.files?.[0]));
      $('kcScanImg').addEventListener('click', () => $('kcScanImg').classList.toggle('expanded'));

      $('kcScanToggleText').addEventListener('click', () => $('kcScanTextBox').classList.toggle('hidden'));

      $('kcScanParseText').addEventListener('click', () => {
        const parsed = parseText($('kcScanText').value);
        if (!parsed.items.length) {
          $('kcScanStatus').textContent = '⚠ Không nhận ra dòng cống nào. Mỗi dòng cần dạng "D600 - #5 - 3m - 2 cái".';
          return;
        }
        loadParsed(parsed);
        $('kcScanStatus').textContent = `✓ Đọc được ${parsed.items.length} dòng cống. Kiểm tra lại rồi bấm Lưu.`;
      });

      const scanImage = async (thinkingMode) => {
        const key = $('kcScanKey') ? $('kcScanKey').value.trim() : '';
        if (!key && !serverHasKey) return ctx.toast('Nhập Gemini API Key trước khi quét, hoặc dùng ô gõ chữ.', true);
        if (!imgBase64) return ctx.toast('Chọn ảnh trang sổ trước.', true);
        if (key) localStorage.setItem('gemini_api_key', key);
        $('kcScanRunAi').disabled = true;
        $('kcScanRunFast').disabled = true;
        $('kcScanStatus').textContent = thinkingMode === 'deep' ? '⏳ AI đang đọc kỹ lại chữ viết tay...' : '⏳ AI đang đọc chữ viết tay...';
        const start = performance.now();
        try {
          const { json: ai, timing } = await callGemini(key, buildPrompt(workers.map((w) => w.name).join(', ')), imgBase64, 'image/jpeg', thinkingMode);
          const parsed = normalizeAiResult(ai);
          loadParsed(parsed);
          if (keyUI && !serverHasKey) keyUI.refresh();
          const sum = parsed.items.reduce((s, it) => s + (it.qty || 0), 0);
          const seconds = (ms) => (ms / 1000).toLocaleString('vi-VN', { maximumFractionDigits: 1 });
          const elapsed = seconds(performance.now() - start);
          const gemini = Number.isFinite(timing?.generationMs) ? `, chờ Gemini ${seconds(timing.generationMs)} giây` : '';
          $('kcScanStatus').textContent = `✓ AI đọc được ${parsed.items.length} dòng, ${sum} cái${parsed.total !== null && parsed.total !== sum ? ` (sổ ghi tổng ${parsed.total}, đang lệch)` : ''}. Chuẩn bị ảnh ${seconds(prepareMs)} giây, đọc ảnh ${elapsed} giây${gemini}. Đối chiếu với ảnh trước khi lưu.`;
        } catch (err) {
          $('kcScanStatus').textContent = '❌ Lỗi AI: ' + err.message;
        } finally {
          $('kcScanRunAi').disabled = false;
          $('kcScanRunFast').disabled = false;
        }
      };
      $('kcScanRunAi').addEventListener('click', () => scanImage('minimal'));
      $('kcScanRunFast').addEventListener('click', () => scanImage('deep'));

      $('kcScanBench').addEventListener('click', async () => {
        const key = $('kcScanKey') ? $('kcScanKey').value.trim() : '';
        if (!key && !serverHasKey) return ctx.toast('Dán Gemini API Key vào ô bên trên trước.', true);
        if (key) localStorage.setItem('gemini_api_key', key);
        $('kcScanBench').disabled = true;
        $('kcScanApply').classList.add('hidden');
        result = null;
        const fmtRow = (r) => (r ? `D${r[0]}-${r[1]}-${r[2]}m ×${r[3]}${r[4] ? ' (KĐÂ)' : ''}` : '—');
        const reports = [];
        try {
          for (const k of ANSWER_KEY) {
            $('kcScanStatus').textContent = `⏳ AI đang đọc trang mẫu ${k.file}...`;
            const blob = await (await fetch(`./data/kc_samples/${k.file}`)).blob();
            const dataUrl = await new Promise((res) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result)); fr.readAsDataURL(blob); });
            const small = await downscaleImage(dataUrl);
            const t0 = performance.now();
            const { json: ai } = await callGemini(key, buildPrompt(workers.map((w) => w.name).join(', ')), small.split(',')[1], 'image/jpeg');
            const parsed = normalizeAiResult(ai);
            reports.push({ k, s: scoreAgainst(parsed, k), parsed, ms: Math.round(performance.now() - t0) });
          }
          const sum = (f) => reports.reduce((a, r) => a + r.s[f], 0);
          const pct = (a, b) => `${a}/${b} (${Math.round((a * 100) / b)}%)`;
          $('kcScanStatus').innerHTML = `<strong id="kcBenchSummary">Kết quả AI (${esc(lastModel)}) so với đáp án: dòng cống đúng trọn ${pct(sum('rowsOk'), sum('rows'))} · con số ${pct(sum('numbersOk'), sum('numbers'))} · KĐÂ ${pct(sum('kdaOk'), sum('rows'))} · tên tổ ${pct(sum('crewOk'), sum('crew'))} · ngày ${sum('dateOk')}/2 · tổng ${sum('totalOk')}/2</strong>`;
          $('kcScanResult').innerHTML = reports.map(({ k, s, parsed, ms }) => `
            <h4 style="margin:6px 0">${esc(k.file)} · ${s.rowsOk}/${s.rows} dòng · ${s.numbersOk}/${s.numbers} số · tổ ${s.crewOk}/${s.crew} · ${ms} ms</h4>
            <table class="excel-table kc-scan-table" style="font-size:12px;margin-bottom:8px">
              <thead><tr><th>Đáp án</th><th>AI đọc</th><th></th></tr></thead>
              <tbody>
                ${s.rowDetail.map((r) => `<tr><td>${esc(fmtRow(r.expect))}</td><td>${esc(fmtRow(r.got))}</td><td>${r.numbersOk === 4 && r.kdaOk ? '<span class="tag-ok">Đúng</span>' : '<span class="tag-err">Sai</span>'}</td></tr>`).join('')}
                <tr><td>Ngày ${k.date.d}/${k.date.m}/${k.date.y} · Tổng ${k.total}</td><td>Ngày ${parsed.date ? `${parsed.date.d}/${parsed.date.m}/${parsed.date.y}` : '—'} · Tổng ${parsed.total ?? '—'}</td><td>${s.dateOk && s.totalOk ? '<span class="tag-ok">Đúng</span>' : '<span class="tag-err">Sai</span>'}</td></tr>
                <tr><td>Tổ: ${esc(k.crew.join(', '))}</td><td>Tổ: ${esc((parsed.crew || []).join(', '))}</td><td>${s.crewOk === s.crew && !s.crewExtra.length ? '<span class="tag-ok">Đúng</span>' : '<span class="tag-err">Sai</span>'}</td></tr>
                ${s.extraRows ? `<tr><td colspan="3"><span class="tag-warn">AI đọc thừa ${s.extraRows} dòng</span></td></tr>` : ''}
              </tbody>
            </table>`).join('');
        } catch (err) {
          $('kcScanStatus').textContent = '❌ Lỗi AI: ' + err.message;
        } finally {
          $('kcScanBench').disabled = false;
        }
      });

      $('kcScanResult').addEventListener('click', (e) => {
        const chip = e.target.closest('[data-kc-crew]');
        if (chip) {
          readRowsFromTable();
          const id = chip.dataset.kcCrew;
          result.crewIds = result.crewIds.includes(id) ? result.crewIds.filter((x) => x !== id) : [...result.crewIds, id];
          renderResult();
          return;
        }
        const del = e.target.closest('[data-kc-del]');
        if (del) {
          readRowsFromTable();
          result.items.splice(Number(del.dataset.kcDel), 1);
          renderResult();
          return;
        }
        if (e.target.id === 'kcScanAddRow') {
          readRowsFromTable();
          result.items.push({ diam: 600, spec: 'H30', length: 4, qty: 1, kda: false, rawText: '' });
          rematch();
          renderResult();
        }
      });
      $('kcScanResult').addEventListener('change', (e) => {
        if (e.target.matches('[data-kc-f]')) {
          readRowsFromTable();
          rematch();
          renderResult();
        }
      });

      $('kcScanApply').addEventListener('click', async () => {
        readRowsFromTable();
        rematch();
        const bad = result.items.filter((it) => !it.match || !it.match.ok || !(it.qty > 0));
        if (bad.length) return ctx.toast(`Còn ${bad.length} dòng chưa hợp lệ, sửa trước khi lưu.`, true);
        if (!result.crewIds.length) return ctx.toast('Chưa chọn người nào trong tổ.', true);
        const day = result.day;
        const existing = (ctx.getState().entries || []).filter((en) => Number(en.day) === Number(day)).length;
        const payload = {
          monthKey: ctx.currentMonthKey(),
          day,
          workerIds: [...result.crewIds],
          rows: result.items.map((it) => ({
            code: it.match.code,
            name: it.match.name,
            qty: it.qty,
            note: `Quét sổ${it.rawText ? `: ${it.rawText}` : ''}`,
          })),
        };
        const signature = JSON.stringify(payload);
        if (existing && pendingSave?.signature !== signature && !$('kcScanApply').dataset.confirmed) {
          $('kcScanApply').dataset.confirmed = '1';
          $('kcScanApply').textContent = `⚠ Ngày ${day} đã có ${existing} mẻ. Bấm lần nữa để vẫn thêm`;
          return;
        }
        if (pendingSave?.signature !== signature) {
          pendingSave = { signature, id: `scan_${Date.now()}_${Math.random().toString(36).slice(2)}` };
        }
        $('kcScanApply').disabled = true;
        $('kcScanApply').textContent = `Đang lưu ${payload.rows.length} mẻ cống…`;
        try {
          const next = await Storage.addScannedEntries({
            ...payload, batchId: pendingSave.id, currentState: ctx.getState(),
          });
          ctx.setState(next);
          ctx.closeModal();
          if (ctx.selectDay) ctx.selectDay(day);
          ctx.renderAll();
          ctx.toast(`Đã lưu ${payload.rows.length} mẻ cống (${payload.rows.reduce((s, it) => s + it.qty, 0)} cái) vào ngày ${day}.`);
        } catch (err) {
          ctx.renderAll();
          ctx.toast(`Chưa xác nhận lưu: ${err.message}. Bấm thử lại với cùng dữ liệu.`, true);
          const button = $('kcScanApply');
          if (button) {
            button.disabled = false;
            button.textContent = 'Thử lưu lại các mẻ cống';
          }
        }
      });
    });
  }

  function bind() {
    const btn = document.getElementById('btnKcScan');
    if (btn && !btn.dataset.bound) {
      btn.dataset.bound = '1';
      btn.addEventListener('click', openScanModal);
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind);
  else bind();

  return { fold, parseLine, parseText, normalizeAiResult, matchPipe, matchWorkers, parseCatalogCode, buildPrompt, ANSWER_KEY, scoreAgainst, openScanModal };
});
