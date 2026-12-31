'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createAuthenticatedRequester } from '@/lib/authenticatedRequest';
import { movementHref } from '@/lib/financialOperations/references';
import { supabase } from '@/lib/supabase';
import SelectionModal from './operations/SelectionModal';

type Amount = number | string;
type PayableDocument = { id:string; reference:string; date:string|null; availableCents:number };
type Payment = {
  code:string; amount:Amount; currency:string; date:string; account?:string; concept?:string; notes?:string; movementId?:string;
  movementAmount?:Amount|null; movementCurrency?:string|null;
  sourceAmount?:Amount|null; sourceCurrency?:string|null; exchangeRate?:Amount|null; exchangeRateSource?:string|null;
  automaticApplication?:boolean; bankLinked?:boolean;
  included:boolean; signature:string; openingSignature:string|null; reserved:number;
  documents:Array<{ purchase_id:string; reference:string; amount:Amount }>;
  opening:Array<{ target_key:string; reference:string; amount:Amount }>;
  payableDocuments?:PayableDocument[];
};
type SupplierOption = { id:string; name:string };
type SplitLine = {
  key:string;
  supplierId:string;
  sourceAmount:string;
  creditCurrency:'ARS'|'USD';
  exchangeRate:string;
  exchangeRateSource:string;
  notes:string;
};
type Removal = { kind:'document'|'opening'; id:string; reference:string; amount:Amount; requestId:string };
const dateFormat = new Intl.DateTimeFormat('es-AR', {
  timeZone:'America/Argentina/Buenos_Aires', day:'2-digit', month:'2-digit', year:'numeric',
});
const cents = (amount:Amount) => Math.round(Number(amount)*100);

export default function SupplierPaymentDetail({supplierId,paymentId,code,suppliers,onClose,onChanged}:{
  supplierId:string; paymentId:string; code:string; suppliers?:SupplierOption[]; onClose:()=>void; onChanged:()=>Promise<void>;
}) {
  const api=useMemo(()=>createAuthenticatedRequester(supabase),[]);
  const [payment,setPayment]=useState<Payment|null>(null);
  const [pending,setPending]=useState<Removal|null>(null);
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');
  const [loading,setLoading]=useState(true);
  const [saving,setSaving]=useState(false);
  const [loadingReview,setLoadingReview]=useState(false);
  const [review,setReview]=useState<{documents:PayableDocument[]; draft:Record<string,string>}|null>(null);
  const [splitting,setSplitting]=useState(false);
  const [splitLines,setSplitLines]=useState<SplitLine[]>([]);
  const [splitReason,setSplitReason]=useState('');
  const [bnaRate,setBnaRate]=useState('');
  const reviewRequest=useRef<{payload:string;id:string}|null>(null);
  const sending=useRef(false);
  const detailUrl='/api/admin/supplier-applications?'+new URLSearchParams({supplierId,paymentId});
  const read=useCallback(async(signal?:AbortSignal):Promise<Payment>=>api(detailUrl,{signal}),[api,detailUrl]);

  useEffect(()=>{
    const controller=new AbortController();
    setLoading(true);
    read(controller.signal).then(data=>{if(!controller.signal.aborted)setPayment(data);})
      .catch(e=>{if(!controller.signal.aborted)setError(e.message);})
      .finally(()=>{if(!controller.signal.aborted)setLoading(false);});
    return ()=>controller.abort();
  },[read]);

  async function removeApplication(){
    if(!payment||!pending||sending.current)return;
    const {kind,id,reference,requestId}=pending;
    const reason='Desaplicación desde CC Proveedores: '+reference.slice(0,300);
    sending.current=true;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const opening=kind==='opening';
      const payload=opening
        ? {sourceKey:'payment:'+paymentId,signature:payment.openingSignature,reason,requestId,
            allocations:payment.opening.filter(part=>part.target_key!==id).map(part=>({targetKey:part.target_key,amount:part.amount}))}
        : {paymentId,signature:payment.signature,reason,requestId,
            allocations:payment.documents.filter(doc=>doc.purchase_id!==id).map(doc=>({purchase_id:doc.purchase_id,amount:doc.amount}))};
      await api(opening?'/api/admin/supplier-opening-applications':'/api/admin/supplier-applications',{
        method:'POST',body:JSON.stringify(payload),
      });
      setPending(null);
      setNotice('Aplicación quitada. El importe volvió a quedar a cuenta.');
      setPayment(null);
      await Promise.all([read().then(setPayment),onChanged()]);
    }catch(e){
      setError((e as Error).message);
    }finally{
      sending.current=false;
      setSaving(false);
    }
  }

  async function reviewApplication(){
    setLoadingReview(true);
    setError('');
    setNotice('');
    try{
      const current:Payment=await api(detailUrl+'&review=1');
      setPayment(current);
      if(!current.included)return;
      const draft=Object.fromEntries(current.documents.map(doc=>[doc.purchase_id,Number(doc.amount).toFixed(2)]));
      setReview({documents:current.payableDocuments||[],draft});
      reviewRequest.current=null;
    }catch(e){setError((e as Error).message);}
    finally{setLoadingReview(false);}
  }

  const documentBudget=payment?cents(payment.amount)-cents(payment.reserved)-payment.opening
    .reduce((sum,part)=>sum+cents(part.amount),0):0;
  const reviewTotal=Object.values(review?.draft||{}).reduce((sum,amount)=>sum+cents(amount),0);
  const unavailable=review&&payment?.documents.filter(doc=>doc.purchase_id in review.draft
    && !review.documents.some(candidate=>candidate.id===doc.purchase_id));

  function toggleDocument(doc:PayableDocument){
    if(!review)return;
    const draft={...review.draft};
    if(doc.id in draft)delete draft[doc.id];
    else draft[doc.id]=(Math.min(doc.availableCents,Math.max(0,documentBudget-reviewTotal))/100).toFixed(2);
    setReview({...review,draft});
  }

  async function saveReview(){
    if(!payment||!review||sending.current)return;
    const allocations=Object.entries(review.draft).map(([purchase_id,amount])=>({purchase_id,amount}));
    setError('');
    if(!Number.isFinite(reviewTotal)||reviewTotal>documentBudget||unavailable?.length||
      allocations.some(({purchase_id,amount})=>!/^\d+(?:\.\d{1,2})?$/.test(amount)||cents(amount)<=0||
        cents(amount)>(review.documents.find(doc=>doc.id===purchase_id)?.availableCents||0))){
      setError('Revisá los importes y el saldo disponible.');
      return;
    }
    const body={paymentId,signature:payment.signature,reason:'Aplicaciones actualizadas desde CC Proveedores.',allocations};
    const fingerprint=JSON.stringify(body);
    if(reviewRequest.current?.payload!==fingerprint)reviewRequest.current={payload:fingerprint,id:crypto.randomUUID()};
    sending.current=true;
    setSaving(true);
    try{
      await api('/api/admin/supplier-applications',{method:'POST',body:JSON.stringify({...body,requestId:reviewRequest.current.id})});
      setReview(null);
      setNotice('Aplicaciones guardadas.');
      setPayment(null);
      await Promise.all([read().then(setPayment),onChanged()]);
    }catch(e){setError((e as Error).message);}
    finally{sending.current=false;setSaving(false);}
  }

  const money=(amount:Amount)=>Number(amount).toLocaleString('es-AR',{style:'currency',currency:payment?.currency||'ARS'});
  const moneyCur=(amount:Amount,cur:string)=>Number(amount).toLocaleString('es-AR',{style:'currency',currency:cur||'ARS'});
  const movementTotalCents=payment?.movementAmount!=null?cents(payment.movementAmount):payment?cents(payment.amount):0;
  const movementCurrency=payment?.movementCurrency||payment?.currency||'ARS';
  const splitSumCents=splitLines.reduce((sum,line)=>sum+Math.round((Number(line.sourceAmount)||0)*100),0);
  const splitRemainingCents=movementTotalCents-splitSumCents;

  async function openSplitForm(){
    if(!payment?.movementId)return;
    setError('');setNotice('');setReview(null);setPending(null);
    let rate=bnaRate;
    if(!rate&&movementCurrency==='ARS'){
      try{
        const res=await api('/api/admin/exchange-rate');
        if(res?.venta){rate=String(res.venta);setBnaRate(rate);}
      }catch{/* optional */}
    }
    const baseAmt=(movementTotalCents/100).toFixed(2);
    setSplitLines([
      {key:crypto.randomUUID(),supplierId,sourceAmount:baseAmt,creditCurrency:payment.currency==='USD'?'USD':'ARS',exchangeRate:payment.exchangeRate?String(payment.exchangeRate):rate,exchangeRateSource:payment.exchangeRateSource||'BNA Venta',notes:''},
    ]);
    setSplitReason('');
    setSplitting(true);
  }

  async function saveSplit(event:React.FormEvent){
    event.preventDefault();
    if(!payment?.movementId||sending.current)return;
    setError('');
    if(splitRemainingCents!==0){setError('La suma de las líneas debe coincidir exactamente con el importe total del pago.');return;}
    if(splitReason.trim().length<3){setError('Indicá el motivo del desglose o reimputación.');return;}
    sending.current=true;setSaving(true);
    try{
      await api('/api/admin/supplier-accounts',{
        method:'POST',
        body:JSON.stringify({
          action:'splitPayment',
          supplierId,
          cashTransactionId:payment.movementId,
          reason:splitReason.trim(),
          splits:splitLines.map(line=>({
            supplierId:line.supplierId,
            sourceAmount:Number(line.sourceAmount),
            creditCurrency:line.creditCurrency,
            ...(line.creditCurrency==='USD'&&movementCurrency==='ARS'?{exchangeRate:Number(line.exchangeRate),exchangeRateSource:line.exchangeRateSource||'BNA Venta'}:{}),
            ...(line.notes.trim()?{notes:line.notes.trim()}:{}),
          })),
        }),
      });
      await onChanged();
      onClose();
    }catch(e){setError((e as Error).message);}
    finally{sending.current=false;setSaving(false);}
  }

  const available=payment?cents(payment.amount)-cents(payment.reserved)-[...payment.documents,...payment.opening]
    .reduce((sum,item)=>sum+cents(item.amount),0):0;
  function removalButton(item:Omit<Removal,'requestId'>){
    return <button type="button" className="text-brand-700 underline disabled:opacity-50" disabled={!!pending||saving||loadingReview}
      aria-label={'Desaplicar '+item.reference} onClick={()=>{setError('');setNotice('');setPending({...item,requestId:crypto.randomUUID()});}}>
      Desaplicar
    </button>;
  }

  return <SelectionModal title={'Pago · '+(payment?.code||code)} onClose={onClose} disabled={saving}>
    {loading&&<p role="status" className="text-sm">Cargando detalle del pago…</p>}
    {error&&<p role="alert" className="mb-3 rounded bg-rose-50 p-2 text-sm text-rose-800">{error}</p>}
    {notice&&<p role="status" className="mb-3 rounded bg-emerald-50 p-2 text-sm text-emerald-800">{notice}</p>}
    {payment&&<div className="space-y-4 text-sm">
      <div className="rounded-lg bg-slate-50 p-3">
        <p className="font-semibold">{money(payment.amount)}</p>
        {payment.exchangeRate&&payment.sourceAmount&&(
          <p className="mt-0.5 text-xs text-emerald-800">
            Origen: {moneyCur(payment.sourceAmount,payment.sourceCurrency||'ARS')} · TC {payment.exchangeRateSource||'BNA Venta'} ${Number(payment.exchangeRate).toLocaleString('es-AR',{maximumFractionDigits:4})}
          </p>
        )}
        <p>{payment.date?dateFormat.format(new Date(payment.date)):'Sin fecha'}{payment.account&&' · '+payment.account}</p>
        {payment.concept&&<p>{payment.concept}</p>}
        {payment.bankLinked
          ? <p className="mt-1 text-xs text-slate-600">Vinculado a la cuenta del proveedor al clasificar el extracto bancario.</p>
          : payment.notes&&<p className="mt-1 text-xs text-slate-600">{payment.notes}</p>}
        {payment.movementId&&<a href={movementHref(payment.movementId)} target="_blank" rel="noopener noreferrer"
          className="mt-2 inline-block text-sm text-brand-700 underline">Ver en Movimientos ↗</a>}
      </div>
      <div>
        <h4 className="font-semibold">Aplicaciones registradas</h4>
        {payment.automaticApplication&&(payment.documents.length>0||payment.opening.length>0)&&
          <p className="mt-1 text-slate-600">Aplicación automática por antigüedad.</p>}
        {!payment.documents.length&&!payment.opening.length&&<p className="mt-1">Pago a cuenta, sin documentos aplicados.</p>}
        <ul className="divide-y">
          {payment.documents.map(doc=><li key={doc.purchase_id} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <span>{doc.reference} · {money(doc.amount)}</span>
            {!review&&payment.included&&removalButton({kind:'document',id:doc.purchase_id,reference:doc.reference,amount:doc.amount})}
          </li>)}
          {payment.opening.map(part=><li key={part.target_key} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <span>Saldo inicial · {part.reference} · {money(part.amount)}</span>
            {!review&&payment.openingSignature&&(payment.included||payment.opening.length===1)&&removalButton({
              kind:'opening',id:part.target_key,reference:part.reference,amount:part.amount,
            })}
          </li>)}
        </ul>
        {payment.reserved>0&&<p className="mt-1">Reservado para órdenes de compra: {money(payment.reserved)}</p>}
        {payment.included
          ? <p className="mt-1">Disponible para aplicar: <strong>{money(Math.max(0,available)/100)}</strong></p>
          : <p className="mt-1 text-slate-600">Pago fuera del saldo vigente. Las aplicaciones históricas a documentos se muestran para consulta.</p>}
      </div>
      {payment.included&&!review&&!pending&&!splitting&&<div className="flex flex-wrap gap-2">
        <button type="button" disabled={loadingReview||saving}
          className="rounded-lg bg-brand-600 px-3 py-2 font-semibold text-white disabled:opacity-50" onClick={()=>void reviewApplication()}>
          {loadingReview?'Cargando documentos…':'Revisar aplicación'}
        </button>
        {payment.movementId&&suppliers&&suppliers.length>0&&payment.opening.length===0&&payment.reserved===0&&(
          <button type="button" disabled={loadingReview||saving}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50" onClick={()=>void openSplitForm()}>
            Desglosar / reimputar pago
          </button>
        )}
      </div>}
      {splitting&&<form className="space-y-3 rounded-lg border border-slate-200 bg-slate-50/70 p-3" onSubmit={e=>void saveSplit(e)}>
        <div className="flex items-center justify-between gap-2">
          <h4 className="font-semibold text-slate-900">Desglosar o reimputar pago</h4>
          <span className="text-xs text-slate-600">Total movimiento: <strong>{moneyCur(movementTotalCents/100,movementCurrency)}</strong></span>
        </div>
        <p className="text-xs text-slate-600">Distribuí el pago entre una o más cuentas de proveedor (en ARS o convertido a USD) sin alterar el movimiento de caja/banco.</p>
        <div className="space-y-2">
          {splitLines.map((line,idx)=>{
            const fx=Number(line.exchangeRate||0);
            const src=Number(line.sourceAmount||0);
            const usdPreview=line.creditCurrency==='USD'&&movementCurrency==='ARS'&&src>0&&fx>0?Math.round((src/fx)*100)/100:null;
            return <div key={line.key} className="space-y-2 rounded-lg border border-slate-200 bg-white p-2.5 text-xs">
              <div className="grid gap-2 sm:grid-cols-2">
                <label className="font-semibold">Proveedor #{idx+1}
                  <select required value={line.supplierId} onChange={e=>setSplitLines(rows=>rows.map(r=>r.key===line.key?{...r,supplierId:e.target.value}:r))}
                    className="mt-1 w-full rounded border border-slate-200 bg-white px-2 py-1.5 text-xs">
                    <option value="">Seleccionar…</option>
                    {(suppliers||[]).map(s=><option key={s.id} value={s.id}>{s.name}</option>)}
                  </select>
                </label>
                <label className="font-semibold">Importe ({movementCurrency})
                  <input type="number" min="0.01" step="0.01" required value={line.sourceAmount}
                    onChange={e=>setSplitLines(rows=>rows.map(r=>r.key===line.key?{...r,sourceAmount:e.target.value}:r))}
                    className="mt-1 w-full rounded border border-slate-200 px-2 py-1.5 text-xs"/>
                </label>
              </div>
              {movementCurrency==='ARS'&&<div className="grid gap-2 sm:grid-cols-2">
                <label className="font-semibold">Acreditar en
                  <select value={line.creditCurrency} onChange={e=>setSplitLines(rows=>rows.map(r=>r.key===line.key?{...r,creditCurrency:e.target.value as 'ARS'|'USD',exchangeRate:e.target.value==='USD'?(r.exchangeRate||bnaRate):''}:r))}
                    className="mt-1 w-full rounded border border-slate-200 bg-white px-2 py-1.5 text-xs">
                    <option value="ARS">ARS (pesos)</option>
                    <option value="USD">USD (convertir con TC)</option>
                  </select>
                </label>
                {line.creditCurrency==='USD'&&<label className="font-semibold">TC ({line.exchangeRateSource})
                  <input type="number" min="0.0001" step="0.01" required value={line.exchangeRate}
                    onChange={e=>setSplitLines(rows=>rows.map(r=>r.key===line.key?{...r,exchangeRate:e.target.value}:r))}
                    className="mt-1 w-full rounded border border-slate-200 px-2 py-1.5 text-xs"/>
                </label>}
              </div>}
              {usdPreview!==null&&<p className="text-emerald-800">Acredita: <strong>US$ {usdPreview.toLocaleString('es-AR',{minimumFractionDigits:2,maximumFractionDigits:2})}</strong></p>}
              <div className="flex items-center justify-between gap-2">
                <input placeholder="Detalle opcional para el extracto" value={line.notes} maxLength={240}
                  onChange={e=>setSplitLines(rows=>rows.map(r=>r.key===line.key?{...r,notes:e.target.value}:r))}
                  className="flex-1 rounded border border-slate-200 px-2 py-1 text-xs"/>
                {splitLines.length>1&&<button type="button" onClick={()=>setSplitLines(rows=>rows.filter(r=>r.key!==line.key))} className="text-rose-700 underline">Quitar</button>}
              </div>
            </div>;
          })}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <button type="button" onClick={()=>setSplitLines(rows=>[...rows,{key:crypto.randomUUID(),supplierId:'',sourceAmount:splitRemainingCents>0?(splitRemainingCents/100).toFixed(2):'',creditCurrency:'ARS',exchangeRate:bnaRate,exchangeRateSource:'BNA Venta',notes:''}])}
            className="text-brand-700 font-semibold underline">+ Agregar otra línea</button>
          <span className={splitRemainingCents===0?'text-emerald-700 font-semibold':'text-amber-800 font-semibold'}>
            {splitRemainingCents===0?'Cuadrado exacto':`Restante: ${moneyCur(splitRemainingCents/100,movementCurrency)}`}
          </span>
        </div>
        <label className="block text-xs font-semibold">Motivo del desglose / reimputación
          <input required minLength={3} maxLength={500} value={splitReason} onChange={e=>setSplitReason(e.target.value)}
            placeholder="Ej.: Parte corresponde a deuda USD según BNA Venta" className="mt-1 w-full rounded border border-slate-200 bg-white px-2 py-1.5 text-xs"/>
        </label>
        <div className="flex flex-wrap gap-3">
          <button type="submit" disabled={saving||splitRemainingCents!==0}
            className="rounded-lg bg-brand-600 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">{saving?'Guardando…':'Confirmar desglose'}</button>
          <button type="button" disabled={saving} className="text-xs underline" onClick={()=>setSplitting(false)}>Cancelar</button>
        </div>
      </form>}
      {review&&<form className="space-y-3 rounded-lg border p-3" onSubmit={event=>{event.preventDefault();void saveReview();}}>
        <h4 className="font-semibold">Documentos a pagar</h4>
        <p className="text-xs text-slate-600">Marcá los documentos y elegí cuánto aplicar a cada uno. Guardar reemplaza la distribución anterior.</p>
        {!review.documents.length&&<p>No hay documentos pendientes en esta moneda.</p>}
        {unavailable?.map(doc=><div key={doc.purchase_id} className="flex flex-wrap justify-between gap-2 rounded bg-amber-50 p-2">
          <span>{doc.reference} · Fuera del saldo vigente</span>
          <button type="button" disabled={saving} className="underline" onClick={()=>{
            const draft={...review.draft};delete draft[doc.purchase_id];setReview({...review,draft});
          }}>Quitar de la distribución</button>
        </div>)}
        <div className="max-h-64 space-y-2 overflow-auto">
          {review.documents.map(doc=><div key={doc.id} className="flex flex-wrap justify-between gap-2 border-b py-2">
            <label className="flex items-start gap-2">
              <input type="checkbox" checked={doc.id in review.draft} disabled={saving} onChange={()=>toggleDocument(doc)}/>
              <span>{doc.reference}{doc.date&&' · '+dateFormat.format(new Date(doc.date.length===10?doc.date+'T12:00:00Z':doc.date))}
                <span className="block text-xs text-slate-500">Disponible para este pago · {money(doc.availableCents/100)}</span>
              </span>
            </label>
            {doc.id in review.draft&&<label className="text-xs">Importe a aplicar
              <input aria-label={'Importe a aplicar '+doc.reference} type="number" min="0.01" step="0.01" max={doc.availableCents/100}
                required disabled={saving} value={review.draft[doc.id]} className="ml-2 w-32 rounded border p-1"
                onChange={event=>setReview({...review,draft:{...review.draft,[doc.id]:event.target.value}})}/>
            </label>}
          </div>)}
        </div>
        <p>Aplicado a documentos · <strong>{money(reviewTotal/100)}</strong> · A cuenta · {money((documentBudget-reviewTotal)/100)}</p>
        <div className="flex flex-wrap gap-3">
          <button type="submit" disabled={saving||reviewTotal>documentBudget||!!unavailable?.length}
            className="rounded bg-brand-600 px-3 py-2 text-white disabled:opacity-50">{saving?'Guardando…':'Guardar aplicaciones'}</button>
          <button type="button" disabled={saving} className="underline" onClick={()=>setReview(null)}>Cancelar revisión</button>
        </div>
      </form>}
      {pending&&<div className="space-y-2 rounded-lg border border-amber-200 bg-amber-50 p-3">
        <p>Al desaplicar {money(pending.amount)} de {pending.reference}, ese importe vuelve a quedar a cuenta.</p>
        <div className="flex flex-wrap gap-3">
          <button type="button" disabled={saving} className="rounded bg-brand-600 px-3 py-2 text-white" onClick={()=>void removeApplication()}>
            {saving?'Guardando…':'Confirmar desaplicación'}
          </button>
          <button type="button" disabled={saving} className="underline" onClick={()=>setPending(null)}>Cancelar</button>
        </div>
      </div>}
    </div>}
  </SelectionModal>;
}
