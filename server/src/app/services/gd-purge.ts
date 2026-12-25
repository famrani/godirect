import {randomUUID,createHash} from 'node:crypto';
import {Storage} from '@google-cloud/storage';
import {storageNamespace} from './storage-namespace.js';
import {platformManagement} from './asset-delegation.js';
import type {FirebaseService} from './firebase.service.js';
import {itemPlan,directories,planPurge,purgeRows,safeKey,protectedUser,rejectPurge as fail,fingerprint} from './gd-purge-plan.js';

const previews=new Map<string,{actor:string;uid:string;until:number;force:boolean;version:string}>();
const jobs='gdPurge11q';
const storeBucket=()=>process.env.GCS_BUCKET||process.env.GCS_MEDIA_BUCKET||'';
function bucket(){
 return new Storage({keyFilename:process.env.GCS_SERVICE_ACCOUNT||process.env.FIREBASE_SERVICE_ACCOUNT}).bucket(storeBucket());
}
function prefixes(uid:string,assets:{id:string;t:string}[],mode:string){
 const key=createHash('sha256').update(uid).digest('hex');
 return [...(uid?[mode+'/users/'+key+'/']:[]),...assets.map(({id,t})=>{
  if(!safeKey(id)||!Object.prototype.hasOwnProperty.call(directories,t))throw fail(409,'invalid_purge_scope');
  return mode+'/assets/'+directories[t]+'/'+id+'/';
 })];
}
async function inventory(uid:string,assets:any[],mode:string){
 if(storageNamespace()!==mode||!storeBucket())return null;
 const b=bucket(),files:{name:string;generation:string}[]=[];
 for(const prefix of prefixes(uid,assets,mode)){
  const [list]=await b.getFiles({prefix});
  for(const item of list){
   const generation=String(item.metadata.generation||'');
   if(!/^\d+$/.test(generation)||!item.name.startsWith(prefix))throw fail(409,'invalid_storage_scope');
   files.push({name:item.name,generation});
  }
 }
 return files.sort((a,b)=>a.name.localeCompare(b.name));
}
async function target(store:FirebaseService,uid:string){
 const a=await store.auth.getUser(uid).catch((e:any)=>{if(e.code==='auth/user-not-found')return null;throw e;});
 if(a&&protectedUser(a.customClaims))throw fail(403,'protected_account');
 return a;
}
async function finish(store:FirebaseService,actor:string,uid:string,mode:string){
 const ref=store.db.ref(jobs+'/'+uid);
 const job=(await ref.once('value')).val();
 if(!job||!safeKey(job.key)||job.mode!==mode||job.bucket!==storeBucket()||storageNamespace()!==mode||uid===actor)throw fail(409,'purge_changed');
 const audit=(await store.db.ref('managementAudit/'+job.key).once('value')).val();
 if(audit?.action!=='purge'||audit.subject!==fingerprint(uid)||audit.mode!==mode||audit.finishedAt||
    (await store.db.ref('gdAccessBlocks/'+uid+'/version').once('value')).val()!==job.key)throw fail(409,'purge_changed');
 const existing=(await store.db.ref('backendusers/'+uid).once('value')).val()||
   (await store.db.ref('owners/'+uid).once('value')).val();
 for(const asset of job.assets||[]){
  if(!safeKey(asset.id)||!Object.prototype.hasOwnProperty.call(directories,asset.t)||
    (await store.db.ref('assets/'+asset.t+'/'+asset.id).once('value')).exists())throw fail(409,'purge_changed');
 }
 if(existing)throw fail(409,'purge_changed');
 const a=await target(store,uid);
 if(a){
  if(!job.creation||a.metadata.creationTime!==job.creation)throw fail(409,'purge_changed');
  await store.auth.deleteUser(uid);
 }
 const allowed=prefixes(uid,job.assets||[],mode);
 const b=bucket();
 for(const file of job.files||[]){
  if(!allowed.some(p=>file.name.startsWith(p))||!/^\d+$/.test(file.generation))throw fail(409,'purge_changed');
  const options={ifGenerationMatch:file.generation,ignoreNotFound:true};
  await b.file(file.name).delete(options);
 }
 await store.db.ref().update({[jobs+'/'+uid]:null,['managementAudit/'+job.key+'/finishedAt']:Date.now()});
 return {ok:true};
}
export async function gdPurge(store:FirebaseService,admin:any,p:any){
 if(['itemList','itemPreview','itemConfirm','itemRetry'].includes(p.action))return gdItem(store,admin.uid,p);
 const uid=p.uid,actor=admin.uid,mode=process.env.STRIPE_OWNER_MODE||'';
 if(!safeKey(uid)||!safeKey(actor)||uid===actor||!['test','live'].includes(mode))throw fail(403,'protected_account');
 const server=store.db.ref();
 const actorProfile=(await store.db.ref('backendusers/'+actor).once('value')).val();
 const actorAuth=await store.auth.getUser(actor);
 if(actorAuth.disabled||!platformManagement({backendusers:{[actor]:actorProfile}},actor,{...actorAuth.customClaims,uid:actor}))throw fail(403,'platform_admin_required');
 if(p.action==='purgeRetry')return finish(store,actor,uid,mode);
 const now=Date.now();
 for(const [k,v] of previews)if(v.until<=now)previews.delete(k);
 const force=p.force===true;
 if(force&&mode!=='live')throw fail(403,'invalid_mode');
 const execute=p.action==='purgeConfirm';
 const ticket=previews.get(p.token);
 const phrase=(force?'FORCER LIVE ':'SUPPRIMER '+mode.toUpperCase()+' ')+uid.slice(-6);
 if(execute){
  if(!ticket||ticket.force!==force||(force&&p.testData!==true)||ticket.uid!==uid||ticket.actor!==actor||p.phrase!==phrase)throw fail(409,'purge_changed');
  previews.delete(p.token);
 }
 const auth=await target(store,uid);
 const root=(await server.once('value')).val();
 if(root?.[jobs]?.[uid])throw fail(409,'purge_pending');
 const plan=planPurge(root,uid,actor,mode,force);
 let files:Awaited<ReturnType<typeof inventory>>=null;
 try{files=await inventory(uid,plan.assets,mode);}catch{plan.blocks.push('Inventaire des fichiers inaccessible. Vérifier les droits du stockage.');}
 if(!files&&!plan.blocks.length)plan.blocks.push('Stockage non isolé. Vérifier GCS_STORAGE_NAMESPACE et le bucket.');
 const version=fingerprint([plan.rev,files,storeBucket(),auth?.metadata.creationTime,auth?.email,auth?.disabled]);
 if(!execute){
  if(previews.size>=500)throw fail(429,'purge_busy');
  const token=randomUUID();
  if(!plan.blocks.length)previews.set(token,{actor,uid,force,until:Date.now()+300000,version});
  return {uid,mode,force,warnings:plan.warnings,phrase,token,issues:plan.issues,blocks:plan.blocks,auth:!!auth,counts:{...plan.counts,files:files?.length||0}};
 }
 if(!files||plan.blocks.length||!ticket||ticket.until<=Date.now()||ticket.version!==version)throw fail(409,'purge_changed');
 const key=randomUUID();
 const ref=store.gd9Root('purge11q');
 await ref.once('value');
 const result=await ref.transaction((r:any)=>{
  if(r===null)return null;
  if(r[jobs]?.[uid]||!platformManagement(r,actor,{...actorAuth.customClaims,uid:actor})||
    protectedUser(r.backendusers?.[uid])||(!r.backendusers?.[uid]&&!r.owners?.[uid]))return;
  const fresh=planPurge(r,uid,actor,mode,force);
  if(fresh.blocks.length||fresh.rev!==plan.rev)return;
  purgeRows(r,fresh.paths);
  (r.gdAccessBlocks??={})[uid]={blocked:true,reason:'Compte supprimé',at:now,by:actor,version:key};
  (r[jobs]??={})[uid]={key,mode,bucket:storeBucket(),assets:plan.assets,files,creation:auth?.metadata.creationTime||'',at:now};
  (r.managementAudit??={})[key]={action:'purge',by:actor,at:now,subject:fingerprint(uid),mode,force,counts:plan.counts};
  return r;
 },undefined,false);
 if(!result.committed||result.snapshot.child(jobs+'/'+uid+'/key').val()!==key)throw fail(409,'purge_changed');
 try{return await finish(store,actor,uid,mode);}catch{return {pending:true};}
}

const itemTokens=new Map<string,{hash:string;until:number}>();
async function gdItem(store:FirebaseService,actor:string,p:any){
 const mode=process.env.STRIPE_OWNER_MODE||'';
 if(!safeKey(actor)||!['test','live'].includes(mode))throw fail(403,'invalid_actor');
 const auth=await store.auth.getUser(actor);
 const allowed=(r:any)=>!auth.disabled&&platformManagement(r,actor,{...auth.customClaims,uid:actor});
 const ref=store.gd9Root('item11t');
 // Keep the complete snapshot cached from the read through the conditional write.
 const pin=()=>{};
 const confirming=p.action==='itemConfirm';
 if(confirming)ref.on('value',pin);
 try{
 const root=(await ref.once('value')).val();
 if(!root||!allowed(root))throw fail(403,'platform_admin_required');
 const jobPath='gdItemFiles11t';
 async function finishFiles(k:string,j:any){
  if(!safeKey(k)||!j||j.mode!==mode||j.bucket!==storeBucket()||storageNamespace()!==mode||!j.files?.length)throw fail(409,'invalid_job');
  const scope=prefixes('',[j.asset],mode)[0];
  const b=bucket();
  for(const file of j.files){
   if(!file.name.startsWith(scope)||!/^\d+$/.test(file.generation))throw fail(409,'invalid_file');
   const options={ifGenerationMatch:file.generation,ignoreNotFound:true};
   await b.file(file.name).delete(options);
  }
  await store.db.ref().update({[jobPath+'/'+k]:null,['managementAudit/'+k+'/finishedAt']:Date.now()});
  return {ok:true};
 }
 if(p.action==='itemList'){
  const name=(u:string)=>root.backendusers?.[u]?.displayName||u||'';
  return {pending:Object.keys(root[jobPath]||{}),threads:Object.entries<any>(root.messageThreads||{}).filter(([id])=>!id.startsWith('_')).map(([id,t])=>({
   id,title:[t.title||t.kind,name(t.ownerId),name(t.customerId||t.recipientId),t.bookingId||t.linkedBookingId].filter(Boolean).join(' · '),at:Number(t.updatedAt||t.createdAt)||0
  })).sort((a,b)=>b.at-a.at)};
 }
 if(p.action==='itemRetry'){
  if(!safeKey(p.job)||root.managementAudit?.[p.job]?.action!=='itemDelete')throw fail(409,'invalid_job');
  return finishFiles(p.job,root[jobPath]?.[p.job]);
 }
 const q={kind:p.kind,id:p.id,type:p.type||'',key:p.key||''};
 if(typeof q.type!=='string'||typeof q.key!=='string')throw fail(409,'invalid_scope');
 const plan=itemPlan(root,q);
 const asset={id:q.id,t:q.type};
 const files=q.kind==='asset'?await inventory('',[asset],mode):[];
 if(!files)throw fail(409,'storage_unavailable');
 const hash=fingerprint([actor,mode,plan.rev,files,storeBucket()]);
 const now=Date.now();
 for(const [k,t] of itemTokens)if(t.until<=now)itemTokens.delete(k);
 const phrase='SUPPRIMER '+mode.toUpperCase()+' '+(q.key||q.id).slice(-6);
 if(p.action==='itemPreview'){
  if(itemTokens.size>=500)throw fail(429,'busy');
  const token=randomUUID();
  itemTokens.set(token,{hash,until:now+300000});
  return {token,mode,phrase,counts:{...plan.counts,files:files.length},reassigned:Object.keys(plan.moves).length};
 }
 const token=itemTokens.get(p.token);
 if(!token||token.until<=now)throw fail(409,'item_preview_expired');
 if(token.hash!==hash)throw fail(409,'item_preview_changed');
 if(p.phrase!==phrase||p.accept!==true)throw fail(409,'item_confirmation_invalid');
 itemTokens.delete(p.token);
 const k=randomUUID(),job={asset,files,mode,bucket:storeBucket()};
 let conflict='item_transaction_aborted';
 const tx=await ref.transaction((r:any)=>{
  if(!r){conflict='item_cache_empty';return}
  if(!allowed(r)){conflict='item_admin_changed';return}
  const fresh=itemPlan(r,q);
  if(fresh.rev!==plan.rev){conflict='item_concurrent_change';return}
  purgeRows(r,fresh.paths);
  for(const [alias,v] of Object.entries(fresh.moves))r.assetPrefixes[alias]=v;
  (r.managementAudit??={})[k]={action:'itemDelete',kind:q.kind,subject:fingerprint(q),by:actor,at:now,mode,counts:plan.counts};
  if(files.length)(r[jobPath]??={})[k]=job;
  return r;
 },undefined,false);
 if(!tx.committed)throw fail(409,conflict);
 if(files.length)try{return await finishFiles(k,job)}catch{return {pending:true}}
 return {ok:true};
 }finally{
  if(confirming)ref.off('value',pin);
 }
}
