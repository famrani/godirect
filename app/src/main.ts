import './app/services/gd-text-size';
import { configureRuntimeFirebase } from './app/services/runtime-firebase';
import { assetDomainSlug, setDomainAsset } from './app/services/asset-domain';
import { initializeBoatRouting } from './app/services/boat-routing';
import { enableProdMode } from '@angular/core';
import { platformBrowserDynamic } from '@angular/platform-browser-dynamic';

import { AppModule } from './app/app.module';
import { environment } from './environments/environment';



if (environment.production) {
  enableProdMode();
}

async function start():Promise<void>{
 const configResponse=await fetch('/assets/config/adf.json?ngsw-bypass=true',{cache:'no-store',credentials:'same-origin'});
 if(!configResponse.ok)throw new Error('deployment_config_failed:'+configResponse.status);
 const config=await configResponse.json();
 configureRuntimeFirebase(config,location.hostname);
 if(assetDomainSlug(window.location.hostname)&&!/^\/account\/(bookings|login|signup|forgotpwd|accept-terms)\/?$/.test(window.location.pathname)){
  const q=new URLSearchParams(location.search),parts=location.pathname.split('/');
  const type=location.pathname==='/site-management'?q.get('type'):parts[1],id=location.pathname==='/site-management'?q.get('id'):parts[2];
  if(type&&id&&['boat','car','property','pool','parking'].includes(type)&&/^[a-z0-9][a-z0-9_-]*$/.test(id)){setDomainAsset({assetType:type,assetId:id});}else{
  const response=await fetch('/api/asset-domain',{credentials:'same-origin'});
  if(!response.ok)throw new Error('asset_domain_lookup_failed:'+response.status);
  const asset=await response.json();
  if(!['boat','car','property','parking','pool'].includes(asset.assetType)||!/^[a-z0-9][a-z0-9_-]*$/.test(asset.assetId))throw new Error('Invalid asset domain');
  setDomainAsset(asset); }
 }
 initializeBoatRouting();
 await platformBrowserDynamic().bootstrapModule(AppModule);
}
start().catch(err=>{
 console.error(err);
 const message=document.createElement('p');message.setAttribute('role','alert');
 if(/^(deployment_|invalid_firebase)/.test(String(err?.message||''))){
  message.textContent='Configuration GoDirect indisponible. Vérifiez le déploiement. / GoDirect configuration unavailable. Check the deployment.';
  document.body.replaceChildren(message);return;
 }
 message.textContent='Ce sous-domaine ne peut pas être résolu. Vérifiez le déploiement du backend et le préfixe enregistré / Could not resolve this subdomain. Check the deployed backend and saved prefix.'+(String(err?.message||'').startsWith('asset_domain_lookup_failed:')?' (HTTP '+String(err.message).split(':')[1]+')':'');
 document.body.replaceChildren(message);
});
