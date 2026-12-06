'use strict';
/* Administrator portal: overview, elections, ballot builder, voters, audit. */
(() => {
  const { html, api, views, actions, forms } = VG;

  const TABS = [['overview', 'Overview'], ['elections', 'Elections'], ['voters', 'Voters'], ['audit', 'Audit & Integrity']];
  const shell = (active, body) => html`
    <div class="flex items-center justify-between flex-wrap gap-3 mb-6">
      <h1 class="text-2xl font-black text-slate-900">Admin portal</h1>
      <nav class="flex gap-1 bg-slate-100 p-1 rounded-2xl border border-slate-200 text-xs font-bold">
        ${TABS.map(([k, label]) => html`<a href="#/admin/${k}" class="px-3.5 py-1.5 rounded-xl ${active === k ? 'bg-white shadow text-indigo-700' : 'text-slate-600 hover:text-slate-900'}">${label}</a>`)}
      </nav>
    </div>${body}`;

  const stat = (label, value, hint = '') => html`
    <div class="card p-5"><div class="text-xs font-bold uppercase tracking-wider text-slate-500">${label}</div>
    <div class="text-3xl font-black text-slate-900 mt-1">${value}</div>${hint ? html`<div class="text-xs text-slate-500 mt-1">${hint}</div>` : ''}</div>`;

  const ledgerBadge = (l) => l.valid
    ? html`<span class="badge badge-success">✓ Ledger intact · ${l.length} ballots</span>`
    : html`<span class="badge badge-danger">⚠ Ledger broken at #${l.brokenAt}</span>`;

  views.admin = async ([tab = 'overview', param], query) => {
    const u = VG.S.user;
    if (!u) return html`<div class="max-w-md mx-auto card p-8 text-center space-y-3"><h2 class="text-xl font-bold">Administrator sign-in required</h2><a class="btn btn-primary" href="#/auth?next=${encodeURIComponent('#/admin')}">Sign in</a></div>`;
    if (u.role !== 'admin') return html`<div class="max-w-md mx-auto card p-8 text-center"><h2 class="text-xl font-bold">Access denied</h2><p class="text-sm text-slate-500 mt-1">This area is for election administrators.</p></div>`;
    if (tab === 'ballot') return adminBallot(param);
    const fn = { overview: adminOverview, elections: adminElections, voters: adminVoters, audit: adminAudit }[tab] || adminOverview;
    return shell(tab in { overview: 1, elections: 1, voters: 1, audit: 1 } ? tab : 'overview', await fn());
  };

  /* ---------- Overview ---------- */
  async function adminOverview() {
    const s = await api('GET', '/api/admin/stats');
    return html`
      <div class="grid gap-4 grid-cols-2 lg:grid-cols-4">
        ${stat('Registered voters', s.activeVoters, `${s.voters} on roll`)}${stat('Elections', s.elections)}${stat('Ballots cast', s.ballots)}
        <div class="card p-5"><div class="text-xs font-bold uppercase tracking-wider text-slate-500">Ledger</div><div class="mt-2">${ledgerBadge(s.ledger)}</div></div>
      </div>
      <div class="grid gap-6 lg:grid-cols-2 mt-6">
        <section class="card p-5"><h2 class="font-bold mb-3">Turnout by election</h2>
          ${s.perElection.length ? s.perElection.map((e) => html`
            <div class="py-2 border-b border-slate-100 last:border-0"><div class="flex justify-between text-sm"><span class="font-semibold">${e.title}</span>${VG.statusBadge(e.status)}</div>
            <div class="mt-2 w-full bg-slate-100 h-2 rounded-full overflow-hidden"><div class="h-full bg-emerald-500" style="width:${e.turnout.percent}%"></div></div>
            <div class="text-xs text-slate-500 mt-1">${e.turnout.voters} / ${e.turnout.eligible} voters (${e.turnout.percent}%)</div></div>`) : html`<p class="text-sm text-slate-500">No elections yet.</p>`}
        </section>
        <section class="card p-5"><h2 class="font-bold mb-3">Recent activity</h2>
          ${s.recent.map((a) => html`<div class="text-xs py-1.5 border-b border-slate-100 last:border-0"><span class="text-slate-400">${VG.fmtDate(a.at)}</span> · <strong>${a.action}</strong> <span class="text-slate-500">${a.detail}</span></div>`)}
        </section>
      </div>`;
  }

  /* ---------- Elections ---------- */
  async function adminElections() {
    const { elections } = await api('GET', '/api/elections');
    VG.cur.adminElections = elections;
    return html`
      <div class="flex justify-between items-center mb-4"><p class="text-sm text-slate-500">Draft → Open → Closed. Candidates and positions lock when an election opens.</p>
        <button class="btn btn-primary" data-action="election-form" data-id="">＋ New election</button></div>
      <div class="data-table-wrapper"><table class="data-table">
        <thead><tr><th>Election</th><th>Status</th><th>Window</th><th>Ballot</th><th class="text-right">Actions</th></tr></thead>
        <tbody>
          ${elections.map((e) => html`<tr>
            <td><div class="font-semibold text-slate-900">${e.title}</div><div class="text-xs text-slate-500">${e.showLiveResults ? 'Live results on' : 'Results after close'}</div></td>
            <td>${VG.statusBadge(e.status)}</td>
            <td class="text-xs">${VG.fmtDate(e.startsAt)}<br>→ ${VG.fmtDate(e.endsAt)}</td>
            <td class="text-xs">${e.positionCount} positions<br>${e.candidateCount} candidates</td>
            <td class="text-right whitespace-nowrap space-x-1">
              <a class="btn btn-outline btn-sm" href="#/admin/ballot/${e.id}">Ballot</a>
              <button class="btn btn-outline btn-sm" data-action="election-form" data-id="${e.id}">Edit</button>
              ${e.status === 'draft' ? html`<button class="btn btn-success btn-sm" data-action="election-status" data-id="${e.id}" data-status="open">Open</button><button class="btn btn-danger btn-sm" data-action="election-delete" data-id="${e.id}">Delete</button>` : ''}
              ${e.status === 'open' || e.status === 'scheduled' ? html`<button class="btn btn-danger btn-sm" data-action="election-status" data-id="${e.id}" data-status="closed">Close</button>` : ''}
              ${e.status !== 'draft' ? html`<a class="btn btn-outline btn-sm" href="#/results/${e.id}">Results</a><a class="btn btn-ghost btn-sm" href="/api/admin/elections/${e.id}/export.csv">CSV</a><a class="btn btn-ghost btn-sm" href="/api/admin/elections/${e.id}/ledger.json">Ledger</a>` : ''}
            </td></tr>`)}
        </tbody></table></div>
      ${elections.length ? '' : html`<div class="card p-8 text-center text-slate-500 mt-4">No elections yet.</div>`}`;
  }

  actions['election-form'] = (el) => {
    const e = VG.cur.adminElections.find((x) => x.id === el.dataset.id) || {};
    VG.modal(html`
      ${VG.modalHeader(e.id ? 'Edit election' : 'New election')}
      <form data-form="election-save" class="px-6 py-5 space-y-4">
        <input type="hidden" name="id" value="${e.id || ''}" />
        ${VG.field('Title', 'title', e.title || '', 'required minlength="3" maxlength="120"')}
        ${VG.textarea('Description', 'description', e.description || '', 3, 'maxlength="1000"')}
        <div class="grid grid-cols-2 gap-3">
          ${VG.field('Opens', 'startsAt', VG.toLocalInput(e.startsAt), 'type="datetime-local"')}
          ${VG.field('Closes', 'endsAt', VG.toLocalInput(e.endsAt), 'type="datetime-local"')}
        </div>
        <label class="flex items-center gap-2 text-sm"><input type="checkbox" name="showLiveResults" ${e.showLiveResults ? 'checked' : ''} /> Show live results to voters while voting is open</label>
        <div class="flex justify-end gap-2 pt-2"><button type="button" class="btn btn-outline" data-action="close-modal">Cancel</button><button type="submit" class="btn btn-primary">Save</button></div>
      </form>`);
  };
  forms['election-save'] = async (d) => {
    const body = { title: d.title, description: d.description, startsAt: VG.fromLocalInput(d.startsAt), endsAt: VG.fromLocalInput(d.endsAt), showLiveResults: d.showLiveResults === 'on' };
    if (d.id) await api('PUT', `/api/admin/elections/${d.id}`, body); else await api('POST', '/api/admin/elections', body);
    VG.closeModal(); VG.toast('Election saved.', 'success'); VG.render();
  };
  actions['election-status'] = (el) => {
    const opening = el.dataset.status === 'open';
    VG.confirm({
      title: opening ? 'Open this election?' : 'Close this election?',
      message: opening ? 'Voting starts immediately (subject to the schedule). Positions and candidates will be locked.' : 'Voting ends permanently. Closed elections cannot be reopened and results become public.',
      confirmLabel: opening ? 'Open election' : 'Close election', danger: !opening, action: 'election-status-do', data: { id: el.dataset.id, status: el.dataset.status }
    });
  };
  actions['election-status-do'] = async (el) => {
    await api('POST', `/api/admin/elections/${el.dataset.id}/status`, { status: el.dataset.status });
    VG.closeModal(); VG.toast('Election status updated.', 'success'); VG.render();
  };
  actions['election-delete'] = (el) => VG.confirm({ title: 'Delete draft election?', message: 'The election, its positions and candidates will be removed permanently.', confirmLabel: 'Delete', danger: true, action: 'election-delete-do', data: { id: el.dataset.id } });
  actions['election-delete-do'] = async (el) => { await api('DELETE', `/api/admin/elections/${el.dataset.id}`); VG.closeModal(); VG.toast('Election deleted.', 'success'); VG.render(); };

  /* ---------- Ballot builder ---------- */
  async function adminBallot(id) {
    const { election } = await api('GET', `/api/admin/elections/${encodeURIComponent(id)}`);
    VG.cur.ballot = election;
    const draft = election.rawStatus === 'draft';
    return shell('elections', html`
      <a href="#/admin/elections" class="text-sm text-indigo-600 font-semibold">← Elections</a>
      <div class="mt-2 mb-4 flex items-center justify-between flex-wrap gap-3">
        <div><h2 class="text-xl font-extrabold">${election.title}</h2><div class="mt-1">${VG.statusBadge(election.status)}</div></div>
        ${draft ? html`<button class="btn btn-primary" data-action="position-form" data-id="">＋ Add position</button>` : html`<span class="text-xs text-slate-500">Ballot is locked. Candidate profile text can still be corrected.</span>`}
      </div>
      <div class="space-y-6">
        ${election.positions.map((p) => html`
          <section class="card p-5">
            <div class="flex items-center justify-between gap-3 mb-3">
              <h3 class="font-bold">${p.title}</h3>
              ${draft ? html`<div class="space-x-1"><button class="btn btn-outline btn-sm" data-action="candidate-form" data-pos="${p.id}" data-id="">＋ Candidate</button><button class="btn btn-ghost btn-sm" data-action="position-form" data-id="${p.id}">Rename</button><button class="btn btn-ghost btn-sm text-red-600" data-action="position-delete" data-id="${p.id}">Delete</button></div>` : ''}
            </div>
            <div class="grid gap-3 md:grid-cols-2">
              ${p.candidates.length ? p.candidates.map((c) => html`
                <div class="flex items-center gap-3 p-3 rounded-xl border border-slate-200">
                  <img src="${VG.avatarUrl(c)}" alt="${c.name}" class="w-12 h-12 rounded-full object-cover" />
                  <div class="min-w-0 flex-1"><div class="font-semibold truncate">${c.name}</div><div class="text-xs text-slate-500 truncate">${c.party}</div></div>
                  <button class="btn btn-outline btn-sm" data-action="candidate-form" data-pos="${p.id}" data-id="${c.id}">Edit</button>
                  ${draft ? html`<button class="btn btn-ghost btn-sm text-red-600" data-action="candidate-delete" data-id="${c.id}">Remove</button>` : ''}
                </div>`) : html`<p class="text-sm text-slate-500">No candidates yet.</p>`}
            </div>
          </section>`)}
        ${election.positions.length ? '' : html`<div class="card p-8 text-center text-slate-500">Add a position such as “Student Council President” to start building the ballot.</div>`}
      </div>`);
  }

  actions['position-form'] = (el) => {
    const p = VG.cur.ballot.positions.find((x) => x.id === el.dataset.id) || {};
    VG.modal(html`
      ${VG.modalHeader(p.id ? 'Rename position' : 'Add position')}
      <form data-form="position-save" class="px-6 py-5 space-y-4">
        <input type="hidden" name="id" value="${p.id || ''}" />
        ${VG.field('Position title', 'title', p.title || '', 'required minlength="2" maxlength="120"')}
        ${VG.field('Short description (optional)', 'description', p.description || '', 'maxlength="400"')}
        <div class="flex justify-end gap-2"><button type="button" class="btn btn-outline" data-action="close-modal">Cancel</button><button type="submit" class="btn btn-primary">Save</button></div>
      </form>`);
  };
  forms['position-save'] = async (d) => {
    if (d.id) await api('PUT', `/api/admin/positions/${d.id}`, d);
    else await api('POST', `/api/admin/elections/${VG.cur.ballot.id}/positions`, d);
    VG.closeModal(); VG.render();
  };
  actions['position-delete'] = (el) => VG.confirm({ title: 'Delete position?', message: 'The position and all its candidates will be removed.', confirmLabel: 'Delete', danger: true, action: 'position-delete-do', data: { id: el.dataset.id } });
  actions['position-delete-do'] = async (el) => { await api('DELETE', `/api/admin/positions/${el.dataset.id}`); VG.closeModal(); VG.render(); };

  actions['candidate-form'] = (el) => {
    const pos = VG.cur.ballot.positions.find((p) => p.id === el.dataset.pos);
    const c = pos.candidates.find((x) => x.id === el.dataset.id) || { partyColor: '#4f46e5' };
    VG.modal(html`
      ${VG.modalHeader(c.id ? 'Edit candidate' : 'Add candidate', pos.title)}
      <form data-form="candidate-save" class="px-6 py-5 space-y-4 max-h-[70vh] overflow-y-auto">
        <input type="hidden" name="id" value="${c.id || ''}" /><input type="hidden" name="positionId" value="${pos.id}" />
        ${VG.field('Full name', 'name', c.name || '', 'required minlength="2" maxlength="80"')}
        <div class="grid grid-cols-3 gap-3"><div class="col-span-2">${VG.field('Party / group', 'party', c.party || '', 'maxlength="80"')}</div>
          <label class="block text-sm font-semibold text-slate-700">Color<input type="color" name="partyColor" value="${c.partyColor}" class="mt-1 w-full h-10 rounded-lg border border-slate-300" /></label></div>
        ${VG.field('Profile image URL (https)', 'avatarUrl', c.avatarUrl || '', 'type="url" placeholder="https://…"')}
        ${VG.textarea('Biography', 'bio', c.bio || '', 3, 'maxlength="600"')}
        ${VG.textarea('Manifesto / platform', 'manifesto', c.manifesto || '', 6, 'maxlength="3000"')}
        <div class="flex justify-end gap-2"><button type="button" class="btn btn-outline" data-action="close-modal">Cancel</button><button type="submit" class="btn btn-primary">Save candidate</button></div>
      </form>`, { wide: true });
  };
  forms['candidate-save'] = async (d) => {
    const body = { name: d.name, party: d.party, partyColor: d.partyColor, avatarUrl: d.avatarUrl, bio: d.bio, manifesto: d.manifesto };
    if (d.id) await api('PUT', `/api/admin/candidates/${d.id}`, body); else await api('POST', `/api/admin/positions/${d.positionId}/candidates`, body);
    VG.closeModal(); VG.toast('Candidate saved.', 'success'); VG.render();
  };
  actions['candidate-delete'] = (el) => VG.confirm({ title: 'Remove candidate?', message: 'This candidate will be removed from the ballot.', confirmLabel: 'Remove', danger: true, action: 'candidate-delete-do', data: { id: el.dataset.id } });
  actions['candidate-delete-do'] = async (el) => { await api('DELETE', `/api/admin/candidates/${el.dataset.id}`); VG.closeModal(); VG.render(); };

  /* ---------- Voters ---------- */
  async function adminVoters() {
    const { voters, openRegistration } = await api('GET', '/api/admin/voters');
    const me = VG.S.user.id;
    return html`
      <div class="flex flex-wrap items-center justify-between gap-3 mb-4">
        <input data-filter="voter-rows" placeholder="Search name, ID, email, department…" class="rounded-lg border border-slate-300 px-3 py-2 text-sm w-full sm:w-80" />
        <div class="flex items-center gap-2">
          <button class="btn btn-outline btn-sm" data-action="toggle-registration" data-open="${openRegistration}">${openRegistration ? 'Open registration: ON' : 'Open registration: OFF'}</button>
          <button class="btn btn-primary btn-sm" data-action="voter-import-form">Import voter roll (CSV)</button>
        </div>
      </div>
      <div class="data-table-wrapper"><table class="data-table"><thead><tr><th>Voter</th><th>Department</th><th>Status</th><th>Ballots</th><th class="text-right">Actions</th></tr></thead>
        <tbody id="voter-rows">
          ${voters.map((v) => html`<tr data-search="${`${v.name} ${v.studentId} ${v.email} ${v.department}`.toLowerCase()}">
            <td><div class="font-semibold">${v.name}</div><div class="text-xs text-slate-500">${v.studentId} · ${v.email}</div></td>
            <td class="text-xs">${v.department}</td>
            <td>${v.role === 'admin' ? html`<span class="badge badge-primary">Admin</span> ` : ''}${v.disabled ? html`<span class="badge badge-danger">Disabled</span>` : v.registered ? html`<span class="badge badge-success">Active</span>` : html`<span class="badge badge-warning">Invited</span>`}</td>
            <td>${v.ballotsCast}</td>
            <td class="text-right whitespace-nowrap space-x-1">${v.id === me ? html`<span class="text-xs text-slate-400">you</span>` : html`
              <button class="btn btn-outline btn-sm" data-action="voter-toggle" data-id="${v.id}" data-disabled="${v.disabled}">${v.disabled ? 'Enable' : 'Disable'}</button>
              <button class="btn btn-ghost btn-sm" data-action="voter-role" data-id="${v.id}" data-role="${v.role === 'admin' ? 'voter' : 'admin'}">${v.role === 'admin' ? 'Make voter' : 'Make admin'}</button>
              ${v.registered ? html`<button class="btn btn-ghost btn-sm" data-action="voter-reset" data-id="${v.id}">Reset password</button>` : ''}`}</td></tr>`)}
        </tbody></table></div>`;
  }
  document.addEventListener('input', (e) => {
    const f = e.target.closest('[data-filter]');
    if (!f) return;
    const q = f.value.toLowerCase();
    document.querySelectorAll(`#${f.dataset.filter} tr`).forEach((tr) => { tr.style.display = tr.dataset.search.includes(q) ? '' : 'none'; });
  });
  actions['toggle-registration'] = async (el) => {
    await api('PUT', '/api/admin/settings', { openRegistration: el.dataset.open !== 'true' });
    VG.render();
  };
  actions['voter-toggle'] = async (el) => { await api('PATCH', `/api/admin/voters/${el.dataset.id}`, { disabled: el.dataset.disabled !== 'true' }); VG.render(); };
  actions['voter-role'] = (el) => VG.confirm({ title: 'Change role?', message: `This account will become ${el.dataset.role === 'admin' ? 'an administrator (and will no longer be able to vote)' : 'a regular voter'}.`, confirmLabel: 'Change role', action: 'voter-role-do', data: { id: el.dataset.id, role: el.dataset.role } });
  actions['voter-role-do'] = async (el) => { await api('PATCH', `/api/admin/voters/${el.dataset.id}`, { role: el.dataset.role }); VG.closeModal(); VG.render(); };
  
      actions['voter-reset'] = (el) => {
        VG.modal(html`
          ${VG.modalHeader('Reset Student Password', 'Set a new password for this student.')}

          <form data-form="voter-reset" class="px-6 py-5 space-y-4">
            <input type="hidden" name="id" value="${el.dataset.id}">

            <label class="block text-sm font-semibold text-slate-700">
              New password
              <input
                type="password"
                name="newPassword"
                required
                minlength="8"
                maxlength="128"
                autocomplete="new-password"
                class="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                placeholder="Enter new password"
              >
            </label>

            <label class="block text-sm font-semibold text-slate-700">
              Confirm new password
              <input
                type="password"
                name="confirmPassword"
                required
                minlength="8"
                maxlength="128"
                autocomplete="new-password"
                class="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                placeholder="Confirm new password"
              >
            </label>

            <p class="text-xs text-slate-500">
              The student's existing password will be replaced.
              They will be signed out of existing sessions.
            </p>

            <div class="flex justify-end gap-2">
              <button type="button" class="btn btn-outline" data-action="close-modal">
                Cancel
              </button>
              <button type="submit" class="btn btn-primary">
                Reset Password
              </button>
            </div>
          </form>
        `);
      };

forms['voter-reset'] = async (d) => {
  if (d.newPassword !== d.confirmPassword) {
    throw new Error('Passwords do not match.');
  }

  if (d.newPassword.length < 8) {
    throw new Error('Password must contain at least 8 characters.');
  }

  await api(
    'POST',
    `/api/admin/voters/${encodeURIComponent(d.id)}/reset-password`,
    { newPassword: d.newPassword }
  );

  VG.closeModal();
  VG.toast('Student password reset successfully!', 'success');
  VG.render();
};

  actions['voter-import-form'] = () => VG.modal(html`
    ${VG.modalHeader('Import voter roll', 'One voter per line: studentId,name,email,department')}
    <form data-form="voter-import" class="px-6 py-5 space-y-4">
      ${VG.textarea('CSV data', 'csv', '', 10, 'required placeholder="S1001,Alex Johnson,alex@uni.edu,Computer Science"')}
      <p class="text-xs text-slate-500">Each voter receives a one-time invite code that they must enter when registering. When registration is set to OFF, only rostered voters can join.</p>
      <div class="flex justify-end gap-2"><button type="button" class="btn btn-outline" data-action="close-modal">Cancel</button><button type="submit" class="btn btn-primary">Import</button></div>
    </form>`, { wide: true });
  forms['voter-import'] = async (d) => {
    const r = await api('POST', '/api/admin/voters/import', d);
    const csv = 'studentId,email,inviteCode\n' + r.invites.map((i) => `${i.studentId},${i.email},${i.inviteCode}`).join('\n');
    VG.modal(html`
      ${VG.modalHeader(`Imported ${r.imported} voters`, `${r.skipped} rows skipped (duplicates or invalid)`)}
      <div class="px-6 py-5 space-y-3 text-sm"><p>Invite codes are shown <strong>only now</strong>. Download them and distribute securely.</p>
        <div class="max-h-60 overflow-y-auto border border-slate-200 rounded-lg"><table class="data-table"><tbody>${r.invites.map((i) => html`<tr><td>${i.studentId}</td><td class="font-mono">${i.inviteCode}</td></tr>`)}</tbody></table></div></div>
      <div class="px-6 py-4 bg-slate-50 border-t flex justify-end gap-2"><a class="btn btn-outline" download="invite-codes.csv" href="data:text/csv;charset=utf-8,${encodeURIComponent(csv)}">Download CSV</a><button class="btn btn-primary" data-action="close-modal">Done</button></div>`);
    VG.render();
  };

  /* ---------- Audit ---------- */
  async function adminAudit() {
    const { audit, ledger } = await api('GET', '/api/admin/audit?limit=300');
    return html`
      <div class="card p-5 mb-6 flex items-center justify-between gap-3 flex-wrap">
        <div><h2 class="font-bold">Ballot ledger integrity</h2><p class="text-sm text-slate-500">Recomputes every SHA-256 link in the chain from the first ballot.</p></div>
        <div class="flex items-center gap-3">${ledgerBadge(ledger)}<button class="btn btn-outline btn-sm" data-action="ledger-verify">Re-verify now</button></div>
      </div>
      <div class="data-table-wrapper"><table class="data-table"><thead><tr><th>Time</th><th>Actor</th><th>Action</th><th>Detail</th></tr></thead>
        <tbody>${audit.map((a) => html`<tr><td class="text-xs whitespace-nowrap">${VG.fmtDate(a.at)}</td><td class="text-xs font-mono">${a.actor}</td><td class="font-semibold text-xs">${a.action}</td><td class="text-xs text-slate-500">${a.detail}</td></tr>`)}</tbody></table></div>`;
  }
  actions['ledger-verify'] = async () => {
    const r = await api('GET', '/api/admin/ledger/verify');
    VG.toast(r.valid ? `Ledger verified: ${r.length} ballots, no tampering detected.` : `INTEGRITY FAILURE at ballot #${r.brokenAt}`, r.valid ? 'success' : 'danger', 6000);
  };
})();
