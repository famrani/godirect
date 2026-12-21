// Run from the repository root with Node 24. No network or Firebase credentials.
const assert=require('node:assert/strict'),fs=require('node:fs');
const ts=s=>require('node:module').stripTypeScriptTypes(s,{mode:'transform'});
const read=name=>fs.readFileSync(name+'.ts','utf8');
const part=(s,a,b)=>{const i=s.indexOf(a),j=s.indexOf(b,i+1);assert(i>=0&&j>i,a);return s.slice(i,j)};
const api='server/src/app/services/',app='app/src/app/messaging/';
const phone=read(api+'registration-phone'),msg=read(api+'messaging.service');
const notice=read(app+'message-notifications.service'),view=read(app+'messaging.component');
for(const f of [phone,msg,notice,view,read(api+'account-access.service'),read('server/src/app/components/webServer.component'),read('app/src/app/access-notice.component')])ts(f);
const load=(code,vars={})=>Function(...Object.keys(vars),ts('function run(){'+code.replaceAll('export ','')+'}')+';return run()')(...Object.values(vars));
const test=async()=>{
 let count=0;
 const {gdRemember,registrationPhoneGuard,Service}=load(
  part(phone,'type VerifiedIdentity=', 'export function registrationPhoneGuard')+
  phone.slice(phone.indexOf('export function registrationPhoneGuard')).replace('export ','')+
  'class Service{'+part(msg,' private async user(req:', ' private async root(')+'} return {gdRemember,registrationPhoneGuard,Service}',
  {assertRegistrationPhone:async()=>{count++},gdPublicListingRead:()=>false});
 const req={method:'GET',path:'/messaging/unread',headers:{authorization:'Bearer a'}};
 const service=new Service(),identity={uid:'one'};
 service.store={};service.ready=true;service.identity=async()=> 'fallback';
 gdRemember(req,service.store,'a',identity);
 assert.equal(await service.user(req),'fallback');
 await registrationPhoneGuard(service.store)(req,{},e=>{if(e)throw e});
 assert.equal(count,1);
 assert.equal(await service.user(req),identity);
 assert.equal(await service.user({...req}),'fallback');
 req.headers.authorization='Bearer b';assert.equal(await service.user(req),'fallback');
 req.headers.authorization='Bearer a';service.ready=false;assert.equal(await service.user(req),'fallback');
 const events=[],user={uid:'one',getIdToken:async()=>'token'};
 const empty={unreadMessages:0,unreadThreads:0,latest:[]};
 let result=empty;
 const Notifications=load('class N{'+part(notice,' private invalidated=', ' dismiss()')+'} return N',
  {firstValueFrom:async()=>result,timeout:()=>0});
 const n=Object.assign(new Notifications(),{running:true,uid:user.uid,user:()=>user,generation:1,inFlight:0,messagingReady:true,
  summary:{value:empty,next(x){this.value=x}},state:{accept:()=>null},changes:{next:x=>events.push(x)},http:{get:()=>({pipe(){}})}});
 for(let i=0;i<16;i++)await n.refresh();
 assert.equal(events.length,0);
 result={unreadMessages:2,unreadThreads:2,latest:[{id:'a',lastMessageId:'1'},{id:'b',lastMessageId:'2'}]};
 await n.refresh();assert.deepEqual(events.pop(),['a','b']);
 result={...result,latest:[...result.latest].reverse()};await n.refresh();assert.equal(events.length,0);
 result={...result,latest:[{id:'b',lastMessageId:'3'},result.latest[1]]};await n.refresh();assert.deepEqual(events.pop(),['b']);
 await n.refresh(true);assert.equal(events.pop(),null);
 let now=0;
 const Timer=load('class T{'+part(view,' private async refreshReceivedOffers()', ' async ngOnInit(')+'} return T',{Date:{now:()=>now}});
 let full=0,history=0;
 const idle=Object.assign(new Timer(),{live:'live',foreground:()=>true,lastReconcile:0,selected:{customerId:'one'},uid:'one',
  pendingOffers:[],dateProposals:[],messages:[],history:()=>history++,queueInbox:()=>full++});
 for(now=15000;now<=120000;now+=15000)await idle.refreshReceivedOffers();
 assert.equal(full,1);assert.equal(history,0);
 idle.lastReconcile=now;idle.latestReceivedOffer={id:'a'};await idle.refreshReceivedOffers();assert.equal(history,1);
 const View=load('class V{'+part(view,' private lastReconcile=', ' private scheduleRead(')+part(view,' private async sync(ids:', '\n }')+'\n }} return V');
 const calls=[];
 const v=Object.assign(new View(),{foreground:()=>true,selected:{id:'a'},reload:async keep=>calls.push(keep?'threads':'all'),history:async()=>calls.push('messages')});
 await v.sync(new Set(['b']));assert.deepEqual(calls.splice(0),['threads']);
 await v.sync(new Set(['a']));assert.deepEqual(calls.splice(0),['threads','messages']);
 v.queueInbox(['b']);v.queueInbox(null);clearTimeout(v.debounce);
 await v.drainInbox();assert.deepEqual(calls.splice(0),['all','messages']);
 v.reload=async()=>{v.queueInbox(['a']);v.selection=2};
 await v.drainInbox();clearTimeout(v.debounce);assert.equal(v.changedThreads.has('a'),true);assert.equal(calls.length,0);
 v.foreground=()=>false;v.queueInbox(null);assert.equal(v.queuedAll,false);
 console.log('PASS P1: idle, same count, order, WS invalidation, coalescing, late event, selection, hidden page, request isolation and phone guard');
};
test().catch(e=>{console.error(e);process.exitCode=1});
