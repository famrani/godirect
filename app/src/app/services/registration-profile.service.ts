import {HttpContext} from '@angular/common/http';
import {gdDeferTerms} from './legal.interceptor';
import {Injectable} from '@angular/core';
import {HttpClient} from '@angular/common/http';
import {firstValueFrom} from 'rxjs';
import {ReservationAuthService} from './reservation-auth.service';
@Injectable({providedIn:'root'})export class RegistrationProfileService{constructor(private http:HttpClient,private auth:ReservationAuthService){}async roles():Promise<Array<{id:string,labelKey:string}>>{return firstValueFrom(this.http.get<Array<{id:string,labelKey:string}>>('/api/account-roles'));}async save(profile:any,deferTerms=false):Promise<any>{return firstValueFrom(this.http.put('/api/me/profile',profile,{context:new HttpContext().set(gdDeferTerms,deferTerms),headers:await this.auth.headers()}));}}
