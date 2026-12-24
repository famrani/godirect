import {directoryData} from './gd-indexed.js';
import {messageScope,messageContext,canMessage,threadKey} from './messaging-policy.js';
import {reopenConversation} from './messaging-deletion.js';
import {listingPublic} from './listing-billing.service.js';
import {domainAssetId as gdDirectorySite} from './asset-domain.js';
import {ratingSummary} from './workspace-feedback.js';
import {createHash} from 'node:crypto';
import {Request,Response} from 'express';
import {FirebaseService} from './firebase.service.js';
import {ASSET_TYPES} from './asset-paths.service.js';
import {warrantySummary} from './warranty-charges.js';
const fail=(message:string,status:number)=>Object.assign(new Error(message),{status});
const text=(v:any)=>typeof v==='string'?v:'';

export function gdDirectoryOwner(root:any,slug:string):string|null{
 const alias=root.assetPrefixes?.[slug];
 if(alias){
  const anchor=root.assets?.[alias.assetType]?.[alias.assetId];
  return alias.ownerId && (!anchor || anchor.ownerId===alias.ownerId) ? alias.ownerId : null;
 }
 const owners=new Set<string>();
 for(const t of ASSET_TYPES)for(const [id,a] of Object.entries<any>(root.assets?.[t]||{})){
  if(a?.ownerId && !a.deletedAt && (id===slug||a.prefix===slug))owners.add(a.ownerId);
 }
 return owners.size===1?[...owners][0]:null;
}
export function ownerCustomerRows(root:any,ownerId:string,directory?:{site:string|null}){
 const bookings:any[]=[];for(const type of ASSET_TYPES)for(const [assetId,items]of Object.entries<any>(root.bookings?.[type]||{})){const asset=root.assets?.[type]?.[assetId];if(asset?.ownerId!==ownerId)continue;for(const [id,value]of Object.entries<any>(items||{}))if(value&&value.ownerId===ownerId&&value.assetId===assetId&&value.assetType===type&&value.id===id)bookings.push({...value,assetName:asset.name||assetId,_path:`bookings/${type}/${assetId}/${id}`});}
 const payments=Object.values<any>(root.payments||{});const groups=new Map<string,any>();
 // Concierge callers omit directory and retain their restricted booking-based view.
 if(directory){
  for(const [uid,p] of Object.entries<any>(root.backendusers||{})){
   const source=p?.gdSignupSource;
   const sites=root.gdSiteMemberships?.[ownerId]||{};
   const member=directory.site ? sites[directory.site]?.[uid]===true :
     Object.values<any>(sites).some(m=>m?.[uid]===true);
   const registered=source?.site && source.ownerId===ownerId && (!directory.site||source.site===directory.site);
   if((!registered&&!member)||uid===ownerId||p.roles?.assetOwner||p.roles?.concierge||p.roles?.serviceProvider||
      root.owners?.[uid]?.status==='active'||
      !['customer','client','tenant','renter','locataire'].includes(text(p.role).toLowerCase())||
      p.isAdmin||p.roles?.admin||['deleted','disabled','suspended','blocked'].includes(text(p.state).toLowerCase()))continue;
   const id=createHash('sha256').update(ownerId+'\0'+uid).digest('hex');
   const name=text(p.displayName)||[text(p.firstname||p.firstName),text(p.lastname||p.lastName)].filter(Boolean).join(' ')||text(p.email);
   groups.set(id,{id,profile:{name,email:text(p.email),phone:text(p.phone)},bookings:[],payments:[],reviews:[],qualified:true});
  }
 }

 const unlockedContacts=new Set<string>();
 for(const b of bookings){
  const records=payments.filter(p=>p?.bookingId===b.id&&p.ownerId===ownerId&&p.assetId===b.assetId&&p.bookingPath===b._path&&p.stripeConnectedAccountId===b.stripeConnectedAccountId&&(!p.customerUid||p.customerUid===b.customerId)&&/^(pi|seti)_[a-zA-Z0-9]+$/.test(p.stripePaymentIntentId||''));
  const identity=b.customerId&&b.customerId!=='guest'?String(b.customerId):'guest:'+String(b.customerEmail||'').trim().toLowerCase();if(!identity||identity==='guest:')continue;
  const id=createHash('sha256').update(ownerId+'\0'+identity).digest('hex');let group=groups.get(id);if(directory && !group)continue;if(!group){const profile=b.customerId!=='guest'?root.backendusers?.[b.customerId]||{}:{};
   const name=text(profile.displayName)||[text(profile.firstname||profile.firstName),text(profile.lastname||profile.lastName)].filter(Boolean).join(' ')||text(b.customerName);
   group={id,profile:{name,email:text(b.customerEmail),phone:text(profile.phone)||text(b.customerPhone)},bookings:[],payments:[],reviews:[],qualified:false};groups.set(id,group);}
  unlockedContacts.add(id);
  const review=root.backendfeedbacks?.[b.assetType]?.[b.assetId]?.[b.id+'_owner'];
  if(review?.authorRole==='owner'&&review.ownerId===ownerId&&review.userId===ownerId&&review.customerId===b.customerId&&review.bookingId===b.id&&review.status!=='deleted'&&Number.isInteger(review.rating)&&review.rating>=1&&review.rating<=5){
   group.reviews.push({rating:review.rating,comments:text(review.comments),date:text(review.date),assetName:b.assetName});
  }
  if(records.some(p=>p.status==='succeeded'))group.qualified=true;
  const summary=warrantySummary(b,records);const mode=String(process.env.STRIPE_SECRET_KEY||'').startsWith('sk_test_')?'test':'live';summary.canCharge=summary.canCharge&&b.stripeMode===mode;
  group.bookings.push({id:b.id,assetType:b.assetType,assetId:b.assetId,assetName:b.assetName,startAt:b.startAt||b.outingDate||null,endAt:b.endAt||null,status:b.status,currency:b.currency,rentalAmount:b.rentalAmount,bookingDeposit:b.bookingDeposit,balanceAmount:b.balanceAmount,securityDeposit:b.securityDeposit,stripeMode:b.stripeMode,warranty:summary});
  group.payments.push(...records.map(p=>({id:p.id||p.stripePaymentIntentId,bookingId:b.id,assetType:b.assetType,assetId:b.assetId,kind:p.kind,status:p.status,amount:p.amount,currency:p.currency,stripeMode:p.stripeMode,stripeCustomerId:p.stripeCustomerId||null,stripeConnectedAccountId:p.stripeConnectedAccountId,createdAt:p.createdAt||null,reason:text(p.reason),refundedMinor:Number(p.cancellationRefund?.refunded||0)})));
 }
 return [...groups.values()].filter(g=>g.qualified).map(({qualified,...g})=>({...g,profile:unlockedContacts.has(g.id)?g.profile:{...g.profile,email:'',phone:'',name:g.profile.name,contactsLocked:true},rating:ratingSummary(g.reviews)})).sort((a,b)=>a.profile.name.localeCompare(b.profile.name));
}
export class OwnerCustomersService{
 constructor(private store:FirebaseService){}
 private async gdDirectoryContext(req:Request,details=false){const token=/^Bearer\s+(.+)$/i.exec(String(req.headers.authorization||''))?.[1];if(!token)throw fail('authentication_required',401);let uid:string;try{uid=(await this.store.auth.verifyIdToken(token)).uid;}catch{throw fail('authentication_required',401);}const site=gdDirectorySite(String(req.headers.host||''));const root=await directoryData(this.store,uid,site||null,details);
 if(site && gdDirectoryOwner(root,site)!==uid)throw fail('site_owner_required',403);
 return {root,uid,site};}
 private async rows(req:Request){
  const {root,uid,site}=await this.gdDirectoryContext(req,true);
  return ownerCustomerRows(root,uid,{site});
 }
 private gdAllowed(root:any,uid:string,site:string|null){
  const allowed=new Map<string,string>();
  if(site && gdDirectoryOwner(root,site)!==uid)return allowed;
  const ids=new Set(ownerCustomerRows({...root,bookings:{},payments:{}},uid,{site}).map(r=>r.id));
  for(const client of Object.keys(root.backendusers||{})){
   const id=createHash('sha256').update(uid+'\0'+client).digest('hex');
   if(ids.has(id))allowed.set(id,client);
  }
  return allowed;
 }
 gdPhotos=async(req:Request,res:Response,read:(uid:string,avatar:any)=>Promise<string>)=>{
  res.setHeader('Cache-Control','private, no-store');
  const ids=req.body?.ids;
  if(!Array.isArray(ids)||ids.length>12||ids.some(i=>typeof i!=='string'||!/^[a-f0-9]{64}$/.test(i)))throw fail('invalid_customer_ids',400);
  const {root,uid,site}=await this.gdDirectoryContext(req);
  const allowed=this.gdAllowed(root,uid,site),photos:Record<string,string>={};
  await Promise.all([...new Set<string>(ids)].map(async id=>{
   const client=allowed.get(id);
   if(client){const avatar=(await this.store.db.ref('profileAvatars/'+client).once('value')).val();if(avatar)photos[id]=await read(client,avatar).catch(()=>'');}
  }));
  return res.json(photos);
 };
 gdDirectoryContact=async(req:Request,res:Response)=>{
  res.setHeader('Cache-Control','no-store');
  const {root,uid,site}=await this.gdDirectoryContext(req);
  const key=String(req.params.customerKey),client=this.gdAllowed(root,uid,site).get(key);
  if(!client)throw fail('customer_not_found',404);
  const listings:{type:string,assetId:string,name:string}[]=[];
  for(const type of ASSET_TYPES)for(const [assetId,a] of Object.entries<any>(root.assets?.[type]||{})){
   if(a?.ownerId===uid&&!a.deletedAt&&await listingPublic(this.store,type,assetId,a))
    listings.push({type,assetId,name:String(a.name||assetId)});
  }
  if(!req.body?.assetId && listings.length!==1)return res.json({listings});
  const item=req.body?.assetId?listings.find(x=>x.type===req.body.type&&x.assetId===req.body.assetId):listings[0];
  if(!item)throw fail('asset_contact_unavailable',403);
  const scope=messageScope({kind:'asset',type:item.type,assetId:item.assetId,audience:'rental',customerId:client,recipientId:uid});
  const id=threadKey({...scope,ownerId:uid}),now=Date.now();
  const result=await (this.store.gd9Root?.('owner-customers.service.ts:113')??this.store.db.ref()).transaction((r:any)=>{
   if(r===null)return null;
   const c=messageContext(r,scope);
   if(!c||c.ownerId!==uid||!canMessage(r,{uid},c)||this.gdAllowed(r,uid,site).get(key)!==client)return;
   const p=r.backendusers[client],owner=r.backendusers[uid];
   r.messageThreads??={};
   const existing=r.messageThreads[id];
   if(existing&&(threadKey(existing)!==id||!canMessage(r,{uid},existing)))return;
   r.messageThreads[id]??={...c,title:p.displayName||[p.firstname,p.lastname].filter(Boolean).join(' ')||'Client',
    recipientName:owner?.displayName||'',recipientRole:'owner',createdAt:now,updatedAt:now};
   reopenConversation(r,id,uid);
   return r;
  },undefined,false);
  if(!result.committed)throw fail('message_access_denied',403);
  return res.json({threadId:id});
 };

 list=async(req:Request,res:Response)=>{res.setHeader('Cache-Control','no-store');const rows=await this.rows(req);return res.json(rows.map(r=>({id:r.id,profile:r.profile,rating:r.rating,bookingCount:r.bookings.length,paymentCount:r.payments.length,lastTransactionAt:r.payments.map((p:any)=>p.createdAt||'').sort().at(-1)||null})));};
 detail=async(req:Request,res:Response)=>{res.setHeader('Cache-Control','no-store');const row=(await this.rows(req)).find(r=>r.id===String(req.params.customerKey));if(!row)throw fail('customer_not_found',404);return res.json(row);};
}

export async function gdJoinCustomerSite(store:FirebaseService,req:Request,user:any,p:any){
 const uid=user.uid;
 if(!uid||user.admin||user.role==='admin'||p?.isAdmin||p?.roles?.admin||p?.roles?.assetOwner||
    p?.roles?.concierge||p?.roles?.serviceProvider||p?.state!=='active'||
    !['customer','client','tenant','renter','locataire'].includes(text(p.role).toLowerCase()))return;
 const host=String(req.headers.host||'').toLowerCase().replace(/:443$/,'');
 const direct=gdDirectorySite(host);
 const entry=req.body?.customerEntry;
 const site=direct || (typeof entry==='string' && entry ?
   gdDirectorySite(req.app?.locals?.gdSignupSiteForEntry?.(entry,host)||'') : null);
 if(!site||site.length>63)return;
 const alias=(await store.db.ref('assetPrefixes/'+site).once('value')).val();
 let owner:string|null=null;
 if(alias){
   if(!alias.assetType||!alias.assetId||!alias.ownerId)return;
   const asset=(await store.db.ref('assets/'+alias.assetType+'/'+alias.assetId).once('value')).val();
   if(!asset||asset.deletedAt||asset.ownerId!==alias.ownerId)return;
   owner=alias.ownerId;
 }else{
   const assets=(await store.db.ref('assets').once('value')).val()||{};
   owner=gdDirectoryOwner({assets},site);
 }
 if(!owner||owner===uid)return;
 if((await store.db.ref('owners/'+uid+'/status').once('value')).val()==='active')return;
 await store.db.ref('gdSiteMemberships/'+owner+'/'+site+'/'+uid).set(true);
}
