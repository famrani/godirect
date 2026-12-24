import {gdTowns,gdFits,gdNorm} from './gd-postcodes.js';

export async function gdPublicAddress(value:string):Promise<string>{
 const fail=(status:number,code:string)=>Object.assign(new Error(code),{status});
 if(!value.trim())return '';
 const parts=/^([^\r\n]+), (\d{5}) ([^,\r\n]+)$/.exec(value.trim());
 if(!parts)throw fail(400,'public_address_format');
 const [,line,cp,city]=parts;
 const towns=gdTowns(cp);
 const ids=Object.keys(towns).filter(k=>gdFits({[k]:towns[k]},city)&&
   towns[k].some(v=>gdNorm(v)===gdNorm(city)));
 if(!ids.length||!/^[\p{L}\p{M}0-9 .’'()‐‑–-]+$/u.test(city))throw fail(400,'invalid_postcode_city');
 const [road,extra,...more]=line.split(', ');
 if(!road.trim()||road.length>180||more.length||/[<>\r\n]/.test(line)||
    (extra!==undefined&&(!/^[\p{L}\p{M}\d .’'()\/-]{1,80}$/u.test(extra)||/\d{5}/.test(extra))))throw fail(400,'public_address_format');
 const url=new URL('https://data.geopf.fr/geocodage/search');
 url.search=new URLSearchParams({q:road,postcode:cp,index:'address',limit:'10',autocomplete:'0'}).toString();
 let rows:any[];
 const abort=new AbortController(),timer=setTimeout(()=>abort.abort(),5000);
 try{
  const res=await fetch(url,{signal:abort.signal,redirect:'error'});
  if(!res.ok)throw Error();
  const data:any=await res.json();
  if(!Array.isArray(data?.features))throw Error();
  rows=data.features;
 }catch{throw fail(503,'public_address_unavailable');}
 finally{clearTimeout(timer);}
 const type=/^\d/.test(road)?'housenumber':'street';
 const hit=rows.map(f=>f?.properties).find(h=>h?.postcode===cp&&ids.includes(h.citycode)&&
   h.type===type&&typeof h.name==='string'&&gdNorm(h.name)===gdNorm(road));
 if(!hit)throw fail(400,'public_address_unknown');
 const result=hit.name+(extra?', '+extra:'')+', '+cp+' '+towns[hit.citycode][0];
 if(result.length>300)throw fail(400,'public_address_format');
 return result;
}
