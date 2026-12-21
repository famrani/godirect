import {gdDuring,gdStage} from './gd-p2.js';
import {siteAssets,ownerAssets} from './gd-indexed.js';
import {prefixTaken,validPrefix} from './asset-prefix.js';
import {hostnameRoutingInverted} from './deployment-config.js';
import {domainAssetId} from './asset-domain.js';
import {portalFor,workspacePortal,portalOrigin,isTestSite} from './portal-policy.js';
const types=['boat','car','property','parking','pool'];
export async function domainScope(store:any,host:string):Promise<any|null>{
 const slug=domainAssetId(host);if(!slug)return null;
 const alias=(await store.db.ref(`assetPrefixes/${slug}`).once('value')).val();
 if(alias&&types.includes(alias.assetType)&&typeof alias.assetId==='string'){
  const a=(await store.db.ref(`assets/${alias.assetType}/${alias.assetId}`).once('value')).val();
  if(a&&!a.deletedAt&&(!alias.ownerId||a.ownerId===alias.ownerId))return {assetType:alias.assetType,assetId:alias.assetId};
  if(!alias.ownerId||a&&a.ownerId!==alias.ownerId)return null;
  const assets=await ownerAssets(store,alias.ownerId);
  for(const type of types){
   const replacement=Object.entries<any>(assets[type]||{}).find(([,asset])=>asset?.ownerId===alias.ownerId&&!asset.deletedAt);
   if(replacement)return {assetType:type,assetId:replacement[0]};
  }
  return null;
 }
 const all=(await store.db.ref('assets').once('value')).val()||{};
 const matches=types.flatMap(type=>Object.entries<any>(all[type]||{}).filter(([id,a])=>a&&!a.deletedAt&&(id===slug||String(a.prefix||'').toLowerCase()===slug)).map(([id])=>({assetType:type,assetId:id})));
 return matches.length===1?matches[0]:null;
}
// Always derive preview ownership from the verified session, never from a supplied owner ID.
export async function customerScopeFilter(store:any,host:string,uid:string,preview:boolean):Promise<(row:any)=>boolean>{
 if(portalFor(host)==='asset'){
   const slug=domainAssetId(host);if(!slug||!uid)return ()=>false;
   const alias=(await store.db.ref('assetPrefixes/'+slug).once('value')).val();
   const all=await siteAssets(store,alias);
   const entries=types.flatMap(t=>Object.entries<any>(all[t]||{}).map(([id,a])=>({t,id,a})));
   const owners=new Set(entries.filter(x=>x.id===slug||x.a?.prefix===slug).map(x=>x.a?.ownerId).filter(Boolean));
   const anchor=all[alias?.assetType]?.[alias?.assetId];
   const owner=alias?(alias.ownerId&&(!anchor||anchor.ownerId===alias.ownerId)?alias.ownerId:null):owners.size===1?[...owners][0]:null;
   if(!owner)return ()=>false;
   const keys=new Set(entries.filter(x=>x.a?.ownerId===owner).map(x=>x.t+'/'+x.id));
   return row=>row.customerId===uid&&(row.ownerId?row.ownerId===owner:keys.has(row.assetType+'/'+row.assetId));
 }
 if(!preview)return ()=>true;
 if(!uid||!['owner','local'].includes(portalFor(host)))return ()=>false;
 const all=await ownerAssets(store,uid);
 const keys=new Set(types.flatMap(t=>Object.entries<any>(all[t]||{}).filter(([,a])=>a?.ownerId===uid&&!a.deletedAt).map(([id])=>t+'/'+id)));
 return row=>keys.has(row.assetType+'/'+row.assetId);
}
export function siteOrigin(a:any,id:string):string|null {
 const type=a?.assetType||a?.type;
 return types.includes(type)&&/^[-\w]{1,128}$/.test(id)?(process.env.FIREBASE_WEB_CONFIG_FILE&&(process.env.STRIPE_OWNER_MODE==='test')!==hostnameRoutingInverted()?'https://test-platform.godirect.fr':'https://godirect.fr')+'/'+type+'/'+id+'/home':null;
}
export async function matchesSite(store:any,host:string,type:string,id:string):Promise<boolean>{
 if(portalFor(host)!=='asset')return true;
 if(!types.includes(type)||!/^[-\w]{1,128}$/.test(id))return false;
 const slug=domainAssetId(host);if(!slug)return false;
 const [alias,asset]=await Promise.all(['assetPrefixes/'+slug,'assets/'+type+'/'+id].map(async p=>(await store.db.ref(p).once('value')).val()));
 if(alias?.ownerId)return !!asset&&!asset.deletedAt&&asset.ownerId===alias.ownerId;
 const scope=await domainScope(store,host);if(!scope||!asset?.ownerId||asset.deletedAt)return false;
 const anchor=(await store.db.ref('assets/'+scope.assetType+'/'+scope.assetId).once('value')).val();return asset.ownerId===anchor?.ownerId;
}
export function installPortalPages(app:any,store:any){
 app.use((req:any,res:any,next:any)=>{if(req.path.startsWith('/api/platform/admin')&&!['admin','local'].includes(portalFor(String(req.headers.host||''))))return res.status(409).json({error:'admin_portal_required',origin:portalOrigin('admin',String(req.headers.host||''))});return next();});
 app.use(async(req:any,res:any,next:any)=>{try{
  if(portalFor(String(req.headers.host||''))!=='asset'||!req.path.startsWith('/api/'))return next();
  const host=String(req.headers.host||'');
  const scoped=/^\/api\/assets\/(boat|car|property|parking|pool)\/([-\w]+)\/calendar$/.exec(req.path);
  if(scoped&&!await matchesSite(store,String(req.headers.host||''),scoped[1],scoped[2]))return res.status(404).json({error:'asset_not_found'});
  if(!req.path.startsWith('/api/messaging/'))return next();
  const thread=/^\/api\/messaging\/threads\/([a-f0-9]{64})(?:\/|$)/.exec(req.path);
  if(thread){const t=(await store.db.ref(`messageThreads/${thread[1]}`).once('value')).val();if(t?.kind!=='gd_support'&&!await matchesSite(store,host,t?.type,t?.assetId))return res.status(404).json({error:'message_not_found'});}
  if(req.path==='/api/messaging/contact'){const type=req.method==='GET'?req.query.type:req.body?.type,id=req.method==='GET'?req.query.assetId:req.body?.assetId;if(!await matchesSite(store,host,type,id))return res.status(404).json({error:'asset_not_found'});}
  if(req.method==='POST'&&req.path==='/api/messaging/threads'&&(!await matchesSite(store,host,req.body?.type,req.body?.assetId)))return res.status(404).json({error:'asset_not_found'});
  if(req.method==='GET'&&['/api/messaging/contexts','/api/messaging/threads','/api/messaging/unread'].includes(req.path)){
   const slug=domainAssetId(host)!;
   const alias=await gdStage<any>(res,'alias',async()=>(await store.db.ref('assetPrefixes/'+slug).once('value')).val());
   const assets:any=await gdStage<any>(res,'site',()=>gdDuring(store,
    JSON.stringify(['site-assets',slug,alias?.ownerId,alias?.assetType,alias?.assetId]),async()=>{
     if(alias?.ownerId&&(!alias.assetType||!alias.assetId))return ownerAssets(store,alias.ownerId);
     return siteAssets(store,alias);
    }));
   const legacy=alias?.ownerId?null:await domainScope(store,host);
   const send=res.json.bind(res),belongs=(t:any)=>{if(t?.type==='support')return true;const a=assets[t?.type]?.[t?.assetId];return !!a&&!a.deletedAt&&(alias?.ownerId?a.ownerId===alias.ownerId:!!legacy&&!!a.ownerId&&a.ownerId===assets[legacy.assetType]?.[legacy.assetId]?.ownerId);};
   // Filter before querying bookings, unread state and before the 200-row limit.
   // Keep the response filter as a final independent check.
   res.locals.gdSite={assets,belongs};
   res.json=(data:any)=>{if(Array.isArray(data))return send(data.filter(belongs));if(Array.isArray(data?.latest)){const latest=data.latest.filter(belongs);return send({...data,latest,unreadThreads:latest.length,unreadMessages:latest.reduce((n:number,t:any)=>n+Number(t.count||0),0)});}return send(data);};
  }
  return next();
 }catch(e){next(e);}});
 app.get('/api/asset-site/:type/:id',async(req:any,res:any,next:any)=>{try{
  if(!types.includes(req.params.type)||!/^[-\w]{1,128}$/.test(req.params.id))return res.status(400).json({error:'invalid_asset_scope'});
  const a=(await store.db.ref(`assets/${req.params.type}/${req.params.id}`).once('value')).val();const origin=a&&!a.deletedAt?siteOrigin({...a,assetType:req.params.type},req.params.id):null;
  return origin?res.json({origin}):res.status(404).json({error:'asset_site_not_found'});
 }catch(e){next(e);}});
 app.use(async(req:any,res:any,next:any)=>{try{
  if(req.method!=='GET'||req.path.startsWith('/api/')||req.path.startsWith('/__/')||req.path.startsWith('/assets/pwa/')||/\.[a-z0-9]{1,6}$/i.test(req.path))return next();
  const host=String(req.headers.host||''),portal=portalFor(host);if(portal==='local')return next();
  const root=isTestSite(host)?'https://test-platform.godirect.fr':'https://godirect.fr', path=req.path, query=req.originalUrl.slice(path.length);
  const slug=portal==='asset'?domainAssetId(host):null;
  if(slug&&!prefixTaken(null,slug)&&(path==='/'||req.accepts('html')&&req.get('accept')?.includes('text/html'))){
   const read=async(key:string)=>(await store.db.ref(key).once('value')).val();
   const alias=await read('assetPrefixes/'+slug);
   if(!alias){
    const [assets,bnFleet,resources]=await Promise.all(['assets','bnFleet','resources'].map(read));
    if(!prefixTaken({assets,bnFleet,resources},slug)){
     const target=new URL(root);
     target.searchParams.set('unknownPrefix',slug);
     if(validPrefix(slug))target.searchParams.set('prefixAvailable','1');
     return res.set('Cache-Control','no-store').redirect(302,target.toString());
    }
   }
  }
  if(path==='/account/confirm-email-change')return next();
  const wanted=workspacePortal(path);
  if(wanted==='admin'&&portal!=='admin')return res.redirect(302,portalOrigin('admin',host)+req.originalUrl);
  if(portal==='admin'||portal==='concierge'||host.toLowerCase().replace(/:\d+$/,'').replace(/\.$/,'')==='owner.godirect.fr')return next();
  const short=/^\/b\/([a-z0-9][a-z0-9-]{0,62})\/?$/.exec(path);
  if(short){const destination=short[1]+'.godirect.fr';if(isTestSite(host)!==isTestSite(destination))return res.sendStatus(404);return res.redirect(302,'https://'+destination+'/'+query);}
  if(portal==='asset'&&/^\/account\/(about|bookings|profile|login|signup|forgotpwd|accept-terms|verify-phone)\/?$/.test(path))return next();
  if(portal==='asset'){
   if(/^\/contact\/?$/.test(path))return next();
   if(/^\/locations\/?$/.test(path))return res.redirect(302,'/');
   if(/^\/(?:espaces|(?:boat|car|property|parking|pool)\/[^/]+\/espaces)\/?$/.test(path))return res.redirect(302,'/');
   if(/^\/asset-calendar\/(?:boat|car|property|pool|parking)\/[-\w]+\/?$/.test(path))return next();
   if(/^\/owner\/(?:listings|customers|site-settings)(?:\/|$)/.test(path)||path==='/'||path==='/messages'||path==='/site-client'||path==='/account/ratings'||path==='/owner/activity/reservations'||path==='/owner/activity/ratings'||path==='/site-management')return next();
   const selected=/^\/(boat|car|property|pool|parking)\/([-\w]+)(?:\/|$)/.exec(path);
   if(selected)return await matchesSite(store,host,selected[1],selected[2])?next():res.sendStatus(404);
   const scope=await domainScope(store,host);
   if(!scope)return res.status(404).send('Annonce introuvable.');
   const base='/'+scope.assetType+'/'+scope.assetId;
   const global=/^\/(?:messages|account|legal|faq|contact|owner|concierge|asset-calendar)(?:\/|$)/.test(path);
   const target=global||path.startsWith(base+'/')?path:base+path;
   return res.redirect(302,root+target+query);
  }
  if(host.toLowerCase().split(':')[0]!==new URL(root).hostname){
   const target=path==='/'&&portal==='client'?'/locations':path;
   return res.redirect(302,root+target+query);
  }
  return next();
 }catch(e){next(e);}});
}
