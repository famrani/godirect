import {randomUUID} from 'node:crypto';
import {ASSET_TYPES} from './asset-paths.service.js';
import {ownerSitePrefix,prefixTaken,renameOwnerSite} from './asset-prefix.js';
import {platformManagement} from './asset-delegation.js';
import {messageContext,threadKey,messageParticipants} from './messaging-policy.js';
import {queueNotification} from './email-notifications.js';
import type {FirebaseService} from './firebase.service.js';

const labels={home:'Accueil et couverture',contact:'Coordonnées publiques',prefix:'Adresse du site'};
type Part=keyof typeof labels;
const fail=(status:number,code:string)=>Object.assign(Error(code),{status});
function anchor(root:any,uid:string){
 for(const type of ASSET_TYPES)for(const [assetId,a] of Object.entries<any>(root.assets?.[type]||{}))
  if(a?.ownerId===uid&&!a.deletedAt)return {type,assetId};
 return null;
}
export function reviewMessage(root:any,type:string,assetId:string,actor:string,text:string,key:string){
 const t=messageContext(root,{kind:'subscription',type,assetId,audience:'management'});
 if(!t)return;
 const id=threadKey(t);
 root.messageThreads??={};root.messageMessages??={};root.messageMessages[id]??={};
 if(root.messageMessages[id][key])return;
 const now=Date.now(),thread=root.messageThreads[id]??={...t,createdAt:now};
 const senderName=actor===t.ownerId?String(root.backendusers?.[actor]?.displayName||'Propriétaire'):'GoDirect';
 root.messageMessages[id][key]={senderId:actor,senderName,text,createdAt:now};
 Object.assign(thread,{updatedAt:now,lastSenderId:actor,lastMessageId:key,preview:text.slice(0,120),previewDeleted:false});
 root.messageSignals??={};
 for(const uid of messageParticipants(root,thread))root.messageSignals[uid]={at:now,nonce:randomUUID()};
 return id;
}
export function siteEditor(root:any,uid:string){
 const record=root.owners?.[uid]||{},reviews=root.siteModeration?.[uid]||{};
 const draft=(part:Part,live:any)=>['pending','rejected'].includes(reviews[part]?.status)?reviews[part].value:live;
 return {home:draft('home',record.siteHome||{}),contact:draft('contact',record.publicContact||{}),
  moderation:Object.fromEntries(Object.keys(labels).map(k=>[k,{status:reviews[k]?.status||'',reason:reviews[k]?.reason||'',proposed:k==='prefix'?draft('prefix',''):''}]))};
}
export function siteQueue(records:any,owners:any,profiles:any){
 const pending:any[]=[];
 for(const [ownerId,items] of Object.entries<any>(records||{}))for(const part of Object.keys(labels) as Part[]){
  const r=items?.[part];
  if(r?.status==='pending')pending.push({ownerId,part,section:labels[part],revision:r.revision,at:r.at,value:r.value,
    name:profiles?.[ownerId]?.displayName||profiles?.[ownerId]?.email||ownerId,site:owners?.[ownerId]?.sitePrefix||r.site||''});
 }
 return pending.sort((a,b)=>a.at-b.at);
}
export function stageSite(root:any,ownerId:string,part:Part,input:any,revision:string,key:string){
 const a=anchor(root,ownerId),p=root.backendusers?.[ownerId];
 if(!a && !(p?.roles?.assetOwner||p?.role==='assetOwner'||root.owners?.[ownerId]?.status==='active'))throw fail(403,'owner_required');
 const site=ownerSitePrefix(root,ownerId);
 if(part==='prefix'){
  if(!a)throw fail(409,'site_prefix_requires_asset');
  if(input!==site&&prefixTaken(root,input))throw fail(409,'asset_prefix_unavailable');
 }
 root.siteModeration??={};
 const records=root.siteModeration[ownerId]??={},old=records[part];
 const live=root.owners?.[ownerId]?.siteHome;
 const value=part==='home'?{title:input.title,intro:input.intro,coverImage:input.coverImage??old?.value?.coverImage??live?.coverImage??''}:input;
 if(old?.status==='pending'&&(typeof value==='string'?old.value===value:
   Object.keys(value).every(k=>old.value?.[k]===value[k])))return;
 const r={status:'pending',revision,at:Date.now(),site,value};
 records[part]=r;
 const text='Vitrine à modérer · '+(site?site+'.godirect.fr':'GoDirect')+' · '+labels[part]+'. Ouvrez les demandes de modération dans l’administration GoDirect.';
 const threadId=a?reviewMessage(root,a.type,a.assetId,ownerId,text,key):undefined;
 queueNotification(root,{kind:'site.pending',key:revision,type:'site',assetId:revision,ownerId,actorId:ownerId,threadId});
}
export async function submitSite(store:FirebaseService,uid:string,part:Part,input:any){
 const revision=randomUUID(),key=store.db.ref('messageMessages').push().key!;
 const ref=store.db.ref();await ref.once('value');
 const result=await ref.transaction((root:any)=>{
  if(root===null)return null;
  stageSite(root,uid,part,input,revision,key);
  return root;
 },undefined,false);
 if(!result.committed||!result.snapshot.val()?.siteModeration?.[uid]?.[part])throw fail(409,'site_review_failed');
 return {ok:true,status:'pending',prefix:ownerSitePrefix(result.snapshot.val(),uid)};
}
export function decideSite(root:any,user:any,body:any,key:string){
 if(!platformManagement(root,user.uid,user))throw fail(403,'platform_admin_required');
 const {ownerId,part,decision,revision}=body||{},reason=String(body?.reason||'').trim();
 if(typeof ownerId!=='string'||!/^[-\w]{1,128}$/.test(ownerId)||typeof part!=='string'||!Object.prototype.hasOwnProperty.call(labels,part)||
    !['approved','rejected'].includes(decision)||reason.length>1000||(decision==='rejected'&&!reason))throw fail(400,'invalid_site_decision');
 if(user.uid===ownerId)throw fail(403,'self_review_forbidden');
 const r=root.siteModeration?.[ownerId]?.[part];
 if(!r||r.status!=='pending'||!revision||r.revision!==revision)throw fail(409,'site_revision_changed');
 if(decision==='approved'){
  root.owners??={};const owner=root.owners[ownerId]??={uid:ownerId};
  if(part==='prefix'){
   if(renameOwnerSite(root,ownerId,r.value)!=='ok')throw fail(409,'asset_prefix_unavailable');
  }else owner[part==='home'?'siteHome':'publicContact']=r.value;
  delete r.value;
 }
 Object.assign(r,{status:decision,reviewedAt:Date.now(),reviewedBy:user.uid,reason});
 root.siteModerationHistory??={};
 root.siteModerationHistory[revision]={ownerId,part,decision,reason,at:r.at,reviewedAt:r.reviewedAt,reviewedBy:user.uid};
 const a=anchor(root,ownerId);
 if(a)reviewMessage(root,a.type,a.assetId,user.uid,labels[part as Part]+(decision==='approved'?' · Modification approuvée et publiée.':' · Modification refusée. '+reason),key);
}
export async function reviewSite(store:FirebaseService,user:any,body:any){
 const key=store.db.ref('messageMessages').push().key!;
 const ref=store.db.ref();await ref.once('value');
 const result=await ref.transaction((root:any)=>{
  if(root===null)return null;
  decideSite(root,user,body,key);return root;
 },undefined,false);
 if(!result.committed||!result.snapshot.val())throw fail(409,'site_revision_changed');
 return {ok:true};
}
