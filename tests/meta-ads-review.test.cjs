const {test}=require('node:test');const assert=require('node:assert/strict');const fs=require('fs');const vm=require('vm');const ts=require('typescript');
function compile(file,extras={}){const exports={};vm.runInNewContext(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText,{exports,Date,Intl,Number,Math,Map,Set,URL,AbortSignal,Promise,console,...extras});return exports;}
const lib=compile('src/lib/meta-ads-review.ts');
const m=(spendUsd=0,messages=0,frequency=1)=>({spendUsd,messages,frequency,ctr:1,impressions:1000});
const p=(today,yesterday=m(),week=m())=>({today,yesterday,week});
test('MEPS low-volume expensive ad is never in range',()=>assert.equal(lib.diagnose(p(m(5.28,1))).label,'Costo elevado, en observación'));
test('one cheap conversation does not certify performance',()=>assert.equal(lib.diagnose(p(m(1,1))).label,'Muestra insuficiente'));
test('historical waste is detected despite little spend today',()=>assert.equal(lib.diagnose(p(m(2.75,0),m(6.78,0),m(18.71,1))).label,'Histórico costoso'));
test('no pause recommendation for inactive ad or stale data',()=>{assert.equal(lib.diagnose(p(m(30,0)),3.5,false).severity,'neutral');assert.equal(lib.diagnose(p(m(30,0)),3.5,true,false).label,'Datos no vigentes');});
test('frequency alone is not fatigue',()=>assert.equal(lib.diagnose(p(m(10,10,2))).label,'Frecuencia elevada'));
test('targets change diagnosis and scale requires history',()=>{assert.equal(lib.diagnose(p(m(20,12))).label,'Dentro del objetivo');assert.equal(lib.diagnose(p(m(20,12),m(20,12),m(100,60))).label,'Candidata a evaluar aumento');assert.equal(lib.diagnose(p(m(10,5)),1).severity,'warning');});
test('Argentina date boundary excludes today from seven full days',()=>{const d=lib.reportingDates(new Date('2026-09-15T02:00:00Z'),'America/Argentina/Buenos_Aires');assert.equal(d.today,'2026-09-14');assert.equal(d.yesterday,'2026-09-13');assert.equal(d.weekStart,'2026-09-07');});
function setup(){let calls=0,fail=false;const fetch=async input=>{calls++;if(fail)return {ok:false,status:400,json:async()=>({error:{code:190}})};const u=new URL(input);let body;const row={campaign_id:'c',campaign_name:'(MEPS)',ad_id:'a',ad_name:'A',spend:'12',frequency:'1.3',actions:[{action_type:'onsite_conversion.messaging_conversation_started_7d',value:'3'}]};if(u.pathname.endsWith('/insights'))body={data:[row]};else if(u.pathname.endsWith('/activities'))body={data:[{event_type:'update_campaign_budget',event_time:'2026-09-15T10:00:00Z'}]};else if(u.pathname.endsWith('/ads'))body=u.searchParams.has('after')?{data:[{id:'b',name:'Paused',effective_status:'PAUSED',campaign:{id:'c',name:'(MEPS)',effective_status:'ACTIVE'}}]}:{data:[{id:'a',name:'A',effective_status:'ACTIVE',campaign:{id:'c',name:'(MEPS)',effective_status:'ACTIVE',daily_budget:'2500'}}],paging:{next:'https://graph.facebook.com/v21.0/act_test/ads?after=2'}};else body={name:'Test',currency:'USD',timezone_name:'America/Argentina/Buenos_Aires',account_status:1,spend_cap:'10000',amount_spent:'5000'};return {ok:true,json:async()=>body};};let current=Date.now();class FakeDate extends Date{constructor(...args){super(...(args.length?args:[current]));}static now(){return current;}}
const zonoBalance=require('../src/lib/metaZonoBalance.mjs');
const route=compile('src/app/api/admin/meta-ads-live/route.ts',{Date:FakeDate,fetch,process:{env:{META_ACCESS_TOKEN:'test',META_AD_ACCOUNT_ID:'act_test'}},require(name){if(name==='next/server')return {NextResponse:{json:(body,options)=>({body,options})}};if(name==='@/lib/meta-ads-review')return lib;if(name==='@/lib/metaZonoBalance.mjs')return zonoBalance;if(name==='@/lib/metaAdAccountLoads')return {extractMetaLoadsFromActivities:()=>[],persistMetaLoads:async()=>({total:0,inserted:0,updated:0})};throw Error(name);}});return {get:(q='')=>route.GET({url:'https://local/api?'+q}),calls:()=>calls,fail:()=>{fail=true;current+=190000;}};}
test('complete pages and campaign frequency; cache avoids duplicate reads',async()=>{const s=setup();const r=await s.get();assert.equal(r.body.campaigns[0].frequency,1.3);assert.equal(r.body.campaigns[0].periods.week.messages,3);assert.equal(r.body.account.remaining,50);assert.equal(r.body.activities.length,1);assert.equal(s.calls(),10);await s.get();assert.equal(s.calls(),10);});
test('expired cache failure is explicitly stale, preserves original timestamp',async()=>{const s=setup();const first=await s.get();s.fail();const r=await s.get();assert.equal(r.body.stale,true);assert.match(r.body.apiError,/190/);assert.equal(r.body.updatedAt,first.body.updatedAt);});
test('exchange rate cache isolation and invalid values',async()=>{const s=setup();await s.get();const r=await s.get('exchangeRate=1000');assert.equal(r.body.summary.totalSpendArs,12000);assert.equal(s.calls(),20);assert.equal((await s.get('exchangeRate=-1')).options.status,400);});

test('review panel renders stale data without operational recommendations',()=>{
 const React=require('react');const {renderToStaticMarkup}=require('react-dom/server');
 const Component=compile('src/components/admin/MetaReview.tsx',{require(name){return name==='@/lib/meta-ads-review'?lib:require(name);}}).default;
 const html=renderToStaticMarkup(React.createElement(Component,{campaigns:[{commercialOffer:'MEPS',status:'ACTIVE',dailyBudgetUsd:25,ads:[{id:'a',name:'Anuncio',effectiveStatus:'ACTIVE',periods:p(m(30,0))}]}],data:{source:'sheet',stale:true},targets:{},setTarget(){},fresh:false,detailsOpen:false,onDetailsOpenChange(){}}));
 assert.match(html,/Recomendaciones suspendidas/);assert.match(html,/Datos no vigentes/);assert.doesNotMatch(html,/considerar una pausa/);assert.match(html,/Planilla de respaldo/);
});
test('review starts collapsed and excludes paused ads from operational observations',()=>{
 const React=require('react');const {renderToStaticMarkup}=require('react-dom/server');
 const Component=compile('src/components/admin/MetaReview.tsx',{require(name){return name==='@/lib/meta-ads-review'?lib:require(name);}}).default;
 const html=renderToStaticMarkup(React.createElement(Component,{campaigns:[{campaignId:'campaign-meps',commercialOffer:'MEPS',status:'ACTIVE',dailyBudgetUsd:25,ads:[{id:'active',name:'Activo caro',effectiveStatus:'ACTIVE',periods:p(m(20,1))},{id:'paused',name:'Pausado histórico',effectiveStatus:'PAUSED',periods:p(m(20,0),m(20,0),m(40,0))}]}],data:{source:'meta_api_direct'},targets:{},setTarget(){},fresh:true,detailsOpen:false,onDetailsOpenChange(){}}));
 assert.match(html,/MEPS/);assert.doesNotMatch(html,/Pausado histórico/);assert.match(html,/Desplegar campañas/);
});
test('activity log translates Meta amounts and status instead of exposing JSON by default',()=>{
 const React=require('react');const {renderToStaticMarkup}=require('react-dom/server');
 const Component=compile('src/components/admin/MetaReview.tsx',{require(name){return name==='@/lib/meta-ads-review'?lib:require(name);}}).default;
 const html=renderToStaticMarkup(React.createElement(Component,{campaigns:[],data:{source:'meta_api_direct',activities:[{event_type:'ad_account_update_spend_limit',translated_event_type:'Límite de gasto actualizado',object_name:'S731.04',event_time:'2026-09-15T15:51:41+0000',extra_data:'{"currency":"USD","old_value":2463164,"new_value":2538164,"type":"payment_amount"}'},{event_type:'update_campaign_run_status',translated_event_type:'Estado actualizado',object_name:'MEPS',event_time:'2026-09-15T15:52:00+0000',extra_data:'{"old_value":"Procesamiento pendiente","new_value":"Activa","type":"run_status"}'}]},targets:{},setTarget(){},fresh:true,detailsOpen:false,onDetailsOpenChange(){}}));
 assert.match(html,/Límite de gasto:/);assert.match(html,/Estado: Procesamiento pendiente → Activa/);assert.match(html,/Ver datos técnicos/);
});

test('HTTP errors retain the actual server explanation',async()=>{
 await assert.rejects(lib.readLiveResponse({ok:false,status:503,json:async()=>({error:'Meta: credencial vencida (190)'})}),/credencial vencida/);
});
test('non-JSON errors and incomplete successful payloads are explicit',async()=>{
 await assert.rejects(lib.readLiveResponse({ok:false,status:502,json:async()=>{throw Error('HTML')}}),/HTTP 502/);
 await assert.rejects(lib.readLiveResponse({ok:true,status:200,json:async()=>({})}),/incompleta/);
});
test('history errors retain the server diagnosis and reject incomplete data', async () => {
 await assert.rejects(lib.readHistoryResponse({ok:false,status:500,json:async()=>({error:'Google Sheets API error: 403 acceso denegado'})}), /403 acceso denegado/);
 await assert.rejects(lib.readHistoryResponse({ok:true,status:200,json:async()=>({summary:{},records:[]})}), /incompleta/);
});

test('multi-account live read combines USD S731.04 with ARS 1-ZONO, 2-ZONO and 3-ZONO without converting ARS by exchange rate', async () => {
 const zonoBalance=require('../src/lib/metaZonoBalance.mjs');
 const fetch=async input=>{
  const u=new URL(input);
  const p=u.pathname;
  if(p.includes('/act_test')){
   if(p.endsWith('/insights'))return {ok:true,json:async()=>({data:[{campaign_id:'c_usd',campaign_name:'(MEPS)',ad_id:'a_usd',ad_name:'Ad USD',spend:'10',frequency:'1.1',actions:[{action_type:'onsite_conversion.messaging_conversation_started_7d',value:'2'}]}]})};
   if(p.endsWith('/ads'))return {ok:true,json:async()=>({data:[{id:'a_usd',name:'Ad USD',effective_status:'ACTIVE',campaign:{id:'c_usd',name:'(MEPS)',effective_status:'ACTIVE',daily_budget:'5000'}}]})};
   if(p.endsWith('/activities'))return {ok:true,json:async()=>({data:[]})};
   return {ok:true,json:async()=>({name:'S731.04',currency:'USD',timezone_name:'America/Argentina/Buenos_Aires',account_status:1,spend_cap:'100000',amount_spent:'20000'})};
  }
  if(p.includes('/act_2361501517627802')){
   assert.equal(u.searchParams.get('access_token'),'zono-token');
   if(p.endsWith('/insights'))return {ok:true,json:async()=>({data:[{campaign_id:'c_ars1',campaign_name:'(Tanques)',ad_id:'a_ars1',ad_name:'Ad ARS 1',spend:'30000',frequency:'1.2',actions:[{action_type:'onsite_conversion.messaging_conversation_started_7d',value:'5'}]}]})};
   if(p.endsWith('/ads'))return {ok:true,json:async()=>({data:[{id:'a_ars1',name:'Ad ARS 1',effective_status:'ACTIVE',campaign:{id:'c_ars1',name:'(Tanques)',effective_status:'ACTIVE',daily_budget:'5000000'}}]})};
   if(p.endsWith('/activities'))return {ok:true,json:async()=>({data:[]})};
   return {ok:true,json:async()=>({name:'1-ZONO',currency:'ARS',timezone_name:'America/Argentina/Buenos_Aires',account_status:1,spend_cap:'40519027',amount_spent:'20519027'})};
  }
  if(p.includes('/act_942497128185607')){
   assert.equal(u.searchParams.get('access_token'),'zono-token');
   if(p.endsWith('/insights'))return {ok:true,json:async()=>({data:[{campaign_id:'c_ars2',campaign_name:'(Bio)',ad_id:'a_ars2',ad_name:'Ad ARS 2',spend:'20000',frequency:'1.0',actions:[{action_type:'onsite_conversion.messaging_conversation_started_7d',value:'4'}]}]})};
   if(p.endsWith('/ads'))return {ok:true,json:async()=>({data:[{id:'a_ars2',name:'Ad ARS 2',effective_status:'ACTIVE',campaign:{id:'c_ars2',name:'(Bio)',effective_status:'ACTIVE',daily_budget:'4000000'}}]})};
   if(p.endsWith('/activities'))return {ok:true,json:async()=>({data:[]})};
   return {ok:true,json:async()=>({name:'2-ZONO',currency:'ARS',timezone_name:'America/Argentina/Buenos_Aires',account_status:1,spend_cap:'710608901',amount_spent:'655608987'})};
  }
  if(p.includes('/act_1394734138968323')){
   assert.equal(u.searchParams.get('access_token'),'zono-token');
   if(p.endsWith('/insights'))return {ok:true,json:async()=>({data:[{campaign_id:'c_ars3',campaign_name:'(Termo)',ad_id:'a_ars3',ad_name:'Ad ARS 3',spend:'10000',frequency:'1.1',actions:[{action_type:'onsite_conversion.messaging_conversation_started_7d',value:'2'}]}]})};
   if(p.endsWith('/ads'))return {ok:true,json:async()=>({data:[{id:'a_ars3',name:'Ad ARS 3',effective_status:'ACTIVE',campaign:{id:'c_ars3',name:'(Termo)',effective_status:'ACTIVE',daily_budget:'2000000'}}]})};
   if(p.endsWith('/activities'))return {ok:true,json:async()=>({data:[]})};
   return {ok:true,json:async()=>({name:'3-ZONO',currency:'ARS',timezone_name:'America/Argentina/Buenos_Aires',account_status:1,spend_cap:'30000000',amount_spent:'15000000'})};
  }
  throw new Error('Unexpected URL ' + input);
 };
 const route=compile('src/app/api/admin/meta-ads-live/route.ts',{fetch,process:{env:{META_ACCESS_TOKEN:'usd-token',META_AD_ACCOUNT_ID:'act_test',META_ZONO_ACCESS_TOKEN:'zono-token'}},require(name){if(name==='next/server')return {NextResponse:{json:(body,options)=>({body,options})}};if(name==='@/lib/meta-ads-review')return lib;if(name==='@/lib/metaZonoBalance.mjs')return zonoBalance;if(name==='@/lib/metaAdAccountLoads')return {extractMetaLoadsFromActivities:()=>[],persistMetaLoads:async()=>({total:0,inserted:0,updated:0})};throw Error(name);}});
 const r=await route.GET({url:'https://local/api?exchangeRate=1500'});
 assert.equal(r.body.accounts.length,4);
 // USD: 10 * 1500 = 15000 ARS; 1-ZONO: 30000 ARS; 2-ZONO: 20000 ARS; 3-ZONO: 10000 ARS -> Total 75000 ARS
 assert.equal(r.body.summary.totalSpendArs,75000);
 assert.equal(r.body.summary.totalSpendUsdNative,10);
 assert.equal(r.body.summary.totalSpendArsNative,60000);
 assert.equal(r.body.summary.totalMessages,13);
 const zono1=r.body.campaigns.find(c=>c.accountName==='1-ZONO');
 assert.equal(zono1.currency,'ARS');
 assert.equal(zono1.spendArs,30000);
 assert.equal(zono1.budgetArs,50000);
 assert.equal(zono1.cprArs,6000);
 const React=require('react');const {renderToStaticMarkup}=require('react-dom/server');
 const Component=compile('src/components/admin/MetaReview.tsx',{require(name){return name==='@/lib/meta-ads-review'?lib:require(name);}}).default;
 const html=renderToStaticMarkup(React.createElement(Component,{campaigns:r.body.campaigns,data:r.body,targets:{},setTarget(){},fresh:true,detailsOpen:false,onDetailsOpenChange(){}}));
 assert.match(html,/S731\.04/);assert.match(html,/1-ZONO/);assert.match(html,/2-ZONO/);assert.match(html,/3-ZONO/);
});

test('meta-ads-live supports dateFrom/dateTo presets, reuses yesterday window, scales multi-day budget and validates dates', async () => {
 const zonoBalance=require('../src/lib/metaZonoBalance.mjs');
 const insightRanges=[];
 const fetch=async input=>{
  const u=new URL(input);
  const p=u.pathname;
  if(p.endsWith('/insights')){
   const tr=JSON.parse(u.searchParams.get('time_range'));
   insightRanges.push({level:u.searchParams.get('level'),since:tr.since,until:tr.until});
   let spend='10',msgs='2';
   if(tr.since==='2026-09-13'&&tr.until==='2026-09-13'){spend='40';msgs='8';}
   else if(tr.since==='2026-08-31'&&tr.until==='2026-09-14'){spend='150';msgs='30';}
   return {ok:true,json:async()=>({data:[{campaign_id:'c1',campaign_name:'(MEPS)',ad_id:'a1',ad_name:'Ad 1',spend,frequency:'1.2',actions:[{action_type:'onsite_conversion.messaging_conversation_started_7d',value:msgs}]}]})};
  }
  if(p.endsWith('/ads'))return {ok:true,json:async()=>({data:[{id:'a1',name:'Ad 1',effective_status:'ACTIVE',campaign:{id:'c1',name:'(MEPS)',effective_status:'ACTIVE',daily_budget:'2000'}}]})};
  if(p.endsWith('/activities'))return {ok:true,json:async()=>({data:[]})};
  return {ok:true,json:async()=>({name:'S731.04',currency:'USD',timezone_name:'America/Argentina/Buenos_Aires',account_status:1,spend_cap:'100000',amount_spent:'20000'})};
 };
 const fixedNow=Date.parse('2026-09-14T15:00:00Z');
 class FixedDate extends Date{constructor(...args){super(...(args.length?args:[fixedNow]));}static now(){return fixedNow;}}
 const route=compile('src/app/api/admin/meta-ads-live/route.ts',{Date:FixedDate,fetch,process:{env:{META_ACCESS_TOKEN:'usd-token',META_AD_ACCOUNT_ID:'act_test'}},require(name){if(name==='next/server')return {NextResponse:{json:(body,options)=>({body,options})}};if(name==='@/lib/meta-ads-review')return lib;if(name==='@/lib/metaZonoBalance.mjs')return zonoBalance;if(name==='@/lib/metaAdAccountLoads')return {extractMetaLoadsFromActivities:()=>[],persistMetaLoads:async()=>({total:0,inserted:0,updated:0})};throw Error(name);}});

 // Invalid date params return 400
 assert.equal((await route.GET({url:'https://local/api?dateFrom=2026-02-31&dateTo=2026-03-01'})).options.status,400);
 assert.equal((await route.GET({url:'https://local/api?dateFrom=2026-09-15&dateTo=2026-09-10'})).options.status,400);

 // Yesterday reuses yesterday window (6 insight calls total: today, yesterday, week x 2 levels)
 insightRanges.length=0;
 const yRes=await route.GET({url:'https://local/api?exchangeRate=1000&dateFrom=2026-09-13&dateTo=2026-09-13'});
 assert.equal(insightRanges.length,6);
 assert.equal(yRes.body.selectedRange.since,'2026-09-13');
 assert.equal(yRes.body.selectedRange.days,1);
 assert.equal(yRes.body.selectedRange.isToday,false);
 assert.equal(yRes.body.summary.totalSpendUsd,40);
 assert.equal(yRes.body.summary.totalMessages,8);
 assert.equal(yRes.body.campaigns[0].spendUsd,40);
 assert.equal(yRes.body.campaigns[0].periods.today.spendUsd,10);

 // 15-day custom range adds selected window (8 insight calls) and scales period budget by 15 days
 insightRanges.length=0;
 const r15=await route.GET({url:'https://local/api?exchangeRate=1000&dateFrom=2026-08-31&dateTo=2026-09-14'});
 assert.equal(insightRanges.length,8);
 assert.equal(r15.body.selectedRange.days,15);
 assert.equal(r15.body.selectedRange.isToday,false);
 assert.equal(r15.body.summary.totalSpendUsd,150);
 assert.equal(r15.body.summary.totalSpendArs,150000);
 assert.equal(r15.body.summary.totalMessages,30);
 // Daily budget = $20 USD * 1000 = 20000 ARS -> 15 days = 300000 ARS -> 150000 / 300000 = 50%
 assert.equal(r15.body.summary.totalBudgetArs,20000);
 assert.equal(r15.body.summary.totalPeriodBudgetArs,300000);
 assert.equal(r15.body.summary.pacingPercent,50);
 assert.equal(r15.body.campaigns[0].budgetConsumedPercent,50);
});
