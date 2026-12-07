/* Launch radar model, assembly: prices every pre-token protocol from the stages, then writes the board. Pure: no clock, network or
   randomness (the bootstrap is seeded). main.ts runs build() in Node for board.json; the page runs the same files and compares. */
'use strict';

const BOOT = 200, GUARD = 0.5;      // GUARD halves the odds for a traded sibling name or an inferred parent

/** Every pre-token row priced and sorted, with a rank band from BOOT seeded refits. */
function price(snap) {
  const buckets = sortIntoBuckets(snap), fams = groupTradedTokens(snap), comps = fams.filter((f) => f.mcap > 0 && f.tvl > 0), V = valueStage(comps);
  // who records a token: every traded family (y = 1) against every ranked protocol (y = 0)
  const pop = [...fams.map((f) => ({ ...f, y: 1 })), ...buckets.ranked.map((p) => ({ ...asPeer(p, snap.as_of), y: 0 }))], O = oddsStage(pop);
  const sibling = new Map(), parented = new Set(buckets.parented);
  for (const f of fams) if (f.leadWord.length >= 4) sibling.set(f.leadWord, f);
  const rows = buckets.ranked.map((p) => {
    const peer = asPeer(p, snap.as_of), { tvl4w, g, multiple } = valuePrice(V, p, peer), { now, later, hazard } = oddsAt(O.fit, peer);
    const twin = sibling.get(firstWord(p.name)) || null, guard = twin || parented.has(p) ? GUARD : 1;
    return { p, peer, g, tvl4w, multiple, launchValue: tvl4w * multiple, now, later, hazard, guard, twin, parent: parented.has(p), odds: hazard * guard, implied: tvl4w * multiple * hazard * guard };
  }).sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : 1));
  // How far the order moves with the fit: BOOT seeded refits on resampled tokens and peers, terms fixed.
  const rand = seeded(20261214), resample = (a) => a.map(() => a[Math.floor(rand() * a.length)]), ranks = rows.map(() => []);
  for (let b = 0; b < BOOT; b++) {
    const multipleOf = valueRefit(V, resample), hazardOf = oddsRefit(O, resample);
    const vals = rows.map((r) => r.tvl4w * multipleOf(r) * hazardOf(r.peer) * r.guard);
    vals.forEach((v, i) => ranks[i].push(1 + vals.filter((w) => w > v).length));
  }
  rows.forEach((r, i) => { r.band = [0.1, 0.9].map((q) => Math.round(quantile(ranks[i], q))); });
  return { buckets, fams, comps, watch: new Set(snap.watchlist), valueRun: V.run, valueFit: V.fit, valueTest: V.test, carryRun: V.carryRun, useCarry: V.useCarry, valueCats: V.cats,
    oddsRun: O.run, oddsFit: O.fit, oddsCats: O.cats, pop, rows, missQ: V.missQ, inBand: V.inBand, asOf: snap.as_of };
}

/** The whole board for one scenario: ranked rows with every figure behind them, the held-out evidence, the ledger. */
function build(snap, scenario, priced) {
  const sc = { ...SCENARIO, ...(scenario || {}) }, run = priced || price(snap);
  const rows = run.rows.map((r, i) => ({ rank: i + 1, ...ledgerRow(r, run), ...valueRow(r, run), ...oddsRow(r, run), implied_value_usd: Math.max(1, Math.round(r.implied)), rank_band: r.band, ...farmRow(r, run, sc) }));
  return { as_of: run.asOf, scenario: sc, boot: BOOT, rows, value: valueSection(run), odds: oddsSection(run), ledger: ledgerSection(run, snap), farm: farmSection(rows) };
}

globalThis.Radar = { build, price, usd, SCENARIO, FARM_PER_HOUR };
