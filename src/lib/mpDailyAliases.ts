import type { AccountIncome } from './mpAccountIncome';
import { getMPPaymentDayBounds } from './mpPaymentDate';

export const MP_ALIAS_LIMITS = [
  { id: 'diegozono_mp', alias: 'diegozono.mp', limit: 40_000_000 },
  { id: 'pagoszono_26', alias: 'pagoszono.26', limit: 40_000_000 },
  { id: 'cesara_daiana_010_mp', alias: 'cobroszono', limit: 30_000_000, overflowLimit: 40_000_000 },
];

export type PublishedAliasDay = { date: string; aliases: string[] };
export type AliasPlan = {
  date: string;
  expected: number;
  usesException: boolean;
  aliases: { alias: string; remaining: number; limit: number }[];
};
export type DailyAliases = {
  view: 'today';
  today: string;
  aliases: string[];
} | {
  view: 'planning';
  today: string;
  tomorrow: string;
  published: PublishedAliasDay[];
  plan: AliasPlan;
};

const SOLO_MIN_PACE_GAP = 0.1;
const SOLO_MAX_OVERSHOOT = 0.05;
const PACE_EPSILON = 1e-9;

export function nextAliasDay(today: string) {
  return getMPPaymentDayBounds(today)!.endExclusiveIso.slice(0, 10);
}

export function suggestDailyAliases(accounts: AccountIncome[], today: string): AliasPlan {
  const date = nextAliasDay(today);
  const newMonth = date.slice(0, 7) !== today.slice(0, 7);
  const eligible = MP_ALIAS_LIMITS.flatMap(policy => {
    const account = accounts.find(item => item.id === policy.id && item.asOf === today);
    if (!account) return [];
    return [{
      ...policy,
      available: account.isActive && account.name.trim().toLowerCase() === policy.alias,
      used: newMonth ? 0 : Math.round(account.monthAmount * 100),
      customerReceipts: Math.round(account.todayCustomerAmount * 100),
    }];
  });
  const expected = eligible.reduce((sum, item) => sum + item.customerReceipts, 0);

  function findSelection(allowOverflow: boolean) {
    const ranked = eligible.filter(item => item.available).map(item => {
      const limit = (allowOverflow ? item.overflowLimit ?? item.limit : item.limit) * 100;
      return { alias: item.alias, limit, used: item.used, room: limit - item.used, pace: item.used / limit };
    }).filter(item => item.room > 0).sort((a, b) => a.pace - b.pace);

    const formatChoice = (items: typeof ranked) => items.map(item => ({
      alias: item.alias, remaining: item.room / 100, limit: item.limit / 100,
    }));

    if (!ranked.length) return [];
    const [first, second] = ranked;

    if (!second) {
      return first.room >= expected ? formatChoice([first]) : [];
    }

    const hasCushion = first.room * 4 >= expected * 5;
    const paceGap = second.pace - first.pace;
    const projectedPace = (first.used + expected) / first.limit;
    if (hasCushion && paceGap >= SOLO_MIN_PACE_GAP - PACE_EPSILON && projectedPace <= second.pace + SOLO_MAX_OVERSHOOT + PACE_EPSILON) {
      return formatChoice([first]);
    }

    for (const [index, primary] of ranked.entries()) {
      const pair = ranked.slice(index + 1).find(item => primary.room + item.room >= expected);
      if (pair) return formatChoice([primary, pair]);
    }
    return [];
  }

  const regular = findSelection(false);
  const aliases = regular.length ? regular : findSelection(true);
  return { date, expected: expected / 100, aliases, usesException: !regular.length && aliases.length > 0 };
}
