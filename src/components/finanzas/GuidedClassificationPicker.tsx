'use client';
import {useEffect,useMemo,useState} from 'react';
import SearchableSelect from '@/components/ui/SearchableSelect';
import type {FinancialConcept} from '@/lib/financialConcepts';
import {guidedOptions,guidedVariants} from '@/lib/financialClassification/guided';
export default function GuidedClassificationPicker({concepts,value='',onChange,onApply,disabled=false,label='Clasificación',ruleReference,compact=false,dense=false,collapseHierarchy=false,recentIds}:{concepts:FinancialConcept[];value?:string;onChange?:(id:string)=>void;onApply?:(id:string,remember?:boolean)=>void;disabled?:boolean;label?:string;ruleReference?:string|null;compact?:boolean;dense?:boolean;collapseHierarchy?:boolean;recentIds?:string[]}){
 const [remember,setRemember]=useState(false);
 const options=useMemo(()=>guidedOptions(concepts),[concepts]);
 const optionById=useMemo(()=>new Map(options.map(o=>[o.id,o])),[options]);
 const initial=optionById.get(value);const[group,setGroup]=useState(initial?.group||''),[concept,setConcept]=useState(initial?.concept||''),[selected,setSelected]=useState(value);
 useEffect(()=>{if(!value)return;const found=optionById.get(value);if(found){setGroup(found.group);setConcept(found.concept);setSelected(found.id);}},[value,optionById]);
 const groups=useMemo(()=>[...new Set(options.map(o=>o.group))],[options]);
 const names=useMemo(()=>[...new Set(options.filter(o=>o.group===group).map(o=>o.concept))],[options,group]);
 const variants=useMemo(()=>guidedVariants(options,group,concept),[options,group,concept]);
 const current=variants.find(o=>o.id===selected);
 const quickOptions=useMemo(()=>{
  const recentRank=recentIds?.length?new Map(recentIds.map((id,i)=>[id,i])):null;
  const list=options.map(o=>({value:o.id,label:[o.detail||o.concept,o.group,...(o.concept!==o.group&&o.detail?[o.concept]:[])].join(' · ')}));
  if(!recentRank)return list;
  return [...list].sort((a,b)=>{
   const ra=recentRank.get(a.value),rb=recentRank.get(b.value);
   if(ra!==undefined&&rb!==undefined)return ra-rb;
   if(ra!==undefined)return -1;
   if(rb!==undefined)return 1;
   return 0;
  });
 },[options,recentIds]);
 function chooseQuick(id:string){const option=options.find(o=>o.id===id);setGroup(option?.group||'');setConcept(option?.concept||'');setSelected(option?.id||'');onChange?.(option?.id||'');}
 function chooseConcept(name:string){setConcept(name);const candidates=guidedVariants(options,group,name),defaultOption=candidates.find(o=>!o.detail)||(candidates.length===1?candidates[0]:null);setSelected(defaultOption?.id||'');onChange?.(defaultOption?.id||'');}
 const hierarchy=<div className="grid gap-3 sm:grid-cols-2"><div className="min-w-0"><p className="mb-1 text-xs text-slate-600">Grupo</p><SearchableSelect portal hideLabel label={label+' · Grupo'} value={group} options={groups.map(g=>({value:g,label:g}))} disabled={disabled} clearOnSearch={false} onChange={g=>{setGroup(g);const names=[...new Set(options.filter(o=>o.group===g).map(o=>o.concept))];const name=collapseHierarchy&&names.length===1&&names[0]===g?names[0]:'';setConcept(name);const variants=guidedVariants(options,g,name),single=variants.length===1?variants[0]:null;setSelected(single?.id||'');onChange?.(single?.id||'');}} placeholder="¿Qué estás cargando?"/></div>{group&&!(collapseHierarchy&&names.length===1&&names[0]===group)&&<div className="min-w-0"><p className="mb-1 text-xs text-slate-600">Concepto</p><SearchableSelect portal hideLabel label={label+' · Concepto'} value={concept} options={names.map(n=>({value:n,label:n}))} disabled={disabled} clearOnSearch={false} onChange={chooseConcept} placeholder="Elegir concepto"/></div>}{concept&&variants.length>1&&<div className="min-w-0 sm:col-span-2"><p className="mb-1 text-xs text-slate-600">{variants.some(o=>!o.detail)?'Detalle (opcional)':'Detalle / persona'}</p><SearchableSelect portal hideLabel label={label+' · Detalle'} value={selected} options={variants.map(o=>({value:o.id,label:(o.detail||'Sin detalle')+(variants.filter(v=>v.detail===o.detail).length>1?' · '+(o.efe||'Sin EFE'):'')}))} disabled={disabled} clearOnSearch={false} onChange={id=>{setSelected(id);onChange?.(id);}} placeholder="Elegir detalle o persona"/></div>}</div>;
 return <fieldset disabled={disabled} aria-label={label} className="min-w-0 space-y-3"><legend className={dense?'sr-only':'mb-1 text-xs font-semibold text-slate-600'}>{label}</legend>
 <div><p className={dense?'mb-1 text-xs font-semibold text-slate-800':'mb-1 text-xs text-slate-600'}>{dense?'Movimiento / clasificación':'Búsqueda rápida'}</p><SearchableSelect portal hideLabel label={label+' · Búsqueda rápida'} value={selected} options={quickOptions} onChange={chooseQuick} disabled={disabled} placeholder="Escribí Cooper, Tarjetas, un fletero…"/></div>
 {compact||collapseHierarchy?<>{current&&!collapseHierarchy&&<p className="rounded-lg bg-blue-50 px-3 py-2 text-xs text-blue-800">{[current.group,current.concept,current.detail].filter(Boolean).join(' → ')}</p>}<details><summary className="cursor-pointer text-xs text-blue-700">Elegir por grupo, concepto y detalle</summary><div className="mt-3">{hierarchy}</div></details></>:hierarchy}
 {onApply&&ruleReference&&<label className="flex items-start gap-2 text-xs text-slate-600"><input type="checkbox" className="mt-0.5" checked={remember} disabled={disabled||!current} onChange={e=>setRemember(e.target.checked)}/><span>Recordar «{ruleReference}» para clasificación automática<small className="mt-1 block text-slate-400">Misma referencia y tipo de movimiento, en todas las cajas.</small></span></label>}
 {!compact&&!collapseHierarchy&&current&&variants.length===1&&current.detail&&<p className="text-xs text-slate-500">{current.detail}</p>}{onApply&&<button type="button" aria-label={'Guardar '+label} disabled={disabled||!current} onClick={()=>current&&onApply(current.id,remember)} className="rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold text-white disabled:opacity-40">✓ Clasificar</button>}
 {!options.length&&<p className="text-xs text-slate-500">No hay opciones habilitadas para este movimiento.</p>}</fieldset>;
}
