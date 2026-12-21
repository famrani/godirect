import {eachKey} from './gd-p3.js';
import {ASSET_TYPES,isAssetType} from './asset-paths.service.js';

export async function readBranches(store:any,paths:string[]):Promise<any>{
 return Object.fromEntries(await Promise.all(paths.map(async path=>
  [path,(await store.db.ref(path).once('value')).val()||{}])));
}
// Profile, workspace and site middleware may request the same collection
// simultaneously. Share only pending snapshots, not the mutable workspace.
const gdOwnerQueries=new WeakMap<object,Map<string,Promise<any>>>();
export async function ownerAssets(store:any,uid:string,branches:readonly string[]=ASSET_TYPES):Promise<any>{
 if(!uid)return {};
 let reads=gdOwnerQueries.get(store);
 if(!reads){reads=new Map();gdOwnerQueries.set(store,reads);}
 const pool=reads;
 return Object.fromEntries(await Promise.all(branches.map(async type=>{
  const key=type+'/'+uid;
  let flight=pool.get(key);
  if(!flight){
   const query=store.db.ref('assets/'+type).orderByChild('ownerId').equalTo(uid);
   flight=Promise.resolve(query.once('value')).finally(()=>pool.delete(key));
   pool.set(key,flight);
  }
  const snap=await flight;
  return [type,{...(snap.val()||{})}];
 })));
}
export async function siteAssets(store:any,alias:any,branches:readonly string[]=ASSET_TYPES):Promise<any>{
 // Legacy sites require collision detection across all owners.
 if(!alias?.ownerId||!isAssetType(alias.assetType)||!/^[-\w]{1,128}$/.test(alias.assetId))
  return (await store.db.ref('assets').once('value')).val()||{};
 const {assetType:t,assetId:id,ownerId}=alias;
 const [assets,anchor]=await Promise.all([ownerAssets(store,ownerId,branches),store.db.ref('assets/'+t+'/'+id).once('value')]);
 // Keep a conflicting anchor visible to the caller's ownership check.
 if(anchor.val())(assets[t]??={})[id]=anchor.val();
 return assets;
}
export async function directoryData(store:any,uid:string,site:string|null,details:boolean){
 const read=async(path:string)=>(await store.db.ref(path).once('value')).val();
 const [alias,members,users]=await Promise.all([site?read('assetPrefixes/'+site):null,
  read('gdSiteMemberships/'+uid),store.db.ref('backendusers').orderByChild('gdSignupSource/ownerId').equalTo(uid).once('value')]);
 const backendusers=users.val()||{}, owners:any={};
 const ids=new Set(Object.keys(backendusers));
 for(const group of Object.values<any>(members||{}))for(const id of Object.keys(group||{}))if(group[id]===true)ids.add(id);
 const assets=site?await siteAssets(store,alias):await ownerAssets(store,uid);
 const root:any={assets,backendusers,owners,gdSiteMemberships:{[uid]:members},assetPrefixes:site?{[site]:alias}:{}};
 const tasks:Promise<any>[]=[];
 for(const id of ids){
  tasks.push(read('owners/'+id+'/status').then(status=>{owners[id]={status};}));
  if(!backendusers[id])tasks.push(read('backendusers/'+id).then(p=>{if(p)backendusers[id]=p;}));
 }
 if(details){
  tasks.push(store.db.ref('payments').orderByChild('ownerId').equalTo(uid).once('value').then((s:any)=>{root.payments=s.val();}));
  for(const branch of ['bookings','backendfeedbacks']){
   root[branch]={};
   for(const t of ASSET_TYPES){
    root[branch][t]={};
    for(const [id,a] of Object.entries<any>(assets[t]||{}))if(a?.ownerId===uid)
     tasks.push(read(branch+'/'+t+'/'+id).then(v=>{root[branch][t][id]=v;}));
   }
  }
 }
 await Promise.all(tasks);
 return root;
}

// Retain owned rows and only the extra rows needed to validate a grant or site anchor.
export async function workspaceData(store:any,uid:string,slug:string|null=null){
 const read=async(path:string)=>(await store.db.ref(path).once('value')).val();
 const index=store.gdP3;
 const [assets,grants,alias]=await Promise.all([ownerAssets(store,uid),index?Promise.resolve({} as any):read('assetDelegations'),slug?read('assetPrefixes/'+slug):null]);
 if(index){
  const paths=new Set<string>(index.grants.get(uid));
  for(const t of ASSET_TYPES)for(const id of Object.keys(assets[t]||{}))paths.add(t+'/'+id);
  await eachKey(paths,async path=>{
   const [type,id]=path.split('/') as [string,string];
   (grants[type]??=Object.create(null))[id]=await read('assetDelegations/'+path);
  });
 }
 if(slug&&!alias)return {assets:await read('assets')||{},grants,alias};
 const keys=new Set<string>();
 for(const t of ASSET_TYPES)for(const [id,g] of Object.entries<any>(grants?.[t]||{}))
  if(g?.[uid]?.active===true)keys.add(t+'/'+id);
 if(alias&&isAssetType(alias.assetType)&&/^[-\w]{1,128}$/.test(alias.assetId))keys.add(alias.assetType+'/'+alias.assetId);
 else if(alias)return {assets:await read('assets')||{},grants,alias};
 await Promise.all([...keys].map(async key=>{
  const [type,id]=key.split('/') as [string,string];
  assets[type][id]=await read('assets/'+key);
  if(!assets[type][id])delete assets[type][id];
 }));
 return {assets,grants,alias};
}
export async function conciergeData(store:any,uid:string,extra:string[]){
 const {assets,grants}=await workspaceData(store,uid);
 const root:any={assets,assetDelegations:grants,backendusers:{},bookings:{},backendfeedbacks:{},payments:{}};
 const owners=new Set<string>(),tasks:Promise<any>[]=[];
 for(const t of ASSET_TYPES){
  root.bookings[t]={};root.backendfeedbacks[t]={};
  for(const [id,a] of Object.entries<any>(assets[t])){
   if(a?.ownerId)owners.add(a.ownerId);
   for(const branch of ['bookings','backendfeedbacks'])if(extra.includes(branch))
    tasks.push(store.db.ref(branch+'/'+t+'/'+id).once('value').then((s:any)=>{root[branch][t][id]=s.val()||{};}));
  }
 }
 for(const owner of owners){
  tasks.push(store.db.ref('backendusers/'+owner).once('value').then((s:any)=>{root.backendusers[owner]=s.val();}));
  if(extra.includes('payments'))tasks.push(store.db.ref('payments').orderByChild('ownerId').equalTo(owner).once('value')
   .then((s:any)=>{Object.assign(root.payments,s.val()||{});}));
 }
 await Promise.all(tasks);
 return root;
}

// GoDirect Focus 6c active categories
