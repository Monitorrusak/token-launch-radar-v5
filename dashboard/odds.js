/* The launch odds: traded families (y = 1) against ranked protocols (y = 0). */
'use strict';

const oddsAge = (f) => Math.log1p(f.months ?? UNDATED_MONTHS);

const ODDS_TERMS = [
  { key: 'age', label: 'Months with no token', columns: (f) => [oddsAge(f), +(f.months === null)] },
  { key: 'size', label: 'TVL tier (log)', columns: (f) => [logTvl(f)] },
  { key: 'category', label: 'Category (ridge)', byCategory: true },
  { key: 'growth', label: '7-day TVL growth', columns: (f) => [momentum(f)] },
];
const ODDS_NOISE = { key: 'placebo', label: 'Placebo (noise)', columns: (f) => [seeded(f.tvl)() - 0.5] };   // the placebo: must be rejected
const fitOdds = (items, terms, cats) => { const d = designFor(terms, cats); return { d, b: fitRidgeLogit(items.map(d.row), items.map((f) => f.y), d.penalty) }; };
const oddsP = (m, f) => sigmoid(dot(m.d.row(f), m.b));

// held-out Brier; the predictions [p, y] are kept for AUC and bins
function oddsTest(pop, terms, cats) {
  const go = (folds) => heldOut(pop, folds, (tr) => fitOdds(tr, terms, cats), (m, f) => [oddsP(m, f), f.y], (e) => (e[0] - e[1]) ** 2), a = go(everyKth(pop.length, 10)), b = go(walkForwardFolds(pop));
  return { cv: a.loss, wf: b.loss, cvP: a.misses, wfP: b.misses };
}
// AUC and five equal bins: [mean predicted, share seen, n]
function oddsProof(P) {
  const s = [...P].sort((a, b) => a[0] - b[0]), n = sum(s.map((e) => e[1]));
  return { auc: (sum(s.map((e, i) => e[1] * (i + 1))) - n * (n + 1) / 2) / (n * (s.length - n)),
    bins: [0, 1, 2, 3, 4].map((k) => { const c = s.filter((_, i) => (i * 5 / s.length | 0) === k); return [...[0, 1].map((j) => round(mean(c.map((e) => e[j])), 3)), c.length]; }) };
}

// token share now and 12 months on; hazard = the launch odds
const oddsAt = (fit, peer) => { const at = (extra) => oddsP(fit, { ...peer, months: (peer.months ?? UNDATED_MONTHS) + extra }), now = at(0), later = at(SCENARIO.months);
  return { now, later, hazard: clamp((later - now) / (1 - now), 0.005, 0.6) }; };

function oddsStage(pop) {
  const cats = [...new Set(pop.map((f) => f.category))].sort(), run = chooseTerms([...ODDS_TERMS, ODDS_NOISE], (t) => oddsTest(pop, t, cats));
  return { run, fit: fitOdds(pop, run.kept, cats), cats, pop };
}
function oddsRefit(O, resample) { const of = fitOdds(resample(O.pop), O.run.kept, O.cats); return (peer) => oddsAt(of, peer).hazard; }

const oddsRow = (r, run) => { const a = oddsAge(r.peer), same = run.pop.filter((f) => f.category === r.peer.category && Math.abs(oddsAge(f) - a) < 0.6 && f.tvl !== r.peer.tvl);
  return { launch_odds: round(r.odds, 4), hazard: round(r.hazard, 4), guard: r.guard, peers_with_token_now: round(r.now, 3), peers_with_token_later: round(r.later, 3),
    peer_rate: round(mean(same.map((f) => f.y)), 3), peer_n: same.length, thin: [r.peer.months, r.p.change_7d].includes(null),
    odds_factors: factorParts(run.oddsFit, r.peer).map((e) => ({ key: e.key, factor: round(Math.exp(e.v), 4) })) }; };
function oddsSection(run) {
  const R = run.oddsRun, F = R.final, flat = R.table[0], table = termTable(R, (x) => x), A = oddsProof(F.cvP), W = oddsProof(F.wfP);
  const curve = Object.fromEntries([3, 6, 12, 24, 36].map((m) => [m, round(quantile(run.pop.filter((f) => !f.y).map((p) => oddsAt(run.oddsFit, { ...p, months: m }).hazard), 0.5), 4)]));
  return { kept: R.kept.map((t) => t.key), table, brier_cv: round(F.cv, 4), brier_wf: round(F.wf, 4), base_cv: round(flat.cv, 4), base_wf: round(flat.wf, 4), auc_cv: round(A.auc, 3), auc_wf: round(W.auc, 3),
    calibration: A.bins, placebo: table.at(-1), age_curve: curve, age_monotone: Object.values(curve).every((v, i, a) => !i || v < a[i - 1]),
    peers: run.pop.length, scores: 'Held-out Brier and AUC (0.5 = base rate) score "has a token now"; the 12-month odds derive from it.' };
}
