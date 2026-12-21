import type {FirebaseService} from './firebase.service.js';
import {gdAccountAccess} from './admin-operations.js';
import {randomUUID} from 'node:crypto';

// messageOperations is private, checked by verifyMessagingRules before messaging starts.
const journal='messageOperations/_gd6h';
const invalid=(status:number)=>Object.assign(Error('contact_review_failed'),{status});
const validId=(id:unknown):id is string=>typeof id==='string' && /^[-_a-zA-Z0-9]{20}$/.test(id);
export function gdSignal6h(uid:string,source:string,asset:string,text:string,split=false){
 const s=text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
 const indicators=[
   [/whats[ .-]*app|telegram|insta|snapchat|facebook|messenger|wechat|tiktok|viber|facetime/,'Réseau social'],
   [/@|arobase|gmail|hotmail|yahoo|outlook/,'Adresse possible'],
   [/www|https?:|\.com|\.fr/,'Lien possible'],
   [/\b(appelle|appeler|telephone|tel|call|sms)\b/,'Contact téléphonique'],
   [/\b(sans frais|hors plateforme|en direct|eviter les frais|off platform|avoid fees)\b/,'Mention de paiement direct ou de frais'],
   [/\b(cash|especes)\b/,'Mention d’espèces'],
   [/\b(ne pas|jamais|never|refuse)\b/,'Négation possible']
 ] as const;
 const hints=indicators.filter(([re])=>re.test(s)).map(([,label])=>label);
 return {uid,source,asset:String(asset||'').slice(0,128),signal:split?'Numéro possible en plusieurs messages':hints.join(' · ')||'Coordonnées possibles',state:'pending'};
}
export async function gdLogSignal(store:FirebaseService,signal:any){
 // No message body, contact, offer or recipient is copied to the journal.
 try{
  const log=store.db.ref(journal);
  await log.push().set({...signal,at:Date.now()});
 }catch{console.error('[GoDirect 6h] contact audit write failed');}
}
export async function gdContactReview(store:FirebaseService,user:any,p:any){
 const ref=store.db.ref(journal);
 if(p.action==='gdSignals'){
  if(p.before!=null&&!validId(p.before))throw invalid(400);
  const query=ref.orderByKey();
  const snap=await (p.before?query.endBefore(p.before):query).limitToLast(51).once('value');
  const rows:any[]=[];
  snap.forEach(child=>{rows.push({...child.val(),id:child.key});});
  return {rows:rows.reverse().slice(0,50),more:rows.length>50};
 }
 const note=typeof p.note==='string'?p.note.trim():'';
 if(p.action!=='gdResolve'||!validId(p.id)||!['dismiss','ban'].includes(p.decision)||!note||note.length>500||
    typeof p.uid!=='string'||user.uid===p.uid||typeof p.version!=='string'||(p.decision==='ban'&&p.confirmed!==true))throw invalid(400);
 const one=ref.child(p.id),token=randomUUID(),at=Date.now();
 await one.once('value');
 const taken=await one.transaction((row:any)=>{
   if(!row||row.uid!==p.uid||!(row.state==='pending'||(row.state==='processing'&&row.attemptAt<at-300000)))return;
   return {...row,token,attemptAt:at,by:user.uid,note,state:p.decision==='ban'?'processing':'dismissed',
     ...(p.decision==='dismiss'?{decidedAt:at}:{})};
 },undefined,false);
 if(!taken.committed)throw invalid(409);
 if(p.decision==='dismiss')return {ok:true};
 const uid=taken.snapshot.val().uid;
 const finish=async(state:string)=>{
   const saved=await one.transaction((row:any)=>row?.token===token&&row.state==='processing'?
    {...row,state,decidedAt:Date.now()}:undefined,undefined,false);
   if(!saved.committed)throw invalid(409);
 };
 try{
   await gdAccountAccess(store,user,{uid,blocked:true,version:p.version,note:'GoDirect 6h / '+p.id+' — '+note});
 }catch(e){await finish('pending');throw e;}
 await finish('banned');
 return {ok:true};
}
