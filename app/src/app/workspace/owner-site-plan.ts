import {gdSameEnvironment11o} from '../services/portal-policy';
export function ownerSitePlan(site:any,prefix:string,fr:boolean){
 const t=(a:string,b:string)=>fr?a:b;
 const str=(v:unknown)=>typeof v==='string'?v.trim():'';
 const m=site?.moderation||{},home=site?.home,contact=site?.contact;
 const title=str(home?.title),intro=str(home?.intro),photo=str(home?.coverImage);
 const cover=photo.startsWith('data:image/jpeg;base64,')?photo:'';
 const proposal=str(m.prefix?.proposed);
 const address=gdSameEnvironment11o(prefix)?prefix+'.godirect.fr':'';
 const auto=/^location-\d{6}(?:-test)?$/.test(prefix)&&m.prefix?.status!=='approved';
 const contacts=[str(contact?.email)?'E-mail':'',str(contact?.phone)?t('Téléphone','Phone'):'',str(contact?.address)?t('Adresse','Address'):''].filter(Boolean);
 const known=!!site&&typeof site==='object'&&!Array.isArray(site)&&('canEditPrefix' in site||'moderation' in site||'home' in site||'prefix' in site);
 function field(key:string,name:string,part:string,filled:boolean,note:string){
  const review=m[part]?.status;
  const state=!known?'unknown':key==='prefix'&&!prefix&&!site.canEditPrefix?'locked':
   review==='rejected'?'fix':review==='pending'&&(filled||key==='prefix')?'wait':filled?'done':'todo';
  const labels={unknown:t('Indisponible','Unavailable'),locked:t('Après le premier bien','After first listing'),
   fix:t('À corriger','Needs changes'),wait:t('En validation','In review'),done:t('Configuré','Set up'),
   todo:key==='contact'?t('Facultatif','Optional'):t('À compléter','To do')};
  return {key,name,state,label:labels[state],note:state==='unknown'||state==='locked'?'':note,
   params:{gdGuide:'site',part:key}};
 }
 const fields=[
  field('prefix',t('Adresse du site · préfixe','Site address · prefix'),'prefix',!!address&&!auto,
   proposal?proposal+'.godirect.fr':prefix&&!address?t('Adresse à mettre à jour','Update site address'):auto?t('Adresse automatique','Generated address'):address),
  field('intro',t('Titre et texte d’introduction','Title and introduction'),'home',!!title&&!!intro,
   !title?t('Ajouter un titre','Add a title'):!intro?t('Ajouter une présentation','Add an introduction'):t('Présentation renseignée','Introduction added')),
  field('cover',t('Photo de couverture','Background photo'),'home',!!photo,t('Image de fond de l’accueil','Homepage background')),
  field('contact',t('Coordonnées publiques','Public contact details'),'contact',contacts.length>0,contacts.join(' · ')||t('E-mail, téléphone ou adresse','Email, phone or address'))
 ];
 const next=fields.find(f=>f.state==='fix')||fields.find(f=>f.state==='todo'&&f.key!=='contact');
 return {fields,next,known,title,intro,cover,address,count:fields.filter(f=>f.state==='done').length,
  draft:['pending','rejected'].includes(m.home?.status)};
}
