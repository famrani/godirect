import {assetDomainSlug} from '../services/asset-domain';
import {Component,OnInit} from '@angular/core';
import {CommonModule} from '@angular/common';import {FormsModule,NgForm} from '@angular/forms';import {HttpClient} from '@angular/common/http';import {firstValueFrom} from 'rxjs';
import {PlatformLayoutComponent} from '../layout/platform-layout/platform-layout.component';import {LanguageService} from '../services/language.service';import {SiteContentService} from '../home/site-content-service/site-content.service';import {CONTACT_TEXT} from './contact-page.text';
@Component({standalone:true,imports:[CommonModule,FormsModule,PlatformLayoutComponent],templateUrl:'./contact-page.component.html',styleUrls:['./contact-page.component.scss']})
export class ContactPageComponent implements OnInit{
 readonly email='famrani@alldigitalnetwork.com';readonly phone='+33685266510';uiContent:any;busy=false;sent=false;error='';form={name:'',email:'',topic:'general',message:'',website:''};
 constructor(private http:HttpClient,public language:LanguageService,private content:SiteContentService){}
 readonly siteSlug=assetDomainSlug(typeof location==='undefined'?'':location.hostname);
 siteContact?:{email:string;phone:string;address:string};
 get sitePhone(){return this.siteContact?.phone.replace(/[^0-9+]/g,'')||'';}
 ngOnInit(){
  void this.content.getContent().then(c=>this.uiContent=c).catch(()=>{});
  if(this.siteSlug)void firstValueFrom(this.http.get<NonNullable<ContactPageComponent['siteContact']>>('/api/site-contact')).then(c=>this.siteContact=c).catch(()=>{});
 }
 t(key:string){
  const lang=this.language.currentLanguage;
  if(this.siteSlug){
   const copy:Record<string,string[]>={title:['Contacter le propriétaire','Contact the owner'],intro:['Une question sur le bien ou votre réservation ? Écrivez au propriétaire.','Questions about the rental or your booking? Send a message to the owner.'],listing:['Annonce ou réservation','Listing or booking'],unavailable:['Le formulaire du propriétaire est momentanément indisponible.','The owner’s contact form is temporarily unavailable.'],error:['Le message n’a pas été envoyé. Réessayez dans quelques instants.','The message could not be sent. Please try again shortly.'],rateLimit:['Trop de messages. Réessayez dans quinze minutes.','Too many messages. Please try again in fifteen minutes.'],address:['Adresse','Address']};
   if(copy[key])return copy[key][lang==='fr'?0:1];
  }
  return this.content.tFromContent(this.uiContent,'ui.contact.'+key,lang,CONTACT_TEXT[lang]?.[key]||CONTACT_TEXT.en[key]);
 }
 async submit(form:NgForm){if(this.busy||form.invalid)return;this.busy=true;this.sent=false;this.error='';try{const result=await firstValueFrom(this.http.post<{ok:boolean}>('/api/contact',{...this.form,language:this.language.currentLanguage}));if(!result?.ok)throw Error('send_failed');this.sent=true;this.form.message='';form.form.markAsPristine();}catch(e:any){this.error=e?.status===429?'rateLimit':e?.status===503?'unavailable':'error';}finally{this.busy=false;}}
}
