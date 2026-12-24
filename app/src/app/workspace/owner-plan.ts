import {ownerSitePlan} from './owner-site-plan';
type State='done'|'todo'|'wait'|'locked'|'unknown'|'fix'|'hidden';
export interface GuideStep {
 key:string; title:string; state:State; label:string; note:string; path:string; params:Record<string,string>;
}
export function ownerPlan(uid:string,identity:any,rows:any,site:any,stripe:any,fr=true,draft=false){
 const t=(a:string,b:string)=>fr?a:b;
 const names:Record<State,string>={
  done:t('Terminé','Done'),todo:t('À faire','To do'),wait:t('En vérification','In review'),
  locked:t('À venir','Later'),unknown:t('Indisponible','Unavailable'),fix:t('À compléter','Needs attention'),hidden:t('Masqué','Hidden')
 };
 const step=(key:string,title:string,state:State,path:string,note='',params:Record<string,string>={}):GuideStep=>
  ({key,title,state,label:names[state],path,note:state==='unknown'?t('Actualisez pour vérifier cette étape.','Refresh to check this step.'):note,params});
 const c=identity?.checks;
 const contact=step('contact',t('Confirmer mon e-mail et mon téléphone','Confirm my email and phone'),
  typeof c?.emailVerified!=='boolean'||typeof c?.phoneVerified!=='boolean'?'unknown':
  c.emailVerified&&c.phoneVerified?'done':'todo','/account/profile',
  [!c?.emailVerified?t('E-mail à confirmer','Confirm email'):'',!c?.phoneVerified?t('Code SMS à valider','Verify SMS code'):''].filter(Boolean).join(' · '));
 const id=step('identity',t('Vérifier mon identité','Verify my identity'),
  identity?.waived===true||c?.nameVerified===true?'done':!c?'unknown':identity.status==='processing'?'wait':
  contact.state!=='done'?'locked':identity.status==='verified'?'fix':identity.available===false?'unknown':'todo','/account/profile');
 if(id.state==='fix')id.note=t('Vérifiez le prénom et le nom du profil.','Check your profile name.');
 if(id.state==='locked')id.note=t('Après confirmation des coordonnées.','After confirming contact details.');
 const known=Array.isArray(rows);
 const mine:any[]=known?rows.filter((a:any)=>uid&&a?.ownerId===uid&&a.id&&!a.archived&&!a.deletedAt&&a.status!=='deleted'):[];
 const visible=mine.filter(a=>a.public===true&&a.gd8tIntent!==false);
 const eligible=mine.filter(a=>a.gd8tIntent!==false);
 const docsOk=(a:any)=>a?.documents?.exempted===true||a?.documents?.approved===true||['exempted','validated'].includes(a?.documents?.status);
 const chosen=visible[0]||eligible.find(a=>docsOk(a)&&a.moderation?.status==='approved')||
  eligible.find(docsOk)||eligible[0]||mine[0];
 const listings='/owner/listings';
 const listing=step('listing',chosen?t('Mon premier bien','My first listing'):draft?t('Reprendre mon brouillon','Resume my draft'):t('Créer ou importer mon bien','Create or import my listing'),
  !known?'unknown':chosen?'done':id.state==='done'&&contact.state==='done'?'todo':'locked',listings,
  chosen?String(chosen.name||''):draft?t('Brouillon sur cet appareil','Draft on this device'):t('Logement ou bateau','Home or boat'),chosen||draft?{}:{create:'1'});
 const doc=chosen?.documents,mod=chosen?.moderation?.status;
 const docsPending=!docsOk(chosen)&&(doc?.status==='pendingReview'||doc?.pendingFiles>0||doc?.pendingWaivers>0);
 const issue=chosen?.publicationIssue;
 const reviewState:State=!known?'unknown':!chosen?'locked':chosen.gd8tIntent===false?'hidden':
  mod==='rejected'||['refused','expiredDossier'].includes(doc?.status)?'fix':
  !docsOk(chosen)?(docsPending?'wait':doc?'todo':'unknown'):
  mod==='pending'?'wait':chosen.public===true?'done':chosen.gd8tHold||issue?'fix':'todo';
 const toDocs=chosen&&!docsOk(chosen)&&mod!=='rejected'&&['boat','property'].includes(chosen.assetType);
 const review=step('review',t('Justificatifs et publication','Documents and publication'),reviewState,
  toDocs?listings+'/'+chosen.assetType+'/'+encodeURIComponent(chosen.id)+'/documents':listings,
  reviewState==='hidden'?t('Vous avez choisi de garder ce bien hors ligne.','You chose to keep this listing offline.'):
  reviewState==='locked'?t('Après la création du bien.','After adding your listing.'):
  reviewState==='done'?t('Annonce en ligne','Listing online'):
  mod==='rejected'?t('Consultez le motif de refus.','Review the rejection reason.'):
  docsPending?t('GoDirect examine vos justificatifs.','GoDirect is reviewing your documents.'):
  !docsOk(chosen)?t('Vérifiez les pièces demandées.','Check the required documents.'):
  mod==='pending'?t('GoDirect examine votre annonce.','GoDirect is reviewing your listing.'):
  t('Consultez les conditions de mise en ligne.','Check publication requirements.'));
 const pay=step('stripe',t('Activer les paiements Stripe','Enable Stripe payments'),
  typeof stripe?.connected!=='boolean'?'unknown':!stripe.connected?'todo':
  stripe.chargesEnabled===true&&stripe.payoutsEnabled!==false?'done':
  stripe.requirementsPendingVerification?.length&&!stripe.requirementsCurrentlyDue?.length&&!stripe.requirementsPastDue?.length?'wait':'fix','/owner/payments');
 const prefix=typeof site?.prefix==='string'&&/^[a-z0-9][a-z0-9-]{0,61}[a-z0-9]$/.test(site.prefix)?site.prefix:'';
 const storefront=ownerSitePlan(site,prefix,fr);
 const nextField=storefront.next;
 const locked=!prefix&&!site?.canEditPrefix;
 const webState:State=!storefront.known?'unknown':locked?'locked':
  nextField?.state==='fix'?'fix':nextField?'todo':
  ['prefix','home','contact'].some(k=>site?.moderation?.[k]?.status==='pending')?'wait':'done';
 const web=step('site',t('Configurer mon site internet','Set up my website'),webState,'/owner/site-settings',
  locked?t('Après la première annonce','After your first listing'):nextField?.name||storefront.address,
  nextField&&!locked?nextField.params:{gdGuide:'site'});
 const steps=[contact,id,listing,pay,web];
 const exempt=doc?.exempted===true||doc?.status==='exempted';
 const proof=step('documents',t('Justificatifs du bien','Listing documents'),
  exempt||docsOk(chosen)?'done':!doc?'unknown':['refused','expiredDossier'].includes(doc.status)?'fix':docsPending?'wait':'todo',
  chosen&&['boat','property'].includes(chosen.assetType)?listings+'/'+chosen.assetType+'/'+encodeURIComponent(chosen.id)+'/documents':listings,
  exempt?t('Aucun document à fournir pour ce bien.','No documents required for this listing.'):
  docsOk(chosen)?t('Dossier validé.','Documents approved.'):
  doc?.status==='refused'?t('Dossier refusé. Consultez le motif et corrigez les pièces.','Documents rejected. Review and correct them.'):
  doc?.status==='expiredDossier'?t('Renouvelez les pièces expirées.','Renew expired documents.'):
  docsPending?t('GoDirect examine votre dossier. Vous pouvez continuer.','Review in progress. You can continue.'):
  t('Vous pouvez les fournir plus tard. Ils restent nécessaires pour la mise en ligne, sauf dispense accordée par GoDirect.','You can add them later. Approval or an exemption is needed to go live.'));
 if(exempt)proof.label=t('Dispense accordée','Exempt');
 if(proof.state==='todo')proof.label=t('À fournir plus tard','Add later');
 review.title=t('Publication du bien','Listing publication');
 review.path=listings;
 if(chosen&&!docsOk(chosen)&&mod!=='rejected'&&reviewState!=='hidden'){
  review.note=mod==='pending'?t('Annonce en cours de modération.','Listing under review.'):
   t('Mise en ligne en attente des justificatifs ou d’une dispense.','Publication pending documents or exemption.');
  review.label=t('En attente','Pending');
 }
 const actionable=(s:GuideStep)=>s.state==='fix'||s.state==='todo';
 const next=steps.find(actionable);
 const partial=steps.some(s=>s.state==='unknown');
 const done=steps.filter(s=>s.state==='done').length;
 return {proof,review,hasListing:!!chosen,storefront,steps,web,next,partial,done,online:known?visible.length:null,ready:done===steps.length,
  waiting:steps.some(s=>s.state==='wait'),hidden:review.state==='hidden',prefix};
}
