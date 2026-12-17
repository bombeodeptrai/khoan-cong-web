(function (root) {
  'use strict';

  // Ô chọn có tìm kiếm dùng chung: gõ không dấu vẫn tìm được ("hai doi" -> "Hải Đội").
  // Cách dùng: <input data-kv-combo="tenNguon" ...>, rồi KvCombo.register('tenNguon', { options(input), onPick(input, opt) }).
  const sources = {};
  let dropEl = null;
  let activeInput = null;
  let items = [];
  let hiIdx = -1;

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

  function esc(s) {
    return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function ensureDrop() {
    if (dropEl) return dropEl;
    dropEl = document.createElement('div');
    dropEl.className = 'kv-combo-drop hidden';
    dropEl.setAttribute('role', 'listbox');
    dropEl.addEventListener('mousedown', (e) => {
      // Giữ focus ở ô nhập để không đóng danh sách trước khi chọn.
      e.preventDefault();
      const it = e.target.closest('[data-kv-idx]');
      if (it) pick(Number(it.dataset.kvIdx));
    });
    document.body.appendChild(dropEl);
    return dropEl;
  }

  function filterOptions(all, q) {
    const fq = fold(q);
    if (!fq) return all.slice(0, 80);
    const toks = fq.split(' ');
    const scored = [];
    all.forEach((o) => {
      const hay = fold(`${o.label} ${o.keywords || ''}`);
      if (!toks.every((t) => hay.includes(t))) return;
      const lab = fold(o.label);
      const score = lab.startsWith(fq) ? 0 : (lab.includes(fq) ? 1 : 2);
      scored.push({ o, score });
    });
    scored.sort((a, b) => a.score - b.score);
    return scored.slice(0, 80).map((x) => x.o);
  }

  function position() {
    if (!activeInput || !dropEl) return;
    const inModal = Boolean(activeInput.closest('.modal'));
    dropEl.classList.toggle('in-modal', inModal);
    const r = activeInput.getBoundingClientRect();
    if (!inModal) {
      const hdr = document.querySelector('.kv-site-header');
      const minTop = hdr ? hdr.getBoundingClientRect().bottom : 0;
      if (r.bottom <= minTop || r.top >= window.innerHeight) {
        dropEl.classList.add('hidden');
        return;
      }
      dropEl.classList.remove('hidden');
    }
    dropEl.style.left = `${Math.round(Math.max(6, Math.min(window.innerWidth - 230, r.left)) + window.scrollX)}px`;
    dropEl.style.top = `${Math.round(r.bottom + window.scrollY + 2)}px`;
    dropEl.style.minWidth = `${Math.max(220, Math.min(window.innerWidth - 16, Math.round(r.width)))}px`;
  }

  function render() {
    const d = ensureDrop();
    if (!activeInput) return;
    const src = sources[activeInput.dataset.kvCombo];
    if (!src) return;
    const all = src.options(activeInput) || [];
    const typed = activeInput.dataset.kvTyped === '1' ? activeInput.value : '';
    items = filterOptions(all, typed);
    const clearItem = { value: '', label: src.clearLabel || '— Để trống —', clear: true };
    items = [clearItem, ...items];
    hiIdx = Math.min(Math.max(hiIdx, 0), items.length - 1);
    d.innerHTML = items.length > 1
      ? items.map((o, i) => `<div class="kv-combo-item ${i === hiIdx ? 'hi' : ''} ${o.clear ? 'clear' : ''}" data-kv-idx="${i}" role="option">${esc(o.label)}${o.hint ? `<small>${esc(o.hint)}</small>` : ''}</div>`).join('')
      : `${`<div class="kv-combo-item clear" data-kv-idx="0">${esc(clearItem.label)}</div>`}<div class="kv-combo-empty">Không tìm thấy "${esc(typed)}"</div>`;
    d.classList.remove('hidden');
    position();
    const hi = d.querySelector('.kv-combo-item.hi');
    if (hi) hi.scrollIntoView({ block: 'nearest' });
  }

  function close() {
    if (dropEl) dropEl.classList.add('hidden');
    if (activeInput) {
      // Gõ dở mà không chọn: trả lại giá trị cũ.
      if (activeInput.dataset.kvTyped === '1') activeInput.value = activeInput.dataset.kvOrig || '';
      delete activeInput.dataset.kvTyped;
    }
    activeInput = null;
    items = [];
    hiIdx = -1;
  }

  function pick(idx) {
    const o = items[idx];
    const inp = activeInput;
    if (!o || !inp) return;
    const src = sources[inp.dataset.kvCombo];
    inp.value = o.clear ? '' : (o.display !== undefined ? o.display : o.label);
    inp.dataset.kvOrig = inp.value;
    delete inp.dataset.kvTyped;
    if (dropEl) dropEl.classList.add('hidden');
    activeInput = null;
    if (src && typeof src.onPick === 'function') src.onPick(inp, o.clear ? null : o);
  }

  function open(inp) {
    if (inp.disabled || inp.readOnly) return;
    activeInput = inp;
    inp.dataset.kvOrig = inp.value;
    hiIdx = 0;
    render();
  }

  document.addEventListener('focusin', (e) => {
    const inp = e.target.closest && e.target.closest('input[data-kv-combo]');
    if (inp) {
      open(inp);
      setTimeout(() => { try { inp.select(); } catch (_) {} }, 0);
    }
  });
  document.addEventListener('focusout', (e) => {
    if (activeInput && e.target === activeInput) setTimeout(() => { if (document.activeElement !== activeInput) close(); }, 120);
  });
  document.addEventListener('input', (e) => {
    const inp = e.target;
    if (!inp.matches || !inp.matches('input[data-kv-combo]')) return;
    if (activeInput !== inp) open(inp);
    inp.dataset.kvTyped = '1';
    hiIdx = 1;
    render();
  }, true);
  document.addEventListener('keydown', (e) => {
    if (!activeInput || e.target !== activeInput) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); hiIdx = Math.min(items.length - 1, hiIdx + 1); render(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); hiIdx = Math.max(0, hiIdx - 1); render(); }
    else if (e.key === 'Enter') { e.preventDefault(); pick(hiIdx); }
    else if (e.key === 'Escape') { close(); activeInput && activeInput.blur(); }
  });
  window.addEventListener('scroll', position, true);
  window.addEventListener('resize', position);

  root.KvCombo = {
    register(name, def) { sources[name] = def; },
    fold,
    close,
  };
})(typeof window !== 'undefined' ? window : this);
