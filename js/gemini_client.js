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

  return { readImageJson, rankModels, listCandidates };
});
