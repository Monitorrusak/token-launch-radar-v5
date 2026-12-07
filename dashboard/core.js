/* Launch radar core: assumptions, small maths, ridge fits, held-out folds and the term chooser (one shared scope, see index.html). */
'use strict';

const SCENARIO = { deposit: 10000, share: 0.1, months: 12, billRate: 0.04 };  // stated assumptions, printed by the page
const UNDATED_MONTHS = 24;  // no listing date: counted as 24 months old
const RIDGE = 4;            // penalty on a category column

const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const sum = (a) => a.reduce((s, x) => s + x, 0);
const mean = (a) => (a.length ? sum(a) / a.length : 0);
const dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0);
const sigmoid = (t) => 1 / (1 + Math.exp(-t));
const round = (x, d) => Math.round(x * 10 ** d) / 10 ** d;
const quantile = (a, q) => { const s = [...a].sort((x, y) => x - y), at = (s.length - 1) * q, i = Math.floor(at);
  return s.length ? s[i] + ((s[i + 1] ?? s[i]) - s[i]) * (at - i) : 0; };
function usd(n) { const a = Math.abs(n), sign = n < 0 ? '-$' : '$';
  if (a >= 1e9) return sign + (a / 1e9).toFixed(2) + 'B';
  if (a >= 1e6) return sign + (a / 1e6).toFixed(1) + 'M';
  if (a >= 1e4) return sign + (a / 1e3).toFixed(1) + 'k';
  return sign + (a >= 100 ? Math.round(a).toLocaleString('en-US') : a.toFixed(2)); }

function solveLinear(A, b) {  // Gaussian elimination with partial pivoting
  const n = b.length, M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = c + 1; r < n; r++) { const f = M[r][c] / (M[c][c] || 1e-12); for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]; }
  }
  const x = Array(n).fill(0);
  for (let r = n - 1; r >= 0; r--) { let s = M[r][n]; for (let k = r + 1; k < n; k++) s -= M[r][k] * x[k]; x[r] = s / (M[r][r] || 1e-12); }
  return x;
}
/** Weighted ridge normal equations (X'WX + diag(penalty)) b = X'Wz. */
function weightedRidge(X, z, w, penalty) {
  const A = penalty.map((p, i) => penalty.map((_, j) => (i === j ? p : 0))), b = penalty.map(() => 0);
  X.forEach((x, n) => { const on = []; x.forEach((v, i) => { if (v) on.push(i); });
    for (const i of on) { b[i] += w[n] * x[i] * z[n]; for (const j of on) A[i][j] += w[n] * x[i] * x[j]; } });
  return solveLinear(A, b);
}
/** Huber-weighted ridge, ten reweighting rounds, so a few outlier tokens cannot drag the curve. */
function fitHuberRidge(X, y, penalty) {
  let w = y.map(() => 1), b;
  for (let pass = 0; pass < 10; pass++) {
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

const logTvl = (f) => Math.log(f.tvl) - Math.log(1e8);
const momentum = (f) => clamp(f.growth, -30, 30) / 10;
/** Intercept, each term's columns, one ridge column per category. */
function designFor(terms, categories) {
  const penalty = [0], spans = [], probe = { tvl: 1e8, growth: 0, months: 0, chains: 1, members: 1 };
  for (const t of terms) {
    const from = penalty.length;
    penalty.push(...(t.byCategory ? categories.map(() => RIDGE) : t.columns(probe).map(() => 0.01)));
    spans.push({ key: t.key, from, to: penalty.length });
  }
  return { penalty, spans, row: (f) => [1, ...terms.flatMap((t) => (t.byCategory ? categories.map((c) => +(f.category === c)) : t.columns(f)))] };
}

/** Held out twice: k-fold (cv; k = n is leave-one-out) and walk-forward (wf: oldest listings first, train on the past, test the next block). */
function heldOut(items, k, fit, miss, loss) {
  const n = items.length, ids = [...Array(n).keys()], age = (i) => items[i].months ?? 1e9, oldest = ids.slice().sort((a, b) => age(b) - age(a));
  const start = Math.floor(n * 0.4), step = Math.ceil((n - start) / 3), kFold = [], forward = [];
  for (let f = 0; f < k; f++) kFold.push({ train: ids.filter((i) => i % k !== f), test: ids.filter((i) => i % k === f) });
  for (let s = start; s < n; s += step) forward.push({ train: oldest.slice(0, s), test: oldest.slice(s, s + step) });
  const go = (folds) => { const misses = [];
    for (const { train, test } of folds) { const m = fit(train.map((i) => items[i])); for (const i of test) misses.push(miss(m, items[i])); }
    return { loss: mean(misses.map(loss)), misses }; };
  const cv = go(kFold), wf = go(forward);
  return { cv: cv.loss, wf: wf.loss, misses: cv.misses, wfMisses: wf.misses };
}

/** Forward selection in a fixed order: a term stays only if both held-out misses fall; every verdict is kept. */
function chooseTerms(candidates, test) {
  const kept = [], table = [];
  let now = test([]);
  table.push({ key: 'flat', kept: true, cv: now.cv, wf: now.wf });
  for (const t of candidates) {
    const trial = test([...kept, t]), ok = trial.cv < now.cv && trial.wf < now.wf;
    table.push({ key: t.key, label: t.label, kept: ok, cv: trial.cv, wf: trial.wf });
    if (ok) { kept.push(t); now = trial; }
  }
  return { kept, table, final: now };
}

/** A row's log prediction as factors: the intercept and each term's share, exponentiated. */
const factorParts = (fit, f) => { const x = fit.d.row(f), { b } = fit, factor = (key, v) => ({ key, factor: round(Math.exp(v), 4) });
  return [factor('base', b[0]), ...fit.d.spans.map(({ key, from, to }) => factor(key, sum(x.slice(from, to).map((c, i) => c * b[from + i]))))]; };
const termTable = (run, x) => run.table.map(({ key, label, kept, cv, wf }) => ({ key, label: label || null, kept, cv: round(x(cv), 4), wf: round(x(wf), 4) }));
/** mulberry32: a seeded stream, so every run draws the same numbers. */
const seeded = (seed) => () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
