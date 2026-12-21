import {GdAddressComponent} from '../shared/gd-address.component';
/* eslint-disable max-len */
import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { IonicModule } from '@ionic/angular';
import { FormsModule, ReactiveFormsModule } from '@angular/forms';
import { CookieModule } from 'ngx-cookie';

import { LoginComponent } from './login/login.component';
import { SignupComponent } from './signup/signup.component';
import { ForgotPasswordComponent } from './forgotpwd/forgotpwd.component';

import { GodigitalbModule } from 'godigital-lib';

import { LoginRoutingModule } from './login.router.module';
import { SiteTextPipe } from '../home/site-text.pipe';

import { ResourceRoutePipe } from '../services/resource-route.pipe';
@NgModule({
  declarations: [LoginComponent, SignupComponent, ForgotPasswordComponent],
  imports: [GdAddressComponent,
    CommonModule,
    ResourceRoutePipe,
    IonicModule,
    LoginRoutingModule,
    FormsModule, ReactiveFormsModule,
    CookieModule.forRoot(),
    GodigitalbModule,
    SiteTextPipe,
  ],
  providers:[]
})
export class LoginModule { }
