'use strict';
/* Router, navigation and bootstrap. */
(() => {
  const { html } = VG;
  const pending = [];
  VG.onMount = (fn) => pending.push(fn);

  function parseHash() {
    const raw = location.hash.replace(/^#\/?/, '');
    const [path, qs = ''] = raw.split('?');
    const [name = 'home', ...rest] = path.split('/').filter(Boolean).length ? path.split('/').filter(Boolean) : ['home'];
    return { name, params: rest.map(decodeURIComponent), query: new URLSearchParams(qs) };
  }

  function renderNav(route) {
    const u = VG.S.user;
    const link = (href, label, key) => html`<a href="${href}" class="px-3.5 py-1.5 rounded-xl transition ${route.name === key ? 'bg-white shadow text-indigo-700' : 'text-slate-600 hover:text-slate-900'}">${label}</a>`;
    document.getElementById('nav').innerHTML = html`
      <a href="#/" class="flex items-center gap-3">
        <span class="w-10 h-10 rounded-xl bg-gradient-to-tr from-indigo-600 to-indigo-800 text-white flex items-center justify-center shadow-md">
          <svg class="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z"/></svg></span>
        <span><span class="font-extrabold text-lg text-slate-900 leading-none block">VoteGuard</span><span class="text-[10px] font-bold text-indigo-600 uppercase tracking-widest block">Campus Voting Portal</span></span>
      </a>
      <nav class="flex items-center gap-1 bg-slate-100 p-1 rounded-2xl border border-slate-200 text-xs font-bold">
        ${link('#/', 'Home', 'home')}
        ${u && u.role === 'voter' ? link('#/receipts', 'My receipts', 'receipts') : ''}
        ${u && u.role === 'admin' ? link('#/password', 'Change password', 'password') : ''}
        ${link('#/verify', 'Verify', 'verify')}
        ${u && u.role === 'admin' ? link('#/admin', 'Admin', 'admin') : ''}
      </nav>
      <div class="flex items-center gap-2">
        ${u ? html`<span class="hidden sm:block text-xs text-right leading-tight"><span class="font-bold text-slate-800 block">${u.name}</span><span class="text-slate-500">${u.studentId}</span></span>
          <button class="btn btn-outline btn-sm" data-action="logout">Sign out</button>`
          : html`<a class="btn btn-primary btn-sm" href="#/auth">Sign in</a>`}
      </div>`.s;
  }

  let renderToken = 0;
  VG.render = async () => {
    const token = ++renderToken;
    const route = parseHash();
    VG.cleanup.splice(0).forEach((fn) => { try { fn(); } catch { /* ignore */ } });
    pending.length = 0;
    renderNav(route);
    const app = document.getElementById('app');
    const view = VG.views[route.name];
    if (!view) { app.innerHTML = html`<div class="card p-10 text-center"><h2 class="text-xl font-bold">Page not found</h2><a href="#/" class="btn btn-primary mt-4">Go home</a></div>`.s; return; }
    try {
      const out = await view(route.params, route.query);
      if (token !== renderToken) return; // a newer navigation superseded this one
      app.innerHTML = out.s;
      pending.splice(0).forEach((fn) => fn());
      window.scrollTo({ top: 0 });
    } catch (err) {
      if (token !== renderToken) return;
      if (err.status === 401) { VG.S.user = null; renderNav(route); }
      app.innerHTML = html`<div class="max-w-md mx-auto card p-8 text-center space-y-3"><div class="text-4xl">⚠️</div><h2 class="text-lg font-bold">${err.message}</h2><a href="#/" class="btn btn-outline">Back to home</a></div>`.s;
    }
  };

  window.addEventListener('hashchange', () => { VG.closeModal(); VG.render(); });

  (async () => {
    try { VG.S.user = (await VG.api('GET', '/api/me')).user; } catch { VG.S.user = null; }
    VG.render();
  })();
})();
