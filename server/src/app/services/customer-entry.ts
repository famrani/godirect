import {godirectHostnameMode as gdSignupMode} from './deployment-config.js';
import {createHash,randomBytes} from 'node:crypto';
import {domainScope} from './portal-sites.js';
import {isTestSite,portalFor} from './portal-policy.js';
import {customerPhoneTarget,hasOptionalRegistrationPhone,verifiedRegistrationPhone} from './registration-phone.js';

const centralOrigin=(host:string)=>isTestSite(host)?'https://test-platform.godirect.fr':'https://godirect.fr';
const randomCode=()=>randomBytes(32).toString('hex');
const digest=(value:string)=>createHash('sha256').update(value).digest('hex');
const cookieName='__Host-gd-customer-entry';
const cookieOptions={httpOnly:true,secure:true,sameSite:'lax' as const,path:'/'};
type Flow={origin:string;central:string;target:string;browser:string;expires:number;uid?:string};

function customerPath(raw:unknown,origin:string){
 if(typeof raw!=='string'||raw.length>2048||!raw.startsWith('/')||raw.startsWith('//')||/[\\\x00-\x1f]/.test(raw))return '/';
 const target=new URL(raw,origin);
 return target.origin===origin&&/^\/(?:$|(?:messages|account\/(?:profile|bookings|ratings)|boat|car|property|parking|pool)(?:\/|$))/.test(target.pathname)
  ?target.pathname+target.search+target.hash:'/';
}

export function installCustomerEntry(app:any,store:any){
 const pending=new Map<string,Flow>();
 // Only use a site previously established by /start. Never put the entry secret in mail.
 app.locals.gdSignupSiteForEntry=(key:unknown,host:string)=>{
   if(typeof key!=='string')return '';
   const flow=pending.get(key);
   if(!flow || flow.expires<=Date.now() || flow.central!=='https://'+host)return '';
   return new URL(flow.origin).hostname;
 };

 const wrap=(fn:any)=>(req:any,res:any,next:any)=>{
  res.set('Cache-Control','no-store').set('Referrer-Policy','no-referrer');
  Promise.resolve(fn(req,res)).catch(next);
 };
 app.get('/api/customer-entry/email-return/:site',wrap(async(req:any,res:any)=>{
  const label=req.params.site;
  if(typeof label!=='string'||!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))return res.sendStatus(400);
  const host=label+'.godirect.fr';
  if(portalFor(host)!=='asset'||gdSignupMode(host)!==gdSignupMode(req.hostname)||
     !await domainScope(store,host))return res.sendStatus(404);
  return res.redirect(303,'https://'+host+'/account/login');
 }));
 app.get('/api/customer-entry/start',wrap(async(req:any,res:any)=>{
  const host=req.hostname,origin='https://'+host;
  if(portalFor(host)!=='asset'||!await domainScope(store,host))return res.sendStatus(404);
  const now=Date.now();
  for(const [key,flow] of pending)if(flow.expires<=now)pending.delete(key);
  if(pending.size>=2000)return res.sendStatus(429);
  const state=randomCode(),browser=randomCode(),central=centralOrigin(host);
  pending.set(state,{origin,central,target:customerPath(req.query.returnUrl,origin),browser:digest(browser),expires:now+20*60_000});
  res.cookie(cookieName,browser,{...cookieOptions,maxAge:20*60_000});
  const verify='/account/verify-phone?'+new URLSearchParams({customerEntry:state,...(req.query.mode==='verify'?{verify:'1'}:{})});
  if(req.query.mode==='verify')return res.redirect(303,central+verify);
  const page=req.query.mode==='signup'?'signup':'login';
  return res.redirect(303,central+'/account/'+page+'?'+new URLSearchParams({role:'customer',returnUrl:verify,...(page==='login'?{chooseAccount:'1'}:{})}));
 }));
 app.post('/api/customer-entry/complete',wrap(async(req:any,res:any)=>{
  const key=req.body?.state,flow=pending.get(key),origin='https://'+req.hostname;
  if(!flow||flow.expires<=Date.now()||flow.central!==origin||req.headers.origin!==origin)return res.sendStatus(403);
  const token=/^Bearer (.+)$/i.exec(req.headers.authorization||'')?.[1];
  if(!token)return res.sendStatus(401);
  const identity=await store.auth.verifyIdToken(token,true).catch(()=>null);
  if(!identity)return res.sendStatus(401);
  const [user,profile]=await Promise.all([
   store.auth.getUser(identity.uid),
   store.db.ref('backendusers/'+identity.uid).once('value').then((snap:any)=>snap.val())
  ]);
  if(['disabled','blocked','suspended','deleted'].includes(String(profile?.state||'').toLowerCase()))return res.sendStatus(403);
  if(user.disabled)return res.sendStatus(403);
  if(user.email && user.emailVerified!==true)return res.status(403).json({error:'email_verification_required'});

  const confirmed=verifiedRegistrationPhone(user.phoneNumber);
  const target=customerPhoneTarget(profile);
  if(hasOptionalRegistrationPhone(profile) ? (!!target && confirmed!==target) :
     (!confirmed || (profile?.pendingPhoneVerification && profile.pendingPhoneVerification!==confirmed)))return res.status(403).json({error:'phone_verification_required'});
  if(pending.get(key)!==flow||flow.uid&&flow.uid!==identity.uid)return res.sendStatus(403);
  flow.uid=identity.uid;
  flow.expires=Date.now()+60_000;
  return res.json({url:flow.origin+'/account/login?'+new URLSearchParams({customerArrival:key})});
 }));
 app.post('/api/customer-entry/redeem',wrap(async(req:any,res:any)=>{
  const key=req.body?.state,flow=pending.get(key),origin='https://'+req.hostname;
  const browser=new RegExp('(?:^|;\\s*)'+cookieName+'=([a-f0-9]{64})(?:;|$)').exec(req.headers.cookie||'')?.[1];
  if(!flow?.uid||flow.expires<=Date.now()||flow.origin!==origin||req.headers.origin!==origin||!browser||digest(browser)!==flow.browser)return res.sendStatus(403);
  pending.delete(key);
  res.clearCookie(cookieName,cookieOptions);
  return res.json({uid:flow.uid,token:await store.auth.createCustomToken(flow.uid),returnUrl:flow.target});
 }));
}
