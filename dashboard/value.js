/* Value model: log(market cap / TVL) of traded token families on candidate terms. miss = exp(mean |ln(market cap / fit)|), held out by
   leave-one-out (cv) and walk-forward old to new (wf). A term or the carry stays only if both misses fall by more than the best of 40 noise columns do. */
'use strict';

const CARRY = { weeks: 4, halfPace: 0.5, clampPct: 25 };       // TVL carried 4 weeks at half its 7-day pace
const PLACEBOS = 40;                                           // hashed noise columns a gain must beat on both tests

const VALUE_TERMS = [
  { key: 'size', label: 'Size curve (log TVL)', columns: (f) => [logTvl(f)] },
  { key: 'category', label: 'Category (ridge)', byCategory: true },
  { key: 'growth', label: '7-day TVL growth', columns: (f) => [momentum(f)] },
  { key: 'age', label: 'Months tracked', columns: (f) => [Math.log1p(f.months === null ? UNDATED_MONTHS : f.months)] },
  { key: 'chains', label: 'Chain count', columns: (f) => [Math.log(Math.max(1, f.chains))] },
  { key: 'breadth', label: 'Products per token', columns: (f) => [Math.log(f.members)] },
];
// Placebo: a column hashed from the family key (FNV-1a, then mulberry32), so no randomness.
const valueNoise = (salt) => ({ key: 'noise', label: 'Placebo (hashed key)', columns: (f) => [seeded([...(f.key || '')].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619), salt))() - 0.5] });
const valueTarget = (f) => Math.log(f.mcap) - Math.log(f.tvl);     // no terms: the flat multiple
const fitValue = (items, terms, cats) => { const d = designFor(terms, cats); return { d, b: fitHuberRidge(items.map(d.row), items.map(valueTarget), d.penalty) }; };
const carryFactor = (growth) => (1 + (clamp(growth, -CARRY.clampPct, CARRY.clampPct) / 100) * CARRY.halfPace) ** CARRY.weeks;
const valueCarried = (f) => ({ ...f, tvl: f.tvl * carryFactor(f.growth) });
const valueMiss = (fit, f) => valueTarget(f) - dot(fit.d.row(f), fit.b);
const valueGain = (a, b) => [a.cv - b.cv, a.wf - b.wf];

function testValueTerms(fams, terms, cats) {
  const fit = (tr) => fitValue(tr, terms, cats), loo = heldOut(fams, everyKth(fams.length, fams.length), fit, valueMiss, Math.abs), wf = heldOut(fams, walkForwardFolds(fams), fit, valueMiss, Math.abs);
  return { cv: loo.loss, wf: wf.loss, misses: loo.misses, wfMisses: wf.misses };
}
/** Forward selection in fixed order, then the placebo. noise() is the best gain of PLACEBOS noise columns on the kept terms, per test. */
function valueChoose(fams, cats) {
  let n = 0, kept = [], nz = null;
  const test = (t) => (n++, testValueTerms(fams, t, cats)), flat = test([]); let now = flat;
  const noise = () => { if (!nz) { const g = Array.from({ length: PLACEBOS }, (_, j) => valueGain(now, test([...kept, valueNoise(j)]))); nz = [0, 1].map((i) => Math.max(...g.map((x) => x[i]))); } return nz; };
  const beats = (g) => g[0] > 0 && g[1] > 0 && g[0] > noise()[0] && g[1] > noise()[1], table = [{ key: 'flat', kept: true, cv: now.cv, wf: now.wf }];
  for (const t of [...VALUE_TERMS, valueNoise(-1)]) {
    const trial = test([...kept, t]), gain = valueGain(now, trial), ok = beats(gain);
    table.push({ key: t.key, label: t.label, kept: ok, cv: trial.cv, wf: trial.wf, gain, noise: nz });
    if (ok) { kept = [...kept, t]; now = trial; nz = null; }
  }
  return { kept, table, final: now, flat, noise, beats, trials: () => n };
}
/** One whole choice (terms, carry on the same margin, final fit) for a set of families; miss(f) scores any family out of sample. */
function valueSelect(fams, cats) {
  const run = valueChoose(fams, cats), carried = fams.map(valueCarried), carryRun = testValueTerms(carried, run.kept, cats);
  const useCarry = run.beats(valueGain(run.final, carryRun)), training = useCarry ? carried : fams, fit = fitValue(training, run.kept, cats);
  return { run, fit, test: useCarry ? carryRun : run.final, carryRun, useCarry, training, miss: (f) => valueMiss(fit, useCarry ? valueCarried(f) : f) };
}
const valueScore = (m) => { const a = m.map(Math.abs), within = (x) => round(a.filter((v) => v <= Math.log(x)).length / a.length, 3);
  return { miss: round(Math.exp(mean(a)), 3), median: round(Math.exp(quantile(a, 0.5)), 3), within2: within(2), within3: within(3) }; };

/** The model and its bands; controls through valueSelect: shuffled targets, and terms chosen on the oldest 70% with the newest 30% scored once. */
function valueStage(comps) {
  const cats = [...new Set(comps.map((f) => f.category))].sort(), S = valueSelect(comps, cats), T = S.test, R = S.run, band = (a, b) => [a, b].map((q) => quantile(T.misses, q));
  const inside = (b) => T.wfMisses.filter((m) => m >= b[0] && m <= b[1]).length / T.wfMisses.length;       // bands set by cv misses, checked on wf misses
  const rand = seeded(20261207), ys = comps.map(valueTarget);
  for (let i = ys.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [ys[i], ys[j]] = [ys[j], ys[i]]; }
  const shuf = valueSelect(comps.map((f, i) => ({ ...f, mcap: f.tvl * Math.exp(ys[i]) })), cats), rd = (x) => round(Math.exp(x), 3);
  const last = walkForwardFolds(comps).pop(), old = [...last.train, ...last.test].map((i) => comps[i]), cut = Math.floor(old.length * 0.7);
  const H = valueSelect(old.slice(0, cut), cats), FH = fitValue(old.slice(0, cut), [], cats), tv = S.training.map((f) => f.tvl);
  R.extra = { inBand80: inside(band(0.1, 0.9)), span: [Math.min(...tv), Math.max(...tv)],
    scores: { model_cv: valueScore(T.misses), flat_cv: valueScore(R.flat.misses), model_wf: valueScore(T.wfMisses), flat_wf: valueScore(R.flat.wfMisses) },
    holdout: { fit_n: cut, kept: H.run.kept.map((t) => t.key), model: valueScore(old.slice(cut).map(H.miss)), flat: valueScore(old.slice(cut).map((f) => valueMiss(FH, f))) },
    shuffled: { cv: rd(shuf.test.cv), wf: rd(shuf.test.wf), kept: shuf.run.kept.map((t) => t.key), flat_cv: rd(shuf.run.flat.cv), flat_wf: rd(shuf.run.flat.wf) },
    trials: R.trials() + shuf.run.trials() + H.run.trials() + 3 };
  return { ...S, cats, missQ: band(0.25, 0.75), inBand: inside(band(0.25, 0.75)), comps };
}
/** A refit on resampled families: the multiple it gives a priced row. */
function valueRefit(V, resample) { const vf = fitValue(resample(V.training), V.run.kept, V.cats); return (r) => Math.exp(dot(vf.d.row(r.g), vf.b)); }
/** The row's price: TVL four weeks on and the multiple of the fit. */
function valuePrice(V, p, peer) { const tvl4w = V.useCarry ? p.tvl_usd * carryFactor(peer.growth) : p.tvl_usd, g = { ...peer, tvl: tvl4w }; return { tvl4w, g, multiple: Math.exp(dot(V.fit.d.row(g), V.fit.b)) }; }

const valueRow = (r, run) => {
  const at = (q) => Math.max(1, Math.round(r.launchValue * Math.exp(q) * r.odds)), span = run.valueRun.extra.span;
  return { tvl_carried_usd: Math.round(r.tvl4w), multiple: round(r.multiple, 4), launch_value_usd: Math.round(r.launchValue),
    launch_p25_usd: Math.round(r.launchValue * Math.exp(run.missQ[0])), launch_p75_usd: Math.round(r.launchValue * Math.exp(run.missQ[1])),
    implied_p25_usd: at(run.missQ[0]), implied_p75_usd: at(run.missQ[1]), extrapolated: r.tvl4w < span[0] || r.tvl4w > span[1],
    value_factors: factorParts(run.valueFit, r.g).map((e) => ({ key: e.key, factor: round(Math.exp(e.v), 4) })) };
};
function valueSection(run) {
  const R = run.valueRun, X = R.extra, S = X.scores, F = run.valueFit, ex = (x) => round(Math.exp(x), 3);
  const table = termTable(R, Math.exp).map((t, i) => ({ ...t, gain: R.table[i].gain?.map(ex), noise: R.table[i].noise?.map(ex) }));
  return { kept: R.kept.map((t) => t.key), families: run.comps.length, table, miss_cv: S.model_cv.miss, flat_cv: S.flat_cv.miss, miss_wf: S.model_wf.miss, flat_wf: S.flat_wf.miss,
    in_band: round(run.inBand, 3), in_band80: round(X.inBand80, 3), scores: S, holdout: X.holdout, trials: X.trials, dropped: [], size_power: R.kept[0]?.key === 'size' ? round(1 + F.b[1], 3) : 1,
    placebo: { draws: PLACEBOS, noise: table[table.length - 1], shuffled: X.shuffled },
    carry: { used: run.useCarry, cv: ex(run.carryRun.cv), wf: ex(run.carryRun.wf), without_cv: ex(R.final.cv), without_wf: ex(R.final.wf) },
    peers: run.comps.map((f) => { const g = run.useCarry ? valueCarried(f) : f; return { key: f.key, name: f.name, category: f.category, tvl: f.tvl, mcap: f.mcap, months: f.months, fit: Math.round(g.tvl * Math.exp(dot(F.d.row(g), F.b))) }; }) };
}
