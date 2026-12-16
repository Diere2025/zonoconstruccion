import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { requireFinanceAdmin } from '@/lib/financeAdminAccess';
import { getGoogleAccessToken } from '@/lib/googleSheets';
import { isAccountDate } from '@/lib/supplierAccount';
import { PURCHASE_REVIEW_BOOKS,parsePurchaseSource,matchPurchaseSources,type PurchaseSourceRow,type ReviewErpDocument,type SourceCell } from '@/lib/purchaseSourceReview';

export const runtime='edge';
export const dynamic='force-dynamic';
const tabs={orders:['OCs','DetalleOCs','DocumentosDeRecepción'],purchases:['🔴Recibidos ZONO','🔵Insumos','🔵Centuma','🔵Mundileno','🔵Victech'],accounts:['Proveedores']};
async function all<T>(query:{range:(from:number,to:number)=>PromiseLike<{data:T[]|null;error:unknown}>}) {
  const rows:T[]=[];for(let offset=0;;offset+=500){const {data,error}=await query.range(offset,offset+499);if(error)throw error;rows.push(...data||[]);if(!data||data.length<500)return rows;}
}
export async function GET(request:Request) {
  const denied=await requireFinanceAdmin(request,'supplier-accounts');
  if(denied)return NextResponse.json({error:denied.error},{status:denied.status});
  try {
    const since=new URL(request.url).searchParams.get('since')||'2026-09-01';
    if(!isAccountDate(since))return NextResponse.json({error:'Fecha inválida.'},{status:400});
    const db=createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!,process.env.SUPABASE_SERVICE_ROLE_KEY!,{auth:{persistSession:false,autoRefreshToken:false}});
    const [suppliers,aliases,orders,receipts,purchases]=await Promise.all([
      all(db.from('suppliers').select('id,name').order('id')),
      all(db.from('supplier_source_aliases').select('source_book,source_alias,supplier_id,status').eq('status','verified').order('source_book').order('source_alias')),
      all(db.from('purchase_orders').select('id,supplier_id,oc_code,total_amount,currency').order('id')),
      all(db.from('purchase_receptions').select('id,supplier_id,delivery_slip_number,currency').order('id')),
      all(db.from('supplier_purchases').select('id,supplier_id,invoice_number,total_amount,currency,document_type').neq('status','Anulado').order('id')),
    ]);
    const token=await getGoogleAccessToken();
    const get=async(path:string)=>{const res=await fetch('https://sheets.googleapis.com/v4/spreadsheets/'+path,{headers:{Authorization:`Bearer ${token}`},cache:'no-store',signal:AbortSignal.timeout(30000)});if(!res.ok)throw new Error(`No se pudo leer Google Sheets (${res.status}).`);return res.json();};
    const rows:PurchaseSourceRow[]=[],coverage:{book:string;sheet:string;rows:number;error?:string}[]=[];
    for(const book of Object.keys(tabs) as (keyof typeof tabs)[]) {
      let meta;try{meta=await get(PURCHASE_REVIEW_BOOKS[book]+'?fields=sheets.properties');}catch(e){coverage.push({book,sheet:'Todas',rows:0,error:(e as Error).message});continue;}
      for(const title of tabs[book])try {
        const prop=meta.sheets?.find((s:{properties:{title:string}})=>s.properties.title===title)?.properties;
        if(!prop)throw new Error('No se encontró la hoja esperada.');
        const count=prop.gridProperties.rowCount;
        if(!Number.isSafeInteger(count)||count<1||!Number.isSafeInteger(prop.gridProperties.columnCount)||prop.gridProperties.columnCount<1)throw new Error('No se pudo determinar el tamaño de la hoja.');
        if(count>50000)throw new Error('La hoja supera el límite de lectura; requiere revisión.');
        const values:SourceCell[][]=[];
        for(let start=1;start<=count;start+=1000){
          const end=Math.min(count,start+999),last=String.fromCharCode(64+Math.min(23,prop.gridProperties.columnCount)),range=`'${title.replace(/'/g,"''")}'!A${start}:${last}${end}`;
          const part=await get(PURCHASE_REVIEW_BOOKS[book]+'/values/'+encodeURIComponent(range)+'?valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=SERIAL_NUMBER');
          for(let i=0;i<=end-start;i++)values.push(part.values?.[i]||[]);
        }
        const parsed=parsePurchaseSource(book,title,values).filter(r=>!r.date||r.date>=since);
        rows.push(...parsed);coverage.push({book,sheet:title,rows:parsed.length});
      } catch(e){coverage.push({book,sheet:title,rows:0,error:(e as Error).message});}
    }
    const documents:ReviewErpDocument[]=[
      ...orders.map(o=>({id:o.id,supplier_id:o.supplier_id,reference:o.oc_code,kind:'order' as const,amount:Number(o.total_amount),currency:o.currency})),
      ...receipts.map(r=>({id:r.id,supplier_id:r.supplier_id,reference:r.delivery_slip_number||'',kind:'receipt' as const,currency:r.currency})),
      ...purchases.map(p=>({id:p.id,supplier_id:p.supplier_id,reference:p.invoice_number,kind:p.document_type==='Nota de Crédito'?'credit' as const:'purchase' as const,amount:Number(p.total_amount),currency:p.currency})),
    ];
    return NextResponse.json({rows:matchPurchaseSources(rows,suppliers,documents,aliases),coverage,since,capturedAt:new Date().toISOString(),complete:coverage.every(c=>!c.error)},{headers:{'Cache-Control':'no-store'}});
  }catch(e){return NextResponse.json({error:(e as Error).message||'No se pudo cruzar las planillas con el ERP.'},{status:500});}
}
