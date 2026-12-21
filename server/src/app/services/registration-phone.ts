import type {NextFunction, Request, Response} from 'express';
import type {FirebaseService} from './firebase.service.js';

export function verifiedRegistrationPhone(value: unknown): string {
  return typeof value === 'string' && /^\+[1-9]\d{7,14}$/.test(value) ? value : '';
}

export function hasOptionalRegistrationPhone(profile:any): boolean {
  const role=String(profile?.role||'').trim().toLowerCase();
  return !!profile&&['customer','client','renter','tenant','locataire'].includes(role)&&
    !profile.isAdmin&&!profile.roles?.admin&&!profile.roles?.assetOwner&&!profile.roles?.concierge&&!profile.roles?.serviceProvider;
}

export function profilePhone(profile:any, fallback:string):string {
 const saved=profile?.phone;
 if(typeof saved!=='string')return fallback;
 const clean=saved.trim().replace(/[\s().-]/g,'');
 return /^0[1-9]\d{8}$/.test(clean)?'+33'+clean.slice(1):clean;
}
export function customerPhoneTarget(profile:any):string {
  return profilePhone(profile,'');
}

export function requiresRegistrationPhone(profile: any): boolean {
  return !hasOptionalRegistrationPhone(profile) && (!profile || profile.phoneVerificationRequired === true);
}

export async function assertRegistrationPhone(store: FirebaseService, identity: {uid: string; phone_number?: string}) {
  const profile = (await store.db.ref('backendusers/'+identity.uid).once('value')).val();
  if(hasOptionalRegistrationPhone(profile)){
    const target=customerPhoneTarget(profile);
    if(!target)return;
    if(!profile.pendingPhoneVerification&&verifiedRegistrationPhone(identity.phone_number)===target)return;
    const account=await store.auth.getUser(identity.uid);
    if(!account.disabled&&verifiedRegistrationPhone(account.phoneNumber)===target)return;
    throw Object.assign(Error('phone_verification_required'),{status:403});
  }
  const pending=verifiedRegistrationPhone(profile?.pendingPhoneVerification);
  if (!pending && (!requiresRegistrationPhone(profile)||verifiedRegistrationPhone(identity.phone_number))) return;
  const user = await store.auth.getUser(identity.uid);
  if (!user.disabled && verifiedRegistrationPhone(user.phoneNumber) && (!pending||pending===user.phoneNumber)) return;
  throw Object.assign(Error('phone_verification_required'), {status: 403});
}

// Only downgrade requests for public listing data. The normal route still
// checks the hostname, publication status and visibility as for any visitor.
function gdPublicListingRead(req:Request):boolean {
  if(req.method!=='GET'||req.query?.preview!==undefined||req.query?.excludeBookingId!==undefined)return false;
  const path=req.path.replace(/\/$/,'');
  return path==='/assets'||path==='/asset-types'||
    /^\/assets\/[a-zA-Z0-9_-]{1,180}(?:\/faqs)?$/.test(path)||
    /^\/resources\/(?:property|boat|car|parking|pool)(?:\/[a-zA-Z0-9_-]{1,180})?$/.test(path)||
    /^\/listing-content\/(?:property|boat|car|parking|pool)\/[a-zA-Z0-9_-]{1,180}$/.test(path)||
    /^\/listings\/(?:property|boat|car|parking|pool)\/[a-zA-Z0-9_-]{1,180}\/visibility$/.test(path)||
    /^\/assets\/(?:property|boat|car|parking|pool)\/[a-zA-Z0-9_-]{1,180}\/calendar$/.test(path);
}

// Only a successfully authenticated request may reuse its identity.
type VerifiedIdentity=Awaited<ReturnType<FirebaseService['auth']['verifyIdToken']>>;
const verifiedRequests=new WeakMap<Request,{
 store:FirebaseService, token:string, identity:VerifiedIdentity, phone:boolean
}>();
export function gdRemember(req:Request,store:FirebaseService,token:string,identity:VerifiedIdentity){
 verifiedRequests.set(req,{store,token,identity,phone:false});
}
export function gdVerified(req:Request,store:FirebaseService,token:string){
 const v=verifiedRequests.get(req);
 return v&&v.store===store&&v.token===token&&token?v:undefined;
}

export function registrationPhoneGuard(store: FirebaseService) {
  const onboarding = new Set([
    'POST /customer-entry/complete','POST /customer-entry/redeem','POST /me/session','GET /me/phone-verification','POST /me/phone-verification',
    'POST /me/change-email','GET /me/profile','GET /me/roles','GET /me/avatar','GET /me/context',
    'PUT /me/profile','PUT /me/avatar','POST /me/verification-email',
    'GET /me/legal','POST /me/legal/accept'
  ]);
  return async (req: Request, _res: Response, next: NextFunction) => {
    const token = /^Bearer\s+(.+)$/i.exec(String(req.headers.authorization||''))?.[1];
    if (!token || onboarding.has(req.method+' '+req.path.replace(/\/$/, ''))) return next();
    const verified=gdVerified(req,store,token);
    const identity = verified?.identity ?? await store.auth.verifyIdToken(token).catch(()=>null);
    if (!identity) return next();
    try {
      const start=Date.now();
      await assertRegistrationPhone(store, identity);
      if(verified)verified.phone=true;
      if(_res.locals?.gdP2)_res.locals.gdP2.phone=Date.now()-start;
      if(process.env.GD_API_TIMINGS==='true'&&req.path.startsWith('/messaging/'))
        console.info('[GoDirect P1] phone',Date.now()-start,'ms');
      next();
    }
    catch (error) {
      if((error as any)?.status===403 && (error as any)?.message==='phone_verification_required' && gdPublicListingRead(req)){
        // Do not pass an authenticated preview or private calendar to the next handler.
        delete req.headers.authorization;
        return next();
      }
      return next(error);
    }
  };
}
