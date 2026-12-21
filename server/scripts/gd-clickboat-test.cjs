'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const strip=s=>require('node:module').stripTypeScriptTypes(s,{mode:'transform'});
const read=name=>fs.readFileSync('server/src/app/services/'+name+'.ts','utf8').replace(/^import .*$/gm,'').replace(/^export /gm,'');
const lib=read('gd-ical').replace('function download(','function unusedDownload(');
let body='';
const {readIcs,buildIcs,checkedUrl,GdIcal,blocked}=Function('crypto','download','matchesSite','legacySearchInterval','process',
 'const {createCipheriv,createDecipheriv,randomBytes,createHash,createHmac}=crypto;\n'+
 strip(read('gd-clickboat')+';'+read('calendar-rates')+'\n'+read('existing-transaction')+'\n'+lib)+'\nreturn {readIcs,buildIcs,checkedUrl,GdIcal,blocked};'
)(crypto,async()=>body,async()=>true,x=>x,{env:{GD_ICAL_KEY:crypto.randomBytes(32).toString('hex')}});
const csv='"N° location","Titre annonce","Début de la location","Fin de la location","Durée (jours)","Montant brut (€)","Montant net (€)",Virement,"Pays du bateau"\r\n'+
 '111,"#123 - Bateau, ""Bleu""",31/03/2024,31/03/2024,0.5,100,75.50,01/04/2024,France\r\n';
(async()=>{
 let uid='owner',root={assets:{boat:{test:{ownerId:uid}}},bookings:{boat:{test:{one:{status:'confirmed',startAt:'2024-03-31T12:00Z',endAt:'2024-03-31T15:00Z'}}}}};
 const ref=(p='')=>{
  const parts=p.split('/').filter(Boolean),val=()=>parts.reduce((o,k)=>o?.[k],root);
  return {once:async()=>({val}),transaction:async f=>{const next=f(structuredClone(root));if(next)root=next;return {committed:!!next,snapshot:{val,exists:()=>val()!=null}}},
    set:async v=>{const k=parts.pop();val()[k]=v},update:async v=>Object.assign(val(),v)};
 };
 const service=new GdIcal({db:{ref},auth:{verifyIdToken:async()=>({uid})}});
 const res={setHeader(){},type(){return this},send(v){return v},sendStatus(n){return n},status(n){return {json:()=>n}},json:v=>v};
 const call=(action,extra={})=>service.manage({params:{type:'boat',id:'test'},headers:{authorization:'Bearer test'},body:{action,...extra}},res);
 uid='other';assert.equal(await call('csvPreview',{csv}),403);uid='owner';
 const preview=csv=>call('csvPreview',{csv});
 const apply=(csv,p)=>call('csvApply',{csv,revision:p.revision});
 const p=await preview(csv);
 assert.deepEqual(p.hits,['111']);assert.equal(p.net,7550);
 assert.equal(await preview(csv.replace('31/03','31/02')),422);
 const two=csv+csv.split('\n')[1].replace('#123','#456');
 assert.equal((await preview(two)).choices.length,2);
 assert.equal((await call('csvPreview',{csv:two,listing:'456'})).rows.length,1);
 assert.equal(await apply(csv.replace('75.50','74'),p),412);
 const saved=await apply(csv,p);assert.equal(saved.rows.length,1);
 const asset=root.assets.boat.test;
 assert(blocked(asset,'2024-03-30T23:00Z','2024-03-31T00:00Z'));
 assert(!blocked(asset,'2024-03-31T22:00Z','2024-03-31T23:00Z'));
 assert(!JSON.stringify(asset).includes('7550'));
 assert.equal((await preview(csv)).added,0);
 assert.equal((await preview(csv.replace('75.50','74'))).changed,1);
 assert.equal(await preview(csv.replace('#123','#456')),409);
 assert.equal(await apply(csv,p),412);
 assert.equal((await call('csvStatus')).paid,7550);
 assert.equal((await call('csvRemove',{ref:'111',version:saved.version})).rows.length,0);
 assert(!root.assets.boat.test.gdClickBusy);
 if(process.argv[2]){
  const raw=fs.readFileSync(process.argv[2],'utf8');
  const check=await preview(raw);
  assert(check.revision);
  const x=await apply(raw,check);
  assert.equal((await preview(raw)).added,0);
  assert.equal(root.assets.boat.test.gdClickBusy.length,x.rows.length);
  console.log({rows:x.rows.length,gross:x.gross,fees:x.fees,net:x.net,paid:x.paid,half:x.half});
 }
 console.log('PASS Click&Boat CSV · owner, preview, DST, conflict, deduplication, removal (mock)');
})().catch(e=>{console.error(e);process.exitCode=1;});
