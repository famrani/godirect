'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const strip=s=>require('node:module').stripTypeScriptTypes(s);
const read=p=>fs.readFileSync(path.resolve(__dirname,'../../app/src/app/'+p+'.ts'),'utf8');
const policy=strip(read('services/login-destination').replace(/^export /gm,''));
const {gdOwnerDestination,gdLoginLoop}=Function(policy+'\nreturn {gdOwnerDestination,gdLoginLoop}')();
const dest='/boat/boat-gdqa-owner01-4/admin/reservations?bookingId=-P991&balanceCheckout=returned';
assert.ok(gdOwnerDestination(dest));assert.ok(gdOwnerDestination('/property/abc/admin/reservations'));
assert.ok(!gdOwnerDestination('/boat/a/my-bookings?next=/admin/reservations'));
assert.ok(gdLoginLoop('/account/login?returnUrl=a'));
async function guardTest(){
 const g=read('services/listing-publication.guard');
 const part=g.slice(g.indexOf(' async canActivateChild'),g.lastIndexOf('}'));
 const Guard=Function('internalAssetUrl','dedicatedAsset','firstValueFrom','return '+strip('class Guard{'+part+'}'))(x=>x,()=>null,x=>x);
 for(const mode of ['owner','wrong','expired','guest','denied']){
  const guard=new Guard();
  Object.assign(guard,{auth:{headers:async()=>{if(mode==='guest')throw Error('Connectez-vous pour continuer.');return {}}},
   http:{get:async()=>{if(mode==='expired'||mode==='denied')throw {status:mode==='expired'?401:403};return {ownsAsset:true,scope:mode==='owner'?'boat/boat-gdqa-owner01-4':'boat/different'}}},
   router:{createUrlTree:([path],{queryParams})=>({path,...queryParams})}});
  const r=await guard.canActivateChild({},{url:dest});
  if(mode==='owner')assert.equal(r,true);
  else if(mode==='wrong'||mode==='denied')assert.equal(r.path,'/__asset_unavailable');
  else {assert.equal(r.path,'/account/login');assert.equal(r.role,'assetOwner');assert.equal(r.returnUrl,dest);assert.equal(r.expired,mode==='expired'?'1':undefined);}
 }
}
const src=read('login/login/login.component');
const extract=(a,b)=>{const i=src.indexOf(a),j=src.indexOf(b,i);assert.ok(i>=0&&j>i);return src.slice(i,j)};
const body=extract('  async ngOnInit()', '  private async redeemCustomerEntry')+
extract('  get signedIn()', '  get f()')+extract('  private async gdRecordCustomerLogin()', '  async loginWithEmail()');
const win={location:{hostname:'owner01-qa.godirect.fr',pathname:'/account/login'},addEventListener(_,fn){this.listen=fn},removeEventListener(){this.listen=null}};
const C=Function('window','location','portalFor','inject','ChangeDetectorRef','siteReturn','dedicatedPortalHome','gdPhonePolicy','firstValueFrom',
 policy+'\nreturn '+strip('class Login{'+body+'}'))(win,win.location,()=> 'asset',()=>({markForCheck(){}}),{},v=>v,()=>null,http=>http.policy(),x=>x);
async function scenario(mode){
 const c=new C(),nav=[],posts=[];
 const q=new Map([['role','customer'],['returnUrl',dest]]);
 if(mode==='choose')q.set('chooseAccount','1');
 Object.assign(c,{access:{authenticatedUid:'u',isAuthenticated:mode!=='late'},route:{snapshot:{queryParamMap:q}},
 session:{user:async()=>{if(mode==='late'&&!c.access.isAuthenticated)throw Error();return {uid:'u'}},headers:async()=>({})},
 http:{post:async(_,x)=>posts.push(x),policy:async()=>{if(mode==='expired')throw {status:401};return {required:mode==='phone'}}},
 router:{url:'/account/login?role=customer',navigateByUrl:async url=>{nav.push(url);return true},createUrlTree:x=>x[0],serializeUrl:x=>x},
 closeError(){},withTimeout:x=>x});
 await c.ngOnInit();
 if(mode==='late'){c.access.isAuthenticated=true;win.listen();win.listen();}
 await new Promise(resolve=>setImmediate(resolve));
 if(mode==='choose'||mode==='expired')assert.deepEqual(nav,[]);
 else assert.deepEqual(nav,[mode==='phone'?'/account/verify-phone':dest]);
 if(mode==='expired')assert.ok(c.gdExpired);
 if(mode==='choose'){await c.continueWithCurrentAccount();assert.deepEqual(posts,[{}]);assert.deepEqual(nav,[dest]);}
 c.ngOnDestroy();
}
(async()=>{await guardTest();for(const m of ['ready','late','choose','expired','phone'])await scenario(m);
 console.log('PASS Focus 6a — role, bookingId, delayed auth, account choice, expired token and phone verification');
})().catch(e=>{console.error(e);process.exitCode=1});
