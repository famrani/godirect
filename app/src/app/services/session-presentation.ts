import {explicitAsset} from './workspace-navigation';
export type WorkspaceView='client'|'owner';
export function workspaceView(url:string,preferred:WorkspaceView='owner'):WorkspaceView{const path=url.split(/[?#]/)[0];if(path==='/site-management')return 'owner';if(path==='/owner/client-view'||path==='/site-client')return 'client';if(/^\/(owner|platform|concierge)(?:\/|$)/.test(path))return 'owner';const query=new URLSearchParams(url.split('?')[1]?.split('#')[0]||'');if(query.get('view')==='rentals'||query.get('view')==='client')return 'client';if(query.get('view')==='owner'&&explicitAsset(url))return 'owner';if(path==='/locations'||path.startsWith('/account/bookings')||path.startsWith('/account/rental-history'))return 'client';if(explicitAsset(url))return /\/admin(?:\/|$)/.test(path)?'owner':'client';return preferred;}
export function accountFullName11(profile:any):string{
 return [profile?.firstname||profile?.firstName,profile?.lastname||profile?.lastName].map(x=>String(x||'').trim()).filter(Boolean).join(' ');
}
export function identityName(user:any,state:any,profile:any):string{
 const uid=user?.uid;
 if(!uid)return '';
 const local=profile?.uid===uid?accountFullName11(profile):'';
 const current=state?.uid===uid?String(state.accountName11||'').trim():'';
 return local||current;
}
export function viewDestination(url:string,next:WorkspaceView,manage:boolean,admin:boolean,concierge=false):{path:string;query?:any}{const scope=explicitAsset(url);if(next==='client')return scope&&manage?{path:`/${scope.assetType}/${scope.assetId}/home`,query:{view:'client'}}:{path:'/locations'};if(concierge)return{path:'/concierge'};return scope&&manage?{path:`/${scope.assetType}/${scope.assetId}/admin/reservations`}:{path:admin?'/platform/admin':concierge?'/concierge':'/owner/dashboard'};}
