/* Launch radar core: stated assumptions, small maths, ridge fits, held-out folds and the term chooser. The page loads these
   plain scripts in one scope, in this order: core, ledger, value, odds, farm, model, page. main.ts runs the same files in Node. */
'use strict';

const SCENARIO = { deposit: 10000, share: 0.1, months: 12, billRate: 0.04 };   // stated assumptions (the page prints them)
const UNDATED_MONTHS = 24;                                                     // no listing date: counted as 24 months old
const RIDGE = 4;                                                               // ridge penalty on a category column

const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const sum = (a) => a.reduce((s, x) => s + x, 0);
const mean = (a) => (a.length ? sum(a) / a.length : 0);
const dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0);
const sigmoid = (t) => 1 / (1 + Math.exp(-t));
const round = (x, d) => Math.round(x * 10 ** d) / 10 ** d;
const quantile = (a, q) => { const s = [...a].sort((x, y) => x - y), at = (s.length - 1) * q, i = Math.floor(at);
  return s.length ? s[i] + (s[Math.min(i + 1, s.length - 1)] - s[i]) * (at - i) : 0; };
function usd(n) { const a = Math.abs(n), sign = n < 0 ? '-$' : '$';
  if (a >= 1e9) return sign + (a / 1e9).toFixed(2) + 'B';
  if (a >= 1e6) return sign + (a / 1e6).toFixed(1) + 'M';
  if (a >= 1e4) return sign + (a / 1e3).toFixed(1) + 'k';
  return sign + (a >= 100 ? Math.round(a).toLocaleString('en-US') : a.toFixed(2)); }

// regression: ridge least squares, a robust (Huber) version, ridge logistic
function solveLinear(A, b) {                                      // Gaussian elimination with partial pivoting
  const n = b.length, M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = c + 1; r < n; r++) { const f = M[r][c] / (M[c][c] || 1e-12); for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]; }
  }
  const x = new Array(n).fill(0);
  for (let r = n - 1; r >= 0; r--) { let s = M[r][n]; for (let k = r + 1; k < n; k++) s -= M[r][k] * x[k]; x[r] = s / (M[r][r] || 1e-12); }
  return x;
}
/** Weighted ridge normal equations (X'WX + diag(penalty)) b = X'Wz. */
function weightedRidge(X, z, w, penalty) {
  const k = penalty.length, A = penalty.map((p, i) => Object.assign(new Array(k).fill(0), { [i]: p })), b = new Array(k).fill(0);
  X.forEach((x, n) => { const on = []; for (let i = 0; i < k; i++) if (x[i]) on.push(i);
    for (const i of on) { b[i] += w[n] * x[i] * z[n]; for (const j of on) A[i][j] += w[n] * x[i] * x[j]; } });
  return solveLinear(A, b);
}
/** Huber-weighted ridge, ten reweighting rounds, so a few outlier tokens cannot drag the curve. */
function fitHuberRidge(X, y, penalty) {
  let w = y.map(() => 1), b = null;
  for (let round_ = 0; round_ < 10; round_++) {
    b = weightedRidge(X, y, w, penalty);
    const miss = X.map((x, n) => y[n] - dot(x, b)), cut = 1.345 * Math.max(0.05, 1.4826 * quantile(miss.map(Math.abs), 0.5));
    w = miss.map((e) => (Math.abs(e) <= cut ? 1 : cut / Math.abs(e)));
  }
  return b;
}
/** Ridge logistic regression, eight Newton steps. */
function fitRidgeLogit(X, y, penalty) {
  let b = penalty.map(() => 0);
  for (let step = 0; step < 8; step++) {
    const p = X.map((x) => sigmoid(dot(x, b))), w = p.map((q) => Math.max(q * (1 - q), 1e-6));
    b = weightedRidge(X, X.map((x, n) => dot(x, b) + (y[n] - p[n]) / w[n]), w, penalty);
  }
  return b;
}

// candidate terms, each kept only if it lowers BOTH held-out misses
const logTvl = (f) => Math.log(f.tvl) - Math.log(1e8);
const momentum = (f) => clamp(f.growth, -30, 30) / 10;
/** Intercept, each term's columns, one ridge column per category. */
function designFor(terms, categories) {
  const penalty = [0], spans = [];
  for (const t of terms) {
    const from = penalty.length;
    if (t.byCategory) categories.forEach(() => penalty.push(RIDGE)); else t.columns({ tvl: 1e8, growth: 0, months: 0, chains: 1, members: 1 }).forEach(() => penalty.push(0.01));
    spans.push({ key: t.key, from, to: penalty.length });
  }
  const row = (f) => [1, ...terms.flatMap((t) => (t.byCategory ? categories.map((c) => (f.category === c ? 1 : 0)) : t.columns(f)))];
  return { penalty, spans, row };
}

/** Walk-forward folds: oldest listings first; train on the past, test the next block. */
function walkForwardFolds(items) {
  const order = items.map((f, i) => [f.months === null ? 1e9 : f.months, i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]).map((e) => e[1]);
  const n = order.length, start = Math.floor(n * 0.4), step = Math.ceil((n - start) / 3), folds = [];
  for (let s = start; s < n; s += step) folds.push({ train: order.slice(0, s), test: order.slice(s, s + step) });
  return folds;
}
const everyKth = (n, k) => Array.from({ length: k }, (_, f) => ({ train: [...Array(n).keys()].filter((i) => i % k !== f), test: [...Array(n).keys()].filter((i) => i % k === f) }));
function heldOut(items, folds, fit, miss, loss) {
  const misses = [];
  for (const { train, test } of folds) { const m = fit(train.map((i) => items[i])); for (const i of test) misses.push(miss(m, items[i])); }
  return { loss: mean(misses.map(loss)), misses };
}

/** Forward selection in a fixed order: a term stays only if both held-out misses fall; every verdict is kept. */
function chooseTerms(candidates, test) {
  let kept = [], now = test([]); const table = [{ key: 'flat', kept: true, cv: now.cv, wf: now.wf }];
  for (const t of candidates) {
    const trial = test([...kept, t]), ok = trial.cv < now.cv && trial.wf < now.wf;
    table.push({ key: t.key, label: t.label, kept: ok, cv: trial.cv, wf: trial.wf });
    if (ok) { kept = [...kept, t]; now = trial; }
  }
  return { kept, table, final: now };
}

/** One fit's parts for a row: the intercept and each term's share of the log prediction. */
const factorParts = (fit, f) => { const x = fit.d.row(f); return [{ key: 'base', v: fit.b[0] }, ...fit.d.spans.map((s) => ({ key: s.key, v: sum(x.slice(s.from, s.to).map((c, i) => c * fit.b[s.from + i])) }))]; };
/** The term-by-term table of one selection run, each held-out miss through x. */
const termTable = (run, x) => run.table.map((e) => ({ key: e.key, label: e.label || null, kept: e.kept, cv: round(x(e.cv), 4), wf: round(x(e.wf), 4) }));
/** A seeded random stream (mulberry32), so every run draws the same numbers. */
const seeded = (seed) => () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
