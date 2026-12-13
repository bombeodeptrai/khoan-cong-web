(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.GeminiClient = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // Gọi Gemini đọc ảnh. Không cố định tên model: hỏi Google danh sách model mà key này dùng được
  // (ListModels), chọn bản Flash mới nhất, để khi Google ngừng một model cũ app không bị hỏng.
  const API = 'https://generativelanguage.googleapis.com/v1beta';
  const CACHE_KEY = 'gemini_model_cache_v1';
  const FALLBACK = ['gemini-flash-latest', 'gemini-2.5-flash'];

  function versionOf(name) {
    const m = String(name).match(/gemini-(\d+(?:\.\d+)?)/);
    return m ? parseFloat(m[1]) : 0;
  }

  // Xếp hạng: Flash bản ổn định (không preview/exp/lite/tts/image) và số phiên bản cao nhất lên đầu.
  function rankModels(models) {
    return models
      .filter((m) => (m.supportedGenerationMethods || []).includes('generateContent'))
      .map((m) => String(m.name || '').replace(/^models\//, ''))
      .filter((n) => /flash/i.test(n) && !/(lite|tts|image|audio|live|embedding|thinking|8b)/i.test(n))
      .map((n) => ({ n, stable: !/(preview|exp|-\d{2}-\d{2}|-\d{3,})/i.test(n), latest: /latest/i.test(n), v: versionOf(n) }))
      .sort((a, b) => (b.stable - a.stable) || (b.v - a.v) || (a.latest - b.latest))
      .map((x) => x.n);
  }

  async function listCandidates(key) {
    try {
      const cached = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null');
      if (cached && Date.now() - cached.at < 24 * 3600 * 1000 && cached.models && cached.models.length) return cached.models;
    } catch (_) {}
    let models = [];
    try {
      let pageToken = '';
      for (let i = 0; i < 5; i++) {
        const r = await fetch(`${API}/models?pageSize=200${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''}&key=${encodeURIComponent(key)}`);
        if (!r.ok) break;
        const d = await r.json();
        models = models.concat(d.models || []);
        if (!d.nextPageToken) break;
        pageToken = d.nextPageToken;
      }
    } catch (_) {}
    const ranked = rankModels(models).slice(0, 4);
    const list = [...new Set([...ranked, ...FALLBACK])];
    if (ranked.length) {
      try { localStorage.setItem(CACHE_KEY, JSON.stringify({ at: Date.now(), models: list })); } catch (_) {}
    }
    return list;
  }

  function extractJson(txt, open, close) {
    const s = txt.indexOf(open);
    const e = txt.lastIndexOf(close);
    return JSON.parse(s !== -1 && e > s ? txt.slice(s, e + 1) : txt);
  }

  // expect: 'object' hoặc 'array'
  async function readImageJson({ key, prompt, base64, mime, expect = 'object' }) {
    const candidates = await listCandidates(key);
    const errors = [];
    for (const model of candidates) {
      try {
        const resp = await fetch(`${API}/models/${model}:generateContent?key=${encodeURIComponent(key)}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }, { inlineData: { mimeType: mime, data: base64 } }] }],
            generationConfig: { temperature: 0, responseMimeType: 'application/json' },
          }),
        });
        if (!resp.ok) {
          const errObj = await resp.json().catch(() => ({}));
          const msg = (errObj.error && errObj.error.message) || `HTTP ${resp.status}`;
          // Key sai / hết hạn mức thì đổi model cũng vô ích: báo ngay.
          if (resp.status === 400 && /api key/i.test(msg)) throw Object.assign(new Error(msg), { fatal: true });
          if (resp.status === 429) throw Object.assign(new Error(`Hết hạn mức miễn phí tạm thời: ${msg}`), { fatal: true });
          throw new Error(msg);
        }
        const data = await resp.json();
        const parts = (data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts) || [];
        const txt = parts.map((p) => p.text || '').join('') || (expect === 'array' ? '[]' : '{}');
        const json = expect === 'array' ? extractJson(txt, '[', ']') : extractJson(txt, '{', '}');
        return { json, model };
      } catch (err) {
        if (err.fatal) throw err;
        errors.push(`${model}: ${err.message}`);
        if (/no longer available|not found|not supported/i.test(err.message)) {
          try { localStorage.removeItem(CACHE_KEY); } catch (_) {}
        }
      }
    }
    throw new Error(`Không gọi được model Gemini nào. ${errors.join(' | ')}`);
  }

  // ---- Gọi qua máy chủ Google Apps Script (key lưu trên máy chủ, người dùng không phải nhập) ----
  async function serverCall(apiUrl, body) {
    const r = await fetch(apiUrl, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body) });
    return r.json();
  }

  const STATUS_CACHE_KEY = 'gemini_server_status_v1';
  let statusCache = null;
  // { supported: máy chủ đã có bản hỗ trợ Gemini, hasKey: máy chủ đã lưu key }
  async function serverStatus(apiUrl, force) {
    if (!apiUrl) return { supported: false, hasKey: false };
    if (!force && statusCache && statusCache.apiUrl === apiUrl) return statusCache.st;
    if (!force) {
      try {
        const stored = JSON.parse(localStorage.getItem(STATUS_CACHE_KEY) || 'null');
        if (stored && stored.apiUrl === apiUrl && Date.now() - stored.at < 30 * 60 * 1000 && stored.st) {
          statusCache = { apiUrl, st: stored.st };
          return stored.st;
        }
      } catch (_) {}
    }
    let st = { supported: false, hasKey: false };
    try {
      const d = await serverCall(apiUrl, { action: 'geminiStatus' });
      if (d && d.ok) st = { supported: true, hasKey: Boolean(d.hasKey) };
    } catch (_) {}
    statusCache = { apiUrl, st };
    if (st.supported) {
      try { localStorage.setItem(STATUS_CACHE_KEY, JSON.stringify({ apiUrl, st, at: Date.now() })); } catch (_) {}
    }
    return st;
  }

  function warmupServer(apiUrl) {
    const url = apiUrl === undefined ? currentApiUrl() : apiUrl;
    if (!url) return;
    try { fetch(`${url}${url.includes('?') ? '&' : '?'}action=ping`, { method: 'GET' }).catch(() => {}); } catch (_) {}
  }

  function currentApiUrl() {
    const S = (typeof self !== 'undefined' && self.KhoanCongStorage) || null;
    try { return S && S.getApiUrl ? S.getApiUrl() : ''; } catch (_) { return ''; }
  }

  // Ưu tiên máy chủ; chỉ dùng key trên máy khi chạy cục bộ hoặc máy chủ chưa cập nhật.
  async function readImageJsonAuto({ key: rawKey, prompt, base64, mime, expect = 'object', apiUrl, pipeScanFast = true, thinkingMode }) {
    // Key dán từ trang Google hay dính dấu cách, xuống dòng hoặc dấu ngoặc kép.
    const key = String(rawKey || '').replace(/\s+/g, '').replace(/^["'“”]+|["'“”]+$/g, '');
    const url = apiUrl === undefined ? currentApiUrl() : apiUrl;
    const mode = thinkingMode || (pipeScanFast === false ? 'deep' : 'minimal');
    const st = await serverStatus(url);
    if (st.supported) {
      if (!st.hasKey) {
        if (!key) throw new Error('Máy chủ chưa có key Gemini. Nhập key một lần, app sẽ lưu lên máy chủ cho mọi máy.');
        const s = await serverCall(url, { action: 'setGeminiKey', key });
        if (!s.ok) throw new Error(s.error || 'Không lưu được key lên máy chủ.');
        statusCache = { apiUrl: url, st: { supported: true, hasKey: true } };
        try { localStorage.setItem(STATUS_CACHE_KEY, JSON.stringify({ apiUrl: url, st: statusCache.st, at: Date.now() })); } catch (_) {}
      }
      const requestStart = performance.now();
      const d = await serverCall(url, { action: 'geminiProxy', prompt, base64, mime, pipeScanFast: mode !== 'deep', thinkingMode: mode });
      const requestMs = Math.round(performance.now() - requestStart);
      if (!d.ok) {
        if (d.needKey) {
          statusCache = null;
          try { localStorage.removeItem(STATUS_CACHE_KEY); } catch (_) {}
        }
        throw new Error(d.error || 'Máy chủ không đọc được ảnh.');
      }
      const txt = d.text || (expect === 'array' ? '[]' : '{}');
      const json = expect === 'array' ? extractJson(txt, '[', ']') : extractJson(txt, '{', '}');
      return { json, model: `${d.model} · qua máy chủ`, timing: { ...d.timing, requestMs } };
    }
    if (!key) throw new Error('Chưa có key Gemini.');
    return readImageJson({ key, prompt, base64, mime, expect });
  }

  function cleanKey(k) {
    return String(k || '').replace(/\s+/g, '').replace(/^["'“”]+|["'“”]+$/g, '');
  }

  // Đổi key trên máy chủ: phải gửi đúng key cũ, máy chủ thử key mới với Google rồi mới lưu.
  async function changeServerKey(currentKey, newKey, apiUrl) {
    const url = apiUrl === undefined ? currentApiUrl() : apiUrl;
    const cur = cleanKey(currentKey);
    const key = cleanKey(newKey);
    if (!cur) throw new Error('Nhập key cũ.');
    if (!key) throw new Error('Nhập key mới.');
    const d = await serverCall(url, { action: 'setGeminiKey', key, currentKey: cur });
    if (!d || !d.ok) {
      const msg = String((d && d.error) || '');
      throw new Error(/đã có key/i.test(msg) ? 'Key cũ không đúng.' : (msg || 'Không đổi được key.'));
    }
    statusCache = { apiUrl: url, st: { supported: true, hasKey: true } };
    return true;
  }

  // Ô key trong cửa sổ quét: máy chủ đã có key thì ẩn ô, chỉ hiện "✓ Đã có key" + nút "Đổi key".
  // field: thẻ bao ô nhập key; onHas(true) báo cho cửa sổ biết không cần key trên máy.
  function mountServerKeyUI(field, onHas) {
    if (!field || typeof document === 'undefined') return;
    const label = field.querySelector('label');
    const url = currentApiUrl();
    const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const showSaved = () => {
      if (typeof onHas === 'function') onHas(true);
      try { localStorage.removeItem('gemini_api_key'); } catch (_) {}
      field.innerHTML = '<label>Đọc ảnh bằng AI</label>'
        + '<div class="hint" style="padding-top:6px;display:flex;gap:8px;align-items:center;flex-wrap:wrap">'
        + '<span>✓ Đã có key Gemini</span>'
        + '<button type="button" class="btn btn-outline btn-sm" data-gk="change" style="padding:2px 8px">Đổi key</button></div>';
      field.querySelector('[data-gk="change"]').onclick = showChange;
    };
    const showChange = () => {
      field.innerHTML = '<label>Đổi key Gemini</label>'
        + '<input type="password" class="input input-xs" data-gk="old" placeholder="Key cũ" autocomplete="off" style="margin-bottom:4px" />'
        + '<input type="password" class="input input-xs" data-gk="new" placeholder="Key mới" autocomplete="off" style="margin-bottom:4px" />'
        + '<div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap">'
        + '<button type="button" class="btn btn-primary btn-sm" data-gk="save">Lưu key mới</button>'
        + '<button type="button" class="btn btn-outline btn-sm" data-gk="cancel">Huỷ</button>'
        + '<span class="hint" data-gk="msg"></span></div>';
      const q = (n) => field.querySelector(`[data-gk="${n}"]`);
      q('cancel').onclick = showSaved;
      q('save').onclick = async () => {
        const btn = q('save');
        btn.disabled = true;
        q('msg').textContent = 'Đang kiểm tra key mới với Google...';
        try {
          await changeServerKey(q('old').value, q('new').value, url);
          showSaved();
          const ok = document.createElement('span');
          ok.textContent = ' · đã đổi key';
          ok.style.color = 'var(--kv-green, #15803d)';
          const h = field.querySelector('.hint');
          if (h) h.appendChild(ok);
        } catch (err) {
          q('msg').innerHTML = `<span style="color:#b91c1c">${esc(err.message)}</span>`;
          btn.disabled = false;
        }
      };
    };
    // Máy chủ trả lời mất vài giây: chưa biết thì chưa hiện ô key, để khỏi nháy ô nhập rồi mất.
    const original = field.innerHTML;
    if (url) field.innerHTML = '<label>Đọc ảnh bằng AI</label><div class="hint" style="padding-top:6px">Đang kiểm tra key trên máy chủ...</div>';
    serverStatus(url).then((st) => {
      if (!field.isConnected) return;
      if (st.hasKey) return showSaved();
      if (url) field.innerHTML = original;
      const lb = field.querySelector('label') || label;
      if (st.supported && lb) lb.textContent = 'Gemini API Key (chỉ nhập một lần, app lưu lên máy chủ cho mọi máy)';
    });
    // Sau lần quét đầu tiên lưu key lên máy chủ thì gọi lại để ẩn ô ngay.
    return { refresh: () => serverStatus(url).then((st) => { if (st.hasKey && field.isConnected) showSaved(); }) };
  }

  return { readImageJson, readImageJsonAuto, serverStatus, warmupServer, changeServerKey, mountServerKeyUI, rankModels, listCandidates };
});
