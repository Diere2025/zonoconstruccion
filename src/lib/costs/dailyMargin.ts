import { isDiscountProduct } from '@/lib/erp/discounts';
import { withOutletCostLinks } from '@/lib/outletProductIdentity';
import { sellerCommissionBase } from '@/lib/sellerCommissionBase';
import { calculate, indexPurchasesByCode } from './engine';
import { Definition, Purchase, Result, Setting, catalogIdentity, normalize, purchaseIdentity, resolveDailyCostProduct } from './model';

export interface MarginItem {product_id:string|null;product_name:string;quantity:number;unit_price:number;subtotal:number|null;historical_unit_cost:number|null}
export interface MarginOrder {id:string;legacy_code:string|null;status?:string;total_amount:number;totals:{items_subtotal?:number;subtotal?:number;freight?:number;payment_surcharges?:number}|null;order_items:MarginItem[]}
export interface Delivered {order_id:string;real_delivery_date:string|null;status:string}
export interface InstallationCost {id:string;name:string;unitCost:number}
export function isEncomiendaCode(code:unknown):boolean {return /^ENC(?:\d|\b)/i.test(String(code||'').trim());}
export function isReferenceOrderCode(code:unknown):boolean {return /^ORIG(?:\d|\b)/i.test(String(code||'').trim());}
export function isCancelledOrderStatus(status:unknown):boolean {return /^(cancelad[oa]|anulad[oa])$/.test(String(status||'').trim().toLocaleLowerCase('es-AR'));}
export function isExchangeCode(code:unknown):boolean {return /^CAMB(?:\d|\b)/i.test(String(code||'').trim());}
export function deliveryDates(deliveries:Delivered[]) {
  const dates=new Map<string,Set<string>>();
  for(const d of deliveries)if(d.status==='entregado'&&d.real_delivery_date){const set=dates.get(d.order_id)||new Set<string>();set.add(d.real_delivery_date);dates.set(d.order_id,set);}
  return dates;
}
export function collectNeededArticleCodes(def:Definition,productCodes:ReadonlySet<string>):Set<string> {
  const recipes=new Map(def.recipes.map(r=>[r.code,r]));
  const needed=new Set<string>();
  const visited=new Set<string>();
  const walk=(code:string)=>{
    if(visited.has(code))return;
    visited.add(code);
    needed.add(code);
    const r=recipes.get(code);
    if(r)for(const c of r.components)walk(c.code);
  };
  const kit=def.articles.find(a=>normalize(a.name)==='tapabridaydescompresor');
  for(const p of def.products){
    if(!productCodes.has(p.code))continue;
    walk(p.code);
    const buyArt=def.articles.find(a=>normalize(a.name)===normalize(p.purchaseName));
    if(buyArt)walk(buyArt.code);
    if(p.termination==='Kit comprado'&&kit)walk(kit.code);
    if(p.brandLabel){const label=def.articles.find(a=>normalize(a.name)===normalize(p.brandLabel));if(label)walk(label.code);}
  }
  const identities=new Set(def.articles.filter(a=>needed.has(a.code)).map(a=>[purchaseIdentity(a.sku||a.name),a.unit,a.factor].join('|')));
  for(const a of def.articles)if(identities.has([purchaseIdentity(a.sku||a.name),a.unit,a.factor].join('|')))needed.add(a.code);
  return needed;
}
export function buildDailyHistoricalCatalogs(
  def:Definition,
  priceEvidence:Purchase[],
  settings:Setting[],
  current:Result[],
  outletLinks:{product_id:string|null;base_product_id:string|null}[],
  dayProductCodes:ReadonlyMap<string,ReadonlySet<string>>,
):Map<string,Result[]> {
  const preindexed=indexPurchasesByCode(def,priceEvidence);
  const prodByCode=new Map(def.products.map(p=>[p.code,p]));
  const currentByCode=new Map(current.map(r=>[r.code,r]));
  const byDay=new Map<string,Result[]>();
  for(const [day,codes] of dayProductCodes.entries()){
    const raw:Result[]=[];
    for(const code of codes){
      const p=prodByCode.get(code);
      if(p)raw.push(calculate(def,priceEvidence,p,day,settings,day.slice(0,7),preindexed));
      else if(currentByCode.has(code))raw.push(currentByCode.get(code)!);
    }
    byDay.set(day,withOutletCostLinks<Result>(raw,outletLinks));
  }
  return byDay;
}
export function orderMargin(order:MarginOrder,day:string,current:Result[],mode:'historical'|'replacement',installationCosts:InstallationCost[]=[],historicalDate:string|null=null) {
  const exchange=isExchangeCode(order.legacy_code);
  const recordedSales=sellerCommissionBase(order).netSales;
  const sales=exchange?0:recordedSales;
  const lines=order.order_items.map(item=>{
    const byId=item.product_id?current.filter(p=>p.id===item.product_id||p.equivalentIds?.includes(item.product_id!)):[];
    const matches=byId.length?byId:current.filter(p=>catalogIdentity(p.name)===catalogIdentity(item.product_name));
    const product=resolveDailyCostProduct(current,item.product_id,item.product_name);
    const service=installationCosts.find(s=>item.product_id?s.id===item.product_id:catalogIdentity(s.name)===catalogIdentity(item.product_name));
    const discount=isDiscountProduct({name:item.product_name});
    const saved=Number(item.historical_unit_cost)>0?Number(item.historical_unit_cost):null;
    // Saved totals have no material/operations split: subtracting operations would invent a historical value.
    const unitCost=discount?0:service&&service.unitCost>0?service.unitCost:product?.material??null;
    const dateLabel=historicalDate?historicalDate.split('-').reverse().join('/'):null;
    const source=discount?'Descuento sin costo':service?'Servicio de instalación: costo registrado':unitCost!=null?(dateLabel?`Materiales / compra vigentes al ${dateLabel}`:'Materiales / compra actuales (estimación)'):'Falta costo de materiales / compra';
    const warnings=discount?[]:(product?.warnings||[]).filter(w=>!w.includes('Falta definir gastos de operación'));
    if(!discount&&mode==='historical'&&!dateLabel)warnings.push(saved!=null?'Se usan materiales actuales: el costo histórico guardado no separa los gastos de fabricación. Se muestra solo como referencia.':'Se usan materiales actuales: no hay un costo histórico desglosado.');
    if(service)warnings.push('Servicio de instalación descontado aparte de los materiales; costo registrado en catálogo sin fecha de vigencia.');
    if(!discount&&!product&&!service)warnings.push(matches.length>1?'Coincidencia ambigua con el catálogo; no se elige un costo automáticamente.':'Producto sin vinculación inequívoca con el catálogo de costos.');
    const complete=discount||(unitCost!=null&&warnings.length===0);
    const quantity=Number(item.quantity);
    return {productCode:discount||service?null:product?.code??null,productId:service?.id||product?.id||item.product_id,discount,name:item.product_name,quantity,unitCost,cost:unitCost==null?null:unitCost*quantity,source,complete,warnings,operationsReference:discount||service?0:product?.operations??null,operationsPending:!discount&&!service&&!!product&&Object.values(product.operationDetail||{}).some(v=>v==null),historicalCostReference:discount?0:saved};
  });
  const known=lines.reduce((sum,l)=>sum+(l.cost??0),0),missing=lines.length===0||lines.some(l=>l.cost==null||!Number.isFinite(l.quantity)||l.quantity<=0);
  const cost=missing?null:known;
  const recordedFreight=Number(order.totals?.freight)||0;
  const freightCharged=exchange?0:recordedFreight;
  const rawSurcharge=Number(order.totals?.payment_surcharges)||0;
  const recordedSurcharges=Number.isFinite(rawSurcharge)?Math.max(0,rawSurcharge):0;
  const surchargesCharged=exchange?0:recordedSurcharges;
  const reasons=lines.length===0?['Pedido sin productos registrados.']:lines.flatMap(l=>l.cost==null?[`${l.name}: falta un costo de materiales / compra identificable.`]:!Number.isFinite(l.quantity)||l.quantity<=0?[`${l.name}: cantidad inválida.`]:[]);
  const operationsReference=lines.some(l=>l.operationsReference==null)?null:lines.reduce((sum,l)=>sum+l.operationsReference!*l.quantity,0);
  if(exchange)reasons.push('Código CAMB: los importes registrados pueden corresponder al pedido anterior, por lo que no se reconocen como venta, flete ni recargos nuevos. Para calcular el resultado del cambio hay que identificar un eventual cobro adicional y el costo o recuperación del producto devuelto. El costo de reposición se muestra solo como referencia.');
  return {id:order.id,code:order.legacy_code||order.id.slice(0,8),day,sales,recordedSales,recordedFreight,recordedSurcharges,surchargesCharged,exchange,total:Number(order.total_amount)||0,freightCharged,cost,knownCost:known,operationsReference,operationsPending:lines.some(l=>l.operationsPending),reasons,margin:exchange||cost==null?null:sales+freightCharged+surchargesCharged-cost,status:exchange?'Cambio: pendiente de conciliación':missing?'Falta costo':lines.every(l=>l.complete)?'Estimación con costos completos':'Estimación parcial',lines};
}
export function dailyTotals(orders:ReturnType<typeof orderMargin>[]) {
  const grouped=new Map<string,{day:string;orders:number;sales:number;freightCharged:number;surchargesCharged:number;operationsReference:number;cost:number;calculableSales:number;margin:number;missing:number;partial:number}>();
  for(const o of orders){const day=grouped.get(o.day)||{day:o.day,orders:0,sales:0,freightCharged:0,surchargesCharged:0,operationsReference:0,cost:0,calculableSales:0,margin:0,missing:0,partial:0};day.orders++;day.sales+=o.sales;day.freightCharged+=o.freightCharged;day.surchargesCharged+=o.surchargesCharged;day.operationsReference+=o.operationsReference??0;if(o.margin!=null){day.cost+=o.cost!;day.margin+=o.margin;day.calculableSales+=o.sales;}else day.missing++;if(o.status==='Estimación parcial')day.partial++;grouped.set(o.day,day);}
  return [...grouped.values()].sort((a,b)=>b.day.localeCompare(a.day));
}

/** Products delivered per day; discounts and unconfirmed exchanges stay in order details. */
export function dailyProducts(orders:ReturnType<typeof orderMargin>[]) {
  type Group={day:string;key:string;name:string;productCode:string|null;quantity:number;invalidQuantity:boolean;knownCost:number;missingCost:boolean;unitCosts:Set<number>;orders:Map<string,string>;warnings:Set<string>;source:string};
  const groups=new Map<string,Group>();
  for(const order of orders){
    if(order.exchange)continue;
    for(const line of order.lines){
      if(line.discount)continue;
      const identity=line.productCode?'cost:'+line.productCode:line.productId?'id:'+line.productId:'name:'+catalogIdentity(line.name);
      const key=order.day+':'+identity;
      const group=groups.get(key)||{day:order.day,key,name:line.name,productCode:line.productCode,quantity:0,invalidQuantity:false,knownCost:0,missingCost:false,unitCosts:new Set<number>(),orders:new Map<string,string>(),warnings:new Set<string>(),source:line.source};
      const valid=Number.isFinite(line.quantity)&&line.quantity>0;
      if(valid)group.quantity+=line.quantity;else group.invalidQuantity=true;
      if(valid&&line.cost!=null&&Number.isFinite(line.cost))group.knownCost+=line.cost;else group.missingCost=true;
      if(line.unitCost!=null&&Number.isFinite(line.unitCost))group.unitCosts.add(line.unitCost);else group.missingCost=true;
      group.orders.set(order.id,order.code);
      for(const warning of line.warnings)group.warnings.add(warning);
      groups.set(key,group);
    }
  }
  return [...groups.values()].map(g=>({day:g.day,key:g.key,name:g.name,productCode:g.productCode,quantity:g.invalidQuantity?null:g.quantity,unitCost:g.missingCost||g.unitCosts.size!==1?null:[...g.unitCosts][0],cost:g.missingCost?null:g.knownCost,knownCost:g.knownCost,orders:[...g.orders].map(([id,code])=>({id,code})),source:g.source,warnings:[...g.warnings,...(g.invalidQuantity?['Hay cantidades inválidas; revisar el detalle por pedido.']:[])]})).sort((a,b)=>b.day.localeCompare(a.day)||a.name.localeCompare(b.name,'es'));
}
