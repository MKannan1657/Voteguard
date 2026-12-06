'use strict';
/* Dependency-free charts (HTML/SVG). All text is escaped by the html`` helper. */
(() => {
  const { html } = VG;

  VG.charts = {
    bars(position) {
      const sorted = [...position.candidates].sort((a, b) => b.votes - a.votes);
      const leaderId = position.total > 0 && sorted[0] && sorted[0].votes > 0 && (!sorted[1] || sorted[0].votes > sorted[1].votes) ? sorted[0].id : null;
      const pct = (v) => (position.total ? ((v / position.total) * 100).toFixed(1) : '0.0');
      return html`
        <div class="space-y-3">
          ${sorted.map((c, i) => html`
            <div class="p-4 rounded-xl border border-slate-200 bg-white">
              <div class="flex items-center justify-between gap-3 mb-2">
                <div class="flex items-center gap-3 min-w-0">
                  <span class="w-6 h-6 shrink-0 flex items-center justify-center rounded-full text-xs font-bold ${i === 0 && c.votes > 0 ? 'bg-amber-100 text-amber-800 border border-amber-300' : 'bg-slate-100 text-slate-600'}">${i + 1}</span>
                  <img src="${VG.avatarUrl(c)}" alt="${c.name}" class="w-10 h-10 rounded-full object-cover border border-slate-200" />
                  <div class="min-w-0">
                    <div class="flex items-center gap-2 flex-wrap">
                      <h4 class="font-bold text-slate-800 text-sm truncate">${c.name}</h4>
                      ${leaderId === c.id ? html`<span class="badge badge-warning">👑 Leading</span>` : ''}
                    </div>
                    <p class="text-xs text-slate-500">${c.party}</p>
                  </div>
                </div>
                <div class="text-right shrink-0">
                  <div class="text-lg font-black text-slate-900">${c.votes.toLocaleString()}</div>
                  <div class="text-xs text-slate-500 font-semibold">${pct(c.votes)}%</div>
                </div>
              </div>
              <div class="w-full bg-slate-100 h-3 rounded-full overflow-hidden" role="img" aria-label="${c.name}: ${pct(c.votes)} percent">
                <div class="h-full rounded-full" style="width:${pct(c.votes)}%;background-color:${/^#[0-9a-f]{6}$/i.test(c.partyColor) ? c.partyColor : '#4f46e5'};transition:width .7s ease-out"></div>
              </div>
            </div>`)}
          <div class="flex justify-between text-xs text-slate-500 px-1 pt-1 border-t border-slate-100">
            <span>Ballots in this race: <strong>${position.total.toLocaleString()}</strong></span>
            <span>Abstentions: <strong>${position.abstain.toLocaleString()}</strong></span>
          </div>
        </div>`;
    },

    donut(turnout) {
      const r = 64, circ = 2 * Math.PI * r;
      const pct = Math.min(Math.max(Number(turnout.percent) || 0, 0), 100);
      return html`
        <div class="flex flex-col sm:flex-row items-center gap-6 p-6 bg-slate-900 text-white rounded-2xl shadow-lg">
          <div class="relative w-36 h-36 flex items-center justify-center shrink-0">
            <svg class="w-full h-full -rotate-90" viewBox="0 0 160 160" role="img" aria-label="Turnout ${pct} percent">
              <circle cx="80" cy="80" r="${r}" stroke="#334155" stroke-width="14" fill="transparent" />
              <circle cx="80" cy="80" r="${r}" stroke="#10b981" stroke-width="14" stroke-linecap="round" fill="transparent"
                stroke-dasharray="${circ}" stroke-dashoffset="${circ - (pct / 100) * circ}" style="transition:stroke-dashoffset 1s ease-in-out" />
            </svg>
            <div class="absolute text-center">
              <div class="text-2xl font-black">${pct}%</div>
              <div class="text-[10px] text-emerald-400 font-bold uppercase tracking-wider">Turnout</div>
            </div>
          </div>
          <div class="space-y-2 text-center sm:text-left">
            <h3 class="text-lg font-bold">Voter participation</h3>
            <p class="text-sm text-slate-300"><strong class="text-emerald-400">${turnout.voters.toLocaleString()}</strong> of <strong>${turnout.eligible.toLocaleString()}</strong> eligible voters have cast at least one ballot.</p>
          </div>
        </div>`;
    }
  };
})();
