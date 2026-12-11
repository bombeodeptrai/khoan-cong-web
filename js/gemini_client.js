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

  let statusCache = null;
  // { supported: máy chủ đã có bản hỗ trợ Gemini, hasKey: máy chủ đã lưu key }
  async function serverStatus(apiUrl, force) {
    if (!apiUrl) return { supported: false, hasKey: false };
    if (!force && statusCache && statusCache.apiUrl === apiUrl) return statusCache.st;
    let st = { supported: false, hasKey: false };
    try {
      const d = await serverCall(apiUrl, { action: 'geminiStatus' });
      if (d && d.ok) st = { supported: true, hasKey: Boolean(d.hasKey) };
    } catch (_) {}
    statusCache = { apiUrl, st };
    return st;
  }

  function currentApiUrl() {
    const S = (typeof self !== 'undefined' && self.KhoanCongStorage) || null;
    try { return S && S.getApiUrl ? S.getApiUrl() : ''; } catch (_) { return ''; }
  }

  // Ưu tiên máy chủ; chỉ dùng key trên máy khi chạy cục bộ hoặc máy chủ chưa cập nhật.
  async function readImageJsonAuto({ key: rawKey, prompt, base64, mime, expect = 'object', apiUrl }) {
    // Key dán từ trang Google hay dính dấu cách, xuống dòng hoặc dấu ngoặc kép.
    const key = String(rawKey || '').replace(/\s+/g, '').replace(/^["'“”]+|["'“”]+$/g, '');
    const url = apiUrl === undefined ? currentApiUrl() : apiUrl;
    const st = await serverStatus(url);
    if (st.supported) {
      if (!st.hasKey) {
        if (!key) throw new Error('Máy chủ chưa có key Gemini. Nhập key một lần, app sẽ lưu lên máy chủ cho mọi máy.');
        const s = await serverCall(url, { action: 'setGeminiKey', key });
        if (!s.ok) throw new Error(s.error || 'Không lưu được key lên máy chủ.');
        statusCache = { apiUrl: url, st: { supported: true, hasKey: true } };
      }
      const d = await serverCall(url, { action: 'geminiProxy', prompt, base64, mime });
      if (!d.ok) {
        if (d.needKey) statusCache = null;
        throw new Error(d.error || 'Máy chủ không đọc được ảnh.');
      }
      const txt = d.text || (expect === 'array' ? '[]' : '{}');
      const json = expect === 'array' ? extractJson(txt, '[', ']') : extractJson(txt, '{', '}');
      return { json, model: `${d.model} · qua máy chủ` };
    }
    if (!key) throw new Error('Chưa có key Gemini.');
    return readImageJson({ key, prompt, base64, mime, expect });
  }

  return { readImageJson, readImageJsonAuto, serverStatus, rankModels, listCandidates };
});
