import {gdActiveTypes} from './asset-paths.service.js';
import {siteAssets} from './gd-indexed.js';
import {listingUrl} from './listing-import.js';
import {clickAndBoatReviewDisplay,listingReviewCards,ratingSummary} from './workspace-feedback.js';
import {listingPublic} from './listing-billing.service.js';
import {domainAssetId} from './asset-domain.js';
const types=['boat','car','pool','property','parking'];
const esc=(v:unknown)=>String(v??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]!));
function storefrontPrice(asset:any,type:string){
 const pricing=asset.pricing;
 const amount=Number(pricing?.basePrice);
 if(!Number.isFinite(amount)||amount<=0)return null;
 const configuredUnit=pricing?.pricingUnit;
 const unit=['hour','day','night'].includes(configuredUnit)?configuredUnit:type==='property'?'night':'day';
 const currency=String(pricing?.currency||'EUR').toUpperCase();
 const variesByDate=Object.values<any>(asset.calendarDays||{}).some(day=>typeof day?.rate==='number'&&day.rate!==amount);
 return {amount,unit,currency:/^[A-Z]{3}$/.test(currency)?currency:'EUR',variesByDate};
}
function storefrontRatings(sources:any,uid:string,hasClickAndBoat:boolean){
 const ratings=[];
 for(const [provider,row] of Object.entries<any>(sources||{})){
  if(row?.ownerId!==uid||(provider==='clickandboat'&&hasClickAndBoat))continue;
  const rated=Number.isFinite(row.score)&&Number.isFinite(row.maximum)&&row.score>0&&row.score<=row.maximum&&Number.isSafeInteger(row.count)&&row.count>0;
  const comments=Array.isArray(row.comments)?row.comments.slice(0,20).filter((v:any)=>typeof v?.text==='string'&&v.text.trim()).map((v:any)=>({
   text:v.text.slice(0,2000),date:typeof v.date==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v.date)?v.date:'',
   score:Number.isFinite(v.score)&&v.score>0&&v.score<=v.maximum?v.score:null,maximum:Number.isFinite(v.maximum)?v.maximum:null
  })):[];
  if(!rated&&!comments.length)continue;
  try{
   const source=listingUrl(row.sourceUrl);
   if(source.provider===provider)ratings.push({provider,sourceUrl:source.url.href,comments,...(rated?{score:row.score,maximum:row.maximum,count:row.count}:{})});
  }catch{/* Ignore obsolete or invalid review sources. */}
 }
 return ratings;
}
async function resolveSite(store:any,slug:string){
  const read=async(p:string)=>(await store.db.ref(p).once('value')).val();
  const alias=await read('assetPrefixes/'+slug),assets=await siteAssets(store,alias,gdActiveTypes);
  const all=types.flatMap(type=>Object.entries<any>(assets?.[type]||{}).map(([id,a])=>({id,type,a})));
  const anchor=alias&&assets?.[alias.assetType]?.[alias.assetId];
  const owners=new Set(all.filter(x=>x.id===slug||x.a.prefix===slug).map(x=>x.a.ownerId).filter(Boolean));
  const uid=alias?(alias.ownerId&&(!anchor||anchor.ownerId===alias.ownerId)?alias.ownerId:anchor?.ownerId===alias.ownerId?anchor?.ownerId:null):owners.size===1?[...owners][0]:null;
  return {read,all,uid,alias};
}
export async function ownerContactRecipient(store:any,slug:string):Promise<string|null>{
 const {read,uid}=await resolveSite(store,slug);
 if(!uid)return null;
 if(await read('gdVisibility/sites/'+uid+'/hidden'))return null;
 const email=await read('owners/'+uid+'/publicContact/email');
 return typeof email==='string'?email.trim():null;
}
export function installOwnerStorefront(app:any,store:any){
 app.use(async(req:any,res:any,next:any)=>{try{
  if(!['GET','HEAD'].includes(req.method))return next();
  const slug=domainAssetId(req.hostname), path=req.path;
  if(!slug)return next();
  if(path==='/')return next();
  if(path!=='/api/site-home'&&path!=='/api/site-contact'&&!path.startsWith('/bien/'))return next();
  res.set('Cache-Control','no-store');
  const {read,all,uid,alias}=await resolveSite(store,slug);
  if(uid&&await read('gdVisibility/sites/'+uid+'/hidden'))return res.status(404).json({error:'site_unavailable'});
  if(path==='/api/site-contact'){
   const contact=uid?await read('owners/'+uid+'/publicContact'):null;
   const field=(key:string)=>typeof contact?.[key]==='string'?contact[key].trim():'';
   return res.json({email:field('email'),phone:field('phone'),address:field('address')});
  }
  if(!uid)return res.status(404).send('Site introuvable.');
  const page=(title:string,body:string)=>res.type('html').send(`<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)} · ${esc(slug)}</title><style>body{margin:0;background:#f8f6f1;color:#173b36;font:1rem/1.6 system-ui}header,main,footer{max-width:66rem;margin:auto;padding:1rem}header,footer{display:flex;flex-wrap:wrap;justify-content:space-between;gap:1rem;border-bottom:1px solid #d2dcd4}a{color:#165853}article{background:white;border-radius:12px;padding:1.2rem}section{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,16rem),1fr));gap:1rem}nav{display:flex;flex-wrap:wrap;gap:1rem}main{min-height:55vh}p{white-space:pre-line}</style><header><a href="/"><strong>${esc(slug)}</strong></a><nav><a href="/">Les biens</a><a href="/account/bookings">Mes réservations</a><a href="/contact">Contact</a></nav></header><main><h1>${esc(title)}</h1>${body}</main><footer><span>© ${new Date().getFullYear()} ${esc(slug)}.godirect.fr powered by <a href="https://godirect.fr">GoDirect.fr</a></span><nav><a href="https://godirect.fr/legal">Conditions générales</a><a href="https://godirect.fr/faq">FAQ</a><a href="/contact">Nous contacter</a></nav></footer></html>`);
  const rows=all.filter(x=>gdActiveTypes.includes(x.type)&&x.a.ownerId===uid&&!x.a.deletedAt);
  const photo=(a:any)=>{const raw=a.media?.cover||a.media?.gallery?.[0],v=typeof raw==='string'?raw:raw?.path||'';return typeof v==='string'&&/^assets\/[\w/ .-]+$/.test(v)&&!v.includes('..')?'<img loading="lazy" alt="" style="width:100%;max-height:20rem;object-fit:cover;border-radius:8px" src="/api/media/object?path='+esc(encodeURIComponent(v))+'">':'';};
  const detail=(x:any)=>'/bien/'+encodeURIComponent(x.type)+'/'+encodeURIComponent(x.id);
  if(path==='/api/site-home'){const home=await read('owners/'+uid+'/siteHome')||{};const cards=await Promise.all(rows.map(async x=>{if(!await listingPublic(store,x.type,x.id,x.a))return null;const [feedback,external,sources]=await Promise.all([read('backendfeedbacks/'+x.type+'/'+x.id).catch(()=>null),read('externalListingReviews/'+x.type+'/'+x.id+'/clickandboat').catch(()=>null),read('externalListingReviews/'+x.type+'/'+x.id+'/sources/'+uid).catch(()=>null)]);const reviews=listingReviewCards(feedback,uid);const image=photo(x.a).match(/src="([^"]+)"/)?.[1];return {name:x.a.name,city:x.a.location?.city||'',headline:x.a.headline||'',image:image||'',base:'/'+encodeURIComponent(x.type)+'/'+encodeURIComponent(x.id),type:x.type,id:x.id,price:storefrontPrice(x.a,x.type),externalRatings:storefrontRatings(sources,uid,!!clickAndBoatReviewDisplay(external)),reviews,rating:ratingSummary(reviews),clickAndBoat:clickAndBoatReviewDisplay(external)};}));const published=cards.filter(Boolean);const featuredCard=published.find(card=>card?.type===alias?.assetType&&card?.id===alias?.assetId&&card?.image)||published.find(card=>card?.image)||null;return res.json({title:home.title||slug,intro:home.intro||'',coverImage:home.coverImage||'',cards:published,featuredCard});}
  const x=rows.find(r=>detail(r)===path);if(!x||!await listingPublic(store,x.type,x.id,x.a))return res.sendStatus(404);
  return page((String(x.a.name||'')),`<article>${photo(x.a)}<p>${esc((String(x.a.description||'')))}</p><a href="/${encodeURIComponent(x.type)}/${encodeURIComponent(x.id)}/home">Disponibilités et réservation sur GoDirect</a></article>`);
 }catch(e){next(e);}});
}

// GoDirect Focus 6c active categories
