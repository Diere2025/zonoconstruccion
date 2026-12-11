import {createClient} from '@supabase/supabase-js';

type TelegramJob={id:string;ticket_id:string;ticket_number:number|string;title:string;creator_name:string;priority:string;status?:string;chat_id:string;attempts:number;claim_token:string;telegram_message_id?:number|string|null};
type PendingIncident={id:string;number:number|string;title:string;priority:string;status:string;created_at?:string};
const priorities:Record<string,string>={low:'🟢 Baja',medium:'🟡 Media',high:'🟠 Alta',critical:'🔴 Crítica'};
const priorityDots:Record<string,string>={low:'🟢',medium:'🟡',high:'🟠',critical:'🔴'};
const statuses:Record<string,{header:string;label:string}>={
 new:{header:'🆕 Nueva incidencia',label:'🕒 Pendiente'},
 in_progress:{header:'🔧 Incidencia',label:'🔧 En atención'},
 waiting_requester:{header:'💬 Incidencia',label:'💬 Esperando respuesta'},
 waiting_validation:{header:'👀 Incidencia',label:'👀 En revisión por quien la generó'},
 closed:{header:'✅ Incidencia',label:'✅ Cerrada'},
 cancelled:{header:'⛔ Incidencia',label:'⛔ Cancelada'},
};
function telegramDb(){return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!,process.env.SUPABASE_SERVICE_ROLE_KEY!,{auth:{persistSession:false,autoRefreshToken:false},global:{fetch:(input,init)=>fetch(input,{...init,cache:'no-store'})}});}

/** Only call after verifying Telegram's existing webhook secret. This does not enable alerts. */
export async function captureSupportTelegramGroup(update:{message?:{text?:string;chat?:{id?:number|string;title?:string;type?:string}}},db?:any){
 const message=update.message,chat=message?.chat;
 if(!/^\/incidencias(?:@[a-z0-9_]+)?\s*$/i.test(message?.text||'')||!chat||!['group','supergroup'].includes(chat.type||'')||chat.title?.trim().toLowerCase()!=='incidencias'||!/^-[0-9]+$/.test(String(chat.id)))return false;
 const result=await (db||telegramDb()).from('support_telegram_candidates').upsert({chat_id:String(chat.id),title:chat.title,observed_at:new Date().toISOString()},{onConflict:'chat_id'});
 if(result.error)throw new Error('No se pudo registrar el grupo de incidencias.');
 return true;
}
function editMessageId(job:TelegramJob){
 const value=Number(job.telegram_message_id);
 return Number.isInteger(value)&&value>0?value:null;
}
export function supportTelegramMessage(job:TelegramJob){
 if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(job.ticket_id))throw new Error('Incidencia inválida para el aviso.');
 const link=`https://erp.zono.com.ar/incidencias/${job.ticket_id}`;
 const statusInfo=statuses[job.status||'new']||statuses.new;
 const text=[`${statusInfo.header} · INC-${String(job.ticket_number).padStart(6,'0')}`,job.title,`👤 Creada por: ${job.creator_name}`,`Prioridad: ${priorities[job.priority]||'Sin definir'}`,`Estado: ${statusInfo.label}`,`🔗 ${link}`].join('\n');
 const messageId=editMessageId(job);
 return {...(messageId?{message_id:messageId}:{}),chat_id:job.chat_id,text,link_preview_options:{is_disabled:true},reply_markup:{inline_keyboard:[[{text:'Abrir incidencia',url:link}]]}};
}

/** Called after ticket creation/updates and by keep-alive for SQL-created tickets, status edits, and retries. */
export async function dispatchSupportTelegram(ticketId?:string,dependencies:{db?:any;fetcher?:typeof fetch;token?:string}={}){
 const token=dependencies.token||process.env.SUPPORT_TELEGRAM_BOT_TOKEN?.trim()||process.env.LOGISTICS_TELEGRAM_BOT_TOKEN?.trim();
 if(process.env.SUPPORT_ENABLED==='false'||!token)return {configured:false,sent:0,failed:0};
 const db=dependencies.db||telegramDb();
 const fetcher=dependencies.fetcher||fetch;
 const claimed=await db.rpc('support_claim_telegram_jobs',{p_ticket:ticketId||null,p_limit:ticketId?1:3});
 if(claimed.error)throw new Error('No se pudo consultar la cola de avisos de incidencias.');
 let sent=0,failed=0;
 for(const job of (claimed.data||[]) as TelegramJob[]){
  const isEdit=editMessageId(job)!==null;
  const endpoint=isEdit?'editMessageText':'sendMessage';
  let patch:Record<string,unknown>;
  try{
   const response=await fetcher(`https://api.telegram.org/bot${token}/${endpoint}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(supportTelegramMessage(job)),signal:AbortSignal.timeout(8000)});
   const result=await response.json();
   if(response.ok&&result.ok&&(isEdit||Number.isInteger(result.result?.message_id))){
    patch=isEdit
     ?{state:'sent',sent_at:new Date().toISOString(),last_error:''}
     :{state:'sent',sent_at:new Date().toISOString(),telegram_message_id:result.result.message_id,last_error:''};
    sent++;
   }else if(result.ok===false){
    const description=String(result.description||'');
    if(isEdit&&Number(result.error_code)===400&&/message is not modified/i.test(description)){
     patch={state:'sent',sent_at:new Date().toISOString(),last_error:''};sent++;
    }else if(isEdit&&Number(result.error_code)===400&&/message to edit not found|message can't be edited|chat not found/i.test(description)){
     patch={state:'error',attempts:5,last_error:'El mensaje de Telegram ya no puede editarse.'};failed++;
    }else{
     const retryAfter=Math.min(86400,Math.max(30,Number(result.parameters?.retry_after)||60*Math.min(job.attempts,5)));
     patch={state:'error',next_attempt_at:new Date(Date.now()+retryAfter*1000).toISOString(),last_error:`Telegram rechazó ${isEdit?'la actualización del aviso':'el aviso'} (${Number(result.error_code)||response.status}). Revisar el destino y los permisos del bot.`};failed++;
    }
   }else if(isEdit){
    const retryAfter=Math.min(86400,Math.max(30,60*Math.min(job.attempts,5)));
    patch={state:'error',next_attempt_at:new Date(Date.now()+retryAfter*1000).toISOString(),last_error:'No se pudo confirmar la actualización del aviso en Telegram.'};failed++;
   }else{
    patch={state:'unknown',last_error:'Telegram no confirmó el envío. Revisar el chat antes de reenviar.'};failed++;
   }
  }catch{
   if(isEdit){
    const retryAfter=Math.min(86400,Math.max(30,60*Math.min(job.attempts,5)));
    patch={state:'error',next_attempt_at:new Date(Date.now()+retryAfter*1000).toISOString(),last_error:'No se pudo confirmar la actualización del aviso en Telegram.'};failed++;
   }else{
    patch={state:'unknown',last_error:'El envío quedó sin confirmación. Revisar Telegram antes de reenviar.'};failed++;
   }
  }
  const saved=await db.from('support_telegram_jobs').update(patch).eq('id',job.id).eq('claim_token',job.claim_token);
  if(saved.error)throw new Error('No se pudo registrar el resultado del aviso de incidencia.');
 }
 return {configured:true,sent,failed};
}

function escapeHtml(value:string){
 return value.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
}
function truncateTitle(title:string,max=90){
 const clean=title.replace(/\s+/g,' ').trim();
 return clean.length>max?`${clean.slice(0,max-1)}…`:clean;
}
function formatPendingLine(item:PendingIncident){
 if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(item.id))throw new Error('Incidencia inválida para el listado.');
 const dot=priorityDots[item.priority]||'⚪';
 const code=`INC-${String(item.number).padStart(6,'0')}`;
 const link=`https://erp.zono.com.ar/incidencias/${item.id}`;
 const tag=item.status==='in_progress'?' (En atención)':item.status==='waiting_requester'?' (Esperando respuesta)':'';
 return `• ${dot} <a href="${link}">${code}</a>${tag} — ${escapeHtml(truncateTitle(item.title))}`;
}
export function formatPendingSupportTelegramMessages(items:PendingIncident[]){
 const pending=items.filter(item=>item.status==='new'||item.status==='in_progress');
 const review=items.filter(item=>item.status==='waiting_validation'||item.status==='waiting_requester');
 if(!pending.length&&!review.length)return ['✅ No hay incidencias pendientes.'];
 const blocks:string[]=[];
 if(pending.length){
  blocks.push(`📋 <b>Incidencias pendientes (${pending.length})</b>`);
  for(const item of pending)blocks.push(formatPendingLine(item));
 }else{
  blocks.push('✅ No hay incidencias pendientes de atención.');
 }
 if(review.length){
  blocks.push('');
  blocks.push(`👀 <b>En revisión / Esperando respuesta (${review.length})</b>`);
  for(const item of review)blocks.push(formatPendingLine(item));
 }
 const chunks:string[]=[];
 let current='';
 for(const line of blocks){
  const next=current?`${current}\n${line}`:line;
  if(next.length>3800&&current){
   chunks.push(current);
   current=line;
  }else{
   current=next;
  }
 }
 if(current)chunks.push(current);
 return chunks;
}

/** Handles /pendientes in the configured Incidencias Telegram group. */
export async function handleSupportTelegramCommand(
 update:{message?:{text?:string;chat?:{id?:number|string;title?:string;type?:string};message_id?:number}},
 dependencies:{db?:any;fetcher?:typeof fetch;token?:string}={}
){
 const message=update.message,chat=message?.chat;
 if(!/^\/pendientes(?:@[a-z0-9_]+)?\s*$/i.test((message?.text||'').trim())||!chat?.id)return false;
 if(process.env.SUPPORT_ENABLED==='false')return false;
 const db=dependencies.db||telegramDb();
 const settings=await db.from('support_telegram_settings').select('enabled,chat_id').eq('id',true).maybeSingle();
 if(settings.error)throw new Error('No se pudo verificar la configuración del grupo de incidencias.');
 if(!settings.data?.enabled||String(settings.data.chat_id)!==String(chat.id))return false;
 const token=dependencies.token||process.env.SUPPORT_TELEGRAM_BOT_TOKEN?.trim()||process.env.LOGISTICS_TELEGRAM_BOT_TOKEN?.trim();
 if(!token)throw new Error('Falta el token de Telegram para incidencias.');
 const pending=await db.rpc('support_telegram_pending_incidents');
 if(pending.error)throw new Error('No se pudo consultar el listado de incidencias pendientes.');
 const chunks=formatPendingSupportTelegramMessages((pending.data||[]) as PendingIncident[]);
 const fetcher=dependencies.fetcher||fetch;
 for(let i=0;i<chunks.length;i++){
  const isLast=i===chunks.length-1;
  const response=await fetcher(`https://api.telegram.org/bot${token}/sendMessage`,{
   method:'POST',
   headers:{'Content-Type':'application/json'},
   body:JSON.stringify({
    chat_id:String(chat.id),
    text:chunks[i],
    parse_mode:'HTML',
    link_preview_options:{is_disabled:true},
    ...(i===0&&message?.message_id?{reply_to_message_id:message.message_id}:{}),
    ...(isLast?{reply_markup:{inline_keyboard:[[{text:'Ver incidencias en el ERP',url:'https://erp.zono.com.ar/incidencias'}]]}}:{}),
   }),
   signal:AbortSignal.timeout(10000),
  });
  const result=await response.json();
  if(!response.ok||!result.ok)throw new Error('Telegram rechazó el listado de pendientes.');
 }
 return true;
}
