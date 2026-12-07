/* The value model: what a token is worth against its TVL, from the traded families. Terms are kept only if both held-out misses fall. */
'use strict';

const CARRY = { weeks: 4, halfPace: 0.5, clampPct: 25 };       // TVL carried 4 weeks at half its 7-day pace

const VALUE_TERMS = [
  { key: 'size', label: 'Size curve (log TVL)', columns: (f) => [logTvl(f)] },
  { key: 'category', label: 'Category (ridge)', byCategory: true },
  { key: 'growth', label: '7-day TVL growth', columns: (f) => [momentum(f)] },
  { key: 'age', label: 'Months tracked', columns: (f) => [Math.log1p(f.months === null ? UNDATED_MONTHS : f.months)] },
  { key: 'chains', label: 'Chain count', columns: (f) => [Math.log(Math.max(1, f.chains))] },
  { key: 'breadth', label: 'Products per token', columns: (f) => [Math.log(f.members)] },
];
// Value target: log(market cap / TVL); with no terms it is the flat-multiple baseline.
const valueTarget = (f) => Math.log(f.mcap) - Math.log(f.tvl);
const fitValue = (items, terms, cats) => { const d = designFor(terms, cats); return { d, b: fitHuberRidge(items.map(d.row), items.map(valueTarget), d.penalty) }; };

function testValueTerms(fams, terms, cats) {
  const fit = (tr) => fitValue(tr, terms, cats), miss = (m, f) => valueTarget(f) - dot(m.d.row(f), m.b);
  const loo = heldOut(fams, everyKth(fams.length, fams.length), fit, miss, Math.abs), wf = heldOut(fams, walkForwardFolds(fams), fit, miss, Math.abs);
  return { cv: loo.loss, wf: wf.loss, misses: loo.misses, wfMisses: wf.misses };
}

/** TVL carried four weeks at half its 7-day pace (clamped at +-25%): the factor on today's TVL. */
const carryFactor = (growth) => (1 + (clamp(growth, -CARRY.clampPct, CARRY.clampPct) / 100) * CARRY.halfPace) ** CARRY.weeks;

/** Held-out term choice, the carry test, the final fit, and the band the held-out misses give. */
function valueStage(comps) {
  const cats = [...new Set(comps.map((f) => f.category))].sort(), run = chooseTerms(VALUE_TERMS, (t) => testValueTerms(comps, t, cats));
  // Carry TVL by its 7-day pace only if both held-out misses fall (same terms and folds, TVL swapped).
  const carried = comps.map((f) => ({ ...f, tvl: f.tvl * carryFactor(f.growth) })), carryRun = testValueTerms(carried, run.kept, cats);
  const useCarry = carryRun.cv < run.final.cv && carryRun.wf < run.final.wf, training = useCarry ? carried : comps;
  const fit = fitValue(training, run.kept, cats), test = useCarry ? carryRun : run.final;
  const missQ = [0.25, 0.75].map((q) => quantile(test.misses, q));
  // Honesty of that band: the share of walk-forward misses (a different split from the one that set it) inside it.
  const inBand = test.wfMisses.filter((m) => m >= missQ[0] && m <= missQ[1]).length / test.wfMisses.length;
  return { run, fit, test, carryRun, useCarry, cats, training, missQ, inBand, comps };
}
/** A refit on resampled families: the multiple it gives a priced row. */
function valueRefit(V, resample) { const vf = fitValue(resample(V.training), V.run.kept, V.cats); return (r) => Math.exp(dot(vf.d.row(r.g), vf.b)); }
/** The row's price: TVL four weeks on and the multiple of the fit. */
function valuePrice(V, p, peer) { const tvl4w = V.useCarry ? p.tvl_usd * carryFactor(peer.growth) : p.tvl_usd, g = { ...peer, tvl: tvl4w }; return { tvl4w, g, multiple: Math.exp(dot(V.fit.d.row(g), V.fit.b)) }; }

const valueRow = (r, run) => {
  const at = (q) => Math.max(1, Math.round(r.launchValue * Math.exp(q) * r.odds));
  return { tvl_carried_usd: Math.round(r.tvl4w), multiple: round(r.multiple, 4), launch_value_usd: Math.round(r.launchValue),
    launch_p25_usd: Math.round(r.launchValue * Math.exp(run.missQ[0])), launch_p75_usd: Math.round(r.launchValue * Math.exp(run.missQ[1])),
    implied_p25_usd: at(run.missQ[0]), implied_p75_usd: at(run.missQ[1]),
    value_factors: factorParts(run.valueFit, r.g).map((e) => ({ key: e.key, factor: round(Math.exp(e.v), 4) })) };
};
function valueSection(run) {
  const flat = run.valueRun.table[0], vf = run.valueTest, trained = (f) => (run.useCarry ? f.tvl * carryFactor(f.growth) : f.tvl);
  return { kept: run.valueRun.kept.map((t) => t.key), families: run.comps.length, table: termTable(run.valueRun, Math.exp),
    miss_cv: round(Math.exp(vf.cv), 3), flat_cv: round(Math.exp(flat.cv), 3), in_band: round(run.inBand, 3),
    carry: { used: run.useCarry, cv: round(Math.exp(run.carryRun.cv), 3), wf: round(Math.exp(run.carryRun.wf), 3), without_cv: round(Math.exp(run.valueRun.final.cv), 3), without_wf: round(Math.exp(run.valueRun.final.wf), 3) },
    peers: run.comps.map((f) => ({ key: f.key, name: f.name, category: f.category, tvl: f.tvl, mcap: f.mcap, months: f.months, fit: Math.round(trained(f) * Math.exp(dot(run.valueFit.d.row({ ...f, tvl: trained(f) }), run.valueFit.b))) })) };
}
