import {Injectable,signal,inject,DestroyRef,NgZone} from '@angular/core';
import {HttpClient,HttpResponse,HttpRequest} from '@angular/common/http';
import {firstValueFrom,timeout} from 'rxjs';
import {MessageNotificationsService} from '../messaging/message-notifications.service';
import {ReservationAuthService} from './reservation-auth.service';
import {gdSidebarTotals} from './gd-sidebar-totals';
import {GdLoading} from './gd-loading';

@Injectable({providedIn:'root'})
export class GdSidebar {
 private http=inject(HttpClient);
 private auth=inject(ReservationAuthService);
 private messages=inject(MessageNotificationsService);
 private loading=inject(GdLoading);
 private zone=inject(NgZone);
 private destroy=inject(DestroyRef);
 private scope='';
 private totals=signal<Record<string,number>>({});
 private unread=signal(0);
 private seq=0;
 private latest=new Map<string,number>();
 private fresh=new Map<string,number>();
 private busy=new Set<string>();
 private dirty=new Set<string>();
 private noticeAfter=0;
 private timer?:ReturnType<typeof setTimeout>;
 private context:()=>{role:string;uid:string}=()=>({role:'',uid:''});
 private sync(){
  const {uid,role}=this.context();
  const scope=uid&&(role==='owner'||role==='admin')?role+':'+uid:'';
  if(scope!==this.scope){
   this.scope=scope;this.noticeAfter=0;this.latest.clear();this.busy.clear();this.dirty.clear();this.fresh.clear();this.totals.set({});
  }
  return {scope,role,uid};
 }
 private sources(role:string,uid:string):Record<string,string>{
  return role==='admin'?{admin:'/api/platform/admin/overview'}:{
   assets:'/api/owner/listings',sites:'/api/owner/site-settings',bookings:'/api/owners/'+encodeURIComponent(uid)+'/bookings'};
 }
 count(role:string,uid:string,key:string){
  if(!uid||!['admin','owner'].includes(role))return 0;
  if(key==='messages')return this.messages.uid===uid?this.unread():0;
  const values=this.totals();
  return this.scope===role+':'+uid?values[key]||0:0;
 }
 private invalidate(keys?:string[]){
  const {scope,role,uid}=this.sync();if(!scope)return;
  for(const k of keys||Object.keys(this.sources(role,uid))){
   this.fresh.delete(k);this.dirty.add(k);
  }
  this.queue();
 }
 private queue(){
  if(this.timer)return;
  this.timer=setTimeout(()=>{this.timer=undefined;void this.refresh();},1300);
 }
 private begin(k:string){
  const n=++this.seq;this.latest.set(k,n);this.busy.add(k);this.dirty.delete(k);return n;
 }
 private finish(k:string,n:number,value?:Record<string,number>){
  this.sync();
  if(this.latest.get(k)!==n)return;
  this.busy.delete(k);
  if(value)this.totals.update(v=>({...v,...value}));
  if(this.dirty.has(k))this.queue();
  else this.fresh.set(k,Date.now()+(value?300000:30000));
 }
 private async refresh(){
  const {uid,role,scope}=this.sync();
  if(!scope||document.hidden)return;
  for(const [k,path] of Object.entries(this.sources(role,uid))){
   if(this.busy.has(k)||(this.fresh.get(k)||0)>Date.now())continue;
   const n=this.begin(k);
   void (async()=>{
    try{
     const user=await this.auth.user();
     if(user.uid!==uid)throw Error();
     const token=await user.getIdToken();
     if(this.sync().scope!==scope||this.latest.get(k)!==n)return;
     const r=await firstValueFrom(this.http.get<any>(path,{params:{gdSidebar:'1'},headers:{Authorization:'Bearer '+token}}).pipe(timeout(25000)));
     if(!r?.gdSidebar)throw Error();
     this.finish(k,n,r.gdSidebar);
    }catch{this.finish(k,n);}
   })();
  }
 }
 private watch(req:HttpRequest<unknown>){
  const {scope,uid,role}=this.sync();
  if(!scope)return;
  const url=req.urlWithParams.split('?')[0];
  const source=Object.entries(this.sources(role,uid)).find(([,v])=>v===url)?.[0];
  if(req.method==='GET'){
   if(!source||/[?&]view=workspace/.test(req.urlWithParams))return;
   const n=this.begin(source);
   return (event?:HttpResponse<unknown>)=>this.finish(source,n,event?gdSidebarTotals(source,event.body,uid):undefined);
  }
  if(!/^\/api\/(?:owner[s]?\/|platform\/admin\/|manage\/|admin\/bookings|bookings\/|me\/feedback)/.test(url)||
     /\/(portraits|photos|upload)$/.test(url))return;
  return (event?:HttpResponse<unknown>)=>{
   if(!event||scope!==this.sync().scope)return;
   this.invalidate(role==='admin'?['admin']:url.includes('site-settings')?['sites']:
     /booking|feedback|reservation|cancel/.test(url)?['bookings']:['assets']);
  };
 }
 start(context:()=>{role:string;uid:string}){
  if(typeof window==='undefined')return;
  this.context=context;
  this.loading.sidebarWatch=req=>this.watch(req);
  const sub=this.messages.summary.subscribe(v=>this.unread.set(Math.max(0,Number(v?.unreadMessages)||0)));
  const notice=this.messages.notice.subscribe(v=>{
   if(!v||!this.sync().scope)return;
   const now=Date.now();
   if(now>=this.noticeAfter){
    this.noticeAfter=now+60000;
    this.invalidate();
   }else{
    for(const [k,t] of this.fresh)this.fresh.set(k,Math.min(t,this.noticeAfter));
   }
  });
  const wake=()=>{
   if(!document.hidden){
    const limit=Date.now()+240000;
    for(const [k,t] of this.fresh)if(t<limit)this.fresh.delete(k);
    this.queue();
   }
  };
  window.addEventListener('focus',wake);
  document.addEventListener('visibilitychange',wake);
  this.queue();
  const interval=this.zone.runOutsideAngular(()=>setInterval(()=>{
   if(!document.hidden)this.zone.run(()=>this.queue());
  },30000));
  this.destroy.onDestroy(()=>{
   this.loading.sidebarWatch=undefined;sub.unsubscribe();notice.unsubscribe();
   window.removeEventListener('focus',wake);document.removeEventListener('visibilitychange',wake);
   clearInterval(interval);clearTimeout(this.timer);
  });
 }
 changed(){this.sync();this.queue();}
}
