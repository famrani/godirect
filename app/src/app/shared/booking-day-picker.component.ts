import {CommonModule} from '@angular/common';
import {HttpClient} from '@angular/common/http';
import {Component,EventEmitter,Input,OnChanges,Output,SimpleChanges} from '@angular/core';
import {firstValueFrom,timeout} from 'rxjs';
import {monthCells,parisDay,calendarEventOnDay} from '../services/asset-calendar-view';
import {LanguageService} from '../services/language.service';
import {ReservationAuthService} from '../services/reservation-auth.service';

@Component({
 selector:'app-booking-day-picker',
 standalone:true,
 imports:[CommonModule],
 template:`
 <div class="picker">
   <span class="field-label">{{label}}</span>
   <button type="button" class="trigger" #trigger [attr.aria-expanded]="open" [attr.aria-label]="label+': '+(value||choose)" [disabled]="disabled || !assetId || (afterStart && !after)" (click)="toggle()">{{value ? format(value) : choose}}</button>
   <div class="calendar" *ngIf="open" (keydown.escape)="open=false;trigger.focus()">
     <div class="controls"><button type="button" [disabled]="month <= minimumMonth" (click)="move(-1)" [attr.aria-label]="fr?'Mois précédent':'Previous month'">‹</button><strong>{{heading}}</strong><button type="button" (click)="move(1)" [attr.aria-label]="fr?'Mois suivant':'Next month'">›</button></div>
     <div class="grid">
       <span *ngFor="let day of weekdays" class="weekday">{{day}}</span>
       <ng-container *ngFor="let cell of cells">
         <button *ngIf="cell.inMonth;else blank" type="button" [class.unavailable]="unavailable.has(cell.key)" [attr.aria-pressed]="cell.key===value" [attr.aria-label]="format(cell.key)+(unavailable.has(cell.key)?(fr?' : indisponible':' : unavailable'):'')" [disabled]="disabled||loading||failed||unavailable.has(cell.key)||cell.key<today||afterStart&&cell.key<after" (click)="select(cell.key,trigger)"><s *ngIf="unavailable.has(cell.key); else availableNumber">{{cell.day}}</s><ng-template #availableNumber>{{cell.day}}</ng-template></button>
         <ng-template #blank><span aria-hidden="true"></span></ng-template>
       </ng-container>
     </div>
     <p *ngIf="loading" role="status">{{fr?'Vérification des disponibilités…':'Checking availability…'}}</p>
     <p *ngIf="failed" role="alert">{{fr?'Disponibilités indisponibles.':'Could not load availability.'}} <button type="button" (click)="load()">{{fr?'Réessayer':'Retry'}}</button></p>
     <p *ngIf="!loading&&!failed"><s aria-hidden="true">12</s> {{fr?'Jour indisponible':'Unavailable day'}}</p>
   </div>
 </div>`,
 styles:[`:host{display:block;min-width:0}.field-label{display:block;margin-bottom:4px}.picker button{cursor:pointer}.picker button:disabled{cursor:default;color:#65736e;background:#f2f4f2;border-color:#dce3de}.trigger{width:100%;min-height:44px;padding:6px 9px;border:1px solid #afc7bb;border-radius:8px;background:#fff;color:#173b36;text-align:left;font:inherit}.calendar{margin-top:6px;padding:6px;border:1px solid #afc7bb;border-radius:8px;background:#fff;color:#173b36}.controls{display:flex;align-items:center;justify-content:space-between;gap:3px;margin-bottom:5px}.controls strong{font-size:.875rem;text-align:center}.calendar button{padding:0;min-height:32px;border:1px solid #d0ded5;border-radius:5px;background:#fff;color:#173b36;font:inherit}.controls button{min-width:36px;font-size:1.2rem}.grid{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:2px}.weekday{text-align:center;font-size:.65rem;overflow:hidden}.calendar .unavailable{text-decoration:line-through;color:#873b31;background:#faeeeb}.calendar button[aria-pressed=true]:not(:disabled){background:#174c40;color:#fff}.calendar p{margin:5px 0 0;font-size:.75rem}.calendar s{color:#873b31}`]
})
export class BookingDayPickerComponent implements OnChanges {
 @Input() disabled=false;
 @Input() label='';
 @Input() assetType='';
 @Input() assetId='';
 @Input() value='';
 @Input() after='';
 @Input() afterStart=false;
 @Input() privateAccess=false;
 @Input() excludeBookingId='';
 @Output() valueChange=new EventEmitter<string>();
 open=false;loading=false;failed=false;
 today=parisDay(Date.now());
 month=this.today.slice(0,7);
 cells=monthCells(+this.month.slice(0,4),+this.month.slice(5)-1);
 unavailable=new Set<string>();
 private sequence=0;
 constructor(private http:HttpClient,private language:LanguageService,private auth:ReservationAuthService){}
 get minimumMonth(){return this.today.slice(0,7);}
 get fr(){return this.language.currentLanguage==='fr';}
 get choose(){return this.fr?'Choisir une date':'Choose a date';}
 get heading(){return new Intl.DateTimeFormat(this.language.currentLanguage,{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(this.month+'-01T12:00:00Z'));}
 get weekdays(){const f=new Intl.DateTimeFormat(this.language.currentLanguage,{weekday:'short',timeZone:'UTC'});return Array.from({length:7},(_,i)=>f.format(Date.UTC(2024,0,1+i)));}
 format(key:string){return new Intl.DateTimeFormat(this.language.currentLanguage,{dateStyle:'medium',timeZone:'UTC'}).format(new Date(key+'T12:00:00Z'));}
 ngOnChanges(changes:SimpleChanges){if(changes['assetId']||changes['assetType']||changes['after']||changes['excludeBookingId']){this.sequence++;this.open=false;}}
 toggle(){if(this.open){this.open=false;this.sequence++;return;}this.today=parisDay(Date.now());const initialMonth=(this.value||this.after||this.today).slice(0,7);this.month=initialMonth<this.minimumMonth?this.minimumMonth:initialMonth;this.open=true;void this.load();}
 move(delta:number){if(delta<0&&this.month<=this.minimumMonth)return;const d=new Date(this.month+'-01T12:00:00Z');d.setUTCMonth(d.getUTCMonth()+delta);this.month=d.toISOString().slice(0,7);void this.load();}
 select(key:string,trigger:HTMLButtonElement){if(this.disabled||this.loading||this.failed||this.unavailable.has(key)||key<this.today||this.afterStart&&key<this.after)return;this.open=false;this.valueChange.emit(key);trigger.focus();}
 async load(){
  const request=++this.sequence;
  const cells=monthCells(+this.month.slice(0,4),+this.month.slice(5)-1);
  this.cells=cells;this.loading=true;this.failed=false;this.unavailable=new Set();
  const shift=(key:string,n:number)=>new Date(Date.parse(key+'T00:00:00Z')+n*86400000).toISOString();
  const params:Record<string,string>={start:shift(cells[0].key,-1),end:shift(cells[cells.length-1].key,2)};
  if(this.excludeBookingId)params.excludeBookingId=this.excludeBookingId;
  try{
   const headers=this.privateAccess||this.excludeBookingId?await this.auth.headers():undefined;
   const data=await firstValueFrom(this.http.get<any>('/api/assets/'+[this.assetType,this.assetId].map(encodeURIComponent).join('/')+'/calendar',{params,headers}).pipe(timeout(12000)));
   if(request!==this.sequence)return;
   const events=(data.events||[]).filter((e:any)=>!['cancelled','canceled','rejected','refused'].includes(String(e.status||'').toLowerCase()));
   const occupiedDays=new Set<string>(data.occupiedDays||[]);
   this.unavailable=new Set(cells.filter(c=>occupiedDays.has(c.key)||data.days?.[c.key]?.blocked||events.some((e:any)=>calendarEventOnDay(e,c.key))).map(c=>c.key));
   if(this.afterStart&&this.assetType==='property')for(const k of data.icalDepartures||[]){
    if(k>this.after&&!data.days?.[k]?.blocked)this.unavailable.delete(k);
   }
  }catch{if(request===this.sequence)this.failed=true;}
  finally{if(request===this.sequence)this.loading=false;}
 }
}
