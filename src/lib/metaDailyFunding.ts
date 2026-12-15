import type { SupabaseClient } from '@supabase/supabase-js';
import { zonoArsFeeRate } from './eerrNative/advertising';
import { zonoAccounts } from './metaZonoBalance.mjs';
import { toArgentinaDateISO } from './metaAdAccountLoads';

type Credit = { account_id: string; currency: string; event_type: string; event_date_ar: string; amount_cents: number };
export type FundingDay = {
  date: string; net: number; fee: number; gross: number;
  candidates?: { code: string; category: string }[];
};

export function dailyFunding(credits: Credit[]): FundingDay[] {
  const totals = new Map<string, number>();
  for (const credit of credits) {
    if (credit.currency !== 'ARS' || credit.event_type !== 'funding_event_successful'
      || !zonoAccounts.some(a => a.id === credit.account_id)) continue;
    const day = credit.event_date_ar;
    totals.set(day, (totals.get(day) || 0) + Number(credit.amount_cents));
  }
  return [...totals.keys()].sort().reverse().map(date => {
    const cents = totals.get(date)!;
    const fee = Math.round(cents * zonoArsFeeRate);
    return { date, net: cents / 100, fee: fee / 100, gross: (cents + fee) / 100 };
  });
}

// A matching amount is a lead for Treasury, never proof of payment.
export async function compareFunding(db: SupabaseClient, userId: string, days: FundingDay[]) {
  if (!days.length) return days;
  const permission = await db.rpc('can_manage_treasury_settlements', { p_user_id: userId });
  if (permission.error || permission.data !== true) return days;
  const amounts = [...new Set(days.map(d => d.gross))];
  const matches = new Map<string, { code: string; category: string }[]>();
  for (let i = 0; i < amounts.length; i += 80) {
    const { data, error } = await db.from('cash_transactions')
      .select('id,created_at,amount,movement_code,category')
      .eq('type', 'egreso').eq('currency', 'ARS').is('reversal_of_transaction_id', null)
      .gte('created_at', days[days.length - 1].date + 'T00:00:00-03:00')
      .lte('created_at', days[0].date + 'T23:59:59.999999-03:00')
      .in('amount', amounts.slice(i, i + 80)).limit(501);
    if (error || !data || data.length > 500) return days;
    const candidates = data.filter(row => {
      const date = toArgentinaDateISO(Date.parse(row.created_at));
      return days.some(d => d.date === date && d.gross === Number(row.amount));
    });
    for (let j = 0; j < candidates.length; j += 60) {
      const batch = candidates.slice(j, j + 60);
      const reversals = await db.from('cash_transactions').select('reversal_of_transaction_id')
        .in('reversal_of_transaction_id', batch.map(row => row.id));
      if (reversals.error || !reversals.data) return days;
      const voided = new Set(reversals.data.map(r => r.reversal_of_transaction_id));
      for (const row of batch) {
        if (voided.has(row.id)) continue;
        const date = toArgentinaDateISO(Date.parse(row.created_at));
        const list = matches.get(date) || [];
        list.push({ code: row.movement_code, category: row.category });
        matches.set(date, list);
      }
    }
  }
  return days.map(day => ({ ...day, candidates: matches.get(day.date) || [] }));
}
