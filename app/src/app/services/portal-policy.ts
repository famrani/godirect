export type Portal = 'owner'|'client'|'concierge'|'admin'|'asset'|'local';
export const PORTAL_HOSTS=['owner','client','concierge','admin','www'];
export function isTestSite(host: string): boolean {
 const prefix=/^([a-z0-9-]+)\.godirect\.fr$/i.exec(host.toLowerCase().replace(/:\d+$/,'').replace(/\.$/,''))?.[1];
 return !!prefix&&(prefix.includes('test-')||prefix.includes('-test'));
}
export function portalFor(host:string):Portal {
 const h=String(host||'').toLowerCase().replace(/:\d+$/,'').replace(/\.$/,'');
 if(h==='godirect.fr'||h==='test-platform.godirect.fr'||h==='www.godirect.fr'||h==='owner.godirect.fr')return 'owner';
 if(h==='client.godirect.fr')return 'client';if(h==='concierge.godirect.fr')return 'concierge';if(h==='admin.godirect.fr'||h==='admin-test.godirect.fr')return 'admin';
 return /^[a-z0-9-]+\.godirect\.fr$/.test(h)?'asset':'local';
}
export function dedicatedPortalHome(host:string):string|null{
 switch(host.toLowerCase().replace(/:\d+$/,'').replace(/\.$/,'')){
  case 'owner.godirect.fr':return '/owner/dashboard';
  case 'admin-test.godirect.fr':
  case 'admin.godirect.fr':return '/platform/admin';
  case 'concierge.godirect.fr':return '/concierge';
  default:return null;
 }
}
export function workspacePortal(path:string):'owner'|'concierge'|'admin'|null {
 const p=path.split(/[?#]/)[0];
 if(/^\/(platform\/admin|admin-access)(\/|$)/.test(p))return 'admin';
 if(/^\/concierge(\/|$)/.test(p))return 'concierge';
 if(/^\/owner(\/|$)/.test(p))return 'owner';return null;
}
export function portalOrigin(portal:string,host=''){return isTestSite(host)?(portal==='admin'?'https://admin-test.godirect.fr':'https://test-platform.godirect.fr'):`https://${portal}.godirect.fr`;}

export function gdPublicPrefix11o(value:string,host=typeof location==='undefined'?'':location.hostname):string {
 const slug=String(value||'').trim().toLowerCase();
 if(!slug)return '';
 return isTestSite(host)&&!isTestSite(slug+'.godirect.fr')?slug+'-test':slug;
}
export function gdSameEnvironment11o(value:string,host=typeof location==='undefined'?'':location.hostname):boolean {
 return !!value && isTestSite(host)===isTestSite(value+'.godirect.fr');
}
