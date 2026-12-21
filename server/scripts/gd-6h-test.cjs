const assert=require('node:assert/strict'),fs=require('fs'),path=require('path');
const read=f=>fs.readFileSync(path.join(__dirname,'../src/app/services',f),'utf8');
const code=require('node:module').stripTypeScriptTypes(read('gd-contact-review.ts').replace(/^import .*$/gm,'').replace(/^export /gm,''));
const events={},calls=[],user={uid:'admin'};
const snap=obj=>({val:()=>obj,forEach(fn){Object.keys(obj).sort().forEach(key=>fn({key,val:()=>obj[key]}));}});
let n=0;
const ref={
 push(){const id=String(++n).padStart(20,'0');return {set:async row=>events[id]=row}},
 orderByKey(){return this},endBefore(k){this.end=k;return this},
 limitToLast(limit){const rows=Object.entries(events).filter(([id])=>!this.end||id<this.end).slice(-limit);delete this.end;return {once:async()=>snap(Object.fromEntries(rows))}},
 child(id){return {once:async()=>snap(events[id]),transaction:async f=>{const val=f(events[id]);if(val)events[id]=val;return {committed:!!val,snapshot:snap(val)}}}}
};
const store={db:{ref:p=>{assert.equal(p,'messageOperations/_gd6h');return ref}}};
const {gdSignal6h,gdLogSignal,gdContactReview}=Function('randomUUID','gdAccountAccess',code+';return {gdSignal6h,gdLogSignal,gdContactReview}')(require('node:crypto').randomUUID,async(_,u,p)=>{assert.equal(u,user);if(p.version==='stale')throw Error('conflict');calls.push(p)});
const run=p=>gdContactReview(store,user,p);
(async()=>{
 const row=gdSignal6h('owner','Message','boat','Ne pas utiliser whatsapp 0612345678');
 assert.ok(row.signal.includes('Négation'));assert.ok(!JSON.stringify(row).includes('061234'));
 for(let i=0;i<53;i++)await gdLogSignal(store,row);
 const page=await run({action:'gdSignals'});assert.equal(page.rows.length,50);assert.equal(page.more,true);
 assert.equal((await run({action:'gdSignals',before:page.rows[49].id})).rows.length,3);
 const p={action:'gdResolve',decision:'ban',id:page.rows[0].id,uid:'owner',note:'examen',version:'',confirmed:true};
 for(const changes of [{uid:'another'},{uid:'admin'},{id:'../test'},{note:' '},{confirmed:false},{version:'stale'}])await assert.rejects(run({...p,...changes}));
 assert.equal(events[p.id].state,'pending');assert.equal(calls.length,0);
 await run({...p,decision:'dismiss'});await assert.rejects(run(p));assert.equal(calls.length,0);
 p.id=page.rows[1].id;
 const r=await Promise.allSettled([run(p),run(p)]);assert.equal(r.filter(x=>x.status==='fulfilled').length,1);
 assert.equal(calls.length,1);assert.equal(calls[0].blocked,true);assert.equal(calls[0].uid,'owner');assert.equal(events[p.id].state,'banned');
 const access=read('account-access.service.ts').split('gdOperations=async')[1].split('return res.json(await gdContactReview')[0];
 assert.match(access,/if\(!platformAdministrator\(u,profile\)\)throw/);
 const messaging=read('messaging.service.ts');assert.ok(!messaging.includes('gdSignal6h'));
 const faq=fs.readFileSync(path.join(__dirname,'../../app/src/app/legal/faq.component.ts'),'utf8');
 const topic=JSON.parse(faq.split('const topics = [')[1].split(/,\s*\{\s*id:\s*'owners'/)[0]);
 assert.ok(topic.items.some(x=>x.answer[0].includes('délibérément')));
 console.log('PASS 6h — signalement, pagination, classement, validation, conflit, décision unique, FAQ');
})().catch(err=>{console.error(err);process.exitCode=1});
