import {gdActiveTypes} from './asset-paths.service.js';
import {listingRevision} from './listing-moderation.js';

// Internal search candidates only. Permissions and moderation are checked per request.
const revisions=new WeakMap<object,string>();
export function catalogRevision(row:object){return revisions.get(row);}
function project(type:string,id:string,value:any){
 const {name,headline,description,location,prefix,published,status,enabled,ownerId,ownerIdentityRequired,media,pricing}=value;
 const row={id,assetType:type,name,headline,description,prefix,published,status,enabled,ownerId,ownerIdentityRequired,
  location:Object.fromEntries(['city','area','region','country','postalCode','zipCode'].map(k=>[k,location?.[k]])),
  media:{cover:media?.cover,hero:media?.hero,gallery:media?.gallery?.slice?.(0,1)},
  pricing:{currency:pricing?.currency,basePrice:pricing?.basePrice,pricingUnit:pricing?.pricingUnit},
  translations:Object.fromEntries(Object.entries<any>(value.translations||{}).map(([k,v])=>[k,{name:v?.name,headline:v?.headline,description:v?.description}]))};
 revisions.set(row,listingRevision({...value,id,assetType:type}));
 return row;
}
const catalogs=new WeakMap<object,Map<string,any[]>>();
function subscribe(db:any){
 const groups=new Map<string,any[]>(),stop:Array<()=>void>=[];
 catalogs.set(db,groups);
 function reset(){
  if(catalogs.get(db)!==groups)return;
  catalogs.delete(db);
  groups.clear();
  for(const off of stop)off();
 }
 function watch(ref:any,callback:(s:any)=>void){
  stop.push(()=>ref.off('value',callback));
  ref.on('value',callback,reset);
 }
 let connected=false;
 watch(db.ref('.info/connected'),s=>{
  if(!s.val()){if(connected)reset();return;}
  if(connected)return;
  connected=true;
  for(const t of gdActiveTypes){
   watch(db.ref('assets/'+t).orderByChild('published').equalTo(true),snap=>{
    const rows:any[]=[];
    for(const [id,a] of Object.entries<any>(snap.val()||{})){
     if(a?.published===true&&a.status==='active'&&a.enabled!==false&&!a.deletedAt)rows.push(project(t,id,a));
    }
    groups.set(t,rows);
   });
  }
 });
 return groups;
}
export function catalogRows(db:any):any[]|undefined{
 const groups=catalogs.get(db)||subscribe(db);
 // Never answer with an incomplete catalogue during startup or reconnection.
 if(groups.size===gdActiveTypes.length)return gdActiveTypes.flatMap(t=>groups.get(t)!);
}

// GoDirect Focus 6c active categories
