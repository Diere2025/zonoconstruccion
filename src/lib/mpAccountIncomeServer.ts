import type {SupabaseClient} from '@supabase/supabase-js';
import {monthWindow,summarizeAccountIncome,type IncomeRow} from './mpAccountIncome';
type AccountMetaRow = { id: string; name: string; alias?: string | null; is_active?: boolean | null };
export async function loadMonthlyAccountIncome(db:SupabaseClient,asOf:string,prefetchedAccounts?:AccountMetaRow[]){
 const window=monthWindow(asOf);
 const [accountsRes, firstPage]=await Promise.all([
   prefetchedAccounts
     ? Promise.resolve({ data: prefetchedAccounts, error: null })
     : db.from('mp_accounts').select('id,name,alias,is_active').order('id'),
   // Account limits concern all incoming funds, including archived and own transfers.
   db.from('mp_payments').select('account_id,account_name,amount,received_at,is_internal').gte('received_at',window.startIso).lt('received_at',window.endExclusiveIso).order('received_at').order('id').range(0,999),
 ]);
 if(accountsRes.error)throw accountsRes.error;
 if(firstPage.error)throw firstPage.error;
 const rows:IncomeRow[]=[...(firstPage.data||[])];
 if((firstPage.data?.length||0)>=1000){
   for(let offset=1000;;offset+=1000){
     const result=await db.from('mp_payments').select('account_id,account_name,amount,received_at,is_internal').gte('received_at',window.startIso).lt('received_at',window.endExclusiveIso).order('received_at').order('id').range(offset,offset+999);
     if(result.error)throw result.error;rows.push(...(result.data||[]));if(!result.data||result.data.length<1000)break;
   }
 }
 return summarizeAccountIncome([],rows,accountsRes.data||[],asOf);
}
