// Public directory. Only enrich rows already cleared by listingPublic.
type Town={nom:string;codesPostaux:string[];centre:{coordinates:[number,number]}};
const norm=(s:unknown)=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const index=new Map<string,Town[]>();
let loading:Promise<void>|undefined;
let retryAt=0;
async function towns(){
 if(index.size)return;
 if(Date.now()<retryAt)throw Error('geoUnavailable');
 if(!loading)loading=(async()=>{
   const r=await fetch('https://geo.api.gouv.fr/communes?fields=nom,codesPostaux,centre&format=json&geometry=centre',{signal:AbortSignal.timeout(8000)});
   if(!r.ok)throw Error('geoUnavailable');
   const all=await r.json() as Town[];
   for(const t of all){
     const xy=t.centre?.coordinates;
     if(!t.nom||!Array.isArray(xy)||xy.length!==2||!xy.every(Number.isFinite))continue;
     for(const k of [norm(t.nom),...(t.codesPostaux||[])]){
       if(!index.has(k))index.set(k,[]);
       index.get(k)!.push(t);
     }
   }
   if(!index.size)throw Error('geoUnavailable');
 })().catch(e=>{index.clear();retryAt=Date.now()+60000;loading=undefined;throw e;});
 await loading;
}
function town(name:string,zip=''){
 const key=norm(name),code=key.match(/\b\d{5}\b/)?.[0]||zip;
 const city=key.replace(/\b\d{5}\b/,'').trim();
 const list=index.get(city||code)||[];
 if(list.length===1&&(!code||list[0].codesPostaux?.includes(code)))return list[0];
 const matches=code?list.filter(x=>x.codesPostaux?.includes(code)):list;
 return matches.length===1?matches[0]:undefined;
}
function km(a:Town,b:Town){
 const [x,y]=a.centre.coordinates,[u,v]=b.centre.coordinates,r=Math.PI/180;
 const z=Math.sin((v-y)*r/2)**2+Math.cos(y*r)*Math.cos(v*r)*Math.sin((u-x)*r/2)**2;
 return 12742*Math.asin(Math.sqrt(Math.min(1,z)));
}
export async function gdDiscovery(store:any,rows:any[],query:any,location:string):Promise<{items?:any[];error?:string}>{
 const radius=String(query.radius||''),q=String(query.q||'').trim();
 if(q.length>120||!['','5','10','20','30','50','100','200'].includes(radius))return {error:'invalidSearch'};
 if(radius&&!location.trim())return {error:'unknownCity'};
 if(radius){try{await towns();}catch{return {error:'geoUnavailable'};}}
 const center=radius?town(location):undefined;
 if(radius&&!center)return {error:'unknownCity'};
 const tokens=norm(q.replace(/^https?:\/\//i,'')).split(' ').filter(Boolean);
 const read=async(path:string)=>(await store.db.ref(path).once('value')).val();
 const owners=new Map<string,Promise<any>>();
 async function owner(id:string){
   const [prefix,title,name,hidden]=await Promise.all([read('owners/'+id+'/sitePrefix'),read('owners/'+id+'/siteHome/title'),read('backendusers/'+id+'/displayName'),read('gdVisibility/sites/'+id+'/hidden')]);
   return {prefix,title,name:typeof name==='string'&&!name.includes('@')?name.trim():'',hidden};
 }
 const aliases=new Map<string,Promise<any>>();
 const found=await Promise.all(rows.filter(a=>a.published===true&&a.status==='active'&&a.enabled!==false&&!a.deletedAt).map(async a=>{
   const l=a.location||{};
   let distance:number|undefined;
   if(center){
     if(l.country&&!['fr','fra','france'].includes(norm(l.country)))return null;
     const dest=town(l.city,String(l.postalCode||l.zipCode||''));
     if(!dest||(distance=km(center,dest))>Number(radius))return null;
   }
   if(await read('gdVisibility/assets/'+a.assetType+'/'+a.id+'/hidden'))return null;
   const uid=a.ownerId;
   if(uid&&!owners.has(uid))owners.set(uid,owner(uid));
   const o=uid?await owners.get(uid):{};
   if(o.hidden)return null;
   const slug=String(o.prefix||a.prefix||'').toLowerCase();
   let host='';
   if(uid&&/^[a-z0-9][a-z0-9-]{0,61}[a-z0-9]$/.test(slug)&&!['admin','owner','client','www','concierge','api','test-platform','admin-test'].includes(slug)){
     if(!aliases.has(slug))aliases.set(slug,read('assetPrefixes/'+slug+'/ownerId'));
     if(await aliases.get(slug)===uid)host=slug+'.godirect.fr';
   }
   const site=host?String(o.title||slug):'';
   const hay=norm([a.name,a.headline,site,host,o.name,l.city,l.region,l.area,l.country,...Object.values<any>(a.translations||{}).map(v=>v?.name)].join(' '));
   if(!tokens.every(w=>hay.includes(w)))return null;
   const discovery={site,host,owner:o.name||'',km:distance===undefined?undefined:Math.round(distance*10)/10};
   return {...a,discovery};
 }));
 const items=found.filter(Boolean);
 if(center)items.sort((a,b)=>a.discovery.km-b.discovery.km);
 return {items};
}
