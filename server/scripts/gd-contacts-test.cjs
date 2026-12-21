const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'../src/app/services/gd-contacts.ts'),'utf8');
const code=require('node:module').stripTypeScriptTypes(src.replace(/^export /gm,''));

const view=Function(code+';return gdContactResponse')();
const b={id:'b',assetType:'boat',assetId:'a',customerId:'c',ownerId:'o',customerName:'Client',customerPhone:'0612345678',customerEmail:'x@example.com',platformBookingFee:true,bookingDeposit:5,status:'pending',workflow:{depositPaid:false}};
const r={bookings:{boat:{a:{b}}}};
for(const msg of [b.customerPhone,b.customerEmail,'zéro six douze trente quatre cinquante six','WhatsApp']){
 assert.equal(view('/api/messaging/threads',[{preview:msg}])[0].preview,msg);
 assert.equal(view('/api/messaging/threads/t/messages',{messages:[{text:msg}]}).messages[0].text,msg);
}
assert.equal(view('/api/owners/o/bookings',[b])[0].customerPhone,b.customerPhone);
assert.equal(view('/api/site-contact',{email:'public@example.com'}).email,'public@example.com');
assert.equal(view('/api/assets',[b])[0].customerEmail,'');
const service=n=>fs.readFileSync(path.join(__dirname,'../src/app/services/'+n+'.ts'),'utf8');
function extracted(name,start,end,env){
 const s=service(name),i=s.indexOf('export function '+start+'('),j=s.indexOf(end,i);
 assert.ok(i>=0&&j>i);
 return Function(...Object.keys(env),code+'\n'+require('node:module').stripTypeScriptTypes(s.slice(i,j).replace(/^export /gm,''))+'\nreturn '+start)(...Object.values(env));
}
const cal=extracted('asset-calendar','calendarRows','export function occupiedCalendarDays',{});
const directory=extracted('owner-customers.service','ownerCustomerRows','export class OwnerCustomersService',{
 ASSET_TYPES:['boat'],createHash:require('node:crypto').createHash,text:v=>v||'',ratingSummary:()=>null,warrantySummary:()=>({})});
const root={...r,assets:{boat:{a:{ownerId:'o'}}},backendusers:{c:{role:'customer',gdSignupSource:{site:'demo',ownerId:'o'},email:b.customerEmail,phone:b.customerPhone}}};
b.startAt='2027-01-01';b.endAt='2027-01-02';
for(const state of [false,true]){
 b.workflow.depositPaid=state;
 const row=directory(root,'o',{site:'demo'})[0];
 assert.equal(row.profile.email,b.customerEmail);
 assert.equal(row.profile.phone,b.customerPhone);
 assert.equal(cal([b],0,Date.parse('2029-01-01'),true)[0].customerEmail,b.customerEmail);
}
assert.equal(b.customerPhone,'0612345678');

assert.ok(!JSON.stringify(cal([b],0,Date.parse('2029-01-01'),false)).includes(b.customerEmail));
for(const file of ['messaging.service','bookings.service'])assert.doesNotMatch(service(file),/contact_details_locked|gdCheckMessage|gdContactInput/);
assert.match(service('messaging.service'),/await this.access\(user,id\)/);
const strip=require('node:module').stripTypeScriptTypes;
const handler=Function(strip(['asset-domain','contact.service'].map(name=>service(name).replace(/^import .*$/gm,'').replace(/^export /gm,'')).join('\n'))+';return createContactHandler')();
(async()=>{
 const sent=[];
 const send=handler(async m=>{sent.push(m);return {accepted:[m.to]}},async slug=>slug==='demo'?'owner@example.com':null);
 async function post(host,origin){
  const res={setHeader(){},status(n){this.n=n;return this},json(){return this.n}};
  return send({hostname:host+'.godirect.fr',ip:'test',get:()=>origin,is:()=>true,body:{name:'Demo',email:b.customerEmail,message:b.customerPhone,language:'fr',topic:'general',to:'wrong@example.com'}},res)
 }
 assert.equal(await post('demo','https://demo.godirect.fr'),202);
 assert.equal(sent[0].to,'owner@example.com');
 assert.equal(sent[0].replyTo.address,b.customerEmail);
 assert.equal(await post('demo','https://other.godirect.fr'),403);
 assert.equal(await post('missing','https://missing.godirect.fr'),503);
 assert.equal(sent.length,1);
 console.log('PASS 7b — messages, réservations, contacts, calendrier, origine et destinataire simulé');
})().catch(e=>{console.error(e);process.exitCode=1});
