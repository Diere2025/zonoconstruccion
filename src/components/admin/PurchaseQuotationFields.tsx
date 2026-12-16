'use client';

import ErpDateInput from '@/components/ui/ErpDateInput';
import { quotedUnitPrice, type SupplierBillInput, type PurchaseQuotation } from '@/lib/purchaseReconciliation';

export default function PurchaseQuotationFields({bill,onChange,names}:{bill:SupplierBillInput;onChange:(bill:SupplierBillInput)=>void;names:Map<string,string>}) {
  const quote=bill.quotation;
  const field='w-full rounded-lg border border-slate-300 bg-white px-2 py-2 text-sm';
  function updateQuote(next:PurchaseQuotation) {
    onChange({...bill,quotation:next,lines:bill.lines.map(line=>line.referenceUsd==null?line:{...line,unitPrice:quotedUnitPrice(line.referenceUsd,next.rate)})});
  }
  return <section className="space-y-3 rounded-lg border p-3">
    <label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={!!quote} disabled={bill.currency!=='ARS'} onChange={e=>onChange({...bill,quotation:e.target.checked?{rate:0,date:bill.date,source:''}:null,lines:bill.lines.map(line=>({...line,referenceUsd:null}))})}/>Precio de referencia en USD · cuenta corriente en pesos</label>
    {quote&&<>
      <div className="grid gap-3 md:grid-cols-3">
        <label className="text-sm">Cotización aplicada (ARS por USD)<input className={field} type="number" required min="0.000001" step="any" value={quote.rate||''} onChange={e=>updateQuote({...quote,rate:Number(e.target.value)})}/></label>
        <label className="text-sm">Fecha de cotización<ErpDateInput className={field} required aria-label="Fecha de cotización" value={quote.date} onChange={e=>updateQuote({...quote,date:e.target.value})}/></label>
        <label className="text-sm">Referencia del proveedor<input className={field} required maxLength={300} placeholder="Dólar oficial, entidad y criterio acordado" value={quote.source} onChange={e=>updateQuote({...quote,source:e.target.value})}/></label>
      </div>
      <p className="text-xs text-slate-600">Completá USD sólo en los artículos cotizados. Se calcula el precio en pesos antes del descuento y del IVA. La cotización queda guardada con este comprobante.</p>
      {bill.lines.map((line,index)=><label key={line.receiptItemId} className="flex flex-wrap items-center gap-3 text-sm">{names.get(line.receiptItemId)||`Artículo ${index+1}`}<input aria-label={`Referencia USD ${index+1}`} className={field+' max-w-40'} type="number" min="0" step="any" placeholder="Precio en USD" value={line.referenceUsd??''} onChange={e=>{const usd=e.target.value===''?null:Number(e.target.value);onChange({...bill,lines:bill.lines.map((item,i)=>i!==index?item:{...item,referenceUsd:usd,unitPrice:usd==null?item.unitPrice:quotedUnitPrice(usd,quote.rate)})});}}/><span>ARS {line.unitPrice.toLocaleString('es-AR',{maximumFractionDigits:6})}</span></label>)}
    </>}
  </section>;
}
