import {gdPurge} from './gd-purge.js';
import {gdSidebarTotals} from './gd-sidebar-totals.js';
import {gd8tWrite} from './gd-publication-write.js';
import {reviewMessage as gd8nReviewMessage} from './site-review.js';
import {gdPostalOk} from './gd-postcodes.js';
import {gdContactReview} from './gd-contact-review.js';
import {gdPublicLabels,gdThumbnail} from './gd-p5.js';
import {gdPhoneSummary} from './auth-session.service.js';
import {workspaceData} from './gd-indexed.js';
import {gdSyncLoginEmail} from './gd-change-email.js';
import {gdIdGate,gdWaived,gdPublishChecks,gdIdGatePath} from './owner-identity.service.js';
import {gdOverview,gdAction,gdPeople,gdAccountAccess} from './admin-operations.js';
import {siteQueue,reviewSite} from './site-review.js';
import {gdJoinCustomerSite} from './owner-customers.service.js';
import {gdDirectoryOwner} from './owner-customers.service.js';
import {gdStage,gdDuring} from './gd-p2.js';
import {gdVerified,verifiedRegistrationPhone} from './registration-phone.js';
import {identityVerified, ownerIdentityPath, ownerIdentityRecord, OwnerIdentityService} from './owner-identity.service.js';
import {Storage} from '@google-cloud/storage';
import {storageNamespace,storageObjectPath} from './storage-namespace.js';
import {createHash as avatarHash,randomUUID as avatarId} from 'node:crypto';
import {reservationViewFromLedger} from './reservation-compatibility.js';
import {updateExisting} from './existing-transaction.js';
import {domainAssetId} from './asset-domain.js';
import {matchesSite,customerScopeFilter} from './portal-sites.js';
import {queueNotification,queueBookingChange,emitNotification} from './email-notifications.js';
import {documentSummary,assetDocumentStatus} from './asset-documents.js';
import {LegalAcceptanceService} from './legal-acceptance.service.js';
import {delegatedAssets,activeDelegation,hasAssetPermission} from './asset-delegation.js';
import {clickAndBoatReviewDisplay,feedbackRows,publicFeedback,privateReviews,stayReviewState} from './workspace-feedback.js';
import {moderationView,listingRevision} from './listing-moderation.js';
import {randomUUID} from 'node:crypto';
import {ASSET_TYPES} from './asset-paths.service.js';
import {paidEntitlement,ANNUAL_PRICES} from './listing-billing.service.js';
import {listingImpact} from './listing-impact.js';
import {Request,Response} from 'express';
import {z} from 'zod';
import {FirebaseService} from './firebase.service.js';
import {isAssetType,assetPath} from './asset-paths.service.js';

export type AccountRole='customer'|'assetOwner'|'serviceProvider'|'concierge'|'admin';
export function accountRole(value:unknown):AccountRole {
  const role=String(value||'').trim().toLowerCase();
  if(['owner','boatowner','assetowner','asset_owner'].includes(role))return 'assetOwner';
  if(['concierge','propertymanager'].includes(role))return 'concierge';
  if(['admin','superadmin'].includes(role))return 'admin';
  if(['serviceprovider','provider'].includes(role))return 'serviceProvider';
  return 'customer';
}
export function platformAdministrator(user:any,profile:any):boolean{return user?.admin===true||user?.role==='admin'||accountRole(profile?.role)==='admin'||profile?.isAdmin===true||profile?.roles?.admin===true;}
const fail=(status:number,message:string)=>Object.assign(new Error(message),{status});
const gdProfilePhoneSchema=z.string().trim().regex(/^(?:|\+33[1-9]\d{8}|\+(?!33)[1-9]\d{7,14})$/);
const profileSchema=z.object({
  firstname:z.string().trim().max(120).optional(),lastname:z.string().trim().max(120).optional(),
  displayName:z.string().trim().max(240).optional(),country:z.string().max(120).optional(),
  phone:gdProfilePhoneSchema.optional(),address:z.string().trim().max(1000).optional(),
  postcode:z.string().trim().max(12).optional(),city:z.string().trim().max(120).optional(),role:z.string().optional(),
  photos:z.array(z.string().max(2000)).max(20).optional(),photoURL:z.string().max(2000).optional(),
  socialnetwork:z.array(z.object({label:z.string().max(120),url:z.string().max(2000)})).max(20).optional(),
});
function gd8SignupName(old:any,input:any,signup:boolean,role:string){
  if(process.env.STRIPE_OWNER_MODE!=='test'||!signup||role!=='assetOwner'||old?.gd8SignupName||
     !input.firstname?.trim()||!input.lastname?.trim())return {};
  return {gd8SignupName:{firstname:input.firstname.trim(),lastname:input.lastname.trim()}};
}
export class AccountAccessService {
  constructor(public readonly store:FirebaseService){}
  private async identity(req:Request){
    const token=/^Bearer\s+(.+)$/i.exec(String(req.headers.authorization||''))?.[1];
    if(!token)throw fail(401,'authentication_required');
    try{return gdVerified(req,this.store,token)?.identity ?? await this.store.auth.verifyIdToken(token);}catch{throw fail(401,'invalid_authentication');}
  }
  context=async(req:Request,res:Response)=>{
    const user=await this.identity(req);
    const [snapshot,account]=await Promise.all([
      this.store.db.ref('backendusers/'+user.uid).once('value'),
      req.query.includePhone==='1'?gdStage(res,'phone',()=>this.store.auth.getUser(user.uid)):null
    ]);
    const profile=snapshot.val()||{};
    const phonePolicy=account?gdPhoneSummary(user,account,snapshot.val()):undefined;
    await gdSyncLoginEmail(this.store,user,profile);

    const role=accountRole(profile.role);
    const platformAdmin=platformAdministrator(user,profile);
    const type=String(req.query.type||''),id=String(req.query.id||'');let ownsAsset=false;
    const slug=domainAssetId(String(req.headers.host||''));
    const {assets,grants,alias}=await gdStage(res,'workspace',()=>gdDuring(this.store,
      JSON.stringify(['workspace',user.uid,slug||null]),()=>workspaceData(this.store,user.uid,slug)));
    if(isAssetType(type)&&/^[a-zA-Z0-9_-]+$/.test(id))ownsAsset=assets?.[type]?.[id]?.ownerId===user.uid;
    const delegated=delegatedAssets({assets,assetDelegations:grants},user.uid);const grant=activeDelegation({assets,assetDelegations:grants},user.uid,type,id);const managementPermissions=Object.fromEntries(['content','bookings','customers','payments'].map(p=>[p,(platformAdmin&&p==='content')||ownsAsset||grant?.permissions?.[p]===true]));
    let ownsSite=false;
    if(slug){
      const anchor=assets[alias?.assetType]?.[alias?.assetId];
      const owners=new Set(ASSET_TYPES.flatMap(t=>Object.entries<any>(assets[t]||{}).filter(([key,a])=>key===slug||a?.prefix===slug).map(([,a])=>a?.ownerId).filter(Boolean)));
      const siteOwner=alias?(alias.ownerId&&(!anchor||anchor.ownerId===alias.ownerId)?alias.ownerId:null):owners.size===1?[...owners][0]:null;
      ownsSite=siteOwner===user.uid;
    }
    const owner=role==='assetOwner'||profile.roles?.assetOwner===true||ASSET_TYPES.some(t=>Object.values<any>(assets[t]||{}).some(a=>a?.ownerId===user.uid));
    const roles=[...(platformAdmin?['admin']:[]),...(delegated.length?['concierge']:[]),...(owner?['assetOwner']:[]),'customer'];
    const accountRoles={uid:user.uid,roles,primaryRole:roles[0],delegatedAssetCount:delegated.length};
    res.setHeader('Cache-Control','no-store');return res.json({phonePolicy,accountRoles,ownsSite,conciergePermissions:Object.fromEntries(['content','bookings','customers','payments'].map(p=>[p,delegated.some(a=>a.permissions?.[p]===true)])),isConcierge:delegated.length>0,delegatedAssetCount:delegated.length,managementPermissions,uid:user.uid,accountName11:[profile.firstname||profile.firstName,profile.lastname||profile.lastName].map(x=>String(x||'').trim()).filter(Boolean).join(' '),displayName:String(profile.displayName||[profile.firstname||profile.firstName,profile.lastname||profile.lastName].filter(Boolean).join(' ')||profile.name||profile.username||user.name||user.email||''),role,platformAdmin,ownsAsset,isAssetOwner:role==='assetOwner'||profile.roles?.assetOwner===true||ownsAsset||ASSET_TYPES.some(t=>Object.values<any>(assets[t]||{}).some(a=>a?.ownerId===user.uid)),scope:type&&id?`${type}/${id}`:''});
  };
  gdDecideSite=async(req:Request,res:Response)=>{
    const u=await this.identity(req),p=(await this.store.db.ref('backendusers/'+u.uid).once('value')).val();
    if(!platformAdministrator(u,p))throw fail(403,'platform_admin_required');
    return res.json(await reviewSite(this.store,u,req.body));
  };
   gdPortraits=async(req:Request,res:Response)=>{
  const user=await this.identity(req),profile=(await this.store.db.ref('backendusers/'+user.uid).once('value')).val();
  if(!platformAdministrator(user,profile))throw fail(403,'platform_admin_required');
  const ids=z.array(z.string().regex(/^[-\w]{1,128}$/)).max(20).parse(req.body?.ids);
  res.setHeader('Cache-Control','private, no-store');
  const rows=await Promise.all(ids.map(async uid=>{
   try{
    const avatar=(await this.store.db.ref('profileAvatars/'+uid).once('value')).val();
    if(avatar?.source==='upload'&&avatar.objectId){
     const [buf]=await this.avatarFile(uid,avatar.objectId).download();
     if(buf.length<=100000)return [uid,'data:image/jpeg;base64,'+buf.toString('base64')];
    }
    if(avatar?.source==='upload'&&/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]*={0,2}$/.test(avatar.photo||''))return [uid,avatar.photo];
    if(avatar?.source==='google'){
     const a=await this.store.auth.getUser(uid),url=a.providerData.find(v=>v.providerId==='google.com')?.photoURL||'';
     if(/^https:\/\/lh[0-9]+\.googleusercontent\.com\/[^\s]+$/.test(url))return [uid,url];
    }
   }catch{}
   return [uid,''];
  }));
  return res.json(Object.fromEntries(rows));
 };
  async verifiedChargeAdmin(req:Request){
    const token=/^Bearer\s+(.+)$/i.exec(String(req.headers.authorization||''))?.[1];
    if(!token)throw fail(401,'authentication_required');
    const u=await this.store.auth.verifyIdToken(token,true).catch(()=>{throw fail(401,'authentication_required');});
    const profile=(await this.store.db.ref('backendusers/'+u.uid).once('value')).val();
    if(!platformAdministrator(u,profile))throw fail(403,'platform_admin_required');
    return u.uid;
  }
gdOperations=async(req:Request,res:Response)=>{
   const u=await this.identity(req),profile=(await this.store.db.ref('backendusers/'+u.uid).once('value')).val();
   if(!platformAdministrator(u,profile))throw fail(403,'platform_admin_required');
   if(['purgePreview','purgeConfirm','purgeRetry','itemList','itemPreview','itemConfirm','itemRetry'].includes(req.body?.action)){
     res.setHeader('Cache-Control','no-store');
     const actor=await this.verifiedChargeAdmin(req);
     if(actor!==u.uid)throw fail(403,'platform_admin_required');
     return res.json(await gdPurge(this.store,u,req.body));
   }
   if(req.body?.action==='gdIdGate'){
     const {uid,active,note,version}=req.body;
     if(typeof uid!=='string'||!uid||uid.length>128||/[.#$\[\]\/\x00-\x1f\x7f]/.test(uid)||uid===u.uid||
        typeof active!=='boolean'||typeof version!=='string'||typeof note!=='string'||!note.trim()||note.length>500)
       throw fail(400,'invalid_waiver');
     const entry={active,reason:note.trim(),by:u.uid,at:new Date().toISOString(),version:randomUUID()};
     const path=gdIdGatePath().split('/')[1];
     const result=await (this.store.gd9Root?.('account-access.service.ts:146')??this.store.db.ref()).transaction((root:any)=>{
       if(root===null)return null;
       if(!platformAdministrator(u,root.backendusers?.[u.uid]||{}))return;
       const p=root.backendusers?.[uid];
       if(!p||platformAdministrator({},p))return;
       if(active&&accountRole(p.role)!=='assetOwner'&&p.roles?.assetOwner!==true&&!root.owners?.[uid]&&
          !ASSET_TYPES.some(t=>Object.values<any>(root.assets?.[t]||{}).some(v=>v?.ownerId===uid)))return;
       root.gdIdentityWaivers??={};
       const rows=root.gdIdentityWaivers[path]??={};
       if((rows[uid]?.version||'')!==version||(rows[uid]?.active===true)===active)return;
       rows[uid]=entry;
       root.gdIdentityWaiverAudit??={};
       root.gdIdentityWaiverAudit[entry.version]={...entry,uid,mode:path};
       return root;
     },undefined,false);
     if(!result.committed||result.snapshot.child('gdIdentityWaivers/'+path+'/'+uid).val()?.version!==entry.version)throw fail(409,'waiver_changed');
     return res.json({ok:true});
   }
   if(['gdSignals','gdResolve'].includes(req.body?.action)){res.setHeader('Cache-Control','no-store');return res.json(await gdContactReview(this.store,u,req.body));}
if(req.body?.action==='access')return res.json(await gdAccountAccess(this.store,u,req.body));
   return res.json(await gdAction(this.store,u,req.body));
  };
  platformOverview=async(req:Request,res:Response)=>{
    const user=await this.identity(req);const profile=(await this.store.db.ref(`backendusers/${user.uid}`).once('value')).val()||{};
    if(!platformAdministrator(user,profile))throw fail(403,'platform_admin_required');
    const paths=['assets','backendusers','owners','listingBilling','bookings','bnBookings','listingModeration','publicContent/documentRequirements','assetDocuments','ownerIdentityVerifications'];
    const snaps=await Promise.all(paths.map(p=>this.store.db.ref(p).once('value')));
    const [assets,profiles,owners,billing,bookings,legacy,moderations,documentCatalog,documentRecords,identityRecords]=snaps.map(s=>s.val()||{});
    const gdWaivers=(await this.store.db.ref(gdIdGatePath()).once('value')).val()||{};
    const ownerIds=new Set<string>(Object.keys(owners));
    for(const [uid,p]of Object.entries<any>(profiles))if(accountRole(p?.role)==='assetOwner'||p?.roles?.assetOwner===true)ownerIds.add(uid);
    const assetRows:any[]=[],subscriptions:any[]=[];
    for(const type of ASSET_TYPES){
      for(const [id,a]of Object.entries<any>(assets[type]||{})){
        if(!a||typeof a!=='object')continue;const ownerId=String(a.ownerId||'');if(ownerId)ownerIds.add(ownerId);
        const b=billing[type]?.[id],impact=listingImpact(a,bookings[type]?.[id],legacy,b,type,id);
        const moderation=moderationView(a,moderations[type]?.[id]);assetRows.push({createdAt:a.createdAt||null,requested:a.published===true,documents:documentSummary(documentCatalog,type,ownerId,documentRecords[type]?.[id]),moderation,headline:String(a.headline||''),description:String(a.description||''),location:{city:a.location?.city||'',area:a.location?.area||'',country:a.location?.country||''},pricing:a.pricing||{},properties:a.properties||{},media:a.media||{},id,assetType:type,name:String(a.name||id),ownerId,archived:!!a.deletedAt,public:!a.deletedAt&&(a.ownerIdentityRequired!==true||gdWaivers[ownerId]?.active===true||identityVerified(ownerIdentityRecord({ownerIdentityVerifications:identityRecords},ownerId)))&&a.enabled!==false&&a.published===true&&a.status==='active'&&moderation.status==='approved'&&documentSummary(documentCatalog,type,ownerId,documentRecords[type]?.[id]).approved,pending:impact.pending,confirmed:impact.confirmed,subscriptionStatus:b?.status||'required',paidUntil:Number(b?.paidUntil||0),cancelAtPeriodEnd:!!b?.cancelAtPeriodEnd});
      }
      for(const [id,b]of Object.entries<any>(billing[type]||{})){
        if(!b||typeof b!=='object')continue;const ownerId=String(b.ownerId||'');if(ownerId)ownerIds.add(ownerId);
        subscriptions.push({assetId:id,assetType:type,assetName:String(assets[type]?.[id]?.name||id),ownerId,status:String(b.waived===true&&paidEntitlement(b)?'waived':b.status||'unknown'),mode:String(b.mode||'unknown'),entitled:paidEntitlement(b),paidUntil:Number(b.paidUntil||0),cancelAtPeriodEnd:!!b.cancelAtPeriodEnd,renewalState:!b.subscriptionId||['canceled','incomplete_expired'].includes(b.status)?'none':b.cancelAtPeriodEnd?'stopped':'automatic',annualPrice:ANNUAL_PRICES[type],missingAsset:!assets[type]?.[id],archived:!!assets[type]?.[id]?.deletedAt});
      }
    }
    const [backendfeedbacks,gdVisibility,gdReviews,assetPrefixes]=await Promise.all(['backendfeedbacks','gdVisibility','gdReviews','assetPrefixes'].map(async path=>(await this.store.db.ref(path).once('value')).val()||{}));
    const gdSiteRecords=(await this.store.db.ref('siteModeration').once('value')).val()||{};
    const gdExtra=gdOverview({gdSiteRecords,assets,assetPrefixes,backendusers:profiles,owners,bookings,backendfeedbacks,gdVisibility,gdReviews},assetRows);
    if(req.query.gdSidebar==='1'){
      res.setHeader('Cache-Control','private, no-store');
      return res.json({gdSidebar:gdSidebarTotals('admin',{...gdExtra,assets:assetRows,
        siteReviews:siteQueue(gdSiteRecords,owners,profiles)},user.uid)});
    }
    await gdPeople(this.store,gdExtra,profiles,owners,identityRecords,assets);
    const pending11q=(await this.store.db.ref('gdPurge11q').once('value')).val()||{};
    Object.assign(gdExtra,{pending11q:Object.keys(pending11q)});
    for(const person of gdExtra.directory as any[]){
      const w=gdWaivers[person.uid];
      person.gdWaived=w?.active===true;
      person.gdVersion=w?.version||'';
      person.gdReason=w?.active?w.reason:'';
    }
    const ownerRows=[...ownerIds].filter(uid=>{const o=owners[uid]||{},p=profiles[uid]||{};return !/^owner_demo(?:_|$)/i.test(uid)&&o.isDemo!==true&&o.demo!==true&&p.isDemo!==true&&p.demo!==true&&String(o.status||'').toLowerCase()!=='migrated'&&assetRows.some(a=>a.ownerId===uid&&!a.archived);}).sort().map(uid=>{const p=profiles[uid]||{},o=owners[uid]||{},owned=assetRows.filter(a=>a.ownerId===uid);return{uid,name:String(p.displayName||[p.firstname,p.lastname].filter(Boolean).join(' ')||p.email||uid),email:String(p.email||o.email||''),status:String(o.status||'unknown'),assetCount:owned.filter(a=>!a.archived).length,archivedAssetCount:owned.filter(a=>a.archived).length,online:owned.filter(a=>a.public).length,pending:owned.reduce((n,a)=>n+a.pending,0),subscriptions:subscriptions.filter(b=>b.ownerId===uid&&b.entitled).length};});
    res.setHeader('Cache-Control','no-store');return res.json({generatedAt:new Date().toISOString(),siteReviews:siteQueue(gdSiteRecords,owners,profiles),...gdExtra,owners:ownerRows,assets:assetRows,subscriptions});
  };
  platformAsset=async(req:Request,res:Response)=>{
    const user=await this.identity(req),profile=(await this.store.db.ref(`backendusers/${user.uid}`).once('value')).val()||{};
    if(!platformAdministrator(user,profile))throw fail(403,'platform_admin_required');
    const type=String(req.params.type),id=String(req.params.id);if(!isAssetType(type)||!/^[a-zA-Z0-9_-]+$/.test(id))throw fail(400,'invalid_asset_scope');
    const asset=(await this.store.db.ref(assetPath(type,id)).once('value')).val();if(!asset)throw fail(404,'asset_not_found');
    const [owner,ownerAccount,billing,moderation]=await Promise.all([`backendusers/${asset.ownerId}`,`owners/${asset.ownerId}`,`listingBilling/${type}/${id}`,`listingModeration/${type}/${id}`].map(path=>this.store.db.ref(path).once('value')));const p=owner.val()||{},o=ownerAccount.val()||{},b=billing.val()||{};
    res.setHeader('Cache-Control','no-store');const gdIdGateWaived=await gdWaived(this.store,asset.ownerId);return res.json({gdIdGateWaived,ownerIdentityVerified:Object.values(gdPublishChecks(
      await new OwnerIdentityService(this.store).publicationEvidence(asset.ownerId), p,
      (await this.store.db.ref(ownerIdentityPath(asset.ownerId)).once('value')).val(),gdIdGateWaived
    )).every(Boolean),documents:await assetDocumentStatus(this.store,type,id,asset.ownerId),asset:{id,assetType:type,ownerId:String(asset.ownerId||''),name:String(asset.name||id),prefix:String(asset.prefix||id),headline:String(asset.headline||''),description:String(asset.description||''),archived:!!asset.deletedAt,status:String(asset.status||''),location:asset.location||{},pricing:asset.pricing||{},properties:asset.properties||{},media:asset.media||{},published:asset.published===true,enabled:asset.enabled!==false},owner:{uid:String(asset.ownerId||''),name:String(p.displayName||[p.firstname||p.firstName,p.lastname||p.lastName].filter(Boolean).join(' ')||p.name||p.email||asset.ownerId||''),email:String(p.email||o.email||'')},moderation:moderationView(asset,moderation.val()),subscription:{waived:b.ownerId===asset.ownerId&&b.waived===true&&paidEntitlement(b),annualFeeOverride:b.annualFeeOverride??null,
      status:String(b.waived===true&&paidEntitlement(b)?'waived':b.status||'required'),paidUntil:Number(b.paidUntil||0),entitled:b.ownerId===asset.ownerId&&paidEntitlement(b)},permissions:{content:!asset.deletedAt,bookings:false,delegations:false,financial:false}});
  };
  moderateListing=async(req:Request,res:Response)=>{
    const user=await this.identity(req);const profile=(await this.store.db.ref(`backendusers/${user.uid}`).once('value')).val()||{};if(!platformAdministrator(user,profile))throw fail(403,'platform_admin_required');
    const type=String(req.params.type),id=String(req.params.id);if(!isAssetType(type)||!/^[a-zA-Z0-9_-]+$/.test(id))throw fail(400,'invalid_asset_scope');
    const body=z.object({decision:z.enum(['approved','rejected']),revision:z.string().regex(/^[a-f0-9]{64}$/),reason:z.string().trim().max(2000).default(''),reviewDraft:z.boolean().optional(),publish:z.boolean().optional()}).parse(req.body);if(body.decision==='rejected'&&!body.reason)throw fail(400,'rejection_reason_required');
    const target=body.decision==='approved'?(await this.store.db.ref(assetPath(type,id)).once('value')).val():null;
    const evidence=target?.ownerId&&gd8tWants(target)?
      await new OwnerIdentityService(this.store).publicationEvidence(target.ownerId):null;
    const now=new Date().toISOString(),audit=randomUUID(),gd8nListingKey=this.store.db.ref('messageMessages').push().key!;let error='listing_changed_reload_required';
    const result=await gd8tWrite(this.store,type,id,(root:any)=>{if(root===null)return null;if(!platformAdministrator(user,root.backendusers?.[user.uid]||{})){error='platform_admin_required';return;}const a=root.assets?.[type]?.[id];if(!a||a.deletedAt){error='listing_unavailable';return;}if(listingRevision(a)!==body.revision)return;
      const current=root.listingModeration?.[type]?.[id];if(moderationView(a,current).status!=='pending'&&body.reviewDraft!==true){error='moderation_not_pending';return;}
      const gd8IdentityHold=gd8tApprove(a,body,evidence,target,root,now);
      const record={gd8IdentityHold,status:body.decision,revision:body.revision,reason:body.reason,publish:body.decision==='approved'&&a.published===true,reviewedAt:now,reviewedBy:user.uid,requestedAt:current?.requestedAt||a.createdAt||null,requestedBy:current?.requestedBy||a.ownerId||null};
      root.listingModeration??={};root.listingModeration[type]??={};root.listingModeration[type][id]=record;root.listingModerationHistory??={};root.listingModerationHistory[type]??={};root.listingModerationHistory[type][id]??={};root.listingModerationHistory[type][id][audit]=record;
      gd8nListing(root,type,id,a,user.uid,current,record,gd8nListingKey);
      queueNotification(root,{key:body.revision+'|'+body.decision,kind:'listing.'+body.decision,type,assetId:id,ownerId:a.ownerId,reason:body.reason});return root;
    },user.uid);
    if(!result.committed||!result.snapshot.val()?.listingModeration?.[type]?.[id])throw fail(409,error);
    res.setHeader('Cache-Control','no-store');return res.json({ok:true,gd8IdentityHold:result.snapshot.val().listingModeration[type][id].gd8IdentityHold===true});
  };
  accountRoles=async(req:Request,res:Response)=>{
    const user=await this.identity(req),profile=(await this.store.db.ref(`backendusers/${user.uid}`).once('value')).val()||{};
    const {assets,grants}=await gdStage(res,'workspace',()=>gdDuring(this.store,
      JSON.stringify(['workspace',user.uid,null]),()=>workspaceData(this.store,user.uid)));
    const delegated=delegatedAssets({assets,assetDelegations:grants||{}},user.uid);
    const admin=platformAdministrator(user,profile),owner=accountRole(profile.role)==='assetOwner'||profile.roles?.assetOwner===true||ASSET_TYPES.some(type=>Object.values<any>(assets[type]||{}).some(a=>a?.ownerId===user.uid));
    const roles=[...(admin?['admin']:[]),...(delegated.length?['concierge']:[]),...(owner?['assetOwner']:[]),'customer'];
    res.setHeader('Cache-Control','no-store');return res.json({uid:user.uid,primaryRole:roles[0],roles,delegatedAssetCount:delegated.length});
  };
  getProfile=async(req:Request,res:Response)=>{res.setHeader('Cache-Control','private, no-store');const u=await this.identity(req),p=(await this.store.db.ref(`backendusers/${u.uid}`).once('value')).val()||{};return res.json({accountUid11:u.uid,country:String(p.country||''),firstname:String(p.firstname||p.firstName||''),lastname:String(p.lastname||p.lastName||''),phone:String(p.phone||''),address:String(p.address||''),postcode:String(p.postcode||''),city:String(p.city||''),email:String(u.email||p.email||'')});};
  async gdDirectoryPhoto(uid:string,avatar:any):Promise<string>{
    if(avatar?.source==='upload'){
      if(avatar.objectId){
        const [bytes]=await this.avatarFile(uid,avatar.objectId).download();
        return 'data:image/jpeg;base64,'+bytes.toString('base64');
      }
      return /^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]*={0,2}$/.test(avatar.photo||'')?avatar.photo:'';
    }
    if(avatar?.source==='google'){
      const account=await this.store.auth.getUser(uid);
      const url=account.providerData.find(provider=>provider.providerId==='google.com')?.photoURL||'';
      return /^https:\/\/lh[0-9]+\.googleusercontent\.com\/[^\s]+$/.test(url)?url:'';
    }
    return '';
  }
  private avatarFile(uid:string,id:string){
    if(!/^[a-f0-9-]{36}$/.test(id)||!storageNamespace())throw fail(503,'avatar_storage_unavailable');
    const bucket=process.env.GCS_BUCKET||process.env.GCS_MEDIA_BUCKET;
    if(!bucket)throw fail(503,'avatar_storage_unavailable');
    const owner=avatarHash('sha256').update(uid).digest('hex');
    return new Storage({keyFilename:process.env.GCS_SERVICE_ACCOUNT||process.env.FIREBASE_SERVICE_ACCOUNT}).bucket(bucket)
      .file(storageObjectPath(`users/${owner}/${id}.jpg`));
  }
  getAvatar=async(req:Request,res:Response)=>{
    const u=await this.identity(req);
    if(req.query.size==='thumb'){
      res.set('Cache-Control','private, no-store');
      const avatar=(await this.store.db.ref('profileAvatars/'+u.uid).once('value')).val();
      if(avatar?.source==='google'){
        const user=await gdStage(res,'avatarUser',()=>this.store.auth.getUser(u.uid));
        const url=user.providerData.find(p=>p.providerId==='google.com')?.photoURL||'';
        return res.json({photo:/^https:\/\/lh[0-9]+\.googleusercontent\.com\/[^\s]+$/.test(url)?url:''});
      }
      if(avatar?.source!=='upload')return res.json({photo:''});
      if(!avatar.objectId)return res.json({photo:avatar.photo||''});
      let original:Buffer|undefined;
      const download=async()=>{
        const [bytes]=await this.avatarFile(u.uid,avatar.objectId).download();
        original=bytes;
        return bytes;
      };
      const thumb=await gdStage(res,'avatarThumb',()=>gdThumbnail('avatar',
        [String(storageNamespace()),u.uid,avatar.objectId],download));
      const data=thumb?.bytes??original??await download();
      return res.json({photo:'data:'+(thumb?.mime||'image/jpeg')+';base64,'+data.toString('base64')});
    }
    const [saved,account]=await Promise.all([
      this.store.db.ref('profileAvatars/'+u.uid).once('value'),
      this.store.auth.getUser(u.uid)
    ]);
    const google=account.providerData.find(p=>p.providerId==='google.com')?.photoURL||'';
    const googlePhoto=/^https:\/\/lh[0-9]+\.googleusercontent\.com\/[^\s]+$/.test(google)?google:'';
    const avatar=saved.val();
    let photo=avatar?.source==='google'?googlePhoto:avatar?.source==='upload'?(avatar.photo||''):'';
    if(avatar?.source==='upload' && avatar.objectId){
      const [bytes]=await this.avatarFile(u.uid,avatar.objectId).download();
      photo='data:image/jpeg;base64,'+bytes.toString('base64');
    }
    return res.set('Cache-Control','no-store').json({photo,googleAvailable:!!googlePhoto});
  };
  saveAvatar=async(req:Request,res:Response)=>{
    const u=await this.identity(req),{source,photo}=req.body||{};
    const ref=this.store.db.ref('profileAvatars/'+u.uid);
    const previous=(await ref.once('value')).val();
    if(source==='none') await ref.remove();
    else if(source==='google'){
      const account=await this.store.auth.getUser(u.uid);
      if(!account.providerData.some(p=>p.providerId==='google.com'&&/^https:\/\/lh[0-9]+\.googleusercontent\.com\/[^\s]+$/.test(p.photoURL||'')))throw fail(400,'google_photo_unavailable');
      await ref.set({source});
    }else if(source==='upload'){
      if(typeof photo!=='string'||photo.length>95000||!/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]*={0,2}$/.test(photo))throw fail(400,'invalid_avatar');
      if(storageNamespace()){
        const objectId=avatarId(),file=this.avatarFile(u.uid,objectId);
        await file.save(Buffer.from(photo.split(',')[1],'base64'),{resumable:false,contentType:'image/jpeg',metadata:{cacheControl:'private, no-store'},preconditionOpts:{ifGenerationMatch:0}});
        try{await ref.set({source,objectId});}catch(e){await file.delete({ignoreNotFound:true}).catch(()=>{});throw e;}
      }else await ref.set({source,photo});
    }else throw fail(400,'invalid_avatar');
    if(previous?.objectId&&storageNamespace())await this.avatarFile(u.uid,previous.objectId).delete({ignoreNotFound:true}).catch(()=>{});
    return res.set('Cache-Control','no-store').json({ok:true});
  };
  private async feedbackData(){return feedbackRows((await this.store.db.ref('backendfeedbacks').once('value')).val());}
  writeStayReview=async(req:Request,res:Response)=>{
 const u=await this.identity(req),type=String(req.params.type),id=String(req.params.id),bookingId=String(req.params.bookingId),body=req.body||{};
 if(!isAssetType(type)||![id,bookingId].every(v=>/^[-a-zA-Z0-9_]{1,128}$/.test(v))||!Number.isInteger(body.rating)||body.rating<1||body.rating>5||typeof body.comments!=='string'||body.comments.length>2000)throw fail(400,'invalid_review');
 if(!await matchesSite(this.store,String(req.headers.host||''),type,id))throw fail(404,'asset_not_found');
 const role=body.role;let failure='booking_access_required',status=403;
 const result=await updateExisting((this.store.gd9Root?.('account-access.service.ts:329')??this.store.db.ref()),(root:any)=>{
  const a=root.assets?.[type]?.[id],b=root.bookings?.[type]?.[id]?.[bookingId];
  failure='booking_access_required';status=403;
  if(!b||!a||a.deletedAt||a.ownerId!==b.ownerId||!(role==='owner'&&b.ownerId===u.uid||role==='client'&&b.customerId===u.uid))return;
  failure='stay_not_finished_or_unpaid';status=409;
  const ledger=b.workflow?.version===25?[]:Object.values<any>(root.payments||{}).filter(p=>p?.bookingId===bookingId);
  if(!reservationViewFromLedger(b,ledger).reviewEligible)return;
  root.backendfeedbacks??={};root.backendfeedbacks[type]??={};const rows=root.backendfeedbacks[type][id]??={};
  failure='review_already_exists';
  const key=bookingId+'_'+role;if(rows[key])return;
  rows[key]={bookingId,userId:u.uid,ownerId:b.ownerId,customerId:b.customerId,customerName:String(b.customerName||'').slice(0,150),rating:body.rating,comments:body.comments.trim(),date:new Date().toISOString(),authorRole:role};
  return root;
 });
 if(!result.committed)throw fail(status,failure);
 const rows=result.snapshot.child('backendfeedbacks/'+type+'/'+id).val()||{};
 const saved=rows[bookingId+'_'+role];
 return res.json({ok:true,...stayReviewState({id:bookingId,ownerId:saved.ownerId,customerId:saved.customerId},role,rows[bookingId+'_owner'],rows[bookingId+'_client'])});};
  private async namedFeedbacks(rows:any[]){
    const unique=new Map<string,any>();for(const row of rows)unique.set(row.assetType+'/'+row.assetId,row);
    const names=new Map<string,string>();
    let timer:ReturnType<typeof setTimeout>|undefined;
    try{
      await Promise.race([
        Promise.allSettled([...unique].map(async ([key,row])=>{
          if(!/^[-a-zA-Z0-9_]{1,128}$/.test(row.assetId))return;
          const asset=(await this.store.db.ref(assetPath(row.assetType,row.assetId)).once('value')).val();
          if(typeof asset?.name==='string')names.set(key,asset.name.trim());
        })),
        new Promise<void>(resolve=>{timer=setTimeout(resolve,1500);})
      ]);
    }finally{clearTimeout(timer);}
    return rows.map(row=>({...publicFeedback(row),assetName:names.get(row.assetType+'/'+row.assetId)||''}));
  }
  myFeedbacks=async(req:Request,res:Response)=>{const u=await this.identity(req);const within=await customerScopeFilter(this.store,String(req.headers.host||''),u.uid,req.query.preview==='owner');res.setHeader('Cache-Control','private, no-store');
    const rows=(await this.feedbackData()).filter(within).filter(r=>r.authorRole==='owner'?r.customerId===u.uid:[r.userId,r.guestId,r.customerId].some(id=>id===u.uid));
    return res.json(await this.namedFeedbacks(privateReviews(rows,u.uid)));};
  assetFeedbacks=async(req:Request,res:Response)=>{
    const u=await this.identity(req),type=String(req.params.type||''),id=String(req.params.id||'');
    if(!isAssetType(type)||!/^[-a-zA-Z0-9_]{1,128}$/.test(id))throw fail(400,'invalid_asset_scope');
    const a=(await this.store.db.ref(assetPath(type,id)).once('value')).val();
    if(!a||(a.ownerId!==u.uid&&!await hasAssetPermission(this.store,u.uid,type,id,'bookings')))throw fail(403,'owner_required');
    res.setHeader('Cache-Control','private, no-store');
    const rows=(await this.feedbackData()).filter(r=>r.assetType===type&&r.assetId===id&&(!r.ownerId||r.ownerId===a.ownerId));
    const reviews=privateReviews(rows,u.uid).filter(r=>r.authorRole==='owner'?r.userId===u.uid:!r.locked||a.ownerId===u.uid).map(r=>({...publicFeedback(r),assetName:typeof a.name==='string'?a.name.trim():'',customerName:r.authorRole==='owner'?String(r.customerName||''):''}));
    if(req.query.includeExternal!=='1')return res.json(reviews);
    let external:ReturnType<typeof clickAndBoatReviewDisplay>=null;
    if(a.ownerId===u.uid){
      let timer:ReturnType<typeof setTimeout>|undefined;
      try{
        const data=await Promise.race([
          this.store.db.ref('externalListingReviews/'+type+'/'+id+'/clickandboat').once('value').then(s=>s.val()),
          new Promise<null>(resolve=>{timer=setTimeout(()=>resolve(null),1500);})
        ]);
        external=clickAndBoatReviewDisplay(data);
      }catch{/* GoDirect reviews remain available when the external source cannot be read. */}
      finally{clearTimeout(timer);}
    }
    return res.json({reviews,clickAndBoat:external});
  };
  saveProfile=async(req:Request,res:Response)=>{
    const user=await this.identity(req),input=profileSchema.parse(req.body);
    if((input.postcode!==undefined||input.city!==undefined)&&(input.address||input.postcode||input.city)&&
       (!input.address||!/[0-9]/.test(input.postcode||'')||!/^[A-Za-z0-9 -]{3,12}$/.test(input.postcode||'')||!/[\p{L}]/u.test(input.city||'')))throw fail(400,'invalid_profile_address');
    const verifiedPhone=input.phone!==undefined?verifiedRegistrationPhone((await this.store.auth.getUser(user.uid)).phoneNumber):'';

    const ref=this.store.db.ref(`backendusers/${user.uid}`);
    const existing=(await ref.once('value')).val();
    const candidate={...existing,...input};
    const addressFields=['address','postcode','city'];
    const changedAddress=Object.prototype.hasOwnProperty.call(input,'country')||addressFields.some(k=>Object.prototype.hasOwnProperty.call(input,k));
    if(changedAddress&&!gdPostalOk(candidate))throw fail(400,'invalid_postcode_city');
    for(const key of ['firstname','lastname','phone',...(changedAddress?addressFields:[])]){
      if(!addressFields.includes(key)&&!Object.prototype.hasOwnProperty.call(input,key))continue;
      if(gdProfileIssue(candidate,key))throw fail(400,'invalid_profile_'+key);
    }
    const requested=accountRole(input.role??existing?.role);
    if(['customer','assetOwner','concierge'].includes(requested)&&!existing?.createdTS&&!existing?.firstname&&!existing?.lastname){
      await new LegalAcceptanceService(this.store).gdRequireCustomerSignature(user.uid,input.firstname,input.lastname,requested);
    }
    if(requested==='admin'&&accountRole(existing?.role)!=='admin')throw fail(403,'platform_role_cannot_be_self_assigned');
    const allowed=(await this.store.db.ref(`platformConfig/roles/${requested}/selfRegistration`).once('value')).val();
    if(accountRole(existing?.role)!=='admin'&&(!existing||accountRole(existing.role)!==requested)&&allowed!==true)throw fail(403,'role_not_available');
    await new LegalAcceptanceService(this.store).require(user.uid,requested);
    let source:{site:string,ownerId:string}|undefined;
    if(requested==='customer' && req.body?.gdAccountSignup===true && !existing?.gdSignupSource){
      const account=await this.store.auth.getUser(user.uid);
      const created=Date.parse(account.metadata.creationTime);
      const age=Date.now()-created;
      const gdFreshSignup=age>=-60000 && age<=1800000 &&
        Math.abs(created-Number(user.auth_time)*1000)<=1800000;
      if(gdFreshSignup && !account.disabled && !existing?.firstname && !existing?.firstName && !existing?.lastname && !existing?.lastName){
        const host=String(req.headers.host||'').toLowerCase().replace(/:443$/,'');
        const direct=domainAssetId(host);
        const entry=req.body?.customerEntry;
        const trustedHost=!direct && typeof entry==='string' && entry
          ? req.app?.locals?.gdSignupSiteForEntry?.(entry,host) : '';
        const site=direct || domainAssetId(trustedHost||'');
        source={site:'',ownerId:''};
        if(site){
          const assets=(await this.store.db.ref('assets').once('value')).val()||{};
          const alias=(await this.store.db.ref('assetPrefixes/'+site).once('value')).val();
          const ownerId=gdDirectoryOwner({assets,assetPrefixes:{[site]:alias}},site);
          if(ownerId && ownerId!==user.uid)source={site,ownerId};
          else console.warn('[GoDirect signup] unresolved site',site);
        }
      }else console.warn('[GoDirect signup] no recent account creation');
    }
    
    const now=Date.now();
    const result=await ref.transaction((old:any)=>{
      // Re-evaluate the stored role on every retry; profile editing must not revoke an administrator.
      if(changedAddress&&!gdPostalOk({...old,...input}))return;
      const role=accountRole(old?.role)==='admin'?'admin':requested==='admin'?accountRole(old?.role):requested;
      return {...(old||{phoneVerificationRequired:true}),...input,
        ...gd8SignupName(old,input,req.body?.gdAccountSignup===true,role),
        ...(source&&!old?.gdSignupSource&&!old?.firstname&&!old?.firstName&&!old?.lastname&&!old?.lastName?{gdSignupSource:source}:{}),
        ...(input.phone!==undefined?{pendingPhoneVerification:input.phone&&input.phone!==verifiedPhone?input.phone:null}:{}),
        role,userId:user.uid,email:user.email||old?.email||'',
        emailverified:user.email_verified===true,provider:old?.provider||user.firebase?.sign_in_provider||'firebase',
        state:old?.state||'active',createdTS:old?.createdTS||now,modifiedTS:now};
    });
    if(!result.committed)throw fail(409,'profile_changed_reload_required');
    const profile=result.snapshot.val();
    if(req.body?.gdAccountSignup===true && requested==='customer')
      await gdJoinCustomerSite(this.store,req,user,profile);
    if(accountRole(profile.role)==='assetOwner'){
      if(req.body?.gdAccountSignup===true && existing?.roles?.assetOwner!==true){
        await gd8tRegister(this.store,user.uid);
      }else await this.store.db.ref(`owners/${user.uid}`).update({uid:user.uid,status:'active'});
      await ref.child('roles/assetOwner').set(true);
      profile.roles={...(profile.roles||{}),assetOwner:true};
    }
    return res.json(profile);
  };
  registrationRoles=async(_req:Request,res:Response)=>{
    const catalog=(await this.store.db.ref('platformConfig/roles').once('value')).val()||{};
    return res.json(['customer','assetOwner','serviceProvider','concierge'].filter(id=>catalog[id]?.selfRegistration===true).map(id=>({id,labelKey:`roles.${id}`})));
  };
  uiContent=async(_req:Request,res:Response)=>{
    res.setHeader('Cache-Control','no-store');
    const text=await gdPublicLabels(this.store,async()=>{
      const [ui,labels,documentLabels,adminLabels]=await Promise.all([
        'uiTranslations','publicContent/labels','publicContent/documentRequirements/labels','publicContent/legalAdminLabels'
      ].map(async path=>(await this.store.db.ref(path).once('value')).val()||{}));
      for(const [lang,copy]of Object.entries<any>(documentLabels)){ui[lang]??={};ui[lang].ui??={};ui[lang].ui.documents=copy;}for(const [lang,copy] of Object.entries<any>(labels)){ui[lang]??={};ui[lang].ui??={};ui[lang].ui.legal={conditions:copy.conditions,faq:copy.faq,contact:copy.contact};}for(const [lang,copy]of Object.entries<any>(adminLabels)){ui[lang]??={};ui[lang].ui??={};ui[lang].ui.legal??={};ui[lang].ui.legal.manage=copy.title;}return ui;
    });
    return res.type('application/json').send(text);
  };
}

function gdProfileIssue(p:any,key:string):string {
 const val=(k:string)=>String(p[k]??'').trim();
 const v=val(key);
 if(key==='firstname'||key==='lastname'){
  if(!v)return 'required';
  const gdNameCharacters=/^[\p{L}][\p{L}\p{M}]*(?:[.\p{Zs}'’ʼ‐‑–·-]+[\p{L}][\p{L}\p{M}]*)*\.?$/u;
  if(v.length>120||!gdNameCharacters.test(v))return 'name';
 }
 if(key==='phone'&&v){
  if(v.startsWith('+33'))return /^\+33[1-9]\d{8}$/.test(v)?'':'frPhone';
  if(!/^\+[1-9]\d{7,14}$/.test(v))return 'phone';
 }
 if(['address','postcode','city'].includes(key)&&['address','postcode','city'].some(k=>!!val(k))){
  if(!v)return 'addressGroup';
  if(key==='address'&&(v.length>1000||/[<>\x00-\x08\x0b\x0c\x0e-\x1f]/.test(v)||!/[\p{L}]/u.test(v)))return 'address';
  if(key==='city'&&(v.length>120||!/[\p{L}]/u.test(v)||!/^[-\p{L}\p{M}\p{Zs}.'’ʼ‐‑–·()]+$/u.test(v)))return 'city';
  if(key==='postcode'){
   if(['FR','FRA','FRANCE'].includes(val('country').toUpperCase())&&!/^\d{5}$/.test(v))return 'frPost';
   if(!/^[A-Za-z0-9][A-Za-z0-9 -]{1,10}[A-Za-z0-9]$/.test(v)||!/[0-9]/.test(v))return 'postcode';
  }
 }
 return '';
}

async function gd8tRegister(store:FirebaseService,uid:string){
 const db=store.db;
 const threadId=avatarHash('sha256').update('gd-support/'+uid).digest('hex');
 const read=async(path:string)=>(await db.ref(path).once('value')).val();
 const [profiles,ownerUid,registered,thread]=await Promise.all([
  read('backendusers'),read('owners/'+uid+'/uid'),read('owners/'+uid+'/gd8RegisteredAt'),read('messageThreads/'+threadId)
 ]);
 const profile=profiles?.[uid];
 if(!profile||profile.userId!==uid||accountRole(profile.role)!=='assetOwner'||(ownerUid&&ownerUid!==uid))
  throw fail(409,'profile_changed_reload_required');
 if(registered)return;
 if(thread&&(thread.kind!=='gd_support'||thread.ownerId!==uid||thread.recipientId!==uid||thread.audience!=='management'||thread.assetId!==uid))
  throw fail(409,'site_thread_conflict');
 const at=Date.now();
 const root:any={backendusers:profiles,owners:{[uid]:{uid}}};
 gd8OwnerNotice(root,uid,profile,at);
 const base='owners/'+uid+'/';
 const patch:Record<string,any>={[base+'uid']:uid,[base+'gd8RegisteredAt']:at,
  ['messageMessages/'+threadId+'/gd-owner-registration']:root.messageMessages[threadId]['gd-owner-registration']};
 if(!ownerUid)patch[base+'status']='active';
 for(const [k,v] of Object.entries(root.messageThreads[threadId]))
  if(!thread||['lastMessageId','lastSenderId','updatedAt','preview','previewDeleted'].includes(k))
   patch['messageThreads/'+threadId+'/'+k]=v;
 for(const branch of ['messageSignals','notificationEvents','notificationQueue','notificationPushQueue'])
  for(const [key,v] of Object.entries(root[branch]||{}))patch[branch+'/'+key]=v;
 if(!await read(base+'gd8RegisteredAt'))await db.ref().update(patch);
}
function gd8OwnerNotice(root:any,uid:string,p:any,at:number){
 const owner=root.owners[uid];
 if(owner.gd8RegisteredAt)return;
 owner.gd8RegisteredAt=at;
 const threadId=avatarHash('sha256').update('gd-support/'+uid).digest('hex');
 const label=String([p.firstname||p.firstName,p.lastname||p.lastName].filter(Boolean).join(' ')||p.displayName||'Propriétaire').slice(0,120);
 const text='Nouveau compte propriétaire · '+label;
 root.messageThreads??={};root.messageMessages??={};root.messageSignals??={};
 const thread=root.messageThreads[threadId]??={kind:'gd_support',audience:'management',type:'support',assetId:uid,ownerId:uid,recipientId:uid,recipientName:label,recipientGroup:'owners',title:label,assetName:'GoDirect',createdAt:at};
 const messages=root.messageMessages[threadId]??={};
 const key='gd-owner-registration';
 messages[key]={senderId:uid,senderName:'GoDirect',text,createdAt:at,system:true};
 Object.assign(thread,{updatedAt:at,lastSenderId:uid,lastMessageId:key,preview:text.slice(0,120),previewDeleted:false});
 for(const id of Object.keys(root.backendusers||{})){
   const admin=root.backendusers[id];
   if(admin&&platformAdministrator({},admin))root.messageSignals[id]={at,nonce:avatarId()};
 }
 queueNotification(root,{kind:'owner.registered',type:'owner',assetId:uid,ownerId:uid,actorId:uid,key:uid});
}

function gd8tWants(a:any){
 return a.gd8tIntent===true||(a.gd8tIntent==null&&a.published===true);
}
function gd8tApprove(a:any,body:any,evidence:any,target:any,root:any,now:string){
 if(body.decision!=='approved')return false;
 const wanted=gd8tWants(a);
 const hold=wanted&&(!evidence||target?.ownerId!==a.ownerId||!Object.values(gdPublishChecks(
  evidence,root.backendusers?.[a.ownerId],ownerIdentityRecord(root,a.ownerId),gdIdGate(root,a.ownerId)
 )).every(Boolean));
 // Publication intent is independent of document validity and administrative suspensions.
 // listingPublicationIssue still checks those gates on every visibility check.
 a.published=wanted&&!hold;
 if(wanted)a.ownerIdentityRequired=true;
 a.gd8tHold=hold;
 a.updatedAt=now;
 return hold;
}
function gd8nListing(root:any,type:string,id:string,a:any,actor:string,old:any,r:any,key:string){
 if(old?.revision===r.revision&&old?.status===r.status&&old?.reason===r.reason&&!!old?.publish===r.publish&&!!old?.gd8IdentityHold===r.gd8IdentityHold)return;
 const text=(r.status==='approved'?'Annonce validée':'Annonce refusée')+' · '+String(a.name||id).slice(0,120)+
  (r.status==='rejected'?'\nMotif : '+r.reason+'\nModifiez votre annonce puis soumettez-la de nouveau.':
   r.gd8IdentityHold?'\nLe contenu est validé. Vérifiez votre compte avant de demander la publication.':'\nLe texte et les photos ont été approuvés. Consultez le statut de publication dans Mes biens.');
 gd8nReviewMessage(root,type,id,actor,text,key);
}
