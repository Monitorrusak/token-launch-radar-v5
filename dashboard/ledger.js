/* Every protocol in exactly one bucket, with the rule that put it there; traded tokens grouped into families. */
'use strict';

const SET_ASIDE = ['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX'];
const VERSION_MARK = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/, DERIVED_WORD = /\b(wrapped|staked|staking)\b/i;
const EXCHANGE_NAME = /^(binance|coinbase|bybit|kraken|bitget|okx|bitfinex|gemini)/i;

// 1. every protocol in exactly one bucket
const recordsToken = (p) => p.gecko_id !== null || p.symbol !== null;
function setAsideReason(p) {
  if (SET_ASIDE.includes(p.category)) return p.category;
  if (VERSION_MARK.test(p.name)) return 'Versioned name';
  if (DERIVED_WORD.test(p.name)) return 'Wrapped or staked name';
  if (EXCHANGE_NAME.test(p.name)) return 'Exchange product';
  return null;
}
function monthsWithoutToken(p, asOf) { return p.listed_at ? round((Date.parse(asOf) - Date.parse(p.listed_at)) / 864e5 / 30.44, 1) : null; }
/** traded: records a token; setAside: no token, left out by a stated rule; ranked: the rest. */
function sortIntoBuckets(snap) {
  const watch = new Set(snap.watchlist), b = { traded: [], setAside: {}, ranked: [] };
  for (const p of snap.protocols) {
    const why = recordsToken(p) ? null : setAsideReason(p);
    if (recordsToken(p)) b.traded.push(p); else if (why) (b.setAside[why] = b.setAside[why] || []).push(p); else b.ranked.push(p);
  }
  b.watchlist = b.ranked.filter((p) => watch.has(p.slug));
  // At or above the floor, passing every visible rule, yet off the list: a parent is inferred.
  b.parented = b.ranked.filter((p) => !watch.has(p.slug) && p.tvl_usd >= snap.floor_usd);
  return b;
}

// 2. what traded tokens were worth, against their TVL
/** Protocols sharing a ticker are one token: TVL adds, market cap is the token's, age is the oldest listing. */
function groupTradedTokens(snap) {
  const bySymbol = new Map();
  for (const p of snap.protocols) if (recordsToken(p)) { const k = p.symbol || p.gecko_id; bySymbol.set(k, [...(bySymbol.get(k) || []), p]); }
  const families = [];
  for (const [key, members] of [...bySymbol].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    const lead = members.reduce((best, p) => (p.tvl_usd > best.tvl_usd ? p : best));
    if (setAsideReason(lead)) continue;                         // a wrapped, staked or bridged product is no comparable launch
    const dated = members.map((p) => p.listed_at).filter(Boolean).sort(), withChange = members.filter((p) => p.change_7d !== null);
    families.push({ key, name: lead.name, category: lead.category || 'Other', members: members.length, tvl: sum(members.map((p) => p.tvl_usd)),
      mcap: Math.max(0, ...members.map((p) => p.mcap_usd || 0)), growth: withChange.length ? sum(withChange.map((p) => p.change_7d * p.tvl_usd)) / sum(withChange.map((p) => p.tvl_usd)) : 0,
      months: monthsWithoutToken({ listed_at: dated[0] }, snap.as_of), chains: new Set(members.flatMap((p) => p.chains)).size,
      leadWord: (lead.name.toLowerCase().match(/[a-z0-9]+/) || [''])[0] });
  }
  return families;
}

/** A pre-token protocol as a peer row for the fits. */
const asPeer = (p, asOf) => ({ tvl: p.tvl_usd, growth: p.change_7d ?? 0, months: monthsWithoutToken(p, asOf), chains: Math.max(1, p.chains.length), category: p.category || 'Other', members: 1 });
const firstWord = (name) => (name.toLowerCase().match(/[a-z0-9]+/) || [''])[0];

const ledgerRow = (r, run) => ({ slug: r.p.slug, name: r.p.name, category: r.p.category || 'Other', chains: r.p.chains, tvl_usd: r.p.tvl_usd, change_7d: r.p.change_7d, months_no_token: r.peer.months, watchlist: run.watch.has(r.p.slug), parented: r.parent, twin: r.twin ? r.twin.key : null });
function ledgerSection(run, snap) {
  const B = run.buckets, setAside = Object.entries(B.setAside).flatMap(([reason, ps]) => ps.map((p) => ({ name: p.name, slug: p.slug, reason, category: p.category || 'Other', tvl_usd: p.tvl_usd })))
    .sort((a, b) => (a.reason < b.reason ? -1 : a.reason > b.reason ? 1 : b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : 1)));
  return { ranked: B.ranked.length, watchlist: B.watchlist.length, watchlistTotal: snap.watchlist.length, parented: B.parented.length, traded: B.traded.length, tradedPriced: B.traded.filter((p) => p.mcap_usd > 0).length,
    setAside, excluded: setAside.length, total: snap.protocols.length, floor: snap.floor_usd };
}
