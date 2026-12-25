import {Component,inject,signal} from '@angular/core';
import {CommonModule} from '@angular/common';
import {FormsModule} from '@angular/forms';
import {Router,RouterLink} from '@angular/router';
import {LanguageService} from '../services/language.service';
import {stash11} from '../services/preview11';

@Component({standalone:true,imports:[CommonModule,FormsModule,RouterLink],template:`
<main>
 <a routerLink="/">← GoDirect</a>
 <h1>{{t('Découvrez votre futur site','Preview your booking site')}}</h1>
 <form (ngSubmit)="load()" *ngIf="!result()">
  <label>{{t('Lien de votre annonce Airbnb, Booking.com, Abritel, Vrbo, SamBoat ou Click&Boat','Your Airbnb, Booking.com, Abritel, Vrbo, SamBoat or Click&Boat listing URL')}}
   <input type="url" required name="link" maxlength="4096" [(ngModel)]="url" placeholder="https://…" [disabled]="busy()">
  </label>
  <label class="rights"><input type="checkbox" name="rights" [(ngModel)]="rights" [disabled]="busy()">
   {{t('Je suis autorisé à réutiliser le texte et les photos de cette annonce.','I have permission to reuse this listing’s text and photos.')}}</label>
  <button [disabled]="busy()||!url.trim()||!rights">{{busy()?t('Lecture de l’annonce…','Reading listing…'):t('Voir mon site','Preview my site')}}</button>
  <p>{{t('Aucun compte requis. Rien ne sera publié.','No account needed. Nothing will be published.')}}</p>
  <a routerLink="/account/signup" [queryParams]="owner">{{t('Créer mon annonce manuellement','Create my listing manually')}}</a>
 </form>
 <p *ngIf="issue()" role="alert">{{issue()}}</p>
 <ng-container *ngIf="result() as r">
  <div class="bar"><strong>{{t('Aperçu privé · non publié','Private preview · unpublished')}}</strong>
   <button class="plain" (click)="reset()">{{t('Changer de lien','Change link')}}</button></div>
  <article>
   <header>
    <img *ngIf="r.draft.photos[0]" [src]="r.draft.photos[0]" (error)="broken()" referrerpolicy="no-referrer" alt="">
    <div><small>{{r.draft.location.city}}</small><h2>{{title||t('Votre titre','Your title')}}</h2><p>{{intro}}</p></div>
   </header>
   <section><small>{{r.draft.assetType==='boat'?t('BATEAU','BOAT'):t('LOGEMENT','ACCOMMODATION')}}</small>
   <h3>{{r.draft.name}}</h3>
   <p>{{r.draft.description | slice:0:320}}{{r.draft.description.length>320?'…':''}}</p>
   <p *ngIf="r.draft.reviewScore as rating">★ {{rating.score}} / {{rating.maximum}} · {{rating.count}} {{t('avis externes','external reviews')}}</p>
   <div class="photos" *ngIf="r.draft.photos.length>1">
    <button *ngFor="let photo of r.draft.photos; index as i" (click)="cover(i)" [attr.aria-pressed]="i===0" [attr.aria-label]="t('Couverture ','Cover ')+(i+1)">
     <img [src]="photo" (error)="broken(photo)" loading="lazy" referrerpolicy="no-referrer" alt="">
    </button>
   </div>
   <small>{{r.draft.photos.length?t('Choisissez une photo de couverture.','Choose a cover image.'):t('Aucune photo accessible. Vous pourrez en ajouter après inscription.','No photos available. Add photos after signup.')}}</small></section>
  </article>
  <section class="edit">
   <h3>{{t('Personnalisez votre accueil','Personalize your homepage')}}</h3>
   <label>{{t('Titre du site','Website title')}}<input maxlength="100" [(ngModel)]="title"></label>
   <label>{{t('Présentation','Introduction')}} · {{intro.length}} / 220<textarea rows="3" maxlength="220" [(ngModel)]="intro"></textarea></label>
   <details [open]="manual"><summary>{{t('Modifier le texte de l’annonce','Edit listing details')}}</summary>
    <label>{{t('Nom du bien','Listing name')}}<input maxlength="120" [(ngModel)]="r.draft.name"></label>
    <label>{{t('Description','Description')}}<textarea rows="5" maxlength="10000" [(ngModel)]="r.draft.description"></textarea></label>
   </details>
   <p>{{t('Brouillon disponible 24 h dans ce navigateur. Après inscription, vérifiez les photos, le prix et les disponibilités avant de soumettre votre annonce.','Draft available for 24 hours in this browser. Check photos, price and availability after signup before submitting.')}}</p>
   <button (click)="join()" [disabled]="!title.trim()||!r.draft.name.trim()">{{t('Créer mon espace et conserver ce brouillon','Sign up and keep this draft')}}</button>
   <p role="alert" *ngIf="storageError">{{t('Stockage indisponible. Autorisez le stockage du site pour conserver votre aperçu.','Enable site storage to keep this preview.')}}</p>
  </section>
 </ng-container>
</main>`,styles:[`
:host{display:block;color:#123e35;background:#f8f7f2;min-height:75vh}
main{max-width:1060px;margin:auto;padding:32px 5% 80px;overflow-wrap:anywhere}
h1{font-size:clamp(28px,4vw,48px);letter-spacing:-.04em;margin:28px 0}
form,.edit,article{background:white;border:1px solid #dfe7df;border-radius:20px;overflow:hidden}
form,.edit,section{padding:clamp(16px,3vw,32px)}.edit{margin-top:20px}
a,summary{font-weight:600;color:#145545;cursor:pointer}label{display:block;font-weight:600;margin-bottom:16px}
input,textarea{box-sizing:border-box;display:block;width:100%;margin-top:6px;border:1px solid #aebfb7;border-radius:10px;padding:13px;font:inherit;font-weight:400;background:white;color:#163e35}
.rights,.bar,.photos{display:flex;align-items:center;gap:12px}.rights{font-weight:400}.rights input{width:20px;height:20px;flex:none;margin:0}
.bar{justify-content:space-between;margin-bottom:14px;flex-wrap:wrap}
button{border:none;background:#064c39;color:white;font:inherit;font-weight:650;border-radius:11px;padding:14px 20px;cursor:pointer}
button:disabled{opacity:.55;cursor:default}.plain{background:#e2eee7;color:#13493c}
header{background:#185548;position:relative;display:grid;align-items:end;min-height:clamp(320px,40vw,490px)}
header img{position:absolute;width:100%;height:100%;object-fit:cover;inset:0}
header div{position:relative;padding:clamp(20px,5vw,60px);background:linear-gradient(90deg,#062a24ef,#05211baa 60%,#05211b30);color:white;display:flex;flex-direction:column;justify-content:center;align-self:stretch}
h2,h3,p,small{color:inherit}h2{font:500 clamp(30px,4vw,55px)/1.08 Georgia,serif;max-width:19ch;margin:12px 0;text-wrap:balance}
p{line-height:1.55;max-width:62ch;margin:14px 0}header p{max-width:46ch}h3{font-size:24px;margin:6px 0 16px}
.photos{overflow-x:auto;padding:5px;margin:12px 0}.photos button{flex:none;padding:0;overflow:hidden}.photos img{display:block;width:108px;height:72px;object-fit:cover}
.photos button[aria-pressed=true]{outline:3px solid #237557;outline-offset:2px}details label{margin-top:12px}[role=alert]{color:#a32b20}
`]})
export class Preview11Component{
 private lang=inject(LanguageService);private router=inject(Router);
 t(fr:string,en:string){return this.lang.currentLanguage==='fr'?fr:en;}
 owner={role:'assetOwner',returnUrl:'/owner/listings'};
 url='';rights=false;busy=signal(false);issue=signal('');result=signal<any>(null);
 title='';intro='';manual=false;storageError=false;
 private abort?:AbortController;
 ngOnDestroy(){this.abort?.abort();}
 reset(){this.result.set(null);this.issue.set('');this.rights=false;this.storageError=false;this.manual=false;}
 cover(i:number){const p=this.result().draft.photos;if(i)p.unshift(...p.splice(i,1));}
 broken(photo?:string){const r=this.result();if(!r)return;const p=r.draft.photos;r.draft.photos=p.filter((x:string)=>x!==(photo||p[0]));}
 async load(){
  if(!this.rights||this.busy())return;
  this.issue.set('');this.busy.set(true);
  const a=this.abort=new AbortController(),timer=setTimeout(()=>a.abort(),24000);
  try{
   const response=await fetch('/api/public/listing-preview',{method:'POST',credentials:'omit',signal:a.signal,headers:{'Content-Type':'application/json','X-GD-Preview':'1'},body:JSON.stringify({url:this.url.trim().split(/[?#]/)[0],rightsConfirmed:true})});
   const r=await response.json();
   if(!response.ok){
    if(r.error==='import_page_unavailable'){
     this.manual=true;this.issue.set(this.t('La plateforme ne fournit pas le contenu. Saisissez votre titre et votre description pour créer l’aperçu.','Listing unavailable. Enter your own title and description below.'));
     this.title='';this.intro='';
     this.result.set({sourceUrl:this.url.split(/[?#]/)[0],draft:{assetType:/(?:^|\.)(?:clickandboat\.com|samboat\.(?:fr|com))$/.test(new URL(this.url).hostname)?'boat':'property',name:'',description:'',photos:[],location:{}}});return;
    }
    this.issue.set(response.status===429?this.t('Trop de demandes. Réessayez dans une minute.','Please try again in a minute.'):this.t('Vérifiez le lien public complet de l’annonce Airbnb, Booking.com, Abritel, Vrbo, SamBoat ou Click&Boat.','Check the full public Airbnb, Booking.com, Abritel, Vrbo, SamBoat or Click&Boat listing link.'));return;
   }
   this.title=r.draft.name.split(/ (?:-|–|·) (?:Airbnb|Click&Boat|Booking\.com|SamBoat|Abritel|Vrbo)/i)[0].slice(0,100);const text=r.draft.description.replace(/\s+/g,' ').trim();
   this.intro=text.length>220?text.slice(0,219).replace(/\s+\S*$/,'')+'…':text;
   this.result.set(r);
  }catch{this.issue.set(this.t('Import interrompu. Réessayez ou créez votre annonce manuellement.','Try again or create your listing manually.'));}
  finally{clearTimeout(timer);this.busy.set(false);}
 }
 join(){
  try{
   if(!this.rights||!this.result()?.draft?.name?.trim())return;
   const preview11=stash11({...this.result(),confirmed11f:true},this.title,this.intro);
   void this.router.navigate(['/account/signup'],{queryParams:{...this.owner,preview11}});
  }catch{this.storageError=true;}
 }
}
