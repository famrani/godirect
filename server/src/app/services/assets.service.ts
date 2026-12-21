import {gdActiveTypes} from './asset-paths.service.js';
import {gdVerified} from './registration-phone.js';
import {catalogRows} from './gd-public-catalog.js';
import {gdDiscovery} from './gd-discovery.js';
import {blocked} from './calendar-rates.js';
import {domainScope,matchesSite,siteOrigin} from './portal-sites.js';
import {AssetCalendarService} from './asset-calendar.js';
import {hasAssetPermission} from './asset-delegation.js';
import { domainAssetId } from './asset-domain.js';
import {platformAdministrator} from './account-access.service.js';
import {parseAssetSearch,locationMatches,overlapsSearch,legacySearchInterval} from './asset-search.service.js';
import {listingPublic,searchVisibility} from './listing-billing.service.js';
import { findAsset, isAssetType } from './asset-paths.service.js';
import { Request, Response } from 'express';
import { FirebaseService } from './firebase.service.js';
import { Asset } from '../models/domain.models.js';

export function publicAsset(a:any):any{if(!a)return a;const raw=a.location;const location=raw&&typeof raw==='object'?Object.fromEntries(['city','area','region','country'].filter(k=>typeof raw[k]==='string').map(k=>[k,raw[k]])):{};return {...a,location,siteUrl:siteOrigin(a,String(a.id||''))};}
// Sample without replacement. Check publication in small batches until ten qualify.
async function gdRandomTen(rows:Asset[], allowed:(row:Asset)=>Promise<boolean>):Promise<Asset[]> {
  const candidates=rows.filter(a=>a.published===true && a.status==='active' && a.enabled!==false && !a.deletedAt);
  const selected:Asset[]=[];
  while(candidates.length && selected.length<10){
    const batch:Asset[]=[];
    const count=Math.min(10-selected.length,candidates.length);
    for(let i=0;i<count;i++){
      const index=Math.floor(Math.random()*candidates.length);
      const item=candidates[index]!;
      candidates[index]=candidates[candidates.length-1]!;
      candidates.pop();
      batch.push(item);
    }
    const visible=await Promise.all(batch.map(allowed));
    selected.push(...batch.filter((_,i)=>visible[i]));
  }
  return selected;
}

export class AssetsService {
  readonly calendar:AssetCalendarService;
  constructor(private readonly firebase: FirebaseService) {this.calendar=new AssetCalendarService(firebase);}
  private async accessible(req:Request,a:any,id:string):Promise<boolean>{
    if(!a||!await matchesSite(this.firebase,String(req.headers.host||''),String(a.assetType||a.type),id))return false;
    if(!a.deletedAt&&await listingPublic(this.firebase,a?.assetType||a?.type,id,a))return true;
    const token=/^Bearer\s+(.+)$/i.exec(String(req.headers.authorization||''))?.[1];if(!token)return false;
    try{const u=(req.method==='GET'?gdVerified(req,this.firebase,token)?.identity:undefined)??await this.firebase.auth.verifyIdToken(token);if(a.deletedAt){const p=(await this.firebase.db.ref(`backendusers/${u.uid}`).once('value')).val()||{};return platformAdministrator(u,p);}if(u.uid===a.ownerId)return true;for(const permission of ['content','bookings','customers','payments'] as const)if(await hasAssetPermission(this.firebase,u.uid,String(a.assetType||a.type),id,permission))return true;const p=(await this.firebase.db.ref(`backendusers/${u.uid}`).once('value')).val()||{};return platformAdministrator(u,p);}catch{return false;}
  }
  listingContent = async (req:Request,res:Response) => {
    const type=String(req.params.type), id=String(req.params.id);
    res.setHeader('Cache-Control','no-store');
    if(!isAssetType(type)||!/^[a-zA-Z0-9_-]{1,80}$/.test(id))return res.status(404).json({error:'asset_not_found'});
    const asset=(await this.firebase.db.ref(`assets/${type}/${id}`).once('value')).val();
    if(!asset||asset.deletedAt||!await matchesSite(this.firebase,String(req.headers.host||''),type,id)||!await listingPublic(this.firebase,type,id,asset))return res.status(404).json({error:'asset_not_found'});
    const cms=(await this.firebase.db.ref(`siteContent/${type}/${id}`).once('value')).val()||{};
    const result:Record<string,any>={};
    for(const lang of ['fr','en','es','it','de','nl','ru']){
      if(!cms[lang])continue;
      result[lang]=Object.fromEntries(['homePage','outingsPage','outings','brand','brandTagline','boatPage','boatHighlights','boatHeroImage','boatPhotosConfigured','galleryImages','contactPage','contactInfo','phoneDisplay','phoneRaw'].filter(key=>Object.prototype.hasOwnProperty.call(cms[lang],key)).map(key=>[key,cms[lang][key]]));
    }
    return res.json(result);
  };
  resolveDomain = async (req:Request,res:Response) => {
    res.setHeader('Cache-Control','no-store');
    const scope=await domainScope(this.firebase,String(req.headers.host||''));
    return scope?res.json(scope):res.status(404).json({error:'asset_domain_not_found'});
  };
  list = async (req: Request, res: Response) => {
    const directory=req.query.directory==='1'&&req.query.preview!=='owner'&&!domainAssetId(String(req.headers.host||''));
    const filter=parseAssetSearch(req.query);
    const cached=directory&&!filter.startAt&&!filter.endAt&&process.env.GD_PUBLIC_CATALOG==='true'?catalogRows(this.firebase.db):undefined;
    let rows:Asset[];
    if(cached)rows=cached;
    else{
    const branches=req.query.preview==='owner'?null:gdActiveTypes.filter(t=>!filter.type||filter.type===t);
    const groups=branches?Object.fromEntries(await Promise.all(branches.map(async t=>
      [t,(await this.firebase.db.ref('assets/'+t).once('value')).val()||{}] as const
    ))):(await this.firebase.db.ref('assets').once('value')).val();
    rows = Object.entries(groups || {}).filter(([t])=>isAssetType(t)).flatMap(([t,group]:any) => Object.entries(group || {}).map(([id, value]) => ({ ...(value as object), id, assetType:t }))) as Asset[];
    }
    const scope=domainAssetId(String(req.headers.host||''))?await domainScope(this.firebase,String(req.headers.host||'')):null;
    if(domainAssetId(String(req.headers.host||'')))rows=rows.filter(a=>scope?.assetType===a.assetType&&scope?.assetId===a.id);
    if(req.query.preview==='owner'){
      const token=/^Bearer\s+(.+)$/i.exec(String(req.headers.authorization||''))?.[1];
      if(!token)return res.status(401).json({error:'authentication_required'});
      let uid:string;try{uid=((req.method==='GET'?gdVerified(req,this.firebase,token)?.identity:undefined)??await this.firebase.auth.verifyIdToken(token)).uid;}catch{return res.status(401).json({error:'authentication_required'});}
      rows=rows.filter((a:any)=>a.ownerId===uid);
      res.setHeader('Cache-Control','private, no-store');
    }
    if(filter.type)rows=rows.filter(a=>a.assetType===filter.type);
    // Scope the public directory before sampling, without changing owner or direct access.
    if(req.query.preview!=='owner')rows=rows.filter(a=>gdActiveTypes.includes(a.assetType));
    if(!directory||!req.query.radius)rows=rows.filter(a=>locationMatches(a,filter.location));

    const randomPreview=directory && req.query.discover==='10' && !filter.type && !filter.location &&
      !filter.startAt && !filter.endAt && !req.query.q && !req.query.radius;
    const visible=searchVisibility(this.firebase);
    if(randomPreview){
      rows=await gdRandomTen(rows,a=>visible(a.assetType,String(a.id),a));
    }else{
      rows=(await Promise.all(rows.map(async a=>await visible(a.assetType,String(a.id),a)?a:null))).filter(Boolean) as Asset[];
    }
    if(filter.startAt){
      const legacy=rows.some(a=>a.assetType==='boat')?(await this.firebase.db.ref('bnBookings').once('value')).val()||{}:{};
      rows=(await Promise.all(rows.map(async a=>{
        const bookings=(await this.firebase.db.ref(`bookings/${a.assetType}/${a.id}`).once('value')).val()||{};
        const old=a.assetType==='boat'?Object.values(legacy).filter((b:any)=>!!b&&String(b.assetId||b.boatId||'alegria')===String(a.id)&&(!b.assetType||b.assetType==='boat')).map(legacySearchInterval):[];
        return blocked(a,filter.startAt!,filter.endAt!)||[...Object.values(bookings),...old].some(b=>overlapsSearch(b,filter.startAt,filter.endAt))?null:a;
      }))).filter(Boolean) as Asset[];
    }
    if(directory){
      res.setHeader('Cache-Control','no-store');
      const result=await gdDiscovery(this.firebase,rows,req.query,filter.location);
      if(result.error)return res.status(result.error==='geoUnavailable'?503:400).json({error:result.error});
      return res.json((result.items||[]).map((a:any)=>{
        const x=publicAsset(a);
        return {id:x.id,assetType:x.assetType,name:x.name,enabled:x.enabled,published:x.published,status:x.status,location:x.location,siteUrl:x.siteUrl,discovery:x.discovery,
         headline:x.headline,description:x.description,media:{cover:x.media?.cover,hero:x.media?.hero,gallery:x.media?.gallery?.slice?.(0,1)},
         pricing:{basePrice:x.pricing?.basePrice,pricingUnit:x.pricing?.pricingUnit,currency:x.pricing?.currency},
         translations:Object.fromEntries(Object.entries<any>(x.translations||{}).map(([k,v])=>[k,{name:v?.name,headline:v?.headline,description:v?.description}]))};
      }));
    }
    return res.json(rows.map(publicAsset));
  };
  get = async (req: Request, res: Response) => {
    const id = String(req.params.id);
    const asset = await findAsset(this.firebase,id);
    return asset && await this.accessible(req,asset,id) ? res.json(publicAsset({ id, ...asset })) : res.status(404).json({ error: 'asset_not_found' });
  };
  assetTypes = async (_req: Request, res: Response) => {
    const snap = await this.firebase.db.ref('assetTypes').once('value');
    const data=snap.val()||{};
    if(Array.isArray(data))return res.json(data.filter((v:any)=>gdActiveTypes.includes(typeof v==='string'?v:v?.assetType||v?.type||v?.id)));
    return res.json(Object.fromEntries(Object.entries(data).filter(([k])=>gdActiveTypes.includes(k))));
  };
  faqs = async (req: Request, res: Response) => {
    const assetId = String(req.params.assetId);
    const asset = await findAsset(this.firebase,assetId);
    if(!asset||!await this.accessible(req,asset,assetId))return res.status(404).json({error:'asset_not_found'});
    const snap=await this.firebase.db.ref(`faqs/${asset.assetType}/${assetId}`).once('value');
    return res.json(Object.values(snap.val()||{}));
  };
  listByType = async (req: Request, res: Response) => {
    if(!gdActiveTypes.includes(String(req.params.type||'').toLowerCase()))return res.json([]);
    const type = String(req.params.type || '').toLowerCase();
    const snap = await this.firebase.db.ref(`assets/${type}`).once('value');
    let rows = Object.entries(snap.val() || {})
      .map(([id, value]) => ({ ...(value as object), id, assetType:type }) as Asset)
      .filter((a) => String(a.assetType || (a as any).type || '').toLowerCase() === type)
      .filter((a) => a.enabled !== false && a.published !== false && a.status !== 'disabled');
    if(domainAssetId(String(req.headers.host||''))){const scope=await domainScope(this.firebase,String(req.headers.host||''));rows=rows.filter(a=>scope?.assetType===type&&scope?.assetId===a.id);}
    const visible=searchVisibility(this.firebase);
    rows = (await Promise.all(rows.map(async a=>(await visible(type,String(a.id),a))?a:null))).filter(Boolean) as Asset[];
    return res.json(rows.map(publicAsset));
  };
  getByScope = async (req: Request, res: Response) => {
    const type = String(req.params.type || '').toLowerCase();
    const id = String(req.params.id || '');
    const asset = await findAsset(this.firebase,id,type);
    if (!asset || !await this.accessible(req,asset,id)) return res.status(404).json({ error: 'asset_not_found' });
    if (String(asset.assetType || asset.type || '').toLowerCase() !== type) return res.status(404).json({ error: 'asset_not_found' });
    return res.json(publicAsset({ id, ...asset }));
  };
  outingsByScope = async (req: Request, res: Response) => {
    const type = String(req.params.type || '').toLowerCase();
    const id = String(req.params.id || '');
    const asset=await findAsset(this.firebase,id,type);if(!asset||!await this.accessible(req,asset,id))return res.status(404).json({error:'asset_not_found'});
    const snap = await this.firebase.db.ref(`bnOutings/${type}/${id}`).once('value');
    return res.json(snap.val() || {});
  };

}

// GoDirect Focus 6c active categories
