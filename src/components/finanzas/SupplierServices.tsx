'use client';
import {useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {supabase} from '@/lib/supabase';
import {createAuthenticatedRequester} from '@/lib/authenticatedRequest';
import {validateSupplierService} from '@/lib/supplierAccounts/service';
import {treasuryToday} from '@/lib/treasuryTransactionTime';
import ErpDateInput from '@/components/ui/ErpDateInput';

export type ScrapCreditPrefill={
 key:string;
 receptionId:string;
 purchaseId:string;
 deliverySlipNumber:string;
 receptionDate:string;
 currency:'ARS'|'USD';
 amount:number;
 notes:string;
};

type Document={
 bill_id:string;
 document_type:string;
 description:string;
 evidence:string;
 eerr_impact?:string|null;
 eerr_amount?:number|null;
 bill:{id:string;number:string;bill_date:string;currency:string;declared_total:number;status:string;version:number};
};
const input='w-full border rounded p-2 text-sm',money=(n:number,c:string)=>c+' '+Number(n).toLocaleString('es-AR',{minimumFractionDigits:2,maximumFractionDigits:2});

export default function SupplierServices({supplierId,onChanged,prefill,onPrefillConsumed,onOpenApplications}:{
 supplierId:string;
 onChanged:()=>Promise<void>;
 prefill?:ScrapCreditPrefill|null;
 onPrefillConsumed?:()=>void;
 onOpenApplications?:()=>void;
}){
 const api=useMemo(()=>createAuthenticatedRequester(supabase),[]),[rows,setRows]=useState<Document[]>([]),[type,setType]=useState('Factura'),[number,setNumber]=useState(''),[date,setDate]=useState(treasuryToday()),[dueDate,setDueDate]=useState(''),[currency,setCurrency]=useState('ARS'),[description,setDescription]=useState(''),[evidence,setEvidence]=useState(''),[reason,setReason]=useState(''),[linkedPurchaseId,setLinked]=useState(''),[total,setTotal]=useState(''),[lines,setLines]=useState([{description:'',quantity:'1',unitPrice:'',vat:'21'}]),[scrapRecoveryEerr,setScrapRecoveryEerr]=useState(false),[prefillBanner,setPrefillBanner]=useState(''),[savedCreditNotice,setSavedCreditNotice]=useState(false),[error,setError]=useState(''),[busy,setBusy]=useState(false),[voiding,setVoiding]=useState<Document|null>(null),[notice,setNotice]=useState('');
 const retry=useRef<{fingerprint:string;requestId:string;id:string}|null>(null),sending=useRef(false),appliedPrefillKey=useRef('');
 const [documents,setDocuments]=useState<Array<{id:string;reference:string;currency:string}>>([]);
 const read=useCallback(()=>Promise.all([
  api('/api/admin/supplier-services?supplierId='+supplierId),
  api('/api/admin/supplier-accounts?view=documents&supplierId='+supplierId)
 ]),[api,supplierId]);
 useEffect(()=>{let active=true;read().then(([services,related])=>{if(active){setRows(services.documents);setDocuments(related.documents);}}).catch(e=>{if(active)setError(e.message);});return()=>{active=false;};},[read]);
 useEffect(()=>{
  if(!prefill||appliedPrefillKey.current===prefill.key)return;
  appliedPrefillKey.current=prefill.key;
  const slip=prefill.deliverySlipNumber||prefill.receptionId.slice(0,8).toUpperCase();
  const amt=Number(prefill.amount||0).toFixed(2);
  setVoiding(null);
  setError('');
  setNotice('');
  setSavedCreditNotice(false);
  setType('Nota de Crédito');
  setCurrency(prefill.currency);
  setDate(prefill.receptionDate||treasuryToday());
  setDueDate('');
  setLinked(prefill.purchaseId);
  setNumber(`SCRAP-${slip}`.slice(0,100));
  setDescription(`Recupero / canje de scrap · Remito ${slip}`);
  setLines([{description:`Canje de mercadería por entrega de scrap (${slip})`,quantity:'1',unitPrice:amt,vat:'0'}]);
  setTotal(amt);
  setEvidence(prefill.notes?`Recepción por canje de scrap (${slip}): ${prefill.notes}`:`Recepción marcada como canje de scrap · Remito ${slip}`);
  setReason('Compensación por entrega de scrap según recepción marcada por Compras');
  setScrapRecoveryEerr(true);
  setPrefillBanner(`Formulario precargado desde la recepción de scrap (${slip}). Revisá el número, IVA e importe antes de guardar.`);
 },[prefill]);
 const calculatedNet=lines.reduce((sum,l)=>{const net=Math.round(Number(l.quantity)*Number(l.unitPrice)*100);return sum+(Number.isFinite(net)?net:0);},0)/100;
 const calculated=lines.reduce((sum,l)=>{const net=Math.round(Number(l.quantity)*Number(l.unitPrice)*100);const tax=Math.round(net*Number(l.vat)/100);return sum+(Number.isFinite(net+tax)?net+tax:0);},0)/100;
 async function save(){if(sending.current)return;setError('');setNotice('');setSavedCreditNotice(false);try{
  const isCreditNote=!voiding&&type==='Nota de Crédito';
  const body=voiding
   ? {id:voiding.bill_id,supplierId,void:true,version:voiding.bill.version,reason}
   : {supplierId,type,number,date,dueDate,currency,description,evidence,reason,linkedPurchaseId,total,lines,...(isCreditNote&&scrapRecoveryEerr?{eerrImpact:'scrap_recovery'}:{})};
  const fingerprint=JSON.stringify(body);if(retry.current?.fingerprint!==fingerprint)retry.current={fingerprint,requestId:crypto.randomUUID(),id:crypto.randomUUID()};const payload=validateSupplierService({...body,id:voiding?.bill_id||retry.current.id,requestId:retry.current.requestId});sending.current=true;setBusy(true);
  await api('/api/admin/supplier-services',{method:'POST',body:JSON.stringify(payload)});retry.current=null;setVoiding(null);setNumber('');setReason('');setDescription('');setEvidence('');setTotal('');setLinked('');setScrapRecoveryEerr(false);setPrefillBanner('');setLines([{description:'',quantity:'1',unitPrice:'',vat:'21'}]);
  onPrefillConsumed?.();
  const [services,related]=await read();setRows(services.documents);setDocuments(related.documents);
  await onChanged();
  setSavedCreditNotice(isCreditNote);
  setNotice(isCreditNote&&scrapRecoveryEerr
   ?'Nota de crédito guardada e imputada automáticamente en el EERR como «Otros ingresos / recupero de scrap». Ahora podés aplicarla contra la recepción en Pagos, anticipos y notas de crédito.'
   :'Comprobante guardado. Consultalo en el extracto y en partidas y vencimientos.');
 }catch(e){setError((e as Error).message);}finally{sending.current=false;setBusy(false);}}
 return <section className="border rounded-xl p-4 space-y-3"><h5 className="font-semibold">Servicios y ajustes sin recepción</h5><p className="text-xs text-slate-600">Para servicios sin mercadería y notas de débito/crédito. La factura de mercadería recibida se concilia desde Compras con su remito. Este registro no mueve stock ni caja.</p>
  {prefillBanner&&<p role="status" className="rounded-lg border border-violet-200 bg-violet-50 p-2.5 text-xs text-violet-900">{prefillBanner}</p>}
  {error&&<p role="alert" className="text-sm text-rose-700">{error}</p>}
  {notice&&<div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-2.5 text-xs text-emerald-900"><span>{notice}</span>{savedCreditNotice&&onOpenApplications&&<button type="button" onClick={onOpenApplications} className="rounded-md bg-emerald-700 px-2.5 py-1 font-semibold text-white hover:bg-emerald-800">Ir a aplicar crédito</button>}</div>}
  <form onSubmit={e=>{e.preventDefault();void save();}}><fieldset disabled={busy} className="space-y-3">
   {voiding?<p className="text-sm">Anular {voiding.document_type} · {voiding.bill.number} · {money(voiding.bill.declared_total,voiding.bill.currency)}. Debés liberar antes sus aplicaciones de pagos y créditos.</p>:<>
    <div className="grid sm:grid-cols-3 gap-2">
     <label className="text-xs">Tipo<select aria-label="Tipo de servicio o ajuste" className={input} value={type} onChange={e=>{const next=e.target.value;setType(next);if(next!=='Nota de Crédito')setScrapRecoveryEerr(false);}}><option>Factura</option><option>Nota de Débito</option><option>Nota de Crédito</option></select></label>
     <label className="text-xs">Número<input aria-label="Número de servicio" required maxLength={100} className={input} value={number} onChange={e=>setNumber(e.target.value)}/></label>
     <label className="text-xs">Moneda<select className={input} value={currency} onChange={e=>{setCurrency(e.target.value);setLinked('');}}><option>ARS</option><option>USD</option></select></label>
     <label className="text-xs">Fecha<ErpDateInput aria-label="Fecha de servicio" required className={input} value={date} onChange={e=>setDate(e.target.value)}/></label>
     <label className="text-xs">Vencimiento<ErpDateInput aria-label="Vencimiento de servicio" className={input} value={dueDate} onChange={e=>setDueDate(e.target.value)}/></label>
     <label className="text-xs">Documento relacionado (opcional)<select aria-label="Documento relacionado" className={input} value={linkedPurchaseId} onChange={e=>setLinked(e.target.value)}><option value="">Sin relación</option>{documents.filter(d=>d.currency===currency).map(d=><option key={d.id} value={d.id}>{d.reference||'Documento sin número'}</option>)}</select></label>
    </div>
    {type==='Nota de Crédito'&&<label className="flex items-start gap-2.5 rounded-lg border border-emerald-200 bg-emerald-50/70 p-3 text-xs cursor-pointer">
     <input type="checkbox" className="mt-0.5 h-4 w-4 rounded border-emerald-400 text-emerald-700" checked={scrapRecoveryEerr} onChange={e=>setScrapRecoveryEerr(e.target.checked)}/>
     <span>
      <strong className="text-emerald-950">Impactar en EERR como «Otros ingresos / recupero de scrap»</strong>
      <span className="block text-emerald-900 mt-0.5">Activá esta opción cuando la nota de crédito corresponda a entrega/canje de scrap. El EERR sumará automáticamente el importe neto sin IVA ({money(calculatedNet,currency)}) en la fecha del comprobante{currency!=='ARS'?' (las notas en USD requieren conversión documentada)':''}.</span>
     </span>
    </label>}
    <label className="block text-xs">Descripción del servicio o ajuste<input aria-label="Descripción del servicio" required minLength={3} maxLength={2000} className={input} value={description} onChange={e=>setDescription(e.target.value)}/></label>
    {lines.map((l,index)=><div className="grid sm:grid-cols-[2fr_1fr_1fr_1fr_auto] gap-2" key={index}>{(['description','quantity','unitPrice','vat'] as const).map(key=><label key={key} className="text-xs">{{description:'Detalle',quantity:'Cantidad',unitPrice:'Precio sin IVA',vat:'IVA %'}[key]}<input aria-label={`${key} servicio ${index+1}`} className={input} type={key==='description'?'text':'number'} step={key==='quantity'?'0.001':'0.01'} min={key==='quantity'?'0.001':'0'} max={key==='vat'?'100':undefined} required value={l[key]} onChange={e=>setLines(ls=>ls.map((r,n)=>n===index?{...r,[key]:e.target.value}:r))}/></label>)}<button type="button" disabled={lines.length===1} className="text-xs underline" onClick={()=>setLines(ls=>ls.filter((_,n)=>n!==index))}>Quitar línea</button></div>)}
    <button type="button" disabled={lines.length>=100} className="text-xs underline" onClick={()=>setLines(ls=>[...ls,{description:'',quantity:'1',unitPrice:'',vat:'21'}])}>Agregar línea de servicio</button>
    <p className="text-xs">Neto sin IVA: {money(calculatedNet,currency)} · Total calculado con IVA: {money(calculated,currency)}</p><label className="block text-xs">Total del comprobante<input aria-label="Total del servicio" className={input} required type="number" min="0.01" step="0.01" value={total} onChange={e=>setTotal(e.target.value)}/></label>
    <label className="block text-xs">Respaldo del comprobante<textarea aria-label="Respaldo del servicio" required minLength={3} maxLength={2000} className={input} value={evidence} onChange={e=>setEvidence(e.target.value)}/></label>
   </>}
   <label className="block text-xs">Motivo del registro o anulación<textarea aria-label="Motivo del servicio" required minLength={3} maxLength={2000} className={input} value={reason} onChange={e=>setReason(e.target.value)}/></label>
   <button className="bg-slate-900 text-white rounded p-2 text-sm">{voiding?'Confirmar anulación del servicio':'Registrar servicio o ajuste'}</button>{voiding&&<button type="button" className="underline text-sm ml-3" onClick={()=>{setVoiding(null);setReason('');}}>Cancelar anulación</button>}
  </fieldset></form>
  <div className="max-h-80 overflow-auto">{rows.map(d=><div className="text-xs border-b p-2 flex justify-between gap-2" key={d.bill_id}><span>{d.bill.bill_date.split('-').reverse().join('/')} · {d.document_type} · {d.bill.number} · {money(d.bill.declared_total,d.bill.currency)} · {d.bill.status}{d.eerr_impact==='scrap_recovery'&&<span className="ml-2 inline-flex rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-800">EERR: Otros ingresos / recupero de scrap ({money(Number(d.eerr_amount??d.bill.declared_total),d.bill.currency)})</span>}<span className="block">{d.description} · {d.evidence}</span></span>{d.bill.status!=='Anulado'&&<button type="button" disabled={busy} className="underline shrink-0" onClick={()=>{setVoiding(d);setReason('');}}>Anular servicio</button>}</div>)}</div>
 </section>;
}
