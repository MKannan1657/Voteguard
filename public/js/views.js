'use strict';
/* Public / voter views. Each view returns an html`` fragment. */
(() => {
  const { html, api, views, actions, forms } = VG;

  /* receipts are kept only in the voter's browser: the server cannot link them to a person */
  const rKey = () => `vg_receipts_${VG.S.user ? VG.S.user.id : 'guest'}`;
  const loadReceipts = () => { try { return JSON.parse(localStorage.getItem(rKey()) || '[]'); } catch { return []; } };
  const saveReceipt = (r) => { try { localStorage.setItem(rKey(), JSON.stringify([r, ...loadReceipts()])); } catch { /* storage full/blocked */ } };

  const needLogin = (next) => html`
    <div class="max-w-md mx-auto card p-8 text-center space-y-4">
      <div class="text-4xl">🔐</div>
      <h2 class="text-xl font-bold">Sign in to continue</h2>
      <p class="text-sm text-slate-500">You need a verified voter account to use this page.</p>
      <a class="btn btn-primary" href="#/auth?next=${encodeURIComponent(next)}">Sign in or register</a>
    </div>`;

  /* ---------------- HOME ---------------- */
  views.home = async () => {
    const { elections } = await api('GET', '/api/elections');
    const user = VG.S.user;
    return html`
      <section class="rounded-3xl bg-gradient-to-br from-indigo-700 via-indigo-800 to-slate-900 text-white p-8 md:p-12 shadow-xl">
        <span class="badge" style="background:rgba(255,255,255,.12);color:#c7d2fe;border:1px solid rgba(255,255,255,.2)">Campus Voting Portal</span>
        <h1 class="mt-4 text-3xl md:text-5xl font-black tracking-tight max-w-3xl">Your vote. Secret, secure and verifiable.</h1>
        <p class="mt-4 text-indigo-100 max-w-2xl">Every ballot is anonymous, sealed into a tamper-evident SHA-256 ledger, and comes with a receipt you can use to check it was counted.</p>
        <div class="mt-6 flex flex-wrap gap-3">
          ${user ? '' : html`<a href="#/auth" class="btn btn-lg bg-white text-indigo-800 hover:bg-indigo-50">Sign in / Register</a>`}
          <a href="#/verify" class="btn btn-lg btn-outline">Verify a receipt</a>
        </div>
      </section>

      <h2 class="mt-10 mb-4 text-xl font-extrabold text-slate-900">Elections</h2>
      ${elections.length ? html`
        <div class="grid gap-5 md:grid-cols-2">
          ${elections.map((e) => html`
            <article class="card card-hover p-6 flex flex-col gap-3">
              <div class="flex items-start justify-between gap-3">
                <h3 class="text-lg font-bold text-slate-900">${e.title}</h3>${VG.statusBadge(e.status)}
              </div>
              <p class="text-sm text-slate-600">${e.description}</p>
              <p class="text-xs text-slate-500">${e.positionCount} positions · ${e.candidateCount} candidates${e.endsAt ? html` · closes ${VG.fmtDate(e.endsAt)}` : ''}</p>
              ${user && user.role === 'voter' && e.status === 'open' ? html`<p class="text-xs font-semibold ${e.votedCount === e.positionCount ? 'text-emerald-600' : 'text-indigo-600'}">You have voted in ${e.votedCount} of ${e.positionCount} positions</p>` : ''}
              <div class="mt-auto pt-2 flex gap-2 flex-wrap">
                ${e.status === 'open' ? html`<a class="btn btn-primary btn-sm" href="#/vote/${e.id}">Enter voting booth</a>` : ''}
                ${e.status === 'closed' || (e.showLiveResults && e.status === 'open') || (user && user.role === 'admin') ? html`<a class="btn btn-outline btn-sm" href="#/results/${e.id}">${e.status === 'closed' ? 'Final results' : 'Live results'}</a>` : ''}
                ${e.status === 'scheduled' ? html`<span class="text-xs text-slate-500">Opens ${VG.fmtDate(e.startsAt)}</span>` : ''}
              </div>
            </article>`)}
        </div>` : html`<div class="card p-8 text-center text-slate-500">No elections are available right now.</div>`}

      <section class="mt-12 grid gap-4 md:grid-cols-3">
        ${[['🕶️', 'Secret ballot', 'The server records that you voted, never what you chose. The two records are stored separately.'],
           ['🔗', 'Tamper-evident ledger', 'Each ballot is hashed together with the one before it. Altering history breaks the chain.'],
           ['🧾', 'Verifiable receipt', 'Keep your receipt ID and confirm any time that your ballot is in the ledger.']]
          .map(([i, t, d]) => html`<div class="card p-5"><div class="text-2xl">${i}</div><h3 class="font-bold mt-2">${t}</h3><p class="text-sm text-slate-600 mt-1">${d}</p></div>`)}
      </section>`;
  };

  /* ---------------- AUTH ---------------- */
  views.auth = async (params, query) => {
    if (VG.S.user) { location.hash = '#/'; return html``; }
    const tab = query.get('tab') === 'register' ? 'register' : 'login';
    const next = query.get('next') || '';
    const tabLink = (t, label) => html`<a href="#/auth?tab=${t}${next ? `&next=${encodeURIComponent(next)}` : ''}" class="flex-1 text-center py-2 rounded-xl text-sm font-bold ${tab === t ? 'bg-white shadow text-indigo-700' : 'text-slate-500'}">${label}</a>`;
    return html`
      <div class="max-w-md mx-auto card p-8 space-y-5">
        <div class="flex gap-1 bg-slate-100 p-1 rounded-2xl">${tabLink('login', 'Sign in')}${tabLink('register', 'Register')}</div>
        ${tab === 'login' ? html`
          <form data-form="login" class="space-y-4" data-next="${next}">
            ${VG.field('Student ID', 'studentId', '', 'required autocomplete="username"')}
            ${VG.field('Password', 'password', '', 'type="password" required autocomplete="current-password"')}
            <button type="submit" class="btn btn-primary w-full">Sign in</button>
          </form>` : html`
          <form data-form="register" class="space-y-4" data-next="${next}">
            ${VG.field('Student ID', 'studentId', '', 'required minlength="3" autocomplete="username"')}
            ${VG.field('Full name', 'name', '', 'required minlength="2" autocomplete="name"')}
            ${VG.field('University email', 'email', '', 'type="email" required autocomplete="email"')}
            ${VG.field('Department', 'department', '', '')}
            ${VG.field('Password (min 8 characters)', 'password', '', 'type="password" required minlength="8" autocomplete="new-password"')}
            ${VG.field('Invite code (if you received one)', 'inviteCode', '', 'autocomplete="off"')}
            <button type="submit" class="btn btn-primary w-full">Create account</button>
          </form>`}
      </div>`;
  };
  const afterAuth = (user, form) => {
    VG.S.user = user;
    VG.toast(`Welcome, ${user.name}!`, 'success');
    const next = form.dataset.next;
    location.hash = next ? decodeURIComponent(next) : user.role === 'admin' ? '#/admin' : '#/';
    VG.render();
  };
  forms.login = async (d, form) => afterAuth((await api('POST', '/api/auth/login', d)).user, form);
  forms.register = async (d, form) => afterAuth((await api('POST', '/api/auth/register', d)).user, form);

  /* ---------------- VOTING BOOTH ---------------- */
  views.vote = async ([id]) => {
    if (!VG.S.user) return needLogin(`#/vote/${id}`);
    const { election } = await api('GET', `/api/elections/${encodeURIComponent(id)}`);
    VG.cur.election = election;
    const isVoter = VG.S.user.role === 'voter';
    const open = election.status === 'open';
    return html`
      <a href="#/" class="text-sm text-indigo-600 font-semibold">← All elections</a>
      <div class="mt-2 flex items-start justify-between gap-4 flex-wrap">
        <div><h1 class="text-2xl md:text-3xl font-black text-slate-900">${election.title}</h1><p class="text-sm text-slate-600 mt-1 max-w-2xl">${election.description}</p></div>
        ${VG.statusBadge(election.status)}
      </div>
      ${!isVoter ? html`<div class="mt-4 p-4 rounded-xl bg-amber-50 border border-amber-200 text-sm text-amber-800">Administrator accounts can preview the ballot but cannot vote.</div>` : ''}
      ${!open ? html`<div class="mt-4 p-4 rounded-xl bg-slate-100 border border-slate-200 text-sm text-slate-700">${election.status === 'scheduled' ? `Voting opens ${VG.fmtDate(election.startsAt)}.` : 'Voting is not open for this election.'}</div>` : ''}
      <div class="mt-8 space-y-10">
        ${election.positions.map((p) => {
          const voted = election.voted.includes(p.id);
          const canVote = open && isVoter && !voted;
          return html`
            <section aria-labelledby="pos-${p.id}">
              <div class="flex items-center justify-between gap-3 mb-4">
                <h2 id="pos-${p.id}" class="text-lg font-extrabold text-slate-900">${p.title}</h2>
                ${voted ? html`<span class="badge badge-success">✓ Ballot recorded</span>` : ''}
              </div>
              <div class="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
                ${p.candidates.map((c) => html`
                  <article class="candidate-card p-5 flex flex-col gap-3">
                    <div class="flex items-center gap-3">
                      <img src="${VG.avatarUrl(c)}" alt="${c.name}" class="w-16 h-16 rounded-2xl object-cover border border-slate-200" />
                      <div class="min-w-0">
                        <h3 class="font-bold text-slate-900 truncate">${c.name}</h3>
                        <span class="inline-block mt-1 px-2 py-0.5 rounded-full text-[11px] font-bold text-white" style="background:${/^#[0-9a-f]{6}$/i.test(c.partyColor) ? c.partyColor : '#4f46e5'}">${c.party}</span>
                      </div>
                    </div>
                    <p class="text-sm text-slate-600 flex-1">${c.bio}</p>
                    <div class="flex gap-2">
                      <button class="btn btn-outline btn-sm flex-1" data-action="platform" data-cand="${c.id}">Read platform</button>
                      <button class="btn btn-primary btn-sm flex-1" data-action="vote-start" data-pos="${p.id}" data-cand="${c.id}" ${canVote ? '' : 'disabled'}>Vote</button>
                    </div>
                  </article>`)}
              </div>
              ${canVote ? html`<div class="mt-3"><button class="btn btn-ghost btn-sm" data-action="vote-start" data-pos="${p.id}" data-cand="">Abstain in this race</button></div>` : ''}
            </section>`;
        })}
      </div>`;
  };

  const findCand = (id) => VG.cur.election.positions.flatMap((p) => p.candidates).find((c) => c.id === id);

  actions.platform = (el) => {
    const c = findCand(el.dataset.cand);
    VG.modal(html`
      ${VG.modalHeader(c.name, c.party)}
      <div class="px-6 py-5 space-y-4 max-h-[60vh] overflow-y-auto">
        <p class="text-sm text-slate-700">${c.bio}</p>
        <h4 class="text-xs font-bold uppercase tracking-wider text-slate-500">Campaign platform</h4>
        <div class="text-sm text-slate-700 whitespace-pre-line">${c.manifesto || 'No manifesto provided.'}</div>
      </div>`, { wide: true });
  };

  actions['vote-start'] = (el) => {
    const pos = VG.cur.election.positions.find((p) => p.id === el.dataset.pos);
    const cand = el.dataset.cand ? findCand(el.dataset.cand) : null;
    VG.modal(html`
      ${VG.modalHeader('Confirm your ballot')}
      <div class="px-6 py-5 space-y-3">
        <p class="text-sm text-slate-500">Position</p><p class="font-bold">${pos.title}</p>
        <p class="text-sm text-slate-500">Your choice</p>
        <p class="font-bold text-lg text-indigo-700">${cand ? cand.name : 'Abstain (no candidate)'}</p>
        <div class="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-800">Ballots are final. You cannot change or retract your vote after confirming.</div>
      </div>
      <div class="px-6 py-4 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
        <button class="btn btn-outline" data-action="close-modal">Go back</button>
        <button class="btn btn-success" data-action="vote-confirm" data-pos="${pos.id}" data-cand="${cand ? cand.id : ''}">Cast my vote</button>
      </div>`);
  };

  const receiptCard = (r) => html`
    <div id="receipt-printable" class="digital-receipt p-6 space-y-3 text-sm">
      <div class="text-center">
        <div class="text-xs font-bold uppercase tracking-widest text-indigo-600">VoteGuard Ballot Receipt</div>
        <div class="mt-1 text-xl font-black font-mono">${r.receiptId}</div>
      </div>
      <dl class="grid grid-cols-3 gap-y-2">
        <dt class="text-slate-500">Election</dt><dd class="col-span-2 font-semibold">${r.electionTitle}</dd>
        <dt class="text-slate-500">Position</dt><dd class="col-span-2 font-semibold">${r.positionTitle}</dd>
        <dt class="text-slate-500">Recorded</dt><dd class="col-span-2">${VG.fmtDate(r.timestamp)}</dd>
        <dt class="text-slate-500">Ledger #</dt><dd class="col-span-2">${r.ledgerIndex}</dd>
        <dt class="text-slate-500">SHA-256</dt><dd class="col-span-2 font-mono text-[11px] break-all">${r.hash}</dd>
      </dl>
      <p class="text-[11px] text-slate-500 text-center">Your choice is not printed here. Use “Verify a receipt” to confirm it was recorded.</p>
    </div>`;

  actions['vote-confirm'] = async (el) => {
    const { receipt } = await api('POST', `/api/elections/${encodeURIComponent(VG.cur.election.id)}/vote`, {
      positionId: el.dataset.pos, candidateId: el.dataset.cand || null, abstain: !el.dataset.cand
    });
    saveReceipt(receipt);
    VG.modal(html`
      ${VG.modalHeader('Ballot recorded ✓', 'Save your receipt ID — it is the only proof of your ballot.')}
      <div class="px-6 py-5">${receiptCard(receipt)}</div>
      <div class="px-6 py-4 bg-slate-50 border-t border-slate-200 flex justify-end gap-2 no-print">
        <button class="btn btn-outline" data-action="print">Print receipt</button>
        <button class="btn btn-primary" data-action="close-modal">Done</button>
      </div>`);
    VG.render({ keepModal: true });
  };

  /* ---------------- MY RECEIPTS ---------------- */
  views.receipts = async () => {
    if (!VG.S.user) return needLogin('#/receipts');
    const list = loadReceipts();
    return html`
      <h1 class="text-2xl font-black">My receipts</h1>
      <p class="text-sm text-slate-500 mt-1 max-w-2xl">Receipts are stored only in this browser, because the server deliberately cannot tell which ballot is yours. Copy them somewhere safe.</p>
      <div class="mt-6 grid gap-4 md:grid-cols-2">
        ${list.length ? list.map((r) => html`
          <div class="card p-5 space-y-2">
            <div class="font-mono font-bold">${r.receiptId}</div>
            <div class="text-sm text-slate-600">${r.positionTitle} · ${r.electionTitle}</div>
            <div class="text-xs text-slate-500">${VG.fmtDate(r.timestamp)}</div>
            <a class="btn btn-outline btn-sm" href="#/verify/${r.receiptId}">Verify</a>
          </div>`) : html`<div class="card p-8 text-center text-slate-500 md:col-span-2">No receipts saved in this browser yet.</div>`}
      </div>`;
  };


  /* ---------------- CHANGE PASSWORD ---------------- */
  views.password = async () => {
    if (!VG.S.user || VG.S.user.role !== 'admin') {
  return html`<div class="card p-8 text-center">Access denied. Admins only.</div>`;
}

    return html`
      <div class="max-w-md mx-auto card p-8 space-y-5">
        <div class="text-center">
          <div class="text-4xl">🔐</div>
          <h1 class="text-2xl font-black mt-3">Change Password</h1>
          <p class="text-sm text-slate-500 mt-2">
            Update your account password securely.
          </p>
        </div>

        <form data-form="changePassword" class="space-y-4">
          ${VG.field('Current password', 'current', '',
            'type="password" required autocomplete="current-password"')}

          ${VG.field('New password (minimum 8 characters)', 'next', '',
            'type="password" required minlength="8" autocomplete="new-password"')}

          ${VG.field('Confirm new password', 'confirm', '',
            'type="password" required minlength="8" autocomplete="new-password"')}

          <button type="submit" class="btn btn-primary w-full">
            Update Password
          </button>
        </form>
      </div>`;
  };

  forms.changePassword = async (d) => {

    if (!VG.S.user || VG.S.user.role !== 'admin') {
    throw new Error('Only admins can change passwords here.');
    }
    if (d.next !== d.confirm) {
      throw new Error('New password and confirmation do not match.');
    }

    if (d.next.length < 8) {
      throw new Error('Password must contain at least 8 characters.');
    }

    await api('POST', '/api/auth/password', {
      current: d.current,
      next: d.next
    });

    VG.toast('Password changed successfully!', 'success');
    VG.render();
  };



  /* ---------------- VERIFY ---------------- */
  views.verify = async ([id]) => {
    let result = '';
    if (id) {
      const r = await api('GET', `/api/verify/${encodeURIComponent(id)}`);
      result = r.found ? html`
        <div class="mt-6 p-5 rounded-2xl border ${r.ledgerIntact ? 'bg-emerald-50 border-emerald-200' : 'bg-red-50 border-red-200'} space-y-2 text-sm">
          <div class="font-bold ${r.ledgerIntact ? 'text-emerald-800' : 'text-red-700'}">${r.ledgerIntact ? '✓ Ballot found and the ledger is intact' : '⚠ Ballot found, but the ledger FAILED its integrity check'}</div>
          <div><span class="text-slate-500">Election:</span> ${r.election}</div>
          <div><span class="text-slate-500">Position:</span> ${r.position}</div>
          <div><span class="text-slate-500">Recorded choice:</span> <strong>${r.choice}</strong></div>
          <div><span class="text-slate-500">Time:</span> ${VG.fmtDate(r.timestamp)} · ledger #${r.ledgerIndex}</div>
          <div class="font-mono text-[11px] break-all text-slate-600">${r.hash}</div>
        </div>` : html`<div class="mt-6 p-5 rounded-2xl bg-red-50 border border-red-200 text-sm text-red-700">No ballot matches that receipt ID. Check for typos.</div>`;
    }
    return html`
      <div class="max-w-xl mx-auto">
        <h1 class="text-2xl font-black">Verify a receipt</h1>
        <p class="text-sm text-slate-500 mt-1">Enter the receipt ID you were given after voting. Anyone holding a receipt ID can see what it recorded, so keep it private.</p>
        <form data-form="verify" class="mt-5 flex gap-2">
          <input name="receiptId" value="${id || ''}" placeholder="VG-XXXX-XXXX-XXXX-XXXX" required class="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono" />
          <button type="submit" class="btn btn-primary">Verify</button>
        </form>
        ${result}
      </div>`;
  };
  forms.verify = (d) => { location.hash = `#/verify/${encodeURIComponent(d.receiptId.trim())}`; };

  /* ---------------- RESULTS ---------------- */
  const resultsBody = (r) => html`
    <div class="grid gap-6">
      ${VG.charts.donut(r.turnout)}
      ${r.positions.map((p) => html`<section><h2 class="text-lg font-extrabold mb-3">${p.title}</h2>${VG.charts.bars(p)}</section>`)}
    </div>`;

  views.results = async ([id]) => {
    let r;
    try { r = await api('GET', `/api/elections/${encodeURIComponent(id)}/results`); }
    catch (err) {
      if (err.status === 403) return html`<div class="max-w-md mx-auto card p-8 text-center"><div class="text-4xl">⏳</div><h2 class="text-xl font-bold mt-2">Results not published yet</h2><p class="text-sm text-slate-500 mt-1">${err.message}</p></div>`;
      throw err;
    }
    const live = r.election.status === 'open';
    VG.onMount(() => {
      if (!live || !window.EventSource) return;
      const es = new EventSource(`/api/elections/${encodeURIComponent(id)}/stream`);
      es.addEventListener('update', async () => {
        try {
          const fresh = await api('GET', `/api/elections/${encodeURIComponent(id)}/results`);
          const target = document.getElementById('results-body');
          if (target) target.innerHTML = resultsBody(fresh).s;
        } catch { /* ignore transient errors */ }
      });
      VG.cleanup.push(() => es.close());
    });
    return html`
      <a href="#/" class="text-sm text-indigo-600 font-semibold">← All elections</a>
      <div class="mt-2 mb-6 flex items-center justify-between gap-3 flex-wrap">
        <h1 class="text-2xl md:text-3xl font-black">${r.election.title}</h1>
        <div class="flex items-center gap-2">${VG.statusBadge(r.election.status)}${live ? html`<span class="badge badge-success"><span class="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>Live</span>` : ''}</div>
      </div>
      <div id="results-body">${resultsBody(r)}</div>`;
  };
})();
