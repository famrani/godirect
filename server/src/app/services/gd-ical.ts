import {clickCsv,clickSummary,type ClickData} from './gd-clickboat.js';
import {createCipheriv,createDecipheriv,randomBytes,createHash,createHmac} from 'node:crypto';
import {get} from 'node:https';
import type {Request,Response} from 'express';
import type {FirebaseService} from './firebase.service.js';
import {matchesSite} from './portal-sites.js';
import {legacySearchInterval} from './asset-search.service.js';
import {updateExisting} from './existing-transaction.js';
import {dayKey,icalOverlap} from './calendar-rates.js';

type Span={startAt:string,endAt:string,nights?:boolean};
const ICAL_DAY=86400000;
const compact=(v:string)=>v.replace(/[-:]/g,'').replace('.000Z','Z');
const iso=(t:number)=>new Date(t).toISOString();
const paris=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Paris',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
function invalid():never{throw Error('invalid_calendar');}
function stamp(line:string){
 const m=/^([^:]+):(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)(\d\d)(Z)?)?$/.exec(line);
 if(!m)return invalid();
 const zone=/;TZID=([^;]+)/i.exec(m[1])?.[1]?.replace(/"/g,'');
 if(zone&&!['Europe/Paris','UTC','Etc/UTC','GMT'].includes(zone))invalid();
 const key=m[2]+'-'+m[3]+'-'+m[4],wall=key+'T'+(m[5]|| '00')+':'+(m[6]||'00')+':'+(m[7]||'00');
 const utc=Date.parse(wall+'Z');
 if(!Number.isFinite(utc)||!iso(utc).startsWith(wall))invalid();
 if(m[8]||zone&&zone!=='Europe/Paris')return utc;
 let t=utc;
 for(let i=0;i<3;i++){
   const local=paris.format(t).replace(' ','T');
   if(local===wall)return t;
   t+=utc-Date.parse(local+'Z');
 }
 return invalid();
}
export function readIcs(raw:string,house:boolean,reserved?:Set<string>):Span[]{
 const lines=raw.trim().replace(/\r?\n[ \t]/g,'').split(/\r?\n/);
 if(lines.shift()!=='BEGIN:VCALENDAR'||lines.pop()!=='END:VCALENDAR'||!lines.includes('VERSION:2.0'))invalid();
 const stack:string[]=[],out=new Map<string,Span>();
 let fields=new Map<string,string>(),count=0;
 for(const l of lines){
   if(!l)continue;
   if(!l.includes(':')||l.length>65536)invalid();
   if(l.startsWith('BEGIN:')){
     const part=l.slice(6);
     if(!stack.length&&!['VEVENT','VTIMEZONE'].includes(part))invalid();
     if(part==='VEVENT'){if(stack.length||++count>4000)invalid();fields=new Map();}
     stack.push(part);continue;
   }
   if(l.startsWith('END:')){
     if(stack.pop()!==l.slice(4))invalid();
     if(l!=='END:VEVENT')continue;
     if(['STATUS:CANCELLED','TRANSP:TRANSPARENT'].some(s=>fields.get(s.split(':')[0])?.toUpperCase()===s))continue;
     const start=fields.get('DTSTART')||'',end=fields.get('DTEND');
     const a=stamp(start);
     const z=end?stamp(end):/:\d{8}$/.test(start)?stamp('DTEND:'+compact(iso(Date.parse(dayKey(a))+ICAL_DAY).slice(0,10))):invalid();
     if(z<=a||!!end&&/:\d{8}$/.test(start)!==/:\d{8}$/.test(end))invalid();
     // Retain only the period of a recognised stay, never the description or guest data.
     if(house&&reserved&&/^SUMMARY(?:;[^:]*)?:\s*(?:(?:Airbnb\s*[-:]\s*)?(?:Reserved|Booked|Réservé(?:e)?|Réservation(?: confirmée)?))\s*$/iu.test(fields.get('SUMMARY')||'')){
       reserved.add(iso(a)+'/'+iso(z));
     }
     if(house||z>Date.now()-30*ICAL_DAY)out.set(a+'-'+z,{startAt:iso(a),endAt:iso(z),...(house&&/:\d{8}$/.test(start)?{nights:true}:{})});
   }else if(stack.length===1&&stack[0]==='VEVENT'){
     const key=l.split(/[;:]/,1)[0].toUpperCase();
     if(['RRULE','RDATE','EXDATE','RECURRENCE-ID','DURATION'].includes(key))invalid();
     if(key==='SUMMARY'){fields.set(key,fields.has(key)?'':l);continue;}
     if(['DTSTART','DTEND','STATUS','TRANSP'].includes(key)){
       if(fields.has(key))invalid();fields.set(key,l);
     }
   }else if(!stack.length&&(/^(METHOD:CANCEL|DTSTART|DTEND)/i.test(l)))invalid();
 }
 if(stack.length)invalid();
 return [...out.values()].sort((a,b)=>a.startAt.localeCompare(b.startAt));
}
function active(b:any){return b&&!['cancelled','canceled','refused','rejected','declined','expired'].includes(String(b.status).toLowerCase())&&Date.parse(b.endAt)>Date.parse(b.startAt);}
export function buildIcs(rows:any[],asset:any,house:boolean,scope:string){
 const now=compact(iso(Math.floor(Date.now()/1000)*1000));
 const lines=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//GoDirect//Availability//FR','CALSCALE:GREGORIAN'];
 const seen=new Set<string>();
 function add(a:string,z:string,dates:boolean){
   const key=a+'/'+z;
   if(seen.has(key))return;seen.add(key);
   const prefix=dates?';VALUE=DATE:':':';
   lines.push('BEGIN:VEVENT','UID:'+createHash('sha256').update(scope+'/'+key).digest('hex').slice(0,40)+'@godirect.fr',
     'DTSTAMP:'+now,'DTSTART'+prefix+compact(a),'DTEND'+prefix+compact(z),'SUMMARY:Unavailable','TRANSP:OPAQUE','END:VEVENT');
 }
 for(const b of rows.filter(active)){
   const a=Date.parse(b.startAt),z=Date.parse(b.endAt);
   if(z<Date.now()-30*ICAL_DAY)continue;
   if(house){const first=dayKey(a),last=dayKey(z);add(first,last>first?last:iso(Date.parse(first)+ICAL_DAY).slice(0,10),true);}
   else add(iso(Math.floor(a/1000)*1000),iso(Math.ceil(z/1000)*1000),false);
 }
 for(const [k,v] of Object.entries<any>(asset.calendarDays||{}))if(v?.blocked&&/^\d{4}-\d\d-\d\d$/.test(k))add(k,iso(Date.parse(k)+ICAL_DAY).slice(0,10),true);
 return [...lines,'END:VCALENDAR',''].join('\r\n');
}
export function checkedUrl(raw:string,house:boolean){
 if(!raw||raw.length>2048)invalid();
 const u=new URL(raw);
 const roots=house?['airbnb.com','airbnb.fr']:['clickandboat.com'];
 if(u.protocol!=='https:'||u.port||u.username||u.password||u.hash||
   !roots.some(h=>[h,'www.'+h,'api.'+h,'calendar.'+h,'ical.'+h].includes(u.hostname))||
   !/ical|calendar|\.ics/i.test(u.pathname))invalid();
 return u;
}
function download(u:URL):Promise<string>{
 return new Promise((resolve,reject)=>{
  const fail=()=>reject(Error('download_failed'));
  const r=get(u,{headers:{Accept:'text/calendar, text/plain','Accept-Encoding':'identity'}},s=>{
    s.on('error',fail);s.on('aborted',fail);
    if(s.statusCode!==200){s.destroy();fail();return;}
    const chunks:Buffer[]=[];let n=0;
    s.on('data',(b:Buffer)=>{n+=b.length;if(n>2097152){s.destroy();fail();}else chunks.push(b);});
    s.on('end',()=>s.complete&&n<=2097152?resolve(Buffer.concat(chunks).toString('utf8')):fail());
  });
  const timer=setTimeout(()=>{r.destroy();fail();},10000);
  r.on('close',()=>clearTimeout(timer));r.on('error',fail);
 });
}
const key=()=>{const v=process.env.GD_ICAL_KEY||'';return Buffer.from(/^[a-f0-9]{64}$/i.test(v)?v:'','hex');};
function seal(v:string,scope:string){
 const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key(),iv);
 cipher.setAAD(Buffer.from(scope));
 return Buffer.concat([iv,cipher.update(v,'utf8'),cipher.final(),cipher.getAuthTag()]).toString('base64');
}
function open(v:string,scope:string){
 const data=Buffer.from(v,'base64'),dec=createDecipheriv('aes-256-gcm',key(),data.subarray(0,12));
 dec.setAAD(Buffer.from(scope));dec.setAuthTag(data.subarray(-16));
 return Buffer.concat([dec.update(data.subarray(12,-16)),dec.final()]).toString('utf8');
}
function airbnbListing(raw:string):string{
 try{return new URL(raw).pathname.match(/\/ical\/(\d+)(?:\.ics)?\/?$/i)?.[1]||'';}catch{return '';}
}
const valid=(t:string,id:string)=>['property','boat'].includes(t)&&/^[-\w]{1,160}$/.test(id);
const running=new Set<string>();
// The public asset contains only busy periods and an opaque generation, never a feed URL.
async function gd9PollCommit(db:any,path:string,uid:string,a:any,old:any,c:any,spans:Span[],house:boolean){
 const config=db.ref('gdIcalV1/'+path);
 const signature=(rows:Span[]|undefined)=>JSON.stringify((rows||[]).map(r=>[r.startAt,r.endAt,!!r.nights]).sort((x,y)=>String(x[0]).localeCompare(String(y[0]))||String(x[1]).localeCompare(String(y[1]))));
 const changed=signature(a.gdIcalBusy)!==signature(spans);
 const same=(v:any)=>v&&v.owner===uid&&v.source===old.source&&(v.attempt||0)===(old.attempt||0);
 if(!same((await config.once('value')).val()))throw Error('busy');
 if(changed){
  const assetRef=db.ref('assets/'+path);
  const result=await updateExisting(assetRef,(v:any)=>{
   if(!v||v.ownerId!==uid||v.deletedAt||v.gd9IcalGeneration!==a.gd9IcalGeneration||
      signature(v.gdIcalBusy)!==signature(a.gdIcalBusy))return;
   const next={...v};
   if(spans.length)next.gdIcalBusy=spans;else delete next.gdIcalBusy;
   return next;
  });
  if(!result.committed)throw Error('busy');
 }
 // Never overwrite the private link or a newly rotated token on a refresh.
 const status=await updateExisting(config,(v:any)=>{
  if(!same(v))return;
  const next={...v,success:c.success,attempt:c.attempt};
  delete next.failed;
  if(house){if(c.reserved?.length)next.reserved=c.reserved;else delete next.reserved;}
  return next;
 });
 if(!status.committed)throw Error('busy');
}
function gd9Interrupted(e:any){return [e?.message,e?.code].some(v=>/^disconnect(ed)?$/i.test(String(v)));}

export class GdIcal {
 constructor(private store:FirebaseService){}
 private async read(path:string){return (await this.store.db.ref(path).once('value')).val();}
 private async local(t:string,id:string,uid:string){
   const rows=await this.read('bookings/'+t+'/'+id)||{};
   return this.localRows(t,id,uid,rows,t==='boat'?await this.read('bnBookings')||{}:{});
 }
 private localRows(t:string,id:string,uid:string,rows:any,legacy:any){
   const list=Object.values<any>(rows).filter(b=>b&&(!b.ownerId||b.ownerId===uid));
   if(t==='boat'){
    for(const [k,b] of Object.entries<any>(legacy))
     if(b&&String(b.assetId||b.boatId||'alegria')===id&&(!b.ownerId||b.ownerId===uid)&&(!b.assetType||b.assetType==='boat')&&!rows[k]&&!list.some(r=>r.legacyBookingId===k))list.push(legacySearchInterval(b));
   }
   return list.filter(active);
 }
 private async clickBoat(id:string,uid:string,body:any){
   const path='boat/'+id,scope='click/'+path+'/'+uid;
   const a=await this.read('assets/'+path);
   if(!a||a.deletedAt||a.ownerId!==uid)invalid();
   const old=await this.read('gdClickV1/'+id);
   if(old&&old.owner!==uid)invalid();
   const prior:ClickData=old?JSON.parse(open(old.payload,scope)):{listing:'',rows:[]};
   if(body.action==='csvStatus')return {...clickSummary(prior),version:createHmac('sha256',key()).update(JSON.stringify([scope,old?.payload||''])).digest('hex')};
   const removing=body.action==='csvRemove';
   const parsed=removing?null:clickCsv(body.csv,String(body.listing||''));
   if(parsed&&!parsed.listing)return {choices:parsed.choices};
   if(parsed&&prior.listing&&parsed.listing!==prior.listing)throw Error('wrong_listing');
   const map=new Map(prior.rows.map(r=>[r.ref,r] as const));
   let added=0,changed=0;
   if(removing){
    if(!map.delete(String(body.ref)))invalid();
   }else for(const r of parsed!.rows){
    const previous=map.get(r.ref);
    if(!previous)added++;
    else if(JSON.stringify(previous)!==JSON.stringify(r))changed++;
    map.set(r.ref,r);
   }
   if(map.size>3000)invalid();
   const next=clickSummary({listing:map.size?parsed?.listing||prior.listing:'',rows:Array.from(map.values())});
   const spans=next.rows.map(r=>({
    startAt:iso(stamp('D:'+r.first.replace(/-/g,''))),
    endAt:iso(stamp('D:'+iso(Date.parse(r.last)+ICAL_DAY).slice(0,10).replace(/-/g,'')))
   }));
   const conflicts=(local:any[])=>spans.flatMap((s,i)=>local.some(b=>icalOverlap(s,b.startAt,b.endAt))?[next.rows[i].ref]:[]);
   const hits=conflicts(await this.local('boat',id,uid));
   const sign=(payload:string)=>createHmac('sha256',key()).update(JSON.stringify([scope,payload])).digest('hex');
   const version=sign(old?.payload||'');
   if(removing&&body.version!==version)throw Error('preview_changed');
   const revision=sign(JSON.stringify([version,next,hits]));
   if(body.action==='csvPreview')return {...next,added,changed,hits,revision,title:parsed!.choices.find(c=>c.id===next.listing)?.title};
   if(!removing&&body.revision!==revision)throw Error('preview_changed');
   const payload=seal(JSON.stringify({listing:next.listing,rows:next.rows}),scope);
   const tx=await updateExisting((this.store.gd9Root?.('gd-ical.ts:215')??this.store.db.ref()),root=>{
    const asset=root.assets?.boat?.[id];
    if(!asset||asset.deletedAt||asset.ownerId!==uid||root.gdClickV1?.[id]?.payload!==old?.payload)return;
    const local=this.localRows('boat',id,uid,root.bookings?.boat?.[id]||{},root.bnBookings||{});
    if(JSON.stringify(conflicts(local))!==JSON.stringify(hits))return;
    root.gdClickV1??={};
    if(spans.length){
     root.gdClickV1[id]={owner:uid,payload};
     asset.gdClickBusy=spans;
    }else{delete root.gdClickV1[id];delete asset.gdClickBusy;}
    return root;
   });
   if(!tx.committed)throw Error('preview_changed');
   return {...next,version:sign(spans.length?payload:'')};
 }
 private token(path:string,c:any){
   return createHmac('sha256',key()).update(JSON.stringify([path,c.owner,c.version])).digest('hex');
 }
 feed=async(req:Request,res:Response)=>{
   const t=String(req.params.type),id=String(req.params.id),path=t+'/'+id;
   res.setHeader('Cache-Control','private, no-store');res.setHeader('X-Robots-Tag','noindex');
   if(!valid(t,id)||key().length!==32)return res.sendStatus(404);
   const c=await this.read('gdIcalV1/'+path);
   if(!c?.version||req.params.secret!==this.token(path,c)+'.ics')return res.sendStatus(404);
   const a=await this.read('assets/'+path);
   if(!a||a.deletedAt||a.ownerId!==c.owner)return res.sendStatus(404);
   return res.type('text/calendar').send(buildIcs(await this.local(t,id,c.owner),a,t==='property',path));
 };
 private async run(t:string,id:string,uid:string,action:string,url='',expected=''){
   const path=t+'/'+id,scope=JSON.stringify([path,uid]),house=t==='property';
   if(running.has(path))throw Error('busy');
   running.add(path);
   try{
    const ref=this.store.db.ref('gdIcalV1/'+path);
    const a=await this.read('assets/'+path);
    if(!a||a.deletedAt||a.ownerId!==uid)invalid();
    const old=await this.read('gdIcalV1/'+path);
    const c:any=old?.owner===uid?{...old}:{owner:uid};
    let previous='';
    if(house&&c.source){try{previous=open(c.source,scope);}catch{/* Allow replacing an unreadable link. */}}
    const revision=(href:string,rows:Span[],marks:Set<string>)=>createHmac('sha256',key()).update(JSON.stringify([scope,previous,href,rows,Array.from(marks).sort()])).digest('hex');
    if(action==='preview'){
      if(!house)invalid();
      const link=checkedUrl(url,true), marked=new Set<string>();
      const preview=readIcs(await download(link),true,marked);
      return {listing:airbnbListing(link.href),current:airbnbListing(previous),same:previous===link.href,
        revision:revision(link.href,preview,marked), periods:preview.map(s=>({startAt:s.startAt,endAt:s.endAt,reserved:marked.has(s.startAt+'/'+s.endAt)}))};
    }
    let spans:Span[]=a.gdIcalBusy||[];
    if(action==='auto'&&(!c.source||Date.now()-(c.attempt||0)<15*60000))return;
    if(action==='rotate')c.version=randomBytes(16).toString('hex');
    if(action==='revoke')delete c.version;
    if(['auto','connect','refresh','remove'].includes(action)){
     const removing=action==='remove';
     if(!removing){
       try{
         const link=checkedUrl(action==='connect'?url:open(c.source,scope),house);
         const marked=new Set<string>();
         spans=readIcs(await download(link),house,marked);
         if(action==='connect'&&house&&expected&&expected!==revision(link.href,spans,marked))throw Error('preview_changed');
         if(house)c.reserved=spans.map(s=>s.startAt+'/'+s.endAt).filter(k=>marked.has(k));
         c.source=seal(link.href,scope);c.success=Date.now();c.attempt=c.success;delete c.failed;
       }catch(e:any){
         if(e?.message==='preview_changed')throw e;
         if(action!=='connect'&&c.source)await updateExisting(ref,(v:any)=>
          v?.owner===uid&&v.source===old?.source&&v.attempt===old?.attempt?{...v,attempt:Date.now(),failed:true}:undefined);
         throw Error('sync_failed');
       }
     }else{
       spans=[];delete c.reserved;delete c.source;delete c.success;delete c.attempt;delete c.failed;
     }
     if(action==='connect'||removing){
       const generation=randomBytes(16).toString('hex');
       const tx=await updateExisting((this.store.gd9Root?.('gd-ical.ts:288')??this.store.db.ref()),root=>{
         const asset=root.assets?.[t]?.[id];
         if(!asset||asset.deletedAt||asset.ownerId!==uid||root.gdIcalV1?.[t]?.[id]?.source!==old?.source)return;
         asset.gd9IcalGeneration=generation;
         if(spans.length)asset.gdIcalBusy=spans;else delete asset.gdIcalBusy;
         root.gdIcalV1??={};root.gdIcalV1[t]??={};root.gdIcalV1[t][id]=c;
         return root;
       });
       if(!tx.committed)invalid();
     }else await gd9PollCommit(this.store.db,path,uid,a,old,c,spans,house);
    }else if(action==='rotate'||action==='revoke'){
      const tokenChange=await ref.transaction((v:any)=>{
       if((v&&v.owner!==uid)||v?.version!==old?.version)return;
       const next={...(v||{}),owner:uid};
       if(action==='rotate')next.version=c.version;else delete next.version;
       return next;
      },undefined,false);
      if(!tokenChange.committed)throw Error('busy');
    }
    if(action==='auto')return;
    if(action==='connect'&&house){
      const saved=await this.read('gdIcalV1/'+path);
      if(saved?.owner!==uid||!saved.source||open(saved.source,scope)!==checkedUrl(url,true).href)throw Error('busy');
    }
    const local=spans.length?await this.local(t,id,uid):[];
    const conflicts=local.filter(b=>spans.some(s=>icalOverlap(s,b.startAt,b.endAt)))
     .map(b=>({startAt:b.startAt,endAt:b.endAt}));
    const marked=new Set<string>(c.reserved||[]);
    const periods=house&&c.source?spans.map(s=>({startAt:s.startAt,endAt:s.endAt,reserved:marked.has(s.startAt+'/'+s.endAt)})):[];
    return {listing:house&&c.source?airbnbListing(action==='connect'?url:previous):'',periods,connected:!!c.source,success:c.success||null,failed:!!c.failed,count:spans.length,conflicts,
       feed:c.version?'/api/ical/'+path+'/'+this.token(path,c)+'.ics':''};
   }finally{running.delete(path);}
 }
 manage=async(req:Request,res:Response)=>{
   res.setHeader('Cache-Control','private, no-store');
   const t=String(req.params.type),id=String(req.params.id);
   if(!valid(t,id)||!await matchesSite(this.store,req.hostname,t,id))return res.sendStatus(404);
   let uid:string;
   try{uid=(await this.store.auth.verifyIdToken(/^Bearer (.+)$/.exec(req.headers.authorization||'')?.[1]||'',true)).uid;}
   catch{return res.sendStatus(401);}
   if(await this.read('assets/'+t+'/'+id+'/ownerId')!==uid)return res.sendStatus(403);
   if(key().length!==32)return res.status(503).json({error:'ical_key'});
   const action=req.body?.action;
   if(t==='boat'&&['csvStatus','csvPreview','csvApply','csvRemove'].includes(action)){
    res.setHeader('Cache-Control','private, no-store');
    try{return res.json(await this.clickBoat(id,uid,req.body));}
    catch(e:any){if(gd9Interrupted(e))return res.status(503).json({error:'ical_save_uncertain'});return res.sendStatus(e.message==='preview_changed'?412:e.message==='wrong_listing'?409:422);}
   }
   if(!['preview','status','connect','refresh','remove','rotate','revoke'].includes(action))return res.sendStatus(400);
   try{return res.json(await this.run(t,id,uid,action,String(req.body?.url||'').trim(),String(req.body?.revision||'').trim()));}
   catch(e:any){if(gd9Interrupted(e))return res.status(503).json({error:'ical_save_uncertain'});return res.status(e.message==='preview_changed'?412:e.message==='busy'?409:422).json({error:'ical_unavailable'});}
 };
 start(){
  if(key().length!==32)return;
  const cooldown=new Map<string,number>();
  let polling=false;
  const poll=async()=>{
   if(polling)return;
   polling=true;
   try{
    for(const [k,until] of cooldown)if(until<=Date.now())cooldown.delete(k);
    const all=await this.read('gdIcalV1');
    for(const t of ['boat','property'])for(const [id,c] of Object.entries<any>(all?.[t]||{})){
      if(!valid(t,id)||!c?.source||Date.now()-(c.attempt||0)<900000)continue;
      const scope=t+'/'+id;
      if((cooldown.get(scope)||0)>Date.now())continue;
      try{await this.run(t,id,c.owner,'auto');cooldown.delete(scope);}
      catch(e:any){
       if(e?.message==='busy')continue;
       cooldown.set(scope,Date.now()+900000);
       console.warn('[GoDirect 9] iCal différé 15 min',t,gd9Interrupted(e)?'disconnect':'sync_failed');
      }
    }
   }catch{console.warn('[iCal] lecture indisponible');}finally{polling=false;}
  };
  setTimeout(poll,15000).unref();setInterval(poll,60000).unref();
 }
}
