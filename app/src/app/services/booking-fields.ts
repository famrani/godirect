export function validBookingPhone(raw:string){
 const s=raw.trim();
 if(!s)return true;
 if(s.length>32||!/^\+?[0-9](?:[ .-]?[0-9])*$/.test(s))return false;
 const n=s.replace(/[ .-]/g,'').replace(/^00/,'+');
 return n.startsWith('+33')?/^\+33[1-9]\d{8}$/.test(n):
   /^0[1-9]\d{8}$/.test(n)||/^\+[1-9]\d{7,14}$/.test(n);
}
export function validBookingEmail(raw:string){
 const s=raw.trim();
 return s.length<=254&&s.indexOf('@')<=64&&!s.includes('..')&&!s.includes('.@')&&
  /^(?!\.)([a-z0-9_'+.\-]+)@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i.test(s);
}
export function validBookingName(raw:string){
 const s=raw.trim();
 return s.length<=120&&/^\p{L}[\p{L}\p{M} .’'‐‑-]*$/u.test(s);
}
export function validBookingPlate(raw:string){
 return !raw.trim()||/^[a-z0-9][a-z0-9 -]{1,14}[a-z0-9]$/i.test(raw.trim());
}
