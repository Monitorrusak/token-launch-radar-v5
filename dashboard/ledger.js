/* Every protocol in one lane with its reason; traded tokens grouped into families; the house watchlist rule re-run. */
'use strict';

const SET_ASIDE = ['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX'];
const VERSION_MARK = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/, DERIVED_WORD = /\b(wrapped|staked|staking)\b/i;
const EXCHANGE_NAME = /^(binance|coinbase|bybit|kraken|bitget|okx|bitfinex|gemini)/i;
// id, label, rule[, reasons taken]; lanes 0-2 are ranked, 3-5 record a token, 6-9 are set aside
const LEDGER_LANES = [
  ['watchlist', 'On the house watchlist', 'at or above the floor, no token, passes every rule'],
  ['parent', 'Parent inferred', 'passes every rule, off the house list'],
  ['below', 'Below the floor', 'no token, passes every rule, under the floor'],
  ['priced', 'Token priced in the fit', 'its ticker family has a market cap'],
  ['nocap', 'Token, no market cap', 'its ticker family has none'],
  ['family', 'Wrapped, staked or bridged family', 'a set-aside product leads the ticker family'],
  ['bridge', 'Bridge', 'category Bridge or Canonical Bridge', /Bridge/],
  ['staked', 'Staked or restaked', 'category Liquid Staking or Restaking, Restaked BTC', /Liquid|Restaked/],
  ['exchange', 'Exchange product', 'category CEX or an exchange name', /CEX|Exchange/],
  ['named', 'Versioned or wrapped name', 'name ends V2 or 1.1, or has wrapped, staked, staking', /name/],
];

const recordsToken = (p) => p.gecko_id !== null || p.symbol !== null;
const setAsideReason = (p) => (SET_ASIDE.includes(p.category) ? p.category : VERSION_MARK.test(p.name) ? 'Versioned name' : DERIVED_WORD.test(p.name) ? 'Wrapped or staked name' : EXCHANGE_NAME.test(p.name) ? 'Exchange product' : null);
function monthsWithoutToken(p, asOf) { return p.listed_at ? round((Date.parse(asOf) - Date.parse(p.listed_at)) / 864e5 / 30.44, 1) : null; }
/** traded: records a token; setAside: left out by a stated rule; ranked: the rest. */
function sortIntoBuckets(snap) {
  const watch = new Set(snap.watchlist), b = { traded: [], setAside: [], ranked: [] };
  for (const p of snap.protocols) (recordsToken(p) ? b.traded : setAsideReason(p) ? b.setAside : b.ranked).push(p);
  b.watchlist = b.ranked.filter((p) => watch.has(p.slug));
  b.parented = b.ranked.filter((p) => !watch.has(p.slug) && p.tvl_usd >= snap.floor_usd);   // a parent is inferred, not read
  return b;
}

const ledgerKey = (p) => p.symbol || p.gecko_id, ledgerTvl = (ps) => sum(ps.map((p) => p.tvl_usd)), ledgerLead = (ps) => ps.reduce((best, p) => (p.tvl_usd > best.tvl_usd ? p : best));
const firstWord = (name) => (name.toLowerCase().match(/[a-z0-9]+/) || [''])[0];
/** Protocols sharing a ticker are one token: TVL adds, the market cap is the token's. */
function groupTradedTokens(snap) {
  const bySymbol = new Map(), families = [];
  for (const p of snap.protocols) if (recordsToken(p)) bySymbol.set(ledgerKey(p), [...(bySymbol.get(ledgerKey(p)) || []), p]);
  for (const [key, all] of [...bySymbol].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    const members = all.filter((p) => !SET_ASIDE.includes(p.category));   // bridge, staking and exchange products add no TVL; a versioned name is still the protocol
    if (!members.length) continue;
    const lead = ledgerLead(members), dated = members.map((p) => p.listed_at).filter(Boolean).sort(), withChange = members.filter((p) => p.change_7d !== null);
    families.push({ key, name: lead.name, category: lead.category || 'Other', members: members.length, tvl: ledgerTvl(members), mcap: Math.max(0, ...all.map((p) => p.mcap_usd || 0)),
      growth: withChange.length ? sum(withChange.map((p) => p.change_7d * p.tvl_usd)) / ledgerTvl(withChange) : 0, months: monthsWithoutToken({ listed_at: dated[0] }, snap.as_of),
      chains: new Set(members.flatMap((p) => p.chains)).size, leadWord: firstWord(lead.name) });
  }
  return families;
}

const asPeer = (p, asOf) => ({ tvl: p.tvl_usd, growth: p.change_7d ?? 0, months: monthsWithoutToken(p, asOf), chains: Math.max(1, p.chains.length), category: p.category || 'Other', members: 1 });

const ledgerGap = (p) => [!p.listed_at && `no listing date: age taken as ${UNDATED_MONTHS} months`, p.change_7d === null && 'no 7-day change: taken as 0'].filter(Boolean);
/** The one lane rule: [lane, reason] of any protocol. */
function ledgerLane(p, run) {
  const key = ledgerKey(p), why = setAsideReason(p);
  if (recordsToken(p)) {
    const f = run.fams.find((f) => f.key === key), lead = ledgerLead(run.buckets.traded.filter((q) => ledgerKey(q) === key));
    return f ? (f.mcap > 0 ? ['priced', `${key} family, market cap ${usd(f.mcap)}`] : ['nocap', `${key} family, no market cap`]) : ['family', `${key} family led by ${lead.slug} (${setAsideReason(lead)})`];
  }
  if (why) return [LEDGER_LANES.find((l) => l[3] && l[3].test(why))?.[0], why];
  const [lane, text] = run.watch.has(p.slug) ? ['watchlist', 'on the house list'] : run.buckets.parented.includes(p) ? ['parent', 'passes every visible rule, off the house list, so a parent is inferred'] : ['below', 'below the floor'];
  return [lane, [text, ...ledgerGap(p)].join('; ')];
}
/** The house rule re-run on the ten fields against snapshot.watchlist. */
function ledgerWatchCheck(snap) {
  const on = snap.watchlist, funnel = [{ step: 'protocols', count: snap.protocols.length }];
  let left = snap.protocols;
  for (const [step, f] of [['at or above the floor', (p) => p.tvl_usd >= snap.floor_usd], ['no token recorded', (p) => !recordsToken(p)], ['category not excluded', (p) => !SET_ASIDE.includes(p.category)],
    ['name not versioned, wrapped, staked or an exchange', (p) => !setAsideReason({ name: p.name })]]) funnel.push({ step, count: (left = left.filter(f)).length });
  const listed = left.filter((p) => on.includes(p.slug)), off = left.filter((p) => !listed.includes(p)), agree = listed.length;
  funnel.push({ step: 'on the house list (the rest read as a parent)', count: agree });
  const kin = (ps) => ps.filter((p) => snap.protocols.some((q) => q !== p && firstWord(q.name) === firstWord(p.name))).length;
  return { watchlist: on.length, rule_passes: left.length, agree, missing: off.map((p) => p.slug), extra: on.filter((s) => !left.some((p) => p.slug === s)), funnel,
    unchecked: `A named parent and a traded token wrapping it are not among the ten fields: the ${off.length} off the list are read as an inferred parent; ${kin(off)} share a first word with another protocol, against ${kin(listed)} of the ${agree} listed` };
}

const ledgerRow = (r, run, [lane, lane_reason] = ledgerLane(r.p, run)) => ({ slug: r.p.slug, name: r.p.name, category: r.p.category || 'Other', chains: r.p.chains, tvl_usd: r.p.tvl_usd, change_7d: r.p.change_7d,
  months_no_token: r.peer.months, watchlist: run.watch.has(r.p.slug), parented: r.parent, twin: r.twin ? r.twin.key : null, lane, lane_reason, thin: ledgerGap(r.p).length > 0 });
function ledgerSection(run, snap) {
  const B = run.buckets, n = snap.protocols.length, protocols = snap.protocols.map((p) => { const [lane, reason] = ledgerLane(p, run); return { slug: p.slug, name: p.name, lane, reason, tvl_usd: p.tvl_usd, category: p.category || 'Other' }; });
  const lanes = LEDGER_LANES.map(([id, label, rule]) => { const ps = protocols.filter((p) => p.lane === id); return { id, label, rule, count: ps.length, tvl_usd: ledgerTvl(ps) }; });
  const count = (a, b) => sum(lanes.slice(a, b).map((l) => l.count)), setAside = protocols.filter((p) => LEDGER_LANES.slice(6).some((l) => l[0] === p.lane)).sort((a, b) => b.tvl_usd - a.tvl_usd);
  return { ranked: B.ranked.length, watchlist: B.watchlist.length, watchlistTotal: snap.watchlist.length, parented: B.parented.length, traded: B.traded.length, tradedPriced: B.traded.filter((p) => p.mcap_usd > 0).length,
    setAside, excluded: setAside.length, total: n, floor: snap.floor_usd, lanes, protocols, watchlist_check: ledgerWatchCheck(snap),
    accounted: { total: n, sum_of_lanes: count(0), ok: count(0) === n && count(0, 3) === B.ranked.length && count(3, 6) === B.traded.length && count(6) === B.setAside.length } };
}
