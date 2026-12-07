/* Launch Radar page: recomputes the board from RADAR_SNAPSHOT (Radar.build), checks it against RADAR_BOARD, draws every view from it.
   Routes: #/ (filters ride in the query), #/traded, #/aside, #/p/<slug>. */
(function () {
'use strict';
const R = window.Radar, SNAP = window.RADAR_SNAPSHOT, FILE = window.RADAR_BOARD, usd = R.usd, D = R.SCENARIO, app = document.getElementById('app'), $ = (id) => document.getElementById(id), J = JSON.stringify;
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => '&#' + c.charCodeAt(0) + ';'), on = (ev, f) => app.addEventListener(ev, f, ev === 'scroll');
const pct = (x, d = 1) => (x * 100).toFixed(d) + '%', f1 = (x) => x.toFixed(1), x1 = (x) => '×' + f1(x), p4 = (x) => x.toPrecision(4), mo = (m) => (m === null ? 'n/a' : f1(m)), rng = (a, c) => usd(a) + '–' + usd(c).slice(1);
const signed = (x) => (x < 0 ? '-' : '+') + usd(Math.abs(x)), change = (x) => (x === null ? 'n/a' : (x > 0 ? '+' : '') + f1(x) + '%'), sf = (x) => { const i = Math.min(3, Math.floor(Math.log10(x) / 3)); return i ? p4(x / 10 ** (3 * i)) + 'kMB'[i - 1] : p4(x); };
const START = { q: '', cat: '', chain: '', tier: '', quick: '', call: '', open: '', sort: 'rank', dir: 1, dep: D.deposit, share: D.share };
let st = { ...START }, view = 'board', base, proof, built, scroll = 0;
const PRICED = R.price(SNAP);
/** The board at the scenario in the address (the default one is board.json's). */
function boardFor() { const key = st.dep + '/' + st.share; if (st.dep === D.deposit && st.share === D.share) return base; if (!built || built.key !== key) built = { key, b: R.build(SNAP, { deposit: st.dep, share: st.share }, PRICED) }; return built.b; }

/** The page's proof: this run equals the Node run (ok), and each row's stored factors multiply to its implied value within rounding (ident), which can fail alone. */
function checkBoard(f) {
  const rs = f.rows, L = f.ledger, same = rs.map((r, i) => J(r) === J(FILE.rows[i])), watch = rs.filter((r) => r.watchlist).length, equal = same.filter(Boolean).length;
  return { equal, watch, steps: rs.reduce((n, r, i) => n + (same[i] ? r.farm_steps.length : 0), 0),
    ident: rs.filter((r) => Math.abs(r.tvl_carried_usd * r.multiple * r.launch_odds / r.implied_value_usd - 1) <= 5e-5 / r.multiple + 5e-5 / r.launch_odds + 1 / r.implied_value_usd).length,
    ok: equal === rs.length && rs.length === FILE.rows.length && Object.keys(f).every((k) => k === 'rows' || J(f[k]) === J(FILE[k])) && watch === L.watchlistTotal && L.ranked + L.traded + L.excluded === L.total
      && rs.every((r, i) => r.rank === i + 1 && r.implied_value_usd > 0 && (!i || r.implied_value_usd <= rs[i - 1].implied_value_usd)) };
}

// the address carries the view: #/?tier=watch&sort=farm.net_per_hour&dir=-1
const query = () => { const q = new URLSearchParams(); for (const k in START) if (st[k] !== START[k]) q.set(k, st[k]); return q.toString(); };
const back = () => '#/' + (query() ? '?' + query() : ''), VIEWS = { board: drawBoard, traded: drawList, aside: drawList };
function route() {
  const [path, q] = location.hash.replace(/^#\/?/, '').split('?'), slug = path.startsWith('p/') ? decodeURIComponent(path.slice(2)) : null;
  if (q !== undefined) { const p = new URLSearchParams(q); st = { ...START }; for (const k in START) if (p.has(k)) st[k] = typeof START[k] === 'number' ? +p.get(k) : p.get(k); }
  view = VIEWS[path] ? path : 'board';
  const b = boardFor(), r = b.rows[0], t = b.rows.reduce((a, c) => (c.farm.net_per_hour > a.farm.net_per_hour ? c : a));
  $('hl').textContent = `${b.rows.length} pre-token protocols ranked by implied value. #1 ${r.name}, ${usd(r.implied_value_usd)}. Best farm per hour: ${t.name}, ${signed(t.farm.net_per_hour)}/h (${t.farm.call}).`;
  $('meta').textContent = `Snapshot ${b.as_of} · floor ${usd(SNAP.floor_usd)}`;
  slug === null ? VIEWS[view](b) : detail(b, slug);
  app.removeAttribute('aria-busy');
}
function go(reset) { if (reset) scroll = 0; history.replaceState(null, '', '#/' + (view === 'board' ? '' : view) + (query() ? '?' + query() : '')); route(); }

// filters: a chip's count is taken over the rows that pass every OTHER filter
const TIERS = [['watch', 'Watchlist', (r) => r.watchlist], ['parent', 'Parent inferred', (r) => r.parented], ['floor', 'Below the floor', (r) => !r.watchlist && !r.parented]];
const QUICK = [['up', 'Rising 7d', (r) => r.change_7d >= 5], ['young', 'Under 6 mo', (r) => (r.months_no_token ?? 99) < 6], ['guard', 'Odds halved', (r) => r.guard < 1]];
const CALLS = ['FARM', 'MARGINAL', 'SKIP'].map((c) => [c, c, (r) => r.farm.call === c]), CHIPS = { tier: TIERS, quick: QUICK, call: CALLS };
const COLS = [['rank', 'Rank'], ['name', 'Protocol', 'l'], ['tvl_usd', 'TVL'], ['change_7d', '7d'], ['months_no_token', 'Months'], ['multiple', '× Mult'], ['launch_value_usd', '= Launch'], ['launch_odds', '× Odds'], ['implied_value_usd', '= Implied'], ['farm.net_usd', 'Farm'], ['farm.net_per_hour', '$ / hour']];
const get = (r, p) => p.split('.').reduce((o, k) => o[k], r);
const passes = (r, skip) => { const q = st.q.trim().toLowerCase(); return (!q || r.name.toLowerCase().includes(q) || r.slug.includes(q)) && (!st.cat || r.category === st.cat) && (!st.chain || r.chains.includes(st.chain)) && Object.keys(CHIPS).every((k) => k === skip || !st[k] || CHIPS[k].find((x) => x[0] === st[k])[2](r)); };
/** The rows in view, sorted by the chosen column. */
const visible = (b) => b.rows.filter((r) => passes(r)).sort((a, c) => { const x = get(a, st.sort) ?? -999, y = get(c, st.sort) ?? -999; return ((typeof x === 'string' ? x.localeCompare(y) : x - y) || a.rank - c.rank) * st.dir; });
function pick(k, v) {
  if (k === 'clear') st = { ...START };
  else if (k === 'csv' || k === 'json') return save(k === 'json');
  else if (k === 'sort') { st.dir = st.sort === v ? -st.dir : ['rank', 'name'].includes(v) ? 1 : -1; st.sort = v; }
  else st[k] = typeof START[k] === 'number' ? +v : st[k] === v && v ? '' : v;
  go(!['dep', 'share', 'open'].includes(k));
}
const chips = (b, k, all) => `<div class="chips">${(all ? [['', all, () => true]] : []).concat(CHIPS[k]).map(([v, t, f]) => `<button data-k="${k}" data-v="${v}" class="${st[k] === v ? 'on' : ''}">${t} <b>${b.rows.filter((r) => passes(r, k) && f(r)).length}</b></button>`).join('')}</div>`;
const sel = (k, label, list, all, fmt = (x) => x) => `<select data-k="${k}" aria-label="${label}">${(all ? [''] : []).concat(list).map((v) => `<option value="${esc(v)}"${String(v) === String(st[k]) ? ' selected' : ''}>${v === '' ? all : esc(fmt(v))}</option>`).join('')}</select>`;
const TABS = [['board', 'Pre-token, ranked', (b) => b.rows.length], ['traded', 'Token trades', (b) => `${b.ledger.traded} · ${b.value.families} priced`], ['aside', 'Set aside', (b) => b.ledger.excluded]];
const tabs = (b) => `<nav class="chips">${TABS.map(([v, t, n]) => `<a class="${view === v ? 'on' : ''}" href="#/${v === 'board' ? (query() ? '?' + query() : '') : v}">${t} <b>${n(b)}</b></a>`).join('')}</nav>`;
const search = () => `<input type="search" id="q" aria-label="Search" placeholder="Search protocol or slug" value="${esc(st.q)}">`;
/** A table from header strings (a leading < aligns that column left) and rows of ready cells. */
const tbl = (cls, cols, rows) => `<table class="${cls}"><tr>${cols.map((c) => `<th${c[0] === '<' ? ' class="l"' : ''}>${c.replace('<', '')}</th>`).join('')}</tr>${rows.map((r) => `<tr>${r.map((v, i) => `<td${cols[i][0] === '<' ? ' class="l"' : ''}>${v}</td>`).join('')}</tr>`).join('')}</table>`;

// the evidence strip folds to one line when a filter is on, so more rows show
function strip(b, fold) {
  const k = proof, L = b.ledger, V = b.value, O = b.odds, n = b.rows.length, ok = k.ok && k.ident === n, r = b.rows[0], s = (t) => `<small>${t}</small>`, plc = V.placebo, auc = O.auc_cv, kd = (t) => t.table.filter((e) => e.kept && e.label).map((e) => e.label.replace(/ \(.*/, '')).join(', ');
  const seg = [[L.ranked, 'gold'], [L.traded, 'mid'], [L.excluded, 'dim']].map(([c, v]) => `<i style="flex:${c};background:var(--${v})"></i>`).join('');
  const cells = [[ok ? 'ok' : 'bad', 'Integrity', `${ok ? 'OK' : 'FAIL'} <i>${k.watch}/${L.watchlistTotal} watchlist ranked, +${L.ranked - k.watch} more</i>`,
      `<div class="seg">${seg}</div>${s(`${L.total} protocols, each once: ${L.ranked} ranked · ${L.traded} record a token (${V.families} priced tokens) · ${L.excluded} set aside`)}${s(`Node run = this page: ${k.equal}/${n} rows, ${k.steps.toLocaleString('en-US')} steps equal board.json`)}${s(`Per row, TVL carried × multiple × odds = implied value within rounding: ${k.ident}/${n}`)}`],
    ['', 'Held-out miss, launch value', `${x1(V.miss_cv)} <i>flat multiple ${x1(V.flat_cv)}</i>`, s('miss = e^(mean |ln market cap − ln model price|), each traded token left out of its own fit') + s(`P25–P75 band holds ${pct(V.in_band, 0)} of walk-forward misses (target 50%) · odds Brier ${O.brier_cv.toFixed(3)} vs ${O.base_cv.toFixed(3)} base`)],
    plc != null && [plc >= V.flat_cv ? 'ok' : 'bad', 'Placebo, shuffled caps', `${x1(plc)} <i>${plc >= V.flat_cv ? 'fails, as it must' : 'LEAK: beats flat'}</i>`, s('the same fit on shuffled market caps must miss at least as much as the flat multiple')],
    auc != null && [auc > 0.5 ? 'ok' : 'bad', 'Odds AUC, held out', `${auc.toFixed(2)} <i>walk-forward ${(O.auc_wf ?? NaN).toFixed(2)}</i>`, s('0.50 is a coin')]].filter(Boolean);
  return `<details class="proof"${fold ? '' : ' open'}><summary>Evidence: integrity ${ok ? 'OK' : 'FAIL'} · watchlist ${k.watch}/${L.watchlistTotal} · ${L.total} protocols each once · held-out miss ${x1(V.miss_cv)} against ${x1(V.flat_cv)} flat <u>show</u></summary>
  <div class="cells">${cells.map(([c, h, big, rest]) => `<div class="cell ${c}"><span>${h}</span><b>${big}</b>${rest}</div>`).join('')}</div>
  <p class="formula"><b>implied value</b> = <span>TVL</span> × <span>7-day carry</span> × <span>multiple</span> × <span>odds from months recorded without a token</span>
  <em>e.g. ${esc(r.name)}: $${sf(r.tvl_usd)} × ${p4(r.tvl_carried_usd / r.tvl_usd)} × ${p4(r.launch_value_usd / r.tvl_carried_usd)} × ${p4(r.launch_odds * 100)}% = <strong>$${sf(r.implied_value_usd)}</strong></em></p>
  <p class="fine">A term stays only if it lowers both held-out misses (leave-one-out, walk-forward). Value keeps ${kd(V)}; odds keep ${kd(O)}.${O.age_monotone == null ? '' : ' Odds rise with age: ' + (O.age_monotone ? 'yes' : 'NO') + '.'} <b>Assumed, not in the snapshot:</b> the Deposit and Drop share below (default ${usd(D.deposit)}, ${pct(D.share, 0)}), ${D.months} months, gas by chain, a hack or depeg loss of 0.3–1.2% a year, a holding cost of 0.2–0.5% a year, a ${pct(D.billRate, 0)} T-bill; no taxes or KYC fees.</p></details>`;
}

// the board
const head = (s) => s.slice(0, s.indexOf(': ')).split(' · '), td = (c, m, s) => `<td class="${c}">${m}${s ? `<span class="sub">${s}</span>` : ''}</td>`;
const xrow = (r) => `<tr class="x"><td colspan="11"><ol class="xs">${r.farm_steps.map((s) => { const [n, ...h] = head(s); return `<li><b>${esc(n)}</b> ${esc(h.join(' · ').replace(/ (hands-on|elapsed)/g, ''))}</li>`; }).join('')}</ol></td></tr>`;
function tr(r, maxV) {
  const f = r.farm, u = r.change_7d, ch = r.chains, tag = (c, t) => `<span class="tag ${c}">${t}</span>`, w = Math.max(3, Math.round(Math.log(r.implied_value_usd / 3e5) / Math.log(maxV / 3e5) * 36)), open = st.open === r.slug;
  return `<tr data-slug="${r.slug}"${r.watchlist ? ' class="w"' : ''}>${td('n', r.rank, r.rank_band.join('–'))}${td('l', `<a href="#/p/${r.slug}">${esc(r.name)}</a>` + (r.parented ? tag('p', 'PARENT?') : '') + (r.twin ? tag('p', '≈' + esc(r.twin)) : '') + (r.months_no_token === null ? tag('d', 'NO DATE') : '') + (r.thin ? tag('d', 'THIN') : '') + (r.extrapolated ? tag('d', 'EXTRAP') : ''),
    `${r.category} · ${ch.slice(0, 2).join(', ')}${ch.length > 2 ? ' +' + (ch.length - 2) : ''}`)}${td('n', usd(r.tvl_usd))}${td('n ' + (u > 0 ? 'up' : u < 0 ? 'down' : ''), change(u), '×' + (r.tvl_carried_usd / r.tvl_usd).toFixed(3))}${td('n', mo(r.months_no_token))}`
    + td('n', r.multiple.toPrecision(3)) + td('n', usd(r.launch_value_usd)) + td('n', pct(r.launch_odds), r.guard < 1 ? pct(r.hazard) + ' ×½' : '') + td('n val', `<i style="width:${w}px"></i><b>${usd(r.implied_value_usd)}</b>`, rng(r.implied_p25_usd, r.implied_p75_usd))
    + `<td class="f" data-k="open" data-v="${r.slug}"><span class="call ${f.call}">${f.call}</span> ${f.call === 'SKIP' ? 'needs ' + pct(f.breakeven_odds, 0) + ' odds' : signed(f.net_usd).replace(/\.\d\d$/, '') + ' net'} <u>${open ? '▾' : '▸'} ${r.farm_steps.length} steps</u><span class="sub">${f.chain} · ${usd(f.fees_usd)} fees · ${f1(f.hands_on_hours)} h hands-on</span></td>`
    + td('n ' + (f.net_per_hour > 0 ? 'up' : 'mute'), signed(f.net_per_hour), f.best_deposit ? 'best ' + usd(f.best_deposit) : '') + '</tr>' + (open ? xrow(r) : '');
}
function drawBoard(b) {
  const rows = visible(b), col = COLS.find((c) => c[0] === st.sort), chains = new Map(), best = [...rows].sort((a, c) => c.farm.net_per_hour - a.farm.net_per_hour).slice(0, 4), name = (k) => st[k] && CHIPS[k].find((x) => x[0] === st[k])[1];
  const act = [st.q && `“${st.q}”`, name('tier'), st.cat, st.chain, name('quick'), name('call')].filter(Boolean), th = (c) => `<th data-k="sort" data-v="${c[0]}" tabindex="0" class="${c[2] || ''}${c === col ? ' sorted" aria-sort="' + (st.dir > 0 ? 'ascending' : 'descending') : ''}">${c[1]}${c === col ? (st.dir > 0 ? ' ▲' : ' ▼') : ''}</th>`;
  for (const r of b.rows) for (const c of r.chains) chains.set(c, (chains.get(c) || 0) + 1);
  app.innerHTML = strip(b, act.length) + `<div class="controls">${tabs(b)}${search()}${sel('cat', 'Category', [...new Set(b.rows.map((r) => r.category))].sort(), 'All categories')}${chips(b, 'tier', 'All ranked')}</div>
  <div class="controls">${sel('chain', 'Chain', [...chains.keys()].sort((x, y) => chains.get(y) - chains.get(x) || (x < y ? -1 : 1)), 'All chains', (c) => `${c} (${chains.get(c)})`)}${chips(b, 'quick')}${chips(b, 'call', 'Any call')}
  <label>Deposit ${sel('dep', 'Deposit', [1000, 5000, 10000, 25000, 50000], 0, usd)}</label><label>Drop share ${sel('share', 'Drop share', [0.05, 0.1, 0.15], 0, (x) => pct(x, 0))}</label><button data-k="csv">CSV</button><button data-k="json">JSON</button>${query() ? '<button data-k="clear">Clear</button>' : ''}</div>
  <div class="caption"><span>Showing <b>${rows.length} of ${b.rows.length}</b>${act.length ? ' · <b>' + esc(act.join(' + ')) + '</b>' : ''} · sorted by <b>${col[1].replace(/^[×=] /, '')} ${st.dir > 0 ? '▲' : '▼'}</b></span>
  <span>Best $ / hour in view: ${best.map((r) => `<a href="#/p/${r.slug}">${esc(r.name)}</a> <i class="call ${r.farm.call}">${r.farm.call}</i> ${signed(r.farm.net_per_hour)}`).join(' · ')}</span></div>
  <div class="tablewrap" id="wrap"><table><thead><tr>${COLS.map(th).join('')}</tr></thead><tbody>${rows.map((r) => tr(r, b.rows[0].implied_value_usd)).join('')}</tbody></table>${rows.length ? '' : '<p class="note pad">No protocol matches every filter.</p>'}</div>
  <p class="fine"><b>Calls</b> FARM: net above $0 at $${R.FARM_PER_HOUR} an hour or more, TVL not down 20% in a week · MARGINAL: net above $0 · SKIP: $0 or less. <b>Marks</b> green edge: on the watchlist · PARENT?: a parent is inferred · ≈TOKEN: a traded token shares the name (each halves the odds) · NO DATE: age guessed · THIN, EXTRAP: few peers, outside the traded range. A claim from the snapshot, not advice.</p>`;
  $('wrap').scrollTop = scroll;
}

/** The two lists behind the board: tokens that already trade (they set the price curve) and protocols a house rule sets aside. */
function drawList(b) {
  const q = st.q.trim().toLowerCase(), has = (...s) => !q || s.some((x) => x.toLowerCase().includes(q)), L = b.ledger, tk = view === 'traded';
  const rows = tk ? b.value.peers.filter((f) => has(f.name, f.key)).sort((x, y) => y.mcap - x.mcap).map((f) => [f.key, esc(f.name), f.category, usd(f.tvl), usd(f.mcap), usd(f.fit), x1(Math.exp(Math.abs(Math.log(f.mcap / f.fit))))])
    : L.setAside.filter((p) => has(p.name, p.slug, p.reason)).map((p) => [`${esc(p.name)} <span class="dim">${p.slug}</span>`, p.reason, p.category, usd(p.tvl_usd)]);
  app.innerHTML = strip(b, false) + `<div class="controls">${tabs(b)}${search()}</div>
  <div class="caption"><span>Showing <b>${rows.length} of ${tk ? b.value.families : L.excluded}</b> ${tk ? `priced tokens: ${L.traded} protocols record a token, ${L.tradedPriced} have a market cap and group into these, ${L.traded - L.tradedPriced} carry none. They set the price curve; “Off by” is in-sample` : 'protocols that record no token but fall under a house rule (bridge, staking, exchange, versioned or wrapped name): setAsideReason’s guess, for a reader to overrule'}</span></div>
  <div class="tablewrap">${tbl('', tk ? ['<Token', '<Protocol', '<Category', 'TVL', 'Market cap', 'Curve says', 'Off by'] : ['<Protocol', '<Why it is not ranked', '<Category', 'TVL'], rows)}${rows.length ? '' : '<p class="note pad">Nothing matches the search.</p>'}</div>`;
}

/** Download the rows in view as CSV or JSON, with farm figures and steps. */
function save(json) {
  const K = [...COLS.map((c) => c[0]), 'slug', 'category', 'implied_p25_usd', 'implied_p75_usd', 'farm.chain', 'farm.call', 'farm.fees_usd', 'farm.hands_on_hours', 'farm.breakeven_odds'], rows = visible(boardFor()), a = document.createElement('a');
  const csv = [[...K, 'farm_steps'], ...rows.map((r) => [...K.map((k) => get(r, k)), r.farm_steps.join(' | ')])].map((l) => l.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
  a.href = URL.createObjectURL(new Blob([json ? J(rows, null, 1) : csv])); a.download = `radar-${rows.length}-rows.${json ? 'json' : 'csv'}`; a.click();
}

// one handler per event: data-k names the state key, data-v (or a select's value) the new value
on('click', (e) => { const t = e.target.closest('[data-k]'), row = e.target.closest('tr[data-slug]'); if (t) { if (t.tagName !== 'SELECT') pick(t.dataset.k, t.dataset.v); } else if (row && !e.target.closest('a')) location.hash = '#/p/' + row.dataset.slug; });
on('change', (e) => { if (e.target.dataset.k) pick(e.target.dataset.k, e.target.value); });
on('keydown', (e) => { if (e.key === 'Enter' && e.target.matches('th')) e.target.click(); });
on('scroll', (e) => { if (e.target.id === 'wrap') scroll = e.target.scrollTop; });
on('input', (e) => { if (e.target.id === 'q') { st.q = e.target.value; clearTimeout(app.t); app.t = setTimeout(() => { go(true); const q = $('q'); q.focus(); q.setSelectionRange(q.value.length, q.value.length); }, 250); } });

// one protocol
function detail(b, slug) {
  const r = b.rows.find((x) => x.slug === slug), V = b.value, O = b.odds;
  if (!r) { app.innerHTML = `<p class="note pad"><a href="${back()}">← Board</a> · ${esc(slug)} is not a ranked protocol</p>`; return; }
  const p = SNAP.protocols.find((x) => x.slug === slug), f = r.farm, list = visible(b), at = list.findIndex((x) => x.slug === slug), carry = r.tvl_carried_usd / r.tvl_usd, g = f.net_grid, px = pct(r.peers_with_token_now), py = pct(r.peers_with_token_later);
  const near = V.peers.map((q) => ({ ...q, d: Math.abs(Math.log(q.tvl / p.tvl_usd)) + (q.category === r.category ? 0 : 0.7) })).sort((a, c) => a.d - c.d).slice(0, 5), parts = (l, t, what) => l.map((e) => (e.key === 'base' ? what : t.table.find((x) => x.key === e.key).label) + ' ×' + e.factor.toFixed(2)).join(' · ');
  const line = (label, val, note, amount) => `<tr><td class="l">${label}</td><td class="n">${val}</td><td class="l why">${note}</td><td class="bars">${amount ? `<i class="bar" style="width:${Math.max(2, Math.round((Math.log10(amount) - 4) * 16.5))}%"></i>` : ''}</td></tr>`;
  const link = (x, s) => (x ? `<a href="#/p/${x.slug}">${s ? '‹ ' : ''}#${x.rank} ${esc(x.name)}${s ? '' : ' ›'}</a>` : '');
  app.innerHTML = `<div class="crumbs"><a href="${back()}">← Board${query() ? ' (filters kept)' : ''}</a><span>${link(list[at - 1], 1)}${link(list[at + 1])}</span></div>
  <section class="hero"><div><div class="eyebrow">#${r.rank} of ${b.rows.length} · ${r.category} · ${r.watchlist ? 'on the watchlist' : r.parented ? 'parent inferred, at or above the floor' : 'below the $50M floor'} · ${p.chains.join(', ')}</div>
  <h2>${esc(r.name)} <span class="call ${f.call}">${f.call} ${signed(f.net_usd)}</span></h2><div class="mute">records no token on DefiLlama (slug <span class="mono">${r.slug}</span>), tracked since ${p.listed_at || 'an unreported date, so its age is a guess'}</div></div>
  <div class="worth"><div class="eyebrow">Implied value</div><div class="big">${usd(r.implied_value_usd)}</div><div class="mono mute">${usd(r.launch_value_usd)} if launched × ${pct(r.launch_odds)} odds · P25–P75 ${rng(r.implied_p25_usd, r.implied_p75_usd)}</div><div class="mono mute">rank ${r.rank_band.join('–')} in ${b.boot} refits</div></div></section>
  <div class="cols"><section class="card"><h2>How ${usd(r.implied_value_usd)} follows from the snapshot <span>bars: log scale, $10k to $10B</span></h2><table class="wf">
  ${line('TVL today', usd(p.tvl_usd), `DefiLlama, ${b.as_of}`, p.tvl_usd)}
  ${line('7-day carry ×' + carry.toFixed(3), usd(r.tvl_carried_usd), `${change(p.change_7d)} in 7 days, carried 4 weeks at half pace${V.carry.used ? '' : ' (not used: held-out test)'}`, r.tvl_carried_usd)}
  ${line('Multiple ×' + r.multiple.toFixed(3), '', parts(r.value_factors, V, 'base') + ' (market cap per dollar of TVL)')}
  ${line('If launched', usd(r.launch_value_usd), `${usd(r.tvl_carried_usd)} × ${r.multiple.toFixed(3)} · P25–P75 ${rng(r.launch_p25_usd, r.launch_p75_usd)}`, r.launch_value_usd)}
  ${line('Odds ×' + pct(r.launch_odds), '', `${px} of peers record a token at ${mo(r.months_no_token)} months (${parts(r.odds_factors, O, 'base odds')}), ${py} 12 months on: (${py} − ${px}) / (1 − ${px}) = ${pct(r.hazard)}${r.guard < 1 ? ' × ' + r.guard + (r.twin ? ' (traded sibling ' + esc(r.twin) + ')' : ' (inferred parent)') : ''}`)}
  ${line('Implied value', usd(r.implied_value_usd), `${usd(r.launch_value_usd)} × ${pct(r.launch_odds)} · P25–P75 ${rng(r.implied_p25_usd, r.implied_p75_usd)}, the held-out multiple miss only`, r.implied_value_usd)}</table></section>
  <section class="card"><h2>Nearest traded tokens <span>the multiple learned from these</span></h2>${tbl('wf', ['<Token', 'TVL', 'Cap', 'Curve'], near.map((q) => [`${esc(q.name)} <span class="dim">${q.key}</span>`, usd(q.tvl), usd(q.mcap), usd(q.fit)]))}
  <p class="note">By TVL, same category first. Curve: the fit's price.</p></section></div>
  <section class="card"><h2>Farm plan <span>${usd(b.scenario.deposit)} on ${f.chain}, ${pct(b.scenario.share, 0)} of the launch to depositors, ${b.scenario.months} months</span></h2>
  <div class="mix"><div class="tiles">${[['expected drop', usd(f.drop_usd)], ['fees', usd(f.fees_usd)], ['holding cost', usd(f.hold_usd)], ['expected loss', usd(f.risk_usd)], ['hands-on', f1(f.hands_on_hours) + ' h'], ['net / hour', signed(f.net_per_hour)], ['break-even odds', pct(f.breakeven_odds)]].map(([a, c]) => `<div><b>${c}</b><span>${a}</span></div>`).join('')}</div>
  ${g && g.net ? tbl('grid', ['<Net by deposit', ...g.shares.map((s) => pct(s, 0) + ' drop')], g.net.map((n, i) => [usd(g.deposits[i]), ...n.map((x) => `<span class="${x > 0 ? 'up' : 'mute'}">${signed(x)}</span>`)])) : ''}</div>
  <ol class="steps" style="--n:${Math.ceil(r.farm_steps.length / 2)}">${r.farm_steps.map((s) => { const [n, c, ...t] = head(s); return `<li><div><b>${esc(n)}</b> ${esc(s.slice(s.indexOf(': ') + 2))}</div><div class="cost"><b>${esc(c)}</b>${t.map(esc).join('<br>')}</div></li>`; }).join('')}</ol>
  ${f.schedule && f.schedule.length ? `<p class="note"><b>Schedule</b> ${f.schedule.map(esc).join(' · ')}</p>` : ''}</section>`;
  app.scrollTop = 0;
}

// start: recompute, check against board.json, draw
base = R.build(SNAP, null, PRICED);
proof = checkBoard(base);
window.addEventListener('hashchange', route);
route();
})();
