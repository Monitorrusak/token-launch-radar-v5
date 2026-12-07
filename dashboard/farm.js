/* The farm plan: each step in dollars, hours and dates, the call at the scenario deposit and at the best tier. */
'use strict';

const FARM_PER_HOUR = 10, FARM_COVER = 1.25, FARM_CAP = 0.0025, FARM_VEST = 0.1, FARM_TIERS = [1e3, 2.5e3, 5e3, 1e4, 2.5e4, 5e4], FARM_SHARES = [0.05, 0.1, 0.15];
const FARM_RISK = { tvl: [[1e8, 0.003], [2e7, 0.006], [0, 0.012]], young: [6, 0.005], fall: [-15, 0.005] };   // expected loss a year: by TVL, plus young (months), plus a weekly fall (%)
const GAS = { Ethereum: 4, Bitcoin: 2.5, Tron: 1.2, Avalanche: 0.1, Binance: 0.08 };   // $ a transaction (house estimate); 3 cents on any other chain
const FARM_PAID = new Set('Ethereum,Solana,Arbitrum,Optimism,Base,Avalanche,Polygon,Binance,Tron,TON,Sui,Aptos,Near,Bitcoin,Stellar,Sei,Hyperliquid L1'.split(','));   // exchanges pay USDC out here directly (assumed)
const FARM_KINDS = [   // [category, what to do, transactions, minutes, holding cost a year, what that is, failure mode, 1 if the position earns nothing while it waits]
  [/^Lending/, "supply USDC to {n}'s biggest market, borrow 30% against it once (health factor over 2.5)", 3, 25, .003, 'borrow cost over the supply yield', 'bad debt from an oracle misprice'],
  [/CDP/, "lock collateral in {n}, mint its stablecoin under 40% of the limit, save it in its pool, repay at exit", 4, 30, .003, 'stability fees', 'a stablecoin depeg'],
  [/Dex|Liquidity Man|Launchpad/, "add liquidity to {n}'s deepest stable pair, swap through it twice", 3, 20, .005, 'slippage and impermanent loss', 'a pool exploit'],
  [/Derivatives|Options|Prediction|OTC/, 'post USDC margin on {n}, place two small orders a week in its most liquid market at 2x or less', 3, 25, .005, 'trading fees', 'a liquidation or oracle failure', 1],
  [/RWA|CeDeFi/, "finish {n}'s KYC, subscribe the minimum to its flagship fund", 2, 45, .002, 'fund fees over the T-bill', 'an issuer or redemption gate'],
  [/taking|Collateral M|Governance|Insurance|BTC/, 'deposit the accepted asset into {n}, delegate it to one active operator', 2, 20, .002, 'operator fees', 'slashing or an unbonding queue'],
  [/^Chain$|Privacy|Payments|Card|Cross Chain/, 'fund a {n} wallet or account (bridge in if needed), use five of its apps or payment rails once each', 5, 35, .005, 'bridge and transfer fees', 'a bridge exploit, halted chain or frozen account', 1],
  [/Curator|Allocator/, "put USDC in the largest vault {n} curates; skip it if one market is over 40%", 2, 20, .002, 'curator fees', 'bad debt in a market it lent to'],
  [/^/, "put USDC in {n}'s largest vault with a risk report; read its withdrawal terms first", 2, 15, .002, 'vault fees', 'a strategy loss or withdrawal queue'],
];
const hours = (min) => (min >= 90 ? (min / 60).toFixed(1) + ' h' : Math.round(min) + ' min');

/** One protocol's farm at one scenario (sc.asOf dates it): the `steps` and the `farm` fields. */
function costFarm(p, v, sc) {
  const u = usd, P = (x, d = 1) => (x * 100).toFixed(d) + '%', S = (x) => (x < 0 ? '-' : '+') + u(Math.abs(x)), K = (d) => '$' + d / 1e3 + 'k', R = (x) => round(x, 2), chg = p.change_7d ?? 0, months = v.peer.months, young = months !== null && months < FARM_RISK.young[0];
  const chains = p.chains.length ? p.chains : ['Ethereum'], gasOf = (c) => GAS[c] ?? 0.03, weeks = Math.round(sc.months * 4.345), t0 = Date.parse(sc.asOf);
  const chain = [...chains].sort((a, b) => FARM_PAID.has(b) - FARM_PAID.has(a) || gasOf(a) - gasOf(b) || (a < b ? -1 : 1))[0], gas = gasOf(chain), bridged = !FARM_PAID.has(chain);
  const [, action, txs, actMin, drag, dragWhat, failure, idle] = FARM_KINDS.find(([re]) => re.test(p.category || '')), rate = FARM_RISK.tvl.find(([t]) => p.tvl_usd >= t)[1] + (young ? FARM_RISK.young[1] : 0) + (chg <= FARM_RISK.fall[0] ? FARM_RISK.fall[1] : 0);
  const weekly = rate > 0.008 ? 5 : 3, fundMin = bridged ? 35 : 20, cadMin = weeks * weekly + sc.months * 6 + 20, handsOn = (65 + fundMin + actMin + cadMin) / 60, wd = chain === 'Ethereum' ? 3 : 1, bill = (sc.deposit * sc.billRate * sc.months) / 12;
  const fund = wd + gas + (bridged ? 3.5 : 0), position = gas * txs, cadence = gas * sc.months, exit = gas * 2, fees = fund + position + cadence + exit, cap = Math.round(FARM_CAP * p.tvl_usd);
  // one deposit and drop share: the drop is what a seller keeps after slippage, vest drift and claim gas, times the odds
  const econ = (d, s) => {
    const gross = (d / v.tvl4w) * v.launchValue * s, slip = Math.min(0.3, (4 * d * s) / v.tvl4w), slice = Math.max(0, gross * (1 - slip) * (1 - FARM_VEST) - 2 * gas), hold = (d * (drag + (idle ? sc.billRate : 0)) * sc.months) / 12;
    const risk = (d * rate * sc.months) / 12, drop = slice * v.odds, costs = fees + hold + risk, net = drop - costs, perHour = net / handsOn, breakeven = costs / Math.max(slice, 1e-9), cover = v.odds / breakeven;
    return { deposit: d, gross, slip, slice, hold, risk, drop, net, perHour, breakeven, cover, call: net > 0 && perHour >= FARM_PER_HOUR && cover >= FARM_COVER && chg > -20 ? 'FARM' : net > 0 ? 'MARGINAL' : 'SKIP' };
  };
  const tiers = FARM_TIERS.map((d) => econ(d, sc.share)), best = tiers.filter((t) => t.deposit <= Math.max(cap, FARM_TIERS[0])).reduce((b, t) => (t.perHour > b.perHour ? t : b)), grid = FARM_TIERS.map((d) => FARM_SHARES.map((s) => Math.round(econ(d, s).net)));
  const { gross, slip, slice, hold, risk, drop, net, perHour, breakeven, cover, call } = econ(sc.deposit, sc.share), first = (8 - new Date(t0).getUTCDay()) % 7 || 7, day = (n) => new Date(t0 + (first + n) * 864e5).toISOString().slice(0, 10);
  const end = Math.round(sc.months * 30.44), mid = Math.round(end / 2), floorShare = chg <= -15 ? 0.75 : 0.6, floor = u(Math.round(p.tvl_usd * floorShare)), odds = P(v.odds);
  const why = net > 0 ? '' : drop <= hold + risk ? ` The drop (${P(drop / sc.deposit, 2)} of the deposit) is below holding and loss (${P((hold + risk) / sc.deposit, 2)}) at any size.` : ` Fees of ${u(fees)} exceed the drop at this size.`;
  const steps = [
    ['Verify', 0, 15, 'same day', `${day(0)}: open defillama.com/protocol/${p.slug}, then ${p.name}'s site and X: is a token, claim page or points programme live? ${v.twin ? `Its name starts like traded token ${v.twin.key}: confirm it will not launch under it (odds halved).` : v.parent ? 'It may sit under a parent with a token (inferred, odds halved): check the parent.' : 'A DefiLlama record with no token is not proof.'}`],
    ['Size', 0, 5, 'same day', `${K(sc.deposit)} is ${((sc.deposit / v.tvl4w) * 1e6).toFixed(1)} ppm of its ${u(v.tvl4w)} projected TVL, so ${Math.round(sc.share * 100)}% of a ${u(v.launchValue)} launch is ${u(gross)}, ${u(drop)} expected at ${odds} odds once sold. ${best.net > 0 ? 'Best tier' : 'No tier wins; least bad'} ${K(best.deposit)}; cap ${u(cap)} (${P(FARM_CAP, 2)} of TVL)${sc.deposit > cap ? ', exceeded here' : ''}.`],
    ['Fund', fund, fundMin, bridged ? '~2 h' : '~1 h', `withdraw USDC from an exchange ${bridged ? `to Base (${u(wd)}), bridge to ${chain} (${u(3.5)}; no exchange pays out there)` : `straight to ${chain}${chains.length > 1 ? ` (cheapest of ${chains.length})` : ''} (${u(wd)})`}, send one ${u(gas)} transaction, keep ${u(Math.max(2, gas * 10))} for gas.`],
    ['Position', position, actMin, actMin > 40 ? '1-3 days' : '1-2 h', `on ${chain}, ${action.replace('{n}', p.name)} (${txs} transactions at ${u(gas)}).`],
    ['Points', 0, 10, 'same day', (young ? 'under 6 months old, so a points season is likely: link the wallet now and note its end date.' : `${months === null ? 'undated, counted as 24 months' : months.toFixed(0) + ' months'} with no token: find its points page and link the wallet.`) + (Math.abs(chg) >= 10 ? ` TVL ${chg > 0 ? '+' : ''}${chg.toFixed(0)}% this week: find out why.` : '')],
    ['Weekly cadence', cadence, cadMin, `${weeks} weeks`, `every Monday ${day(7)} to ${day(7 * (weeks - 1))}: ${weekly} min on TVL against its ${floor} exit floor; claim or compound ${day(30)} and every 30 days (${u(gas)}), logging each hash.`],
    ['Holding', hold, 0, `${weeks} weeks`, `${dragWhat}, assumed ${P(drag)} a year${idle ? ` plus the ${P(sc.billRate, 0)} T-bill, as this position earns nothing while it waits` : '; the position is assumed to earn about the T-bill, so only the shortfall counts'}.`],
    ['Risk cap', risk, 5, '5 min', `expected loss ${P(rate)} a year (${u(p.tvl_usd)} TVL${young ? ', under 6 months old' : ''}${chg <= -15 ? ', falling 15%+ this week' : ''}); failure mode: ${failure}. Cap ${K(sc.deposit)}, no leverage above 2x.`],
    ['Exit trigger', exit, 15, 'any day', `out the same day if TVL prints below ${floor} (${Math.round(floorShare * 100)}% of ${u(p.tvl_usd)}) or a week prints below -25%; review ${day(mid)}: no points page or token news means out; ${day(end)} ends the ${sc.months}-month horizon.`],
    ['Claim and sell', 0, 15, '~3 months', `if a token launches, claim on day one and sell as it vests: two transactions (${u(2 * gas)}), ${P(slip, 2)} slippage and an assumed ${P(FARM_VEST, 0)} vest drift leave ${u(slice)} of ${u(gross)}.`],
    [`Verdict · ${call} ${S(net)}`, null, handsOn * 60, `${weeks} weeks`, `drop ${u(drop)} minus fees ${u(fees)}, holding ${u(hold)} and expected loss ${u(risk)} = ${u(net)}, ${u(perHour)} an hour; it breaks even at ${(Math.min(breakeven, 9.99) * 100).toFixed(1)}% odds against the model's ${odds} (${cover.toFixed(2)}x; FARM needs ${u(FARM_PER_HOUR)} an hour and ${FARM_COVER}x). At ${K(best.deposit)}: ${best.call} ${S(best.net)}, ${u(best.perHour)} an hour. Not farming earns ${u(bill)} in a ${P(sc.billRate, 0)} T-bill${idle ? ', already charged' : `; were this position to earn nothing, net over it would be ${S(net - bill)}`}.${why}`],
  ].map(([name, cost, min, elapsed, text]) => `${name}${cost === null ? '' : ' · ' + u(cost)} · ${hours(min)} hands-on · ${elapsed} elapsed: ${text}`);
  const schedule = [[0, 'Set-up day'], [7, 'First weekly check, then every Monday'], [30, 'First monthly claim and compound, then every 30 days'], [mid, 'Exit review'], [end, 'End of the horizon: withdraw, claim and sell what has vested']].map(([n, what]) => ({ date: day(n), what }));
  return { steps, farm: { chain, drop_usd: R(drop), fees_usd: R(fees), hold_usd: R(hold), risk_usd: R(risk), risk_rate: round(rate, 4), hands_on_hours: R(handsOn), net_usd: R(net), net_per_hour: R(perHour), breakeven_odds: round(Math.min(breakeven, 9.99), 4), call,
    capital_cost_usd: R(bill), cap_usd: cap, best_deposit: best.deposit, best: { call: best.call, net_usd: R(best.net), net_per_hour: R(best.perHour) },
    tiers: tiers.map((t) => ({ deposit: t.deposit, net_usd: R(t.net), net_per_hour: R(t.perHour) })), net_grid: grid, schedule } };
}

const farmRow = (r, run, sc) => { const f = costFarm(r.p, r, { ...sc, asOf: run.asOf }); return { farm: f.farm, farm_steps: f.steps }; };
function farmSection(rows) {
  const count = (of) => { const c = { FARM: 0, MARGINAL: 0, SKIP: 0 }; for (const r of rows) c[of(r)]++; return c; }, qs = [0, 0.1, 0.5, 0.9, 1], at = (of) => qs.map((q) => round(quantile(rows.map(of), q), 1));
  return { calls: count((r) => r.farm.call), best_calls: count((r) => r.farm.best.call), loss_at_any_size: rows.filter((r) => r.farm.drop_usd <= r.farm.hold_usd + r.farm.risk_usd).length, per_hour_quantiles: qs, per_hour_at_deposit: at((r) => r.farm.net_per_hour), per_hour_at_best: at((r) => r.farm.best.net_per_hour),
    tiers: FARM_TIERS, shares: FARM_SHARES, cap_share: FARM_CAP, cover_min: FARM_COVER, vest: FARM_VEST, risk_tiers: FARM_RISK };
}
