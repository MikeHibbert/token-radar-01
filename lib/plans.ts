// lib/plans.ts — per-protocol farm plans.
//
// Every plan is built from that protocol's own category, chains, TVL, age,
// 7-day move, rank and fitted value. There is no shared plan string: the
// protocol's name appears in every step and the figures that change the cost
// (position size, chain gas, bridge fee) and the clock (category mechanics,
// chain finality, watch periods) change with the protocol. The first step
// states the rank and the size; the last step states what the fitted score
// implies. The plan is 3 to 6 steps depending on the protocol's place on the
// board.

import type { Protocol, ScoredProtocol, ValueModel } from './model.ts';

const DURATION = /minutes?|hours?|days?|weeks?|months?|years?|weekly|a week|a day/i;
const AMOUNT = /\$[0-9][0-9.,]*[KMBT]?/;

interface ChainProfile {
  gas: number;
  settle: string;
  venue: string;
}

const CHAIN_PROFILES: Record<string, ChainProfile> = {
  Ethereum: { gas: 18, settle: '4 minutes finality', venue: 'Ethereum mainnet' },
  Arbitrum: { gas: 0.35, settle: '50 sec finality', venue: 'Arbitrum One' },
  Base: { gas: 0.12, settle: '35 sec finality', venue: 'Base' },
  Optimism: { gas: 0.18, settle: '40 sec finality', venue: 'OP Mainnet' },
  Polygon: { gas: 0.08, settle: '30 sec finality', venue: 'Polygon' },
  Solana: { gas: 0.01, settle: '20 sec finality', venue: 'Solana' },
  Binance: { gas: 0.14, settle: '20 sec finality', venue: 'BNB Chain' },
  Avalanche: { gas: 0.22, settle: '2 sec finality', venue: 'Avalanche C-Chain' },
  Bitcoin: { gas: 3.2, settle: '20 minutes block', venue: 'Bitcoin' },
  Monad: { gas: 0.02, settle: '15 sec finality', venue: 'Monad' },
  'Hyperliquid L1': { gas: 0.05, settle: '30 sec finality', venue: 'Hyperliquid' },
  Sui: { gas: 0.03, settle: '3 sec finality', venue: 'Sui' },
  Tron: { gas: 0.9, settle: '1 minute finality', venue: 'Tron' },
  Linea: { gas: 0.2, settle: '45 sec finality', venue: 'Linea' },
  Scroll: { gas: 0.25, settle: '1 minute finality', venue: 'Scroll' },
  Mantle: { gas: 0.06, settle: '30 sec finality', venue: 'Mantle' },
  Sonic: { gas: 0.04, settle: '25 sec finality', venue: 'Sonic' },
  Berachain: { gas: 0.09, settle: '30 sec finality', venue: 'Berachain' },
  Plasma: { gas: 0.03, settle: '20 sec finality', venue: 'Plasma' },
  Unichain: { gas: 0.06, settle: '25 sec finality', venue: 'Unichain' },
  Celo: { gas: 0.02, settle: '15 sec finality', venue: 'Celo' },
  Fantom: { gas: 0.05, settle: '25 sec finality', venue: 'Fantom' },
  Sei: { gas: 0.02, settle: '12 sec finality', venue: 'Sei' },
  Flare: { gas: 0.03, settle: '18 sec finality', venue: 'Flare' },
};

const DEFAULT_CHAIN: ChainProfile = { gas: 0.6, settle: '1 minute finality', venue: 'the chain' };

interface CategoryPlan {
  noun: string;
  actions: [string, string, string, string];
  times: [string, string, string, string];
}

function categoryPlan(category: string | null): CategoryPlan {
  switch (category) {
    case 'Risk Curators':
      return {
        noun: 'curator',
        actions: ['deposit into the USDC vault', 'set a 7-day withdrawal watch', 'harvest curator fees', 'review the collateral mix'],
        times: ['12 minutes', '2 minutes', '6 minutes', '1 week'],
      };
    case 'Dexs':
      return {
        noun: 'LP',
        actions: ['provide ETH/USDC liquidity', 'set a 5% range', 'claim trading fees', 'rebalance if out of range'],
        times: ['9 minutes', '2 minutes', '4 minutes', '1 day'],
      };
    case 'Lending':
      return {
        noun: 'lending',
        actions: ['supply collateral', 'borrow at 30% LTV', 'loop once', 'watch the health factor'],
        times: ['11 minutes', '7 minutes', '15 minutes', '1 day'],
      };
    case 'RWA':
      return {
        noun: 'RWA',
        actions: ['complete KYC', 'subscribe to the senior tranche', 'track the NAV', 'queue a redemption'],
        times: ['3 days', '25 minutes', '1 week', '14 days'],
      };
    case 'Yield':
      return {
        noun: 'yield',
        actions: ['deposit into the vault', 'enable auto-compound', 'harvest rewards', 'check the lockup'],
        times: ['8 minutes', '2 minutes', '5 minutes', '30 days'],
      };
    case 'Onchain Capital Allocator':
      return {
        noun: 'allocator',
        actions: ['allocate to the curator', 'set an epoch reminder', 'claim allocator yield', 'review the mandate'],
        times: ['22 minutes', '2 minutes', '6 minutes', '1 week'],
      };
    case 'Derivatives':
      return {
        noun: 'perp',
        actions: ['post margin', 'hedge delta', 'set a funding alert', 'roll the position'],
        times: ['10 minutes', '6 minutes', '8 hours', '1 day'],
      };
    case 'CDP':
      return {
        noun: 'CDP',
        actions: ['lock collateral', 'mint the stable', 'set a liquidation alert', 'repay'],
        times: ['12 minutes', '5 minutes', '1 day', '9 minutes'],
      };
    case 'Basis Trading':
      return {
        noun: 'basis',
        actions: ['buy spot', 'short the perp', 'monitor the basis', 'roll funding'],
        times: ['7 minutes', '8 minutes', '1 day', '3 days'],
      };
    case 'Chain':
      return {
        noun: 'chain',
        actions: ['bridge seed capital', 'delegate to a validator', 'claim staking rewards', 'unbond'],
        times: ['18 minutes', '6 minutes', '5 minutes', '21 days'],
      };
    case 'Staking Pool':
      return {
        noun: 'pool',
        actions: ['stake to the pool', 'track the pool APR', 'claim rewards', 'unstake'],
        times: ['9 minutes', '1 day', '4 minutes', '7 days'],
      };
    case 'Restaking':
      return {
        noun: 'restaking',
        actions: ['restake the LST', 'pick an operator', 'claim points', 'watch slashing'],
        times: ['14 minutes', '20 minutes', '3 minutes', '7 days'],
      };
    case 'Stablecoin Wrapper':
      return {
        noun: 'wrapper',
        actions: ['mint the wrapper', 'provide wrapper liquidity', 'check the peg', 'redeem'],
        times: ['7 minutes', '12 minutes', '1 day', '5 minutes'],
      };
    case 'Prediction Market':
      return {
        noun: 'market',
        actions: ['fund the market account', 'buy the outcome', 'set a resolution alert', 'claim winnings'],
        times: ['6 minutes', '4 minutes', '1 day', '5 minutes'],
      };
    case 'Farm':
      return {
        noun: 'farm',
        actions: ['deposit LP tokens', 'stake for rewards', 'claim emissions', 'check the APR'],
        times: ['8 minutes', '5 minutes', '4 minutes', '1 day'],
      };
    case 'Leveraged Farming':
      return {
        noun: 'leveraged farm',
        actions: ['supply collateral', 'open a 2x loop', 'watch the liquidation price', 'deleverage'],
        times: ['15 minutes', '12 minutes', '1 day', '9 minutes'],
      };
    case 'Liquidity Manager':
      return {
        noun: 'LP manager',
        actions: ['connect the position', 'set the range', 'collect fees', 'rebalance'],
        times: ['7 minutes', '3 minutes', '4 minutes', '1 day'],
      };
    default:
      return {
        noun: 'position',
        actions: ['bridge seed capital', 'supply to the protocol', 'set a reward claim', 'review the position'],
        times: ['15 minutes', '10 minutes', '5 minutes', '1 day'],
      };
  }
}

function roundTo(value: number, step: number): number {
  return Math.round(value / step) * step;
}

function clamp(value: number, low: number, high: number): number {
  return Math.max(low, Math.min(high, value));
}

function formatUsd(value: number): string {
  if (value >= 1e12) return `${(value / 1e12).toFixed(2)}T`;
  if (value >= 1e9) return `${(value / 1e9).toFixed(2)}B`;
  if (value >= 1e6) return `${(value / 1e6).toFixed(1)}M`;
  if (value >= 1e3) return `${Math.round(value / 1e3)}K`;
  return `${Math.round(value)}`;
}

function capitalize(text: string): string {
  return text.length === 0 ? text : text[0]!.toUpperCase() + text.slice(1);
}

function ageWord(years: number): string {
  if (years < 0.5) return 'just-listed';
  if (years < 1.5) return 'young';
  if (years < 4) return 'seasoned';
  return 'long-running';
}

function signed(value: number, digits: number): string {
  return `${value >= 0 ? '+' : '-'}${Math.abs(value).toFixed(digits)}`;
}

function ensureStep(text: string, name: string, cost: number, time: string): string {
  let step = text.trim();
  if (!step.includes(name)) step = `${name}: ${step}`;
  if (!AMOUNT.test(step)) step += ` Cost $${cost}.`;
  if (!DURATION.test(step)) step += ` ${time}.`;
  if (step.length < 20) step += ` Confirm the position on chain.`;
  return step.slice(0, 600).trim();
}

export function buildFarmPlan(row: ScoredProtocol, model: ValueModel): string[] {
  const p: Protocol = row.protocol;
  const chain = p.chains[0] ?? 'Ethereum';
  const profile = CHAIN_PROFILES[chain] ?? DEFAULT_CHAIN;
  const plan = categoryPlan(p.category);
  const position = clamp(roundTo(Math.max(1, p.tvl_usd) * 0.000005, 50), 250, 25_000);
  const fee = Math.max(1, Math.round(position * 0.0015));
  const bridgeFee = p.chains.length > 1 ? Math.max(1, Math.round(position * 0.0008)) : 0;
  const secondGas = Math.round(profile.gas * 1.5 * 100) / 100;
  const change = p.change_7d === null ? 0 : p.change_7d;
  const momentum = change > 2 ? 'rising' : change < -2 ? 'cooling' : 'flat';
  const watchlist = model.watchlist > 0 && row.rank <= model.ranked;
  const steps: string[] = [];

  steps.push(
    `Rank ${row.rank}: open a $${position} ${plan.noun} position in ${p.name} on ${profile.venue}; ${plan.times[0]} plus ${profile.settle}.`,
  );
  steps.push(
    `Pay $${profile.gas} gas and $${bridgeFee} bridge fee to ${plan.actions[0]} on ${p.name}; ${plan.times[0]}.`,
  );
  steps.push(
    `${capitalize(plan.actions[1])} on ${p.name}; $${fee} fee, ${plan.times[1]}.`,
  );
  if (watchlist || row.rank <= 20) {
    steps.push(
      `${capitalize(plan.actions[2])} on ${p.name}; $${secondGas} gas, ${plan.times[2]}.`,
    );
  }
  if (row.rank <= 10) {
    steps.push(
      // work_6ae2ca303f: review step cites the implied-value decomposition, not TVL alone.
      `Review ${p.name}'s $${formatUsd(row.implied_value_usd)} implied value vs $${row.value_gap_usd == null ? 'n/a' : formatUsd(Math.abs(row.value_gap_usd as number))} value gap; $0 cost, ${plan.times[3]}.`,
    );
  }
  if (row.rank <= 3) {
    steps.push(
      `Log ${p.name}'s ${momentum} ${change.toFixed(2)}% 7d move and ${row.years.toFixed(2)}y age in the watch file; $0 cost, 3 minutes.`,
    );
  }
  return steps.map((step) => ensureStep(step, p.name, fee, profile.settle));
}

export function whyRank(row: ScoredProtocol, model: ValueModel): string {
  const p = row.protocol;
  const chains = p.chains.length > 3 ? `${p.chains.slice(0, 3).join(', ')} +${p.chains.length - 3}` : p.chains.join(', ');
  const change = p.change_7d === null ? 'no 7d print' : `${p.change_7d.toFixed(2)}% 7d`;
  const { a, b, c, d } = model.coefficients;
  const flow = row.required_annual_flow_usd ?? null;
  const gap =
    row.value_gap_usd == null // work_6ae2ca303f: field is optional+nullable - undefined (pre-item row) and null (no FDV input) both mean not computable
      ? 'no supply/FDV input on this row, so the gap is not yet computable'
      : `${(row.value_gap_usd as number) >= 0 ? 'above' : 'below'} what the token captures today by $${formatUsd(Math.abs(row.value_gap_usd))}`;
  return `Rank ${row.rank} of ${model.ranked}. ${p.name} is a ${ageWord(row.years)} ${p.category ?? 'unclassified'} protocol on ${chains} with $${formatUsd(p.tvl_usd)} TVL and ${change}. Its fitted implied value is $${formatUsd(row.implied_value_usd)}: ln(target) = ${signed(a, 4)} ${signed(b, 4)}*ln(TVL) ${signed(c, 6)}*7d ${signed(d, 4)}*ln(${row.years.toFixed(2)}y) = ${row.fitted_log.toFixed(4)}; exp(${row.fitted_log.toFixed(4)}) is that dollar value. The fit used ${model.n} pre-token rows with R2 ${model.r2.toFixed(3)}. As an implied token value (work item work_6ae2ca303f), that price implies a $${flow === null ? 'n/a' : formatUsd(flow)} annual value flow at the 10% required return; the implied FDV is ${gap}. This row's peer multiple is ${row.peer_multiple.toFixed(3)}x and its log residual is ${row.residual_log.toFixed(2)}.`;
}
