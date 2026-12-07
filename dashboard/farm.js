/* The farm plan: dollars and time for every step, the verdict, and the board's farm fields. */
'use strict';

const FARM_PER_HOUR = 10;
const PAYOUT_CHAINS = new Set(['Ethereum', 'Solana', 'Arbitrum', 'Optimism', 'Base', 'Avalanche', 'Polygon', 'Binance', 'Tron', 'TON', 'Sui', 'Aptos', 'Near', 'Bitcoin', 'Stellar', 'Sei', 'Hyperliquid L1']); // exchanges pay USDC out to these directly (assumed)
const GAS = { Ethereum: 4, Bitcoin: 2.5, Tron: 1.2, Avalanche: 0.1, Binance: 0.08, Arbitrum: 0.06, Linea: 0.06, Scroll: 0.06,
  Optimism: 0.05, Base: 0.04, Berachain: 0.05, TON: 0.04, Mantle: 0.03, Sonic: 0.03, Unichain: 0.03, Monad: 0.03, Polygon: 0.02,
  Sui: 0.02, Sei: 0.02, Plasma: 0.02, 'Hyperliquid L1': 0.02, Solana: 0.01, Aptos: 0.01, Near: 0.01, Stellar: 0.01 }; // $ per transaction (house estimate)

const KINDS = [[/Lending|Collateral/, 'lend'], [/CDP/, 'cdp'], [/Dex|Liquidity|Launchpad|OTC/, 'dex'], [/Derivatives|Options|Prediction/, 'perp'],
  [/RWA|CeDeFi|Card|Payments/, 'rwa'], [/Staking|Restaking|Governance/, 'stake'], [/Chain|Privacy/, 'chain']];
const ACTIONS = {                                  // [what to do, transactions, hands-on minutes, elapsed, holding cost a year, what that cost is]
  lend: ["supply USDC to {n}'s largest market and borrow at most 30% against it once, health factor above 2.5", 3, 25, '2 h', 0.003, 'borrow interest above the supply yield'],
  cdp: ['lock the accepted collateral in {n}, mint its stablecoin at no more than 40% of the limit, park it in the savings or pool product if there is one, repay at exit', 4, 30, '2 h', 0.003, 'stability fees on the minted debt'],
  dex: ["add liquidity to {n}'s deepest stable pair and make two small swaps through it", 3, 20, '1 h', 0.005, 'slippage and impermanent loss'],
  perp: ['deposit USDC as margin on {n} and place two small maker orders a week at 2x leverage or less', 3, 25, '1 h', 0.005, 'funding and trading fees'],
  rwa: ["finish {n}'s onboarding (KYC where asked) and subscribe the minimum to its flagship fund", 2, 45, '1-3 days', 0.002, 'fund fees above the T-bill yield'],
  stake: ['deposit the accepted asset into {n} and delegate it to one active operator', 2, 20, '1 h', 0.002, 'operator fees and unbonding lag'],
  chain: ['bridge into {n} and use five native apps once each (swap, lend, mint, stake, vote)', 5, 35, '2 h', 0.005, 'bridge slippage and an idle balance'],
  vault: ["deposit USDC into {n}'s largest vault or strategy that publishes a risk report", 2, 15, '1 h', 0.002, 'vault fees'],
};
const kindOf = (category) => (KINDS.find(([re]) => re.test(category || '')) || [0, 'vault'])[1];
/** Expected yearly loss to a hack, depeg or rug, from the snapshot's own figures (tiers stated on the page). */
function riskPerYear(p) {
  const months = p.months_no_token;
  return (p.tvl_usd >= 1e8 ? 0.003 : p.tvl_usd >= 2e7 ? 0.006 : 0.012) + (months !== null && months < 6 ? 0.005 : 0) + ((p.change_7d ?? 0) <= -15 ? 0.005 : 0);
}
const hours = (min) => (min >= 90 ? (min / 60).toFixed(1) + ' h' : Math.round(min) + ' min');
const step = (name, cost, min, elapsed, text) => `${name} · ${usd(cost)} · ${hours(min)} hands-on · ${elapsed} elapsed: ${text}`;

/** One protocol's farm at one scenario: each step with dollars, hands-on and elapsed time, then totals and the call. */
function costFarm(p, v, sc) {
  const chains = p.chains.length ? p.chains : ['Ethereum'], gasOf = (c) => GAS[c] ?? 0.3, direct = chains.filter((c) => PAYOUT_CHAINS.has(c)), weeks = Math.round(sc.months * 4.345);
  const chain = [...(direct.length ? direct : chains)].sort((a, b) => gasOf(a) - gasOf(b) || (a < b ? -1 : 1))[0], gas = gasOf(chain), bridged = !PAYOUT_CHAINS.has(chain);
  const [action, txs, actMin, actElapsed, drag, dragWhat] = ACTIONS[kindOf(p.category)], rate = riskPerYear({ ...p, months_no_token: v.peer.months });
  const money = { fund: round((chain === 'Ethereum' ? 3 : 1) + gas + (bridged ? 3.5 : 0), 2), position: round(gas * txs, 2), cadence: round(gas * sc.months, 2), risk: round(sc.deposit * rate * sc.months / 12, 2), hold: round(sc.deposit * drag * sc.months / 12, 2), exit: round(gas * 2, 2) };
  const weekly = rate > 0.008 ? 5 : 3, mins = { verify: 15, size: 5, fund: bridged ? 35 : 20, position: actMin, points: 10, cadence: weeks * weekly + sc.months * 6 + 20, risk: 5, exit: 15 };
  const fees = round(money.fund + money.position + money.cadence + money.exit, 2), handsOn = sum(Object.values(mins)) / 60;
  const ifLaunch = (sc.deposit / v.tvl4w) * v.launchValue * sc.share, drop = ifLaunch * v.odds, net = drop - fees - money.hold - money.risk, perHour = net / handsOn;
  const breakeven = (fees + money.hold + money.risk) / Math.max(ifLaunch, 1e-9), shrinking = (p.change_7d ?? 0) <= -20, bill = sc.deposit * sc.billRate * sc.months / 12;
  const call = net > 0 && perHour >= FARM_PER_HOUR && !shrinking ? 'FARM' : net > 0 ? 'MARGINAL' : 'SKIP', young = v.peer.months !== null && v.peer.months < 6;
  const floorShare = (p.change_7d ?? 0) <= -15 ? 0.75 : 0.6, floorTvl = Math.round(p.tvl_usd * floorShare), keep = usd(Math.max(2, gas * 10)), wd = usd(chain === 'Ethereum' ? 3 : 1);
  const steps = [
    step('Verify', 0, mins.verify, 'same day', `open defillama.com/protocol/${p.slug}, follow its link to ${p.name}'s site, check that no token, claim or TGE page is live. DefiLlama showing none is not proof.`),
    step('Size', 0, mins.size, 'same day', `a ${usd(sc.deposit)} deposit is ${((sc.deposit / v.tvl4w) * 1e6).toFixed(1)} ppm of its ${usd(v.tvl4w)} projected TVL. If ${usd(v.launchValue)} launches with ${Math.round(sc.share * 100)}% to depositors pro rata the slice is ${usd(ifLaunch)}; at ${(v.odds * 100).toFixed(1)}% odds in ${sc.months} months the expected drop is ${usd(drop)}.`),
    step('Fund', money.fund, mins.fund, bridged ? '~2 h' : '~1 h', bridged ? `withdraw USDC from an exchange to Base (${wd} fee), bridge to ${chain} (${usd(3.5)}; no exchange is assumed to pay out there) and send one ${usd(gas)} transaction; keep ${keep} for gas.`
      : `withdraw USDC from an exchange straight to ${chain}, ${chains.length > 1 ? 'its cheapest direct chain of ' + chains.length : 'its only chain'}: ${wd} withdrawal fee plus ${usd(gas)} for one transaction; keep ${keep} for gas.`),
    step('Position', money.position, mins.position, actElapsed, `on ${chain}, ${action.replace('{n}', p.name)} (${txs} transactions at ${usd(gas)} each).`),
    step('Points', 0, mins.points, 'same day', young ? 'under 6 months old, so expect a first points season: link the wallet now and note the season end.'
      : `tracked ${v.peer.months === null ? 'an unreported time' : v.peer.months.toFixed(0) + ' months'} with no token: look for a points page and link the wallet; with none, the drop rides time-weighted deposits.`),
    step('Weekly cadence', money.cadence, mins.cadence, `${weeks} weeks`, `each week ${weekly} minutes on the position and its TVL, each month 6 more to claim or compound (1 transaction, ${usd(gas)}); log every transaction hash, date and amount, so a claim can prove time-weighted deposits.`),
    step('Holding', money.hold, 0, `${weeks} weeks`, `assumed ${round(drag * 100, 1)}% a year of the deposit for ${dragWhat} (${usd(money.hold)} over ${sc.months} months); the snapshot has no figure for it.`),
    step('Risk cap', money.risk, mins.risk, '5 min', `expected loss to a hack, depeg or rug is ${round(rate * 100, 1)}% a year for its size, age and trend (${usd(money.risk)} over ${sc.months} months). Cap it at ${usd(sc.deposit)}, no leverage above 2x; a token that never comes is the other way to lose.`),
    step('Exit trigger', money.exit, mins.exit, 'any day', `withdraw the same day if its TVL prints below ${usd(floorTvl)} (${Math.round(floorShare * 100)}% of today's ${usd(p.tvl_usd)}), if one week prints below -25%, or if ${sc.months} months pass with no token; so does an announced drop under 2% of supply.`),
    `Verdict · ${call} ${net >= 0 ? '+' : '-'}${usd(Math.abs(net))} · ${hours(handsOn * 60)} hands-on · ${weeks} weeks elapsed: expected drop ${usd(drop)} minus fees ${usd(fees)} minus holding cost ${usd(money.hold)} minus expected loss ${usd(money.risk)} = ${usd(net)}, ${usd(perHour)} an hour${shrinking && net > 0 && perHour >= FARM_PER_HOUR ? ' (held at MARGINAL: TVL down 20% this week)' : ''}. It breaks even at ${(Math.min(breakeven, 9.99) * 100).toFixed(1)}% odds against the model's ${(v.odds * 100).toFixed(1)}%. The deposit otherwise earns a ${round(sc.billRate * 100, 0)}% T-bill (${usd(bill)}).`,
  ];
  return { chain, gas, bridged, fees, hold: money.hold, risk: money.risk, rate, ifLaunch, drop, handsOn, weeks, net, perHour, breakeven, call, floorTvl, bill, steps };
}

const farmRow = (r, run, sc) => {
  const f = costFarm(r.p, r, sc);
  return { farm: { chain: f.chain, drop_usd: round(f.drop, 2), fees_usd: f.fees, hold_usd: f.hold, risk_usd: f.risk, risk_rate: round(f.rate, 4), hands_on_hours: round(f.handsOn, 2), net_usd: round(f.net, 2), net_per_hour: round(f.perHour, 2), breakeven_odds: round(Math.min(f.breakeven, 9.99), 4), call: f.call },
    farm_steps: f.steps };
};
function farmSection(rows) { const calls = { FARM: 0, MARGINAL: 0, SKIP: 0 }; for (const r of rows) calls[r.farm.call]++; return { calls }; }
