const {test}=require('node:test');const assert=require('node:assert/strict');
const core=import('../workers/route-sales/core.mjs');
const uuid='00000000-0000-4000-8000-000000000001';
const sale={id:uuid,summary:'Termo 50 <script>',locality:'Cañuelas',date_label:'05/11 al 06/11',available_from:'2026-11-05',seller_name:'Jazmín',status:'pending',whaticket_link:'https://app.whaticket.com/tickets/'+uuid,telegram_chat_id:'-1002044363540',telegram_message_id:null};
test('Buenos Aires, mañana y fechas sin depender del idioma',async()=>{const c=await core;assert.equal(c.dayAt(new Date('2026-11-05T01:00:00Z')),'2026-11-04');assert.equal(c.tomorrow(new Date('2026-11-05T01:00:00Z')),'2026-11-05');assert.equal(c.displayDate('2026-11-05'),'05/11');assert.equal(c.tomorrow(new Date('2026-12-31T15:00:00Z')),'2027-01-01');});
test('tres líneas, escape y colores por disponibilidad, no por Express',async()=>{const c=await core;const now=new Date('2026-11-04T15:00:00Z');let text=c.renderNotice(sale,now);assert.equal(text.split('\n').length,3);assert.ok(text.startsWith('✅ <b>Cañuelas · '));assert.ok(text.includes('⏳ <b>PENDIENTE DE CARGA</b>')); assert.ok(text.includes('&lt;script&gt;'));assert.ok(c.renderNotice({...sale,available_from:'2026-11-06'},now).startsWith('🔴'));assert.ok(c.renderNotice({...sale,status:'loaded',order_code:'JS123'},now).includes('📦 <b>CARGADO · JS123</b>'));assert.ok(!c.renderNotice({...sale,whaticket_link:'https://evil.test/tickets/'+uuid},now).includes('href'));});
test('evidencias reales e identidad estable para correcciones',async()=>{const c=await core;const s={sale_key:'bootstrap:'+uuid,summary:'Termo 50',locality:'Cañuelas',date_label:'05/11',available_from:'2026-11-05',status:'pending',evidence_ids:['m1']};assert.throws(()=>c.validateSale(s,[{id:'m1'}]),/Identidad/);assert.equal(c.validateSale(s,[{id:'m1'}],[{source_key:s.sale_key}]),s);assert.throws(()=>c.validateSale({...s,evidence_ids:['inventado']},[{id:'m1'}],[{source_key:s.sale_key}]),/Evidencia/);});
test('horarios de Buenos Aires: primera revisión a las 09:00, noche cada 30 minutos y domingo excluido',async()=>{
 const {CRONS,HOURS,scheduledSlot}=await core;
 const config=require('node:fs').readFileSync(require('node:path').join(__dirname,'../workers/route-sales/wrangler.toml'),'utf8');
 assert.deepEqual(Array.from(config.matchAll(/^\s*"([^"]+)",?$/gm),match=>match[1]),CRONS);
 assert.equal(HOURS.length,69);assert.equal(HOURS[0],'09:00');assert.equal(HOURS[59],'18:50');assert.equal(HOURS[60],'19:00');assert.equal(HOURS.at(-1),'23:00');
 const allowed=utc=>scheduledSlot(Date.parse(utc)).allowed;
 assert.equal(allowed('2026-12-07T12:00Z'),true);
 assert.equal(allowed('2026-12-07T21:50Z'),true);
 assert.equal(allowed('2026-12-07T22:10Z'),false);
 assert.equal(allowed('2026-12-08T02:00Z'),true);
 assert.equal(allowed('2026-12-06T02:00Z'),true);
 assert.equal(allowed('2026-12-06T12:00Z'),false);
 assert.equal(allowed('2026-12-07T02:00Z'),false);
});
test('la lectura de avisos continúa después de 1.000 registros y conserva un aviso por ID',async()=>{
 const {routeNoticeCandidates}=await core;
 const unsent=Array.from({length:1050},(_,i)=>({id:String(i).padStart(4,'0')}));
 const published={...unsent.at(-1),telegram_message_id:3};
 const result=await routeNoticeCandidates(async query=>{
  const params=new URLSearchParams(query.split('?')[1]),after=params.get('id')?.slice(3)||'';
  const rows=params.get('telegram_message_id')==='is.null'?unsent:[published];
  return rows.filter(row=>row.id>after).slice(0,Number(params.get('limit')));
 });
 assert.equal(result.length,1050);assert.equal(result.at(-1).telegram_message_id,3);
});
test('número de aviso precede localidad y se conserva al cargar el código ERP',async()=>{const c=await core;const pending=c.renderNotice({...sale,notice_number:12});const loaded=c.renderNotice({...sale,notice_number:12,status:'loaded',order_code:'JS123'});assert.ok(pending.includes('<b>12. Cañuelas · '));assert.ok(loaded.includes('<b>12. Cañuelas · '));assert.ok(loaded.includes('CARGADO · JS123'));assert.equal(pending.split('\n').length,3);assert.ok(!c.renderNotice({...sale,notice_number:-1}).includes('-1.'));});
test('colores contra próximo reparto: viernes a sábado y sábado a lunes, con zona Buenos Aires',async()=>{const c=await core;assert.equal(c.nextDeliveryDay(new Date('2026-11-06T15:00:00Z')),'2026-11-07');assert.equal(c.nextDeliveryDay(new Date('2026-11-07T15:00:00Z')),'2026-11-09');assert.equal(c.nextDeliveryDay(new Date('2026-11-08T01:00:00Z')),'2026-11-09');assert.equal(c.nextDeliveryDay(new Date('2026-11-08T15:00:00Z')),'2026-11-09');const saturday=new Date('2026-11-07T15:00:00Z');assert.ok(c.renderNotice({...sale,available_from:'2026-11-09'},saturday).startsWith('✅'));assert.ok(c.renderNotice({...sale,available_from:'2026-11-10'},saturday).startsWith('🔴'));});
test('muestra entrega escueta sin fecha de compra ni relleno de coordinar/confirmar',async()=>{const c=await core;const now=new Date('2026-11-04T15:00:00Z');assert.equal(c.deliveryLabel({...sale,date_label:'04/11 (compra) / 07/11 (entrega prevista)'},now),'07/11');assert.equal(c.deliveryLabel({...sale,date_label:'04/11 a coordinar / lo antes posible',available_from:'2026-11-04'},now),'Lo antes posible');assert.equal(c.deliveryLabel({...sale,date_label:'Lo antes posible; coordinar entrega',available_from:'2026-11-04',availability_uncertain:true},new Date('2026-11-07T15:00:00Z')),'Lo antes posible');assert.equal(c.deliveryLabel({...sale,date_label:'A coordinar',available_from:'2026-11-09'},now),'Desde 09/11');assert.equal(c.deliveryLabel({...sale,date_label:'09/11 después de las 14:30',available_from:'2026-11-09'},now),'09/11 después de las 14:30');});
test('no reemplaza una fecha adjudicada al releer mensajes viejos o agradecimientos',async()=>{const c=await core;const existing=[{updated_at:'2026-11-04T20:00:00+00:00'}];assert.equal(c.hasNewMessages([{createdAt:'2026-11-04T19:00:00Z',body:'Desde 09/11'}],existing),false);assert.equal(c.hasNewMessages([{createdAt:'2026-11-04T21:00:00Z',body:'Gracias!'}],existing),false);assert.equal(c.hasNewMessages([{createdAt:'2026-11-04T21:00:00Z',body:'Ahora puedo recibir desde el 06/11'}],existing),true);});
test('fecha inconsistente queda en revisión y el resumen del kit queda compacto',async()=>{const c=await core;const s={sale_key:'m1',summary:'Kit BioFort Autolimpiable 700L con cámara de lodos, desengrasadora y 3 caños',locality:'La Plata',date_label:'Sábado 09/11',available_from:'2026-11-07',status:'pending',evidence_ids:['m1']};c.validateSale(s,[{id:'m1',body:'La Plata'}]);assert.equal(s.status,'review');assert.equal(c.compactSummary(s.summary),'Kit bio autolimpiable 700+desengrasadora+caños');assert.equal(c.formatLabel('7/11 desde las 8hs'),'07/11 desde las 08:00');});
function fakeDb(initial){let state={...initial};return {get state(){return state;},async db(path,options){if(path==='rpc/claim_route_sale_notice'){if(state.delivery_state&&state.delivery_state!=='idle')return [];state.delivery_state=state.telegram_message_id?'editing':'sending';return [{...state}];}if(options?.method==='PATCH'){Object.assign(state,options.body);return [state];}throw Error('Unexpected DB '+path);}};}
test('un envío y luego edición del mismo aviso al cargar ERP',async()=>{const c=await core;const f=fakeDb(sale),calls=[];const fetcher=async(url,options)=>{calls.push({url,body:JSON.parse(options.body)});return Response.json({ok:true,result:{message_id:101}});};await c.deliverNotice(f.db,{},sale.id,fetcher);assert.equal(f.state.telegram_message_id,101);f.state.status='loaded';f.state.order_code='JS123';await c.deliverNotice(f.db,{},sale.id,fetcher);assert.ok(calls[0].url.endsWith('/sendMessage'));assert.ok(calls[1].url.endsWith('/editMessageText'));assert.equal(calls[1].body.message_id,101);await c.deliverNotice(f.db,{},sale.id,fetcher);assert.equal(calls.length,2);});
test('al cargar se quita la línea de vendedor y Whaticket del aviso', async () => {
  const { renderNotice } = await core;
  const pending = renderNotice(sale);
  assert.match(pending, /Jazmín.*Abrir Whaticket/);
  const loaded = renderNotice({ ...sale, status: 'loaded', order_code: 'JS123' });
  assert.equal(loaded.split('\n').length, 2);
  assert.doesNotMatch(loaded, /Jazmín|Whaticket|href=/);
  assert.match(loaded, /CARGADO · JS123<\/b> · 🚚 /);
});
test('timeout de envío queda incierto, no repite mensaje',async()=>{const c=await core;const f=fakeDb(sale);let calls=0;const fetcher=async()=>{calls++;throw Error('timeout');};const result=await c.deliverNotice(f.db,{},sale.id,fetcher);assert.equal(result.sent,false);assert.equal(f.state.delivery_state,'uncertain');await c.deliverNotice(f.db,{},sale.id,fetcher);assert.equal(calls,1);});
test('rechazo explícito permite reintento; edición borrada no genera mensaje nuevo',async()=>{const c=await core;const f=fakeDb({...sale,telegram_message_id:25});let url;await c.deliverNotice(f.db,{},sale.id,async(u)=>{url=u;return Response.json({ok:false,description:'message to edit not found'},{status:400});});assert.ok(url.endsWith('/editMessageText'));assert.equal(f.state.telegram_message_id,25);assert.equal(f.state.delivery_state,'idle');});
test('IA rechazada o salida incompleta no se interpreta como venta',async()=>{const {interpret}=await import('../workers/route-sales/interpret.mjs');const messages=[{id:'m1',body:'Hola'}];await assert.rejects(()=>interpret({},{messages,existing:[],model:'test'},async()=>new Response('',{status:403})),/HTTP 403/);await assert.rejects(()=>interpret({},{messages,existing:[],model:'test'},async()=>Response.json({status:'incomplete'})),/incompleta/);});
test('audio usa redirección compatible con Cloudflare y no permite hosts arbitrarios',async()=>{const {transcribe}=await import('../workers/route-sales/interpret.mjs');let calls=0;const fetcher=async(url,options)=>{calls++;if(calls===1){assert.equal(options.redirect,'manual');return new Response(new Blob(['test'],{type:'audio/ogg'}));}assert.ok(String(url).endsWith('/audio/transcriptions'));return Response.json({text:'Hola'});};assert.equal(await transcribe({OPENAI_API_KEY:'test'},{mediaUrl:'https://storage.googleapis.com/whaticket-media/test.ogg'},fetcher),'Hola');assert.equal(calls,2);await assert.rejects(()=>transcribe({},{mediaUrl:'https://evil.test/audio'},fetcher),/fuera/);assert.equal(calls,2);});
test('audio no sigue redirecciones ni descarga archivos excesivos',async()=>{const {transcribe}=await import('../workers/route-sales/interpret.mjs');const m={mediaUrl:'https://storage.googleapis.com/whaticket-media/test.ogg'};await assert.rejects(()=>transcribe({},m,async()=>new Response('',{status:302})),/inaccesible/);await assert.rejects(()=>transcribe({},m,async()=>new Response('',{headers:{'content-length':'25000000'}})),/grande/);});
test('acepta localidades con abreviaturas y prefijos habituales pero frena localidades ausentes',async()=>{
 const {validateSale,localityInEvidence}=await core;
 assert.equal(localityInEvidence('CABA, barrio Villa Luro','Virgilio 844. Localidad / Barrio: V. Luro. CABA'),true);
 assert.equal(localityInEvidence('General Rodriguez','BARRIO FIGUEROA ALCORTA. G. RODRIGUEZ'),true);
 assert.equal(localityInEvidence('Ingeniero Maschwitz','Soy de Ing. Maschwitz'),true);
 assert.equal(localityInEvidence('CABA','Envío a Capital Federal'),true);
 assert.equal(localityInEvidence('La Plata','https://maps.app.goo.gl/abc123'),false);
 assert.equal(localityInEvidence('Quilmes','Vivo en Bernal'),false);
 const s1={sale_key:'m1',summary:'Tanque 1000L',locality:'CABA, barrio Villa Luro',date_label:'15/12 al 18/12',available_from:'2026-12-15',status:'pending',evidence_ids:['m1']};
 validateSale(s1,[{id:'m1',body:'V. Luro. CABA'}]);
 assert.equal(s1.status,'pending');
 const s2={sale_key:'m1',summary:'Tanque 500L',locality:'General Rodriguez',date_label:'Lo antes posible',available_from:'2026-12-14',status:'pending',evidence_ids:['m1']};
 validateSale(s2,[{id:'m1',body:'BARRIO FIGUEROA ALCORTA. G. RODRIGUEZ'}]);
 assert.equal(s2.status,'pending');
 const s3={sale_key:'m1',summary:'Tanque 500L',locality:'La Plata',date_label:'15/12',available_from:'2026-12-15',status:'pending',evidence_ids:['m1']};
 validateSale(s3,[{id:'m1',body:'Te paso la ubicación por link'}]);
 assert.equal(s3.status,'review');
});
test('recompras en chats con ventas cargadas usan el cierre más reciente como umbral',async()=>{
 const {hasNewMessages}=await core;
 const closed=[
  {status:'loaded',created_at:'2026-11-17T15:32:00Z',updated_at:'2026-11-17T19:31:00Z'},
  {status:'loaded',created_at:'2026-12-07T18:05:00Z',updated_at:'2026-12-07T18:05:00Z'},
 ];
 assert.equal(hasNewMessages([{createdAt:'2026-12-07T18:00:00Z',body:'Confirmado'}],closed),false);
 assert.equal(hasNewMessages([{createdAt:'2026-12-14T15:22:00Z',body:'Tu reserva ya está confirmada'}],closed),true);
});
test('interpret excluye source_key de ventas loaded/cancelled del enum de sale_key',async()=>{
 const {interpret}=await import('../workers/route-sales/interpret.mjs');
 let sentSchema;
 const fetcher=async(_,opts)=>{
  sentSchema=JSON.parse(opts.body).text.format.schema;
  return Response.json({status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify({sales:[]})}]}]});
 };
 await interpret({OPENAI_API_KEY:'test'},{
  messages:[{id:'m-new',body:'De diez'}],
  existing:[
   {source_key:'erp:JS27739',status:'loaded'},
   {source_key:'m-open',status:'pending'},
  ],
  model:'test'
 },fetcher);
 const allowed=sentSchema.properties.sales.items.properties.sale_key.enum;
 assert.ok(allowed.includes('m-new'));
 assert.ok(allowed.includes('m-open'));
 assert.ok(!allowed.includes('erp:JS27739'));
});
test('avisos escuetos: omite descuentos, compacta tric/bic/accesorios, quita negaciones y relleno de entrega',async()=>{
 const {compactSummary,renderNotice,isDiscountItem}=await core;
 assert.equal(isDiscountItem('Descuento Compra Mayorista',-15000),true);
 assert.equal(isDiscountItem('Ajuste promo',-5000),true);
 assert.equal(isDiscountItem('AquaFort - CISTERNA 500L',120000),false);
 assert.equal(compactSummary('4 CISTERNA 500L + 1 Descuento Compra Mayorista'),'4 cisterna 500');
 assert.equal(compactSummary('Tanque tricapa 500L gris + base de hierro reforzada (sin flotante)'),'tric500+base');
 assert.equal(compactSummary('1 AquaFort - TRIC 500L Gris + 1 Flotante Completo Varilla Bronce Rao 1/2 + 1 Base Hierro Reforzada 85 cms + 1 Descuento Accesorios Tanques'),'tric500+flotante+base');
 assert.equal(compactSummary('Tanque bicapa 1000L con flotante y base de hierro'),'bic1000+flotante+base');
 assert.equal(compactSummary('2 AquaFort - TRIC (Slim) 500L Beige (CIEGO)'),'2 tric500 slim');
 assert.equal(compactSummary('AquaFort - Chato TRIC 1000L Gris'),'chato tric1000');
 assert.equal(compactSummary('Tanque tricapa 500L sin flotante ni base'),'tric500');
 const now=new Date('2026-12-17T14:00:00Z');
 const rendered=renderNotice({
  ...sale,
  notice_number:3,
  locality:'José c paz',
  summary:'Tanque tricapa 500L gris + base de hierro reforzada (sin flotante)',
  date_label:'Lo antes posible; coordinar entrega',
  available_from:'2026-12-17',
  availability_uncertain:true,
 },now);
 assert.ok(rendered.startsWith('✅ <b>3. José C Paz · tric500+base</b>\n⏳ <b>PENDIENTE DE CARGA</b> · 🚚 Lo antes posible\n'));
 assert.doesNotMatch(rendered,/sin flotante|coordinar|Confirmar fecha|Descuento/i);
});
test('soporta links de ZTicket y audios desde ZTicket/R2 sin abrir redirecciones arbitrarias',async()=>{
 const c=await core;
 const {transcribe}=await import('../workers/route-sales/interpret.mjs');
 const zLink='https://zticket.zono.com.ar/tickets/'+uuid;
 assert.equal(c.ticketId(zLink),uuid);
 assert.equal(c.isZticketLink(zLink),true);
 const notice=c.renderNotice({...sale,whaticket_link:zLink});
 assert.match(notice,/href="https:\/\/zticket\.zono\.com\.ar\/tickets\/00000000-0000-4000-8000-000000000001">Abrir ZTicket<\/a>/);
 let calls=0;
 const r2Fetcher=async(url,options)=>{
  calls++;
  if(calls<=2)assert.equal(options.redirect,'manual');
  if(calls===1)return new Response('',{status:302,headers:{location:'https://acc.r2.cloudflarestorage.com/zticket-media/audio.ogg?sig=1'}});
  if(calls===2)return new Response(new Blob(['ogg'],{type:'audio/ogg'}));
  return Response.json({text:'Audio ZTicket'});
 };
 assert.equal(await transcribe({OPENAI_API_KEY:'test'},{mediaUrl:'https://zticket.zono.com.ar/public/r2/audio.ogg'},r2Fetcher),'Audio ZTicket');
 assert.equal(calls,3);
 await assert.rejects(()=>transcribe({OPENAI_API_KEY:'test'},{mediaUrl:'https://zticket.zono.com.ar/public/r2/audio.ogg'},async()=>new Response('',{status:302,headers:{location:'https://evil.test/steal.ogg'}})),/fuera/);
});
test('evita duplicados por prefijo wt-, mensajes previos a carga ERP y ventas viejas migradas',async()=>{
 const {normalizeSaleKey,findExistingSale,evaluateNewSale}=await core;
 assert.equal(normalizeSaleKey('wt-da330fa5-2c7c-4686-936f-e3c94fdbaca2'),'da330fa5-2c7c-4686-936f-e3c94fdbaca2');
 const loadedWhaticket=[{source_key:'da330fa5-2c7c-4686-936f-e3c94fdbaca2',status:'loaded',created_at:'2026-12-21T14:50:59Z',updated_at:'2026-12-21T21:44:52Z'}];
 assert.equal(findExistingSale(loadedWhaticket,'wt-da330fa5-2c7c-4686-936f-e3c94fdbaca2')?.status,'loaded');
 const now=new Date('2026-12-26T15:30:00Z');
 const detectFrom=Date.parse('2026-12-05T12:00:00Z');
 // Caso 1 & 3: venta ya cargada (Whaticket o ERP) con mensaje de seguimiento posterior no re-dispara la venta vieja.
 const erpExisting=[{source_key:'erp:JS28409',status:'loaded',created_at:'2026-12-26T15:21:15Z',updated_at:'2026-12-26T15:21:15Z'}];
 assert.deepEqual(
  evaluateNewSale({sale_key:'m-old',available_from:'2027-01-04'},{
   messages:[{id:'m-old',createdAt:'2026-12-26T15:10:00Z'},{id:'m-followup',createdAt:'2026-12-26T15:25:00Z'}],
   existing:erpExisting,detectFrom,now
  }),
  {action:'skip',reason:'stale_sale_key'}
 );
 // Recompra legítima posterior a la carga previa sí pasa.
 assert.deepEqual(
  evaluateNewSale({sale_key:'m-repeat',available_from:'2026-12-28'},{
   messages:[{id:'m-old',createdAt:'2026-12-21T14:00:00Z'},{id:'m-repeat',createdAt:'2026-12-26T14:00:00Z'}],
   existing:loadedWhaticket,detectFrom,now
  }),
  {action:'allow',reason:null}
 );
 // Caso 2: chat migrado con otro ticket_id y fecha de entrega pasada va a review, nunca auto-publica.
 assert.deepEqual(
  evaluateNewSale({sale_key:'m-22',available_from:'2026-12-23'},{
   messages:[{id:'m-22',createdAt:'2026-12-22T18:00:00Z'}],
   existing:[],detectFrom,now
  }),
  {action:'review',reason:'past_delivery_date'}
 );
 // Chat migrado sin existing con confirmación de hace >48h (aunque entrega sea futura) también va a review.
 assert.deepEqual(
  evaluateNewSale({sale_key:'m-22',available_from:'2026-12-28'},{
   messages:[{id:'m-22',createdAt:'2026-12-22T18:00:00Z'}],
   existing:[],detectFrom,now
  }),
  {action:'review',reason:'old_confirmation'}
 );
 // Venta nueva real (confirmada hace <48h, fecha vigente) se permite normalmente.
 assert.deepEqual(
  evaluateNewSale({sale_key:'m-today',available_from:'2026-12-28'},{
   messages:[{id:'m-today',createdAt:'2026-12-26T15:00:00Z'}],
   existing:[],detectFrom,now
  }),
  {action:'allow',reason:null}
 );
});
test('interpret usa Gemini como proveedor principal con fallback entre modelos y a OpenAI',async()=>{
 const {interpret}=await import('../workers/route-sales/interpret.mjs');
 const messages=[{id:'m1',body:'Confirmo escalera en Moreno para el 04/01'}];
 const validSale={sale_key:'m1',summary:'Escalera 16',locality:'Moreno',date_label:'04/01',available_from:'2027-01-04',availability_uncertain:false,status:'pending',evidence_ids:['m1']};
 const urls=[];
 const sales=await interpret({GEMINI_API_KEY:'gkey',OPENAI_API_KEY:'okey'},{messages,existing:[],model:'gpt-4.1'},async(url)=>{
  urls.push(String(url));
  if(urls.length===1)return new Response('',{status:503});
  return Response.json({candidates:[{finishReason:'STOP',content:{parts:[{text:JSON.stringify({sales:[validSale]})}]}}]});
 });
 assert.equal(sales.length,1);
 assert.equal(sales[0].locality,'Moreno');
 assert.match(urls[0],/gemini-3-flash-preview:generateContent/);
 assert.match(urls[1],/gemini-3\.5-flash-lite:generateContent/);
 // Si todos los modelos Gemini fallan, cae a OpenAI.
 const fallbackUrls=[];
 const fallbackSales=await interpret({GEMINI_API_KEY:'gkey',OPENAI_API_KEY:'okey'},{messages,existing:[],model:'gpt-4.1'},async(url)=>{
  fallbackUrls.push(String(url));
  if(String(url).includes('generativelanguage.googleapis.com'))return new Response('',{status:503});
  return Response.json({status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify({sales:[validSale]})}]}]});
 });
 assert.equal(fallbackSales.length,1);
 assert.equal(fallbackUrls.length,4);
 assert.ok(fallbackUrls[3].includes('api.openai.com/v1/responses'));
 // Gemini tampoco puede reutilizar un source_key de una venta loaded/cancelled.
 await assert.rejects(()=>interpret({GEMINI_API_KEY:'gkey'},{
  messages:[{id:'m-new',body:'Moreno'}],
  existing:[{source_key:'erp:JS28620',status:'loaded'}],
  model:'gpt-4.1'
 },async()=>Response.json({candidates:[{finishReason:'STOP',content:{parts:[{text:JSON.stringify({sales:[{...validSale,sale_key:'erp:JS28620',evidence_ids:['m-new']}]})}]}}]})),/Identidad/);
});
test('transcribe usa Gemini inlineData cuando GEMINI_API_KEY está configurada y cae a OpenAI si falla',async()=>{
 const {transcribe}=await import('../workers/route-sales/interpret.mjs');
 const calls=[];
 const text=await transcribe({GEMINI_API_KEY:'gkey',OPENAI_API_KEY:'okey'},{mediaUrl:'https://zticket.zono.com.ar/public/r2/audio.ogg'},async(url,opts)=>{
  calls.push({url:String(url),opts});
  if(calls.length===1)return new Response(new Blob(['ogg-bytes'],{type:'audio/ogg'}));
  const body=JSON.parse(opts.body);
  assert.equal(body.contents[0].parts[1].inlineData.mimeType,'audio/ogg');
  assert.ok(body.contents[0].parts[1].inlineData.data.length>0);
  return Response.json({candidates:[{content:{parts:[{text:'Hola desde Gemini'}]}}]})
 });
 assert.equal(text,'Hola desde Gemini');
 assert.match(calls[1].url,/gemini-3-flash-preview:generateContent/);
 // Fallback a OpenAI si Gemini falla
 const fbCalls=[];
 const fbText=await transcribe({GEMINI_API_KEY:'gkey',OPENAI_API_KEY:'okey'},{mediaUrl:'https://storage.googleapis.com/whaticket-media/a.ogg'},async(url)=>{
  fbCalls.push(String(url));
  if(fbCalls.length===1)return new Response(new Blob(['ogg'],{type:'audio/ogg'}));
  if(String(url).includes('generativelanguage.googleapis.com'))return new Response('',{status:503});
  return Response.json({text:'Hola desde OpenAI'});
 });
 assert.equal(fbText,'Hola desde OpenAI');
 assert.ok(fbCalls.at(-1).endsWith('/audio/transcriptions'));
});
