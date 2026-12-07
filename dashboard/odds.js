/* The launch odds: traded families (y = 1) against ranked protocols (y = 0); the placebo must be rejected. */
'use strict';

const ODDS_TERMS = [
  { key: 'age', label: 'Months with no token', columns: (f) => [monthsLog(f), +(f.months === null)] },
  { ...COMMON_TERMS.size, label: 'TVL tier (log)' },
  COMMON_TERMS.category, COMMON_TERMS.growth,
];
const ODDS_NOISE = { key: 'placebo', label: 'Placebo (noise)', columns: (f) => [seeded(f.tvl)() - 0.5] };
const fitOdds = (items, terms, cats) => { const d = designFor(terms, cats); return { d, b: fitRidgeLogit(items.map(d.row), items.map((f) => f.y), d.penalty) }; };
const oddsP = (m, f) => sigmoid(dot(m.d.row(f), m.b));

// area under the ROC curve of [p, y] pairs (0.5 = no skill)
const oddsAuc = (P) => { const s = [...P].sort((a, b) => a[0] - b[0]), n = sum(s.map((e) => e[1])); return (sum(s.map((e, i) => e[1] * (i + 1))) - (n * (n + 1)) / 2) / (n * (s.length - n)); };

// token share now and 12 months on; hazard = launch odds
const oddsAt = (fit, peer) => { const at = (extra) => oddsP(fit, { ...peer, months: (peer.months ?? UNDATED_MONTHS) + extra }), now = at(0), later = at(SCENARIO.months);
  return { now, later, hazard: clamp((later - now) / (1 - now), 0.005, 0.6) }; };

function oddsStage(pop) {
  const cats = [...new Set(pop.map((f) => f.category))].sort();
  // held-out Brier; the predictions [p, y] are kept for the AUC
  const run = chooseTerms([...ODDS_TERMS, ODDS_NOISE], (terms) => heldOut(pop, 10, (tr) => fitOdds(tr, terms, cats), (m, f) => [oddsP(m, f), f.y], (e) => (e[0] - e[1]) ** 2));
  return { run, fit: fitOdds(pop, run.kept, cats), cats, pop };
}
function oddsRefit(O, resample) { const fit = fitOdds(resample(O.pop), O.run.kept, O.cats); return (peer) => oddsAt(fit, peer).hazard; }

const oddsRow = (r, { O }) => { const a = monthsLog(r.peer), same = O.pop.filter((f) => f.category === r.peer.category && Math.abs(monthsLog(f) - a) < 0.6 && f.tvl !== r.peer.tvl);
  return { launch_odds: round(r.odds, 4), hazard: round(r.hazard, 4), guard: r.guard, peers_with_token_now: round(r.now, 3), peers_with_token_later: round(r.later, 3),
    peer_rate: round(mean(same.map((f) => f.y)), 3), peer_n: same.length, thin: [r.peer.months, r.p.change_7d].includes(null), odds_factors: factorParts(O.fit, r.peer) }; };
function oddsSection({ O }) {
  const R = O.run, F = R.final, table = R.table;
  return { kept: valueKeys(R), table, brier_cv: round(F.cv, 4), brier_wf: round(F.wf, 4), base_cv: table[0].cv, base_wf: table[0].wf, auc_cv: round(oddsAuc(F.misses), 3), auc_wf: round(oddsAuc(F.wfMisses), 3), placebo: table.at(-1),
    peers: O.pop.length, scores: 'Held-out Brier and AUC (0.5 = base rate) score "has a token now"; the 12-month odds derive from it.' };
}
