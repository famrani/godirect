import {domainAssetId} from './asset-domain.js';
import {domainScope} from './portal-sites.js';
import type {Request,Response} from 'express';
import type {FirebaseService} from './firebase.service.js';

export function gdReviewAccess(store:FirebaseService){
 return async(req:Request,res:Response)=>{
  res.setHeader('Cache-Control','private, no-store');
  const uid=res.locals.gdVerifiedUid as string|undefined;
  const read=async(path:string)=>(await store.db.ref(path).once('value')).val();
  const host=String(req.headers.host||''),slug=domainAssetId(host);
  const type=String(req.query.type||''),id=String(req.query.id||'');
  const explicit=['boat','property','pool','car','parking'].includes(type)&&/^[-\w]{1,128}$/.test(id);
  const alerts:any[]=[];
  const fallback='Corrigez les éléments signalés puis demandez un réexamen à GoDirect dans la messagerie.';
  let siteOwner='',review='';
  if(slug){
   siteOwner=await read('assetPrefixes/'+slug+'/ownerId')||'';
   if(!siteOwner){
    const scope=await domainScope(store,host);
    if(scope)siteOwner=await read('assets/'+scope.assetType+'/'+scope.assetId+'/ownerId')||'';
   }
  }
  const site=siteOwner?await read('gdVisibility/sites/'+siteOwner):null;
  if(site?.hidden&&uid!==siteOwner)review='site';
  if(!review&&explicit){
   const owner=await read('assets/'+type+'/'+id+'/ownerId');
   if(owner&&owner!==uid&&(!slug||siteOwner===owner)){
    if((site||await read('gdVisibility/sites/'+owner))?.hidden)review='site';
    else if(await read('gdVisibility/assets/'+type+'/'+id+'/hidden'))review='asset';
   }
  }
  if(uid&&(!slug||uid===siteOwner)){
   const mine=siteOwner===uid?site:await read('gdVisibility/sites/'+uid);
   const add=(flag:any,title:string)=>alerts.push({title,reason:flag.reason||'Contactez GoDirect pour connaître le motif.',steps:flag.steps||fallback,thread:flag.thread||''});
   if(mine?.hidden)add(mine,'Votre site est suspendu');
   if(req.query.owner==='1'||siteOwner===uid){
    const flags=await read('gdVisibility/assets');
    for(const [t,group] of Object.entries<any>(flags||{})){
     for(const [key,f] of Object.entries<any>(group||{})){
      if(!f?.hidden||f.ownerId&&f.ownerId!==uid)continue;
      const asset=await read('assets/'+t+'/'+key);
      if(asset?.ownerId===uid&&!asset.deletedAt)add(f,'Bien suspendu · '+(asset.name||key));
     }
    }
   }
  }
  return res.json({review,alerts});
 };
}
