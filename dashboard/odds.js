/* The launch odds: which protocols record a token, from the traded families (y = 1) against every ranked protocol (y = 0). */
'use strict';

const MIN_ODDS = 0.005, MAX_ODDS = 0.6;

const ODDS_TERMS = [
  { key: 'age', label: 'Months with no token', columns: (f) => [Math.log1p(f.months === null ? UNDATED_MONTHS : f.months), f.months === null ? 1 : 0] },
  { key: 'size', label: 'TVL tier (log)', columns: (f) => [logTvl(f)] },
  { key: 'category', label: 'Category (ridge)', byCategory: true },
  { key: 'growth', label: '7-day TVL growth', columns: (f) => [momentum(f)] },
  { key: 'chains', label: 'Chain count', columns: (f) => [Math.log(Math.max(1, f.chains))] },
];
const fitOdds = (items, terms, cats) => { const d = designFor(terms, cats); return { d, b: fitRidgeLogit(items.map(d.row), items.map((f) => f.y), d.penalty) }; };

function testOddsTerms(pop, terms, cats) {
  const fit = (tr) => fitOdds(tr, terms, cats), miss = (m, f) => sigmoid(dot(m.d.row(f), m.b)) - f.y, sq = (e) => e * e;
  return { cv: heldOut(pop, everyKth(pop.length, 10), fit, miss, sq).loss, wf: heldOut(pop, walkForwardFolds(pop), fit, miss, sq).loss };
}

/** Share of peers that record a token now and 12 months older, and the launch odds between them. */
const oddsAt = (fit, peer) => { const at = (extra) => sigmoid(dot(fit.d.row({ ...peer, months: (peer.months ?? UNDATED_MONTHS) + extra }), fit.b)), now = at(0), later = at(SCENARIO.months);
  return { now, later, hazard: clamp((later - now) / (1 - now), MIN_ODDS, MAX_ODDS) }; };

function oddsStage(pop) {
  const cats = [...new Set(pop.map((f) => f.category))].sort(), run = chooseTerms(ODDS_TERMS, (t) => testOddsTerms(pop, t, cats));
  if (!run.kept.some((t) => t.key === 'age')) run.kept.unshift(ODDS_TERMS[0]);   // the horizon needs an age
  return { run, fit: fitOdds(pop, run.kept, cats), cats, pop };
}
/** A refit on resampled peers: the launch odds it gives a peer row. */
function oddsRefit(O, resample) { const of = fitOdds(resample(O.pop), O.run.kept, O.cats); return (peer) => oddsAt(of, peer).hazard; }

const oddsRow = (r, run) => ({ launch_odds: round(r.odds, 4), hazard: round(r.hazard, 4), guard: r.guard, peers_with_token_now: round(r.now, 3), peers_with_token_later: round(r.later, 3),
  odds_factors: factorParts(run.oddsFit, r.peer).map((e) => ({ key: e.key, factor: round(Math.exp(e.v), 4) })) });
function oddsSection(run) {
  const of = run.oddsRun.final, oflat = run.oddsRun.table[0];
  return { kept: run.oddsRun.kept.map((t) => t.key), table: termTable(run.oddsRun, (x) => x), brier_cv: round(of.cv, 4), base_cv: round(oflat.cv, 4), peers: run.pop.length };
}
