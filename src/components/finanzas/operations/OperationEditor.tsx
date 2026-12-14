'use client';
import {supplierApplicationInput} from '@/lib/financialOperations/supplierApplication';
import ErpDateInput from '@/components/ui/ErpDateInput';

import {selectCommonMovement} from '@/lib/financialOperations/commonMovement';
import {guidedOptions} from '@/lib/financialClassification/guided';
import SupplierPicker from './SupplierPicker';
import SupplierDocuments from './SupplierDocuments';
import GuidedClassificationPicker from '../GuidedClassificationPicker';

import type {ApplicationReference,SupplierPaymentApplicationSummary} from '@/lib/financialOperations/references';
import AdaptiveSelect from "@/components/ui/AdaptiveSelect";
import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { createAuthenticatedRequester } from '@/lib/authenticatedRequest';
import { isCustomerRefundConcept,operationLabels,type OperationInput,type OperationType,type OperationTarget } from '@/lib/financialOperations/types';
import { validateOperation } from '@/lib/financialOperations/validation';
import { transferDefaults } from '@/lib/financialOperations/transferDefaults';
import {prepareOperationForm} from '@/lib/financialOperations/formDefaults';
import AccountPicker from './AccountPicker';
import SelectionModal from './SelectionModal';
import RefundOrderPicker,{type RefundOrder} from './RefundOrderPicker';
import OperationAttachments,{uploadOperationAttachments} from './OperationAttachments';
import MissingVoucherModal from './MissingVoucherModal';
import {needsSupplierVoucher} from '@/lib/financialOperations/voucherStatus';
import type {SupplierOption} from '@/lib/financialOperations/supplierFrequency';
import { treasuryToday } from '@/lib/treasuryTransactionTime';
import type { FinancialConcept } from '@/lib/financialConcepts';
import { fieldClass,PersonnelFields,SupplierFields,TaxFields,type EmployeeOption,type PurchaseOption } from './OperationFields';
import {defaultCashAccount} from '@/lib/financialOperations/cashDefaults';
import OperationHelp from './OperationHelp';
import {isSpecialType} from '@/lib/financialOperations/specialized';
import SpecialOperationEditor from './SpecialOperationEditor';
import PeopleManager,{type Person} from './PeopleManager';

const request=createAuthenticatedRequester(supabase);
type Account={id:string;name:string;currency:string;is_active:boolean;type?:string;is_custody?:boolean};
type Receipt={id:string;amount:number;currency:string;cash_transaction_id:string|null;status:string;reversed_at:string|null};
type Order={id:string;legacy_code:string|null;customer_name:string;client_id?:string;total_amount:number;client_payments?:Receipt[]};
type Helpers={financialAccounts:Account[];employees:EmployeeOption[];suppliers:SupplierOption[];
  pendingPurchases:PurchaseOption[];costCenters:Array<{id:string;name:string}>;routeSheets:Array<{id:string;run_number:number;delivery_date:string}>;people?:Array<Person&{financial_people_concepts:Array<{concept_id:string}>}>};
type Options={paymentMethods:Array<{id:string;name:string}>;concepts:FinancialConcept[];conceptTypes:Array<{financial_concept_id:string;operation_type:OperationType}>;
 vouchers:Array<{id:string;reference:string|null;counterparty:string|null;voucher_date:string}>};
type Snapshot={transaction:Record<string,unknown>;operation:{id:string;version:number;status:string}|null;planning:boolean;payload:OperationInput;purchases:PurchaseOption[];order:Order|null;refundOrder?:RefundOrder|null;supplierApplicationEligible?:boolean;supplierPaymentApplications?:SupplierPaymentApplicationSummary|null};
type MovementReference={code:string;applications:ApplicationReference[];supplierPayment?:SupplierPaymentApplicationSummary|null};
function RegisteredApplications({reference}:{reference:MovementReference}) {
 const payment=reference.supplierPayment;
 const other=reference.applications.filter(ref=>!payment?.documents.some(doc=>doc.href===ref.href));
 const money=(amount:number)=>amount.toLocaleString('es-AR',{style:'currency',currency:payment?.currency||'ARS'});
 const link=(ref:ApplicationReference)=>ref.href
   ? <a href={ref.href} className="text-brand-700 underline">{ref.kind} · {ref.code}</a>
   : <span>{ref.kind} · {ref.code}</span>;
 return <section className="mb-4 space-y-2 rounded-lg bg-slate-50 p-3 text-xs">
   <p className="font-semibold">Código: {reference.code}</p>
   {payment&&<>
     <p className="font-semibold">Aplicación registrada del pago</p>
     {payment.documents.length+payment.opening.length===0&&<p>Pago a cuenta del proveedor, pendiente de aplicar.</p>}
     {payment.documents.map(doc=><p key={doc.id}>{link(doc)}{doc.amount!==undefined&&<> · {money(doc.amount)}</>}</p>)}
     {payment.opening.map(part=><p key={part.id}>Saldo inicial · {part.reference} · {money(part.amount)}</p>)}
     <p>Disponible para aplicar: <strong>{money(payment.available)}</strong></p>
     {payment.documents.length>0&&payment.opening.length===0&&<p>Al guardar otra distribución, se reemplazan las aplicaciones de este pago.</p>}
   </>}
   {other.length>0&&<div><p className="font-semibold">{payment?'Otros vínculos':'Aplicaciones'}</p>
     {other.map((ref,i)=><p className="mt-1" key={ref.id+'-'+i}>{link(ref)}</p>)}</div>}
   {!payment&&!other.length&&<p>Sin vínculos registrados.</p>}
 </section>;
}
type Props={initialPayroll?:{employeeId:string;period:string};initialSupplierId?:string;initialPurchaseId?:string;initialAmount?:string;initialCurrency?:string;inline?:boolean;compact?:boolean;onMoreOperations?:()=>void;operationId?:string;initialAction?:string;initialResourceId?:string;linkedTransactionId?:string;kind:OperationType;payrollKind?:string;transactionId?:string;sourceAccountId?:string;duplicate?:boolean;linkSupplier?:boolean;mode?:'save'|'link';onClose:()=>void;onSaved:()=>void;requestOverride?:typeof request;preview?:boolean;realDataPreview?:boolean;readOnly?:boolean};
function defaults(kind:OperationType,payrollKind?:string):OperationInput {
 return {operation_type:kind,effective_date:treasuryToday(),account_id:'',direction:kind==='customer_collection'?'ingreso':'egreso',amount:'',payment_method_id:'',concept:'',
  category:kind==='supplier_payment'?'Proveedores':kind==='customer_collection'?'Cobranza':kind==='payroll_payment'?'Sueldos':kind==='tax_payment'?'Impuestos':kind==='internal_transfer'?'Movimiento de cuentas':kind==='operating_expense'?'Gastos Operativos':'',
  detail:kind==='payroll_payment'?{period:treasuryToday().slice(0,7),payroll_kind:payrollKind || 'salary'}:kind==='tax_payment'?{period:treasuryToday().slice(0,7)}:kind==='supplier_payment'?{supplier_allocation_mode:'oldest_first'}:{},allocations:[],voucher_ids:[]};
}
export default function OperationEditor(props:Props){
 if(isSpecialType(props.kind))return <SpecialOperationEditor {...props} kind={props.kind}/>;
 return <CoreEditor {...props}/>;
}
function CoreEditor({initialPayroll,initialSupplierId,initialPurchaseId,initialAmount,initialCurrency,inline=false,compact=false,onMoreOperations,kind,payrollKind,transactionId,sourceAccountId,duplicate=false,linkSupplier=false,mode:initialMode='save',onClose,onSaved,requestOverride,preview=false,realDataPreview=false,readOnly=false}:Props) {
 const api=requestOverride || request;
 const [supplierApplication,setSupplierApplication]=useState(linkSupplier);
 const [supplierDraft,setSupplierDraft]=useState<OperationInput|null>(null);
 const mode=supplierApplication?'link':initialMode;
 const [reference,setReference]=useState<MovementReference|null>(null);
 const [value,setValue]=useState<OperationInput>(()=>({...defaults(kind,payrollKind),...(kind==='payroll_payment'&&initialPayroll?{employee_id:initialPayroll.employeeId,amount:initialAmount||'',detail:{period:initialPayroll.period,payroll_kind:payrollKind||'salary'}}:{}),...(kind==='supplier_payment'&&initialSupplierId?{supplier_id:initialSupplierId,amount:initialAmount||'',...(initialPurchaseId&&initialAmount?{detail:{supplier_allocation_mode:'documents' as const},allocations:[{purchase_id:initialPurchaseId,amount:initialAmount}]}:{})}:{})}));
 const [helpers,setHelpers]=useState<Helpers|null>(null),[options,setOptions]=useState<Options|null>(null);
 const [loadAttempt,setLoadAttempt]=useState(0),[loadFailed,setLoadFailed]=useState(false);
 const [target,setTarget]=useState<OperationTarget|undefined>(),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState(''),[savedNotice,setSavedNotice]=useState('');
 const [query,setQuery]=useState(''),[orders,setOrders]=useState<Order[]>([]),[chosenOrder,setChosenOrder]=useState<Order|null>(null);
 const [refundOrder,setRefundOrder]=useState<RefundOrder|null>(null);
 const searchRefundOrders=useCallback(async(q:string)=>(await api(`/api/admin/finanzas-data?action=search-refund-orders&q=${encodeURIComponent(q)}`)).orders || [],[api]);
 const [clients,setClients]=useState<Array<{id:string;business_name:string}>>([]),[chosenClient,setChosenClient]=useState<{id:string;business_name:string}|null>(null);
 const [extraPurchases,setExtraPurchases]=useState<PurchaseOption[]>([]),[blocked,setBlocked]=useState('');
 const pending=useRef<{signature:string;key:string}|null>(null);
 const [files,setFiles]=useState<File[]>([]),[choosingOrder,setChoosingOrder]=useState(false),[searchingOrders,setSearchingOrders]=useState(false),[orderSearchError,setOrderSearchError]=useState('');
 const [missingVoucher,setMissingVoucher]=useState(false);
 const dialog=useRef<HTMLDivElement>(null);
 const [managingPeople,setManagingPeople]=useState(false);
 const [fundDraft,setFundDraft]=useState<Pick<OperationInput,'effective_date'|'account_id'|'amount'|'notes'>|null>(null);
 const openFund=()=>{setError('');setFundDraft({effective_date:value.effective_date,account_id:value.account_id,amount:value.amount,notes:value.notes});};
 async function refreshPeople(){try{const h=await api('/api/admin/finanzas-data?action=init');setHelpers(h);}catch(e){setError(e instanceof Error?e.message:'No se pudo actualizar personal.');}}
 useEffect(()=>{
  if(inline||fundDraft)return;
  const previous=document.activeElement as HTMLElement|null;
  dialog.current?.focus();
  const key=(event:KeyboardEvent)=>{
   if(event.target instanceof Element&&event.target.closest('dialog[open]'))return;
   if(event.key==='Escape' && !busy){event.preventDefault();onClose();}
   if(event.key==='Tab'){
    const elements=Array.from(dialog.current?.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),a[href],summary') || []).filter(el=>el.getClientRects().length>0);
    const first=elements[0],last=elements[elements.length-1];
    if(event.shiftKey && (document.activeElement===first || document.activeElement===dialog.current)){event.preventDefault();last?.focus();}
    else if(!event.shiftKey && (document.activeElement===last || document.activeElement===dialog.current)){event.preventDefault();first?.focus();}
   }
  };
  document.addEventListener('keydown',key);return()=>{document.removeEventListener('keydown',key);previous?.focus();};
 },[busy,onClose,inline,fundDraft]);
 useEffect(()=>{
  let active=true;
  setLoading(true);setLoadFailed(false);setError('');setBlocked('');setSupplierDraft(null);
  (async()=>{
   try {
    const [h,o,s]=await Promise.all([api('/api/admin/finanzas-data?action=init'),api('/api/admin/financial-operations'),
      transactionId?api(`/api/admin/financial-operations?transaction_id=${transactionId}`):Promise.resolve(null)]);
    if(!active)return;
    setHelpers(h);setOptions(o);
    if(s){
      const snapshot=s as Snapshot;
      if(!snapshot.payload.financial_concept_id&&snapshot.payload.operation_type==='general'&&snapshot.payload.direction==='egreso'){
        const catalog=(o.concepts as FinancialConcept[]).find(c=>isCustomerRefundConcept(c)&&c.concept===snapshot.payload.concept&&c.category===snapshot.payload.category);
        if(catalog)snapshot.payload.financial_concept_id=catalog.id;
      }
      if(!duplicate)setReference({code:s.code,applications:s.applications||[],supplierPayment:snapshot.supplierPaymentApplications});
      if(snapshot.transaction.treasury_settlement_id)setBlocked('Este movimiento se corrige desde Rendiciones.');
      else if(snapshot.planning)setBlocked('Desconciliá este movimiento desde Planificación antes de corregirlo.');
      else if(snapshot.operation?.status==='cancelled' || snapshot.transaction.reversal_of_transaction_id)setBlocked('Esta operación está anulada y conserva su compensación.');
      else if(snapshot.transaction.register_id)setBlocked('Este movimiento se corrige desde la caja de vendedores.');
      const draft=!duplicate&&snapshot.supplierApplicationEligible?supplierApplicationInput(snapshot.payload,o.concepts,h.suppliers):null;
      setSupplierDraft(draft);
      if(linkSupplier&&!draft)setBlocked('Este egreso ya no está disponible para vincular a un proveedor.');
      setValue(linkSupplier&&draft?draft:{...snapshot.payload,detail:{...snapshot.payload.detail,...(snapshot.payload.operation_type==='supplier_payment'&&snapshot.payload.detail?.supplier_kind!=='eventual'?{supplier_allocation_mode:duplicate?'oldest_first':snapshot.payload.detail?.supplier_allocation_mode||'documents'}:{})},operation_type:initialMode==='link'?kind:snapshot.payload.operation_type,
        ...(duplicate?{effective_date:treasuryToday(),order_id:undefined,client_id:undefined,client_payment_id:undefined,refund_order_id:undefined,allocations:[],voucher_ids:[],route_sheet_id:undefined}: {})});
      setRefundOrder(duplicate?null:snapshot.refundOrder||null);
      if(!duplicate)setTarget({transaction_id:String(snapshot.transaction.id),operation_id:snapshot.operation?.id,expected_version:snapshot.operation?.version,expected_transaction:snapshot.transaction});
      setExtraPurchases(snapshot.purchases || []);setChosenOrder(duplicate?null:snapshot.order);if(!duplicate&&s.client)setChosenClient(s.client);
    } else {
      const available=h.financialAccounts.filter((a:Account)=>a.is_active&&!a.is_custody);
      const account=defaultCashAccount(initialCurrency?available.filter((a:Account)=>a.currency===initialCurrency):available);
      setValue(v=>({...v,account_id:account?.id || '',...(v.employee_id?{person_id:h.employees.find((e:EmployeeOption)=>e.id===v.employee_id)?.person_id}:{}),...(kind==='internal_transfer'?transferDefaults(available,sourceAccountId):{})}));
    }
   }catch(e){if(active){setLoadFailed(true);setError(e instanceof Error?e.message:'No se pudo abrir el formulario.');}}
   finally{if(active)setLoading(false);}
  })();return()=>{active=false;};
 },[kind,payrollKind,transactionId,sourceAccountId,duplicate,linkSupplier,initialMode,api,loadAttempt]);
 useEffect(()=>{
  setOrders([]);setClients([]);setOrderSearchError('');setSearchingOrders(false);
  if(!choosingOrder||query.trim().length<3)return;
  setSearchingOrders(true);
  let active=true;
  const timer=setTimeout(()=>{api(`/api/admin/finanzas-data?action=search-collection-orders&q=${encodeURIComponent(query)}`)
    .then(data=>{if(active){setOrders(data.pendingOrders || []);setClients(data.clients || []);}}).catch(e=>{if(active)setOrderSearchError(e.message);}).finally(()=>{if(active)setSearchingOrders(false);});},300);
  return()=>{active=false;clearTimeout(timer);};
 },[query,api,choosingOrder]);
 const change=(patch:Partial<OperationInput>)=>{setError('');setSavedNotice('');setValue(v=>({...v,...patch}));};
 const account=helpers?.financialAccounts.find(a=>a.id===value.account_id);
 const isTransfer=value.operation_type==='internal_transfer';
 const isRefund=isCustomerRefundConcept(options?.concepts.find(c=>c.id===value.financial_concept_id));
 const purchases=[...extraPurchases,...(helpers?.pendingPurchases || [])].filter((p,i,rows)=>rows.findIndex(x=>x.id===p.id)===i && p.currency===account?.currency);
 async function submit(e?:React.FormEvent,allowWithoutVoucher=false){
  e?.preventDefault();setError('');
  if(busy)return;
  if(readOnly){setError('Para guardar operaciones reales falta activar la migración 136.');return;}
  try {
   if(compact&&!value.financial_concept_id)throw new Error('Elegí una clasificación de la lista.');
   if(!compact&&value.operation_type==='general'&&!value.category.trim())throw new Error('Elegí una clasificación o una categoría.');
   let prepared=prepareOperationForm({...value,refund_order_id:isRefund?value.refund_order_id:undefined},options?.paymentMethods || [],supplierApplication);
   if(initialPayroll && (account?.currency!=='ARS'||prepared.employee_id!==initialPayroll.employeeId||prepared.detail.period!==initialPayroll.period))throw new Error('Para aplicar este pago, mantené la persona y el período de la liquidación y elegí una cuenta en ARS.');
   if(prepared.operation_type==='payroll_payment'&&!prepared.employee_id)throw new Error('Seleccioná un empleado o eventual habilitado. Podés darlo de alta desde este formulario.');
   validateOperation(files.length?{...prepared,voucher_ids:[...(prepared.voucher_ids||[]),"00000000-0000-0000-0000-000000000001"]}:prepared);
   if(needsSupplierVoucher(prepared,files.length)&&!allowWithoutVoucher){setMissingVoucher(true);return;}
   prepared={...prepared,confirm_without_voucher:needsSupplierVoucher(prepared,files.length)&&allowWithoutVoucher};
   setBusy(true);
   if(files.length){const id=await uploadOperationAttachments(files,{...prepared,currency:account?.currency||'ARS'},preview);prepared={...prepared,voucher_ids:[...(prepared.voucher_ids||[]),id]};setValue(v=>({...v,voucher_ids:prepared.voucher_ids}));setOptions(old=>old?{...old,vouchers:[...old.vouchers,{id,reference:files.map(f=>f.name).join(', '),counterparty:null,voucher_date:prepared.effective_date}]}:old);setFiles([]);}
   if(prepared.voucher_ids?.length)setMissingVoucher(false);
   const payload={action:mode,payload:prepared,target,...(supplierApplication?{supplierApplication:true}:{})};const signature=JSON.stringify(payload);
   if(!pending.current || pending.current.signature!==signature)pending.current={signature,key:crypto.randomUUID()};
   setBusy(true);await api('/api/admin/financial-operations',{method:'POST',body:JSON.stringify({...payload,key:pending.current.key})});
   if(inline){
    pending.current=null;setMissingVoucher(false);setFiles([]);setChosenOrder(null);setChosenClient(null);setRefundOrder(null);
    setValue(v=>({...v,amount:'',notes:'',voucher_ids:[],allocations:[],order_id:undefined,client_id:undefined,client_payment_id:undefined,refund_order_id:undefined,detail:{...v.detail,...(v.operation_type==='supplier_payment'?{supplier_allocation_mode:'oldest_first' as const}:{})}}));
    setSavedNotice(isRefund&&!prepared.refund_order_id?'Devolución registrada. Quedó pendiente de asociar.':'Movimiento registrado. Podés cargar el siguiente.');
    requestAnimationFrame(()=>dialog.current?.querySelector<HTMLInputElement>('input[aria-label="Importe"]')?.focus());
   }else onClose();
   onSaved();
  }catch(e){setError(e instanceof Error?e.message:'No se pudo guardar.');}finally{setBusy(false);}
 }
 const additionalFields=helpers&&options?<>{compact&&value.operation_type==='supplier_payment'&&<>{!value.supplier_id&&<SupplierPicker suppliers={helpers.suppliers} value="" onChange={id=>change({supplier_id:id,allocations:[]})}/>}<p className="text-xs text-slate-500">El pago se aplica primero a la deuda más antigua; el excedente queda a cuenta.</p>{value.supplier_id&&<details className="rounded-lg border p-3"><summary className="cursor-pointer text-sm">Ver aplicación del pago</summary><div className="mt-3"><SupplierDocuments value={value} onChange={setValue} purchases={purchases.filter(p=>p.supplier_id===value.supplier_id)} currency={account?.currency} supplierName={helpers.suppliers.find(s=>s.id===value.supplier_id)?.name||'Proveedor'}/></div></details>}</>}
    {!compact&&value.operation_type==='supplier_payment' && <SupplierFields value={value} onChange={setValue} suppliers={helpers.suppliers} purchases={purchases} currency={account?.currency} registeredOnly={supplierApplication}/>}
    {value.operation_type==='payroll_payment' && <PersonnelFields value={value} onChange={setValue} employees={helpers.employees} onManage={preview?undefined:()=>setManagingPeople(true)}/>}
    {value.operation_type==='tax_payment' && <TaxFields value={value} onChange={setValue}/>}
    {value.operation_type==='customer_collection'&&<div className="space-y-2"><span className="text-xs font-semibold">Pedido o cliente</span><div className="flex gap-2"><button type="button" disabled={busy} className={fieldClass+' text-left'} onClick={()=>{setChoosingOrder(true);setQuery('');setOrders([]);}}>{chosenOrder?(chosenOrder.legacy_code||chosenOrder.id.slice(0,8))+' · '+chosenOrder.customer_name:chosenClient?chosenClient.business_name+' · Saldo a favor':'Seleccionar pedido o cliente'}</button>{(chosenOrder||chosenClient)&&<button type="button" disabled={busy} className="rounded border px-3 text-xs" onClick={()=>{setChosenOrder(null);setChosenClient(null);change({order_id:undefined,client_id:undefined,client_payment_id:undefined});}}>Quitar</button>}</div>{value.client_payment_id&&<div className="flex justify-between text-xs"><span>Cobro existente vinculado</span><button type="button" onClick={()=>change({client_payment_id:undefined})}>Quitar vínculo</button></div>}</div>}
    
    {!compact&&['general','operating_expense','tax_payment'].includes(value.operation_type)&&<GuidedClassificationPicker label="Clasificación" value={value.financial_concept_id||''} concepts={options.concepts.filter(c=>value.operation_type==='general'||options.conceptTypes.some(t=>t.financial_concept_id===c.id&&t.operation_type===value.operation_type))} onChange={id=>{if(!id){change({financial_concept_id:undefined,concept:'',refund_order_id:undefined});return;}const c=options.concepts.find(x=>x.id===id);if(c)change({refund_order_id:isCustomerRefundConcept(c)?value.refund_order_id:undefined,financial_concept_id:c.id,concept:c.concept,category:c.category,sub_category:c.sub_category,efe_category:c.efe_category,...(value.operation_type==='general'&&c.movement_type!=='Mov. Financiero'?{direction:c.movement_type==='Ingreso'?'ingreso':'egreso'}:{})});}}/>}
    {!compact&&!['supplier_payment','customer_collection','payroll_payment'].includes(value.operation_type)&&<label className="block text-xs font-semibold">Detalle<input aria-label="Detalle" className={fieldClass} required minLength={2} maxLength={240} value={value.concept} onChange={e=>change({concept:e.target.value})}/></label>}
    <details className="rounded-lg border p-3"><summary className="cursor-pointer text-sm font-semibold">Más opciones</summary>{(compact||['supplier_payment','customer_collection','payroll_payment'].includes(value.operation_type))&&<label className="mt-3 block text-xs font-semibold">Detalle (opcional)<input aria-label="Detalle" className={fieldClass} maxLength={240} value={value.concept} onChange={e=>change({concept:e.target.value})}/></label>}<label className="mt-3 block text-xs font-semibold">Observaciones<textarea className={`${fieldClass} h-20 py-2`} value={value.notes || ''} maxLength={4000} onChange={e=>change({notes:e.target.value})}/></label></details>
    {!compact&&value.operation_type==='general' && <details className="rounded-lg border border-slate-200 p-3"><summary className="text-sm">Clasificación y referencias</summary><p className="mt-2 text-xs text-slate-500">Categoría y subcategoría agrupan el movimiento en informes; EFE lo ubica en el estado de flujo de efectivo. Centro de costo y hoja de ruta lo relacionan con su actividad.</p><div className="mt-3 grid gap-3 sm:grid-cols-2">
      <label className="text-xs font-semibold">Categoría<input className={fieldClass} list="operation-categories" value={value.category} onChange={e=>change({category:e.target.value,financial_concept_id:undefined})}/><datalist id="operation-categories">{[...new Set(options.concepts.map(c=>c.category))].map(c=><option key={c} value={c}/>)}</datalist></label>
      <label className="text-xs font-semibold">Subcategoría<input className={fieldClass} value={value.sub_category || ''} onChange={e=>change({sub_category:e.target.value,financial_concept_id:undefined})}/></label>
      <label className="text-xs font-semibold">Clasificación EFE<input className={fieldClass} value={value.efe_category || ''} onChange={e=>change({efe_category:e.target.value,financial_concept_id:undefined})}/></label>
      <label className="text-xs font-semibold">Centro de costo<AdaptiveSelect searchLabel="Centro de costo" className={fieldClass} value={value.cost_center_id || ''} onChange={e=>change({cost_center_id:e.target.value})}><option value="">Sin asignar</option>{helpers.costCenters.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</AdaptiveSelect></label>
      <label className="text-xs font-semibold">Hoja de ruta<AdaptiveSelect searchLabel="Hoja de ruta" className={fieldClass} value={value.route_sheet_id || ''} onChange={e=>change({route_sheet_id:e.target.value})}><option value="">Sin asignar</option>{helpers.routeSheets.map(r=><option key={r.id} value={r.id}>#{r.run_number} · {r.delivery_date}</option>)}</AdaptiveSelect></label>
      <label className="text-xs font-semibold">Beneficiario / referencia<input className={fieldClass} value={value.detail.reference || ''} onChange={e=>change({detail:{...value.detail,reference:e.target.value}})}/></label>
    </div></details>}
    <OperationAttachments files={files} onFilesChange={setFiles} ids={value.voucher_ids||[]} labels={options.vouchers} disabled={busy} onRemove={id=>change({voucher_ids:(value.voucher_ids||[]).filter(v=>v!==id)})}/>
    {value.operation_type==='internal_transfer' && <p className="text-sm text-slate-600">Se registrará una salida de {value.amount || '0'} {account?.currency} y una entrada del mismo importe en la cuenta destino.</p>}
</>:null;
 const orderSelection=<><input autoFocus aria-label="Buscar pedido o cliente" className={fieldClass} placeholder="Código de pedido o nombre (al menos 3 caracteres)" value={query} onChange={e=>setQuery(e.target.value)}/>{orderSearchError&&<p role="alert" className="mt-3 text-sm text-red-700">{orderSearchError}</p>}{searchingOrders?<p className="mt-3 text-sm">Buscando…</p>:query.trim().length>=3&&!orders.length&&!clients.length&&!orderSearchError?<p className="mt-3 text-sm">Sin coincidencias.</p>:null}<div className="mt-3 space-y-2">{orders.map(o=><button key={o.id} type="button" className="block w-full rounded-lg border p-3 text-left text-sm" onClick={()=>{setChosenOrder(o);setChosenClient(null);change({order_id:o.id,client_id:o.client_id,client_payment_id:undefined});setChoosingOrder(false);setOrders([]);setQuery('');}}>{o.legacy_code||o.id.slice(0,8)} · {o.customer_name}</button>)}{clients.map(c=><button key={c.id} type="button" className="block w-full rounded-lg border p-3 text-left text-sm" onClick={()=>{setChosenClient(c);setChosenOrder(null);change({client_id:c.id,order_id:undefined,client_payment_id:undefined});setChoosingOrder(false);}}>{c.business_name} · Registrar saldo a favor sin pedido</button>)}</div>{chosenOrder&&<div className="mt-4 space-y-2"><p className="text-sm font-semibold">Cobros registrados de {chosenOrder.legacy_code}</p>{chosenOrder.client_payments?.filter(p=>!p.cash_transaction_id&&!p.reversed_at&&p.status==='Aprobado'&&p.currency===account?.currency).map(p=><button key={p.id} type="button" className="block w-full rounded-lg border p-2 text-left text-xs" onClick={()=>{change({client_payment_id:p.id,...(!value.amount?{amount:String(p.amount)}:{})});setChoosingOrder(false);}}>Vincular cobro existente: {p.currency} {Number(p.amount).toLocaleString('es-AR')}</button>)}</div>}</>;
 return <div ref={dialog} tabIndex={-1} className={inline?'rounded-xl border border-blue-200 bg-white shadow-sm':'fixed inset-0 z-[100] flex items-center justify-center bg-black/40 p-3'} role={inline?'region':'dialog'} aria-modal={inline?undefined:true} aria-label={inline?'Carga rápida de movimientos':compact?'Nuevo movimiento':mode==='link'?'Vincular movimiento':operationLabels[value.operation_type]}>
  <div className={inline?'p-3':'max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white p-5 shadow-xl'}>
   {inline?<h2 className="mb-2 text-sm font-semibold">Carga rápida</h2>:<div className="mb-4 flex items-center justify-between gap-3"><h2 className="text-lg font-semibold">{compact?'Nuevo movimiento':mode==='link'?'Vincular movimiento':operationLabels[value.operation_type]}</h2><button type="button" disabled={busy} onClick={onClose} className="rounded-lg px-3 py-2 text-sm">Cerrar</button></div>}
   {savedNotice&&<p role="status" className="mb-2 text-xs text-emerald-700">{savedNotice}</p>}
   {reference&&<RegisteredApplications reference={reference}/>}
   {!compact&&<OperationHelp kind={value.operation_type}/>}
   {compact&&!inline&&<p className="mb-4 text-sm text-slate-500">Buscá un movimiento común y su clasificación se completa automáticamente.</p>}
   {compact&&!transactionId&&mode==='save'&&<div className="mb-3 flex flex-wrap items-center gap-2 rounded-lg bg-blue-50 p-3"><button type="button" disabled={busy||loading} onClick={openFund} className="rounded-lg border border-blue-300 bg-white px-3 py-2 text-sm font-semibold text-blue-800">Crear o rendir un fondo</button><p className="text-xs text-slate-600">Para entregar dinero a una persona y luego rendir gastos o devolver el sobrante. Sin pedido ni cliente.</p></div>}
   {preview && <p className="mb-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Vista local · {realDataPreview?'datos reales en consulta':'datos de ejemplo'}. Guardar solo registra una simulación en esta pantalla.</p>}
   {readOnly && <p className="mb-3 rounded-lg bg-blue-50 p-3 text-sm text-blue-900">Formulario integrado con datos reales. Podés revisar y completar los campos; guardar requiere activar la migración pendiente.</p>}
   {supplierApplication&&!blocked&&<p className="mb-3 rounded-lg bg-blue-50 p-3 text-sm text-blue-900">El egreso quedará clasificado como pago a proveedor y conservará su código, fecha, cuenta e importe.</p>}
   {mode==='save'&&supplierDraft&&!blocked&&<section className="mb-4 rounded-lg border border-blue-200 bg-blue-50 p-3"><p className="text-sm">Podés aplicar este pago a documentos de un proveedor conservando su código e importe.</p><button type="button" disabled={busy||loading} className="mt-2 rounded-lg bg-blue-600 px-3 py-2 text-sm text-white" onClick={()=>{setValue(supplierDraft);setSupplierApplication(true);setError('');}}>Vincular a proveedor y comprobantes</button></section>}
   {error && <div role="alert" className="mb-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}{loadFailed&&<button type="button" disabled={loading} onClick={()=>setLoadAttempt(n=>n+1)} className="ml-3 rounded-lg border border-red-200 px-3 py-1.5 font-semibold disabled:opacity-50">Reintentar carga</button>}</div>}
   {loading?<p className="py-6 text-sm">Cargando datos actuales…</p>:blocked?<div className="space-y-3"><p className="text-sm">{blocked}</p>{!blocked.includes('anulada')&&!blocked.includes('no está disponible') && <a className="text-sm text-brand-700 underline" href={blocked.includes('Rendiciones')?'/admin/rendiciones':blocked.includes('vendedores')?'/vendedores/caja':'/admin/finanzas/planificacion'}>Abrir módulo de origen</a>}</div>:Boolean(reference?.supplierPayment?.opening.length)?<div className="space-y-2">
     <p className="text-sm">Para cambiar la aplicación al saldo inicial, abrí Herramientas y ajustes → Aplicar pagos y créditos a apertura.</p>
     <a className="text-sm text-brand-700 underline" href="/admin/finanzas?tab=cc">Abrir CC Proveedores</a>
   </div>:helpers && options?<form data-shortcut-submit onSubmit={submit}><fieldset disabled={busy} className={inline?'grid gap-3 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]':'space-y-4'}>
    {compact&&<GuidedClassificationPicker compact dense={inline} disabled={busy} label="Clasificación" value={value.financial_concept_id||''} concepts={options.concepts.filter(c=>c.movement_type!=='Mov. Financiero'&&c.category!=='Movimiento de cuentas')} onChange={id=>{if(!id){change({financial_concept_id:undefined,refund_order_id:undefined});return;}const c=options.concepts.find(x=>x.id===id);if(c){if(!transactionId&&mode==='save'&&guidedOptions([c])[0]?.group==='Fondos a rendir'){openFund();return;}setError('');setChosenOrder(null);setChosenClient(null);setValue(v=>selectCommonMovement(v,c,helpers.suppliers,helpers.employees));}}}/>}
    <div className={inline?'grid min-w-0 items-start gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)_minmax(0,1fr)_auto]':'grid gap-3 sm:grid-cols-2'}>
     <label className="text-xs font-semibold">Fecha<ErpDateInput className={fieldClass} type="date" required disabled={mode==='link'} value={value.effective_date} onChange={e=>change({effective_date:e.target.value})}/></label>
     <AccountPicker label={isTransfer?'Cuenta origen':inline?'Caja':'Cuenta'} accounts={helpers.financialAccounts.filter(a=>a.is_active&&!a.is_custody)} value={value.account_id} disabled={mode==='link'||busy} onChange={id=>change({account_id:id,allocations:[],client_payment_id:undefined})}/>
     {isTransfer&&<AccountPicker label="Cuenta destino" accounts={helpers.financialAccounts.filter(a=>a.is_active&&!a.is_custody&&a.id!==value.account_id&&a.currency===account?.currency)} value={value.destination_account_id||''} disabled={busy} onChange={id=>change({destination_account_id:id})}/>}
     {!compact&&value.operation_type==='general' && <label className="text-xs font-semibold">Dirección<AdaptiveSelect searchLabel="Dirección" className={fieldClass} disabled={mode==='link'||isRefund} value={value.direction} onChange={e=>change({direction:e.target.value as OperationInput['direction']})}><option value="ingreso">Ingreso</option><option value="egreso">Egreso</option></AdaptiveSelect></label>}
     <label className="text-xs font-semibold">Importe {account?.currency}<input aria-label="Importe" className={fieldClass} type="number" required min="0.01" step="0.01" disabled={mode==='link'} value={value.amount} onChange={e=>change({amount:e.target.value})}/></label>
     {inline&&<button disabled={busy||readOnly||!value.financial_concept_id} className="mt-4 h-10 rounded-lg bg-brand-600 px-4 text-sm font-semibold text-white disabled:opacity-50">{busy?'Guardando…':'Registrar'}</button>}
    </div>
    {inline&&<details key={value.operation_type+Boolean(value.supplier_id)} open={!!value.financial_concept_id&&(!['general','supplier_payment'].includes(value.operation_type)||(value.operation_type==='supplier_payment'&&!value.supplier_id))} className="min-w-0 lg:col-span-2"><summary className="cursor-pointer text-xs text-slate-600">Comprobante, observaciones y aplicación</summary><div className="mt-3 space-y-3">{additionalFields}</div></details>}
    {isRefund&&<RefundOrderPicker order={value.refund_order_id?refundOrder:null} disabled={busy} search={searchRefundOrders} onChange={order=>{setRefundOrder(order);change({refund_order_id:order?.id});}}/>}
    {!inline&&additionalFields}
    {compact&&onMoreOperations&&<button type="button" disabled={busy} onClick={onMoreOperations} className="text-left text-xs text-blue-700 underline lg:col-span-2">Ver otros tipos de operación</button>}
    {!inline&&<div className="flex justify-end gap-2"><button type="button" disabled={busy} onClick={onClose} className="rounded-lg border px-4 py-2 text-sm">Cerrar</button><button disabled={busy || readOnly} className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{readOnly?'Guardado pendiente de migración':busy?'Guardando…':compact?'Registrar movimiento':mode==='link'?'Confirmar vinculación':value.operation_type==='customer_collection'?'Registrar cobro':value.operation_type==='internal_transfer'?'Registrar transferencia':value.operation_type==='operating_expense'?'Registrar gasto':value.operation_type==='general'?'Guardar movimiento':'Registrar pago'}</button></div>}
   </fieldset></form>:null}
  </div>
  {missingVoucher&&<MissingVoucherModal files={files} onFilesChange={setFiles} busy={busy} error={error} onClose={()=>setMissingVoucher(false)} onSave={without=>{void submit(undefined,without);}}/>}
  {choosingOrder&&<SelectionModal title="Seleccionar pedido o cliente" onClose={()=>setChoosingOrder(false)}>{orderSelection}</SelectionModal>}
  {managingPeople&&<PeopleManager payrollOnly={value.operation_type==='payroll_payment'} onClose={()=>setManagingPeople(false)} onChanged={()=>{void refreshPeople();}}/>}
  {fundDraft&&<SpecialOperationEditor kind="custody_fund" initialFundDraft={fundDraft} requestOverride={requestOverride} preview={preview} readOnly={readOnly} onClose={()=>setFundDraft(null)} onSaved={()=>{setFundDraft(null);if(inline){change({amount:'',notes:''});setSavedNotice('Operación del fondo registrada.');}else onClose();onSaved();}}/>}
 </div>;
}
