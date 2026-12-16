const assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript'),vm=require('node:vm');
const m={};vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/lib/purchaseSourceReview.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports:m});
assert.equal(m.sourceDate('31/02/2026'),null);assert.equal(m.sourceDate('15/11/0204'),null);assert.equal(m.sourceDate('09/11/2026'),'2026-11-09');
const cc=m.parsePurchaseSource('accounts','Proveedores',[
 ['Fecha','Cuenta','Operación','Remito N°','Tipo','Importe','Observaciones','Proveedor','Empresa'],
 ['09/11/2026','Proveedor.Cuenta2','Mercadería recibida','R1','Débito',100,'Nota','Proveedor','Aquafort'],
 ['09/11/2026','Proveedor.Cuenta2','Pago realizado','R1','Crédito',100,'Nota','Proveedor','Aquafort']]);
assert.equal(cc[0].supplier,'Proveedor');assert.equal(cc[0].amount,100);assert.equal(cc[1].kind,'payment');
const shifted=m.parsePurchaseSource('accounts','Proveedores',[
 ['Fecha','Cuenta','Operación','Remito N°','Tipo','Importe','','Observaciones','Proveedor','Empresa'],
 ['09/11/2026','Proveedor.Cuenta2','Mercadería recibida','R1','Débito',100,'','Nota','Proveedor','Aquafort']]);
assert.equal(shifted[0].supplier,'Proveedor');assert.equal(shifted[0].amount,100);
const plastic=m.parsePurchaseSource('purchases','🔵Victech',[
 ['',' ','En Kg','Bolsas','Concepto','Merc. Recibida','Monto Abonado'],
 ['',46335,500,25,'Negro',100,40],['',46335,-20,-1,'Negro',-4,null]]);
assert.equal(plastic.length,3);assert.equal(plastic[0].kind,'purchase');assert.equal(plastic[1].kind,'payment');assert.equal(plastic[2].kind,'credit');assert.equal(plastic[0].amount,100);assert.equal(plastic[1].amount,40);
const suppliers=[{id:'A',name:'Proveedor'},{id:'B',name:'Otro'}];
const docs=[{id:'receipt',supplier_id:'A',kind:'receipt',reference:'R1'},{id:'other',supplier_id:'B',kind:'receipt',reference:'R1'}];
const matched=m.matchPurchaseSources(cc,suppliers,docs,[]);
assert.equal(matched[0].candidates.length,1);assert.equal(matched[0].state,'Coincidencia por verificar');assert.equal(matched[1].candidates.length,0);
assert.equal(m.matchPurchaseSources([{...cc[0],reference:''}],suppliers,docs,[])[0].state,'Falta referencia de documento');
assert.equal(m.matchPurchaseSources(cc,[...suppliers,{id:'C',name:'Proveedor'}],docs,[])[0].supplierId,null);
assert.throws(()=>m.parsePurchaseSource('accounts','Proveedores',[['Unexpected','columns']]));
// Exercise the authenticated route without permitting financial writes.
const api={};vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/app/api/admin/purchase-source-review/route.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports:api,require(name){
 if(name==='next/server')return {NextResponse:{json:(body,options)=>({body,status:options?.status||200})}};
 if(name==='@/lib/financeAdminAccess')return{requireFinanceAdmin:async()=>({error:'Denied',status:403})};
 if(name==='@supabase/supabase-js')return{createClient:()=>{throw Error('Unauthorized DB access');}};
 if(name==='@/lib/googleSheets')return{getGoogleAccessToken:()=>{throw Error('Unauthorized Sheets access');}};
 return m;
}});
api.GET({}).then(result=>{assert.equal(result.status,403);console.log('Source reconciliation: shifted columns, invalid dates, separate payments/credits, supplier boundaries, ambiguous matches and authorization OK');}).catch(e=>{console.error(e);process.exitCode=1});
