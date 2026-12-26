import type { ExchangeReview, ExchangeStatus, LinkedExchangeContext, PureReturnImpact } from './exchanges';
import type { Advertising } from './advertising';

// Monetary calculations use cents. Every displayed total is the sum of its daily rows.
export const expenseCategories = ['Insumo de Producto','Insumo GLP','Publicidad','Publicidad (Fee)','IVA + IIBB','Costo Financiera','Alquileres','Sueldos','Honorarios','Servicio de Flete','Costos MercadoPago','Gastos Operativos','Vehículos','Eventuales','Gasto Peajes','Otros Ingresos y Egresos','Pérdida Extraordinaria','IIGG','Impuestos'] as const;
export type ExpenseCategory = typeof expenseCategories[number];
const tiktokCategory = 'Publicidad TikTok';
export type Provision = {amount:number;status:'estimated'|'confirmed';note:string};
export type Provisions = Partial<Record<ExpenseCategory,Provision>>;
export function provisionFieldErrors(value:unknown):Partial<Record<keyof Provision,string>> {
 const v=(value&&typeof value==='object'?value:{}) as Provision,errors:Partial<Record<keyof Provision,string>>={};
 if(typeof v.amount!=='number'||!Number.isFinite(v.amount))errors.amount='Completá el importe mensual.';
 else if(v.amount<0||v.amount>1e12||Math.abs(v.amount*100-Math.round(v.amount*100))>0.01)errors.amount='Ingresá un importe entre 0 y 1.000.000.000.000, con hasta dos decimales.';
 if(!['estimated','confirmed'].includes(v.status))errors.status='Elegí Estimado o Confirmado.';
 if(typeof v.note!=='string'||!v.note.trim())errors.note='Completá el fundamento de esta precarga.';
 else if(v.note.length>500)errors.note='El fundamento admite hasta 500 caracteres.';
 return errors;
}
export type PayrollCosts = Partial<Record<'Sueldos'|'Eventuales',number>>;
export type Movement = {payrollMonth?:string;unmatchedPayroll?:boolean;id:string;day:string;code:string;concept:string;category:string;type:string;amount:number;personal:number;currency:string;businessUnit:string;reversed:boolean};
export type ExcludedMovement = Pick<Movement, 'id' | 'day' | 'code' | 'concept' | 'category' | 'amount'> & { reason: string };
export type Sale = {id:string;code:string;day:string;sales:number;freightCharged:number;surchargesCharged:number;cost:number|null;knownCost:number;exchange:boolean;status:string;lines?:{name:string;quantity:number;discount?:boolean}[]};
export function localToday(now=new Date()) {return new Intl.DateTimeFormat('en-CA',{timeZone:'America/Argentina/Buenos_Aires',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);}
export function localYesterday(now = new Date()) {
 const day = new Date(localToday(now) + 'T00:00:00Z');
 day.setUTCDate(day.getUTCDate() - 1);
 return day.toISOString().slice(0, 10);
}
export function displayDate(day:string) {return day.split('-').reverse().join('/');}
export function period(month:string,latestDay=localYesterday(),until?:string) {
 if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)||month<'2020-01'||month>latestDay.slice(0,7))throw new Error('Elegí un mes entre 01/2020 y '+latestDay.slice(5,7)+'/'+latestDay.slice(0,4)+'.');
 const [year,m]=month.split('-').map(Number),length=new Date(Date.UTC(year,m,0)).getUTCDate();
 const start=month+'-01',end=month+'-'+String(length).padStart(2,'0'),maximum=end<latestDay?end:latestDay;
 if(until!==undefined&&(!/^\d{4}-\d{2}-\d{2}$/.test(until)||until<start||until>maximum))throw new Error('La fecha de corte debe pertenecer al mes seleccionado y no superar '+displayDate(maximum)+'.');
 const cutoff=until??maximum;
 const days=Array.from({length:Number(cutoff.slice(-2))},(_,i)=>month+'-'+String(i+1).padStart(2,'0'));
 return {month,start,end,cutoff,length,days};
}
export function monthWorkingCandidates(month:string) {
 if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))throw new Error('Mes inválido.');
 const [year,m]=month.split('-').map(Number),length=new Date(Date.UTC(year,m,0)).getUTCDate();
 const out:string[]=[];
 for(let i=1;i<=length;i++){
  const day=month+'-'+String(i).padStart(2,'0');
  if(new Date(day+'T00:00:00Z').getUTCDay()!==0)out.push(day);
 }
 return out;
}
export function validateHolidays(value:unknown,month:string):string[] {
 if(value===undefined||value===null)return [];
 if(!Array.isArray(value))throw new Error('Lista de feriados inválida.');
 const candidates=monthWorkingCandidates(month);
 const valid=new Set(candidates);
 const unique=new Set<string>();
 for(const item of value){
  if(typeof item!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(item))throw new Error('Feriado inválido.');
  if(!valid.has(item)){
   const parsed=new Date(item+'T00:00:00Z');
   if(item.startsWith(month+'-')&&!Number.isNaN(parsed.getTime())&&parsed.toISOString().slice(0,10)===item&&parsed.getUTCDay()===0){
    throw new Error('Los domingos ya valen 0 y no deben cargarse como feriado.');
   }
   throw new Error('Los feriados deben pertenecer al mes seleccionado.');
  }
  unique.add(item);
 }
 const out=[...unique].sort();
 if(out.length>=candidates.length)throw new Error('Debe quedar al menos un día hábil en el mes.');
 return out;
}
export function validateProvisions(value:unknown):Provisions {
 if(!value||typeof value!=='object'||Array.isArray(value))throw new Error('Precarga inválida.');
 const out:Provisions={};
 for(const [key,p] of Object.entries(value)) {
  if(!(expenseCategories as readonly string[]).includes(key)||!p||typeof p!=='object'||Array.isArray(p))throw new Error('Rubro de precarga inválido.');
  const v=p as Provision;
  const errors=Object.values(provisionFieldErrors(v));if(errors.length)throw new Error(key+': '+errors.join(' '));
  out[key as ExpenseCategory]={amount:v.amount,status:v.status,note:v.note.trim()};
 }
 return out;
}
const cents=(x:number)=>{if(!Number.isFinite(x))throw new Error('Importe inválido en la fuente.');return Math.round(x*100);};
const excluded=new Set(['Recaudación','Cobranza','cobro_pedido','devolucion_reembolso','Proveedores','Proveedores (Deuda)','Movimiento de cuentas','Fondos a rendir','Extracciones','Socios','1.Inicial Caja','Compra de dólares','Cambio de moneda','Ajustes de saldo','Compra de maquinaria','Compra de rodado','Compra de muebles y equipos','Deuda Bancaria','Deuda bancaria']);
export const SCRAP_RECOVERY_CATEGORY = 'Otros ingresos / recupero de scrap';
export type CurrencyExchangeResult = { id: string; day: string; code: string; concept: string; amountArs: number; category?: string };
export type ScrapRecoveryIncome = { id: string; day: string; reference: string; supplierName: string; amount: number; currency: string; note: string };

export type ResolvedExchangeAccounting = {
 effectiveStatus: ExchangeStatus;
 derivedFromPostventa: boolean;
 restoredCost: number;
 recoverySource: string | null;
 recoveryNote: string;
 needsReview: boolean;
 pendingReason: string;
};

export function resolveExchangeAccounting(
 review: ExchangeReview | null,
 context: LinkedExchangeContext | null,
): ResolvedExchangeAccounting {
 const round2 = (v: number) => Math.max(0, Math.round(v * 100) / 100);
 if (review) {
  const s = review.status;
  if (s === 'restocked') {
   const amt = review.restored_cost != null ? round2(review.restored_cost) : (context?.returnedCostComplete ? round2(context.returnedCost) : 0);
   return {
    effectiveStatus: s,
    derivedFromPostventa: false,
    restoredCost: amt,
    recoverySource: amt > 0 ? 'Reingreso a stock (revisado)' : null,
    recoveryNote: review.note || 'Producto devuelto en buen estado · reingresado a stock',
    needsReview: false,
    pendingReason: '',
   };
  }
  if (s === 'own_reusable') {
   const amt = review.restored_cost != null ? round2(review.restored_cost) : (context?.returnedCostComplete ? round2(context.returnedCost) : 0);
   return {
    effectiveStatus: s,
    derivedFromPostventa: false,
    restoredCost: amt,
    recoverySource: amt > 0 ? 'Fabricación propia recuperable' : null,
    recoveryNote: review.note || 'Unidad propia recuperable · costo restituido',
    needsReview: false,
    pendingReason: '',
   };
  }
  if (s === 'own_repairable') {
   const amt = review.restored_cost != null ? round2(review.restored_cost) : 0;
   return {
    effectiveStatus: s,
    derivedFromPostventa: false,
    restoredCost: amt,
    recoverySource: amt > 0 ? 'Fabricación propia para reparar (recupero parcial)' : null,
    recoveryNote: review.note || 'Unidad propia para reparar / outlet',
    needsReview: false,
    pendingReason: '',
   };
  }
  if (s === 'supplier_recognized') {
   const amt = review.recognized_amount != null ? round2(review.recognized_amount) : 0;
   return {
    effectiveStatus: s,
    derivedFromPostventa: false,
    restoredCost: amt,
    recoverySource: amt > 0 ? `Reconocimiento proveedor (${review.supplier})` : null,
    recoveryNote: review.note || `Reconocido por ${review.supplier}`,
    needsReview: false,
    pendingReason: '',
   };
  }
  if (s === 'supplier_partial') {
   const amt = review.recognized_amount != null ? round2(review.recognized_amount) : 0;
   return {
    effectiveStatus: s,
    derivedFromPostventa: false,
    restoredCost: amt,
    recoverySource: amt > 0 ? `Reconocimiento parcial (${review.supplier})` : null,
    recoveryNote: review.note || `Reconocimiento parcial de ${review.supplier}`,
    needsReview: review.recognized_amount == null,
    pendingReason: 'Falta cargar el importe reconocido parcialmente por el proveedor.',
   };
  }
  if (s === 'carrier_charged') {
   const amt = review.recognized_amount != null ? round2(review.recognized_amount) : 0;
   const carrierLabel = review.supplier ? ` (${review.supplier})` : '';
   return {
    effectiveStatus: s,
    derivedFromPostventa: false,
    restoredCost: amt,
    recoverySource: amt > 0 ? `Recupero imputado a fletero${carrierLabel}` : null,
    recoveryNote: review.note || `Daño en transporte imputado al fletero${carrierLabel}`,
    needsReview: review.recognized_amount == null,
    pendingReason: 'Falta confirmar el importe imputado al fletero por daño en transporte.',
   };
  }
  if (s === 'other_reviewed') {
   const amt = review.restored_cost != null ? round2(review.restored_cost) : 0;
   return {
    effectiveStatus: s,
    derivedFromPostventa: false,
    restoredCost: amt,
    recoverySource: amt > 0 ? 'Recupero / costo restituido revisado' : null,
    recoveryNote: review.note || 'Caso revisado',
    needsReview: false,
    pendingReason: '',
   };
  }
  if (s === 'supplier_rejected' || s === 'own_unusable') {
   return {
    effectiveStatus: s,
    derivedFromPostventa: false,
    restoredCost: 0,
    recoverySource: null,
    recoveryNote: review.note || '',
    needsReview: false,
    pendingReason: '',
   };
  }
  return {
   effectiveStatus: s,
   derivedFromPostventa: false,
   restoredCost: 0,
   recoverySource: null,
   recoveryNote: review.note || '',
   needsReview: true,
   pendingReason: s === 'supplier_requested'
    ? `Reclamado al proveedor (${review.supplier}), pendiente de confirmación o nota de crédito. El costo identificado ya está incluido en el CMV.`
    : 'Cambio pendiente de revisión. El costo identificado ya está incluido en el CMV.',
  };
 }

 if (context && context.returnedItems.length > 0) {
  const claimTag = context.claimCode ? `Postventa ${context.claimCode}` : 'Postventa';
  const damagedItems = context.returnedItems.filter(i => i.restockAction === 'descarte_defectuoso');
  const restockableCost = round2(context.restockableReturnedCost);
  if (damagedItems.length === 0) {
   return {
    effectiveStatus: 'restocked',
    derivedFromPostventa: true,
    restoredCost: restockableCost,
    recoverySource: restockableCost > 0 ? `Reingreso a stock (${claimTag})` : null,
    recoveryNote: `Mercadería devuelta en buen estado · ${claimTag}`,
    needsReview: !context.returnedCostComplete,
    pendingReason: context.returnedCostComplete
     ? ''
     : `Reingresado a stock (${claimTag}), pero falta valuar el costo de al menos un producto devuelto.`,
   };
  }
  const primary = damagedItems[0];
  if (primary.faultResponsibility === 'fabrica') {
   if (primary.factoryDisposition === 'inutilizable') {
    return {
     effectiveStatus: 'own_unusable',
     derivedFromPostventa: true,
     restoredCost: restockableCost,
     recoverySource: restockableCost > 0 ? `Reingreso parcial a stock (${claimTag})` : null,
     recoveryNote: `Fabricación propia inutilizable · pérdida en CMV (${claimTag})`,
     needsReview: restockableCost > 0 && !context.returnedCostComplete,
     pendingReason: 'Falta valuar el costo de los ítems reingresados a stock.',
    };
   }
   if (primary.factoryDisposition === 'recuperable') {
    const totalRecoverable = round2(context.returnedCost);
    return {
     effectiveStatus: 'own_reusable',
     derivedFromPostventa: true,
     restoredCost: totalRecoverable,
     recoverySource: totalRecoverable > 0 ? `Fábrica propia recuperable (${claimTag})` : null,
     recoveryNote: `Unidad propia recuperable · costo restituido (${claimTag})`,
     needsReview: !context.returnedCostComplete,
     pendingReason: context.returnedCostComplete ? '' : `Fábrica propia recuperable (${claimTag}), falta valuar el costo del producto devuelto.`,
    };
   }
   return {
    effectiveStatus: 'own_repairable',
    derivedFromPostventa: true,
    restoredCost: restockableCost,
    recoverySource: restockableCost > 0 ? `Reingreso parcial a stock (${claimTag})` : null,
    recoveryNote: `Fábrica propia para reparar · definir recupero (${claimTag})`,
    needsReview: true,
    pendingReason: `Fábrica propia para reparar (${claimTag}). Definí el costo recuperable en la revisión del cambio.`,
   };
  }
  if (primary.faultResponsibility === 'proveedor') {
   const supplierHint = primary.responsibleName || context.suggestedSupplier;
   const ticketTag = context.warrantyTicketCode ? ` · ${context.warrantyTicketCode}` : '';
   if (context.warrantyStatus === 'cerrado_recuperado') {
    const recoveredFromTicket =
     context.warrantyRecoveredAmount != null && context.warrantyRecoveredAmount > 0
      ? round2(context.warrantyRecoveredAmount)
      : context.returnedCostComplete
       ? round2(context.returnedCost - restockableCost)
       : 0;
    const totalRecovered = round2(restockableCost + recoveredFromTicket);
    return {
     effectiveStatus: 'supplier_recognized',
     derivedFromPostventa: true,
     restoredCost: totalRecovered,
     recoverySource: totalRecovered > 0 ? `Reconocido por proveedor${supplierHint ? ` (${supplierHint})` : ''}${ticketTag}` : null,
     recoveryNote: `Ticket proveedor cerrado con recupero${ticketTag} (${claimTag})`,
     needsReview: totalRecovered <= 0,
     pendingReason: totalRecovered > 0 ? '' : `Ticket proveedor cerrado${ticketTag} sin monto recuperado definido.`,
    };
   }
   if (context.warrantyStatus === 'rechazado' || context.warrantyStatus === 'cerrado_rechazado' || context.warrantyStatus === 'rechazado_por_proveedor') {
    return {
     effectiveStatus: 'supplier_rejected',
     derivedFromPostventa: true,
     restoredCost: restockableCost,
     recoverySource: restockableCost > 0 ? `Reingreso parcial a stock (${claimTag})` : null,
     recoveryNote: `Garantía rechazada por proveedor${supplierHint ? ` (${supplierHint})` : ''}${ticketTag} · pérdida en CMV`,
     needsReview: false,
     pendingReason: '',
    };
   }
   return {
    effectiveStatus: 'supplier_requested',
    derivedFromPostventa: true,
    restoredCost: restockableCost,
    recoverySource: restockableCost > 0 ? `Reingreso parcial a stock (${claimTag})` : null,
    recoveryNote: `Garantía a proveedor${supplierHint ? ` (${supplierHint})` : ''}${ticketTag} · pendiente de reconocimiento`,
    needsReview: true,
    pendingReason: `Cambio por falla de proveedor${supplierHint ? ` (${supplierHint})` : ''}${ticketTag} (${claimTag}), pendiente de reconocimiento. El costo identificado ya está incluido en el CMV.`,
   };
  }
  if (primary.faultResponsibility === 'fletero') {
   const carrierHint = primary.responsibleName;
   return {
    effectiveStatus: 'carrier_charged',
    derivedFromPostventa: true,
    restoredCost: restockableCost,
    recoverySource: restockableCost > 0 ? `Reingreso parcial a stock (${claimTag})` : null,
    recoveryNote: `Daño en transporte imputable a fletero${carrierHint ? ` (${carrierHint})` : ''}`,
    needsReview: true,
    pendingReason: `Daño en transporte imputable a fletero${carrierHint ? ` (${carrierHint})` : ''} (${claimTag}). Confirmá el importe a descontar en la revisión del cambio.`,
   };
  }
  return {
   effectiveStatus: 'other_reviewed',
   derivedFromPostventa: true,
   restoredCost: restockableCost,
   recoverySource: restockableCost > 0 ? `Reingreso parcial a stock (${claimTag})` : null,
   recoveryNote: `Pérdida asumida por Zono (${claimTag})`,
   needsReview: false,
   pendingReason: '',
  };
 }

 return {
  effectiveStatus: 'pending',
  derivedFromPostventa: false,
  restoredCost: 0,
  recoverySource: null,
  recoveryNote: '',
  needsReview: true,
  pendingReason: 'Cambio pendiente de revisión. El costo identificado ya está incluido en el CMV.',
 };
}

export function buildReport(month:string,sales:Sale[],movements:Movement[],provisions:Provisions,latestDay=localYesterday(),until?:string,reviews:ReadonlyMap<string,ExchangeReview>=new Map(),advertising?:Advertising,exchangeResults:CurrencyExchangeResult[]=[],payroll:PayrollCosts={},exchangeContexts:ReadonlyMap<string,LinkedExchangeContext>=new Map(),pureReturns:PureReturnImpact[]=[],scrapRecoveries:ScrapRecoveryIncome[]=[],holidays:readonly string[]=[]) {
 const fromPayroll=(category:string)=>Object.hasOwn(payroll,category);
 const monthlyCosts={...provisions};
 for(const [category,amount] of Object.entries(payroll)){
  if(!['Sueldos','Eventuales'].includes(category)||!Number.isSafeInteger(amount)||amount<0)throw Error('Costo de personal inválido.');
  monthlyCosts[category as ExpenseCategory]={amount:amount/100,status:'confirmed',note:'Liquidación confirmada · incluye cargas y provisiones registradas. Pagos vinculados excluidos.'};
 }
 const p=period(month,latestDay,until),daily=new Map(p.days.map(day=>[day,{day,revenue:0,cardSurcharges:0,cmv:0,expenses:0,otherIncome:0,missingCosts:0}]));
 const entries:{day:string;kind:string;category:string;amount:number;reference:string;source:string;note:string}[]=[];
 const issues:{reference:string;reason:string}[]=[],excludedMovements:ExcludedMovement[]=[];
 const exchanges:{id:string;code:string;day:string;cost:number;costIncomplete:boolean;products:{name:string;quantity:number}[];review:ExchangeReview|null;effectiveStatus:ExchangeStatus;derivedFromPostventa:boolean;restoredCost:number;netCmvImpact:number;revenueImpact:number;needsReview:boolean;context:LinkedExchangeContext|null}[]=[];
 const returns:{id:string;day:string;claimCode:string;originalOrderCode:string;customerName:string;type:string;revenueImpact:number;restoredCost:number;netImpact:number;returnedCostComplete:boolean;returnedItems:PureReturnImpact['returnedItems'];note:string}[]=[];
 for(const s of sales){const d=daily.get(s.day);if(!d)continue;
  if(s.exchange){
   const review=reviews.get(s.id)??null;
   const context=exchangeContexts.get(s.id)??null;
   const accounting=resolveExchangeAccounting(review,context);
   const cost=cents(s.cost??s.knownCost);
   const restored=cents(accounting.restoredCost);
   const revenueDelta=context&&Number.isFinite(context.differenceAmount)&&context.differenceAmount!==0?cents(context.differenceAmount):0;
   d.cmv+=cost-restored;
   if(revenueDelta!==0){
    d.revenue+=revenueDelta;
    entries.push({
     day:s.day,
     kind:'income',
     category:'Ajuste de ventas por cambio',
     amount:revenueDelta/100,
     reference:s.code,
     source:context?.claimCode?`Postventa ${context.claimCode}`:'Cambio vinculado',
     note:revenueDelta>0?'Diferencia cobrada por cambio de producto':'Saldo a favor / reintegro por cambio de producto',
    });
   }
   if(s.cost===null){d.missingCosts++;issues.push({reference:s.code,reason:'Falta completar el costo de reposición del cambio.'});}
   if(accounting.needsReview)issues.push({reference:s.code,reason:accounting.pendingReason||'Cambio pendiente de revisión. El costo identificado ya está incluido en el CMV.'});
   exchanges.push({
    id:s.id,
    code:s.code,
    day:s.day,
    cost:cost/100,
    costIncomplete:s.cost===null,
    products:(s.lines??[]).filter(line=>!line.discount).map(({name,quantity})=>({name,quantity})),
    review,
    effectiveStatus:accounting.effectiveStatus,
    derivedFromPostventa:accounting.derivedFromPostventa,
    restoredCost:restored/100,
    netCmvImpact:(cost-restored)/100,
    revenueImpact:revenueDelta/100,
    needsReview:accounting.needsReview,
    context,
   });
   entries.push({day:s.day,kind:'cost',category:'CMV identificado',amount:cost/100,reference:s.code,source:'Reposición por cambio',note:s.cost===null?'Costo parcial de reposición':'Costo de reposición estimado'});
   if(restored>0){
    entries.push({
     day:s.day,
     kind:'cost',
     category:'Costo restituido por cambio',
     amount:-restored/100,
     reference:s.code,
     source:accounting.recoverySource||'Restitución de costo por cambio',
     note:accounting.recoveryNote||'Costo del producto devuelto / recupero descontado del CMV',
    });
   }
   continue;
  }
  const cardSurcharges=cents(s.surchargesCharged);
  const revenue=cents(s.sales)+cents(s.freightCharged)+cardSurcharges;
  d.revenue+=revenue;
  d.cardSurcharges+=cardSurcharges;
  entries.push({day:s.day,kind:'income',category:'Ventas entregadas',amount:revenue/100,reference:s.code,source:'Pedido entregado',note:'Productos netos + flete cobrado + recargos'});
  if(s.cost===null){d.missingCosts++;issues.push({reference:s.code,reason:'CMV incompleto. El resultado final no se calcula; no se asume costo cero.'});}
  const cost=cents(s.cost??s.knownCost);d.cmv+=cost;entries.push({day:s.day,kind:'cost',category:'CMV identificado',amount:cost/100,reference:s.code,source:'Motor de costos (estimación actual)',note:s.status});
 }
 for(const ret of pureReturns){
  const d=daily.get(ret.day);
  if(!d)continue;
  const revAmount=ret.differenceAmount!==0?ret.differenceAmount:(ret.refundAmount>0?-ret.refundAmount:0);
  const revDelta=cents(revAmount);
  const restored=cents(Math.max(0,ret.restoredCost));
  if(revDelta!==0){
   d.revenue+=revDelta;
   entries.push({
    day:ret.day,
    kind:'income',
    category:'Ajuste de ventas por devolución',
    amount:revDelta/100,
    reference:ret.claimCode||ret.originalOrderCode||ret.id.slice(0,8),
    source:ret.type==='bonificacion'?'Bonificación Postventa':'Devolución Postventa',
    note:ret.note||(ret.originalOrderCode?`Pedido ${ret.originalOrderCode}`:'Devolución / nota de crédito'),
   });
  }
  if(restored>0){
   d.cmv-=restored;
   entries.push({
    day:ret.day,
    kind:'cost',
    category:'Costo restituido por devolución',
    amount:-restored/100,
    reference:ret.claimCode||ret.originalOrderCode||ret.id.slice(0,8),
    source:'Reingreso a stock (devolución)',
    note:ret.note||'Mercadería devuelta en buen estado reingresada a stock',
   });
  }
  if(!ret.returnedCostComplete&&ret.returnedItems.some(i=>i.restockAction==='reingreso_stock')){
   issues.push({reference:ret.claimCode||ret.originalOrderCode||ret.id.slice(0,8),reason:'Devolución con reingreso a stock sin costo completo del producto devuelto.'});
  }
  returns.push({
   id:ret.id,
   day:ret.day,
   claimCode:ret.claimCode,
   originalOrderCode:ret.originalOrderCode,
   customerName:ret.customerName,
   type:ret.type,
   revenueImpact:revDelta/100,
   restoredCost:restored/100,
   netImpact:(revDelta+restored)/100,
   returnedCostComplete:ret.returnedCostComplete,
   returnedItems:ret.returnedItems,
   note:ret.note,
  });
 }
 const excludedExpenseByProvision:Record<string,number>={};
 const metaCategory=(category:string)=>!!advertising&&(category==='Publicidad'||category==='Publicidad (Fee)');
 if(advertising?.issue)issues.push({reference:'Publicidad Meta',reason:advertising.issue});
 for(const row of advertising?.days??[]){
  const day=daily.get(row.day);
  if(!day||row.usd===0)continue;
  for(const [category,value,estimated] of [['Publicidad',row.spendArs,row.closingEstimate?.spendArs],['Publicidad (Fee)',row.feeArs,row.closingEstimate?.feeArs]] as const){
   if(value===null)continue;
   day.expenses+=cents(value);
   entries.push({day:row.day,kind:'expense',category,amount:(cents(value)-cents(estimated??0))/100,reference:advertising!.account,
    source:'Consumo diario de Meta',note:category==='Publicidad'?'Costo de los fondos consumidos':'Fee imputado al saldo consumido'});
   if(estimated!==undefined)entries.push({day:row.day,kind:'expense',category,amount:estimated,reference:advertising!.account,
    source:'Estimación de cierre de Meta',note:'Consumo confirmado en Meta. Valuación al costo promedio y fee de noviembre.'});
  }
 }
 for(const acc of advertising?.arsAccounts??[]){
  if(acc.issue)issues.push({reference:`Publicidad Meta (${acc.account})`,reason:acc.issue});
  const feeRate=acc.feeRate??0.05;
  for(const row of acc.days){
   const day=daily.get(row.day);
   if(!day||row.spendArs===0)continue;
   const feeArs=row.feeArs??Math.round(row.spendArs*feeRate*100)/100;
   day.expenses+=cents(row.spendArs);
   entries.push({day:row.day,kind:'expense',category:'Publicidad',amount:row.spendArs,reference:acc.account,
    source:'Consumo diario de Meta',note:'Consumo directo en pesos (ARS)'});
   if(feeArs>0){
    day.expenses+=cents(feeArs);
    entries.push({day:row.day,kind:'expense',category:'Publicidad (Fee)',amount:feeArs,reference:acc.account,
     source:'Consumo diario de Meta',note:`Fee ${(feeRate*100).toLocaleString('es-AR')}% abonado en recarga ARS`});
   }
  }
 }
 const purchaseReferences = new Set(advertising?.purchaseReferences ?? []);
 for(const original of movements){
  // Hipergas is the GLP supplier. Only ordinary supplier payments are mapped;
  // explicit debt, transfers and custody categories retain their own treatment.
  const isHipergas=original.concept.trim().toLocaleLowerCase('es-AR')==='hipergas';
  const isAdvertisingFee=original.category==='Publicidad'&&/^publicidad\s*-\s*fee\b/i.test(original.concept.trim());
  const isMpInterest = /^(?:anulación:\s*)?mp - intereses ganados$/i.test(original.concept.trim());
  const category = isMpInterest && original.category === 'Inversiones' ? 'Intereses ganados'
   : isHipergas && original.category === 'Proveedores' ? 'Insumo GLP'
   : isAdvertisingFee ? 'Publicidad (Fee)' : original.category;
  const m = { ...original, category };
  const d=daily.get(m.day);if(!d)continue;
  const skip = (reason: string) => excludedMovements.push({
   id: m.id, day: m.day, code: m.code, concept: m.concept, category: m.category, amount: m.amount, reason,
  });
  if(m.reversed){skip('Anulación u original anulado');continue;}
  if(m.payrollMonth){
   const label=m.payrollMonth.slice(5)+'/'+m.payrollMonth.slice(0,4);
   if(m.unmatchedPayroll){
    issues.push({reference:m.code,reason:'Pago de personal sin vincular. Revisá la liquidación de '+label+'.'});
    skip('Pendiente de conciliación de sueldos · '+label);
   }else{
    excludedExpenseByProvision[m.category]=(excludedExpenseByProvision[m.category]||0)+cents(m.amount);
    skip('Pago aplicado a la liquidación de '+label);
   }
   continue;
  }
  if(purchaseReferences.has(m.code)||m.category==='Compra de USDT'||/^(?:Binance - Carga de saldo|Compra de USDT · Binance)$/i.test(m.concept.trim())){
   skip('Compra de USDT · fondos de Binance');continue;
  }
  const legacyMpInterest = isMpInterest && m.category === 'Intereses ganados' && m.businessUnit === 'Mov. Financiero';
  if(m.businessUnit&&m.businessUnit.toUpperCase()!=='ZONO'&&!legacyMpInterest){skip('Otra unidad de negocio');continue;}
  if(metaCategory(m.category) && (!advertising?.purchaseReferences || /\b(meta|facebook|facebk|merco|1-zono|2-zono|3-zono)\b/i.test(m.concept))){
   if(m.currency==='ARS'&&['ingreso','egreso'].includes(m.type)){
    const signed=(m.type==='egreso'?1:-1)*(cents(m.amount)-cents(m.personal));
    excludedExpenseByProvision[m.category]=(excludedExpenseByProvision[m.category]||0)+signed;
   }
   skip('Reemplazado por consumo de Meta y fee de recargas');continue;
  }
  if(excluded.has(m.category)){
   const skipReason=m.category==='devolucion_reembolso'
    ?'Reintegro postventa representado en ajuste de ventas por devolución/cambio'
    :'Movimiento patrimonial, pago de compra o cobro ya representado en ventas';
   skip(skipReason);continue;
  }
  if(m.currency!=='ARS'){issues.push({reference:m.code,reason:'Moneda distinta de ARS: requiere conversión documentada.'});continue;}
  if(!['ingreso','egreso'].includes(m.type)||!m.businessUnit){issues.push({reference:m.code,reason:'Falta confirmar tipo o unidad de negocio.'});continue;}
  if(m.personal<0||m.personal>m.amount)throw new Error('Asignación personal inválida.');
  const amount=cents(m.amount)-cents(m.personal);
  if (m.category === 'Intereses ganados') {
   if (m.type !== 'ingreso') {
    issues.push({reference:m.code,reason:'Intereses ganados: verificá el tipo de movimiento.'});
    skip('Intereses ganados con tipo de movimiento pendiente de revisión');
    continue;
   }
   d.otherIncome += amount;
   entries.push({day:m.day,kind:'other-income',category:m.category,amount:amount/100,reference:m.code,source:'Movimiento financiero (fecha de caja)',note:m.concept});
   continue;
  }
  if(m.category==='Inversiones'){
   if(m.type==='ingreso')issues.push({reference:m.code,reason:'Inversiones: distinguir rendimiento de devolución de capital antes de incluirlo.'});
   skip('Inversión pendiente de separar capital y rendimiento');
   continue;
  }
  if(!(expenseCategories as readonly string[]).includes(m.category)){issues.push({reference:m.code,reason:'Categoría sin correspondencia con el EERR: '+(m.category||'Sin clasificar')});continue;}
  const signed=m.type==='egreso'?amount:-amount;
  if(!fromPayroll(m.category)&&provisions[m.category as ExpenseCategory]){excludedExpenseByProvision[m.category]=(excludedExpenseByProvision[m.category]||0)+signed;skip('Reemplazado por precarga mensual de este rubro');continue;}
  d.expenses+=signed;entries.push({day:m.day,kind:'expense',category:m.category,amount:signed/100,reference:m.code,source:'Movimiento financiero (fecha de caja)',note:m.concept+(m.personal?' · parte personal excluida':'')});
 }
 for (const charge of advertising?.redot ?? []) {
  const category = charge.kind === 'redot_ads' ? tiktokCategory : 'Gastos Operativos';
  const day = daily.get(charge.day);
  if (!day) continue;
  if (charge.amountArs === null) {
   issues.push({reference:charge.reference,reason:'Cargo de Redot pendiente de valuar en pesos.'});
   continue;
  }
  if (charge.kind === 'service' && provisions['Gastos Operativos']) {
   excludedExpenseByProvision[category] = (excludedExpenseByProvision[category] || 0) + cents(charge.amountArs);
   excludedMovements.push({id:charge.reference,day:charge.day,code:charge.reference,concept:charge.detail,
    category,amount:charge.amountArs,reason:'Reemplazado por precarga mensual de Gastos Operativos'});
   continue;
  }
  day.expenses += cents(charge.amountArs);
  entries.push({day:charge.day,kind:'expense',category,amount:charge.amountArs,reference:charge.reference,
   source:'Consumo de Redot',note:charge.detail});
 }
 const fxDiffCategory = 'Diferencia de cambio / Resultado por tenencia';
 for (const fx of exchangeResults) {
  const d = daily.get(fx.day);
  if (!d || !Number.isFinite(fx.amountArs) || fx.amountArs === 0) continue;
  const amount = cents(Math.abs(fx.amountArs));
  if (!amount) continue;
  const category = fx.category || fxDiffCategory;
  if (fx.amountArs > 0) {
   d.otherIncome += amount;
   entries.push({day:fx.day,kind:'other-income',category,amount:amount/100,reference:fx.code,source:'Compra / Venta de Moneda Extranjera',note:fx.concept});
  } else {
   d.expenses += amount;
   entries.push({day:fx.day,kind:'expense',category,amount:amount/100,reference:fx.code,source:'Compra / Venta de Moneda Extranjera',note:fx.concept});
  }
 }
 for (const scrap of scrapRecoveries) {
  const d = daily.get(scrap.day);
  if (!d) continue;
  if (scrap.currency && scrap.currency !== 'ARS') {
   issues.push({reference:scrap.reference,reason:'Recupero de scrap en moneda distinta de ARS: requiere conversión documentada.'});
   continue;
  }
  if (!Number.isFinite(scrap.amount) || scrap.amount <= 0) continue;
  const amount = cents(scrap.amount);
  if (!amount) continue;
  d.otherIncome += amount;
  entries.push({
   day:scrap.day,
   kind:'other-income',
   category:SCRAP_RECOVERY_CATEGORY,
   amount:amount/100,
   reference:scrap.reference,
   source:scrap.supplierName ? `Nota de crédito proveedor · ${scrap.supplierName}` : 'Nota de crédito proveedor (recupero de scrap)',
   note:scrap.note || 'Compensación / recupero de scrap',
  });
 }
 const holidayList = validateHolidays(holidays, month);
 const holidaySet = new Set(holidayList);
 const workingDays = period(month, p.end).days.filter(day => new Date(day + 'T00:00:00Z').getUTCDay() !== 0 && !holidaySet.has(day));
 const workingDaysThroughCutoff = workingDays.filter(day => day <= p.cutoff);
 for(const [category,v] of Object.entries(monthlyCosts)){
  if(metaCategory(category))continue;
  const total = cents(v.amount);
  const base = Math.floor(total / workingDays.length);
  const remainder = total % workingDays.length;
  workingDaysThroughCutoff.forEach((day, index) => {
   const amount = base + (index < remainder ? 1 : 0);
   daily.get(day)!.expenses += amount;
   entries.push({day,kind:'expense',category,amount:amount/100,reference:(fromPayroll(category)?'Liquidación ':'Precarga ')+month.slice(5)+'/'+month.slice(0,4),source:fromPayroll(category)?'Sueldos devengados':v.status==='estimated'?'Precarga estimada':'Precarga confirmada',note:v.note});
  });
 }
 const days=[...daily.values()].map(d=>({day:d.day,revenue:d.revenue/100,cardSurcharges:d.cardSurcharges/100,cmv:d.cmv/100,expenses:d.expenses/100,otherIncome:d.otherIncome/100,missingCosts:d.missingCosts,result:d.missingCosts?null:(d.revenue+d.otherIncome-d.cmv-d.expenses)/100}));
 const sum=(key:'revenue'|'cmv'|'expenses'|'otherIncome')=>[...daily.values()].reduce((n,d)=>n+d[key],0);
 const missing=days.reduce((n,d)=>n+d.missingCosts,0),hasIssues=missing>0||issues.length>0;
 const identifiedBalance=(sum('revenue')+sum('otherIncome')-sum('cmv')-sum('expenses'))/100;
 const totals={revenue:sum('revenue')/100,cmv:sum('cmv')/100,expenses:sum('expenses')/100,otherIncome:sum('otherIncome')/100,result:hasIssues?null:identifiedBalance,identifiedBalance};
 const hasFxLoss = entries.some(e => e.kind === 'expense' && e.category === fxDiffCategory);
 const groups=[...expenseCategories,tiktokCategory,...(hasFxLoss?[fxDiffCategory]:[])].map(category=>({category,amount:entries.filter(e=>e.kind==='expense'&&e.category===category).reduce((n,e)=>n+cents(e.amount),0)/100,mode:fromPayroll(category)?'Liquidación de sueldos':category===fxDiffCategory?'Diferencia de cambio':category===tiktokCategory?'Consumo de Redot':metaCategory(category)?'Consumo de Meta':provisions[category as ExpenseCategory]?'Precarga (reemplaza movimientos)':'Movimientos de caja',replaced:(excludedExpenseByProvision[category]||0)/100}));
 const hasScrapRecovery = entries.some(e => e.kind === 'other-income' && e.category === SCRAP_RECOVERY_CATEGORY);
 return {period:p,calendar:{workingDaysTotal:workingDays.length,workingDaysThroughCutoff:workingDaysThroughCutoff.length,holidays:holidayList},totals,days,groups,entries,issues,excludedMovements,exchanges,returns,missingCosts:missing,status:hasIssues?'incomplete':'provisional',notices:[...(holidayList.length?['Feriados no trabajados excluidos del prorrateo y la proyección: '+holidayList.map(displayDate).join(', ')+'.']:[]),...(Object.keys(payroll).length?['La liquidación confirmada sustituye la precarga de '+Object.keys(payroll).join(' y ')+'. Se distribuye entre los días hábiles de lunes a sábado (sin feriados cargados) hasta el corte. Los pagos vinculados quedan excluidos de caja.']:[]),...(hasScrapRecovery?['Las notas de crédito de proveedores marcadas como recupero de scrap se imputan automáticamente en «Otros ingresos / recupero de scrap» por su importe neto sin IVA.']:[]),'Resultado gerencial provisional. Los gastos sin devengamiento ni precarga se imputan por fecha de caja.','El CMV usa el costo de materiales/compra vigente en la fecha de entrega de cada pedido. Los cambios y devoluciones acreditan el costo restituido o recupero según el destino y responsable de la mercadería devuelta.','Las precargas reemplazan el rubro completo. Se dividen entre los días hábiles de lunes a sábado del mes (excluyendo feriados no trabajados) y se imputan hasta la fecha de corte.','Sueldos, cargas, publicidad, fee, gas, impuestos y gastos pendientes deben revisarse aun si el rubro figura en cero. No es un cierre contable.']};
}

/** Chart values retain identified amounts even when the full result is pending. */
export function dailyProgress(days:{day:string;revenue:number;cmv:number;expenses:number;otherIncome:number;missingCosts:number}[]) {
 let cumulative=0;
 return days.map(d=>{const identified=cents(d.revenue)+cents(d.otherIncome)-cents(d.cmv)-cents(d.expenses);cumulative+=identified;return {...d,totalCosts:(cents(d.cmv)+cents(d.expenses))/100,identifiedResult:identified/100,cumulativeResult:cumulative/100};});
}
