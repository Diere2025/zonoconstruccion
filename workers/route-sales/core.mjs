export const TIME_ZONE='America/Argentina/Buenos_Aires';
export const HOURS=Array.from({length:69},(_,i)=>{
 const minutes=i<60?540+i*10:1140+(i-60)*30;
 return String(Math.floor(minutes/60)).padStart(2,'0')+':'+String(minutes%60).padStart(2,'0');
});
// The late evening in Buenos Aires falls on the next UTC calendar day.
export const CRONS=['*/10 12-21 * * MON-SAT','0,30 22-23 * * MON-SAT','0,30 0-1 * * TUE-SUN','0 2 * * TUE-SUN'];
export function scheduledSlot(timestamp){
 const parts=new Intl.DateTimeFormat('en-GB',{timeZone:TIME_ZONE,weekday:'short',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date(timestamp));
 const value=type=>parts.find(part=>part.type===type)?.value;
 const weekday=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].indexOf(value('weekday'));
 const time=`${value('hour')}:${value('minute')}`;
 return {weekday,allowed:weekday>0&&HOURS.includes(time)};
}
export function isSaleConfirmation(message){
 return message.fromMe&&/(?:reserva ya est[aá] confirmada|pedido (?:qued[oó]|ya est[aá]|est[aá]) confirmad|(?:te|le) (?:dej[eo]|tom[eé]|cargu[eé]) (?:el |tu |su )?pedido (?:efectuado|confirmado|cargado|agendado))/i.test(message.body||'');
}
export function trackedTicket(ticket,provider='whaticket'){
 return {ticket_id:ticket.id,tagged:(ticket.contact?.tags||ticket.tags||[]).some(tag=>tag.name?.normalize('NFD').replace(/\p{Diacritic}/gu,'').toLowerCase()==='nuevo cliente'),provider};
}
export function dayAt(now=new Date()) {
 const parts=new Intl.DateTimeFormat('en-CA',{timeZone:TIME_ZONE,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now);
 const value=k=>parts.find(p=>p.type===k).value;
 return `${value('year')}-${value('month')}-${value('day')}`;
}
export function tomorrow(now=new Date()){const d=new Date(dayAt(now)+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+1);return d.toISOString().slice(0,10);}
export function nextDeliveryDay(now=new Date()){
 const d=new Date(tomorrow(now)+'T12:00:00Z');
 if(d.getUTCDay()===0)d.setUTCDate(d.getUTCDate()+1);
 return d.toISOString().slice(0,10);
}
export function displayDate(value){if(!/^\d{4}-\d{2}-\d{2}$/.test(value||''))return 'A coordinar';return value.slice(8,10)+'/'+value.slice(5,7);}
export const CHAT_ORIGINS=new Set(['https://app.whaticket.com','https://zticket.zono.com.ar']);
export function isZticketLink(link){try{return new URL(link).origin==='https://zticket.zono.com.ar';}catch{return false;}}
export function ticketId(link){try{const u=new URL(link);return CHAT_ORIGINS.has(u.origin)?u.pathname.match(/^\/tickets\/([a-f0-9-]{36})$/i)?.[1]||null:null;}catch{return null;}}
export function escape(value){return String(value||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/[\r\n]+/g,' ');}
export function isDiscountItem(name,unitPrice){
 return (typeof unitPrice==='number'&&unitPrice<0)||/\b(?:descuento|bonificaci[oó]n)\b/i.test(String(name||''));
}
export function formatLocality(value){
 const connectors=new Set(['de','del','la','las','los','el','y','en']);
 return String(value||'').trim().replace(/\s+/g,' ').split(' ').map((word,i)=>{
  if(!word||/[A-ZÁÉÍÓÚÑ]{2,}/.test(word))return word;
  const lower=word.toLowerCase();
  if(i>0&&connectors.has(lower))return lower;
  return word.replace(/^([^\p{L}]*)(\p{L})/u,(_,pre,ch)=>pre+ch.toUpperCase());
 }).join(' ');
}
function compactItem(raw){
 let text=String(raw||'').trim();
 if(!text||isDiscountItem(text))return '';
 let qty='';
 const qtyMatch=text.match(/^(\d+)\s*(?:x\s+|\s+)(?![lL]\b|lts?\b|litros?\b|cms?\b|mm\b|kg\b)/i);
 if(qtyMatch){
  qty=qtyMatch[1]==='1'?'':qtyMatch[1];
  text=text.slice(qtyMatch[0].length).trim();
 }
 text=text
  .replace(/^(?:AquaFort|Cooper|Sirena|Universal)\s*[-–—]?\s*/gi,'')
  .replace(/,?\s*(?:1 unidad|x1)\b/gi,'')
  .replace(/\(\s*ciego\s*\)/gi,'')
  .replace(/\s+/g,' ')
  .trim();
 if(!text||isDiscountItem(text))return '';
 const prefix=qty?qty+' ':'';
 if(/\b(?:tric(?:apa)?|bic(?:apa)?|cuatr(?:icapa)?)\b/i.test(text)){
  const layer=/\bcuatr/i.test(text)?'cuatr':/\btric/i.test(text)?'tric':'bic';
  const cap=text.match(/\b(\d{3,4})\s*(?:l|lts?|litros?)?\b/i)?.[1]||'';
  const chato=/\bchato\b/i.test(text)?'chato ':'';
  const slim=/\bslim\b/i.test(text)?' slim':'';
  return `${prefix}${chato}${layer}${cap}${slim}`.trim();
 }
 if(/\bcisterna\b/i.test(text)&&!/\bautom[aá]tico\b/i.test(text)){
  const cap=text.match(/\b(\d{3,4})\s*(?:l|lts?|litros?)?\b/i)?.[1]||'';
  const slim=/\bslim\b/i.test(text)?' slim':'';
  return `${prefix}cisterna${cap?' '+cap:''}${slim}`.trim();
 }
 if(/^base\b/i.test(text))return `${prefix}base`;
 if(/^flotante\b/i.test(text))return `${prefix}flotante`;
 if(/^autom[aá]tico\b/i.test(text))return `${prefix}automático`;
 if(/\btermotanque\b/i.test(text)){
  const cap=text.match(/\b(\d{2,3})\s*(?:l|lts?|litros?)?\b/i)?.[1];
  if(cap)return `${prefix}Termo ${cap}L`;
 }
 return `${prefix}${text}`.trim();
}
export function compactSummary(value){
 const cleaned=String(value||'')
  .replace(/\(\s*(?:sin|no\s+incluye)\b[^)]*\)/gi,'')
  .replace(/(?:[,;·/–—-]\s*|\s+)sin\s+(?:flotante|base(?:\s+de\s+hierro(?:\s+reforzada)?)?|accesorios?|bomba|tapa|instalaci[oó]n|ca[ñn]os?|kit|autom[aá]tico)(?:\s+(?:ni|y)\s+\w+)*/gi,'')
  .replace(/\s+/g,' ')
  .trim();
 if(!cleaned)return '';
 const rawParts=cleaned.split(/\s*\+\s*/).filter(p=>p&&!isDiscountItem(p));
 const joined=rawParts.join(' + ');
 if(/kit|biodigestor|biofort/i.test(joined)&&/500|700/.test(joined)){
  const size=/autolimpiable/i.test(joined)?'autolimpiable 700':'500';
  return `Kit bio ${size}${/desengras/i.test(joined)?'+desengrasadora':''}${/ca[ñn]os?|codos?|ramal|termofusi/i.test(joined)?'+caños':''}`;
 }
 const parts=[];
 for(const chunk of rawParts){
  const subParts=chunk.split(/\s+(?:con|y)\s+(?=(?:\d+\s*(?:x\s+)?)?(?:flotante|base\b|bomba|autom[aá]tico|filtro|escalera|tapa\b))/i);
  for(const sub of subParts){
   const item=compactItem(sub);
   if(item)parts.push(item);
  }
 }
 return parts.length?parts.join('+'):cleaned.replace(/AquaFort\s*[-–]?\s*|Cooper\s*[-–]?\s*/gi,'').replace(/,?\s*(?:1 unidad|x1)\b/gi,'').replace(/\s+/g,' ').trim();
}
export function formatLabel(value){return value.replace(/\b(\d{1,2})\/(\d{1,2})(\/\d{4})?\b/g,(_,d,m,y='')=>d.padStart(2,'0')+'/'+m.padStart(2,'0')+y).replace(/\b(\d{1,2})\s*(?:hs|hrs|horas)\b/gi,(_,h)=>h.padStart(2,'0')+':00');}
export function deliveryLabel(sale,now=new Date()){
 let label=formatLabel(sale.date_label||'')
  .replace(/\b\d{2}\/\d{2}(?:\/\d{4})?\s*\((?:compra|pedido|venta)\)\s*(?:[/|·,;–—-]\s*)?/gi,'')
  .replace(/\(\s*(?:a\s+coordinar|coordinar(?:\s+entrega|\s+fecha)?|confirmar(?:\s+fecha|\s+entrega)?|entrega\s+prevista)\s*\)/gi,'')
  .replace(/(?:^|[;/,·|–—-]\s*|\s+)(?:coordinar(?:\s+entrega|\s+fecha)?|a\s+coordinar|confirmar(?:\s+fecha|\s+entrega)?)\b/gi,'')
  .replace(/^[\s;/,·|–—-]+|[\s;/,·|–—-]+$/g,'')
  .replace(/\s+/g,' ')
  .trim();
 const asap=/^(?:\d{2}\/\d{2}(?:\/\d{4})?\s*[;/,·|–—-]?\s*)?lo antes posible$/i.test(label);
 if(asap||!label){
  if(sale.available_from&&sale.available_from>nextDeliveryDay(now))return 'Desde '+displayDate(sale.available_from);
  if(asap||sale.available_from)return 'Lo antes posible';
  return 'A coordinar';
 }
 return label;
}
export function hasNewMessages(messages,existing){
 if(!existing.length)return true;
 const open=existing.filter(s=>s.status==='pending'||s.status==='review');
 const threshold=open.length
  ? Math.min(...open.map(s=>Date.parse(s.updated_at)))
  : Math.max(...existing.map(s=>Math.max(Date.parse(s.updated_at)||0,Date.parse(s.created_at)||0)));
 return messages.some(m=>Date.parse(m.createdAt)>threshold&&!/(?:resuelto la conversaci|asignado autom[aá]ticamente|transferido a)/i.test(m.body||'')&&!/^(?:muchas gracias|gracias|a vos|ok|dale|👍|🤝)[ !.]*$/i.test(m.body||''));
}
export function normalizeSaleKey(key){
 return String(key||'').trim().replace(/^wt-/i,'');
}
export function findExistingSale(existing,saleKey){
 const target=normalizeSaleKey(saleKey);
 if(!target)return undefined;
 return existing.find(x=>x.source_key===saleKey||normalizeSaleKey(x.source_key)===target);
}
export function evaluateNewSale(sale,{messages,existing=[],detectFrom=0,now=new Date()}={}){
 const keyMsg=messages.find(m=>m.id===sale.sale_key);
 const keyAt=keyMsg?Date.parse(keyMsg.createdAt):NaN;
 const minAt=existing.length
  ? Math.max(detectFrom,...existing.map(x=>Math.max(Date.parse(x.created_at)||0,Date.parse(x.updated_at)||0)))
  : detectFrom;
 if(!Number.isFinite(keyAt)||keyAt<minAt)return {action:'skip',reason:'stale_sale_key'};
 if(sale.available_from&&sale.available_from<dayAt(now))return {action:'review',reason:'past_delivery_date'};
 if(!existing.length&&now.getTime()-keyAt>48*3600000)return {action:'review',reason:'old_confirmation'};
 return {action:'allow',reason:null};
}
export function renderNotice(sale,now=new Date()){
 const icon=sale.available_from && sale.available_from>nextDeliveryDay(now)?'🔴':'✅';
 const status=sale.status==='loaded'?`📦 <b>CARGADO · ${escape(sale.order_code)}</b>`:sale.status==='cancelled'?'❌ <b>CANCELADO</b>':'⏳ <b>PENDIENTE DE CARGA</b>';
 const number=Number.isSafeInteger(sale.notice_number)&&sale.notice_number>0?`${sale.notice_number}. `:'';
 const notice=`${sale.status==='cancelled'?'❌':icon} <b>${number}${escape(formatLocality(sale.locality))} · ${escape(compactSummary(sale.summary))}</b>\n${status} · 🚚 ${escape(deliveryLabel(sale,now))}`;
 if(sale.status==='loaded')return notice;
 const linkLabel=isZticketLink(sale.whaticket_link)?'Abrir ZTicket':'Abrir Whaticket';
 const link=ticketId(sale.whaticket_link)?` · <a href="${escape(sale.whaticket_link)}">${linkLabel}</a>`:'';
 return `${notice}\n👤 ${escape(sale.seller_name)}${link}`;
}
export async function hash(value){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value)))).map(x=>x.toString(16).padStart(2,'0')).join('');}
const LOCALITY_NOISE=new Set(['de','del','la','las','los','el','en','y','barrio','bo','partido','municipio','localidad','ciudad','provincia','buenos','aires','bs','as','gba','zona','norte','sur','oeste','este','sector']);
const LOCALITY_ABBREV={
 villa:['v','va'],general:['gral','g'],ingeniero:['ing'],florencio:['fcio','f'],
 presidente:['pte','pres'],almirante:['alte','alm'],coronel:['cnel','cor'],
 doctor:['dr'],san:['s'],santa:['sta','s'],santo:['sto','s'],jose:['j'],
 lomas:['l'],monte:['m'],bahia:['b'],capital:['cap','caba'],caba:['capital','cap']
};
export function localityInEvidence(locality,evidenceText){
 const normalize=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9 ]/g,' ').replace(/\s+/g,' ').trim();
 const target=normalize(locality);
 if(!target)return false;
 const haystack=' '+normalize(evidenceText)+' ';
 if(haystack.includes(' '+target+' ')||haystack.includes(target))return true;
 if(target==='caba'&&haystack.includes(' capital '))return true;
 if((target==='capital'||target==='capital federal')&&haystack.includes(' caba '))return true;
 let tokens=target.split(' ').filter(t=>t&&!LOCALITY_NOISE.has(t));
 const nonCaba=tokens.filter(t=>t!=='caba'&&t!=='capital'&&t!=='federal');
 if(nonCaba.length)tokens=nonCaba;
 if(!tokens.length)return false;
 const hasToken=tok=>{
  if(haystack.includes(' '+tok+' ')||(tok.length>=4&&haystack.includes(tok)))return true;
  const alts=LOCALITY_ABBREV[tok];
  return Boolean(alts&&alts.some(a=>haystack.includes(' '+a+' ')));
 };
 const hasExactCore=tokens.some(t=>t.length>=4&&(haystack.includes(' '+t+' ')||haystack.includes(t)))
  ||(tokens.every(t=>t.length<4)&&tokens.every(t=>haystack.includes(' '+t+' ')));
 return hasExactCore&&tokens.every(hasToken);
}
export function validateSale(sale,messages,existing=[]){
 const ids=new Set(messages.map(m=>m.id));
 if(!sale.summary?.trim()||!sale.locality?.trim()||!sale.date_label?.trim())throw Error('Venta incompleta');
 if(/no explicit|sin localidad|desconocid|unknown|no especificad|no consta/i.test(sale.locality))sale.status='review';
 const normalize=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9 ]/g,' ').replace(/\s+/g,' ').trim();
 const evidenceText=messages.map(m=>m.body).join(' ')+' '+existing.map(s=>s.locality).join(' ');
 if(!localityInEvidence(sale.locality,evidenceText))sale.status='review';
 if(!['pending','review','cancelled'].includes(sale.status))throw Error('Estado inválido');
 if(!sale.evidence_ids?.length||sale.evidence_ids.some(id=>!ids.has(id)))throw Error('Evidencia inexistente');
 if(!ids.has(sale.sale_key)&&!existing.some(s=>s.source_key===sale.sale_key))throw Error('Identidad de venta sin respaldo');
 if(sale.available_from!==null&&(!/^\d{4}-\d{2}-\d{2}$/.test(sale.available_from)||Number.isNaN(Date.parse(sale.available_from+'T12:00:00Z'))))throw Error('Fecha inválida');
 const dates=[...formatLabel(sale.date_label).matchAll(/\b(\d{2})\/(\d{2})\b/g)].map(m=>m[1]+'/'+m[2]);
 if(sale.available_from&&dates.length&&!dates.includes(displayDate(sale.available_from)))sale.status='review';
 const weekday={domingo:0,lunes:1,martes:2,miercoles:3,jueves:4,viernes:5,sabado:6};
 for(const m of normalize(formatLabel(sale.date_label)).matchAll(/\b(domingo|lunes|martes|miercoles|jueves|viernes|sabado) (\d{2}) (\d{2})\b/g)){
  const year=sale.available_from?.slice(0,4)||dayAt().slice(0,4);if(new Date(`${year}-${m[3]}-${m[2]}T12:00:00Z`).getUTCDay()!==weekday[m[1]])sale.status='review';
 }
 if(sale.summary.length>180||sale.locality.length>100||sale.date_label.length>200)throw Error('Resumen demasiado largo');
 return sale;
}
export function createDb(env,fetcher=fetch){
 return async(path,{method='GET',body}={})=>{
  const r=await fetcher(env.SUPABASE_URL+'/rest/v1/'+path,{method,headers:{apikey:env.SUPABASE_SERVICE_ROLE_KEY,Authorization:'Bearer '+env.SUPABASE_SERVICE_ROLE_KEY,'Content-Type':'application/json',Prefer:'return=representation'+(path.includes('on_conflict=')?',resolution=merge-duplicates':'')},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(20000)});
  if(!r.ok)throw Error('Base de avisos: HTTP '+r.status);return r.status===204?null:r.json();
 };
}
export async function listRouteSales(db, query, pageSize = 200) {
 const rows = [];
 let lastId;
 for (;;) {
  const cursor = lastId ? `&id=gt.${encodeURIComponent(lastId)}` : '';
  const page = await db(`${query}&order=id.asc&limit=${pageSize}${cursor}`);
  rows.push(...page);
  if (page.length < pageSize) return rows;
  const nextId = page.at(-1).id;
  if (!nextId || (lastId && nextId <= lastId)) throw Error('Cursor de avisos repetido');
  lastId = nextId;
 }
}

export async function routeNoticeCandidates(db, firstUnsentAt) {
 const inDeliveryOrder = (a, b) => (a.available_from || '').localeCompare(b.available_from || '')
  || Date.parse(a.created_at) - Date.parse(b.created_at) || a.id.localeCompare(b.id);
 const since = firstUnsentAt ? `&created_at=gte.${encodeURIComponent(firstUnsentAt)}` : '';
 const unsent = await listRouteSales(db, `route_sales?status=in.(pending,loaded)&telegram_message_id=is.null${since}`);
 const published = await listRouteSales(db, 'route_sales?status=in.(pending,loaded,cancelled)&telegram_message_id=not.is.null');
 const publishedIds = new Set(published.map(sale => sale.id));
 return [...unsent.filter(sale => !publishedIds.has(sale.id)).sort(inDeliveryOrder), ...published.sort(inDeliveryOrder)];
}

export async function deliverNotice(db,env,id,fetcher=fetch){
 const rows=await db('rpc/claim_route_sale_notice',{method:'POST',body:{p_id:id}});const sale=rows?.[0];
 if(!sale)return {attempted:false,sent:false,message:'Aviso en curso o requiere revisión'};
 const text=renderNotice(sale),fingerprint=await hash(text);
 if(fingerprint===sale.telegram_hash){await db('route_sales?id=eq.'+id,{method:'PATCH',body:{delivery_state:'idle'}});return {attempted:false,sent:true,messageId:sale.telegram_message_id,chatId:sale.telegram_chat_id};}
 const editing=!!sale.telegram_message_id;
 try{
  const r=await fetcher('https://api.telegram.org/bot'+env.LOGISTICS_TELEGRAM_BOT_TOKEN+'/'+(editing?'editMessageText':'sendMessage'),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({chat_id:sale.telegram_chat_id,message_id:editing?sale.telegram_message_id:undefined,text,parse_mode:'HTML',link_preview_options:{is_disabled:true}}),signal:AbortSignal.timeout(20000)});
  const d=await r.json();
  if(!d.ok&&!/message is not modified/i.test(d.description||'')){
   await db('route_sales?id=eq.'+id,{method:'PATCH',body:{delivery_state:'idle',last_error:'Telegram '+r.status}});
   return {attempted:true,sent:false,message:'Telegram rechazó el aviso'};
  }
  const messageId=d.result?.message_id||sale.telegram_message_id;
  await db('route_sales?id=eq.'+id,{method:'PATCH',body:{telegram_message_id:messageId,telegram_hash:fingerprint,delivery_state:'idle',last_error:null}});
  return {attempted:true,sent:true,messageId,chatId:sale.telegram_chat_id};
 }catch{
  await db('route_sales?id=eq.'+id,{method:'PATCH',body:{delivery_state:editing?'idle':'uncertain',last_error:'Resultado desconocido; verificar antes de reenviar'}});
  return {attempted:true,sent:false,message:'Resultado de Telegram pendiente de conciliación'};
 }
}
