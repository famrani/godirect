// Node 24, fixtures in memory only.
process.env.GD_ACTIVE_ASSET_TYPES='boat,property,car,parking,pool';
process.chdir(require('node:path').resolve(__dirname,'../src/app/services'));
const assert=require('node:assert/strict'),fs=require('fs'),read=f=>fs.readFileSync(f+'.ts','utf8'),strip=s=>require('node:module').stripTypeScriptTypes(s,{mode:'transform'});
function section(f,a,b){const t=read(f);assert(t.indexOf(a)>=0&&t.indexOf(b,t.indexOf(a))>0);return t.slice(t.indexOf(a),t.indexOf(b,t.indexOf(a)))}
const billing='listing-billing.service';
const code=section('asset-paths.service','export const ASSET_TYPES','export function assetPath')+read('gd-indexed')+read('listing-moderation')+read('gd-public-catalog')+section(billing,'export async function listingPublicationIssue','export class ListingBillingService')+read('existing-transaction')+section('asset-calendar','export class AssetCalendarService',' get=async')+'}';
const env={createHash:require('node:crypto').createHash,documentSummary:()=>({approved:true}),days:()=>['2026-04-04'],matchesSite:async()=>true,dayKey:()=> '2026-04-04'};
const {workspaceData,directoryData,conciergeData,siteAssets,searchVisibility,catalogRows,listingRevision,AssetCalendarService}=Function(...Object.keys(env),strip(code.replace(/^import .*$/gm,'').replaceAll('export ',''))+';return {workspaceData,directoryData,conciergeData,siteAssets,searchVisibility,catalogRows,listingRevision,AssetCalendarService}')(...Object.values(env));
const a={published:true,status:'active',ownerId:'u',media:{gallery:['x','y']},properties:{rooms:3}},dbdata={assets:{pool:{p:a,q:{...a,ownerId:'v'},h:{...a,published:false}}},assetDelegations:{pool:{q:{u:{active:true}}}},backendusers:{client:{gdSignupSource:{ownerId:'u'}},other:{},member:{}},gdSiteMemberships:{u:{s:{member:true}}},assetPrefixes:{s:{ownerId:'u',assetId:'p',assetType:'pool'}},listingModeration:{pool:{p:{revision:listingRevision({...a,id:'p',assetType:'pool'}),status:'approved'}}}};
const listeners={},hits=[],at=(v,p)=>p.split('/').reduce((x,k)=>x?.[k],v);
const store={auth:{verifyIdToken:async()=>({uid:'u'})},db:{ref(path){let field,value;const data=()=>path?at(dbdata,path):dbdata;const snap=()=>({val:()=>field?Object.fromEntries(Object.entries(data()||{}).filter(([,v])=>at(v,field)===value)):data(),exists:()=>!!data()});return {orderByChild(f){field=f;return this},equalTo(v){value=v;return this},once:async()=>{hits.push(path);return snap()},on(e,f){listeners[path]=()=>f(snap());if(path!=='.info/connected')listeners[path]()},off(){delete listeners[path]},transaction:async f=>{hits.push(path);return {committed:!!f(data()),snapshot:snap()}}}}}};
(async()=>{
const w=await workspaceData(store,'u','s');assert(w.assets.pool.q);assert(!hits.includes('assets'));
const d=await directoryData(store,'u','s',true);assert.deepEqual(Object.keys(d.backendusers).sort(),['client','member']);assert(!hits.includes('bookings/pool/q'));assert(!hits.includes(undefined));
assert((await conciergeData(store,'u',['bookings'])).assets.pool.q);
assert.equal((await siteAssets(store,{...w.alias,assetId:'q'})).pool.q.ownerId,'v');
assert.equal(catalogRows(store.db),undefined);
assert(listeners['.info/connected']);
dbdata['.info']={connected:true};listeners['.info/connected']();
const rows=catalogRows(store.db);assert.equal(rows.length,2);const p=rows[0];assert.equal(p.properties,undefined);assert.deepEqual(p.media.gallery,['x']);
const allowed=x=>searchVisibility(store)('pool','p',x);
assert(await allowed(p));dbdata.gdVisibility={sites:{u:{hidden:true}}};assert(!await allowed(p));delete dbdata.gdVisibility;
a.properties.rooms++;listeners['assets/pool']();assert(!await allowed(catalogRows(store.db)[0]));
a.published=false;listeners['assets/pool']();assert.equal(catalogRows(store.db).length,1);
dbdata['.info'].connected=false;listeners['.info/connected']();assert.equal(catalogRows(store.db),undefined);
const service=new AssetCalendarService(store),res={status(n){this.n=n;return this},json(x){return x}};
const call=(id,action)=>service.edit({params:{type:'pool',id},headers:{authorization:'Bearer token'},body:{rate:10,action,start:'2026-04-04',end:'2026-04-04'}},res);
assert((await call('p','rate')).ok);assert.equal(hits.at(-1),'assets/pool/p');assert.equal((await call('q','rate')).error,'owner_required');
dbdata.bookings={pool:{p:{b:{startAt:'2026-04-04',endAt:'2026-04-05'}}}};assert.equal((await call('p','block')).error,'booking_conflict');assert.equal(hits.at(-1),undefined);
console.log('PASS scoped reads, owner/customer/delegation, anchor, catalog, moderation, suspension, disconnect, calendar conflict')
})()
