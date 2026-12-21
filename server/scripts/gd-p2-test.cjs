// From repository root, Node 24. Uses in-memory fixtures only.
process.chdir(require('node:path').resolve(__dirname,'../src/app/services'));
const fs=require('fs'),assert=require('node:assert/strict'),strip=s=>require('node:module').stripTypeScriptTypes(s.replace(/^import .*$/gm,'').replaceAll('export ',''),{mode:'transform'});
const read=f=>fs.readFileSync(f+'.ts','utf8'),section=(s,a,b)=>s.slice(s.indexOf(a),s.indexOf(b,s.indexOf(a)));
const msg=read('messaging.service');
const code=read('gd-p2')+section(read('asset-paths.service'),'export const ASSET_TYPES','export function assetPath')+read('gd-indexed')+section(read('asset-delegation'),'export function activeDelegation','export function assetPermission')+section(read('messaging-contact'),'export function customerConcierge','export function assetMessageContacts')+section(read('messaging-policy'),'export interface MessageScope','export function messageParticipants')+'class Test{'+section(msg,' private async root()', ' private id(')+section(msg,' private async supportState(', ' private pendingOffers(')+'}';
const {Test,canMessage,ownerAssets,gdAuthRead,cursorRank,orderedSupport}=Function('createHash',strip(code)+';return {Test,canMessage,ownerAssets,gdAuthRead,cursorRank,orderedSupport}')(require('node:crypto').createHash);
for(const file of ['portal-sites','auth-session.service','admin-operations','registration-phone','../components/webServer.component','account-access.service','messaging.service','gd-p2',
 '../../../../app/src/app/services/asset-access.service','../../../../app/src/app/services/gd-profile-flight','../../../../app/src/app/services/gd-phone-policy','../../../../app/src/app/services/legal.service','../../../../app/src/app/messaging/messaging.component','../../../../app/src/app/messaging/message-notifications.service']){
 require('node:module').stripTypeScriptTypes(read(file),{mode:'transform'});
}
const data={assets:{pool:{p:{ownerId:'owner'},other:{ownerId:'other'}}},backendusers:{admin:{isAdmin:true}},bookings:{pool:{p:{b:{ownerId:'owner',customerId:'client'}}}},assetDelegations:{pool:{p:{staff:{ownerId:'owner',conciergeId:'staff',assetType:'pool',assetId:'p',permissions:{bookings:true},active:true}}}},messageThreads:{}};
for(const [kind,recipientId] of [['reservation',null],['asset','owner'],['concierge','staff'],['concierge_admin','staff'],['subscription',null]]){
const rental=['reservation','asset'].includes(kind);
data.messageThreads[kind]={kind,type:'pool',assetId:'p',ownerId:'owner',customerId:rental?'client':null,bookingId:kind==='reservation'?'b':'',recipientId,audience:rental?'rental':'management'}
}
data.messageThreads.support={kind:'gd_support',ownerId:'client',assetId:'client',recipientId:'client',type:'support',audience:'management'};
let hits=[];const test=new Test();test.store={db:{ref(path){let f,k;return {orderByChild(field){f=field;return this},equalTo(key){k=key;return this},async once(){hits.push(path);let v=path.split('/').reduce((x,y)=>x?.[y],data);if(f)v=Object.fromEntries(Object.entries(v||{}).filter(([,r])=>r[f]===k));return{val:()=>structuredClone(v)}}}}}};
const visible=(r,t,u)=>Object.keys(t).filter(k=>canMessage(r,u,t[k])).sort();
(async()=>{
for(const uid of ['owner','client','staff','other','admin']){
hits=[];const u={uid},expected=visible(data,data.messageThreads,u);
const [{root,threads}]=await Promise.all([test.inboxData(u),test.inboxData(u)]);
assert.deepEqual(visible(root,threads,u),expected);
if(uid!=='admin'){assert(!hits.includes('assets')&&!hits.includes('bookings'));assert.equal(hits.filter(p=>p==='assetDelegations').length,1)}
const context=await test.contextData(u);if(uid!=='other')assert(context.assets.pool.p);if(uid==='client')assert(context.bookings.pool.p.b);
}
data.assetDelegations.pool.p.staff.active=false;
let staff={uid:'staff'},r=await test.inboxData(staff);assert.deepEqual(visible(r.root,r.threads,staff),[]);
assert.equal(test.messagesInFlight.size,0);
hits=[];
const [wa,wb]=await Promise.all([ownerAssets(test.store,'owner'),ownerAssets(test.store,'owner')]);
assert.equal(hits.filter(k=>k==='assets/pool').length,1);
wa.pool.extra={};assert.equal(wb.pool.extra,undefined);
await ownerAssets(test.store,'owner');assert.equal(hits.filter(k=>k==='assets/pool').length,2);
const site={assets:data.assets,belongs:t=>t.assetId==='p'||t.kind==='gd_support'};
hits=[];
const c=await test.contextData({uid:'client'},site);
assert.equal(c.bookings.pool.p.b.customerId,'client');
assert(!c.assets.pool.other);
assert(!hits.includes('bookings')&&!hits.includes('assets')&&!hits.includes('bookings/pool/other'));
const scoped=await test.contextData({uid:'client'},undefined,{type:'pool',assetId:'p'});
assert(scoped.assets.pool.p&&!scoped.assets.pool.other);
const ctx=await test.inboxData({uid:'client'},site);
assert.deepEqual(visible(ctx.root,ctx.threads,{uid:'client'}),visible(data,data.messageThreads,{uid:'client'}));
let calls=0;
const authStore={auth:{async verifyIdToken(token,revoked){calls++;assert.equal(revoked,true);if(token==='bad')throw Error('expired');return {uid:token}}}};
const get=token=>gdAuthRead({method:'GET',path:'/messaging/threads'},authStore,token);
assert.deepEqual((await Promise.all([get('a'),get('b'),get('a')])).map(x=>x.uid),['a','b','a']);
assert.equal(calls,2);await get('a');assert.equal(calls,3);
await assert.rejects(get('bad'));await assert.rejects(get('bad'));assert.equal(calls,5);
const legacy='efe81111-2a33-4208-a431-123456789012';
const second='-z123456789012345678';
const values={[second]:{createdAt:1900000000000,senderId:'owner'},[legacy]:{createdAt:1700000000000,senderId:'owner'}};
const rank=cursorRank(legacy,values[legacy]);
assert.equal(rank.length,20);
assert.deepEqual(orderedSupport(values).rows.map(([k])=>k),[legacy,second]);
data.messageMessages={support:values};
const supp=await test.supportState('support','client',rank,{});
assert.deepEqual(supp.incoming.map(([k])=>k),[second]);
assert.equal((await test.supportState('support','client',second,{})).incoming.length,0);
const route=section(msg," app.post('/api/messaging/threads/:threadId/read'","\n }));");
let ack;
const register=Function('legacyNotice','cursorRank','fail','app','wrap',strip('class A{routes(){'+route+'\n }));}}')+';return new A()');
const instance=register(k=>k===legacy,cursorRank,(c,s)=>Object.assign(Error(c),{status:s}),{post(_,fn){ack=fn}},x=>x);
let cursor=null;
Object.assign(instance,{user:async()=>({uid:'client'}),id:()=> 'support',access:async()=>({kind:'gd_support'}),store:{db:{ref(path){
 const v=path.startsWith('messageReads/')?cursor:values[path.split('/').pop()];
 return {once:async()=>({val:()=>v,exists:()=>!!v}),transaction:async f=>{cursor=f(cursor)}};
}}}});
instance.routes();
const mark=k=>ack({body:{lastMessageId:k}},{json:v=>v});
await mark(legacy);assert.equal(cursor,rank);await mark(second);await mark(legacy);assert.equal(cursor,second);
await assert.rejects(mark('../bad'),/invalid_message_cursor/);
await assert.rejects(mark('-x123456789012345678'),/invalid_message_cursor/);
instance.access=async()=>({kind:'asset'});await assert.rejects(mark(legacy),/invalid_message_cursor/);
const flight=read('../../../../app/src/app/services/gd-profile-flight');
const {gdContext,gdRoles,gdPhoneRead}=Function('firstValueFrom','timeout',strip(flight)+';return {gdContext,gdRoles,gdPhoneRead}')(async x=>x,()=>1);
let requests=0;
const http={get(url){requests++;return {pipe(){return url.endsWith('context')?{accountRoles:{roles:['customer']}}:{roles:['admin']}}}}};
const head={get:()=> 'Bearer a'};
const roles=await Promise.all([gdContext(http,'a'),gdRoles(http,head),gdRoles(http,{get:()=> 'Bearer b'})]);
assert.equal(requests,2);assert.deepEqual(roles[1].roles,['customer']);assert.deepEqual(roles[2].roles,['admin']);
await Promise.all([gdPhoneRead(http,head),gdPhoneRead(http,head)]);assert.equal(requests,3);
await gdPhoneRead(http,head);assert.equal(requests,4);
console.log('PASS P2: site scope, legacy bookings, owner, client, admin, revoked grant, token isolation, retry, support UUID, monotonic reads, profile deduplication');
})().catch(e=>{console.error(e);process.exitCode=1});
