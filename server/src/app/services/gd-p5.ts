import {createRequire} from 'node:module';
import {gdDuring} from './gd-p2.js';

// A store corresponds to one Firebase app. Only the four global UI dictionaries
// are eligible. No per-request, private or translated legal documents here.
const labels=new WeakMap<object,{until:number,text:string}>();
export function gdPublicLabels(store:object,load:()=>Promise<any>){
 const cached=labels.get(store);
 if(cached&&cached.until>Date.now())return Promise.resolve(cached.text);
 return gdDuring(store,'p5:ui',async()=>{
  const text=JSON.stringify(await load());
  if(text.length<=4000000)labels.set(store,{until:Date.now()+30000,text});
  return text;
 });
}

type ImageResult={bytes:Buffer;mime:string};
const cache=new Map<string,{until:number;value:ImageResult}>();
let size=0,running=0;
const jobs=new Map<string,Promise<ImageResult|null>>();
const limit=24*1024*1024;
let encoder:any;
function sharp(){
 if(encoder===undefined){
  try{
   encoder=createRequire(process.argv[1]||process.cwd()+'/package.json')('sharp');
   encoder.cache({memory:12,files:0,items:24});
   encoder.concurrency(1);
  }catch{
   encoder=null;
   console.warn('[GoDirect P5] WebP unavailable, serving originals');
  }
 }
 return encoder;
}
export function gdThumbnail(kind:'avatar'|'card',parts:string[],download:()=>Promise<Buffer>):Promise<ImageResult|null>{
 const key=JSON.stringify([kind,...parts]);
 const hit=cache.get(key);
 if(hit){
  cache.delete(key);
  if(hit.until>Date.now()){cache.set(key,hit);return Promise.resolve(hit.value);}
  size-=hit.value.bytes.length;
 }
 const current=jobs.get(key);
 if(current)return current;
 if(!sharp()||jobs.size>=16)return Promise.resolve(null);
 const job=render(kind,download).then(value=>{
  if(value&&value.bytes.length<=1024*1024){
   while(cache.size&&(cache.size>=384||size+value.bytes.length>limit)){
    const oldest=cache.keys().next().value!;
    size-=cache.get(oldest)!.value.bytes.length;
    cache.delete(oldest);
   }
   cache.set(key,{until:Date.now()+300000,value});
   size+=value.bytes.length;
  }
  return value;
 }).finally(()=>jobs.delete(key));
 jobs.set(key,job);
 return job;
}
const queue:Array<()=>void>=[];
async function render(kind:'avatar'|'card',download:()=>Promise<Buffer>):Promise<ImageResult|null>{
 if(running>=2)await new Promise<void>(resolve=>queue.push(resolve));
 else running++;
 try{
  const input=await download();
  if(input.length>8*1024*1024)return null;
  const jpeg=input[0]===255&&input[1]===216&&input[2]===255;
  const png=input.subarray(0,8).toString('hex')==='89504e470d0a1a0a';
  const webp=input.toString('ascii',0,4)==='RIFF'&&input.toString('ascii',8,12)==='WEBP';
  if(!jpeg&&!png&&!webp)return null;
  const edge=kind==='avatar'?112:640;
  const bytes:Buffer=await sharp()(input,{limitInputPixels:20000000}).rotate()
   .resize(edge,edge,{fit:'inside',withoutEnlargement:true}).webp({quality:78,effort:2}).toBuffer();
  return {bytes,mime:'image/webp'};
 }catch{return null;}
 finally{const next=queue.shift();if(next)next();else running--;}
}
