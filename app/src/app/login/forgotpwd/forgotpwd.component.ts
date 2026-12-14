import {Component,ChangeDetectorRef} from '@angular/core';
import {FormControl,Validators} from '@angular/forms';
import {HttpClient} from '@angular/common/http';
import {LanguageService} from '../../services/language.service';
import {requestPasswordReset} from '../request-password-reset';

@Component({
  standalone:false, selector:'app-forgotpwd',
  templateUrl:'./forgotpwd.component.html',styleUrls:['./forgotpwd.component.css']
})
export class ForgotPasswordComponent {
  readonly email=new FormControl('',{nonNullable:true,validators:[Validators.required,Validators.email,Validators.maxLength(254),Validators.pattern(/^[^\s@]+@[^\s@]+\.[^\s@.]+$/)]});
  sending=false;
  done=false;
  error=false;
  constructor(private http:HttpClient,public language:LanguageService,private cd:ChangeDetectorRef){}
  get invalid(){return this.email.invalid && (this.email.touched||this.email.dirty);}
  get fr(){return this.language.currentLanguage==='fr';}
  async submit(){
    if(this.sending||this.done)return;
    this.email.setValue(this.email.value.trim());
    this.email.markAsTouched();
    if(this.email.invalid)return;
    this.sending=true;
    this.error=false;
    try{
      await requestPasswordReset(this.http,this.email.value,this.language.currentLanguage);
      this.done=true;
    }catch{this.error=true;}
    finally{this.sending=false;this.cd.markForCheck();}
  }
}
