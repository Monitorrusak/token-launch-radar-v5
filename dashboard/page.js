/* Launch Radar page: paints board.json at once, then recomputes the board here and checks it against board.json. Routes: #/, #/ledger, #/p/<slug>. */
(function () {
const R = Radar, SNAP = RADAR_SNAPSHOT, FILE = RADAR_BOARD, usd = R.usd, D = R.SCENARIO, $ = id => document.getElementById(id), app = $('app'), J = JSON.stringify;
const esc = s => String(s).replace(/[&<>"]/g, c => '&#' + c.charCodeAt(0) + ';'), on = (ev, f) => app.addEventListener(ev, f);
const pct = (x, d = 1) => (x * 100).toFixed(d) + '%', p0 = x => pct(x, 0), f1 = x => x.toFixed(1), f2 = x => x.toFixed(2), f3 = x => x.toFixed(3), x1 = x => '×' + f1(x), p4 = x => x.toPrecision(4), mo = m => (m === null ? 'n/a' : f1(m)), rng = (a, c) => usd(a) + '–' + usd(c).slice(1);
const signed = x => (x < 0 ? '-' : '+') + usd(Math.abs(x)), change = x => (x === null ? 'n/a' : (x > 0 ? '+' : '') + f1(x) + '%'), sf = x => { const i = Math.min(3, Math.floor(Math.log10(x) / 3)); return p4(x / 10 ** (3 * i)) + ('kMB'[i - 1] ?? ''); };
const vs = (a, c, f = x1) => f(a) + ' vs ' + f(c), kept = k => (k ? 'KEPT' : 'not kept');
const START = { q: '', cat: '', chain: '', tier: '', quick: '', call: '', lane: '', sort: 'rank', dir: 1, dep: D.deposit, share: D.share };
let st = { ...START }, view = 'board', base = FILE, proof, priced;
const boardFor = () => (st.dep === D.deposit && st.share === D.share ? base : R.build(SNAP, { deposit: st.dep, share: st.share }, (priced ||= R.price(SNAP))));

// proof: this run equals board.json (ok); each row's factors multiply to its value within rounding (ident), which can fail alone
function check(f) {
  const rs = f.rows, same = rs.map((r, i) => J(r) === J(FILE.rows[i])), equal = same.filter(Boolean).length;
  return { equal,
    ident: rs.filter(r => Math.abs(r.tvl_carried_usd * r.multiple * r.launch_odds / r.implied_value_usd - 1) <= 5e-5 / r.multiple + 5e-5 / r.launch_odds + 1 / r.implied_value_usd).length,
    ok: equal === rs.length && rs.length === FILE.rows.length && Object.keys(f).every(k => k === 'rows' || J(f[k]) === J(FILE[k])) };
}

// the address carries the view: #/?tier=watch&sort=farm.net_per_hour&dir=-1
const query = () => { const q = new URLSearchParams(); for (const k in START) if (st[k] !== START[k]) q.set(k, st[k]); return q.toString(); };
const hash = v => '#/' + (v === 'board' ? '' : v) + (query() ? '?' + query() : ''), VIEWS = { board: drawBoard, ledger: drawLedger };
function route() {
  const [path, q] = location.hash.replace(/^#\/?/, '').split('?'), slug = path.startsWith('p/') ? decodeURIComponent(path.slice(2)) : null;
  if (q !== undefined) { st = { ...START }; for (const [k, v] of new URLSearchParams(q)) if (k in START) st[k] = typeof START[k] === 'number' ? +v : v; }
  view = VIEWS[path] ? path : 'board';
  const b = boardFor();
  $('hl').textContent = `${b.rows.length} pre-token protocols ranked by implied value, farm plans costed at ${usd(b.scenario.deposit)}.`;
  $('meta').textContent = `Snapshot ${b.as_of} · floor ${usd(SNAP.floor_usd)}`;
  slug === null ? VIEWS[view](b) : detail(b, slug);
  app.removeAttribute('aria-busy');
}
function go() { history.replaceState(null, '', hash(view)); route(); }

// filters: a chip's count is taken over the rows that pass every OTHER filter
const TIERS = [['watch', 'Watchlist', r => r.watchlist], ['parent', 'Parent inferred', r => r.parented], ['floor', 'Below the floor', r => !r.watchlist && !r.parented]];
const QUICK = [['up', 'Rising 7d', r => r.change_7d >= 5], ['young', 'Under 6 mo', r => (r.months_no_token ?? 99) < 6], ['guard', 'Odds halved', r => r.guard < 1]];
const CALLS = ['FARM', 'MARGINAL', 'SKIP'].map(c => [c, c, r => r.farm.call === c]), CHIPS = { tier: TIERS, quick: QUICK, call: CALLS };
const COLS = [['rank', 'Rank'], ['name', 'Protocol', 'l'], ['tvl_usd', 'TVL'], ['change_7d', '7d'], ['months_no_token', 'Months'], ['multiple', '× Mult'], ['launch_value_usd', '= Launch'], ['launch_odds', '× Odds'], ['implied_value_usd', '= Implied'], ['farm.net_usd', 'Farm'], ['farm.net_per_hour', '$ / hour']];
const get = (r, p) => p.split('.').reduce((o, k) => o[k], r);
const passes = (r, skip) => { const q = st.q.trim().toLowerCase(); return (!q || r.name.toLowerCase().includes(q) || r.slug.includes(q)) && (!st.cat || r.category === st.cat) && (!st.chain || r.chains.includes(st.chain)) && Object.keys(CHIPS).every(k => k === skip || !st[k] || (CHIPS[k].find(x => x[0] === st[k])?.[2](r) ?? 1)); };
const visible = b => b.rows.filter(r => passes(r)).sort((a, c) => { const x = get(a, st.sort) ?? -999, y = get(c, st.sort) ?? -999; return ((typeof x === 'string' ? x.localeCompare(y) : x - y) || a.rank - c.rank) * st.dir; });
function pick(k, v) {
  if (k === 'clear') st = { ...START };
  else if (k === 'csv' || k === 'json') return save(k === 'json');
  else if (k === 'sort') { st.dir = st.sort === v ? -st.dir : ['rank', 'name'].includes(v) ? 1 : -1; st.sort = v; }
  else st[k] = typeof START[k] === 'number' ? +v : st[k] === v && v ? '' : v;
  go();
}
const chipRow = (k, list) => `<div class="chips">${list.map(([v, t, n]) => `<button data-k="${k}" data-v="${v}" class="${st[k] === v ? 'on' : ''}">${t} <b>${n}</b></button>`).join('')}</div>`;
const chips = (b, k, all) => chipRow(k, [...(all ? [['', all]] : []), ...CHIPS[k]].map(([v, t, f]) => [v, t, b.rows.filter(r => passes(r, k) && (!f || f(r))).length]));
const sel = (k, label, list, all, fmt = x => x) => `<select data-k="${k}" aria-label="${label}">${(all ? [''] : []).concat(list).map(v => `<option value="${esc(v)}"${String(v) === String(st[k]) ? ' selected' : ''}>${v === '' ? all : esc(fmt(v))}</option>`).join('')}</select>`;
const tabs = b => `<nav class="chips">${[['board', 'Pre-token, ranked', b.rows.length], ['ledger', 'Ledger, all protocols', b.ledger.total]].map(([v, t, n]) => `<a class="${view === v ? 'on' : ''}" href="${hash(v)}">${t} <b>${n}</b></a>`).join('')}</nav>`;
const search = () => `<input type="search" id="q" aria-label="Search" placeholder="Search protocol or slug" value="${esc(st.q)}">`;
// table: '<' marks left-aligned columns
const tbl = (cls, cols, rows) => `<table class="${cls}"><tr>${cols.map(c => `<th${c[0] === '<' ? ' class="l"' : ''}>${c.replace('<', '')}</th>`).join('')}</tr>${rows.map(r => `<tr>${r.map((v, i) => `<td${cols[i][0] === '<' ? ' class="l"' : ''}>${v}</td>`).join('')}</tr>`).join('')}</table>`;
const cells = a => `<div class="cells">${a.map(([c, h, big, rest = '']) => `<div class="cell ${c}"><span>${h}</span><b>${big}</b>${rest}</div>`).join('')}</div>`, small = (...t) => t.map(x => `<small>${x}</small>`).join('');

// the evidence strip folds to one line when a filter is on
function strip(b, fold) {
  const L = b.ledger, V = b.value, O = b.odds, P = V.placebo, W = V.scores, H = V.holdout, k = proof, n = b.rows.length, r = b.rows[0], watch = b.rows.filter(r => r.watchlist).length, Z = V.table.find(e => e.kept && e.gain);
  const ok = k && k.ok && k.ident === n && L.accounted.ok && new Set(L.protocols.map(p => p.slug)).size === L.total && watch === L.watchlistTotal, leak = P.noise.kept || P.shuffled.kept.length || O.placebo.kept, word = ok ? 'OK' : k ? 'FAIL' : '…';
  const kd = t => t.table.filter(e => e.kept && e.label).map(e => e.label.replace(/ \(.*/, '')).join(', '), gain = a => a.map(x => '×' + f2(x)).join(' · ');
  const body = cells([[k ? (ok ? 'ok' : 'bad') : '', 'Integrity', `${word} <i>${watch}/${L.watchlistTotal} watchlist ranked</i>`, small(`${L.total} protocols in ${L.lanes.length} lanes, each once: ${L.ranked} ranked · ${L.traded} record a token (${V.families} priced) · ${L.excluded} set aside`,
      k ? `Node run = this page: ${k.equal}/${n} rows (steps included) equal board.json` : 'Recomputing here; board.json shown meanwhile', `Per row, TVL × multiple × odds = value within rounding: ${k ? k.ident + '/' + n : '…'}`)],
    ['', 'Held-out miss, launch value', `${x1(V.miss_wf)} <i>flat ${x1(V.flat_wf)}, walk-forward</i>`, small('miss = e^(mean |ln market cap − ln model price|), fit on older tokens, scored on newer',
      `median ${vs(W.model_wf.median, W.flat_wf.median)} · within ×2: ${vs(W.model_wf.within2, W.flat_wf.within2, p0)} · leave-one-out ${vs(V.miss_cv, V.flat_cv)}`,
      `newest ${V.families - H.fit_n} tokens, terms picked on older: ${vs(H.model.miss, H.flat.miss)} · P25–P75 holds ${p0(V.in_band)} (aim 50)`)],
    [leak ? 'bad' : 'ok', 'Placebo', `${leak ? 'LEAK' : 'rejected'} <i>${P.draws} draws</i>`, small(`A hashed-noise term is ${kept(P.noise.kept)}: gain ${gain(P.noise.gain)}, against ${gain(Z.gain)} for ${Z.label}`,
      `Shuffled caps keep ${P.shuffled.kept.length} terms: ${vs(P.shuffled.wf, P.shuffled.flat_wf)} flat · odds noise ${kept(O.placebo.kept)}: Brier ${f3(O.placebo.cv)}`, `Terms kept: value ${kd(V)}; odds ${kd(O)}.`)],
    [O.auc_cv > 0.5 ? 'ok' : 'bad', 'Odds, held out', `${f3(O.brier_cv)} <i>Brier vs ${f3(O.base_cv)} base</i>`, small(`walk-forward ${vs(O.brier_wf, O.base_wf, f3)} · AUC ${f2(O.auc_cv)} leave-one-out, ${f2(O.auc_wf)} walk-forward`, esc(O.scores))]]);
  return `<details class="proof"${fold ? '' : ' open'}><summary>Evidence: integrity ${word} · ${L.total} protocols each once · walk-forward miss ${vs(V.miss_wf, V.flat_wf)} flat · placebo ${leak ? 'LEAK' : 'rejected'} <u>show</u></summary>${body}
<p class="formula"><b>implied value</b> = <span>TVL</span> × <span>multiple</span> × <span>odds</span> <em>E.g. ${esc(r.name)}: $${sf(r.tvl_carried_usd)} × ${p4(r.launch_value_usd / r.tvl_carried_usd)} × ${p4(r.launch_odds * 100)}% = <strong>$${sf(r.implied_value_usd)}</strong></em></p></details>`;
}

// the board
const head = s => s.slice(0, s.indexOf(': ')).split(' · '), td = (c, m, s) => `<td class="${c}">${m}${s ? `<span class="sub">${s}</span>` : ''}</td>`;
function tr(r) {
  const f = r.farm, u = r.change_7d, ch = r.chains, tag = (c, t) => `<span class="tag ${c}">${t}</span>`;
  return `<tr data-slug="${r.slug}"${r.watchlist ? ' class="w"' : ''}>${td('n', r.rank, r.rank_band.join('–'))}${td('l', `<a href="#/p/${r.slug}">${esc(r.name)}</a>` + (r.parented ? tag('p', 'PARENT?') : '') + (r.twin ? tag('p', '≈' + esc(r.twin)) : '') + (r.thin ? tag('d', 'THIN') : '') + (r.extrapolated ? tag('d', 'EXTRAP') : ''),
    `${r.category} · ${ch.slice(0, 2).join(', ')}${ch.length > 2 ? ' +' + (ch.length - 2) : ''}`)}${td('n', usd(r.tvl_usd))}${td('n ' + (u > 0 ? 'up' : u < 0 ? 'down' : ''), change(u))}${td('n', mo(r.months_no_token))}`
    + td('n', r.multiple.toPrecision(3)) + td('n', usd(r.launch_value_usd)) + td('n', pct(r.launch_odds), [r.guard < 1 && pct(r.hazard) + ' ×½', r.peer_n < 5 && r.peer_n + ' peers'].filter(Boolean).join(' · ')) + td('n val', `<b>${usd(r.implied_value_usd)}</b>`, rng(r.implied_p25_usd, r.implied_p75_usd))
    + `<td class="f"><span class="call ${f.call}">${f.call}</span> ${f.call === 'SKIP' ? 'needs ' + p0(f.breakeven_odds) : signed(f.net_usd) + ' net'}<span class="sub">${f.chain} · ${usd(f.fees_usd)} fees · ${f1(f.hands_on_hours)} h · ${r.farm_steps.length} steps</span></td>`
    + td('n ' + (f.net_per_hour > 0 ? 'up' : 'mute'), signed(f.net_per_hour), `best ${usd(f.best_deposit)} ${f.best.call}`) + '</tr>';
}
function drawBoard(b) {
  const rows = visible(b), col = COLS.find(c => c[0] === st.sort) || COLS[0], chains = new Map(), F = b.farm, rt = F.risk_tiers, rate = rt.tvl.map(t => t[1]), top = Math.max(...rate), name = k => st[k] && CHIPS[k].find(x => x[0] === st[k])?.[1], cc = o => CALLS.map(c => o[c[0]]).join(' / ');
  const act = [st.q && `“${st.q}”`, name('tier'), st.cat, st.chain, name('quick'), name('call')].filter(Boolean), th = c => `<th data-k="sort" data-v="${c[0]}" class="${c[2] || ''}${c === col ? ' sorted' : ''}">${c[1]}${c === col ? (st.dir > 0 ? ' ▲' : ' ▼') : ''}</th>`;
  for (const r of b.rows) for (const c of r.chains) chains.set(c, (chains.get(c) || 0) + 1);
  app.innerHTML = strip(b, act.length) + `<div class="controls">${tabs(b)}${search()}${sel('cat', 'Category', [...new Set(b.rows.map(r => r.category))].sort(), 'All categories')}${chips(b, 'tier', 'All ranked')}</div>
<div class="controls">${sel('chain', 'Chain', [...chains.keys()].sort((x, y) => chains.get(y) - chains.get(x) || (x < y ? -1 : 1)), 'All chains', c => `${c} (${chains.get(c)})`)}${chips(b, 'quick')}${chips(b, 'call', 'Any call')}
<label>Deposit ${sel('dep', 'Deposit', F.tiers, 0, usd)}</label><label>Drop share ${sel('share', 'Drop share', F.shares, 0, p0)}</label><button data-k="csv">CSV</button><button data-k="json">JSON</button>${query() ? '<button data-k="clear">Clear</button>' : ''}</div>
<div class="caption"><span>Showing <b>${rows.length} of ${b.rows.length}</b>${act.length ? ' · <b>' + esc(act.join(' + ')) + '</b>' : ''} · sorted by <b>${col[1].replace(/^[×=] /, '')} ${st.dir > 0 ? '▲' : '▼'}</b></span>
<span>FARM / MARGINAL / SKIP at ${usd(b.scenario.deposit)}: ${cc(F.calls)} · at each protocol's best size: ${cc(F.best_calls)} · ${F.loss_at_any_size} lose at any size (drop below holding plus expected loss)</span></div>
<div class="tablewrap"><table><thead><tr>${COLS.map(th).join('')}</tr></thead><tbody>${rows.map(tr).join('')}</tbody></table>${rows.length ? '' : '<p class="note pad">No protocol matches every filter.</p>'}</div>
<p class="fine"><b>Calls</b> FARM: net above $0 and $${R.FARM_PER_HOUR} an hour, odds ${F.cover_min}× break-even, TVL not down 20% in 7 days · MARGINAL: net above $0 · SKIP: the rest. <b>Costs</b> expected loss ${pct(Math.min(...rate))}–${pct(top)} a year by TVL, +${pct(rt.young[1])} under ${rt.young[0]} months, +${pct(rt.fall[1])} if TVL fell ${-rt.fall[0]}%, at most ${pct(top + rt.young[1] + rt.fall[1])}; holding 0.2–0.5%; ${p0(D.billRate)} T-bill; gas on 5 priced chains, 3 cents elsewhere; deposit cap ${pct(F.cap_share, 2)} of TVL. <b>Marks</b> green edge: watchlist · PARENT?: parent inferred · ≈TOKEN: traded sibling · both halve the odds · THIN: rank rests on a default · EXTRAP: TVL beyond the fit.</p>`;
}

// all 758 protocols, each in one lane, and the watchlist rule step by step
function drawLedger(b) {
  const L = b.ledger, W = L.watchlist_check, q = st.q.trim().toLowerCase(), lane = id => L.lanes.find(l => l.id === id), rows = L.protocols.filter(p => (!st.lane || p.lane === st.lane) && (!q || (p.name + p.slug + p.reason).toLowerCase().includes(q)));
  app.innerHTML = strip(b, true) + `<div class="controls">${tabs(b)}${search()}</div><div class="controls">${chipRow('lane', [['', 'All lanes', L.total], ...L.lanes.map(l => [l.id, l.label, l.count])])}</div>
${cells(W.funnel.map(s => ['', s.step, s.count]))}<p class="fine">${W.unchecked}</p>
<div class="caption"><span>Showing <b>${rows.length} of ${L.total}</b>${st.lane ? ' · ' + esc(lane(st.lane).rule) : ''}</span></div>
<div class="tablewrap">${tbl('led', ['<Protocol', '<Lane', '<Reason', '<Category', 'TVL'], rows.map(p => [`${esc(p.name)} <span class="dim">${p.slug}</span>`, lane(p.lane).label, esc(p.reason), esc(p.category), usd(p.tvl_usd)]))}</div>`;
}

function save(json) {
  const K = [...COLS.map(c => c[0]), 'slug', 'category', 'farm.chain', 'farm.call', 'farm.best_deposit', 'farm.best.call'], rows = visible(boardFor()), a = document.createElement('a');
  const csv = [[...K, 'farm_steps'], ...rows.map(r => [...K.map(k => get(r, k)), r.farm_steps.join(' | ')])].map(l => l.map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
  a.href = URL.createObjectURL(new Blob([json ? J(rows, null, 1) : csv])); a.download = `radar-${rows.length}-rows.${json ? 'json' : 'csv'}`; a.click();
}

// data-k names the state key, data-v (or a select's value) the new value
on('click', e => { const t = e.target.closest('[data-k]'), row = e.target.closest('tr[data-slug]'); if (t) { if (t.tagName !== 'SELECT') pick(t.dataset.k, t.dataset.v); } else if (row && !e.target.closest('a')) location.hash = '#/p/' + row.dataset.slug; });
on('change', e => { if (e.target.dataset.k) pick(e.target.dataset.k, e.target.value); });
on('input', e => { if (e.target.id === 'q') { st.q = e.target.value; go(); const q = $('q'); q.focus(); q.setSelectionRange(q.value.length, q.value.length); } });

// one protocol
function detail(b, slug) {
  const r = b.rows.find(x => x.slug === slug), V = b.value, F = b.farm;
  if (!r) { app.innerHTML = `<p class="note pad"><a href="${hash('board')}">← Board</a> · ${esc(slug)} is not a ranked protocol</p>`; return; }
  const p = SNAP.protocols.find(x => x.slug === slug), f = r.farm, px = pct(r.peers_with_token_now), py = pct(r.peers_with_token_later), call = (c, t) => `<span class="call ${c}">${t}</span>`;
  const parts = (l, t, what) => l.map(e => (e.key === 'base' ? what : t.table.find(x => x.key === e.key).label) + ' ×' + f2(e.factor)).join(' · ');
  const line = (a, v, n) => `<tr><td class="l">${a}</td><td class="n">${v}</td><td class="l why">${n}</td></tr>`;
  app.innerHTML = `<p class="crumbs"><a href="${hash('board')}">← Board${query() ? ' (filters kept)' : ''}</a></p>
<section class="hero"><div><div class="eyebrow">#${r.rank} of ${b.rows.length} · ${r.category} · ${esc(r.lane_reason)} · ${p.chains.join(', ')}</div>
<h2>${esc(r.name)} ${call(f.call, f.call + ' ' + signed(f.net_usd))} ${call(f.best.call, 'best ' + usd(f.best_deposit) + ': ' + f.best.call + ' ' + signed(f.best.net_usd))}</h2><div class="mute">no token on DefiLlama (<span class="mono">${r.slug}</span>), tracked since ${p.listed_at || 'an unreported date: age guessed'}</div></div>
<div class="worth"><div class="eyebrow">Implied value</div><div class="big">${usd(r.implied_value_usd)}</div><div class="mono mute">${usd(r.launch_value_usd)} if launched × ${pct(r.launch_odds)} odds · P25–P75 ${rng(r.implied_p25_usd, r.implied_p75_usd)}</div><div class="mono mute">rank ${r.rank_band.join('–')} in ${b.boot} refits</div></div></section>
<section class="card"><h2>How ${usd(r.implied_value_usd)} follows from the snapshot</h2><table class="wf">
${line('TVL today', usd(p.tvl_usd), `DefiLlama ${b.as_of}: ${change(p.change_7d)} in 7 days${V.carry.used ? ', carried 4 weeks' : '; carrying it forward failed the held-out test'}`)}
${line('Multiple ×' + r.multiple.toFixed(3), '', parts(r.value_factors, V, 'base') + ' (market cap per dollar of TVL)')}
${line('If launched', usd(r.launch_value_usd), `${usd(r.tvl_carried_usd)} × ${r.multiple.toFixed(3)} · P25–P75 ${rng(r.launch_p25_usd, r.launch_p75_usd)}`)}
${line('Odds ×' + pct(r.launch_odds), '', `${px} of peers record a token at ${mo(r.months_no_token)} months (${parts(r.odds_factors, b.odds, 'base odds')}), ${py} 12 months on: (${py} − ${px}) / (1 − ${px}) = ${pct(r.hazard)}${r.guard < 1 ? ' × ' + r.guard + (r.twin ? ' (traded sibling ' + esc(r.twin) + ')' : ' (inferred parent)') : ''}; ${r.peer_n} similar peers`)}
${line('Implied value', usd(r.implied_value_usd), `${usd(r.launch_value_usd)} × ${pct(r.launch_odds)}; the band is the held-out multiple miss only`)}</table></section>
<section class="card"><h2>Farm plan <span>${usd(b.scenario.deposit)} on ${f.chain}, ${p0(b.scenario.share)} of the launch to depositors, ${b.scenario.months} months, deposit capped at ${usd(f.cap_usd)}</span></h2>
<div class="mix">${tbl('grid', ['<Net by deposit', ...F.shares.map(s => p0(s) + ' drop')], f.net_grid.map((n, i) => [usd(F.tiers[i]) + (F.tiers[i] === f.best_deposit ? ' best' : ''), ...n.map(x => `<span class="${x > 0 ? 'up' : 'mute'}">${signed(x)}</span>`)]))}<ul class="dates">${f.schedule.map(s => `<li><b>${s.date}</b> ${esc(s.what)}</li>`).join('')}</ul></div>
<ol class="steps">${r.farm_steps.map(s => { const [n, ...h] = head(s); return `<li><b>${esc(n)}</b> <u>${esc(h.join(' · '))}</u> ${esc(s.slice(s.indexOf(': ') + 2))}</li>`; }).join('')}</ol></section>`;
  app.scrollTop = 0;
}

// start: paint board.json, then recompute here and check
onhashchange = route;
route();
setTimeout(() => { base = R.build(SNAP, null, (priced ||= R.price(SNAP))); proof = check(base); route(); }, 30);
})();
