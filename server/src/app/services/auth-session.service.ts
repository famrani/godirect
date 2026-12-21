import {gdJoinCustomerSite} from './owner-customers.service.js';
import {gdVerified,profilePhone,customerPhoneTarget,hasOptionalRegistrationPhone,requiresRegistrationPhone,verifiedRegistrationPhone} from './registration-phone.js';
import type {Request,Response} from 'express';import type {FirebaseService} from './firebase.service.js';
const fail=(status:number,code:string)=>Object.assign(Error(code),{status});
const blocked=(p:any)=>['disabled','blocked','suspended','deleted'].includes(String(p?.state||'').toLowerCase());
/** Authentication metadata only. Business roles, Stripe links and legal acceptance are never client inputs. */
export class AuthSessionService {
 constructor(private store:FirebaseService){}
 phoneStatus=async(req:Request,res:Response)=>{
  const token=/^Bearer\s+(.+)$/i.exec(String(req.headers.authorization||''))?.[1];
  if(!token)throw fail(401,'authentication_required');
  const identity=(req.method==='GET'?gdVerified(req,this.store,token)?.identity:null)
   ?? await this.store.auth.verifyIdToken(token,true).catch(()=>null);
  if(!identity)throw fail(401,'invalid_authentication');
  const ref=this.store.db.ref('backendusers/'+identity.uid);
  const [record,user]=await Promise.all([ref.once('value'),this.store.auth.getUser(identity.uid)]);
  let profile=record.val();
  if(user.disabled||blocked(profile))throw fail(403,'account_disabled');
  const phone=verifiedRegistrationPhone(user.phoneNumber);
  if(req.method==='POST'){
   if(!phone)throw fail(403,'phone_verification_required');
   const result=await ref.transaction((old:any)=>{
    if(blocked(old)||profilePhone(old,phone)!==phone)return;
    return {...(old||{role:'customer',state:'active',createdTS:Date.now(),phoneVerificationRequired:true,
     userId:identity.uid,email:user.email||'',emailverified:user.emailVerified}),phone,pendingPhoneVerification:null,modifiedTS:Date.now()};
   });
   if(!result.committed){
    if(blocked(result.snapshot.val()))throw fail(403,'account_disabled');
    throw fail(409,'profile_phone_changed');
   }
   profile=result.snapshot.val();
  }
  return res.setHeader('Cache-Control','no-store').json(gdPhoneSummary(identity,user,profile));
 };

 sync=async(req:Request,res:Response)=>{
  res.setHeader('Cache-Control','no-store');const token=/^Bearer\s+(.+)$/i.exec(String(req.headers.authorization||''))?.[1];if(!token)throw fail(401,'authentication_required');let identity:any;
  try{identity=await this.store.auth.verifyIdToken(token,true);}catch{throw fail(401,'invalid_authentication');}
  const user=await this.store.auth.getUser(identity.uid);if(user.disabled)throw fail(403,'account_disabled');const ref=this.store.db.ref(`backendusers/${identity.uid}`);await ref.once('value');const now=Date.now();
  const result=await ref.transaction((old:any)=>{if(blocked(old))return;const base=old||{role:'customer',state:'active',createdTS:now,phoneVerificationRequired:true};const name=String(base.displayName||[base.firstname||base.firstName,base.lastname||base.lastName].filter(Boolean).join(' ')||user.displayName||'').slice(0,240);
   return {...base,...(typeof base.phone!=='string'&&verifiedRegistrationPhone(user.phoneNumber)?{phone:user.phoneNumber}:{}),userId:identity.uid,uid:identity.uid,email:String(user.email||base.email||''),emailverified:user.emailVerified===true,displayName:name,photoURL:String(base.photoURL||user.photoURL||'').slice(0,2000),provider:base.provider||identity.firebase?.sign_in_provider||'firebase',modifiedTS:now};
  },undefined,false);
  if(!result.committed)throw fail(403,'account_disabled');if(req.body?.gdCustomerLogin===true)
    await gdJoinCustomerSite(this.store,req,identity,result.snapshot.val());
  return res.json(result.snapshot.val());
 };
}

export function gdPhoneSummary(identity:any,user:any,profile:any){
  if(user.disabled||blocked(profile))throw fail(403,'account_disabled');
  const phone=verifiedRegistrationPhone(user.phoneNumber);
  const optional=hasOptionalRegistrationPhone(profile);
  const target=optional?customerPhoneTarget(profile):profilePhone(profile,phone);
  const verified=!!phone&&target===phone;
  return {
   canRestoreCustomer:!profile && !identity.admin && !user.customClaims?.admin &&
     [identity.role,user.customClaims?.role].every(r=>!r||r==='customer'),
   phoneVerificationOptional:hasOptionalRegistrationPhone(profile),
   required:!verified&&(!!target||requiresRegistrationPhone(profile)),
   verified,
   phone:target
  };
}
