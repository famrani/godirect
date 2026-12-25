import {installed11y4,minimal11y4,openBookings11y5} from '../services/pwa11y4';
import {ShareSite11gComponent} from './share-site11g.component';
import {Component,HostListener,inject,signal} from '@angular/core';
import {CommonModule} from '@angular/common';
import {guidedParams} from './owner-following';
import {ActivatedRoute,Router,RouterModule} from '@angular/router';
import {HttpClient} from '@angular/common/http';
import {firstValueFrom,timeout} from 'rxjs';
import {LanguageService} from '../services/language.service';
import {AssetAccessService} from '../services/asset-access.service';
import {ReservationAuthService} from '../services/reservation-auth.service';
import {Install11jComponent} from './install11j.component';
import {pending11,remove11} from '../services/preview11';
import {ownerPlan} from './owner-plan';

function localDraft(uid:string):Promise<boolean>{
 return new Promise(resolve=>{
  const timer=setTimeout(()=>resolve(false),1500);
  const end=(value=false)=>{clearTimeout(timer);resolve(value);};
  try{
   const request=indexedDB.open('gd-listing-draft-v1',1);
   request.onupgradeneeded=()=>request.transaction?.abort();
   request.onerror=request.onblocked=()=>end();
   request.onsuccess=()=>{
    const db=request.result;
    try{
     const read=db.transaction('drafts','readonly').objectStore('drafts').count(uid);
     read.onsuccess=()=>end(read.result>0);
     read.onerror=()=>end();
    }catch{end();}finally{db.close();}
   };
  }catch{end();}
 });
}
@Component({
 standalone:true,selector:'gd-owner-dashboard',imports:[ShareSite11gComponent,CommonModule,RouterModule,Install11jComponent],
 template:`
 <section [class.compact11y5]="compact11y5" class="guide" [attr.aria-busy]="busy()">
  <div class="top" *ngIf="!compact11y5 || failed() || plan?.partial">
   <div><small>{{t('ESPACE PROPRIÉTAIRE','OWNER SPACE')}}</small>
   <h1>{{t('Bonjour','Hello')}} {{access.displayName}}</h1></div>
   <button *ngIf="!pwa11y4 || failed() || plan?.partial" type="button" (click)="load()" [disabled]="busy()">{{busy()?t('Chargement…','Loading…'):t('Actualiser','Refresh')}}</button>
  </div>
  <p role="alert" *ngIf="failed()">{{t('Impossible de vérifier le compte. Actualisez pour réessayer.','Cannot check your account. Refresh to try again.')}}</p>
  <p *ngIf="compact11y5 && busy() && !plan" role="status">{{t('Chargement…','Loading…')}}</p>
  <ng-container *ngIf="plan as d">
   <a *ngIf="compact11y5 && canSkip11y5(d)" routerLink="/owner/activity/reservations">{{t('Mes réservations','My bookings')}}</a>
   <p role="status" *ngIf="notice()" class="gd10c">{{notice()}}</p>
   <div *ngIf="previewName11" class="gd10c">{{t('Brouillon privé','Private draft')}} · {{previewName11}}
    <button type="button" (click)="forget11()">{{t('Retirer cet import','Remove this import')}}</button>
   </div>
       <ng-template #stripe11i>
     <div class="stripe11i">
      <label *ngIf="fixture11i"><input type="checkbox" #consent11i [checked]="accepted11i" [disabled]="stripeBusy11i()" (change)="accept11i(consent11i.checked)">
       {{t('J’accepte la création d’un compte Stripe de test avec des données fictives.','I agree to create a test Stripe account with simulated data.')}}</label>
      <button type="button" (click)="startStripe11i()" [disabled]="busy() || stripeBusy11i() || (fixture11i && !accepted11i)">
       {{stripeBusy11i()?t('Connexion…','Connecting…'):fixture11i?t('Créer mon compte Stripe de test','Create my Stripe test account'):t('Configurer Stripe','Set up Stripe')}} →
      </button>
      <p *ngIf="stripeError11i()" role="alert">{{stripeError11i()}}</p>
     </div>
    </ng-template>
<section *ngIf="!compact11y5 || !d.ready" class="banner" aria-live="polite">
    <div><small>{{t('VOTRE PROGRESSION','YOUR PROGRESS')}}</small>
     <h2>{{d.ready?t('Votre espace est configuré','Your setup is complete'):d.next?d.next.title:
      d.partial?t('Vérification incomplète','Incomplete check'):d.hidden?t('Votre annonce reste masquée','Your listing stays hidden'):
      d.waiting?t('Vérification en cours','Review in progress'):t('Votre espace','Your workspace')}}</h2>
     <p *ngIf="d.partial">{{t('Certaines données sont indisponibles. Actualisez avant de reprendre.','Some information is unavailable. Refresh before resuming.')}}</p>
     <p *ngIf="!d.partial">{{d.done}} / {{d.steps.length}} {{t('étapes terminées','steps completed')}}</p>
     <progress *ngIf="!d.partial" [value]="d.done" [max]="d.steps.length" [attr.aria-label]="t('Progression','Progress')"></progress>
    </div>
    <ng-container *ngIf="d.next as next; else other">
     <ng-container *ngIf="direct11i(next); else next11i" [ngTemplateOutlet]="stripe11i"></ng-container>
     <ng-template #next11i><a [routerLink]="next.path" [queryParams]="guidedParams(next)">{{t('Continuer','Continue')}} →</a></ng-template></ng-container>
    <ng-template #other>
     <button *ngIf="d.partial" type="button" (click)="load()" [disabled]="busy()">{{t('Réessayer','Retry')}}</button>
     <a *ngIf="!d.partial && !pwa11y4" [routerLink]="d.ready?'/owner/activity/reservations':'/owner/listings'">{{d.ready?t('Mes réservations','My bookings'):t('Mes biens','My listings')}} →</a>
    </ng-template>
   </section>
   <gd-install11j *ngIf="!pwa11y4" [embedded]="true" style="margin-bottom:20px"></gd-install11j>
   <div class="grid">
    <section class="box" *ngIf="!compact11y5 || !canSkip11y5(d)">
     <ng-container *ngIf="!compact11y5 || !d.ready">
     <h2>{{t('Configurer mon espace','Set up my workspace')}}</h2>
     <ol>
      <li *ngFor="let s of d.steps; index as i" [hidden]="compact11y5 && s.state==='done'" [attr.data-state]="s.state">
       <ng-container *ngIf="direct11i(s); else normal11i">
        <div class="row11i"><b aria-hidden="true">{{i+1}}</b><strong>{{s.title}}</strong><small>{{s.label}}</small></div>
        <ng-container *ngIf="!direct11i(d.next)" [ngTemplateOutlet]="stripe11i"></ng-container>
       </ng-container>
       <ng-template #normal11i><a [routerLink]="s.state==='locked'?null:s.path" [queryParams]="s.state==='todo'||s.state==='fix'?guidedParams(s):s.params" [attr.aria-disabled]="s.state==='locked'?true:null">
        <b aria-hidden="true">{{s.state==='done'?'✓':i+1}}</b>
        <span><strong>{{s.title}}</strong><em *ngIf="s.note">{{s.note}}</em></span>
        <small>{{s.label}}</small>
       </a></ng-template>
       <div class="wizard10g" *ngIf="s.key==='site' && d.storefront.known && s.state!=='locked'">
       <div *ngFor="let field of d.storefront.fields" [hidden]="compact11y5 && field.state==='done'" [attr.data-state]="field.state">
        <a class="field10" [routerLink]="field.state==='locked'?null:d.web.path" [queryParams]="field.params" [attr.aria-disabled]="field.state==='locked'?true:null">
         <span><strong>{{field.name}}</strong><em *ngIf="field.note && field.note!==d.storefront.address">{{field.note}}</em></span>
         <small>{{field.label}}</small>
        </a>
       </div>
       </div>
      </li>
     </ol></ng-container>
     <section *ngIf="d.hasListing && (!compact11y5 || d.proof.state!=='done' || d.review.state!=='done')" class="later10h">
      <h2>{{t('Suivi du bien','Listing status')}}</h2>
      <div *ngIf="!compact11y5 || d.proof.state!=='done'" [attr.data-state]="d.proof.state">
       <strong>{{d.proof.title}}</strong> · <small>{{d.proof.label}}</small>
       <p>{{d.proof.note}}</p>
       <a *ngIf="d.proof.state!=='done'" [routerLink]="d.proof.path" [queryParams]="{gdGuide:'review'}">{{t('Gérer les justificatifs','Manage documents')}} →</a>
      </div>
      <div *ngIf="!compact11y5 || d.review.state!=='done'" [attr.data-state]="d.review.state">
       <strong>{{d.review.title}}</strong> · <small>{{d.review.label}}</small>
       <p>{{d.review.note}}</p>
       <a [routerLink]="d.review.path" [queryParams]="{gdGuide:'review'}">{{t('Voir mon bien','View listing')}} →</a>
      </div>
     </section>
    </section>
    <div *ngIf="!compact11y5">
     <section class="box site10" *ngIf="d.storefront as site">
      <h2>{{t('Aperçu de mon site','Website preview')}}</h2>
      <p *ngIf="!site.known" role="status">{{t('Réglages indisponibles. Cliquez sur Actualiser.','Site settings unavailable. Refresh to try again.')}}</p>
      <ng-container *ngIf="site.known">
       <div class="preview10" *ngIf="site.title || site.intro || site.cover">
        <img *ngIf="site.cover" [src]="site.cover" alt="">
        <div><small>{{site.draft?t('Aperçu de la proposition','Proposed homepage'):t('Aperçu','Preview')}}</small>
         <strong>{{site.title}}</strong><span>{{site.intro}}</span>
        </div>
       </div>
       <a class="open10" *ngIf="site.address" [href]="'https://'+site.address+'/?preview=renter'" target="_blank" rel="noopener noreferrer">{{site.address}} ↗</a>
  <gd-share-site *ngIf="site.address" [address]="site.address"></gd-share-site>

       <small *ngIf="!site.address">{{t('Vérifiez votre adresse dans Configuration du site.','Check your address in Site settings.')}}</small>
      </ng-container>
     </section>
     <section class="box tools" *ngIf="!pwa11y4">
      <h2>{{t('Gérer mon activité','Manage rentals')}}</h2>
      <a routerLink="/owner/listings">{{t('Mes biens','My listings')}} <span *ngIf="d.online!==null">{{d.online}} {{t('en ligne','online')}}</span></a>
      <a routerLink="/messages">{{t('Messagerie','Messages')}} <span>→</span></a>
      <a routerLink="/owner/activity/reservations">{{t('Réservations','Bookings')}} <span>→</span></a>
     </section>
     
    </div>
   </div>
  </ng-container>
 </section>`,
 styles:[`
 .compact11y5 [hidden]{display:none!important}
 .compact11y5 .grid{grid-template-columns:minmax(0,1fr)}
 .compact11y5 .box .later10h{margin:0;padding:12px}
 .compact11y5 li a small{white-space:nowrap;overflow-wrap:normal}

 .later10h{margin-top:20px;padding:18px;border-radius:14px;background:#f4f8f6}
 .later10h div{border-top:1px solid #dfe7df;margin-top:12px;padding-top:12px}
 .later10h small{padding:4px 8px;border-radius:9px;display:inline-block}
 .later10h p{font-size:.92rem;margin:6px 0}.later10h a{font-weight:600;display:inline-block;padding:6px 0}
 .wizard10g{background:#f6faf8;border-radius:12px;padding:0 14px;margin-bottom:12px}
 .wizard10g>div:first-child a{border:0}.wizard10g a{font-size:.94rem}
 .site10 h2{margin-bottom:12px}.preview10{position:relative;background:#123e35;border-radius:12px;overflow:hidden;color:white}
 .preview10 img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
 .preview10 div{position:relative;display:grid;align-content:end;gap:5px;min-height:110px;padding:16px;background:linear-gradient(transparent,rgba(0,20,16,.88) 80%)}
 .preview10 strong,.preview10 span{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden}
 .preview10 span{font-size:.87rem}.preview10 small{justify-self:start;background:#123e35;padding:3px 7px;border-radius:5px}
 .open10{display:block;margin:10px 0;font-weight:600}.field10{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;border-top:1px solid #dfe7df;padding:14px 0}
 .field10 small{padding:4px 8px;border-radius:12px;background:#f2f4f3}.field10 span{flex:1 1 155px}
 .start10{display:block;padding:13px;border-radius:12px;background:#124e40;color:white;text-align:center;font-weight:600}
 .stripe11i{display:grid;gap:12px;max-width:24rem}.stripe11i label{font-size:.92rem;line-height:1.45}.stripe11i input{width:auto}.stripe11i button:disabled{opacity:.65;cursor:default}
 .row11i{display:flex;align-items:center;gap:12px;padding:18px 0;flex-wrap:wrap}.row11i strong{flex:1}
 .gd10c{margin-top:16px;padding:13px 16px;border-radius:12px;background:#ddf4e7;color:#135739}
 :host{display:block;color:#123e35;min-width:0;font:inherit}
 .guide{max-width:1120px;padding:clamp(14px,3vw,40px);margin:auto;overflow-wrap:anywhere}
 .top,.banner,.tools a{display:flex;align-items:center;justify-content:space-between;gap:14px;flex-wrap:wrap}
 h1,h2,p,ol{margin:0;padding:0;color:inherit}h1{font-size:clamp(24px,3vw,34px);margin-top:5px}
 h2{font-size:1.16rem;font-weight:650}small{font-size:.8rem;font-weight:600}
 .top small,.banner small{letter-spacing:.1em;font-size:.73rem}
 button,.banner a{border:1px solid #bfcec6;border-radius:12px;padding:12px 18px;font:inherit;font-weight:600;background:white;color:#123e35;cursor:pointer}
 .banner{padding:clamp(20px,3vw,36px);background:#103f36;color:white;border-radius:20px;margin:22px 0}
 .banner h2{font-size:clamp(22px,2.4vw,31px);margin:8px 0}
 .banner a,.banner button{background:#e5f5ba;border:0}.banner p{font-size:.94rem}
 progress{width:min(100%,24rem);height:9px;accent-color:#cbea86;display:block;margin-top:12px}
 progress::-webkit-progress-bar{background:#497066;border-radius:6px}progress::-webkit-progress-value{background:#cbea86;border-radius:6px}
 .grid{display:grid;grid-template-columns:minmax(0,1.65fr) minmax(0,1fr);gap:18px;align-items:start}
 .box{background:white;border:1px solid #dfe7df;border-radius:18px;padding:clamp(14px,2vw,24px)}
 .box+.box{margin-top:16px}ol{list-style:none;margin-top:16px}
 a{color:inherit;text-decoration:none}li > a{display:grid;align-items:center;gap:12px;grid-template-columns:34px minmax(0,1fr) auto;padding:18px 0}
 li,.tools a{border-top:1px solid #e6ece7}.tools a{margin-top:10px;padding:10px 0 2px;font-weight:600}
 .tools span,em{display:block;font-size:.86rem;color:#536861;font-style:normal;margin-top:3px}
 b{background:#f1f3ef;border-radius:50%;display:grid;place-items:center;height:34px}
 li small{padding:5px 10px;background:#f2f4f3;border-radius:12px}
 [data-state=done] b,[data-state=done] > a small{background:#ddf4e7;color:#135739}
 [data-state=fix] > a small,[data-state=wait] > a small{background:#fff1cf;color:#794610}
 [data-state=locked]{color:#586c64}a[href]:hover{text-decoration:underline}a:focus-visible,button:focus-visible{outline:3px solid #438dcd;outline-offset:3px}
 @media(max-width:880px){.grid{grid-template-columns:minmax(0,1fr)}}
 @media(max-width:620px){li > a{grid-template-columns:34px minmax(0,1fr);gap:6px 10px}li small{grid-column:2;justify-self:start}.banner a{text-align:center;flex:1}.banner div{width:100%}}
 `]
})
export class OwnerDashboardComponent {
 readonly pwa11y4=installed11y4;

 readonly stripeBusy11i=signal(false);
 readonly stripeConsent11i=signal('');
 readonly stripeError11i=signal('');
 direct11i(step:any){return step?.key==='stripe'&&(step.state==='todo'||step.state==='fix');}
 get fixture11i(){
  const s=this.data()?.stripe;
  return s?.connected===false&&s.mode==='test'&&s.testProvisioningEnabled===true;
 }
 get accepted11i(){return !!this.access.authenticatedUid&&this.stripeConsent11i()===this.access.authenticatedUid;}
 accept11i(checked:boolean){this.stripeConsent11i.set(checked?this.access.authenticatedUid||'':'');}
 async startStripe11i(){
  const data=this.data(),fixture=this.fixture11i;
  if(!data||this.disposed||this.busy()||this.stripeBusy11i()||!this.plan?.steps.some(s=>this.direct11i(s))||(fixture&&!this.accepted11i))return;
  const uid=data.uid,valid=()=>!this.disposed&&this.access.isOwner&&this.access.authenticatedUid===uid;
  if(!uid||!valid())return;
  this.stripeBusy11i.set(true);this.stripeError11i.set('');this.notice.set('');
  let leaving=false;
  try{
   const user=await this.auth.user();
   if(user.uid!==uid)throw Error('session');
   const headers={Authorization:'Bearer '+await user.getIdToken()};
   const base='/api/owners/'+encodeURIComponent(uid)+'/stripe/';
   if(!valid())return;
   const status=await firstValueFrom(this.http.get<any>(base+'status',{headers}).pipe(timeout(12000)));
   if(!valid())return;
   if(typeof status?.connected!=='boolean')throw Error('status');
   const stage={...data,stripe:status};
   this.data.set(stage);
   if(!this.plan?.steps.some(s=>this.direct11i(s)))return;
   if(fixture!==this.fixture11i||status.accountId!==data.stripe?.accountId||status.mode!==data.stripe?.mode||status.connected!==data.stripe?.connected||(fixture&&!this.accepted11i)){
    this.accept11i(false);this.stripeError11i.set(this.t('Le statut Stripe a changé. Vérifiez-le avant de continuer.','Stripe status changed. Review it before continuing.'));return;
   }
   const body=fixture?{acceptSyntheticTestData:true,replaceExisting:false}:
    {returnOrigin:window.location.origin,gdGuide:true,replaceExisting:false,expectedAccountId:status.accountId};
   const result=await firstValueFrom(this.http.post<any>(base+(fixture?'test/provision':'connect'),body,{headers}).pipe(timeout(60000)));
   if(!valid())return;
   if(fixture){
    this.accept11i(false);
    if(result?.connected!==true)throw Error('provision');
    this.data.set({...stage,stripe:result});
    this.notice.set(this.t('Compte Stripe de test connecté.','Test Stripe account connected.'));
    return;
   }
   const url=new URL(result.url);
   if(url.origin!=='https://connect.stripe.com'||url.username||url.password)throw Error('url');
   window.location.assign(url.href);leaving=true;
  }catch{
   if(valid())this.stripeError11i.set(this.t('Configuration Stripe interrompue. Réessayez ou consultez Paiements.','Stripe setup interrupted. Retry or check Payments.'));
  }finally{if(!leaving)this.stripeBusy11i.set(false);}
 }
 @HostListener('window:pageshow',['$event'])
 restore11i(e:PageTransitionEvent){if(e.persisted){this.stripeBusy11i.set(false);this.accept11i(false);void this.load();}}

 readonly guidedParams=guidedParams;
 previewName11='';
 forget11(){
  remove11(this.access.authenticatedUid);
  this.source=null;this.previewName11='';
 }
 private guideRouter=inject(Router);
 private guideRoute=inject(ActivatedRoute);
 readonly notice=signal('');
 readonly canSkip11y5=openBookings11y5;
 get compact11y5(){
  return minimal11y4(this.access)&&this.access.isOwner&&this.access.viewMode==='owner'&&this.guideRoute.snapshot.queryParamMap.get('setup')!=='full';
 }
 private after=this.guideRoute.snapshot.queryParamMap.get('gdAfter')||'';
 readonly access=inject(AssetAccessService);
 private lang=inject(LanguageService);
 private auth=inject(ReservationAuthService);
 private http=inject(HttpClient);

 readonly busy=signal(false);
 readonly failed=signal(false);
 private data=signal<{uid:string;identity:any;rows:any;site:any;stripe:any;draft:boolean}|null>(null);
 private disposed=false;
 private last=0;
 t(fr:string,en:string){return this.lang.currentLanguage==='fr'?fr:en;}
 private cached?:ReturnType<typeof ownerPlan>;
 private source:unknown;
 private fr=false;
 get plan(){
  const s=this.data(),fr=this.lang.currentLanguage==='fr';
  if(!s||s.uid!==this.access.authenticatedUid||!this.access.isOwner)return null;
  if(this.source!==s||fr!==this.fr){
   this.source=s;this.fr=fr;
   this.cached=ownerPlan(s.uid,s.identity,s.rows,s.site,s.stripe,fr,s.draft);
   const preview=pending11(s.uid),step=this.cached.steps.find(x=>x.key==='listing');
   this.previewName11='';
   if(preview&&step&&!s.draft&&Array.isArray(s.rows)&&!this.cached.hasListing){
    this.previewName11=preview.draft.name;
    step.title=this.t('Reprendre mon annonce importée','Resume my imported listing');
    step.note=this.previewName11;
    step.params={create:'1',resume11:'1'};
   }
  }
  return this.cached;
 }
 ngOnInit(){void this.load();}
 ngOnDestroy(){this.disposed=true;}
 @HostListener('window:focus')
 resume(){if(Date.now()-this.last>10000)void this.load();}
 async load(){
  if(this.stripeBusy11i())return;
  if(this.busy()||this.disposed)return;
  this.busy.set(true);this.failed.set(false);this.notice.set('');
  try{
   const user=await this.auth.user(),uid=user.uid;
   const headers={Authorization:'Bearer '+await user.getIdToken()};
   const valid=()=>!this.disposed&&uid&&uid===this.access.authenticatedUid&&this.access.isOwner;
   if(!valid())throw Error('session_changed');
   const get=(url:string)=>firstValueFrom(this.http.get<any>(url,{headers}).pipe(timeout(12000))).catch(()=>null);
   const [identity,rows,site,stripe,draft]=await Promise.all([
    get('/api/owner/identity'),get('/api/owner/listings'),get('/api/owner/site-settings'),
    get('/api/owners/'+encodeURIComponent(uid)+'/stripe/status'),localDraft(uid)
   ]);
   if(!valid())throw Error('session_changed');
   this.data.set({uid,identity,rows,site,stripe,draft});
   const after=this.after,plan=this.plan;
   if(plan&&valid()&&this.compact11y5&&openBookings11y5(plan)&&!this.previewName11&&
      !this.guideRoute.snapshot.queryParamMap.keys.some(k=>!['pwa','source','utm_source'].includes(k))&&!this.guideRouter.getCurrentNavigation()){
    await this.guideRouter.navigateByUrl('/owner/activity/reservations',{replaceUrl:true}).catch(()=>false);
    return;
   }
   if(after&&plan&&valid()&&this.guideRoute.snapshot.queryParamMap.get('gdAfter')===after){
    this.after='';
    const sitePart=plan.storefront.fields.find(f=>after==='site-'+f.key);
    if(sitePart&&plan.storefront.known)this.notice.set(sitePart.name+' · '+sitePart.label);
    const item=after==='review'?plan.proof:after==='site'?plan.web:plan.steps.find(s=>s.key===after);
    if(item?.state==='done'||item?.state==='wait'){
     this.notice.set(item.title+' · '+item.label);
    }else if(after==='stripe'&&item?.state==='fix'){
     this.notice.set(this.t('Stripe demande encore des informations.','Stripe needs more information.'));
    }
    void this.guideRouter.navigate([],{
     relativeTo:this.guideRoute,queryParams:{gdAfter:null},queryParamsHandling:'merge',replaceUrl:true
    }).catch(()=>this.failed.set(true));
   }
  }catch{this.data.set(null);this.failed.set(true);}
  finally{this.last=Date.now();this.busy.set(false);}
 }
}
