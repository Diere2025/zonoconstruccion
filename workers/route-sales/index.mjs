import {HOURS,TIME_ZONE,scheduledSlot,isSaleConfirmation,trackedTicket,isZticketLink,createDb,deliverNotice,hash,dayAt,hasNewMessages,findExistingSale,evaluateNewSale,listRouteSales,routeNoticeCandidates,renderNotice} from './core.mjs';
import {interpret,transcribe} from './interpret.mjs';

function zticketBase(env){
 return String(env.ZTICKET_BASE_URL||'https://zticket.zono.com.ar').replace(/\/+$/,'');
}
async function whaticket(env,path,params={}){
 const u=new URL('https://api.whaticket.com/api/v1'+path);
 for(const [k,v] of Object.entries(params))if(v!==undefined)u.searchParams.set(k,String(v));
 const r=await fetch(u,{headers:{Authorization:'Bearer '+env.WHATICKET_AUDIT_TOKEN},signal:AbortSignal.timeout(25000)});
 if(!r.ok)throw Error('Whaticket HTTP '+r.status);return r.json();
}
async function zticket(env,path,params={}){
 const u=new URL(zticketBase(env)+'/integration/v1'+path);
 for(const [k,v] of Object.entries(params))if(v!==undefined)u.searchParams.set(k,String(v));
 const r=await fetch(u,{headers:{Authorization:'Bearer '+env.ZTICKET_INTEGRATION_TOKEN},signal:AbortSignal.timeout(25000)});
 if(!r.ok)throw Error('ZTicket HTTP '+r.status);return r.json();
}
function lineDigits(value){
 return String(value||'').replace(/\D/g,'');
}
function isActiveZticketLine(connectionExternalId,activeLineTails){
 if(!activeLineTails||!activeLineTails.size)return false;
 const digits=lineDigits(connectionExternalId);
 if(digits.length<8)return false;
 return activeLineTails.has(digits.slice(-8));
}
async function loadActiveZticketLineTails(env){
 if(!env.ZTICKET_INTEGRATION_TOKEN)return new Set();
 const list=await zticket(env,'/whatsapps');
 const tails=new Set();
 for(const w of Array.isArray(list)?list:[]){
  if(!w.active)continue;
  const digits=lineDigits(w.number);
  if(digits.length>=8)tails.add(digits.slice(-8));
 }
 return tails;
}
async function messagesFor(env,id,confirmationFrom,deadline,provider='whaticket'){
 const api=provider==='zticket'?zticket:whaticket;
 const messages=[];let cursor;
 for(let page=0;page<12;page++){
  if(Date.now()>=deadline)throw Error('Historial diferido por tiempo de ejecución');
  const d=await api(env,`/tickets/${id}/messages`,{cursor:cursor?.createdAt,cursorId:cursor?.id,direction:cursor?'before':undefined});
  const batch=d.messages||[];messages.unshift(...batch);
  if(confirmationFrom&&(batch.some(m=>!m.isDeleted&&!m.isNote&&isSaleConfirmation(m)&&Date.parse(m.createdAt)>=confirmationFrom)))confirmationFrom=null;
  if(confirmationFrom&&(!d.hasMoreBefore||!batch.length||Date.parse(batch[0].createdAt)<confirmationFrom))return {messages:[],complete:true};
  if(!d.hasMoreBefore)return {messages,complete:true};
  if(!batch.length||cursor?.id===batch[0].id)throw Error('Paginación incompleta');cursor=batch[0];
 }
 return {messages,complete:false};
}
async function recentTicketsWhaticket(env,source,through,summary,activeZticketTails){
 const floor=Math.max(Date.parse(source.detect_from),Date.parse(source.scanned_through)-120000);
 const tickets=new Map();let cursor;
 for(let page=0;page<60;page++){
  if(Date.now()>=through+180000)throw Error('La lectura de Whaticket se retomará en la próxima ejecución');
  const data=await whaticket(env,'/tickets',{status:'open,pending,closed',userIds:source.whaticket_user_id,cursorUpdatedAt:cursor?.updatedAt,cursorId:cursor?.id});
  const batch=data.tickets||[];
  const last=batch.at(-1);
  summary.scanned+=batch.length;
  for(const ticket of batch){
   const at=Date.parse(ticket.updatedAt);
   if(!ticket.isGroup&&ticket.userId===source.whaticket_user_id&&at>=floor&&at<=through){
    if(isActiveZticketLine(ticket.connectionExternalId,activeZticketTails))continue;
    tickets.set(ticket.id,trackedTicket(ticket,'whaticket'));
   }
  }
  if(!data.hasMore||!last||Date.parse(last.updatedAt)<floor)return tickets;
  if(cursor?.id===last.id)throw Error('Cursor de Whaticket repetido');
  cursor=last;
 }
 throw Error('No se pudo completar el índice de Whaticket');
}
async function recentTicketsZticket(env,source,through,summary){
 const baseFloor=source.zticket_scanned_through||source.scanned_through||source.detect_from;
 const floor=Math.max(Date.parse(source.detect_from),Date.parse(baseFloor)-120000);
 const tickets=new Map();let cursor;
 for(let page=0;page<60;page++){
  if(Date.now()>=through+180000)throw Error('La lectura de ZTicket se retomará en la próxima ejecución');
  const data=await zticket(env,'/tickets',{status:'open,pending,closed',userIds:source.zticket_user_id,onlyActiveLines:'true',cursorUpdatedAt:cursor?.updatedAt,cursorId:cursor?.id});
  const batch=data.tickets||[];
  const last=batch.at(-1);
  summary.scanned+=batch.length;
  for(const ticket of batch){
   const at=Date.parse(ticket.updatedAt);
   if(!ticket.isGroup&&String(ticket.userId)===String(source.zticket_user_id)&&ticket.whatsapp?.active&&at>=floor&&at<=through){
    tickets.set(ticket.id,trackedTicket(ticket,'zticket'));
   }
  }
  if(!data.hasMore||!last||Date.parse(last.updatedAt)<floor)return tickets;
  if(cursor?.id===last.id)throw Error('Cursor de ZTicket repetido');
  cursor=last;
 }
 throw Error('No se pudo completar el índice de ZTicket');
}
export async function execute(env,{key,preview=false}){
 const db=createDb(env),config=(await db('route_sales_config?id=eq.true'))?.[0];
 if(!config)throw Error('Configuración ausente');
 if(!preview&&!config.enabled)return {skipped:true,reason:'Automatización desactivada'};
 const sources=await db('route_sales_sources?enabled=eq.true&order=seller_id.asc');
 if(!sources.length)throw Error('Faltan las cuentas de Whaticket');
 const bySeller=new Map(sources.map(source=>[source.seller_id,source]));
 const runId=await db('rpc/claim_route_sales_run',{method:'POST',body:{p_key:key}});
 if(!runId)return {skipped:true};
 const summary={scanned:0,discovered:0,tagged:0,interpreted:0,review:0,sent:0,errors:0,preview,proposals:[],failures:[],sellers:{}};
 const started=Date.now();
 const stopProcessing=started+7*60000;
 const stopDelivering=started+9*60000;
 try{
  const active=new Date(started).getUTCMinutes()<10
   ? await listRouteSales(db,'route_sales?status=in.(pending,review)&ticket_id=not.is.null&select=id,ticket_id,seller_id,source,whaticket_link') : [];
  let activeZticketTails=new Set();
  if(env.ZTICKET_INTEGRATION_TOKEN){
   try{
    activeZticketTails=await loadActiveZticketLineTails(env);
   }catch(error){
    summary.errors++;
    summary.failures.push({seller:'ZTicket',error:String(error.message).slice(0,200)});
   }
  }
  const previews=[];
  for(const source of sources){
   const metric={discovered:0,discoveredZticket:0,tagged:0,read:0,interpreted:0};
   summary.sellers[source.seller_name]=metric;
   if(source.whaticket_user_id){
    try{
     const tickets=await recentTicketsWhaticket(env,source,started,summary,activeZticketTails);
     // Recheck known open Whaticket sales hourly even if transferred or stripped of their tag.
     for(const sale of active){
      const saleIsZticket=sale.source==='zticket'||isZticketLink(sale.whaticket_link);
      if(!saleIsZticket&&sale.seller_id===source.seller_id&&!tickets.has(sale.ticket_id)){
       tickets.set(sale.ticket_id,{ticket_id:sale.ticket_id,tagged:false,provider:'whaticket'});
      }
     }
     const found=[...tickets.values()];
     metric.discovered+=found.length;
     metric.tagged+=found.filter(ticket=>ticket.tagged).length;
     summary.discovered+=found.length;
     summary.tagged+=found.filter(ticket=>ticket.tagged).length;
     if(preview)previews.push(...found.map(ticket=>({...ticket,seller_id:source.seller_id,attempts:0})));
     else await db('rpc/record_route_sales_scan',{method:'POST',body:{p_seller_id:source.seller_id,p_through:new Date(started).toISOString(),p_tickets:found,p_provider:'whaticket'}});
    }catch(error){
     summary.errors++;
     summary.failures.push({seller:source.seller_name,provider:'whaticket',error:String(error.message).slice(0,200)});
    }
   }
   if(env.ZTICKET_INTEGRATION_TOKEN&&source.zticket_user_id){
    try{
     const tickets=await recentTicketsZticket(env,source,started,summary);
     for(const sale of active){
      const saleIsZticket=sale.source==='zticket'||isZticketLink(sale.whaticket_link);
      if(saleIsZticket&&sale.seller_id===source.seller_id&&!tickets.has(sale.ticket_id)){
       tickets.set(sale.ticket_id,{ticket_id:sale.ticket_id,tagged:false,provider:'zticket'});
      }
     }
     const found=[...tickets.values()];
     metric.discovered+=found.length;
     metric.discoveredZticket+=found.length;
     metric.tagged+=found.filter(ticket=>ticket.tagged).length;
     summary.discovered+=found.length;
     summary.tagged+=found.filter(ticket=>ticket.tagged).length;
     if(preview)previews.push(...found.map(ticket=>({...ticket,seller_id:source.seller_id,attempts:0})));
     else await db('rpc/record_route_sales_scan',{method:'POST',body:{p_seller_id:source.seller_id,p_through:new Date(started).toISOString(),p_tickets:found,p_provider:'zticket'}});
    }catch(error){
     summary.errors++;
     summary.failures.push({seller:source.seller_name,provider:'zticket',error:String(error.message).slice(0,200)});
    }
   }
  }
  const dedupedPreviews=preview?[...new Map(previews.map(item=>[item.ticket_id,item])).values()]:[];
  const sellerFilter=encodeURIComponent(sources.map(source=>source.seller_id).join(','));
  const queue=preview?dedupedPreviews:await db('route_sales_pending_chats?seller_id=in.('+sellerFilter+')&available_at=lte.'+encodeURIComponent(new Date().toISOString())+'&order=first_seen_at.asc,ticket_id.asc&limit=120');
  summary.queueRead=queue.length;
  for(const item of queue){
   if(Date.now()>=stopProcessing){summary.deferred=true;break;}
   const id=item.ticket_id,source=bySeller.get(item.seller_id);
   if(!source)continue;
   const provider=item.provider==='zticket'&&env.ZTICKET_INTEGRATION_TOKEN?'zticket':'whaticket';
   const metric=summary.sellers[source.seller_name];
   const queueRow='route_sales_pending_chats?ticket_id=eq.'+encodeURIComponent(id);
   let retry=false;
   try{
    const existing=await db('route_sales?ticket_id=eq.'+id);
    const activeExisting=existing.filter(s=>s.status==='pending'||s.status==='review');
    const from=Date.parse(source.detect_from);
    const lastClosedAt=existing.length?Math.max(...existing.map(s=>Math.max(Date.parse(s.created_at)||0,Date.parse(s.updated_at)||0))):0;
    const confirmationFrom=!item.tagged&&!activeExisting.length
     ? Math.max(from,lastClosedAt,Date.parse(item.first_seen_at||new Date(started).toISOString())-24*3600000)
     : null;
    const history=await messagesFor(env,id,confirmationFrom,stopProcessing,provider);
    metric.read++;
    const messages=history.messages.filter(m=>!m.isDeleted&&!m.isNote).map(m=>({id:m.id,createdAt:m.createdAt,fromMe:m.fromMe,body:m.body||'',mediaType:m.mediaType,mediaUrl:m.mediaUrl}));
    if(!messages.length)continue;
    // Preserve the seller/user-reviewed baseline unless actual newer messages
    // exist. Historical AI interpretation must never overwrite adjudicated dates.
    if(!hasNewMessages(messages,existing)&&!existing.some(s=>s.status==='review'))continue;
    const cache=(await db('route_sales_chats?ticket_id=eq.'+id))?.[0];
    const fingerprint=await hash(JSON.stringify(messages.map(m=>[m.id,m.body,m.mediaType])));
    if(fingerprint===cache?.input_hash)continue;
    const transcripts=cache?.audio_transcripts||{};
    let missing=false;const audioProblems=[];
    for(const m of messages){
     if(/audio|ptt/i.test(m.mediaType||'')){
      if(Date.now()>=stopProcessing-90000){
       if(!preview)await db('route_sales_chats?on_conflict=ticket_id',{method:'POST',body:{ticket_id:id,audio_transcripts:transcripts,last_error:'Audio pendiente por tiempo de ejecución'}});
       throw Error('Tiempo máximo de audio; se retomará en el próximo chequeo');
      }
      try{transcripts[m.id] ||= await transcribe(env,m);m.body='[Audio transcrito] '+transcripts[m.id];}catch(error){m.body='[Audio no disponible]';missing=true;audioProblems.push(String(error.message));}
     }
     delete m.mediaUrl;
    }
    const sales=await interpret(env,{messages,existing,model:config.model});summary.interpreted++;metric.interpreted++;
    retry=missing;
    if(preview)summary.proposals.push({ticket_id:id,provider,complete:history.complete,missingAudio:missing,sales});
    let owner;
    const minEvidenceAt=existing.length?Math.max(from,...existing.map(x=>Math.max(Date.parse(x.created_at)||0,Date.parse(x.updated_at)||0))):from;
    for(const s of sales){
     const old=findExistingSale(existing,s.sale_key);
     if(old?.status==='loaded'||old?.status==='cancelled')continue;
     if(!old&&activeExisting.length){summary.review++;continue;}
     if(!old){
      const decision=evaluateNewSale(s,{messages,existing,detectFrom:from,now:new Date(started)});
      if(decision.action==='skip')continue;
      if(decision.action==='review')s.status='review';
      if(provider==='zticket'){
       owner??=await zticket(env,'/tickets/'+id);
       if(!owner.whatsapp?.active||String(owner.userId)!==String(source.zticket_user_id))continue;
      }else{
       owner??=await whaticket(env,'/tickets/'+id);
       if((owner.ticket||owner).userId!==source.whaticket_user_id)continue;
      }
     }
     // Never auto-publish a second identity while a chat has an existing sale.
     if(!history.complete&&!messages.some(m=>isSaleConfirmation(m)&&Date.parse(m.createdAt)>=minEvidenceAt))s.status='review';
     if(s.status==='review')summary.review++;
     if(preview)continue;
     const chatLink=provider==='zticket'?`${zticketBase(env)}/tickets/${id}`:'https://app.whaticket.com/tickets/'+id;
     const value={source:provider,source_key:old?.source_key||s.sale_key,ticket_id:id,seller_id:old?.seller_id||source.seller_id,seller_name:old?.seller_name||source.seller_name,
      summary:s.summary,locality:s.locality,date_label:s.date_label,available_from:s.available_from,
      availability_uncertain:s.availability_uncertain,evidence_ids:s.evidence_ids,status:s.status,
      whaticket_link:chatLink,updated_at:new Date().toISOString()};
     const saved=await db('rpc/upsert_detected_route_sale',{method:'POST',body:{p_sale:value}});
     if(!saved)summary.review++;
    }
    if(!preview)await db('route_sales_chats?on_conflict=ticket_id',{method:'POST',body:{ticket_id:id,input_hash:missing?null:fingerprint,analysis:sales,audio_transcripts:transcripts,last_error:missing?'Audio pendiente: '+[...new Set(audioProblems)].join('; ').slice(0,150):null,checked_at:new Date().toISOString()}});
   }catch(error){
    retry=true;
    const held=/Interpretación IA incompleta|Evidencia inexistente|Identidad de venta|Fecha inválida|Resumen demasiado largo|Venta incompleta|Venta duplicada/.test(error.message);
    if(held)summary.review++;else summary.errors++;
    summary.failures.push({ticket_id:id,provider,held,error:String(error.message).slice(0,200)});
    if(!preview)await db('route_sales_chats?on_conflict=ticket_id',{method:'POST',body:{ticket_id:id,last_error:String(error.message).slice(0,200),checked_at:new Date().toISOString()}});
   }finally{
    if(!preview){
     if(retry){
      const attempts=item.attempts+1,minutes=Math.min(120,10*2**Math.min(attempts-1,4));
      await db(queueRow,{method:'PATCH',body:{attempts,available_at:new Date(Date.now()+minutes*60000).toISOString()}});
     }else await db(queueRow,{method:'DELETE'});
    }
   }
   await db('route_sales_runs?id=eq.'+runId,{method:'PATCH',body:{summary}});
  }
  if(!preview){
   const notices=await routeNoticeCandidates(db,env.ROUTE_SALES_UNSENT_FROM);
   summary.noticeCandidates=notices.length;
   summary.noticesUnsent=notices.filter(sale=>!sale.telegram_message_id).length;
   for(const sale of notices){
    if(Date.now()>=stopDelivering){summary.deliveryDeferred=true;break;}
    if(sale.delivery_state==='idle'&&sale.telegram_message_id&&sale.telegram_hash===await hash(renderNotice(sale)))continue;
    const result=await deliverNotice(db,env,sale.id);
    if(result.attempted&&result.sent)summary.sent++;
    if(result.attempted&&!result.sent)summary.errors++;
    if(result.attempted)await new Promise(r=>setTimeout(r,3200));
   }
  }
  await db('route_sales_runs?id=eq.'+runId,{method:'PATCH',body:{status:summary.errors?'attention':'completed',finished_at:new Date().toISOString(),summary}});
  return {success:summary.errors===0,id:runId,...summary};
 }catch(error){await db('route_sales_runs?id=eq.'+runId,{method:'PATCH',body:{status:'failed',finished_at:new Date().toISOString(),summary,error:String(error.message).slice(0,500)}});throw error;}
}
export default {
 async scheduled(event,env){
  const {weekday,allowed}=scheduledSlot(event.scheduledTime);
  if(!allowed)return;
  const config=(await createDb(env)('route_sales_config?id=eq.true'))?.[0];
  if(!config?.weekdays?.includes(weekday))return;
  const r=await execute(env,{key:'cron:'+event.scheduledTime});if(r.success===false)throw Error('Revisión con errores: '+r.id);
 },
 async fetch(request,env){
  if(!env.CONTROL_TOKEN||request.headers.get('authorization')!=='Bearer '+env.CONTROL_TOKEN)return new Response('Unauthorized',{status:401});
  const url=new URL(request.url),db=createDb(env);
  try{
   if(request.method==='GET'&&url.pathname==='/status')return Response.json({timezone:TIME_ZONE,hours:HOURS,saturdayLast:'23:00',weekdays:'lunes a sábado',today:dayAt(),aiProvider:env.GEMINI_API_KEY?'gemini':'openai',zticketEnabled:Boolean(env.ZTICKET_INTEGRATION_TOKEN),sellers:await db('route_sales_sources?enabled=eq.true&select=seller_name,scanned_through,zticket_user_id,zticket_scanned_through&order=seller_name.asc'),runs:await db('route_sales_runs?order=started_at.desc&limit=10'),review:await db('route_sales?or=(status.eq.review,delivery_state.eq.uncertain)&select=id,ticket_id,last_error'),chatErrors:await db('route_sales_chats?last_error=not.is.null&select=ticket_id,last_error')});
   if(request.method==='POST'&&['/preview','/run'].includes(url.pathname))return Response.json(await execute(env,{key:'manual:'+crypto.randomUUID(),preview:url.pathname==='/preview'}));
   if(request.method==='POST'&&url.pathname==='/audio-check'){
    const {ticket_id}=await request.json();const known=await db('route_sales?ticket_id=eq.'+encodeURIComponent(ticket_id)+'&limit=1');if(!known.length)return new Response('Not found',{status:404});
    const useZticket=Boolean(env.ZTICKET_INTEGRATION_TOKEN&&(known[0].source==='zticket'||isZticketLink(known[0].whaticket_link)));
    const data=await (useZticket?zticket:whaticket)(env,`/tickets/${ticket_id}/messages`);const audio=data.messages?.find(m=>/audio|ptt/i.test(m.mediaType||'')&&m.mediaUrl);
    if(!audio)return Response.json({audio:false});
    const text=await transcribe(env,audio);return Response.json({audio:true,characters:text.length});
   }
   // Brief capture for channels other than Whaticket/ZTicket. Protected server-to-server API.
   if(request.method==='POST'&&url.pathname==='/manual'){
    const v=await request.json();if(!v.key||!v.summary||!v.locality||!v.date_label)return new Response('Faltan datos',{status:400});
    const config=(await db('route_sales_config?id=eq.true'))?.[0];
    const old=await db('route_sales?source_key=eq.'+encodeURIComponent('manual:'+v.key));if(old.length)return Response.json({id:old[0].id,duplicate:true});
    const created=await db('route_sales',{method:'POST',body:{source:'manual',source_key:'manual:'+v.key,seller_id:config.seller_id,seller_name:config.seller_name,summary:String(v.summary).slice(0,180),locality:String(v.locality).slice(0,100),date_label:String(v.date_label).slice(0,200),available_from:v.available_from||null,status:'pending'}});
    return Response.json({id:created[0].id});
   }
   return new Response('Not found',{status:404});
  }catch(error){return Response.json({error:String(error.message)},{status:500});}
 }
};
