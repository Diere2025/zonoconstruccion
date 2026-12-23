'use client';
import {useEffect,useMemo,useState} from 'react';
import {supabase} from '@/lib/supabase';
import {supplierOrderSuggestions,orderItemNameKey,type OrderProduct,type OrderHistoryItem,type OrderPriceListItem,type OrderSuggestion} from '@/lib/supplierOrderSuggestions';
type Item={productId:string|null;rawProductName:string;quantityOrdered:number;unitCost:number};
export default function SupplierOrderItemPicker({supplierId,products,relations,items,priceListItems,onAdd}:{supplierId:string;products:OrderProduct[];relations:{supplier_id:string;product_id:string}[];items:Item[];priceListItems?:OrderPriceListItem[];onAdd:(item:Item)=>void}){
 const [history,setHistory]=useState<OrderHistoryItem[]>([]),[loading,setLoading]=useState(false),[error,setError]=useState(''),[query,setQuery]=useState(''),[all,setAll]=useState(false),[manual,setManual]=useState('');
 useEffect(()=>{let cancelled=false;setHistory([]);setQuery('');setManual('');setAll(false);setError('');setLoading(!!supplierId);if(!supplierId)return;
  void(async()=>{try{const collected:OrderHistoryItem[]=[];for(let start=0;;start+=500){const {data,error}=await supabase.from('purchase_order_items').select('product_id,raw_product_name,purchase_order_id,status,purchase_orders!inner(supplier_id,order_date,status)').eq('purchase_orders.supplier_id',supplierId).neq('purchase_orders.status','Cancelado').neq('status','Cancelado').order('id').range(start,start+499);if(cancelled)return;if(error)throw error;collected.push(...(data||[]) as unknown as OrderHistoryItem[]);if((data||[]).length<500)break;}setHistory(collected);}catch{if(!cancelled)setError('No se pudo cargar el historial. Podés usar los artículos vinculados o buscar en todo el catálogo.');}finally{if(!cancelled)setLoading(false);}})();return()=>{cancelled=true;};
 },[supplierId]);
 const suggestions=useMemo(()=>supplierOrderSuggestions(supplierId,products,relations,history,priceListItems||[]),[supplierId,products,relations,history,priceListItems]);
 const existing=(s:{productId:string|null;name:string})=>items.some(i=>(s.productId&&i.productId===s.productId)||orderItemNameKey(i.rawProductName)===orderItemNameKey(s.name));
 const matches=suggestions.filter(s=>(all||s.frequency>0||s.linked||s.priceList)&&orderItemNameKey(s.name+' '+s.sku).includes(orderItemNameKey(query)));
 const add=(s:OrderSuggestion)=>{if(existing(s))return;onAdd({productId:s.productId,rawProductName:s.name,quantityOrdered:1,unitCost:0});};
 const describe=(s:OrderSuggestion)=>{
  const parts:string[]=[];
  if(s.frequency)parts.push(`${s.frequency} ${s.frequency===1?'orden':'órdenes'}`);
  else if(s.linked)parts.push('Vinculado al proveedor');
  else if(s.priceList)parts.push('Lista del proveedor');
  else parts.push('Catálogo');
  if(typeof s.priceUsd==='number')parts.push(`USD ${s.priceUsd.toLocaleString('es-AR',{minimumFractionDigits:2,maximumFractionDigits:4})}/kg`);
  if(!s.productId&&!s.priceList)parts.push('Nombre libre');
  return parts.join(' · ');
 };
 return <div className="space-y-3 rounded-2xl border border-slate-100 bg-slate-50 p-4">
  <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-xs font-bold text-slate-700">Artículos del proveedor</p><label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={all} disabled={!supplierId} onChange={e=>setAll(e.target.checked)}/>Buscar en todo el catálogo</label></div>
  <input aria-label="Buscar artículos del proveedor" value={query} onChange={e=>setQuery(e.target.value)} disabled={!supplierId} placeholder={supplierId?'Buscar por artículo o código…':'Seleccioná un proveedor…'} className="w-full rounded-xl border bg-white px-3 py-2 text-xs"/>
  {supplierId&&<><p className="text-xs text-slate-500">Primero los más pedidos en el ERP. Revisá el costo con la cotización vigente.</p>{loading&&<p role="status" className="text-xs text-slate-500">Cargando artículos habituales…</p>}{error&&<p role="alert" className="text-xs text-amber-700">{error}</p>}
  <div className="max-h-48 overflow-y-auto rounded-lg bg-white divide-y divide-slate-100">{matches.slice(0,40).map(s=><button key={s.key} type="button" disabled={existing(s)} onClick={()=>add(s)} className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-xs hover:bg-brand-50 disabled:opacity-50"><span className="min-w-0"><span className="block font-semibold">{s.name}</span><span className="text-slate-500">{describe(s)}</span></span><span>{existing(s)?'Agregado':'+ Agregar'}</span></button>)}</div>
  {!loading&&!matches.length&&<p className="text-xs text-slate-500">{all?'No hay artículos con esa búsqueda.':'No hay artículos habituales con esa búsqueda. Probá buscar en todo el catálogo o agregá un nombre libre.'}</p>}{matches.length>40&&<p className="text-xs text-slate-500">Mostrando 40 de {matches.length}. Escribí para acotar la búsqueda.</p>}</>}
  <div className="flex gap-2"><input aria-label="Artículo con nombre libre" disabled={!supplierId} value={manual} onChange={e=>setManual(e.target.value)} placeholder="O escribí un artículo que no esté en catálogo…" className="w-full rounded-lg border bg-white px-3 py-2 text-xs"/><button type="button" disabled={!supplierId||!manual.trim()||existing({productId:null,name:manual})} onClick={()=>{onAdd({productId:null,rawProductName:manual.trim(),quantityOrdered:1,unitCost:0});setManual('');}} className="rounded-lg bg-slate-200 px-3 text-xs font-bold disabled:opacity-50">Agregar</button></div>
 </div>;
}
