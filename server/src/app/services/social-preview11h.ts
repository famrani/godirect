import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {domainAssetId} from './asset-domain.js';

const imagePath='/godirect-cover/';
const clean=(value:unknown,max:number)=>typeof value==='string'?Array.from(value.replace(/[\u0000-\u001f\s]+/g,' ').trim()).slice(0,max).join(''):'';
const escapeHtml=(s:string)=>s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));

async function publishedHome(store:any,slug:string){
 const read=async(path:string)=>(await store.db.ref(path).once('value')).val();
 const alias=await read('assetPrefixes/'+slug);
 const uid=alias?.ownerId;
 if(!alias||alias.gd8yClaim||typeof uid!=='string'||!/^[-\w]{1,128}$/.test(uid))return null;
 const checks:Promise<any>[]=[read('gdVisibility/sites/'+uid+'/hidden')];
 if(alias.assetType||alias.assetId){
  if(!['boat','car','pool','property','parking'].includes(alias.assetType)||typeof alias.assetId!=='string'||!/^[-\w]{1,128}$/.test(alias.assetId))return null;
  checks.push(read('assets/'+alias.assetType+'/'+alias.assetId+'/ownerId'));
 }
 const [hidden,anchor]=await Promise.all(checks);
 if(hidden||(anchor!=null&&anchor!==uid))return null;
 const home=await read('owners/'+uid+'/siteHome');
 if(!home)return null;
 const origin='https://'+slug+'.godirect.fr';
 const title=clean(home.title,100)||slug+'.godirect.fr';
 const intro=clean(home.intro,220)||'Découvrez mes locations sur GoDirect.';
 const raw=home.coverImage;
 let image:Buffer|null=null,path='';
 if(typeof raw==='string'&&raw.length<=450000&&/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(raw)){
  image=Buffer.from(raw.slice(23),'base64');
  path=imagePath+createHash('sha256').update(image).digest('hex').slice(0,24)+'.jpg';
 }
 return {title,intro,origin,path,image};
}

function render(index:string,site:NonNullable<Awaited<ReturnType<typeof publishedHome>>>){
 const {title,intro,origin,path}=site;
 const url=origin+'/';
 const tags=['<title>'+escapeHtml(title)+'</title>','<link rel="canonical" href="'+url+'">'];
 function meta(key:string,v:string){
  tags.push('<meta '+(key.startsWith('og:')?'property':'name')+'="'+key+'" content="'+escapeHtml(v)+'">');
 }
 meta('description',intro);
 meta('og:type','website');meta('og:url',url);meta('og:site_name','GoDirect');
 meta('og:title',title);meta('og:description',intro);
 if(path){
  meta('og:image',origin+path);meta('og:image:type','image/jpeg');meta('og:image:alt',title);
 }
 return index.replace(/(<head\b[^>]*>)([\s\S]*?)(<\/head>)/i,(_all:string,start:string,head:string,end:string)=>{
  let charset='';
  const body=head.replace(/<title\b[^>]*>[\s\S]*?<\/title>/gi,'')
   .replace(/<meta\b[^>]*>/gi,tag=>{
    if(/^<meta\s+charset\s*=/i.test(tag)){charset=tag;return '';}
    return /\s(?:name|property)\s*=\s*["']?(?:og:|description\b)/i.test(tag)?'':tag;
   }).replace(/<link\b[^>]*>/gi,tag=>/\srel\s*=\s*["']?canonical\b/i.test(tag)?'':tag);
  return start+(charset||'<meta charset="utf-8">')+'\n'+tags.join('\n')+'\n'+body+end;
 });
}

export function socialPreview11h(store:any,frontendIndex:string){
 return async(req:any,res:any,next:any)=>{
  if(req.method!=='GET'&&req.method!=='HEAD')return next();
  const photo=req.path.startsWith(imagePath);
  if(!photo&&req.path!=='/'&&req.path!=='/index.html')return next();
  const slug=domainAssetId(String(req.headers.host||''));
  if(!slug||slug.length>63||slug==='api')return next();
  const missing=()=>photo?res.status(404).end():next();
  if(photo&&!/^\/godirect-cover\/[a-f0-9]{24}\.jpg$/.test(req.path))return missing();
  let timer:ReturnType<typeof setTimeout>|undefined;
  try{
   const site=await Promise.race([publishedHome(store,slug),new Promise<null>(resolve=>{timer=setTimeout(()=>resolve(null),3000);})]);
   if(!site)return missing();
   res.set('Cache-Control','private, no-store');
   if(photo){
    if(!site.image||req.path!==site.path)return missing();
    res.set('Cross-Origin-Resource-Policy','cross-origin');
    return res.type('image/jpeg').send(site.image);
   }
   const index=await readFile(frontendIndex,'utf8');
   return res.type('html').send(render(index,site));
  }catch{
   console.warn('[GoDirect 11h] Aperçu social indisponible');
   return missing();
  }finally{if(timer)clearTimeout(timer);}
 };
}
