// Node 24, no Firebase credentials. Run from repository root.
const fs=require('node:fs'),assert=require('node:assert/strict');
const strip=s=>require('node:module').stripTypeScriptTypes(s,{mode:'transform'});
const read=name=>fs.readFileSync('server/src/app/services/'+name+'.ts','utf8');
const section=(s,a,b)=>{const i=s.indexOf(a),j=s.indexOf(b,i+1);assert(i>=0&&j>i,a);return s.slice(i,j)};
const msg=read('messaging.service');
const code=section(read('asset-paths.service'),'export const ASSET_TYPES','export function assetPath')+
 read('gd-p2')+read('gd-p3')+read('gd-indexed')+
 section(read('asset-delegation'),'export function activeDelegation','export function assetPermission')+
 section(read('messaging-contact'),'export function customerConcierge','export function assetMessageContacts')+
 section(read('messaging-policy'),'export interface MessageScope','export function messageParticipants')+
 'class Service{'+section(msg,' private async root()', ' private id(')+section(msg,' private readonly counts=', ' private async supportState(')+'}';
const {Service,canMessage,startMessagingKeys}=Function('messageQuery','obsoleteReviewNotice',strip(code.replace(/^import .*$/gm,'').replaceAll('export ',''))+';return {Service,canMessage,startMessagingKeys}')(
 (db,id)=>db.ref('messageMessages/'+id),()=>false);
for(const f of ['firebase.service','messaging.service','gd-p3','gd-indexed','../components/webServer.component'])strip(read(f));
const data={assets:{pool:{p:{ownerId:'owner'},other:{ownerId:'other'}}},backendusers:{admin:{isAdmin:true}},bookings:{pool:{p:{old:{ownerId:'owner',customerId:'client'}}}},assetDelegations:{pool:{p:{staff:{ownerId:'owner',conciergeId:'staff',assetType:'pool',assetId:'p',permissions:{bookings:true},active:true}}}},messageThreads:{}};
for(const [kind,recipientId] of [['reservation',null],['asset','owner'],['concierge','staff'],['concierge_admin','staff'],['subscription',null]]){
 const rental=['reservation','asset'].includes(kind);
 data.messageThreads[kind]={kind,type:'pool',assetId:'p',ownerId:'owner',customerId:rental?'client':null,bookingId:kind==='reservation'?'old':'',recipientId,audience:rental?'rental':'management'};
}
data.messageThreads.support={kind:'gd_support',ownerId:'client',assetId:'client',recipientId:'client',type:'support',audience:'management'};
data.messageMessages={reservation:{one:{senderId:'owner'},two:{senderId:'client'}}};
const events=new Map(),hits=[];
let mismatch=false;
const db={ref(path){
 let field,value;
 const query=()=>path.split('/').reduce((x,y)=>x?.[y],data);
 return {orderByChild(f){field=f;return this},equalTo(v){value=v;return this},
 async once(){hits.push(path);let v=query();if(field)v=Object.fromEntries(Object.entries(v||{}).filter(([,r])=>r[field]===value));return{val:()=>structuredClone(v)}},
 on(event,fn){events.set(path+event,fn);if(event==='child_added')
  for(const [key,row] of Object.entries(query()||{}))if(!mismatch||key!=='support')fn({key,val:()=>row})},
 off(event){events.delete(path+event)}
 };
}};
const connect=v=>events.get('.info/connectedvalue')({val:()=>v});
const tick=()=>new Promise(r=>setImmediate(r));
const service=new Service(),store=service.store={db};
const visible=(r,t,u)=>Object.keys(t).filter(k=>canMessage(r,u,t[k])).sort();
(async()=>{
 const stop=startMessagingKeys(store,db);
 connect(true);assert(!store.gdP3);await tick();assert(store.gdP3);
 for(const uid of ['owner','client','other','staff','admin']){
  hits.length=0;
  const u={uid},expected=visible(data,data.messageThreads,u);
  const {root,threads}=await service.inboxData(u);
  assert.deepEqual(visible(root,threads,u),expected,uid);
  for(const path of ['messageThreads','assets','bookings','assetDelegations','backendusers'])assert(!hits.includes(path),path);
  const context=await service.contextData(u);
  if(uid==='client')assert(context.bookings.pool.p.old);
  assert(!hits.includes('bookings'));
  if(uid!=='admin')assert(!hits.includes('assetDelegations'));
 }
 const site={assets:data.assets,belongs:t=>t.assetId==='other'};
 assert.deepEqual(Object.keys((await service.inboxData({uid:'client'},site)).threads),[]);
 data.assetDelegations.pool.p.staff.active=false;
 const u={uid:'staff'},r=await service.inboxData(u);
 assert.deepEqual(visible(r.root,r.threads,u),[]);
 events.get('assetDelegations/poolchild_changed')({key:'p',val:()=>data.assetDelegations.pool.p});
 assert(!store.gdP3.grants.has('staff'));
 data.bookings.pool.p.old.customerId='new';
 events.get('bookings/poolchild_changed')({key:'p',val:()=>data.bookings.pool.p});
 assert(!store.gdP3.bookings.has('client'));assert(store.gdP3.bookings.get('new').has('pool/p'));
 events.get('messageThreadschild_removed')({key:'reservation'});
 assert(!store.gdP3.threads('client',false).has('reservation'));
 hits.length=0;
 const count=(uid,nonce,read='')=>service.countIncoming(uid,'reservation',{},read,{},false,{nonce});
 assert.equal((await count('client','a')).last,'one');
 assert.equal((await count('owner','a')).last,'two');
 await count('client','a');assert.equal(hits.length,2);
 await count('client','b');assert.equal(hits.length,3);
 assert.equal((await count('client','b','one')).count,0);
 connect(false);assert(!store.gdP3);connect(true);await tick();assert(store.gdP3);
 stop();assert(!store.gdP3);assert.equal(events.size,0);
 mismatch=true;const bad=startMessagingKeys(store,db);connect(true);await tick();assert(!store.gdP3);bad();
 console.log('PASS P3: parity, scoped reads, admin, legacy, isolation, revocation, changes, counters, reconnect and failed check fallback');
})().catch(err=>{console.error(err);process.exitCode=1});
