// Run from the repository root with Node 24. No Firebase or Stripe connection.
const fs=require('node:fs'),assert=require('node:assert/strict');
const {stripTypeScriptTypes,createRequire}=require('node:module');
const server='server/src/app/services/';
const read=f=>fs.readFileSync(f+'.ts','utf8');
const load=(code,fields,vars={})=>Function(...Object.keys(vars),stripTypeScriptTypes(
 code.replace(/^import .*$/gm,'').replaceAll('export ',''),{mode:'transform'})+';return {'+fields+'}')(...Object.values(vars));
const helpers=read(server+'gd-p2')+'\n'+read(server+'gd-p5');
let count=0;
function mock(bytes){
 count++;
 return {rotate(){return this},resize(){return this},webp(){return this},async toBuffer(){return bytes}};
}
mock.cache=mock.concurrency=()=>{};
let now=0;
const {gdThumbnail,gdPublicLabels,gdAuthRead}=load(helpers,'gdThumbnail,gdPublicLabels,gdAuthRead',{
 createRequire:()=>()=>mock,Date:{now:()=>now},createHash:require('node:crypto').createHash});
const {gdPhoneSummary}=load(read(server+'registration-phone')+'\n'+read(server+'auth-session.service'),'gdPhoneSummary');
const {gdPhoneRead,gdRoles,gdContext}=load(read('app/src/app/services/gd-profile-flight'),
 'gdPhoneRead,gdRoles,gdContext',{firstValueFrom:async x=>x,timeout:()=>1});
(async()=>{
 const headers={get:()=> 'Bearer a'};
 for(const order of ['cpr','crp','prc','pcr','rcp','rpc']){
  const calls=[];
  const http={get(url,{params}){calls.push({url,params});return {pipe:()=>({accountRoles:{roles:['customer']},phonePolicy:{verified:true}})}}};
  const get={c:()=>gdContext(http,'a',{assetType:'car',assetId:'123'}),p:()=>gdPhoneRead(http,headers),r:()=>gdRoles(http,headers)};
  const values=await Promise.all([...order].map(k=>get[k]()));
  assert.equal(values[order.indexOf('p')].verified,true);
  assert.deepEqual(values[order.indexOf('r')].roles,['customer']);
  assert.deepEqual(calls,[{url:'/api/me/context',params:{type:'car',id:'123',includePhone:'1'}}]);
 }
 const calls=[];
 const http={get(url,{params}){calls.push(url);return {pipe:()=>params?{}:{verified:true}}}};
 const [phone]=await Promise.all([gdPhoneRead(http,headers),gdContext(http,'a'),gdContext(http,'b')]);
 assert(phone.verified);assert.equal(calls.length,3);
 assert.throws(()=>gdPhoneSummary({},{disabled:true},null),/account_disabled/);
 assert.throws(()=>gdPhoneSummary({},{},{state:'suspended'}),/account_disabled/);
 assert(gdPhoneSummary({},{phoneNumber:'+33612345678'},{phone:'06 12 34 56 78'}).verified);
 assert(gdPhoneSummary({},{},null).canRestoreCustomer);
 assert(!gdPhoneSummary({admin:true},{},null).canRestoreCustomer);
 const access=read(server+'account-access.service');
 const avatarMethod=access.slice(access.indexOf('  getAvatar='),access.indexOf('  saveAvatar='));
 const {Fixture}=load('class Fixture{'+avatarMethod+'}', 'Fixture',{
   gdThumbnail,storageNamespace:()=> 'test',gdStage:async(_res,_k,job)=>job()
 });
 let pointer={source:'upload',objectId:'old'},reads=0,downloads=0,photo;
 const fixture=Object.assign(new Fixture(),{
  identity:async()=>({uid:'self'}),
  store:{db:{ref(path){assert.equal(path,'profileAvatars/self');return {once:async()=>({val:()=>pointer})}}}},
  avatarFile(uid,id){return {download:async()=>{downloads++;return [Buffer.concat([Buffer.from('ffd8ff','hex'),Buffer.from(id)])]}}}
 });
 const refresh=async()=>{reads++;await fixture.getAvatar({query:{size:'thumb'}},{
  set(k,v){assert.equal(v,'private, no-store')},json(data){photo=data.photo}
 })};
 await refresh();const first=photo;await refresh();assert.equal(downloads,1);
 pointer={source:'upload',objectId:'new'};await refresh();assert.notEqual(first,photo);
 pointer=null;await refresh();assert.equal(photo,'');assert.equal(reads,4);
 count=0;
 const a={},b={};let labels=0;
 const get=async()=>({n:++labels});
 await Promise.all([gdPublicLabels(a,get),gdPublicLabels(a,get)]);
 await gdPublicLabels(a,get);assert.equal(labels,1);
 await gdPublicLabels(b,get);assert.equal(labels,2);
 now=30001;await gdPublicLabels(a,get);assert.equal(labels,3);
 const bytes=Buffer.from('ffd8ff00','hex');
 const avatar=(uid,id)=>gdThumbnail('avatar',[uid,id],async()=>bytes);
 await Promise.all([avatar('a','1'),avatar('a','1')]);await avatar('a','1');assert.equal(count,1);
 await avatar('a','2');await avatar('b','1');
 await gdThumbnail('card',['a','1'],async()=>bytes);assert.equal(count,4);
 now+=300001;await avatar('a','1');assert.equal(count,5);
 assert.equal(await gdThumbnail('card',['jpg'],async()=>Buffer.from('not a jpeg')),null);
 let checks=0;
 const store={auth:{async verifyIdToken(t,revoked){assert(revoked);checks++;return t}}};
 const call=path=>gdAuthRead({method:'GET',path},store,'same');
 await Promise.all([call('/assets/car/1/calendar'),call('/owner/listings'),call('/me/context')]);
 assert.equal(checks,1);await call('/me/context');assert.equal(checks,2);
 console.log('PASS P5 profile order, fallback, phone, tenant and user isolation, expiration, thumbnails, auth');
 if(process.argv.includes('--sharp')){
  const sharp=require('sharp');
  const buf=await sharp({create:{width:1200,height:800,channels:3,background:'red'}}).jpeg().toBuffer();
  const native=load(helpers,'gdThumbnail',{createRequire});
  for(const kind of ['card','avatar']){
   const image=await native.gdThumbnail(kind,['test'],async()=>buf);
   const meta=await sharp(image.bytes).metadata();
   assert.equal(meta.format,'webp');assert.equal(meta.width,kind==='card'?640:112);
  }
  console.log('PASS native WebP');
 }
})().catch(err=>{console.error(err);process.exitCode=1});
