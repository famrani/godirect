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
 const host=h.replace(/^www\./,'');
 if(['booking.com','m.booking.com'].includes(host))provider='booking';
 if(['samboat.fr','samboat.com'].includes(host))provider='samboat';
 if(host==='abritel.fr')provider='abritel';
 if(host==='vrbo.com')provider='vrbo';
 if(extra11v(provider)){
  const path=u.pathname;
  const valid=provider==='booking'?/^\/hotel\/[a-z]{2}\/[a-z0-9%._~-]+\.html\/?$/i:
   provider==='samboat'?/^\/(?:location-bateau|boat-rental)\/(?:[a-z0-9%._~-]+\/){1,4}\d{1,15}\/?$/i:
   provider==='abritel'?/^\/location-vacances\/p\d{3,15}[a-z]{0,4}\/?$/i:
   /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?(?:holiday-rental|vacation-rental|location-vacances)?\/?p?\d{3,15}[a-z]{0,4}\/?$/i;
  if(!valid.test(path)||/%(?:2f|5c|00|2e)/i.test(path))throw fail(400,'import_listing_url_required');
 }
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
 let assetType=['clickandboat','samboat'].includes(provider)?'boat':provider==='lacentrale'?'car':'property';
 if(provider==='leboncoin'){const category=u.pathname.split('/').filter(Boolean)[u.pathname.startsWith('/ad/')?1:0];if(category==='voitures')assetType='car';else if(['nautisme','locations_de_bateaux'].includes(category))assetType='boat';else if(['parkings','parking'].includes(category))assetType='parking';}
 if(provider==='seloger'&&/\/(?:parking|parkings|garage|garages)(?:\/|$)/i.test(u.pathname))assetType='parking';
 u.search='';u.hash='';return{url:u,provider,assetType};
}
export function publicIpv4(ip:string){const v=ip.split('.').map(Number);if(v.length!==4||v.some(n=>!Number.isInteger(n)||n<0||n>255))return false;const[a,b,c]=v;return !(a===0||a===10||a===127||a>=224||(a===100&&b>=64&&b<=127)||(a===169&&b===254)||(a===172&&b>=16&&b<=31)||(a===192&&(b===168||b===0||b===88))||(a===198&&(b===18||b===19||(b===51&&c===100)))||(a===203&&b===0&&c===113));}
const gallery11v:Record<string,string[]>={
 samboat:['cdn.samboat.fr','cdn.samboat.com','static.samboat.fr','images.samboat.com','www.samboat.fr','www.samboat.com'],
 abritel:['images.trvl-media.com','media.vrbo.com','images.homeaway.com'],
 vrbo:['images.trvl-media.com','media.vrbo.com','images.homeaway.com'],
 booking:['cf.bstatic.com','cf2.bstatic.com','cf3.bstatic.com','cf4.bstatic.com','q-xx.bstatic.com','q-cf.bstatic.com','r-xx.bstatic.com']
};
const extra11v=(s:string)=>Object.prototype.hasOwnProperty.call(gallery11v,s);
function media11v(provider:string,raw:string){
 const u=photoUrl(raw);
 if(extra11v(provider))return gallery11v[provider].includes(u.hostname);
 return provider==='airbnb'?u.hostname.endsWith('.muscache.com'):provider==='clickandboat'?u.hostname.endsWith('.clickandboat.com'):true;
}
function photos11v(html:string,provider:string,images:any[]){
 const urls=new Map<string,string>();
 function push(value:any,tag=false){
  if(urls.size>=20)return;
  const raw=typeof value==='string'?value:value?.contentUrl||value?.url;
  if(typeof raw!=='string')return;
  try{
   const url=photoUrl(raw.replace(/^\/\//,'https://').replace(/&amp;/g,'&'));
   if(!media11v(provider,url.href))return;
   const path=url.pathname;
   if(/(?:avatar|profile|logo|flag|icon|staticmap|placeholder|badge|portrait)/i.test(path))return;
   if(tag&&!(provider==='booking'?/\/images\/hotel\//i:provider==='samboat'?/announcements(?:-v2)?\/|boat|bateau|listing|gallery|rental/i:/lodging|listing|property|vacation|\/vrbo\//i).test(path))return;
   const key=provider==='booking'?path.replace(/\/hotel\/[^/]+\//,'/hotel/'):url.origin+path;
   if(!urls.has(key))urls.set(key,url.href);
  }catch{}
 }
 for(const v of images)push(v);
 const section=html.split(/<main\b[^>]*>/i,2).pop()!.split(/<footer\b|similar properties|similar boats|hébergements similaires|autres hébergements|bateaux similaires|other properties|you may also like|data-testid=["']recommendations/i,1)[0];
 for(const m of section.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,'').matchAll(/<(?:img|source|a)\b[^>]{1,12000}>/gi)){
  if(urls.size>=20)break;
  const a=attrs(m[0]);
  if(/(?:avatar|host-photo|logo|user-photo|reviewer)/i.test(a.class||''))continue;
  const choices=(a.srcset||a['data-srcset']||'').split(',').map(s=>s.trim().split(/\s+/)).sort((a,b)=>parseFloat(b[1])-parseFloat(a[1]));
  for(const s of [a['data-full'],a['data-large'],a['data-highres'],...choices.map(x=>x[0]),a['data-src'],a.src,a.href])if(s)push(s,true);
 }
 return [...urls.values()];
}
function micro11v(html:string){
 const source=html.replace(/<(script|style|noscript)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,' ').split(/<footer\b|similar properties|similar boats|hébergements similaires|bateaux similaires/i,1)[0];
 const reviews:any[]=[];
 let aggregate:any=null;
 let current:any=null;
 for(const match of source.matchAll(/<[a-z][^>]{0,3000}\bitemprop\s*=[^>]{0,3000}>/gi)){
  const a=attrs(match[0]),k=a.itemprop;
  if(k==='aggregateRating'){aggregate??={};current=aggregate;continue}
  if(k==='review'){if(reviews.length>=20)break;current={reviewRating:{}};reviews.push(current);continue}
  if(!current||!['reviewBody','datePublished','ratingValue','bestRating','ratingCount','reviewCount'].includes(k))continue;
  const offset=(match.index||0)+match[0].length;
  const value=plain(a.content||a.datetime||source.slice(offset,offset+2000).split('<',1)[0],2000);
  if(!value)continue;
  if(current===aggregate){if(!['reviewBody','datePublished'].includes(k))current[k]??=value}
  else if(['ratingValue','bestRating'].includes(k))current.reviewRating[k]=value;
  else if(['reviewBody','datePublished'].includes(k))current[k]=value;
 }
 return {aggregate,reviews};
}
function comments11v(raw:any,provider:string){
 const result:{text:string;date:string;score:number|null;maximum:number|null}[]=[];
 const seen=new Set<string>();
 for(const review of (Array.isArray(raw)?raw:[raw]).slice(0,100)){
  const body=plain(review?.reviewBody||review?.description,2000);
  if(!body||seen.has(body))continue;
  seen.add(body);
  const rating=review.reviewRating,score=decimal11v(rating?.ratingValue),max=decimal11v(rating?.bestRating??(provider==='booking'?10:5));
  const ok=score>0&&score<=max&&max<=100;
  const date=String(review.datePublished||'').slice(0,10);
  result.push({text:body,date:/^\d{4}-\d\d-\d\d$/.test(date)?date:'',score:ok?score:null,maximum:ok?max:null});
  if(result.length>=20)break;
 }
 return result;
}
function decimal11v(n:any){return Number(String(n??'').trim().replace(',','.'))}
const mediaRoots=[...Object.values(gallery11v).flat(),'static1.clickandboat.com','static2.clickandboat.com','static3.clickandboat.com','cdn.clickandboat.com','images.clickandboat.com','a0.muscache.com','a1.muscache.com','a2.muscache.com','cf.bstatic.com','photo.lacentrale.fr','img.leboncoin.fr','v.seloger.com','mms.seloger.com'];
export function photoUrl(raw:unknown){let u:URL;try{u=new URL(String(raw));}catch{throw fail(400,'import_invalid_photo');}if(u.protocol!=='https:'||u.username||u.password||(u.port&&u.port!=='443')||u.href.length>4096||!mediaRoots.includes(u.hostname))throw fail(400,'import_invalid_photo');return u;}
async function download(url:URL,photo=false,hops=0,guest=false):Promise<{body:Buffer,type:string}>{
 let dnsTimer:ReturnType<typeof setTimeout>|undefined;const records=await Promise.race([lookup(url.hostname,{all:true,family:4}),new Promise<never>((_resolve,reject)=>{dnsTimer=setTimeout(()=>reject(fail(504,'import_timeout')),7000);})]).finally(()=>{if(dnsTimer)clearTimeout(dnsTimer);});if(!records.length||records.some(x=>!publicIpv4(x.address)))throw fail(400,'import_network_denied');
 const max=photo?12*1024*1024:5*1024*1024;
 return new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>req.destroy(fail(504,'import_timeout')),9000);
  const req=https.get(url,{agent:false,family:4,lookup:((_h:any,_o:any,cb:any)=>cb(null,records[0].address,4)) as any,headers:{'User-Agent':'GoDirect-ListingImport/1.0','Accept':photo?'image/jpeg,image/png,image/webp':'text/html','Accept-Encoding':'identity'}},res=>{
   const status=res.statusCode||0;
   if([301,302,303,307,308].includes(status)){clearTimeout(timer);res.resume();if(hops>=2||!res.headers.location){reject(fail(422,'import_redirect_blocked'));return;}try{const next=new URL(res.headers.location,url);if(photo)photoUrl(next.href);else{const a=listingUrl(url.href),b=listingUrl(next.href);if(a.provider!==b.provider&&!([a.provider,b.provider].every(p=>['abritel','vrbo'].includes(p))))throw fail(422,'import_redirect_blocked');}if(guest){res.destroy();guestSource11(next.href);}download(next,photo,hops+1,guest).then(resolve,reject);}catch(e){reject(e);}return;}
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
 const extended=extra11v(provider);
 const byId=new Map(nodes.filter(n=>typeof n['@id']==='string'&&Object.keys(n).length>1).map(n=>[n['@id'],n] as const));
 const resolve=(v:any):any=>typeof v?.['@id']==='string'&&Object.keys(v).length===1?byId.get(v['@id'])||v:v;
 const primary=nodes.map(n=>resolve(n.mainEntity)).find(n=>n&&/VacationRental|Apartment|House|Boat|Product|Accommodation|Hotel|LodgingBusiness|Resort|Villa|BedAndBreakfast/.test(types(n)));
 const listing=(extended&&(primary||nodes.find(n=>/VacationRental|Hotel$|LodgingBusiness|Resort|BedAndBreakfast|Villa|Boat/.test(types(n)))))||nodes.find(n=>/VacationRental|Apartment|House|Boat|Vehicle|Car|Product|Accommodation|HotelRoom/.test(types(n)))||{};
 const accommodation=resolve(Array.isArray(listing.containsPlace)?(extended&&listing.containsPlace.length>1?null:listing.containsPlace[0]):listing.containsPlace)||listing;const meta:Record<string,string>={};
 for(const m of html.matchAll(/<meta\b[^>]*>/gi)){const a=attrs(m[0]);if(a.property||a.name)meta[a.property||a.name]=a.content||'';}
 const name=plain(listing.name||meta['og:title']||(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)||[])[1],120);
 const description=plain(listing.description||meta['og:description']||meta.description,10000);
 const properties:Record<string,any>={}; // Focus 11e
 const number=(v:any,max=10000)=>{const n=Number(typeof v==='object'?v?.value:v);return Number.isFinite(n)&&n>0&&n<=max?n:undefined;};
 if(assetType==='car'){for(const [key,value]of Object.entries({brand:typeof listing.brand==='string'?listing.brand:listing.brand?.name,model:listing.model,seats:listing.vehicleSeatingCapacity||listing.seatingCapacity})){if(key==='seats'){const n=number(value);if(n!==undefined)properties.seats=n;}else{const v=plain(value,120);if(v)properties[key]=v;}}}
 const mapping=assetType==='property'?{bedrooms:accommodation.numberOfBedrooms,bathrooms:accommodation.numberOfBathroomsTotal,beds:accommodation.numberOfBeds,guests:accommodation.occupancy,surfaceM2:accommodation.floorSize}:{capacity:listing.occupancy||listing.seatingCapacity};
 for(const [k,v] of Object.entries(mapping)){const n=number(v);if(n!==undefined)properties[k]=n;}
 const images:any[]=([] as any[]).concat(listing.image||[],listing.photo||[],meta['og:image']||[],meta['twitter:image']||[]);if(extended)for(const m of html.matchAll(/<meta\b[^>]{1,4096}>/gi)){
  const a=attrs(m[0]);if(['og:image','og:image:secure_url','twitter:image'].includes(a.property||a.name)&&images.length<60)images.push(a.content);
 }
 if(extended&&accommodation!==listing)images.push(...([] as any[]).concat(accommodation.image||[],accommodation.photo||[]));
 const photos:string[]=extended?photos11v(html,provider,images.map(resolve)):[];
 if(!extended)for(const image of images){try{const value=photoUrl(typeof image==='string'?image:image?.contentUrl||image?.url).href;if(!photos.includes(value))photos.push(value);}catch{}}
 const offer=Array.isArray(listing.offers)?listing.offers[0]:listing.offers;const price=number(offer?.price,1000000000);
 const amenities=[].concat(accommodation.amenityFeature||[]).filter((x:any)=>x?.value!==false).map((x:any)=>plain(x?.name,100)).filter(Boolean).slice(0,40);
 const micro=extended&&html.includes('itemprop')?micro11v(html):null;
 const aggregate=resolve(listing.aggregateRating||accommodation.aggregateRating||micro?.aggregate);
 const raw=listing.review||accommodation.review||micro?.reviews||[];
 const comments=extended?comments11v(([] as any[]).concat(raw).map(resolve),provider):[];
 const score=decimal11v(aggregate?.ratingValue), maximum=decimal11v(aggregate?.bestRating??(provider==='booking'?10:5));
 const count=Number(String(aggregate?.reviewCount??aggregate?.ratingCount??'').replace(/[\s\u202f]/g,''));
 const reviewScore=score>0&&maximum>0&&Number.isFinite(maximum)&&score<=maximum&&Number.isSafeInteger(count)&&count>0?{score,maximum,count}:null;
 return{comments,reviewScore,assetType,name,description,location:details11e(html,assetType,listing,accommodation,meta,name,description,properties),properties,photos:photos.slice(0,20),amenities,referencePrice:price?{amount:price,currency:plain(offer?.priceCurrency,5)}:null,provider};
}

// Focus 11a. Public, read-only metadata. No file proxy or database access.
function guestSource11(raw:unknown){
 if(typeof raw!=='string'||raw.length>4096)throw fail(400,'import_invalid_url');
 const s=listingUrl(raw.split(/[?#]/)[0]);
 const h=s.url.hostname.replace(/^www\./,'');
 const path=s.url.pathname;
 const ok=extra11v(s.provider)?true:s.provider==='airbnb'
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
  draft.photos=draft.photos.filter(p=>media11v(s.provider,p));
  const {name,description,location,photos,properties,amenities}=draft;
  return res.json({sourceUrl:s.url.href,draft:{assetType:s.assetType,provider:s.provider,reviewScore:draft.reviewScore,name,description,location,photos,properties,amenities}});
 }catch{return res.status(422).json({error:'import_page_unavailable'});}
 finally{active11--;}
}

export class ListingImportService{
 private users=new Map<string,{at:number,count:number,active:boolean}>();
 constructor(private firebase:FirebaseService){}
 private async authorized(req:Request,uid?:string){uid??=await requireUser(req,this.firebase);const now=Date.now();if(this.users.size>1000)for(const[k,v]of this.users)if(now-v.at>60000&&!v.active)this.users.delete(k);let entry=this.users.get(uid);if(!entry||now-entry.at>60000&&!entry.active){entry={at:now,count:0,active:false};this.users.set(uid,entry);}if(entry.active||++entry.count>25)throw fail(429,'import_rate_limited');entry.active=true;return entry;}
 preview=async(req:Request,res:Response)=>{const entry=await this.authorized(req);try{if(req.body?.rightsConfirmed!==true)throw fail(400,'import_rights_required');const source=listingUrl(req.body?.url);const pasted=String(req.body?.text||'').trim();if(pasted.length>30000)throw fail(400,'import_text_too_long');let html='',fallback=false;try{if(!pasted||extra11v(source.provider)){html=(await download(source.url)).body.toString('utf8');if(/<title[^>]*>[^<]*(?:captcha|access denied|just a moment|robot check|verify you are human|attention required)/i.test(html)){html='';fallback=true;}}}catch{fallback=true;}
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
  if(extra11v(source.provider)&&source.assetType!==type)throw fail(400,'import_asset_type_mismatch');
  const entry=await this.authorized(req,uid);
  try{
   const html=(await download(source.url)).body.toString('utf8');
   const draft=extractListing(html,source.provider,source.assetType);
   const comments=req.body?.includeComments===true?draft.comments:[];
   if(!draft.reviewScore&&!comments.length)throw fail(422,'import_reviews_unavailable');
   const record={sourceUrl:source.url.href,...(draft.reviewScore||{}),comments,ownerId:uid,importedAt:Date.now()};
   await this.firebase.db.ref(`externalListingReviews/${type}/${id}/sources/${uid}/${source.provider}`).set(record);
   res.json(record);
  }finally{entry.active=false;}
 };
 photo=async(req:Request,res:Response)=>{const entry=await this.authorized(req);try{if(req.body?.rightsConfirmed!==true)throw fail(400,'import_rights_required');const result=await download(photoUrl(req.body?.url),true);const b=result.body;const valid=result.type==='image/jpeg'?b[0]===255&&b[1]===216&&b[2]===255:result.type==='image/png'?b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])):b.subarray(0,4).toString()==='RIFF'&&b.subarray(8,12).toString()==='WEBP';if(!valid)throw fail(422,'import_invalid_photo');res.setHeader('Cache-Control','no-store');return res.type(result.type).send(b);}finally{entry.active=false;}};
}
