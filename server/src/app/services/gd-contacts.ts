// Focus 7b — preserve private fields on public listing endpoints.
const contactKey=/^(?:(?:owner|customer|host|renter|tenant|contact|client|user|recipient|sender|support|public|billing|guest|profile|stripeCustomer)?(?:e_?mail(?:Address)?|phone(?:Display|Raw|Number)?|mobile|telephone|whatsapp|address|socialLinks|instagram|facebook|contactInfo|publicContact|contactPage|website|contactUrl|socials))$/i;

export function gdScrub(v:any):any{
 if(!v||typeof v!=='object'||v instanceof Date)return v;
 if(Array.isArray(v))return v.map(gdScrub);
 return Object.fromEntries(Object.entries(v).map(([k,x])=>[k,contactKey.test(k)?'':gdScrub(x)]));
}
export function gdContactResponse(path:string,v:any):any{
 path=path.toLowerCase().replace(/\/+$/,'');
 if(/^\/api\/(?:assets|resources|listing-content|site-home)(?:\/|$)/.test(path)&&!path.endsWith('/calendar'))return gdScrub(v);
 return v;
}
