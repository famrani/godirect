// Run from the project root using Node 24. No network or real user data.
const fs=require('node:fs'),assert=require('node:assert/strict');
const read=f=>fs.readFileSync(f,'utf8');
const api='server/src/app/services/',app='app/src/app/';
const part=(s,a,b)=>{const i=s.indexOf(a),j=s.indexOf(b,i+1);assert(i>=0&&j>i,a);return s.slice(i,j)};
const load=(code,vars={})=>Function(...Object.keys(vars),require('node:module').stripTypeScriptTypes(
 'function setup(){'+code.replace(/^import .*$/gm,'').replaceAll('export ','')+'}',{mode:'transform'})+';return setup()')(...Object.values(vars));
const helpers=read(api+'gd-p2.ts')+'\n'+read(api+'gd-p4.ts');
const {recipientPage,gdAuthRead,gdCursorState,gdSignal}=load('\n'+helpers+'\nreturn {recipientPage,gdAuthRead,gdCursorState,gdSignal}',{createHash:require('node:crypto').createHash});
const component=read(app+'messaging/messaging.component.ts'),notice=read(app+'access-notice.component.ts');
const page=Array.from({length:638},(_,i)=>({type:'pool',kind:'subscription',audience:'management',assetId:String(i).padStart(3,'0'),ownerId:'owner',listingOwner:{name:i===637?'André':'Camille'}}));
const tick=()=>new Promise(r=>setImmediate(r));
(async()=>{
 const items=[];
 for(let offset=0;offset<638;offset+=25){
  const res=recipientPage([...page].reverse(),{offset},'admin',true);
  assert.equal(res.more,offset+25<638);items.push(...res.items);
 }
 assert.deepEqual(items,page);
 assert.equal(recipientPage(page,{search:'andre'},'admin',true).items[0].assetId,'637');
 assert.equal(recipientPage(page,{group:'customers'},'admin',true).items.length,0);
 assert.equal(recipientPage(page,{group:'godirect'},'owner',false).items.length,25);
 const target={type:'pool',kind:'reservation',assetId:'637',bookingId:'b637',audience:'rental'};
 assert.deepEqual(recipientPage([...page,target],{targetKind:'reservation',targetBooking:'b637',targetAudience:'rental'},'x',false).items,[target]);
 const views=part(component,' recipientQuery='," pane:'list'")+part(component,' async reload(', ' async start(')+part(component,' private async contextRoute(', ' private async contactRoute(');
 const View=load('class V{'+views+'}return V',{timeout:()=>1,firstValueFrom:async v=>v});
 const q=o=>({get:key=>o[key]??null});
 let last,called=[],wait;
 const v=Object.assign(new View(),{inboxRequest:0,options:async()=>({}),route:{snapshot:{queryParamMap:q({})}},contextKey:c=>c.assetId,
  group:()=>'',changeInterlocutor(){},assetKey:c=>c.type+'/'+c.assetId,start:async()=>{last=v.contextIndex},
  http:{get(url,{params}){called.push(url);return {pipe(){
   if(url.endsWith('/threads'))return [];
   if(params.search==='late')return new Promise(r=>wait=r);
   const p=recipientPage([...page,target],params,'admin',true);
   return {body:p.items,headers:{get:()=>p.more?'1':'0'}};
  }}}}});
 await v.reload();await v.contextRoute(q({}));assert.deepEqual(called,['/api/messaging/threads']);
 v.toggleComposer(true);await tick();assert.equal(v.contexts.length,25);
 await v.loadRecipients(true);assert.equal(v.contexts.length,50);
 await v.reload();assert.equal(v.contexts.length,50);assert.equal(called.length,4);
 v.recipientQuery='late';const old=v.loadRecipients();await tick();
 v.recipientQuery='andre';await v.loadRecipients();wait({body:[page[0]],headers:{get:()=>null}});await old;
 assert.equal(v.contexts[0].assetId,'637');
 v.recipientQuery='late';const closing=v.loadRecipients();await tick();v.toggleComposer(false);
 wait({body:[page[1]]});await closing;assert.equal(v.contexts.length,0);
 await v.contextRoute(q({...target,open:'1'}));assert.equal(last,'637');
 let hits=0,auths=0;
 const store={db:{ref(path){return {async once(){hits++;return {val:()=>path}}}}},auth:{async verifyIdToken(token,revoked){assert(revoked);auths++;return token}}};
 await Promise.all(['a','a','b'].map(u=>gdCursorState(store,'thread',u)));assert.equal(hits,4);
 await Promise.all([gdSignal(store,'a'),gdSignal(store,'a')]);assert.equal(hits,5);
 await gdSignal(store,'a');assert.equal(hits,6);
 const call=(path,token='a',method='GET')=>gdAuthRead({method,path},store,token);
 await Promise.all([call('/messaging/threads'),call('/review-access'),call('/assets'),call('/me/context','b'),call('/me/context','a','POST')]);
 assert.equal(auths,3);await call('/review-access');assert.equal(auths,4);
 let checks=0;
 const user={uid:'a',getIdToken:async()=>'t'};
 const Review=load('class R{'+part(notice,' private reviewFlight','\n}')+'\n}return R',{
  location:{host:'qa',pathname:'/messages'},fetch:async()=>{checks++;return {ok:true,json:async()=>({alerts:[]})}}});
 const review=Object.assign(new Review(),{seq:0,access:{},auth:()=>({currentUser:user}),cd:{markForCheck(){}}});
 await review.check();await review.check();assert.equal(checks,1);
 await review.check({type:'gd-session-check'});assert.equal(checks,2);
 user.uid='b';await review.check();assert.equal(checks,3);
 console.log('PASS P4: lazy inbox, 638 recipients, pagination, search, route, stale response, close, cursor reads, auth isolation, review checks');
})().catch(err=>{console.error(err);process.exitCode=1});
