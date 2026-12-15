export function prefixQuery(value:string):string{return String(value||'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9-]+/g,'-').replace(/-+/g,'-').replace(/^-|-$/g,'').slice(0,63).replace(/-$/,'');}
export function prefixQueryReady(value:string):boolean{return (prefixQuery(value).match(/[a-z]/g)||[]).length>=6;}
export function prefixSelectionValid(prefix:string,choices:string[]):boolean{return !!prefix&&choices.includes(prefix);}

export function gdListingHref(a:any,id:string,prefix:string,admin:boolean):string {
 const type=encodeURIComponent(a.assetType), key=encodeURIComponent(id);
 const path='/'+type+'/'+key;
 if(admin&&!a.public)return '/platform/admin/assets'+path;
 const host=typeof location==='undefined'?'localhost':location.hostname.toLowerCase();
 const sub=String(prefix||'').trim().toLowerCase();
 const test=(s:string)=>s.includes('test-')||s.includes('-test');
 const remote=host==='godirect.fr'||host.endsWith('.godirect.fr');
 const valid=/^[a-z][a-z0-9-]{0,61}[a-z0-9]$/.test(sub)&&!['admin','admin-test','www','client','owner','concierge','test-platform','api'].includes(sub);
 let origin='';
 if(remote&&a.public&&valid&&test(host)===test(sub))origin='https://'+sub+'.godirect.fr';
 else if(remote&&admin)origin=test(host)?'https://test-platform.godirect.fr':'https://godirect.fr';
 return origin+path+'/home?view=client&preview=renter';
}
