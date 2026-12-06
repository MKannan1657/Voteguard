'use strict';
/* VoteGuard front-end core: safe templating, API client, toasts, modals, event delegation. */
(() => {
  const VG = (window.VG = { S: { user: null }, views: {}, actions: {}, forms: {}, cleanup: [], cur: {} });

  /* ---- auto-escaping html`` templates (prevents XSS from candidate/voter text) ---- */
  const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ESC[c]);
  class Raw { constructor(s) { this.s = s; } }
  const toStr = (v) => (v instanceof Raw ? v.s : Array.isArray(v) ? v.map(toStr).join('') : v == null || v === false ? '' : esc(v));
  VG.html = (strs, ...vals) => new Raw(strs.reduce((a, s, i) => a + s + (i < vals.length ? toStr(vals[i]) : ''), ''));
  VG.raw = (s) => new Raw(s);
  VG.esc = esc;
  VG.str = toStr;
  const { html } = VG;

  /* ---- API client ---- */
  VG.api = async (method, url, body) => {
    const opts = { method, credentials: 'same-origin', headers: {} };
    if (method !== 'GET') { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body || {}); }
    let res;
    try { res = await fetch(url, opts); } catch { throw new Error('Cannot reach the server. Check your connection.'); }
    const data = (res.headers.get('content-type') || '').includes('json') ? await res.json() : await res.text();
    if (!res.ok) { const e = new Error((data && data.error) || res.statusText); e.status = res.status; throw e; }
    return data;
  };

  /* ---- formatting helpers ---- */
  VG.fmtDate = (iso) => (iso ? new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '—');
  VG.toLocalInput = (iso) => {
    if (!iso) return '';
    const d = new Date(iso);
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
  };
  VG.fromLocalInput = (v) => (v ? new Date(v).toISOString() : null);
  VG.initialsAvatar = (name) => {
    const initials = String(name || '?').split(/\s+/).map((w) => w[0]).filter(Boolean).slice(0, 2).join('').toUpperCase();
    let h = 0; for (const ch of String(name)) h = (h * 31 + ch.charCodeAt(0)) % 360;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120"><rect width="120" height="120" fill="hsl(${h},55%,45%)"/><text x="50%" y="54%" font-family="Arial" font-size="46" font-weight="700" fill="#fff" text-anchor="middle" dominant-baseline="middle">${esc(initials)}</text></svg>`;
    return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
  };
  VG.avatarUrl = (c) => (c.avatarUrl && /^https?:\/\//i.test(c.avatarUrl) ? c.avatarUrl : VG.initialsAvatar(c.name));
  // <img> error events do not bubble; capture them once and swap in a generated avatar.
  document.addEventListener('error', (e) => {
    const t = e.target;
    if (t && t.tagName === 'IMG' && !t.dataset.fallback) { t.dataset.fallback = '1'; t.src = VG.initialsAvatar(t.alt); }
  }, true);

  VG.statusBadge = (status) => {
    const map = { open: ['badge-success', 'Voting open'], closed: ['badge-neutral', 'Closed'], draft: ['badge-warning', 'Draft'], scheduled: ['badge-primary', 'Scheduled'] };
    const [cls, label] = map[status] || ['badge-neutral', status];
    return html`<span class="badge ${cls}">${label}</span>`;
  };

  /* ---- toasts ---- */
  VG.toast = (message, type = 'info', ms = 4000) => {
    const el = document.createElement('div');
    el.className = `toast-item toast-${type}`;
    el.innerHTML = `<div class="text-sm font-medium text-slate-800">${esc(message)}</div>`;
    document.getElementById('toast-container').appendChild(el);
    setTimeout(() => el.remove(), ms);
  };
  VG.fail = (err) => VG.toast(err.message || 'Something went wrong.', 'danger', 5000);

  /* ---- modals ---- */
  VG.modal = (content, { wide = false } = {}) => {
    document.getElementById('modal-container').innerHTML = html`
      <div class="modal-overlay no-print" data-action="close-modal-overlay">
        <div class="modal-dialog ${wide ? 'modal-dialog-lg' : ''} animate-scale-up" role="dialog" aria-modal="true">${content}</div>
      </div>`.s;
    const first = document.querySelector('#modal-container input, #modal-container textarea, #modal-container select');
    if (first) first.focus();
  };
  VG.closeModal = () => { document.getElementById('modal-container').innerHTML = ''; };
  VG.modalHeader = (title, subtitle) => html`
    <div class="px-6 py-4 border-b border-slate-200 flex items-start justify-between gap-4">
      <div><h3 class="text-lg font-bold text-slate-900">${title}</h3>${subtitle ? html`<p class="text-xs text-slate-500 mt-0.5">${subtitle}</p>` : ''}</div>
      <button class="btn btn-ghost btn-sm" data-action="close-modal" aria-label="Close">✕</button>
    </div>`;
  VG.field = (label, name, value = '', attrs = '') => html`
    <label class="block text-sm font-semibold text-slate-700">${label}
      <input name="${name}" value="${value}" ${VG.raw(attrs)} class="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal focus:outline-none focus:ring-2 focus:ring-indigo-500" />
    </label>`;
  VG.textarea = (label, name, value = '', rows = 3, attrs = '') => html`
    <label class="block text-sm font-semibold text-slate-700">${label}
      <textarea name="${name}" rows="${rows}" ${VG.raw(attrs)} class="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal focus:outline-none focus:ring-2 focus:ring-indigo-500">${value}</textarea>
    </label>`;

  /* ---- confirm dialog ---- */
  VG.confirm = ({ title, message, confirmLabel = 'Confirm', danger = false, action, data = {} }) => {
    const attrs = Object.entries(data).map(([k, v]) => `data-${k}="${esc(v)}"`).join(' ');
    VG.modal(html`
      ${VG.modalHeader(title)}
      <div class="px-6 py-5 text-sm text-slate-600">${message}</div>
      <div class="px-6 py-4 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
        <button class="btn btn-outline" data-action="close-modal">Cancel</button>
        <button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-action="${action}" ${VG.raw(attrs)}>${confirmLabel}</button>
      </div>`);
  };

  /* ---- event delegation: no inline handlers anywhere ---- */
  Object.assign(VG.actions, {
    'close-modal': () => VG.closeModal(),
    'print': () => window.print(),
    'logout': async () => {
      try { await VG.api('POST', '/api/auth/logout'); } catch { /* ignore */ }
      VG.S.user = null; location.hash = '#/'; VG.render();
    }
  });
  document.addEventListener('click', async (e) => {
    const el = e.target.closest('[data-action]');
    if (!el) return;
    const name = el.dataset.action;
    if (name === 'close-modal-overlay') { if (e.target === el) VG.closeModal(); return; }
    const fn = VG.actions[name];
    if (!fn) return;
    if (el.tagName === 'A' && el.getAttribute('href') === '#') e.preventDefault();
    try { await fn(el, e); } catch (err) { VG.fail(err); }
  });
  document.addEventListener('submit', async (e) => {
    const form = e.target.closest('[data-form]');
    if (!form) return;
    e.preventDefault();
    const fn = VG.forms[form.dataset.form];
    if (!fn) return;
    const btn = form.querySelector('button[type=submit]');
    if (btn) btn.disabled = true;
    try { await fn(Object.fromEntries(new FormData(form)), form); } catch (err) { VG.fail(err); }
    if (btn && btn.isConnected) btn.disabled = false;
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') VG.closeModal(); });
})();
