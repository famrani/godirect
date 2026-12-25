import {gdSidebarTotals} from './gd-sidebar-totals.js';
import {gdPublicAddress} from './gd-public-contact-address.js';
import {gdIdGatePath} from './owner-identity.service.js';
import {createHash as gd8wHash} from 'node:crypto';
import {gd8tWrite} from './gd-publication-write.js';
import {gdPostalOk} from './gd-postcodes.js';
import {gdActiveTypes} from './asset-paths.service.js';
import {gdVerified} from './registration-phone.js';
import {catalogRevision} from './gd-public-catalog.js';
import {ownerAssets,readBranches} from './gd-indexed.js';
import {gdTerms,offerEnabled as splitEnabled} from './booking-offer.js';
import {gdIdGate,gdWaived,gdPublishChecks,gdCanCreate} from './owner-identity.service.js';
import {submitSite,siteEditor,reviewMessage} from './site-review.js';
import {matchesSite} from './portal-sites.js';
import {godirectHostnameMode} from './deployment-config.js';
import {identityVerified, ownerIdentityPath, ownerIdentityRecord, OwnerIdentityService} from './owner-identity.service.js';
import {clickAndBoatReviewDisplay,listingReviewCards,ratingSummary} from './workspace-feedback.js';
import {checkoutSessionMatches,expiredCheckoutUpdate} from './listing-checkout-state.js';
import {queueListingUpdate} from './listing-update-notification.js';
import {queueNotification,queueBookingChange,emitNotification} from './email-notifications.js';
import {documentsPermitPublication,documentSummary} from './asset-documents.js';
import {platformManagement,hasAssetPermission} from './asset-delegation.js';
import {validPrefix,normalizePrefix,prefixTaken,prefixSuggestions,applyPrefixChange,applyCreation,ownerSitePrefix} from './asset-prefix.js';
import {applyListingPhotos} from './listing-photos.js';
import {ownerStripeTestMode} from './owner-stripe-mode.js';
import {subscriptionView} from './listing-subscription-view.js';
import {moderationView,listingRevision} from './listing-moderation.js';
import {listingImpact} from './listing-impact.js';
import {updateExisting} from './existing-transaction.js';
import {randomUUID} from 'node:crypto';
import Stripe from 'stripe';
import {Request,Response} from 'express';
import {z} from 'zod';
import {FirebaseService} from './firebase.service.js';
import {ASSET_TYPES,assetPath,isAssetType} from './asset-paths.service.js';
const LEGACY_PRICES:Record<string,number>={parking:5900,pool:11900,car:17900,property:23900,boat:29900};
const LEGACY_PLAN='r227-annual-eur-v1';
export const BILLING_VERSION='r227-annual-eur-v2';
export const ANNUAL_PRICES:Record<string,number>=Object.fromEntries(ASSET_TYPES.map(type=>[type,9900]));
function tariff(plan:string,type:string){
 if(!isAssetType(type))return null;
 if(plan===LEGACY_PLAN)return {amount:LEGACY_PRICES[type],tax:'exclusive' as const};
 if(plan===BILLING_VERSION)return {amount:ANNUAL_PRICES[type],tax:'inclusive' as const};
 return null;
}
const validAnnualAmount=(value:any):value is number=>Number.isSafeInteger(value)&&value>=100&&value<=100000000;
function checkoutTariff(b:any,type:string){
 const p=tariff(b?.plan,type);
 return p&&b?.plan===BILLING_VERSION&&validAnnualAmount(b.checkoutAmount)?{...p,amount:b.checkoutAmount}:p;
}
export function listingTariff(b:any,type:string){
 const retain=b?.subscriptionId&&!['canceled','incomplete_expired'].includes(b.status)||b?.status==='checkout_pending'&&b.requestId;
 const current=tariff(BILLING_VERSION,type)!;
 const p=retain?checkoutTariff(b,type)||current:{...current,amount:validAnnualAmount(b?.annualFeeOverride)?b.annualFeeOverride:current.amount};
 return {annualPrice:b?.waived===true?0:p.amount,annualTaxBehavior:p.tax};
}
function paymentFields11y(p:any,old:any={}){
 if(p.draft11y===true&&p.terms?.enabled){
  return {...old,pendingTerms11y:p.terms};
 }
 if(!p.terms)return old;
 const next={...old,terms:p.terms};
 delete next.pendingTerms11y;
 return next;
}
export const listingSchema=z.object({draft11y:z.boolean().optional(),terms:gdTerms.optional(),assetType:z.enum(ASSET_TYPES),prefix:z.string().optional(),name:z.string().trim().min(1).max(120),description:z.string().max(10000).default(''),headline:z.string().max(240).default(''),location:z.object({postcode:z.string().trim().max(12).default(''),city:z.string().trim().max(120).default(''),area:z.string().trim().max(160).default(''),country:z.string().trim().max(120).default('France')}).default({}),pricing:z.object({fees:z.object({cleaning:z.number().min(0).max(1000000),extras:z.number().min(0).max(1000000),skipper:z.number().min(0).max(1000000),hostess:z.number().min(0).max(1000000),fuel:z.number().min(0).max(1000000)}).partial().optional(),basePrice:z.number().positive().max(1000000),currency:z.literal('EUR').default('EUR'),pricingUnit:z.enum(['hour','day','night']).default('day')}),properties:z.record(z.union([z.string().max(1000),z.number().nonnegative(),z.boolean()])).default({}),fullRefundNoticeHours:z.number().int().min(0).max(720).optional(),depositType:z.enum(['percentage','fixed']).default('percentage'),depositPercent:z.number().min(0).max(1000000).default(10),securityDeposit:z.number().min(0).max(1000000).default(0),photos:z.array(z.string().trim().min(1).max(2048)).max(50).optional()}).superRefine((value,ctx)=>{if(value.assetType==='car'){const {carCategory,carService}=value.properties;if(carCategory!==undefined&&carCategory!=='standard'&&carCategory!=='prestige')ctx.addIssue({code:z.ZodIssueCode.custom,path:['properties','carCategory'],message:'Catégorie de voiture invalide.'});if(carService!==undefined&&carService!=='selfDrive'&&carService!=='chauffeured')ctx.addIssue({code:z.ZodIssueCode.custom,path:['properties','carService'],message:'Service de chauffeur invalide.'});}if(value.terms?.enabled){
 const t=value.terms,fees:any=value.pricing.fees||{};
 const keys=value.assetType==='pool'?[]:value.assetType==='boat'?['cleaning','extras','fuel','hostess','skipper']:['cleaning','extras'];
 if((t.percent===0&&!keys.some(k=>fees[k]>0&&(t as any)[k]==='now'))||
    (t.percent===100&&!keys.some(k=>fees[k]>0&&(t as any)[k]!=='now')))
    ctx.addIssue({code:z.ZodIssueCode.custom,path:['terms','percent'],message:'Prévoyez deux échéances non nulles.'});
 }
 if(value.depositType==='percentage'&&value.depositPercent>100)ctx.addIssue({code:z.ZodIssueCode.custom,path:['depositPercent'],message:'Maximum 100%'});if(!gdPostalOk(value.location,true))ctx.addIssue({code:z.ZodIssueCode.custom,path:['location','postcode'],message:'Code postal et commune incompatibles.'});if(['parking','pool','property'].includes(value.assetType)){for(const key of ['city','country'] as const)if(!value.location[key])ctx.addIssue({code:z.ZodIssueCode.custom,path:['location',key],message:'Localisation requise pour ce type de bien.'});}});
const objId=(v:any)=>typeof v==='string'?v:v?.id;
const fail=(s:number,m:string)=>Object.assign(new Error(m),{status:s});
function gdSlug11o(host:string,value:string):string{
 const mode=godirectHostnameMode(host);
 if(!mode||!value)return value;
 const slug=mode==='test'&&godirectHostnameMode(value+'.godirect.fr')!=='test'?value+'-test':value;
 if(!validPrefix(value)||!validPrefix(slug))throw fail(400,'invalid_asset_prefix');
 if(godirectHostnameMode(slug+'.godirect.fr')!==mode)throw fail(400,'site_prefix_environment_mismatch');
 return slug;
}
// Focus 9a. Archive the canonical listing first. No transaction on the database root.
async function gd9aArchive(store:FirebaseService,t:string,id:string,uid:string,original:any,body:any){
 const db=store.db,path=assetPath(t,id),ref=db.ref(path),token=randomUUID();
 const read=async(k:string)=>(await db.ref(k).get()).val();
 const changed=()=>fail(409,'listing_changed_reload_required');
 const cut=(e:any)=>[e?.code,e?.message].some(x=>/^disconnect(ed)?$/i.test(String(x)));
 const archived=(v:any)=>v?.ownerId===uid&&v.deletedAt&&v.status==='archived'&&v.enabled===false&&v.published===false;
 const clean=(v:any)=>{const a={...v};delete a.gd9aLock;return a;};
 const stamp=(v:any)=>listingImpact(clean(v),null,null,null,t,id).revision;
 const signature=stamp(original);
 const finish=async(v:any)=>{
  if(!archived(v))throw changed();
  if(t==='boat'){
   const key='bnFleet/boat/'+id;
   const safe=(b:any)=>!b||b.active===false;
   try{
    const b=await read(key);
    if(!safe(b)){
     const tx=await db.ref(key).transaction((row:any)=>{
      if(!row)return null;
      if(row.ownerId&&row.ownerId!==uid||row.assetId&&row.assetId!==id||row.boatId&&row.boatId!==id)return;
      return {...row,active:false};
     },undefined,false);
     if(!tx.committed||!safe(tx.snapshot.val()))throw changed();
    }
   }catch(e:any){
    let verified=false;
    if(cut(e))try{verified=safe(await read(key));}catch{}
    if(!verified){
     console.warn('[GoDirect 9a] fleet sync pending');
     throw fail(503,'listing_archived_fleet_pending');
    }
   }
  }
  return {ok:true,archived:true,prefix:v.prefix||null};
 };
 if(original.ownerId!==uid)throw fail(403,'owner_required');
 if(archived(original))return finish(original);
 if(original.deletedAt)throw changed();
 if(!body.acknowledgeReservations)throw fail(409,'reservations_acknowledgement_required');
 const until=Date.now()+60000;
 let phase='lock',release=false;
 try{
  const lock=await ref.transaction((v:any)=>{
   if(!v)return null;
   if(v.ownerId!==uid||v.deletedAt||v.gd9aLock?.until>Date.now()||Date.now()>=until||stamp(v)!==signature)return;
   return {...v,gd9aLock:{token,until}};
  },undefined,false);
  const locked=lock.snapshot.val();
  if(!lock.committed||locked?.gd9aLock?.token!==token){
   if(archived(locked))return finish(locked);
   throw changed();
  }
  release=true;phase='impact';
  const [bookings,legacy,billing]=await Promise.all([read('bookings/'+t+'/'+id),t==='boat'?read('bnBookings'):null,read('listingBilling/'+t+'/'+id)]);
  if(listingImpact(original,bookings,legacy,billing,t,id).revision!==body.revision)throw changed();
  phase='archive';
  const at=new Date().toISOString();
  const tx=await ref.transaction((v:any)=>{
   if(!v)return null;
   if(v.ownerId!==uid||v.deletedAt||v.gd9aLock?.token!==token||Date.now()>=until||stamp(v)!==signature)return;
   return {...clean(v),enabled:false,published:false,status:'archived',deletedAt:at,deletedBy:uid,updatedAt:at};
  },undefined,false);
  if(!tx.committed||!archived(tx.snapshot.val()))throw changed();
  release=false;
  return finish(tx.snapshot.val());
 }catch(e:any){
  if(!cut(e))throw e;
  console.warn('[GoDirect 9a] archive interrupted',phase);
  let current:any;
  try{current=await read(path);}catch{}
  if(archived(current)){release=false;return finish(current);}
  if(current?.gd9aLock?.token===token)release=true;
  throw fail(503,'listing_archive_uncertain');
 }finally{
  if(release)try{
   await ref.child('gd9aLock').transaction((v:any)=>v===null||v?.token===token?null:undefined,undefined,false);
  }catch{console.warn('[GoDirect 9a] lock expires automatically');}
 }
}
// END Focus 9a

export function paidEntitlement(e:any,now=Date.now()):boolean{return !!e&&e.mode===billingMode()&&(e.waived===true||!!tariff(e.plan,'boat')&&e.status==='active'&&e.paid===true&&Number(e.paidUntil)*1000>now);}
export function billingMode():string{return String(process.env.STRIPE_BILLING_SECRET_KEY||process.env.STRIPE_SECRET_KEY||'').startsWith('sk_live_')?'live':'test';}
export async function listingPublicationIssue(store:FirebaseService,type:string,id:string,a:any,
 checks?:{hidden:boolean;approved:boolean;moderation:string}):Promise<string>{
 if(!a||a.deletedAt)return 'listing_unavailable';
 const hidden=checks?checks.hidden:(await Promise.all(['gdVisibility/assets/'+type+'/'+id+'/hidden','gdVisibility/sites/'+a.ownerId+'/hidden'].map(async path=>(await store.db.ref(path).once('value')).val()))).includes(true);
 if(hidden)return 'listing_suspended';
 if(!(checks?checks.approved:await documentsPermitPublication(store,type,id,a.ownerId)))return 'listing_documents_required';
 const moderation=checks?checks.moderation:moderationView(a,(await store.db.ref(`listingModeration/${type}/${id}`).once('value')).val()).status;
 if(moderation!=='approved')return 'listing_moderation_required';
 if(a.gd8tIntent===false||a.enabled===false||a.published!==true||a.status!=='active')return 'listing_not_published';
 if(a.ownerIdentityRequired===true&&!identityVerified((await store.db.ref(ownerIdentityPath(a.ownerId)).once('value')).val())&&!await gdWaived(store,a.ownerId))return 'owner_identity_required';
 return '';
}
// Keep shared reads local to a single public search. Never cache an authorization decision.
export function searchVisibility(store:FirebaseService){
 const shared=new Map<string,Promise<any>>();
 const read=async(path:string)=>(await store.db.ref(path).once('value')).val();
 const once=(path:string)=>{
  let result=shared.get(path);
  if(!result){result=read(path);shared.set(path,result);}
  return result;
 };
 return async(type:string,id:string,a:any)=>{
  if(!a||a.deletedAt||a.enabled===false||a.published!==true||a.status!=='active')return false;
  const [site,asset,catalog,docs,record]=await Promise.all([
   once('gdVisibility/sites/'+a.ownerId+'/hidden'),read('gdVisibility/assets/'+type+'/'+id+'/hidden'),
   once('publicContent/documentRequirements'),read('assetDocuments/'+type+'/'+id),read('listingModeration/'+type+'/'+id)
  ]);
  const revision=catalogRevision(a);
  return !await listingPublicationIssue(store,type,id,a,{hidden:site===true||asset===true,
   approved:documentSummary(catalog,type,a.ownerId,docs).approved,moderation:revision?(record?.revision===revision?record.status:'pending'):moderationView(a,record).status});
 };
}
export async function listingPublic(store:FirebaseService,type:string,id:string,a:any):Promise<boolean>{return !await listingPublicationIssue(store,type,id,a);}
export class ListingBillingService{
 readonly stripe:Stripe;
 constructor(private store:FirebaseService,sdk?:Stripe){this.stripe=sdk||new Stripe(process.env.STRIPE_BILLING_SECRET_KEY||process.env.STRIPE_SECRET_KEY||'sk_test_missing');}
 async init():Promise<void>{await this.store.db.ref('listingBillingConfig').update({mode:billingMode(),updatedAt:new Date().toISOString()});}
 private async user(req:Request){const token=/^Bearer\s+(.+)$/i.exec(String(req.headers.authorization||''))?.[1];if(!token)throw fail(401,'authentication_required');try{return (req.method==='GET'?gdVerified(req,this.store,token)?.identity:undefined)??await this.store.auth.verifyIdToken(token);}catch{throw fail(401,'authentication_required');}}
 private scope(req:Request){const t=String(req.params.type),id=String(req.params.id);assetPath(t,id);return{t,id};}
 private async owned(req:Request,scope?:{t:string;id:string}){const u=await this.user(req);const {t,id}=scope||this.scope(req);assetPath(t,id);const a=(await this.store.db.ref(assetPath(t,id)).once('value')).val();if(!a||a.ownerId!==u.uid)throw fail(403,'owner_required');return{u,t,id,a};}
 private async editable(req:Request,administration=false){if(!administration)return this.owned(req);const u=await this.user(req),{t,id}=this.scope(req);const profile=(await this.store.db.ref('backendusers/'+u.uid).once('value')).val();if(!platformManagement({backendusers:{[u.uid]:profile}},u.uid,u))throw fail(403,'platform_admin_required');const a=(await this.store.db.ref(assetPath(t,id)).once('value')).val();if(!a)throw fail(404,'asset_not_found');return {u,t,id,a};}
 adminImpact=async(req:Request,res:Response)=>this.listingEditImpact(req,res,true);
 adminEdit=async(req:Request,res:Response)=>this.mutateListing(req,res,false,true);
 adminPrefixes=async(req:Request,res:Response)=>this.prefixOptions(req,res,true);
 private origin(){const raw=process.env.BILLING_RETURN_URL||process.env.FRONTEND_URL;if(!raw)throw fail(503,'billing_return_url_required');const url=new URL(raw);if(!['https:','http:'].includes(url.protocol)||url.username||url.password||url.search||url.hash)throw fail(503,'invalid_billing_return_url');return url.origin;}
 assignPrefix=async(req:Request,res:Response)=>{
  const {u,t,id}=await this.owned(req);const prefix=gdSlug11o(req.hostname,String(req.body?.prefix||''));if(!validPrefix(prefix))throw fail(400,'invalid_asset_prefix');let reason='asset_prefix_unavailable';
  const result=await (this.store.gd9Root?.('listing-billing.service.ts:115')??this.store.db.ref()).transaction((root:any)=>{if(root===null)return null;const asset=root.assets?.[t]?.[id];if(!asset||asset.ownerId!==u.uid){reason='owner_required';return;}if(asset.deletedAt){reason='listing_archived';return;}if(!applyPrefixChange(root,prefix,t,id,u.uid))return;return root;},undefined,false);
  if(!result.committed||result.snapshot.child('assetPrefixes/'+prefix).val()?.assetId!==id)throw fail(reason==='owner_required'?403:409,reason);return res.json({prefix});
 };
 prefixes=async(req:Request,res:Response)=>this.prefixOptions(req,res);
 private async prefixOptions(req:Request,res:Response,administration=false){await this.user(req);const q=String(req.query.q||'');if(q.length>120)throw fail(400,'invalid_asset_prefix');let scope: {assetType:string;assetId:string}|undefined;if(administration){const {t,id}=await this.editable(req,true);scope={assetType:t,assetId:id};}else if(req.query.type||req.query.id){const {t,id}=await this.owned(req,{t:String(req.query.type||''),id:String(req.query.id||'')});scope={assetType:t,assetId:id};}const root=await readBranches(this.store,['assets','assetPrefixes','bnFleet','resources']);res.setHeader('Cache-Control','no-store');const raw11o=normalizePrefix(q);
 if(!validPrefix(raw11o)||q.length>63)return res.json({query:raw11o,available:false,reason:'invalid',suggestions:[]});
 const query=gdSlug11o(req.hostname,raw11o);const valid=validPrefix(query);const taken=prefixTaken(root,query,scope);return res.json({query,available:valid&&!taken,reason:!valid?'invalid':taken?'taken':null,suggestions:prefixSuggestions(root,query,scope).filter(v=>!godirectHostnameMode(req.hostname)||godirectHostnameMode(v+'.godirect.fr')===godirectHostnameMode(req.hostname))});};
 siteSettings=async(req:Request,res:Response)=>{const u=await this.user(req);res.setHeader('Cache-Control','no-store');
 if(req.method==='GET'&&req.query.gdSidebar==='1'){
  const moderation=(await this.store.db.ref('siteModeration/'+u.uid).once('value')).val();
  return res.json({gdSidebar:gdSidebarTotals('sites',{moderation},u.uid)});
 }

 if(req.method==='PUT'&&Object.prototype.hasOwnProperty.call(req.body||{},'checkAddress')){
  const {checkAddress}=z.object({checkAddress:z.string().trim().min(1).max(300)}).strict().parse(req.body);
  return res.json({verifiedAddress:await gdPublicAddress(checkAddress)});
 }
 if(req.method==='PUT'&&Object.prototype.hasOwnProperty.call(req.body||{},'prefix')){
  const prefix=gdSlug11o(req.hostname,z.object({prefix:z.string().trim().toLowerCase().max(63)}).strict().parse(req.body).prefix);
  if(!validPrefix(prefix))throw fail(400,'invalid_asset_prefix');
  const currentMode=godirectHostnameMode(req.get('host')||'');
  if(currentMode&&godirectHostnameMode(prefix+'.godirect.fr')!==currentMode)throw fail(400,'site_prefix_environment_mismatch');
  return res.json(await submitSite(this.store,u.uid,'prefix',prefix));
 }
 if(req.method==='PUT'&&req.body?.home){const home=z.object({title:z.string().trim().max(100),intro:z.string().trim().max(2500),coverImage:z.string().max(450000).regex(/^(?:data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+={0,2})?$/).optional()}).parse(req.body.home);return res.json(await submitSite(this.store,u.uid,'home',home));}
 if(req.method==='PUT'){const contact=z.object({email:z.union([z.literal(''),z.string().email().max(254)]),phone:z.string().max(40).regex(/^[+0-9 ().-]*$/),address:z.string().max(300)}).parse(req.body);contact.address=await gdPublicAddress(contact.address);return res.json(await submitSite(this.store,u.uid,'contact',contact));}
 const root=await readBranches(this.store,['assets','assetPrefixes','bnFleet','resources','owners/'+u.uid,'siteModeration/'+u.uid]);root.owners={[u.uid]:root['owners/'+u.uid]};root.siteModeration={[u.uid]:root['siteModeration/'+u.uid]};return res.json({prefix:ownerSitePrefix(root,u.uid),canEditPrefix:ASSET_TYPES.some(type=>Object.values<any>(root?.assets?.[type]||{}).some(asset=>asset?.ownerId===u.uid&&!asset.deletedAt)),...siteEditor(root,u.uid)});};
 plans=async(_req:Request,res:Response)=>res.json({mode:billingMode(),ownerMode:ownerStripeTestMode()?'test':'live',currency:'EUR',interval:'year',taxBehavior:'inclusive',prices:ANNUAL_PRICES});
 list=async(req:Request,res:Response)=>{
  const u=await this.user(req);
  res.setHeader('Cache-Control','private, no-store');
  const all=await ownerAssets(this.store,u.uid);
  const items=ASSET_TYPES.flatMap(t=>Object.entries<any>(all[t]||{})
   .filter(([,a])=>a&&!a.deletedAt&&a.ownerId===u.uid).map(([id,a])=>({t,id,a})));
  if(req.query.gdSidebar==='1'){
   const read=async(path:string)=>(await this.store.db.ref(path).once('value')).val();
   const catalog=await read('publicContent/documentRequirements');
   const entries:any[]=[];
   for(let i=0;i<items.length;i+=6){
    entries.push(...await Promise.all(items.slice(i,i+6).map(async({t,id,a})=>{
     const [record,docs]=await Promise.all([read('listingModeration/'+t+'/'+id),read('assetDocuments/'+t+'/'+id)]);
     return {...a,moderation:moderationView(a,record),documents:documentSummary(catalog,t,u.uid,docs)};
    })));
   }
   return res.json({gdSidebar:gdSidebarTotals('assets',entries,u.uid)});
  }
  if(req.query.view==='workspace')return res.json(items.map(({t,id,a})=>({
   id,assetType:t,ownerId:u.uid,name:a.name,coverImage:a.media?.cover||a.media?.hero||a.media?.gallery?.[0]||a.coverImage||null
  })));
  if(!items.length)return res.json([]);
  const read=async(path:string)=>(await this.store.db.ref(path).once('value')).val();
  const [legacy,catalog,hidden]=await Promise.all([items.some(x=>x.t==='boat')?read('bnBookings'):null,read('publicContent/documentRequirements'),
   read('gdVisibility/sites/'+u.uid+'/hidden')]);
  const out:any[]=[];
  for(let i=0;i<items.length;i+=6){
   out.push(...await Promise.all(items.slice(i,i+6).map(async({t,id,a})=>{
    const [bookings,b,record,docs,blocked]=await Promise.all([read('bookings/'+t+'/'+id),read('listingBilling/'+t+'/'+id),
     read('listingModeration/'+t+'/'+id),read('assetDocuments/'+t+'/'+id),read('gdVisibility/assets/'+t+'/'+id+'/hidden')]);
    const impact=listingImpact(a,bookings,legacy||{},b,t,id);
    const moderation=moderationView(a,record),documents=documentSummary(catalog,t,u.uid,docs);
    const issue=await listingPublicationIssue(this.store,t,id,a,{hidden:blocked===true||hidden===true,
     approved:documents.approved,moderation:moderation.status});
    let ratings;if(req.query.includeRatings==='1'){
 let timer:ReturnType<typeof setTimeout>|undefined;
 try{const [native,external]=await Promise.race([Promise.all([
 this.store.db.ref('backendfeedbacks/'+t+'/'+id).once('value').then(s=>s.val()).catch(()=>null),
 this.store.db.ref('externalListingReviews/'+t+'/'+id+'/clickandboat').once('value').then(s=>s.val()).catch(()=>null)
]),new Promise<[null,null]>(resolve=>{timer=setTimeout(()=>resolve([null,null]),1000);})]);const clickAndBoat=clickAndBoatReviewDisplay(external);ratings={goDirect:ratingSummary(listingReviewCards(native,u.uid)),clickAndBoat:clickAndBoat?{average:clickAndBoat.overallRating,count:clickAndBoat.reviews.length}:null};}finally{clearTimeout(timer);}}
    return {...a,ratings,documents,moderation,id,assetType:t,reservationSummary:{pending:impact.pending,
     confirmed:impact.confirmed,active:impact.active,total:impact.total},...listingTariff(b,t),public:!issue,publicationIssue:issue,
     billing:subscriptionView(b,paidEntitlement(b))};
   })));
  }
  return res.json(out);
 };
 private async refreshCheckout(t:string,id:string,ownerId:string,b:any):Promise<any>{
  if(!b?.sessionId||b.subscriptionId||!['checkout_pending','checkout_expired'].includes(b.status))return b;
  if(b.ownerId!==ownerId||b.mode!==billingMode())throw fail(409,'billing_mode_mismatch');
  const session=await this.stripe.checkout.sessions.retrieve(b.sessionId);
  const scope={type:t,id,ownerId,mode:billingMode()};
  if(!checkoutSessionMatches(session,scope))throw fail(409,'subscription_scope_mismatch');
  const ref=this.store.db.ref(`listingBilling/${t}/${id}`);
  if(session.status==='expired')await updateExisting(ref,current=>expiredCheckoutUpdate(current,session,scope,Date.now()));
  else if(session.status==='complete'&&objId(session.subscription))await this.sync(objId(session.subscription));
  return (await ref.once('value')).val();
 }
 subscription=async(req:Request,res:Response)=>{
  const {t,id,a,u}=await this.owned(req);const ref=this.store.db.ref(`listingBilling/${t}/${id}`);let b=(await ref.once('value')).val();
  if(b?.ownerId&&b.ownerId!==u.uid)throw fail(403,'owner_required');
  b=await this.refreshCheckout(t,id,u.uid,b);
  // Older subscriptions did not retain Stripe's start and period dates.
  if(b?.subscriptionId&&(!b.startedAt||!b.currentPeriodEnd)){await this.sync(b.subscriptionId);b=(await ref.once('value')).val();}
  res.setHeader('Cache-Control','no-store');return res.json({id,assetType:t,name:a.name,deletedAt:a.deletedAt||null,...listingTariff(b,t),billing:subscriptionView(b,paidEntitlement(b))});
 };
 create=async(req:Request,res:Response)=>{const u=await this.user(req);
 const gdEvidence=await new OwnerIdentityService(this.store).publicationEvidence(u.uid);
 const {gd8wRequest,gd8tIntent:gd8tChoice,...gd8tBody}=req.body||{};
 if(gd8tChoice!==undefined&&typeof gd8tChoice!=='boolean')throw fail(400,'invalid_publication');
 const p=listingSchema.parse(gd8tBody);
 if(p.terms?.enabled&&!p.draft11y&&!splitEnabled('',100))throw fail(409,'booking_offer_not_enabled');
 if(!gdActiveTypes.includes(p.assetType))throw fail(400,'inactive_asset_type');
 if(p.photos?.length)throw fail(400,'photo_upload_requires_asset');const prefix=gdSlug11o(req.hostname,p.prefix||'');const key=gd8wRequest??randomUUID();
 if(typeof key!=='string'||!/^[a-f0-9-]{36}$/i.test(key))throw fail(400,'invalid_listing_request');
 const token=gd8wHash('sha256').update(JSON.stringify([u.uid,key])).digest('hex');
 const id=p.assetType+'-'+token.slice(0,32).replace(/^(........)(....)(....)(....)(.*)$/,'$1-$2-$3-$4-$5');
 const a={prefix,id,ownerId:u.uid,assetType:p.assetType,name:p.name,headline:p.headline,description:p.description,location:p.location,pricing:p.pricing,properties:p.properties,media:{gallery:[]},paymentPolicy:{...paymentFields11y(p),fullRefundNoticeHours:p.fullRefundNoticeHours??0,bookingDeposit:{type:p.depositType,value:p.depositPercent},securityDeposit:{type:'fixed',value:p.securityDeposit}},enabled:true,published:false,gd8tIntent:!p.draft11y&&req.body?.gd8tIntent===true,ownerIdentityRequired:true,status:'active',createdAt:new Date().toISOString()};const updates:any={[assetPath(p.assetType,id)]:a,[`owners/${u.uid}/uid`]:u.uid,[`owners/${u.uid}/status`]:'active',[`owners/${u.uid}/assetIds/${id}`]:true,[`backendusers/${u.uid}/roles/assetOwner`]:true};if(p.assetType==='boat'){updates[`bnFleet/boat/${id}`]={boatId:id,assetId:id,assetType:'boat',ownerId:u.uid,boatName:p.name,boatType:p.properties.boatType||'Bateau',active:true,shortDescription:p.description,maxGuests:p.properties.capacity||1};updates[`siteContent/boat/${id}/fr`]={brand:{name:p.name},boatPage:{title:p.name,description:p.description},homePage:{hero:{title:p.name,description:p.description}}};}const saved=await gd8wCreate(this.store,u.uid,gdEvidence,p.assetType,id,prefix,updates);
 return res.status(201).json({...saved,moderation:{status:'draft',reason:''},public:false});};
 impact=async(req:Request,res:Response)=>this.listingEditImpact(req,res);
 private async listingEditImpact(req:Request,res:Response,administration=false){const {t,id,a}=await this.editable(req,administration);const [b,old,billing]=await Promise.all([this.store.db.ref(`bookings/${t}/${id}`).once('value'),this.store.db.ref(t==='boat'?'bnBookings':`bookings/${t}/${id}`).once('value'),this.store.db.ref(`listingBilling/${t}/${id}`).once('value')]);return res.json(listingImpact(a,b.val(),t==='boat'?old.val():{},billing.val(),t,id));};
 edit=async(req:Request,res:Response)=>this.mutateListing(req,res,false);
 remove=async(req:Request,res:Response)=>this.mutateListing(req,res,true);
 private async mutateListing(req:Request,res:Response,remove:boolean,administration=false){
  const {u,t,id,a:original}=await this.editable(req,administration);
  const body=z.object({revision:z.string().regex(/^[a-f0-9]{64}$/),acknowledgeReservations:z.boolean(),listing:z.unknown().optional()}).parse(req.body);
  if(remove&&!administration)return res.json(await gd9aArchive(this.store,t,id,u.uid,original,body));
  const p=remove?null:listingSchema.parse(body.listing);if(p?.terms?.enabled&&!p.draft11y&&!splitEnabled('',100))throw fail(409,'booking_offer_not_enabled');
  if(p&&p.assetType!==t)throw fail(400,'asset_type_immutable');
  const now=new Date().toISOString(),saveId=randomUUID(),gd8nListingKey=this.store.db.ref('messageMessages').push().key!;let reason='listing_changed_reload_required';
  const change=(root:any)=>{
   if(root===null)return null;
   if(administration&&!platformManagement(root,u.uid,u)){reason='platform_admin_required';return;}
   const a=root.assets?.[t]?.[id];if(!a||a.ownerId!==(administration?original.ownerId:u.uid)){reason='owner_required';return;}
   if(a.deletedAt){reason='listing_archived';return;}
   const before=JSON.parse(JSON.stringify(a));
   const impact=listingImpact(a,root.bookings?.[t]?.[id],root.bnBookings,root.listingBilling?.[t]?.[id],t,id);
   if(impact.revision!==body.revision){reason='listing_changed_reload_required';return;}
   if((impact.active>0||(remove&&impact.subscriptionContinues))&&!body.acknowledgeReservations){reason='reservations_acknowledgement_required';return;}
   if(p?.prefix&&p.prefix!==a.prefix){
    if(!validPrefix(p.prefix)){reason='invalid_asset_prefix';return;}
    const scoped11o=gdSlug11o(req.hostname,p.prefix);
    if(!applyPrefixChange(root,scoped11o,t,id,a.ownerId)){reason='asset_prefix_unavailable';return;}
   }
   if(remove){root.assets[t][id]={...a,published:false,enabled:false,status:'archived',deletedAt:now,deletedBy:u.uid,updatedAt:now};}
   else if(p){root.assets[t][id]={...a,name:p.name,headline:p.headline,description:p.description,location:{...(a.location||{}),...p.location},pricing:{...(a.pricing||{}),...p.pricing},properties:{...(a.properties||{}),...p.properties},paymentPolicy:{...paymentFields11y(p,a.paymentPolicy||{}),...(p.fullRefundNoticeHours!==undefined?{fullRefundNoticeHours:p.fullRefundNoticeHours}:{}),bookingDeposit:{...(a.paymentPolicy?.bookingDeposit||{}),type:p.depositType,value:p.depositPercent},securityDeposit:{...(a.paymentPolicy?.securityDeposit||{}),type:'fixed',value:p.securityDeposit}},updatedAt:now};}
   if(p?.photos)applyListingPhotos(root,t,id,p.photos);
   if(!remove)gd8ListingReview(root,before,t,id,u.uid,now,saveId,administration,gd8nListingKey);
   if(t==='boat'&&root.bnFleet?.boat?.[id]){const b=root.bnFleet.boat[id];root.bnFleet.boat[id]=remove?{...b,active:false}:{...b,boatName:p!.name,shortDescription:p!.description,boatType:p!.properties.boatType||b.boatType,maxGuests:p!.properties.capacity??b.maxGuests};}
   if(administration){root.managementAudit??={};root.managementAudit[randomUUID()]={action:'listing.edit',actorId:u.uid,ownerId:a.ownerId,assetType:t,assetId:id,at:now};}
   
   return root;
  };
  // Only finalize a fresh, unpublished owner draft here. Keep normal edit/delete checks.
  if(!administration&&!remove&&original.gd8wDraft===true&&!original.published){
   const outcome=await gd8tWrite(this.store,t,id,change,undefined,true);
   if(!outcome.committed)throw fail(reason==='owner_required'?403:409,reason);
   return res.json({ok:true,archived:false,prefix:outcome.snapshot.val().assets[t][id].prefix||null});
  }
  const result=await (this.store.gd9Root?.('listing-billing.service.ts:237')??this.store.db.ref()).transaction(change,undefined,false);
  if(!result.committed||!result.snapshot.child('assets/'+t+'/'+id).val())throw fail(reason==='owner_required'?403:409,reason);
  return res.json({ok:true,archived:remove,prefix:result.snapshot.child('assets/'+t+'/'+id).val()?.prefix||null});
 }
 publication=async(req:Request,res:Response)=>{
  const {u,t,id}=await this.owned(req);
  const published=req.body?.published;
  if(typeof published!=='boolean')throw fail(400,'invalid_publication');
  const evidence=published ? await new OwnerIdentityService(this.store).publicationEvidence(u.uid) : null;
  const now=new Date().toISOString();
  let reason='listing_archived';
  const result=await gd8tWrite(this.store,t,id,root=>{
   if(root===null)return null;
   const asset=root.assets?.[t]?.[id];
   if(!asset||asset.deletedAt)return;
   if(asset.ownerId!==u.uid){reason='owner_required';return;}
   if(published&&(!evidence||!Object.values(gdPublishChecks(evidence,root.backendusers?.[u.uid],ownerIdentityRecord(root,u.uid),gdIdGate(root,u.uid))).every(Boolean))){
    reason='owner_identity_required';return;
   }
   const current=root.listingModeration?.[t]?.[id];
   asset.gd8tIntent=published;
   asset.gd8tHold=false;
   asset.published=published;
   asset.updatedAt=now;
   if(published){
    asset.ownerIdentityRequired=true;
    if(moderationView(asset,current).status!=='approved'&&!(current?.status==='pending'&&current.revision===listingRevision(asset))){
     const revision=listingRevision(asset);
     root.listingModeration??={};root.listingModeration[t]??={};
     root.listingModeration[t][id]={status:'pending',revision,requestedAt:now,requestedBy:u.uid};
     queueNotification(root,{key:revision,kind:'listing.pending',type:t,assetId:id,ownerId:u.uid});if(current?.status!=='pending'||current?.revision!==revision)reviewMessage(root,t,id,u.uid,'Annonce à modérer · '+id,this.store.db.ref('messageMessages').push().key!);
    }
   }
   return root;
  });
  if(!result.committed||!result.snapshot.val()?.assets?.[t]?.[id])throw fail(reason==='owner_required'?403:409,reason);
  return res.json({ok:true});
 };
 visibility=async(req:Request,res:Response)=>{const {t,id}=this.scope(req);const siteMatches=await matchesSite(this.store,String(req.headers.host||''),t,id);if(!siteMatches)return res.json({public:false,owner:false,siteMatches});const a=(await this.store.db.ref(assetPath(t,id)).once('value')).val();const visible=await listingPublic(this.store,t,id,a);let owner=false;if(req.headers.authorization){const u=await this.user(req);owner=u.uid===a?.ownerId;for(const permission of ['content','bookings','customers','payments'] as const)if(!owner)owner=await hasAssetPermission(this.store,u.uid,t,id,permission,u);}return res.json({public:visible,owner,siteMatches});};
 checkout=async(req:Request,_res:Response)=>{
  await this.owned(req);
  throw fail(410,'listing_subscriptions_discontinued');
 };
 reconcile=async(req:Request,res:Response)=>{const {t,id,u}=await this.owned(req);const ref=this.store.db.ref(`listingBilling/${t}/${id}`);let b=(await ref.once('value')).val();if(b&&(b.ownerId!==u.uid||b.mode!==billingMode()))throw fail(409,'billing_mode_mismatch');if(b?.subscriptionId)await this.sync(b.subscriptionId);else b=await this.refreshCheckout(t,id,u.uid,b);b=(await ref.once('value')).val();return res.json({ok:true,billing:subscriptionView(b,paidEntitlement(b))});};
 manage=async(req:Request,res:Response)=>{const {t,id,u}=await this.owned(req);const ref=this.store.db.ref(`listingBilling/${t}/${id}`);let b=(await ref.once('value')).val();if(!b?.subscriptionId||b.ownerId!==u.uid||b.mode!==billingMode())throw fail(409,'subscription_missing');const sub=await this.stripe.subscriptions.retrieve(b.subscriptionId);if(sub.metadata.ownerId!==b.ownerId||sub.metadata.assetType!==t||sub.metadata.assetId!==id)throw fail(409,'subscription_scope_mismatch');if(req.body.cancelAtPeriodEnd!==true)throw fail(400,'invalid_cancellation');await this.stripe.subscriptions.update(sub.id,{cancel_at_period_end:req.body.cancelAtPeriodEnd});await this.sync(sub.id);return res.json({ok:true});};
 portal=async(req:Request,res:Response)=>{const {t,id,u}=await this.owned(req);const b=(await this.store.db.ref(`listingBilling/${t}/${id}`).once('value')).val();if(!b?.customerId||b.ownerId!==u.uid||b.mode!==billingMode())throw fail(409,'subscription_missing');const session=await this.stripe.billingPortal.sessions.create({customer:b.customerId,return_url:this.origin()+`/owner/listings/${t}/${id}/subscription`});return res.json({url:session.url});};
 async sync(id:string,notify=false):Promise<void>{
  let sub:any=await this.stripe.subscriptions.retrieve(id,{expand:['latest_invoice']});const m=sub.metadata||{};if(m.platform!=='godirect-listing'||!tariff(m.plan,m.assetType)||!isAssetType(m.assetType)||!/^[a-zA-Z0-9_-]+$/.test(m.assetId||''))return;
  if(sub.livemode!==(billingMode()==='live'))throw fail(400,'billing_mode_mismatch');
  const ref=this.store.db.ref(`listingBilling/${m.assetType}/${m.assetId}`);const lease=randomUUID();
  const lock=await updateExisting(ref,(old:any)=>{if(!old||old.ownerId!==m.ownerId||old.requestId!==m.requestId||old.plan!==m.plan)return;if(old.syncUntil>Date.now())return;return {...old,syncLease:lease,syncUntil:Date.now()+120000};});
  if(!lock.committed){const old=(await ref.once('value')).val();if(old?.requestId===m.requestId)throw fail(503,'billing_sync_busy');return;}
  try { sub=await this.stripe.subscriptions.retrieve(id,{expand:['latest_invoice']});
  if(sub.metadata.plan!==m.plan||sub.metadata.requestId!==m.requestId||sub.metadata.ownerId!==m.ownerId||sub.metadata.assetType!==m.assetType||sub.metadata.assetId!==m.assetId)throw fail(409,'subscription_scope_mismatch');
  const item=sub.items?.data?.[0],price=item?.price;const invoice=sub.latest_invoice;const selected=checkoutTariff(lock.snapshot.val(),m.assetType)!;const valid=sub.items?.data?.length===1&&item.quantity===1&&price?.currency==='eur'&&price.unit_amount===selected.amount&&(m.plan===LEGACY_PLAN||price.tax_behavior===selected.tax)&&price.recurring?.interval==='year'&&price.recurring?.interval_count===1;
  const until=Number(sub.current_period_end||item?.current_period_end||0);let paid=valid&&sub.status==='active'&&invoice?.status==='paid'&&Number(invoice.amount_paid)>=selected.amount&&objId(invoice.customer)===objId(sub.customer)&&!sub.pause_collection;
  if(paid&&invoice?.charge){const charge=await this.stripe.charges.retrieve(objId(invoice.charge));if(charge.amount_refunded>0)paid=false;}
  const synced=await updateExisting(ref,(old:any)=>{if(!old||old.syncLease!==lease||old.ownerId!==m.ownerId||old.requestId!==m.requestId||(old.subscriptionId&&old.subscriptionId!==sub.id))return;return {...old,subscriptionId:sub.id,customerId:objId(sub.customer),status:valid?sub.status:'invalid_plan',paid:!!paid,paidUntil:paid?until:0,cancelAtPeriodEnd:!!sub.cancel_at_period_end,startedAt:Number(sub.start_date||sub.created||0)||null,currentPeriodStart:Number(sub.current_period_start||item?.current_period_start||0)||null,currentPeriodEnd:until||null,canceledAt:Number(sub.canceled_at||0)||null,verifiedAt:new Date().toISOString(),busyUntil:0};});
  if(synced.committed&&paid&&(notify||!lock.snapshot.val()?.paid||Number(lock.snapshot.val()?.paidUntil||0)<until))await emitNotification(this.store,{key:String(invoice.id),kind:'subscription.paid',type:m.assetType,assetId:m.assetId,ownerId:m.ownerId,periodStart:Number(sub.current_period_start||item?.current_period_start||0)*1000,periodEnd:until*1000,amount:Number(invoice.amount_paid)/100,currency:String(invoice.currency||'eur').toUpperCase()});
  }finally{await updateExisting(ref,(old:any)=>old?.syncLease===lease?{...old,syncLease:null,syncUntil:0}:undefined);}
 }
 webhook=async(req:Request,res:Response)=>{
  const secret=process.env.STRIPE_BILLING_WEBHOOK_SECRET;const sig=req.header('stripe-signature');if(!secret||!sig)return res.status(400).json({error:'billing_webhook_not_configured'});let e:Stripe.Event;try{e=this.stripe.webhooks.constructEvent(req.body,sig,secret);}catch{return res.status(400).json({error:'invalid_signature'});}
  if(e.account)return res.status(400).json({error:'platform_events_required'});if(e.livemode!==(billingMode()==='live'))return res.status(400).json({error:'billing_mode_mismatch'});
  const o:any=e.data.object;
  if(e.type==='checkout.session.expired'){
   const m=o.metadata||{};
   if(m.platform==='godirect-listing'&&isAssetType(m.assetType)&&/^[a-zA-Z0-9_-]+$/.test(m.assetId||'')&&typeof m.ownerId==='string'){
    const scope={type:m.assetType,id:m.assetId,ownerId:m.ownerId,mode:billingMode()};
    await updateExisting(this.store.db.ref(`listingBilling/${scope.type}/${scope.id}`),current=>expiredCheckoutUpdate(current,o,scope,Date.now()));
   }
  }
  let sub='';if(e.type.startsWith('customer.subscription.'))sub=o.id;else if(e.type.startsWith('checkout.session.'))sub=objId(o.subscription)||'';else if(e.type.startsWith('invoice.'))sub=objId(o.subscription||o.parent?.subscription_details?.subscription)||'';
  if(e.type==='charge.refunded'&&o.invoice){const invoice:any=await this.stripe.invoices.retrieve(objId(o.invoice));sub=objId(invoice.subscription||invoice.parent?.subscription_details?.subscription)||'';}
  if(sub){await this.sync(sub,true);if(e.type==='invoice.payment_failed'){const subscription:any=await this.stripe.subscriptions.retrieve(sub);const m=subscription.metadata||{};if(m.platform==='godirect-listing'&&isAssetType(m.assetType))await emitNotification(this.store,{key:String(o.id)+'|'+String(o.attempt_count||0),kind:'subscription.failed',type:m.assetType,assetId:m.assetId,ownerId:m.ownerId});}}return res.json({received:true});
 };
}

// GoDirect Focus 6c active categories

function gd8ListingReview(root:any,before:any,t:string,id:string,actor:string,now:string,saveId:string,admin:boolean,noticeKey:string=saveId){
 const asset=root.assets[t][id],revision=listingRevision(asset);
 root.listingModeration??={};const rows=root.listingModeration[t]??={};
 const prev=rows[id];
 if(prev?.revision===revision && ['pending','approved','rejected'].includes(prev.status))return;
 rows[id]={status:'pending',revision,requestedAt:now,requestedBy:actor};
 if(admin){queueListingUpdate(root,before,asset,t,id,actor,saveId);return;}
 if(!prev||!queueListingUpdate(root,before,asset,t,id,actor,saveId))
   queueNotification(root,{key:revision,kind:'listing.pending',type:t,assetId:id,ownerId:asset.ownerId,actorId:actor});
 reviewMessage(root,t,id,actor,'Annonce à modérer · Texte et photos · '+String(asset.name||id).slice(0,120),noticeKey);
}

// Serialize creation for this owner across app instances. No transaction at /.
async function gd8wCreate(store:any,uid:string,evidence:any,t:string,id:string,prefix:string,updates:any){
 const db=store.db,path=assetPath(t,id),lease=db.ref('gdListingCreateLocks/'+uid),nonce=randomUUID();
 const read=async(k:string)=>(await db.ref(k).once('value')).val();
 let held=false;
 const replay=(a:any)=>{
  if(a.ownerId!==uid||a.gd8wDraft!==true||a.deletedAt||a.published)throw fail(409,'listing_changed_reload_required');
  return a;
 };
 try{
  const lock=await lease.transaction((v:any)=>!v||v.until<Date.now()?{nonce,until:Date.now()+90000}:undefined,undefined,false);
  if(!lock.committed)throw fail(409,'listing_create_busy');
  held=true;
  const old=await read(path);
  if(old)return replay(old);
  const root:any={};
  const context=['backendusers/'+uid,ownerIdentityPath(uid),gdIdGatePath()+'/'+uid,'owners/'+uid+'/sitePrefix'];
  const load=async(k:string)=>{
   const value=await read(k),parts=k.split('/'),last=parts.pop()!;
   parts.reduce((obj:any,field:string)=>obj[field]??={},root)[last]=value;
  };
  await Promise.all([...context,'assetPrefixes','assets','bnFleet','resources'].map(load));
  if(!gdCanCreate(root,uid,evidence))throw fail(403,'owner_creation_identity_required');
  const pendingAlias=validPrefix(prefix)?root.assetPrefixes?.[prefix]:null;
  // A prior connection loss may have left an alias reserved without the draft.
  // Only the original owner may finish that claim.
  if(pendingAlias?.gd8wPending===true&&pendingAlias.ownerId===uid&&
     !root.assets?.[pendingAlias.assetType]?.[pendingAlias.assetId]&&!root.owners[uid].sitePrefix){
   root.owners[uid].sitePrefix=prefix;
  }
  if(pendingAlias?.ownerId===uid&&pendingAlias.assetId===id&&!root.assets?.[t]?.[id]){
   root.owners[uid].sitePrefix ||= prefix;
  }
  const current=ownerSitePrefix(root,uid);
  const chosen=current||prefix;
  if(process.env.FIREBASE_WEB_CONFIG_FILE&&godirectHostnameMode(chosen+'.godirect.fr')!==process.env.STRIPE_OWNER_MODE)
   throw fail(409,'site_prefix_environment_mismatch');
  if(!validPrefix(chosen)||(!current&&prefixTaken(root,chosen)))throw fail(409,'asset_prefix_unavailable');
  const alias='assetPrefixes/'+chosen;
  const existing=root.assetPrefixes?.[chosen];
  const initialPrefix=await read('owners/'+uid+'/sitePrefix');
  if(initialPrefix&&initialPrefix!==chosen)throw fail(409,'listing_changed_reload_required');
  if(existing&&existing.ownerId!==uid)throw fail(409,'asset_prefix_unavailable');
  if(!applyCreation(root,updates,chosen,t,id,uid))throw fail(409,'asset_prefix_unavailable');
  const asset=root.assets[t][id];
  if(asset.prefix!==chosen||asset.ownerId!==uid)throw fail(409,'asset_prefix_unavailable');
  updates[path]={...asset,gd8wDraft:true};
  updates['owners/'+uid+'/sitePrefix']=chosen;
  const events:any={};
  queueNotification(events,{key:id,kind:'asset.created',type:t,assetId:id,ownerId:uid});
  for(const branch of ['notificationEvents','notificationQueue','notificationPushQueue'])
   for(const [k,v] of Object.entries(events[branch]||{}))updates[branch+'/'+k]=v;
  await Promise.all(context.slice(0,3).map(load));
  if(!gdCanCreate(root,uid,evidence))throw fail(403,'owner_creation_identity_required');
  if(!existing){
   const claim=await db.ref(alias).transaction((v:any)=>v==null?{assetType:t,assetId:id,ownerId:uid,gd8wPending:true}:undefined,undefined,false);
   if(!claim.committed)throw fail(409,'asset_prefix_unavailable');
  }
  const [reservation,ownerLock,previous]=await Promise.all([read(alias),read('gdListingCreateLocks/'+uid),read(path)]);
  if(previous)return replay(previous);
  if(reservation?.ownerId!==uid||ownerLock?.nonce!==nonce||ownerLock.until<=Date.now())throw fail(409,'listing_changed_reload_required');
  if(reservation.gd8wPending===true){
   if(await read(assetPath(reservation.assetType,reservation.assetId)))throw fail(409,'listing_changed_reload_required');
   updates[alias]={assetType:t,assetId:id,ownerId:uid};
  }
  await db.ref().update(updates);
  return updates[path];
 }catch(e:any){
  if(![e?.code,e?.message].some(x=>/^disconnect(ed)?$/i.test(String(x))))throw e;
  const saved=await read(path).catch(()=>null);
  if(saved)return replay(saved);
  throw fail(503,'listing_save_uncertain');
 }finally{
  if(held)await lease.transaction((v:any)=>v?.nonce===nonce?null:undefined,undefined,false).catch(()=>console.warn('[GoDirect 8w] lease expiry pending'));
 }
}
