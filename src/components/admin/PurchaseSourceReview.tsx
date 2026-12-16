'use client';
import {useRef,useState} from 'react';
import {supabase} from '@/lib/supabase';
import {createAuthenticatedRequester} from '@/lib/authenticatedRequest';
import {displayDateField,displayErpInstant} from '@/lib/dates/dateFields';
import ErpDateInput from '@/components/ui/ErpDateInput';
import type {matchPurchaseSources} from '@/lib/purchaseSourceReview';

type Report={rows:ReturnType<typeof matchPurchaseSources>;coverage:{book:string;sheet:string;rows:number;error?:string}[];capturedAt:string;complete:boolean;since:string};
const kinds={order:'OC',receipt:'Recepción',purchase:'Compra',payment:'Pago',credit:'Devolución / NC',balance:'Saldo',review:'Revisar'};
export default function PurchaseSourceReview({supplierId,onReceipt}:{supplierId?:string;onReceipt:(id:string)=>void}) {
  const api=useRef(createAuthenticatedRequester(supabase));
  const [report,setReport]=useState<Report|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const [since,setSince]=useState('2026-09-01'),[query,setQuery]=useState(''),[sheet,setSheet]=useState(''),[page,setPage]=useState(0);
  const field='rounded-lg border p-2 text-sm';
  async function load(){setBusy(true);setError('');try{const data=await api.current('/api/admin/purchase-source-review?since='+encodeURIComponent(since));setReport(data);setPage(0);}catch(e){setReport(null);setError((e as Error).message);}finally{setBusy(false);}}
  const rows=report?.rows.filter(r=>(!supplierId||r.supplierId===supplierId)&&(!sheet||r.sheet===sheet)&&`${r.supplier} ${r.reference} ${r.order} ${r.product} ${r.account}`.toLowerCase().includes(query.toLowerCase()))||[];
  return <details className="space-y-3 rounded-lg border p-3"><summary className="cursor-pointer font-semibold">Cruce de planillas: órdenes, recepciones, compras y CC</summary>
    <p className="text-sm text-slate-600">Incluye Aquafort, Insumos, Centuma, Mundileno, Victech y cuentas de proveedores. Las coincidencias por referencia requieren revisar importes, cantidades y saldos de apertura antes de registrar faltantes.</p>
    <a className="inline-block text-sm text-blue-700 underline" href="/admin/finanzas?tab=cc" target="_blank" rel="noreferrer">Abrir cuentas corrientes de proveedores</a>
    <div className="flex flex-wrap items-end gap-3"><label className="text-sm">Consultar desde<ErpDateInput className={field+' block'} aria-label="Consultar planillas desde" value={since} onChange={e=>setSince(e.target.value)}/></label><button type="button" className={field} disabled={busy||!since} onClick={()=>void load()}>{busy?'Cruzando fuentes…':'Cruzar planillas con ERP'}</button></div>
    {error&&<p role="alert" className="text-sm text-red-700">{error}</p>}
    {report&&<>
      <p className="text-xs text-slate-600">Consulta desde {displayDateField(report.since)} · Leída el {displayErpInstant(report.capturedAt)}. Importes de origen en ARS. No se modificaron documentos, stock, deuda ni pagos.</p>
      {!report.complete&&<p role="alert" className="rounded bg-amber-50 p-2 text-sm">Lectura incompleta: las hojas con error no están incluidas en los resultados.</p>}
      <div className="flex flex-wrap gap-2 text-xs">{report.coverage.map(c=><span key={c.book+c.sheet} className={'rounded border p-2 '+(c.error?'text-red-700':'text-slate-600')}>{c.sheet}: {c.error||`${c.rows} registros`}</span>)}</div>
      <div className="flex flex-wrap gap-2"><input aria-label="Buscar en cruce de planillas" placeholder="Proveedor, OC, remito, artículo o cuenta" className={field+' min-w-72'} value={query} onChange={e=>{setQuery(e.target.value);setPage(0);}}/><select aria-label="Hoja de origen" className={field} value={sheet} onChange={e=>{setSheet(e.target.value);setPage(0);}}><option value="">Todas las hojas</option>{[...new Set(report.rows.map(r=>r.sheet))].map(s=><option key={s}>{s}</option>)}</select></div>
      <div className="overflow-auto"><table className="w-full min-w-[900px] text-sm"><thead><tr>{['Origen','Fecha / Proveedor','Documento / Artículo','Cantidad / Importe de fila','Cruce con ERP'].map(h=><th key={h} className="p-2 text-left">{h}</th>)}</tr></thead><tbody>{rows.slice(page*50,page*50+50).map(r=><tr key={r.key} className="border-t align-top">
        <td className="p-2"><a className="text-blue-700 underline" href={`https://docs.google.com/spreadsheets/d/${r.book}/edit#range=${encodeURIComponent(`'${r.sheet}'!A${r.row}:W${r.row}`)}`} target="_blank" rel="noreferrer">{r.sheet} · fila {r.row}</a><p>{kinds[r.kind]}</p></td>
        <td className="p-2">{r.date?displayDateField(r.date):'Fecha a revisar'}<p>{r.supplier||'Sin proveedor'}</p><p className="text-xs">{r.account}</p></td>
        <td className="p-2">{r.reference||'Sin referencia'}{r.order&&<p>OC {r.order}</p>}<p>{r.product}</p><p className="text-xs text-slate-500">{r.notes}</p></td>
        <td className="p-2">{r.quantity==null?'—':r.quantity.toLocaleString('es-AR')}<p>{r.amount==null?'Importe no informado':`ARS ${r.amount.toLocaleString('es-AR',{minimumFractionDigits:2,maximumFractionDigits:2})}`}</p></td>
        <td className="p-2">{r.state}{r.candidates.map(c=><p key={c.kind+c.id} className="mt-1 text-xs">{c.kind==='receipt'?<button className="text-blue-700 underline" onClick={()=>onReceipt(c.id)}>Abrir recepción {c.reference}</button>:<span>{kinds[c.kind]} {c.reference}{c.amount!=null?` · ${c.currency||'Moneda sin confirmar'} ${c.amount.toLocaleString('es-AR')}`:''}</span>}</p>)}{r.kind==='receipt'&&r.order&&<p className="text-xs">{r.orders.length===1?'OC encontrada en ERP':r.orders.length>1?'OC ambigua':'OC sin coincidencia en ERP'}</p>}</td>
      </tr>)}</tbody></table></div>
      <div className="flex items-center gap-3 text-sm"><button disabled={!page} onClick={()=>setPage(p=>p-1)}>Anterior</button><span>{rows.length} registros · página {page+1}</span><button disabled={(page+1)*50>=rows.length} onClick={()=>setPage(p=>p+1)}>Siguiente</button></div>
      <p className="text-xs text-slate-600">Una fila de compra puede estar reflejada también en CC. No sumes ambos registros como deuda nueva. «OK» en una planilla no acredita pago. Los conteos de plástico no son comprobantes de compra.</p>
    </>}
  </details>;
}
