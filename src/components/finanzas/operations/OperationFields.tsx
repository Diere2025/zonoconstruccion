
import ErpDateInput from '@/components/ui/ErpDateInput';
import SupplierDocuments from "./SupplierDocuments";
import SupplierPicker from './SupplierPicker';
import type {SupplierOption} from '@/lib/financialOperations/supplierFrequency';
import AdaptiveSelect from "@/components/ui/AdaptiveSelect";
import type { OperationInput } from '@/lib/financialOperations/types';

export type EmployeeOption = {id:string;full_name:string;base_salary:number;person_id?:string};
export type PurchaseOption = {account_included?:boolean;id:string;supplier_id:string;invoice_number:string;total_amount:number;paid_amount:number;credit_applied_amount?:number;currency:string;created_at?:string;status?:string;purchase_date?:string;document_type?:string;editable_allocation_amount?:string;purchase_order_id?:string;purchase_reception_id?:string;purchase_orders?:{oc_code:string}|null;purchase_receptions?:{delivery_slip_number:string|null;reception_date?:string;purchase_reception_orders?:Array<{purchase_orders:{oc_code:string}|null}>;purchase_orders?:{oc_code:string}|null}|null};
export function purchaseOrderCodes(p:PurchaseOption){const codes=new Set<string>();if(p.purchase_orders?.oc_code)codes.add(p.purchase_orders.oc_code);if(p.purchase_receptions?.purchase_orders?.oc_code)codes.add(p.purchase_receptions.purchase_orders.oc_code);for(const link of p.purchase_receptions?.purchase_reception_orders||[])if(link.purchase_orders?.oc_code)codes.add(link.purchase_orders.oc_code);return [...codes].join(', ');}
export function purchaseLabel(p:PurchaseOption){const reception=p.purchase_receptions;const order=purchaseOrderCodes(p);return [reception?`Recepción ${reception.delivery_slip_number||'sin número de remito'}`:p.invoice_number,order?(/^OC/i.test(order)?order:`OC ${order}`):null,reception&&p.invoice_number?p.invoice_number:null].filter(Boolean).join(" · ");}
export const fieldClass = 'h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-800 focus:ring-2 focus:ring-brand-500/20';
export function PersonnelFields({value,onChange,employees,onManage}:{value:OperationInput;onChange:(value:OperationInput)=>void;employees:EmployeeOption[];onManage?:()=>void}) {
  const detail = (patch:Partial<OperationInput['detail']>)=>onChange({...value,detail:{...value.detail,...patch}});
  return <div className="grid gap-3 sm:grid-cols-2">
    <label className="text-xs font-semibold">Concepto de personal<AdaptiveSelect aria-label="Concepto de personal" className={fieldClass} value={value.detail.payroll_kind || 'salary'} onChange={e=>detail({payroll_kind:e.target.value})}>
      <option value="salary">Sueldo</option><option value="advance">Adelanto</option><option value="temporary">Eventual</option><option value="agreement">Acuerdo</option>
    </AdaptiveSelect></label>
    <label className="text-xs font-semibold">Período<ErpDateInput aria-label="Período laboral" className={fieldClass} type="month" required value={value.detail.period || ''} onChange={e=>detail({period:e.target.value})}/></label>
    <label className="text-xs font-semibold">Empleado o eventual<AdaptiveSelect aria-label="Empleado" required className={fieldClass} value={value.employee_id || ''} onChange={e=>onChange({...value,employee_id:e.target.value,person_id:employees.find(row=>row.id===e.target.value)?.person_id,detail:{...value.detail,beneficiary:''}})}>
      <option value="">Seleccionar persona habilitada</option>{employees.map(row=><option key={row.id} value={row.id}>{row.full_name}</option>)}
    </AdaptiveSelect></label>
    {onManage&&<button type="button" onClick={onManage} className="self-end rounded-lg border border-slate-200 px-3 py-2 text-xs">Alta / habilitar personal</button>}
    {value.detail.payroll_kind==='salary' && value.employee_id && Number(employees.find(e=>e.id===value.employee_id)?.base_salary)>0 && <button type="button" className="self-end rounded-lg border border-slate-200 px-3 py-2 text-xs" onClick={()=>onChange({...value,amount:String(employees.find(e=>e.id===value.employee_id)?.base_salary || '')})}>Usar sueldo base como importe</button>}
  </div>;
}
export type ExchangeRateControl = {
  loading?: boolean;
  error?: string;
  source?: string;
  onRefresh?: () => void;
};

export function SupplierUsdConversionBox({
  value,
  onChange,
  currency,
  exchangeRate,
}: {
  value: OperationInput;
  onChange: (value: OperationInput) => void;
  currency?: string;
  exchangeRate?: ExchangeRateControl;
}) {
  if (currency !== 'ARS' || value.detail.supplier_kind === 'eventual') return null;
  const enabled = value.detail.supplier_credit_currency === 'USD';
  const ars = Number(value.amount || 0);
  const fx = Number(value.detail.exchange_rate || 0);
  const convertedUsd = enabled && ars > 0 && fx > 0 ? Math.round((ars / fx) * 100) / 100 : null;

  function toggle(next: boolean) {
    const detail = { ...value.detail };
    if (next) {
      detail.supplier_credit_currency = 'USD';
      detail.exchange_rate_source = detail.exchange_rate_source || exchangeRate?.source || 'BNA Venta';
      onChange({ ...value, allocations: [], detail });
      if (!detail.exchange_rate && exchangeRate?.onRefresh) exchangeRate.onRefresh();
    } else {
      delete detail.supplier_credit_currency;
      delete detail.exchange_rate;
      delete detail.exchange_rate_source;
      onChange({ ...value, allocations: [], detail });
    }
  }

  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-2.5">
      <label className="flex items-center gap-2 text-xs font-semibold text-slate-800 cursor-pointer">
        <input
          type="checkbox"
          className="h-4 w-4 rounded border-slate-300"
          checked={enabled}
          onChange={e => toggle(e.target.checked)}
        />
        <span>Imputar este pago en USD en la cuenta del proveedor (conversión ARS → USD)</span>
      </label>
      {enabled && (
        <div className="space-y-2 pt-1">
          <div className="grid gap-2.5 sm:grid-cols-[minmax(0,1fr)_auto]">
            <label className="block text-xs font-semibold text-slate-700">
              Tipo de cambio ({value.detail.exchange_rate_source || exchangeRate?.source || 'BNA Venta'})
              <input
                aria-label="Tipo de cambio ARS a USD"
                type="number"
                min="0.0001"
                step="0.01"
                required
                placeholder="Ej. 1655"
                value={value.detail.exchange_rate || ''}
                onChange={e =>
                  onChange({
                    ...value,
                    allocations: [],
                    detail: {
                      ...value.detail,
                      supplier_credit_currency: 'USD',
                      exchange_rate: e.target.value,
                      exchange_rate_source: value.detail.exchange_rate_source || 'BNA Venta',
                    },
                  })
                }
                className={`${fieldClass} mt-1`}
              />
            </label>
            {exchangeRate?.onRefresh && (
              <button
                type="button"
                disabled={exchangeRate.loading}
                onClick={exchangeRate.onRefresh}
                className="self-end h-10 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                {exchangeRate.loading ? 'Consultando BNA…' : 'Traer BNA Venta'}
              </button>
            )}
          </div>
          {exchangeRate?.error && <p className="text-xs text-amber-800">{exchangeRate.error}</p>}
          {convertedUsd !== null ? (
            <p className="rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs text-emerald-900">
              Caja/Banco descuenta{' '}
              <strong>
                ARS {ars.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </strong>{' '}
              ÷ TC ${fx.toLocaleString('es-AR', { maximumFractionDigits: 4 })} ={' '}
              <strong>
                US$ {convertedUsd.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </strong>{' '}
              acreditados al proveedor.
            </p>
          ) : (
            <p className="text-xs text-slate-500">
              Ingresá el importe en ARS y la cotización (sugerida BNA Venta, editable) para calcular el crédito en USD.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

export function SupplierFields({value,onChange,suppliers,purchases,currency,registeredOnly=false,exchangeRate}:{value:OperationInput;onChange:(value:OperationInput)=>void;suppliers:SupplierOption[];purchases:PurchaseOption[];currency?:string;registeredOnly?:boolean;exchangeRate?:ExchangeRateControl}) {
  const eventual=value.detail.supplier_kind==='eventual';
  const convertingUsd=!eventual&&currency==='ARS'&&value.detail.supplier_credit_currency==='USD';
  const effectiveCurrency=convertingUsd?'USD':currency;
  const effectiveAmount=convertingUsd?(Number(value.amount)>0&&Number(value.detail.exchange_rate)>0?(Math.round((Number(value.amount)/Number(value.detail.exchange_rate))*100)/100).toFixed(2):''):undefined;
  return <div className="space-y-3">
    {!registeredOnly&&<label className="block text-xs font-semibold">Tipo de pago<AdaptiveSelect aria-label="Tipo de pago a proveedor" className={fieldClass} value={eventual?'eventual':'registered'} onChange={e=>{const detail={...value.detail};delete detail.supplier_allocation_mode;delete detail.supplier_credit_currency;delete detail.exchange_rate;delete detail.exchange_rate_source;onChange({...value,supplier_id:undefined,allocations:[],detail:{...detail,supplier_kind:e.target.value as 'registered'|'eventual',supplier_name:'',...(e.target.value==='registered'?{supplier_allocation_mode:'oldest_first' as const}:{})}});}}>
      <option value="registered">Proveedor registrado · recepción, documento o anticipo</option><option value="eventual">Compra eventual · sin alta de proveedor</option>
    </AdaptiveSelect></label>}
    {eventual ? <div className="space-y-2">
      <label className="block text-xs font-semibold">Comercio / proveedor (opcional)<input aria-label="Comercio de la compra eventual" className={fieldClass} maxLength={240} placeholder="Ej.: ferretería" value={value.detail.supplier_name || ''} onChange={e=>onChange({...value,detail:{...value.detail,supplier_name:e.target.value}})}/></label>

    </div> : <>
    <SupplierPicker suppliers={suppliers} value={value.supplier_id||''} onChange={id=>onChange({...value,supplier_id:id,allocations:[]})}/>
    <SupplierUsdConversionBox value={value} onChange={onChange} currency={currency} exchangeRate={exchangeRate}/>
    {value.supplier_id&&<SupplierDocuments key={value.supplier_id+':'+(effectiveCurrency||'ARS')} value={value} onChange={onChange} purchases={purchases.filter(p=>p.supplier_id===value.supplier_id)} currency={effectiveCurrency} effectiveAmount={effectiveAmount} supplierName={suppliers.find(s=>s.id===value.supplier_id)?.name||'Proveedor'}/>}

    </>}
  </div>;
}
export function TaxFields({value,onChange}:{value:OperationInput;onChange:(value:OperationInput)=>void}) {
  const detail=(patch:Partial<OperationInput['detail']>)=>onChange({...value,detail:{...value.detail,...patch}});
  return <div className="grid gap-3 sm:grid-cols-2">
    <label className="text-xs font-semibold">Organismo<input className={fieldClass} required value={value.detail.organism || ''} onChange={e=>detail({organism:e.target.value})}/></label>
    <label className="text-xs font-semibold">Período<ErpDateInput className={fieldClass} type="month" required value={value.detail.period || ''} onChange={e=>detail({period:e.target.value})}/></label>
    <label className="text-xs font-semibold">Cuota / referencia<input className={fieldClass} value={value.detail.reference || ''} onChange={e=>detail({reference:e.target.value})}/></label>
  </div>;
}
