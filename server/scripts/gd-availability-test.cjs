const assert=require('node:assert/strict');
const fs=require('node:fs');
const path='app/src/app/messaging/messaging.component.';
const ts=fs.readFileSync(path+'ts','utf8');
const html=fs.readFileSync(path+'html','utf8');
const part=(a,b)=>ts.slice(ts.indexOf(a),ts.indexOf(b,ts.indexOf(a)));
const code=part(' async ngOnInit()', ' ngOnDestroy(')+part(' private async contactRoute(', ' private async gdShowSentThread');
const View=Function('timeout','firstValueFrom','inquiryFromQuery','window','document','setInterval',
 require('node:module').stripTypeScriptTypes('class V{'+code+'}',{mode:'transform'})+';return V')(
 ms=>ms,x=>x,()=>null,{addEventListener(){}},{addEventListener(){}},()=>0);
const url=new URL('https://owner01.godirect.fr/messages?contactType=boat&contactAsset=boat-gdqa-owner01-4&availability=1');
const params=url.searchParams;
const tick=()=>new Promise(r=>setImmediate(r));
const stream={subscribe(){}};
let calls=[],inbox=0,emit,renders=0;
const good={assetName:'Boat',contacts:[{role:'owner',id:'o1'}]};
let response=good;
const v=Object.assign(new View(),{
 auth:{user:async()=>({uid:'renter'})},route:{snapshot:{queryParamMap:params},queryParamMap:{subscribe(fn){emit=fn;fn(params)}}},
 subscriptions:{add(){}},notifications:{connection:stream,changes:stream},changeDetector:{markForCheck(){renders++}},
 contactKey:'',contactRequest:0,inboxRequest:0,selection:0,options:async()=>({}),
 http:{get(path,opts){calls.push([path,opts.params]);return {pipe(ms){assert.equal(ms,12000);return response}}}},
 t:n=>String(n),reload:async()=>{inbox++},contextRoute:async()=>{}
});
(async()=>{
 await v.ngOnInit();await tick();
 assert.deepEqual(calls,[['/api/messaging/contact',{type:'boat',assetId:'boat-gdqa-owner01-4'}]]);
 assert.equal(inbox,0);assert.equal(v.recipientId,'o1');assert(v.contactInfo);assert(!v.contactLoading&&v.availabilityRequest&&!v.bookingContact&&renders);
 emit(new URLSearchParams());await tick();assert.equal(inbox,1);assert(!v.availabilityRequest);
 response={contacts:[]};emit(params);await tick();assert(v.error&&!v.contactInfo&&!v.contactLoading);
 response=good;v.retryAvailability();await tick();assert(v.contactInfo&&!v.error);
 let resolve;response=new Promise(r=>resolve=r);
 const next=new URLSearchParams(params);next.set('contactAsset','second');
 emit(next);await tick();response=good;emit(params);await tick();
 resolve({assetName:'Old',contacts:[{role:'owner',id:'old'}]});await tick();
 assert.equal(v.recipientId,'o1');assert.equal(v.contactInfo.assetId,params.get('contactAsset'));
 assert(html.includes("availabilityRequest ? 'gd-availability-page'"));
 assert(html.includes('(click)="retryAvailability()"'));assert(html.includes('(click)="sendAvailability()"'));
 console.log('PASS availability: tenant link, no inbox dependency, return, retry, stale response');
})().catch(err=>{console.error(err);process.exitCode=1});
