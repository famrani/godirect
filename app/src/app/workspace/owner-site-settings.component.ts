import {gdSameEnvironment11o,gdPublicPrefix11o,isTestSite} from '../services/portal-policy';
import {ShareSite11gComponent} from './share-site11g.component';
import {GdAddressComponent} from '../shared/gd-address.component';
import {ViewChild as Gd8xView} from '@angular/core';
import {Component,Input,OnInit} from '@angular/core';
import {CommonModule} from '@angular/common';
import {FormsModule} from '@angular/forms';
import {pending11} from '../services/preview11';
import {inject as guideInject} from '@angular/core';
import {ActivatedRoute as GuideRoute,Router as GuideRouter,RouterLink} from '@angular/router';
import {HttpClient} from '@angular/common/http';
import {firstValueFrom} from 'rxjs';
import {timeout as gdContactTimeout} from 'rxjs';
import {ReservationAuthService} from '../services/reservation-auth.service';
@Component({standalone:true,imports:[ShareSite11gComponent,GdAddressComponent,CommonModule,FormsModule,RouterLink],template:`
<div class="site-settings" [class.embedded]="prefixOnly"><h1 *ngIf="!prefixOnly">{{part10?'Configurer mon site internet':'Paramètres de mon site'}}</h1>
 <p *ngIf="part10" role="status">Étape 5 · {{part10==='prefix'?'Adresse du site':part10==='contact'?'Coordonnées publiques (facultatif)':'Présentation et photo de couverture'}}</p>
<p *ngIf="loading" role="status">Chargement des réglages…</p>
<p *ngIf="loadError" role="alert">Impossible de charger les réglages. <button type="button" (click)="ngOnInit()">Réessayer</button></p>
<ng-container *ngIf="!loading && !loadError"><p>GoDirect vérifie vos modifications avant publication. La version actuelle reste en ligne pendant la vérification.</p>
<section *ngIf="!prefixOnly && !part10" style="background:#eff6f2;padding:1rem;border-radius:.75rem" aria-live="polite">
 <h2>Modération du site</h2>
 <p *ngFor="let item of gdSiteChecks"><strong>{{item.name}}</strong> · {{gdStatus(item.key)||'Aucune demande enregistrée'}}</p>
 <a class="preview-button" routerLink="/owner/listings">Consulter la modération des biens</a>
</section>
<p *ngIf="!canEditPrefix && !siteUrl">Créez votre première annonce pour obtenir l’adresse de votre vitrine.</p>
<nav *ngIf="!prefixOnly && !part10 && siteUrl" aria-label="Pages publiques">
  <a class="preview-button" [href]="siteUrl+'/?preview=renter'" target="_blank" rel="noopener">Voir mon accueil public <span aria-hidden="true">↗</span></a>
  <a class="preview-button" [href]="siteUrl+'/contact'" target="_blank" rel="noopener">Voir ma page Contact <span aria-hidden="true">↗</span></a>

  <gd-share-site [address]="savedPrefix + '.godirect.fr'"></gd-share-site>
</nav>
<form *ngIf="(!part10 || part10==='prefix') && (canEditPrefix || siteUrl)" #prefixForm="ngForm" (ngSubmit)="savePrefix()">
  <h2>Adresse de mon site</h2><p role="status">{{gdStatus('prefix')}}</p>
  <p *ngIf="siteUrl" class="current-address">Adresse actuelle · {{savedPrefix}}.godirect.fr</p>
  <div *ngIf="gdPendingPrefix" aria-live="polite">
    <strong class="current-address">Adresse demandée · {{gdPendingPrefix}}.godirect.fr</strong>
    <p>GoDirect doit approuver cette adresse avant son activation. Vous pouvez encore modifier votre demande ci-dessous.</p>
  </div>
  <p role="status" *ngIf="needsRepair11o">L’adresse enregistrée appartient à un autre environnement. Vérifiez le préfixe et envoyez une demande de validation. Les liens de partage sont suspendus ici.</p>
  <label for="site-prefix">Préfixe</label>
  <div class="address-input">
    <input id="site-prefix" name="prefix" [(ngModel)]="prefix" [readonly]="saving==='prefix'" (ngModelChange)="error.prefix=''; success.prefix=''" required maxlength="63"
      autocomplete="off" autocapitalize="none" spellcheck="false" aria-describedby="prefix-help">
    <span>{{suffix11o}}</span>
  </div>
  <p *ngIf="cleanedPrefix.length>63" role="alert">Adresse trop longue. Réduisez le préfixe à 58 caractères avant le suffixe.</p>
  <p id="prefix-help">Utilisez au moins six lettres. Les chiffres et les tirets sont autorisés. {{gdPrefixHint}}</p>
  <button type="submit" [disabled]="!canEditPrefix || !!saving || prefixForm.invalid || !gdCanSubmitPrefix">{{saving==='prefix' ? 'Envoi en cours…' : gdPendingPrefix ? 'Remplacer la demande' : 'Soumettre l’adresse'}}</button>
  <p *ngIf="success.prefix" role="status">{{success.prefix}}</p>
  <p *ngIf="error.prefix" role="alert">{{error.prefix}}</p>
</form>
<form *ngIf="!prefixOnly && (!part10 || part10==='intro' || part10==='cover')" (ngSubmit)="save('home')"><h2>{{part10?'Titre, présentation et couverture':'Page d’accueil'}}</h2>
 <p *ngIf="part10">Le texte et la photo sont validés ensemble. Les autres éléments de votre accueil sont conservés.</p><p role="status">{{gdStatus('home')}}</p><label>Titre<input name="title" maxlength="100" [(ngModel)]="home.title"></label><label>Présentation<textarea name="intro" rows="4" maxlength="2500" [(ngModel)]="home.intro" [readonly]="saving==='home'" aria-describedby="gd-intro-count" [attr.aria-invalid]="gdHomeIntroInvalid"></textarea>
 <small id="gd-intro-count">{{home.intro.trim().length}} / 220 caractères · Le titre et la présentation apparaissent sur la photo. Privilégiez deux phrases courtes.</small>
 <small role="alert" *ngIf="gdHomeIntroInvalid">Raccourcissez la présentation à 220 caractères pour la modifier.</small>
 <small *ngIf="!gdHomeIntroInvalid && home.intro.trim().length>220">Texte existant conservé. La suite sera accessible avec « Lire la suite ».</small></label>
<ng-container><button type="button" *ngIf="cover11 && !gdCoverChanged" [disabled]="!!saving || preparingCover" (click)="useCover11()">Utiliser la photo de l’aperçu</button><label>Photo de couverture du site
<input type="file" accept="image/jpeg,image/png,image/webp" [disabled]="!!saving || preparingCover" (change)="chooseCover($event)"></label>
<small>Choisissez une photo horizontale pour l’ensemble du site. Sans couverture, la photo du bien apparaît uniquement si une seule annonce est publiée.</small>
<p role="status" *ngIf="preparingCover">Préparation de la photo…</p>
<div *ngIf="home.coverImage">
<img [src]="home.coverImage" alt="Aperçu de la couverture" style="display:block;width:100%;max-height:18rem;object-fit:contain;border-radius:12px">
</div>
</ng-container><div class="home-actions" aria-label="Actions de la page d’accueil" role="group">
  <button type="submit" [disabled]="!!saving || preparingCover || gdHomeIntroInvalid">Soumettre l’accueil</button>
  <button *ngIf="home.coverImage" class="remove-cover" type="button" [disabled]="!!saving || preparingCover" (click)="home.coverImage=''; gdCoverChanged=true; success.home=''; error.home=''">Retirer la couverture</button>
</div>
<p role="status">{{success.home}}</p><p *ngIf="error.home" role="alert">{{error.home}}</p></form>
<form *ngIf="!prefixOnly && (!part10 || part10==='contact')" (ngSubmit)="save('contact')"><h2>Coordonnées publiques</h2><p role="status">{{gdStatus('contact')}}</p><p>Après validation, les champs renseignés seront visibles sur votre page Contact. Effacez ceux que vous souhaitez garder privés.</p>
 <p *ngIf="prefilled10" role="status">Coordonnées proposées à partir de votre profil. Vous pouvez les modifier avant envoi.</p>
 <p *ngIf="profileMissing10" role="status">Profil indisponible. Vous pouvez saisir vos coordonnées manuellement.</p>
 <button type="button" *ngIf="canFill10" [disabled]="!!saving" (click)="fill10()">Compléter les champs vides avec mon profil</button>
 <label>E-mail<input name="email" type="email" email maxlength="254" [(ngModel)]="contact.email"></label><label>Téléphone<input name="phone" type="tel" maxlength="40" [(ngModel)]="contact.phone"></label><h3>Adresse publique en France (facultative)</h3>
<p>Indiquez le numéro et la voie sur la première ligne, puis le complément éventuel sur la seconde. La voie sera vérifiée par l’IGN.</p>
<gd-address #publicField kind="public" [place]="gd8xPlace" (edited)="resetCheck10()"></gd-address>
<p *ngIf="gd8xLine.length>300" role="alert">L’adresse ne doit pas dépasser 300 caractères.</p>
<div *ngIf="gd8xLine">
 <button type="button" [disabled]="checking10 || !!saving || publicField.invalid || gd8xLine.length>300" (click)="check10()">{{checking10?'Vérification en cours…':'Vérifier l’adresse'}}</button>
 <p role="status" *ngIf="verified10 && checkedLine10===gd8xLine">Adresse reconnue par l’IGN · {{verified10}}</p>
 <p role="alert" *ngIf="checkError10">{{checkError10}}</p>
 </div>
 <button [disabled]="!!saving || checking10 || publicField.invalid || gd8xLine.length>300">{{saving==='contact'?'Vérification en cours…':'Soumettre les coordonnées'}}</button><p role="status">{{success.contact}}</p><p *ngIf="error.contact" role="alert">{{error.contact}}</p></form>
<footer *ngIf="!prefixOnly && !saving && !preparingCover">
  <a *ngIf="guideRoute.snapshot.queryParamMap.get('gdGuide')==='site';else usualReturn" class="preview-button" routerLink="/owner/dashboard" [queryParams]="{gdAfter:'site'}">{{part10?'Retour au tableau de bord':'Terminer et revenir au tableau de bord'}}</a>
  <ng-template #usualReturn><a *ngIf="siteUrl; else noSite" class="preview-button" [href]="siteUrl+'/?preview=renter'">Terminer et revenir à mon site</a>
  <ng-template #noSite><a class="preview-button" routerLink="/owner/listings">Retour à mes biens</a></ng-template></ng-template>
</footer>
</ng-container></div>`,styles:[`.site-settings{max-width:48rem;margin:auto;padding:1.2rem;color:#173d37}nav{display:flex;gap:1rem;flex-wrap:wrap}form{padding:1rem;margin:1rem 0;background:white;border:1px solid #d0dfd8;border-radius:12px}label{display:grid;gap:.35rem;margin:.7rem 0}input,textarea{padding:.6rem;border:1px solid #acbdb6;border-radius:6px;min-width:0}button{background:#175348;color:white;border:0;border-radius:8px;padding:.65rem}p[role=alert]{color:#9c2519}
.site-settings.embedded{max-width:none;padding:0}
.home-actions{display:flex;flex-wrap:wrap;align-items:center;gap:.75rem;margin-top:1rem}
.home-actions .remove-cover{background:white;color:#175348;border:1px solid #a9c5b9}
.home-actions .remove-cover:hover:not(:disabled){background:#eff6f2}
.preview-button{display:inline-flex;align-items:center;gap:.45rem;padding:.65rem .85rem;border:1px solid #a9c5b9;border-radius:8px;background:#eff6f2;color:#173d37;font-weight:600;text-decoration:none}
.preview-button:hover{background:#e2f0e9}
.preview-button:focus-visible,button:focus-visible{outline:2px solid #175348;outline-offset:3px}
.address-input{display:flex;align-items:center;gap:.5rem}.address-input input{flex:1}
.current-address{font-weight:600;overflow-wrap:anywhere}button:disabled{opacity:.55}
`]})
export class OwnerSiteSettingsComponent implements OnInit{
 readonly guideRoute=guideInject(GuideRoute);
 private guideRouter=guideInject(GuideRouter);
 get part10(){
  const q=this.guideRoute.snapshot.queryParamMap,p=q.get('part')||'';
  return !this.prefixOnly&&q.get('gdGuide')==='site'&&['prefix','intro','cover','contact'].includes(p)?p:'';
 }
 private back10(part:string){
  if(!part||this.part10!==part||this.guideRouter.url.split(/[?#]/)[0]!=='/owner/site-settings')return;
  void this.guideRouter.navigate(['/owner/dashboard'],{queryParams:{gdAfter:'site-'+part},replaceUrl:true}).catch(()=>false);
 }
 gdModeration:any={};
 readonly gdSiteChecks=[{key:'home',name:'Accueil et couverture'},{key:'contact',name:'Coordonnées'},{key:'prefix',name:'Adresse du site'}];
 gdStatus(part:string){
  const r=this.gdModeration[part];
  return r?.status==='pending'?'En attente de validation par GoDirect.':r?.status==='rejected'?'Modification refusée · '+r.reason:r?.status==='approved'?'Dernière demande approuvée.':'';
 }
 @Input() prefixOnly=false;
 private readonly url='/api/owner/site-settings';
 prefix='';savedPrefix='';canEditPrefix=false;
 readonly test11o=typeof location!=='undefined'&&isTestSite(location.hostname);
 get cleanedPrefix(){return gdPublicPrefix11o(this.prefix);}
 get needsRepair11o(){return !!this.savedPrefix&&!gdSameEnvironment11o(this.savedPrefix);}
 get suffix11o(){return this.test11o&&!isTestSite(this.prefix.trim()+'.godirect.fr')?'-test.godirect.fr':'.godirect.fr';}
 get siteUrl(){return this.savedPrefix&&!this.needsRepair11o?'https://'+this.savedPrefix+'.godirect.fr':'';}
 home={title:'',intro:'',coverImage:''};
 preparingCover=false;
 private uid11='';
 cover11='';
 async useCover11(){
  if(!this.cover11||this.preparingCover||this.saving)return;
  this.preparingCover=true;
  try{
   const blob=await firstValueFrom(this.http.post('/api/owner/listing-import/photo',{url:this.cover11,rightsConfirmed:true},{headers:await this.auth.headers(),responseType:'blob'}));
   if((await this.auth.user()).uid!==this.uid11||this.gdCoverChanged)return;
   this.preparingCover=false;
   await this.prepare11(new File([blob],'cover',{type:blob.type}));
  }catch{this.error.home='Photo inaccessible. Choisissez une image sur votre appareil.';}
  finally{this.preparingCover=false;}
 }
 async chooseCover(event:Event){
   const input=event.target as HTMLInputElement;
   const file=input.files?.[0];
   input.value='';
   if(file)await this.prepare11(file);
 }
 private async prepare11(file:File){
   if(!file || this.preparingCover || this.saving)return;
   this.success.home='';this.error.home='';
   if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>12*1024*1024){
     this.error.home='Choisissez un fichier JPEG, PNG ou WebP de 12 Mo maximum.';return;
   }
   this.preparingCover=true;
   const url=URL.createObjectURL(file);
   try{
     const image=new Image();image.src=url;await image.decode();
     const canvas=document.createElement('canvas');
     for(const edge of [1600,1280,960,640]){
       const scale=Math.min(1,edge/Math.max(image.naturalWidth,image.naturalHeight));
       canvas.width=Math.max(1,Math.round(image.naturalWidth*scale));
       canvas.height=Math.max(1,Math.round(image.naturalHeight*scale));
       const ctx=canvas.getContext('2d');if(!ctx)throw Error();
       ctx.drawImage(image,0,0,canvas.width,canvas.height);
       const data=canvas.toDataURL('image/jpeg',0.8);
       if(data.startsWith('data:image/jpeg;base64,') && data.length<=450000){this.home.coverImage=data;this.gdCoverChanged=true;return;}
     }
     throw Error();
   }catch{this.error.home='Impossible de préparer cette photo. Essayez une autre image.';}
   finally{URL.revokeObjectURL(url);this.preparingCover=false;}
 }

 @Gd8xView(GdAddressComponent) gd8xField?:GdAddressComponent;
 gd8xPlace={address:'',postcode:'',city:'',country:'France'};
 gd8xLoad(value:string){
  const text=(value||'').trim();
  const m=/^(.*?)(?:,\s*|\s+)(\d{5})\s+([^,\n]+)$/s.exec(text);
  this.gd8xPlace={address:m?m[1].replace(/, /,'\n'):text,postcode:m?.[2]||'',city:m?.[3]||'',country:'France'};
 }
 get gd8xLine(){
  const p=this.gd8xPlace;
  const lines=p.address.split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
  return [...lines,[p.postcode.trim(),p.city.trim()].filter(Boolean).join(' ')].filter(Boolean).join(', ');
 }
 profile10={email:'',phone:''};
 prefilled10=false;
 profileMissing10=false;
 checking10=false;
 checkError10='';
 verified10='';
 checkedLine10='';
 private checkId10=0;
 get canFill10(){
  return !!((!this.contact.email.trim()&&this.profile10.email)||(!this.contact.phone.trim()&&this.profile10.phone));
 }
 fill10(){
  if(!this.canFill10)return;
  if(!this.contact.email.trim())this.contact.email=this.profile10.email;
  if(!this.contact.phone.trim())this.contact.phone=this.profile10.phone;
  this.prefilled10=true;
 }
 applyProfile10(s:any,profile:any){
  const text=(v:unknown)=>typeof v==='string'?v.trim():'';
  const c=s.contact||{};
  this.contact={email:text(c.email),phone:text(c.phone),address:text(c.address)};
  this.profile10={email:text(profile?.email),phone:text(profile?.phone)};
  this.prefilled10=false;
  // Empty fields in a submitted version can be intentional.
  if(!s.moderation?.contact?.status){
   const initialEmail=this.contact.email,initialPhone=this.contact.phone;
   const fresh=!initialEmail&&!initialPhone&&!this.contact.address;
   if((fresh||!Object.prototype.hasOwnProperty.call(c,'email'))&&!initialEmail)this.contact.email=this.profile10.email;
   if((fresh||!Object.prototype.hasOwnProperty.call(c,'phone'))&&!initialPhone)this.contact.phone=this.profile10.phone;
   this.prefilled10=initialEmail!==this.contact.email||initialPhone!==this.contact.phone;
  }
 }
 resetCheck10(){
  this.checkId10++;this.checking10=false;this.checkedLine10='';this.verified10='';this.checkError10='';
  this.error.contact='';this.success.contact='';
 }
 async check10(){
  const line=this.gd8xLine;
  if(!line||line.length>300||this.saving||this.checking10||!this.gd8xField||this.gd8xField.invalid)return;
  this.resetCheck10();
  const id=this.checkId10;
  this.checking10=true;
  try{
   const headers=await this.auth.headers();
   const r=await firstValueFrom(this.http.put<{verifiedAddress:string}>(this.url,{checkAddress:line},{headers}).pipe(gdContactTimeout(10000)));
   if(id!==this.checkId10||line!==this.gd8xLine)return;
   if(!r?.verifiedAddress)throw Error('missing_address');
   this.checkedLine10=line;this.verified10=r.verifiedAddress;
  }catch(e:any){
   if(id!==this.checkId10||line!==this.gd8xLine)return;
   const code=e?.error?.error;
   this.checkError10=code==='invalid_postcode_city'?'Le code postal ne correspond pas à la commune.':
    code==='public_address_unknown'?'Adresse non reconnue. Vérifiez le numéro et la voie ou choisissez une suggestion IGN.':
    code==='public_address_format'?'Vérifiez la voie et le complément d’adresse.':
    'Vérification indisponible. Réessayez dans quelques instants.';
  }finally{if(id===this.checkId10)this.checking10=false;}
 }
 contact={email:'',phone:'',address:''};loading=true;loadError=false;saving='';success={home:'',contact:'',prefix:''};error={home:'',contact:'',prefix:''};
 constructor(private http:HttpClient,private auth:ReservationAuthService){}
 async ngOnInit(){this.loading=true;this.loadError=false;try{const uid=(await this.auth.user()).uid;
 const headers=await this.auth.headers();
 const contacts=!this.prefixOnly&&(!this.part10||this.part10==='contact');
 const [s,profile]=await Promise.all([
  firstValueFrom(this.http.get<any>(this.url,{headers})),
  contacts?firstValueFrom(this.http.get<any>('/api/me/profile',{headers}).pipe(gdContactTimeout(6000))).catch(()=>null):null
 ]);
 if(!uid||(await this.auth.user()).uid!==uid)throw Error('session_changed');
 this.profileMissing10=contacts&&!profile;this.savedPrefix=/^[a-z0-9-]+$/.test(s.prefix||'')?s.prefix:'';this.gdModeration=s.moderation||{};this.prefix=this.gdModeration.prefix?.proposed||this.savedPrefix;this.canEditPrefix=s.canEditPrefix===true;this.home={...this.home,...s.home};this.home.intro=String(this.home.intro||'');this.gdBaseline=this.home.intro.trim();this.gdCoverChanged=false;this.applyProfile10(s,profile);
 this.uid11=uid;this.cover11='';
 const v11=pending11(uid);
 if(v11&&!this.prefixOnly&&!['approved','pending','rejected'].includes(this.gdModeration.home?.status)&&!this.home.title&&!this.home.intro&&!this.home.coverImage){
  this.home.title=v11.title;this.home.intro=v11.intro;this.cover11=v11.draft.photos[0]||'';
 }
 this.gd8xLoad(this.contact.address);}catch{this.loadError=true;}finally{this.loading=false;}}
 get gdPendingPrefix(){
  const item=this.gdModeration.prefix;
  return item?.status==='pending'?String(item.proposed||''):'';
 }
 get gdPrefixHint(){
  const host=typeof location==='undefined'?'':location.hostname.toLowerCase().replace(/\.$/,'');
  if(!/^(?:[a-z0-9-]+\.)?godirect\.fr$/.test(host))return '';
  return this.test11o?'Le suffixe -test est ajouté automatiquement.':'Les adresses de test sont réservées.';
 }
 get gdCanSubmitPrefix(){
  return this.canEditPrefix&&!this.saving&&!!this.cleanedPrefix&&this.cleanedPrefix.length<=63&&gdSameEnvironment11o(this.cleanedPrefix)&&this.cleanedPrefix!==this.savedPrefix&&this.cleanedPrefix!==this.gdPendingPrefix;
 }
 async savePrefix(){
  if(!this.gdCanSubmitPrefix)return;
  const requested=this.cleanedPrefix,part10=this.part10;
  this.saving='prefix'; this.success.prefix=''; this.error.prefix='';
  try{
   const result=await firstValueFrom(this.http.put<{prefix:string}>(this.url,{prefix:requested},{headers:await this.auth.headers()}));
   this.savedPrefix=result.prefix;
   this.prefix=requested;
   this.gdModeration.prefix={status:'pending',proposed:requested};this.back10(part10);
   this.success.prefix='Demande enregistrée. L’adresse actuelle reste inchangée jusqu’à validation.';
  }catch(e:any){
   const code=e?.error?.error;
   this.error.prefix=code==='asset_prefix_unavailable'?'Cette adresse est déjà réservée. Choisissez un autre préfixe.':
    code==='site_prefix_environment_mismatch'?'Préfixe incompatible avec cette adresse. '+this.gdPrefixHint:
    code==='invalid_asset_prefix'?'Choisissez un préfixe valide avec au moins six lettres.':
    code==='site_prefix_requires_asset'?'Créez un bien avant de modifier votre adresse.':'Impossible d’enregistrer l’adresse. Réessayez.';
  }finally{this.saving='';}
 }
 gdCoverChanged=false;
 gdBaseline='';
 get gdHomeIntroInvalid(){const text=this.home.intro.trim();return text.length>220&&text!==this.gdBaseline;}
 async save(section:'home'|'contact'){if(this.saving || (section==='home' && (this.preparingCover||this.gdHomeIntroInvalid)))return;if(section==='contact'){if(this.checking10||!this.gd8xField||this.gd8xField.invalid||this.gd8xLine.length>300)return;this.contact.address=this.gd8xLine;}const part10=this.part10;this.saving=section;this.success[section]='';this.error[section]='';try{const body=section==='home'?{home:{title:this.home.title,intro:this.home.intro,...(this.gdCoverChanged?{coverImage:this.home.coverImage}:{})}}:{...this.contact};await firstValueFrom(this.http.put(this.url,body,{headers:await this.auth.headers()}));if(section==='home'){this.cover11='';this.gdBaseline=this.home.intro.trim();this.gdCoverChanged=false;}this.gdModeration[section]={status:'pending'};this.back10(part10);}catch(e:any){
 const code=e?.error?.error;
 this.error[section]=code==='invalid_postcode_city'?'Le code postal et la commune ne correspondent pas.':
 code==='public_address_unknown'?'Voie ou numéro introuvable dans cette commune. Sélectionnez une suggestion IGN.':
 code==='public_address_format'?'Vérifiez la voie, le complément, le code postal et la commune.':
 code==='public_address_unavailable'?'La vérification IGN est momentanément indisponible. Gardez cette page ouverte et réessayez.':code==='site_dispatch_pending'?'Demande enregistrée. Cliquez à nouveau sur Soumettre pour relancer la notification à GoDirect.':code==='site_save_uncertain'||e?.status===0
 ?'Connexion interrompue. Vérifiez la demande dans un autre onglet avant de réessayer.'
 :code==='site_revision_changed'?'Cette demande a changé. Copiez vos modifications puis actualisez la page.'
 :e?.status===400?'Vérifiez les champs puis réessayez.'
 :'Enregistrement impossible pour le moment. Réessayez dans quelques instants.';
}finally{this.saving='';}}
}
