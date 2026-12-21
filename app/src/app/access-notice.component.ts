import {Component,ElementRef,ViewChild,OnInit,OnDestroy,ChangeDetectorRef} from '@angular/core';
import {CommonModule} from '@angular/common';
import {NavigationEnd,Router,RouterModule} from '@angular/router';
import {Subscription} from 'rxjs';
import {StoreDbService} from 'godigital-lib';
import {AssetAccessService} from './services/asset-access.service';
import {assetDomainSlug} from './services/asset-domain';
import {isTestSite} from './services/portal-policy';

@Component({selector:'gd-access-notice',standalone:true,imports:[CommonModule,RouterModule],
template:`
 <section *ngFor="let n of alerts" role="alert">
  <strong>{{n.title}}</strong>
  <div>Motif · {{n.reason}}</div>
  <div>Pour lever la suspension · {{n.steps}}</div>
  <a routerLink="/messages" [queryParams]="n.thread?{threadId:n.thread}:{}">Contacter GoDirect</a>
 </section>
 <dialog #notice aria-labelledby="gd-review-title" (cancel)="$event.preventDefault();leave()">
  <h2 id="gd-review-title">{{kind==='account'?'Compte suspendu':kind==='asset'?'Bien en cours de révision':'Site en cours de révision'}}</h2>
  <p>{{kind==='account'?'Votre session a été fermée. Contactez GoDirect pour toute question.':'GoDirect vérifie actuellement '+(kind==='asset'?'cette annonce.':'ce site.')+' Vous allez être redirigé vers GoDirect dans quelques secondes.'}}</p>
  <button type="button" (click)="leave()">Revenir sur GoDirect</button>
 </dialog>`,
styles:[`
 :host{display:block;flex:none;max-height:28dvh;overflow:auto}
 section{background:#fff1ef;color:#88201d;border-left:5px solid #bc2924;padding:.8rem 5%;white-space:pre-line;overflow-wrap:anywhere}
 section strong{font-size:1.06rem}
 dialog{width:min(90vw,26rem);box-sizing:border-box;padding:1.6rem;border:none;border-radius:16px;color:#163f35}
 dialog::backdrop{background:#0b211cb0}h2{font-size:1.35rem;margin:0}
 button,a{display:inline-block;padding:.6rem .9rem;background:#164b40;color:white;border:0;border-radius:9px;text-decoration:none;cursor:pointer;margin-top:.5rem}
 `]})
export class AccessNoticeComponent implements OnInit,OnDestroy{
 @ViewChild('notice',{static:true}) notice!:ElementRef<HTMLDialogElement>;
 alerts:any[]=[];kind='';
 private seq=0;private busy=false;private ended=false;
 private timer?:ReturnType<typeof setInterval>;private redirect?:ReturnType<typeof setTimeout>;
 private nav?:Subscription;
 constructor(private router:Router,private store:StoreDbService,private access:AssetAccessService,private cd:ChangeDetectorRef){}
 private auth(){const a:any=this.store;return a.firebaseauth||a.firebaseAuth||a.auth;}
 ngOnInit(){
  this.nav=this.router.events.subscribe(e=>{if(e instanceof NavigationEnd)this.check();});
  window.addEventListener('focus',this.check);
  window.addEventListener('gd-session-check',this.check);
  this.timer=setInterval(()=>{if(!document.hidden)void this.check();},60000);
  document.addEventListener('visibilitychange',this.visibleCheck);
  this.check();
 }
 ngOnDestroy(){
  document.removeEventListener('visibilitychange',this.visibleCheck);
  this.ended=true;this.seq++;clearInterval(this.timer);clearTimeout(this.redirect);this.nav?.unsubscribe();
  window.removeEventListener('focus',this.check);window.removeEventListener('gd-session-check',this.check);
 }
 leave(){location.replace(isTestSite(location.hostname)?'https://test-platform.godirect.fr/':'https://godirect.fr/');}
 private show(kind:string){
  if(this.ended||this.kind===kind)return;
  this.kind=kind;this.cd.detectChanges();
  if(!this.notice.nativeElement.open)this.notice.nativeElement.showModal();
  clearTimeout(this.redirect);
  if(kind!=='account')this.redirect=setTimeout(()=>this.leave(),8000);
 }
 private async logout(uid:string,expired=false){
  if(this.busy||this.ended||this.auth()?.currentUser?.uid!==uid)return;
  this.busy=true;this.seq++;this.alerts=[];clearTimeout(this.redirect);
  try{await this.access.signOut();}catch{try{await this.auth().signOut();}catch{this.leave();return;}}
  if(expired){this.leave();return;}this.show('account');
 }
 private reviewFlight?:{key:string,job:Promise<{res:Response,value:any}>};
 private reviewStamp=0;
 private reviewedUrl='';
 private reviewedUser:any;
 private visibleCheck=()=>{if(!document.hidden)void this.check();};
 private check=async(event?:Event)=>{
  if(this.busy||this.ended)return;
  const seq=++this.seq;
  let uid='';
  try{
   const auth=this.auth();
   if(auth?.authStateReady)await auth.authStateReady();
   if(seq!==this.seq)return;
   const user=auth?.currentUser;
   uid=user?.uid||'';
   const path=location.pathname;
   const match=/^\/(boat|car|property|parking|pool)\/([-\w]+)(?:\/|$)/.exec(path);
   const params=new URLSearchParams();
   if(match){params.set('type',match[1]);params.set('id',match[2]);}
   else if(path==='/__asset_unavailable'){
    const q=new URLSearchParams(location.search);
    params.set('type',q.get('type')||'');params.set('id',q.get('id')||'');
   }
   if(!uid){this.alerts=[];if(!assetDomainSlug(location.hostname)&&!params.has('id'))return;}
   if(this.access.isOwner||path.startsWith('/owner/'))params.set('owner','1');
   const headers:Record<string,string>={'ngsw-bypass':'true'};
   if(uid)headers['Authorization']='Bearer '+await user.getIdToken();
   if(seq!==this.seq||this.ended)return;
   const url='/api/review-access?'+params.toString();
   // Collapse navigation, focus and visibility bursts. A forced session
   // check always goes to the server. No token is kept in the cooldown.
   const scope=JSON.stringify([location.host,url,uid]);
   if(event?.type!=='gd-session-check'&&this.reviewedUser===user&&scope===this.reviewedUrl&&
      Date.now()-this.reviewStamp<8000&&!this.kind&&!this.alerts.length)return;
   this.reviewedUrl='';
   const key=JSON.stringify([url,uid,headers['Authorization']]);
   if(this.reviewFlight?.key!==key){
    const job=fetch(url,{headers,cache:'no-store',credentials:'same-origin'}).then(async res=>({res,value:await res.json()}));
    this.reviewFlight={key,job};
    const clear=()=>{if(this.reviewFlight?.job===job)this.reviewFlight=undefined;};
    void job.then(clear,clear);
   }
   const {res,value}=await this.reviewFlight.job;
   if(seq!==this.seq||uid!==(this.auth()?.currentUser?.uid||''))return;
   if(uid&&res.status===403&&value.error==='account_suspended'){await this.logout(uid);return;}
   if(uid&&res.status===401&&value.error==='session_revoked'){await this.logout(uid,true);return;}
   if(!res.ok)return;
   if(!value.review&&!value.alerts?.length){
    this.reviewedUrl=scope;this.reviewStamp=Date.now();this.reviewedUser=user;
   }
   this.alerts=value.alerts||[];this.cd.markForCheck();
   if(value.review&&!/^\/(owner|account|messages|site-management|platform)(\/|$)/.test(path))this.show(value.review);
  }catch(e:any){
   if(seq===this.seq&&uid&&['auth/user-disabled','auth/user-token-expired'].includes(e?.code))await this.logout(uid,e.code!=='auth/user-disabled');
  }
 };
}
