/** Source evidence only. Matches are candidates, never authorization to post debt or stock. */
export type SourceCell = string | number | boolean | null;
export type SourceKind = 'order' | 'receipt' | 'purchase' | 'payment' | 'credit' | 'balance' | 'review';
export interface PurchaseSourceRow {
  key:string; book:string; sheet:string; row:number; kind:SourceKind; date:string|null;
  supplier:string; account:string; reference:string; order:string; product:string;
  quantity:number|null; amount:number|null; notes:string;
}
export const PURCHASE_REVIEW_BOOKS = {
  orders:'1nm_kcuaLKJ2sBxcDPehHQFIgC6YP06_SG8_ZCrIjlVo',
  purchases:'1orAhg5O_8AHeFihgeXvT512TvokQmf3qDQWQAVVjpNk',
  accounts:'1BJwQ0oCWad57oeeUFLZirmCugsDWa7PQWW6XBPOwbes',
} as const;
export const reviewNormalize=(v:unknown)=>String(v??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');
const text=(v:unknown)=>String(v??'').trim();
const number=(v:unknown)=>typeof v==='number'&&Number.isFinite(v)?v:null;
export function sourceDate(v:unknown):string|null {
  if(typeof v==='number'&&v>0&&v<100000)return new Date(Date.UTC(1899,11,30)+Math.floor(v)*86400000).toISOString().slice(0,10);
  const s=text(v),dmy=s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  const iso=dmy?`${dmy[3]}-${dmy[2].padStart(2,'0')}-${dmy[1].padStart(2,'0')}`:s.slice(0,10);
  if(!/^20\d{2}-\d{2}-\d{2}$/.test(iso))return null;
  const d=new Date(iso+'T00:00:00Z');return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===iso?iso:null;
}
export function parsePurchaseSource(book:keyof typeof PURCHASE_REVIEW_BOOKS,sheet:string,values:SourceCell[][]):PurchaseSourceRow[] {
  const title=reviewNormalize(sheet),out:PurchaseSourceRow[]=[];
  const plastic=['centuma','mundileno','victech'].includes(title);
  const header=values.findIndex(r=>r.some(c=>['proveedor','concepto'].includes(reviewNormalize(c)))&&(plastic?r.some(c=>reviewNormalize(c)==='enkg'):r.some(c=>reviewNormalize(c).startsWith('fecha'))));
  if(header<0)throw new Error(`No se reconocen los encabezados de ${sheet}.`);
  const columns=values[header].map(reviewNormalize);
  const col=(...names:string[])=>columns.findIndex(c=>names.includes(c));
  const at=(r:SourceCell[],...names:string[])=>r[col(...names)];
  function add(row:number,r:SourceCell[],kind:SourceKind,extra:Partial<PurchaseSourceRow>) {
    out.push({key:`${PURCHASE_REVIEW_BOOKS[book]}:${sheet}:${row}:${kind}`,book:PURCHASE_REVIEW_BOOKS[book],sheet,row,kind,
      date:sourceDate(plastic?r[1]:at(r,'fecha','fecharecibido','fechapedido')),supplier:text(at(r,'proveedor')),account:text(at(r,'cuenta')),
      reference:'',order:'',product:'',quantity:null,amount:null,notes:text(at(r,'observaciones','detalle','notas')),...extra});
  }
  for(let i=header+1;i<values.length;i++) {
    const r=values[i];if(!r.some(v=>v!==null&&v!==''))continue;
    if(book==='orders') {
      if(title==='ocs'&&at(r,'codigooc'))add(i+1,r,'order',{reference:text(at(r,'codigooc')),order:text(at(r,'codigooc')),amount:number(at(r,'total'))});
      else if(title==='detalleocs'&&at(r,'npedido'))add(i+1,r,'order',{reference:text(at(r,'npedido')),order:text(at(r,'npedido')),product:text(at(r,'detalle')),quantity:number(at(r,'cantidadpedida')),amount:number(at(r,'subtotal')),notes:text(at(r,'estadoporlineadepedido'))});
      else if(title==='documentosderecepcion'&&(at(r,'producto')||at(r,'ordendecompra')))add(i+1,r,'receipt',{
        reference:text(at(r,'numeroderemito'))||text(at(r,'documentorecepcion')),order:text(at(r,'ordendecompra')),
        product:text(at(r,'producto')),quantity:number(at(r,'cantidad'))});
    } else if(book==='accounts') {
      if(!at(r,'cuenta'))continue;
      const operation=reviewNormalize(at(r,'operacion'));
      const kind:SourceKind=operation.includes('saldo')?'balance':operation.includes('pago')?'payment':operation.includes('mercader')||operation.includes('compra')?'purchase':'review';
      add(i+1,r,kind,{reference:text(at(r,'remiton')),amount:number(at(r,'importe')),notes:[text(at(r,'operacion')),text(at(r,'tipo')),text(at(r,'observaciones'))].filter(Boolean).join(' · ')});
    } else if(plastic) {
      const qty=number(at(r,'enkg')),amount=number(at(r,'monto','montomerc','mercrecibida')),paid=number(at(r,'abonado','pagorealiz','montoabonado'));
      const supplier=title==='centuma'?'Centuma':title==='mundileno'?'Mundileno':'Victech';
      if(qty!==null&&qty!==0)add(i+1,r,qty<0?'credit':'purchase',{supplier,reference:text(at(r,'remiton')),product:text(at(r,'concepto')),quantity:qty,amount,notes:[text(at(r,'detalle','observaciones')),text(at(r,'sincargo'))?'Sin cargo: '+text(at(r,'sincargo')):''].filter(Boolean).join(' · ')});
      if(paid!==null&&paid!==0)add(i+1,r,'payment',{supplier,amount:paid});
      if((qty===null||qty===0)&&(paid===null||paid===0)&&text(at(r,'detalle','observaciones')))add(i+1,r,'review',{supplier});
    } else if(at(r,'proveedor')&&at(r,'producto')) {
      const qty=number(at(r,'cantidad')),type=text(at(r,'tipo'));
      add(i+1,r,qty!==null&&qty<0||/credito|^nc$/.test(reviewNormalize(type))?'credit':'purchase',{
        reference:text(at(r,title==='recibidoszono'?'n':'nrecibo')),product:text(at(r,'producto')),quantity:qty,amount:number(at(r,'totalparcialdespimp')),
        notes:`${type} · Registro ${text(at(r,'n'))} · ${text(at(r,'estado'))}`});
    }
  }
  return out;
}
export interface ReviewErpDocument {id:string;supplier_id:string;reference:string;kind:SourceKind;amount?:number|null;currency?:string;}
export interface ReviewSupplier {id:string;name:string}
export interface ReviewAlias {source_book:string;source_alias:string;supplier_id:string;status:string}
export function matchPurchaseSources(rows:PurchaseSourceRow[],suppliers:ReviewSupplier[],documents:ReviewErpDocument[],aliases:ReviewAlias[]) {
  return rows.map(row=>{
    const names=new Set(suppliers.filter(s=>reviewNormalize(s.name)===reviewNormalize(row.supplier)).map(s=>s.id));
    for(const alias of aliases)if(alias.status==='verified'&&alias.source_book===row.book&&reviewNormalize(alias.source_alias)===reviewNormalize(row.account||row.supplier))names.add(alias.supplier_id);
    const supplierId=names.size===1?[...names][0]:null;
    // A payment amount or an opening balance is never a document identity.
    const candidates=supplierId&&row.reference&&!['payment','balance','review'].includes(row.kind)
      ?documents.filter(d=>d.supplier_id===supplierId&&reviewNormalize(d.reference)===reviewNormalize(row.reference)
        &&(d.kind===row.kind||(row.kind==='purchase'&&d.kind==='receipt'))):[];
    const orders=supplierId&&row.order?documents.filter(d=>d.kind==='order'&&d.supplier_id===supplierId&&reviewNormalize(d.reference)===reviewNormalize(row.order)):[];
    const state=!supplierId?'Proveedor por identificar':['payment','balance','review'].includes(row.kind)?'Revisar en cuenta corriente':!row.reference?'Falta referencia de documento':candidates.length>1?'Varias coincidencias':candidates.length===1?'Coincidencia por verificar':'Sin coincidencia por referencia';
    return {...row,supplierId,state,candidates,orders};
  });
}
