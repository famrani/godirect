import {gdFrance,postal11e} from './gd-postcodes.js';
import https from 'node:https';
import {gdActiveTypes as gdActiveTypes11} from './asset-paths.service.js';
import {lookup} from 'node:dns/promises';
import {Request,Response} from 'express';
import {FirebaseService} from './firebase.service.js';
import {requireUser} from './stripe-auth.service.js';
const fail=(status:number,error:string)=>Object.assign(new Error(error),{status});
const suffix=(host:string,root:string)=>host===root||host.endsWith('.'+root);
export function listingUrl(raw:unknown){
 let u:URL;try{u=new URL(String(raw));}catch{throw fail(400,'import_invalid_url');}
 if(u.protocol!=='https:'||u.username||u.password||(u.port&&u.port!=='443')||u.href.length>2048)throw fail(400,'import_invalid_url');
 const h=u.hostname.toLowerCase();let provider='';
 if(suffix(h,'clickandboat.com'))provider='clickandboat';
 if(['airbnb.com','airbnb.fr','airbnb.co.uk','airbnb.es','airbnb.it','airbnb.de'].some(x=>suffix(h,x)))provider='airbnb';
 if(suffix(h,'booking.com'))provider='booking';
 if(suffix(h,'lacentrale.fr'))provider='lacentrale';
 if(suffix(h,'leboncoin.fr'))provider='leboncoin';
 if(suffix(h,'seloger.com'))provider='seloger';
 if(!provider)throw fail(400,'import_unsupported_provider');
 if(provider==='airbnb'&&!/^\/rooms\/[0-9]+(?:\/|$)/.test(u.pathname))throw fail(400,'import_listing_url_required');
 if(provider==='booking'&&!/^\/hotel\//.test(u.pathname))throw fail(400,'import_listing_url_required');
 if(provider==='clickandboat'&&(u.pathname==='/'||u.pathname.length<12))throw fail(400,'import_listing_url_required');
 if(provider==='lacentrale'&&!/^\/auto-occasion-annonce-[0-9]+\.html$/.test(u.pathname))throw fail(400,'import_listing_url_required');
 if(provider==='leboncoin'&&!/^\/(?:ad\/)?[a-z_]+\/[0-9]+(?:\.htm)?\/?$/.test(u.pathname))throw fail(400,'import_listing_url_required');
 if(provider==='seloger'&&!/^\/annonces\/(?:locations|location|achat|vente|locations-vacances)\/.+\/[0-9]+\.htm(?:l)?\/?$/.test(u.pathname))throw fail(400,'import_listing_url_required');
 let assetType=provider==='clickandboat'?'boat':provider==='lacentrale'?'car':'property';
 if(provider==='leboncoin'){const category=u.pathname.split('/').filter(Boolean)[u.pathname.startsWith('/ad/')?1:0];if(category==='voitures')assetType='car';else if(['nautisme','locations_de_bateaux'].includes(category))assetType='boat';else if(['parkings','parking'].includes(category))assetType='parking';}
 if(provider==='seloger'&&/\/(?:parking|parkings|garage|garages)(?:\/|$)/i.test(u.pathname))assetType='parking';
 u.search='';u.hash='';return{url:u,provider,assetType};
}
export function publicIpv4(ip:string){const v=ip.split('.').map(Number);if(v.length!==4||v.some(n=>!Number.isInteger(n)||n<0||n>255))return false;const[a,b,c]=v;return !(a===0||a===10||a===127||a>=224||(a===100&&b>=64&&b<=127)||(a===169&&b===254)||(a===172&&b>=16&&b<=31)||(a===192&&(b===168||b===0||b===88))||(a===198&&(b===18||b===19||(b===51&&c===100)))||(a===203&&b===0&&c===113));}
const mediaRoots=['static1.clickandboat.com','static2.clickandboat.com','static3.clickandboat.com','cdn.clickandboat.com','images.clickandboat.com','a0.muscache.com','a1.muscache.com','a2.muscache.com','cf.bstatic.com','photo.lacentrale.fr','img.leboncoin.fr','v.seloger.com','mms.seloger.com'];
export function photoUrl(raw:unknown){let u:URL;try{u=new URL(String(raw));}catch{throw fail(400,'import_invalid_photo');}if(u.protocol!=='https:'||u.username||u.password||(u.port&&u.port!=='443')||u.href.length>4096||!mediaRoots.includes(u.hostname))throw fail(400,'import_invalid_photo');return u;}
async function download(url:URL,photo=false,hops=0,guest=false):Promise<{body:Buffer,type:string}>{
 let dnsTimer:ReturnType<typeof setTimeout>|undefined;const records=await Promise.race([lookup(url.hostname,{all:true,family:4}),new Promise<never>((_resolve,reject)=>{dnsTimer=setTimeout(()=>reject(fail(504,'import_timeout')),7000);})]).finally(()=>{if(dnsTimer)clearTimeout(dnsTimer);});if(!records.length||records.some(x=>!publicIpv4(x.address)))throw fail(400,'import_network_denied');
 const max=photo?12*1024*1024:2*1024*1024;
 return new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>req.destroy(fail(504,'import_timeout')),9000);
  const req=https.get(url,{agent:false,family:4,lookup:((_h:any,_o:any,cb:any)=>cb(null,records[0].address,4)) as any,headers:{'User-Agent':'GoDirect-ListingImport/1.0','Accept':photo?'image/jpeg,image/png,image/webp':'text/html','Accept-Encoding':'identity'}},res=>{
   const status=res.statusCode||0;
   if([301,302,303,307,308].includes(status)){clearTimeout(timer);res.resume();if(hops>=2||!res.headers.location){reject(fail(422,'import_redirect_blocked'));return;}try{const next=new URL(res.headers.location,url);if(photo)photoUrl(next.href);else{const a=listingUrl(url.href),b=listingUrl(next.href);if(a.provider!==b.provider)throw fail(422,'import_redirect_blocked');}if(guest){res.destroy();guestSource11(next.href);}download(next,photo,hops+1,guest).then(resolve,reject);}catch(e){reject(e);}return;}
   if(guest&&status!==200){clearTimeout(timer);res.destroy();reject(fail(422,'import_page_unavailable'));return;}const type=String(res.headers['content-type']||'').split(';')[0].toLowerCase();
   if(status!==200||(!photo&&!['text/html','application/xhtml+xml'].includes(type))||(photo&&!['image/jpeg','image/png','image/webp'].includes(type))||res.headers['content-encoding']&&res.headers['content-encoding']!=='identity'){clearTimeout(timer);res.resume();reject(fail(422,'import_page_unavailable'));return;}
   if(Number(res.headers['content-length'])>max){req.destroy(fail(413,'import_too_large'));return;}
   const chunks:Buffer[]=[];let size=0;
   res.on('data',(chunk:Buffer)=>{size+=chunk.length;if(size>max)req.destroy(fail(413,'import_too_large'));else chunks.push(chunk);});
   res.on('error',reject);res.on('aborted',()=>reject(fail(422,'import_page_unavailable')));res.on('end',()=>{clearTimeout(timer);resolve({body:Buffer.concat(chunks),type});});
  });req.on('error',e=>{clearTimeout(timer);reject(e);});
 });
}
function plain(v:any,max=10000):string{return typeof v==='string'?v.replace(/<[^>]*>/g,' ').replace(/&quot;/g,'"').replace(/&#39;|&apos;/g,"'").replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/\s+/g,' ').trim().slice(0,max):'';}
function attrs(tag:string){const out:Record<string,string>={};for(const m of tag.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g))out[m[1].toLowerCase()]=m[2]??m[3];return out;}
function details11e(html:string,kind:string,listing:any,a:any,meta:Record<string,string>,name:string,description:string,p:Record<string,any>){
 const addr=listing.address||a.address||{};
 const country=plain(typeof addr.addressCountry==='string'?addr.addressCountry:addr.addressCountry?.name,80);
 const loc={city:plain(addr.addressLocality,120),country:/^(fr|fra)$/i.test(country)?'France':country,postcode:'',area:''};
 if(!['property','boat'].includes(kind))return loc;
 const body=html.split(/<main\b[^>]*>/i,2)[1]?.split(/<\/main>|<footer\b|similar listings|autres logements|annonces similaires|other boats|bateaux similaires/i,1)[0]||'';
 const visible=plain(body.slice(0,200000).replace(/<(script|style|noscript)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,' '),12000);
 const text=[name,description,plain(meta.description),plain(meta['og:description']),visible].join(' · ').replace(/&nbsp;|&#160;|&#xA0;/gi,' ').replace(/\s+/g,' ');
 const unique=(rx:RegExp)=>{const values=new Set(Array.from(text.matchAll(rx),m=>m[1].trim()));return values.size===1?Array.from(values)[0]:'';};
 function count(key:string,pattern:string,raw?:any){
  const value=raw?.value??raw?.maxValue??raw;
  const found=value??unique(new RegExp('(?<![0-9.,–-])\\b(\\d{1,3}(?:[.,]5)?)\\s*(?:'+pattern+')\\b','giu'));
  const n=Number(String(found).replace(',','.'));
  if(found!==''&&n>=0&&n<=500&&(Number.isInteger(n)||key==='bathrooms'&&Number.isInteger(n*2)))p[key]=n;
 }
 if(kind==='property'){
  count('guests','voyageurs?|personnes?|guests?|people',a.occupancy??listing.occupancy);
  count('bedrooms','chambres?|bedrooms?',a.numberOfBedrooms??listing.numberOfBedrooms);
  count('beds','lits?|beds?',a.numberOfBeds??listing.numberOfBeds);
  count('bathrooms','salles? de bains?|sdb|bathrooms?|baths?',a.numberOfBathroomsTotal??listing.numberOfBathroomsTotal);
  const size=a.floorSize??listing.floorSize;
  delete p.surfaceM2;
  const metric=/^(MTK|m2|m²|sqm|square met(?:er|re)s?)$/i.test(size?.unitCode||size?.unitText||'');
  const area=metric?size.value:unique(/\b(\d{1,4}(?:[.,]\d+)?)\s*(?:m²|m2\b|sqm\b|mètres carrés)(?!\s*(?:de |of )?(?:terrain|jardin|piscine|terrasse|garden|pool|land|balcon|parcelle|extérieur))/gi);
  const n=Number(String(area).replace(',','.'));if(n>0&&n<=10000)p.surfaceM2=n;
  function clock(key:string,raw:any,label:string){
   const time=raw||unique(new RegExp('(?:'+label+')\\s*(?:[:：]\\s*)?(?:(?:après|avant|à partir de|à|after|from|by|before)\\s*)?(\\d{1,2}(?:(?:\\s*h\\s*|:)\\d{0,2})?\\s*(?:am|pm)?)','gi'));
   const m=/^(\d{1,2})(?:\s*([:h])\s*(\d{2})?)?(?:\:\d{2})?\s*(am|pm)?$/i.exec(String(time).trim());
   if(!m||(!m[2]&&!m[4])||(m[2]===':'&&!m[3]))return;
   let h=Number(m[1]);const min=Number(m[3]||0);
   if(min>59||h>23||(m[4]&&(h>12||!h)))return;
   if(m[4])h=h%12+(m[4].toLowerCase()==='pm'?12:0);
   p[key]=String(h).padStart(2,'0')+':'+String(min).padStart(2,'0');
  }
  clock('checkIn',listing.checkinTime||a.checkinTime,'arrivée|check[ -]?in');
  clock('checkOut',listing.checkoutTime||a.checkoutTime,'départ|check[ -]?out');
 }else{
  count('capacity','passagers?|personnes?|passengers?|people|guests?',listing.occupancy??listing.seatingCapacity);
  const type=plain(listing.boatType,80)||/\b(catamaran(?: à voile| à moteur)?|voilier|semi-rigide|bateau à moteur|motor yacht|sailboat|motorboat|yacht)\b/i.exec(name)?.[1];
  if(type)p.boatType=type;
  const port=plain(listing.departurePort?.name||listing.departurePort,100)||unique(/(?:port de départ|departure port|home port)\s*:\s*([\p{L}\d ’'–-]{2,80})(?=[·,.;|]|$)/giu);
  if(port)p.departurePort=port;
 }
 const area=plain(addr.addressNeighborhood||addr.neighborhood,100)||unique(/(?:quartier|neighbou?rhood)\s*:\s*([\p{L} ’'-]{2,60})(?=[·,.;|]|$)/giu);
 if(area)loc.area=area;
 const cp=String(addr.postalCode||'').trim();
 if(!loc.city){
  const place=unique(/(?:au c(?:œ|oe)ur de |située? à |(?:maison|villa|appartement|logement entier|chambre) à |localisation\s*:\s*|located in |ville\s*:\s*)([\p{L} ’'-]{2,65})(?=[·,.;|]|$)/giu);
  if(place&&(!loc.country||gdFrance(loc.country))&&postal11e(place,cp))loc.city=place;
 }
 if(loc.city&&gdFrance(loc.country)){
  loc.postcode=postal11e(loc.city,cp);
  if(loc.postcode)loc.country='France';
 }else if(loc.country&&/^[\w -]{3,12}$/.test(cp))loc.postcode=cp;
 return loc;
}
export function extractListing(html:string,provider:string,assetType:string){
 const nodes:any[]=[];let visited=0;const visit=(v:any,depth=0)=>{if(!v||typeof v!=='object'||depth>12||++visited>2500)return;if(!Array.isArray(v))nodes.push(v);for(const x of Object.values(v))if(x&&typeof x==='object')visit(x,depth+1);};
 for(const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)){if(attrs(m[1]).type?.toLowerCase()!=='application/ld+json')continue;try{visit(JSON.parse(m[2]));}catch{}}
 const types=(n:any)=>[].concat(n['@type']||[]).join(' ');
 const listing=nodes.find(n=>/VacationRental|Apartment|House|Boat|Vehicle|Car|Product|Accommodation|HotelRoom/.test(types(n)))||{};
 const accommodation=(Array.isArray(listing.containsPlace)?listing.containsPlace[0]:listing.containsPlace)||listing;const meta:Record<string,string>={};
 for(const m of html.matchAll(/<meta\b[^>]*>/gi)){const a=attrs(m[0]);if(a.property||a.name)meta[a.property||a.name]=a.content||'';}
 const name=plain(listing.name||meta['og:title']||(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)||[])[1],120);
 const description=plain(listing.description||meta['og:description']||meta.description,10000);
 const properties:Record<string,any>={}; // Focus 11e
 const number=(v:any,max=10000)=>{const n=Number(typeof v==='object'?v?.value:v);return Number.isFinite(n)&&n>0&&n<=max?n:undefined;};
 if(assetType==='car'){for(const [key,value]of Object.entries({brand:typeof listing.brand==='string'?listing.brand:listing.brand?.name,model:listing.model,seats:listing.vehicleSeatingCapacity||listing.seatingCapacity})){if(key==='seats'){const n=number(value);if(n!==undefined)properties.seats=n;}else{const v=plain(value,120);if(v)properties[key]=v;}}}
 const mapping=assetType==='property'?{bedrooms:accommodation.numberOfBedrooms,bathrooms:accommodation.numberOfBathroomsTotal,beds:accommodation.numberOfBeds,guests:accommodation.occupancy,surfaceM2:accommodation.floorSize}:{capacity:listing.occupancy||listing.seatingCapacity};
 for(const [k,v] of Object.entries(mapping)){const n=number(v);if(n!==undefined)properties[k]=n;}
 const images:any[]=([] as any[]).concat(listing.image||[],listing.photo||[],meta['og:image']||[],meta['twitter:image']||[]);const photos:string[]=[];
 for(const image of images){try{const value=photoUrl(typeof image==='string'?image:image?.contentUrl||image?.url).href;if(!photos.includes(value))photos.push(value);}catch{}}
 const offer=Array.isArray(listing.offers)?listing.offers[0]:listing.offers;const price=number(offer?.price,1000000000);
 const amenities=[].concat(accommodation.amenityFeature||[]).filter((x:any)=>x?.value!==false).map((x:any)=>plain(x?.name,100)).filter(Boolean).slice(0,40);
 const aggregate=listing.aggregateRating;
 const score=Number(aggregate?.ratingValue), maximum=Number(aggregate?.bestRating??5);
 const count=Number(aggregate?.reviewCount??aggregate?.ratingCount);
 const reviewScore=score>0&&maximum>0&&Number.isFinite(maximum)&&score<=maximum&&Number.isSafeInteger(count)&&count>0?{score,maximum,count}:null;
 return{reviewScore,assetType,name,description,location:details11e(html,assetType,listing,accommodation,meta,name,description,properties),properties,photos:photos.slice(0,20),amenities,referencePrice:price?{amount:price,currency:plain(offer?.priceCurrency,5)}:null,provider};
}

// Focus 11a. Public, read-only metadata. No file proxy or database access.
function guestSource11(raw:unknown){
 if(typeof raw!=='string'||raw.length>4096)throw fail(400,'import_invalid_url');
 const s=listingUrl(raw.split(/[?#]/)[0]);
 const h=s.url.hostname.replace(/^www\./,'');
 const path=s.url.pathname;
 const ok=s.provider==='airbnb'
  ? ['airbnb.fr','airbnb.com','airbnb.co.uk','airbnb.es','airbnb.it','airbnb.de'].includes(h)&&/^\/rooms\/\d{1,24}\/?$/.test(path)
  : s.provider==='clickandboat'&&h==='clickandboat.com'&&/^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?(?:location-bateau|boat-rental)\/(?:[a-z0-9_%.-]+\/){1,5}[a-z0-9_%.-]+-[a-z0-9]{4,}\/?$/i.test(path);
 if(!ok||/%(?:2f|5c|00|2e)/i.test(path))throw fail(400,'import_listing_url_required');
 return s;
}
let active11=0,period11=0,total11=0;
const requests11=new Map<string,number>();
export async function guestPreview11(req:Request,res:Response){
 res.setHeader('Cache-Control','private, no-store');
 if(!req.is('application/json')||req.body?.rightsConfirmed!==true||req.get('X-GD-Preview')!=='1'||req.get('Sec-Fetch-Site')==='cross-site')
  return res.status(403).json({error:'import_rights_required'});
 let s:ReturnType<typeof guestSource11>;
 try{s=guestSource11(req.body.url);}catch{return res.status(400).json({error:'import_listing_url_required'});}
 if(!gdActiveTypes11.includes(s.assetType))return res.status(422).json({error:'inactive_type'});
 const now=Date.now();
 if(now-period11>=60000){period11=now;requests11.clear();total11=0;}
 const key=req.ip||req.socket.remoteAddress||'unknown',n=requests11.get(key)||0;
 if(active11>=4||total11>=60||n>=10)return res.status(429).json({error:'import_rate_limited'});
 requests11.set(key,n+1);total11++;active11++;
 try{
  const {body}=await download(s.url,false,0,true);
  const draft=extractListing(body.toString('utf8'),s.provider,s.assetType);
  if(!draft.name||/captcha|access denied|just a moment|robot check|verify you are human|^airbnb$|attention required/i.test(draft.name))
   throw Error('unavailable');
  draft.photos=draft.photos.filter(p=>s.provider==='airbnb'?new URL(p).hostname.endsWith('.muscache.com'):new URL(p).hostname.endsWith('.clickandboat.com'));
  const {name,description,location,photos,properties,amenities}=draft;
  return res.json({sourceUrl:s.url.href,draft:{assetType:s.assetType,provider:s.provider,name,description,location,photos,properties,amenities}});
 }catch{return res.status(422).json({error:'import_page_unavailable'});}
 finally{active11--;}
}

export class ListingImportService{
 private users=new Map<string,{at:number,count:number,active:boolean}>();
 constructor(private firebase:FirebaseService){}
 private async authorized(req:Request,uid?:string){uid??=await requireUser(req,this.firebase);const now=Date.now();if(this.users.size>1000)for(const[k,v]of this.users)if(now-v.at>60000&&!v.active)this.users.delete(k);let entry=this.users.get(uid);if(!entry||now-entry.at>60000&&!entry.active){entry={at:now,count:0,active:false};this.users.set(uid,entry);}if(entry.active||++entry.count>25)throw fail(429,'import_rate_limited');entry.active=true;return entry;}
 preview=async(req:Request,res:Response)=>{const entry=await this.authorized(req);try{if(req.body?.rightsConfirmed!==true)throw fail(400,'import_rights_required');const source=listingUrl(req.body?.url);const pasted=String(req.body?.text||'').trim();if(pasted.length>30000)throw fail(400,'import_text_too_long');let html='',fallback=false;try{if(!pasted){html=(await download(source.url)).body.toString('utf8');}}catch{fallback=true;}
 const selected=String(req.body?.assetType||'');if(selected&&!['boat','car','property','parking','pool'].includes(selected))throw fail(400,'import_invalid_asset_type');const draft=extractListing(html,source.provider,source.provider==='leboncoin'&&selected?selected:source.assetType);if(pasted){const lines=pasted.split(/\r?\n/).map(x=>x.trim()).filter(Boolean);draft.name=plain(lines.shift()||'',120);draft.description=plain(lines.join('\n'),10000);draft.location=details11e('',draft.assetType,{},{},{},draft.name,draft.description,draft.properties);}
 res.setHeader('Cache-Control','no-store');return res.json({draft,sourceUrl:source.url.href,needsManualInput:fallback||!draft.name||!draft.description,requiresPriceConfirmation:true,requiresPhotoRights:true});
 }finally{entry.active=false;}};
 reviews=async(req:Request,res:Response)=>{
  const uid=await requireUser(req,this.firebase);
  const {type,id}=req.params;
  if(!['boat','car','property','parking','pool'].includes(String(type))||!/^[-a-zA-Z0-9_]{1,180}$/.test(String(id)))throw fail(404,'listing_not_found');
  const path=`assets/${type}/${id}`;
  const asset=(await this.firebase.db.ref(path).once('value')).val();
  if(asset?.ownerId!==uid||asset.deletedAt)throw fail(404,'listing_not_found');
  if(req.body?.rightsConfirmed!==true)throw fail(400,'import_rights_required');
  const source=listingUrl(req.body?.url);
  const entry=await this.authorized(req,uid);
  try{
   const html=(await download(source.url)).body.toString('utf8');
   const draft=extractListing(html,source.provider,source.assetType);
   if(!draft.reviewScore)throw fail(422,'import_reviews_unavailable');
   const record={sourceUrl:source.url.href,...draft.reviewScore,ownerId:uid};
   await this.firebase.db.ref(`externalListingReviews/${type}/${id}/sources/${uid}/${source.provider}`).set(record);
   res.json(record);
  }finally{entry.active=false;}
 };
 photo=async(req:Request,res:Response)=>{const entry=await this.authorized(req);try{if(req.body?.rightsConfirmed!==true)throw fail(400,'import_rights_required');const result=await download(photoUrl(req.body?.url),true);const b=result.body;const valid=result.type==='image/jpeg'?b[0]===255&&b[1]===216&&b[2]===255:result.type==='image/png'?b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])):b.subarray(0,4).toString()==='RIFF'&&b.subarray(8,12).toString()==='WEBP';if(!valid)throw fail(422,'import_invalid_photo');res.setHeader('Cache-Control','no-store');return res.type(result.type).send(b);}finally{entry.active=false;}};
}
