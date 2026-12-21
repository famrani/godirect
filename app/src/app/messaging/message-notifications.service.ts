import {Injectable,NgZone} from '@angular/core';
import {HttpClient,HttpHeaders} from '@angular/common/http';
import {gdPhoneRead} from '../services/gd-profile-flight';
import {StoreDbService} from 'godigital-lib';
import {BehaviorSubject,Subject,firstValueFrom,timeout} from 'rxjs';
import {MessageNotificationState,MessageSummary,MessageNotice} from './message-notification-state';
@Injectable({providedIn:'root'})
export class MessageNotificationsService {
 readonly summary=new BehaviorSubject<MessageSummary>({unreadMessages:0,unreadThreads:0,latest:[]});
 readonly notice=new BehaviorSubject<MessageNotice|null>(null);
 // null means the server signalled an unscoped change (including edits).
 readonly changes=new Subject<string[]|null>();readonly connection=new BehaviorSubject('offline');
 uid='';private state=new MessageNotificationState();private socket?:WebSocket;private running=false;private generation=0;private authInstance:any;private unsubscribe?:()=>void;
 private watcher:any;private poll:any;private retry:any;private debounce:any;private toastTimer:any;private pending=false;private queued=false;private delay=1000;private inFlight=0;
 constructor(private http:HttpClient,private store:StoreDbService,private zone:NgZone){}
 private auth(){const s:any=this.store;return s.firebaseauth||s.firebaseAuth||s.auth;}
 private user(){return this.auth()?.currentUser;}
 private foregroundTimer:any;
 private readonly onForeground=()=>{
  clearTimeout(this.foregroundTimer);
  if(typeof document!=='undefined'&&document.visibilityState==='visible')
   this.foregroundTimer=setTimeout(()=>void this.refresh(),120);
 };
 start(){if(this.running)return;this.running=true;if(typeof window!=='undefined')window.addEventListener('focus',this.onForeground);if(typeof document!=='undefined')document.addEventListener('visibilitychange',this.onForeground);this.reconcile();this.watcher=setInterval(()=>this.reconcile(),1000);let ticks=0;
 this.poll=setInterval(()=>{
  if(!this.uid||(typeof document!=='undefined'&&document.hidden))return;
  if(this.connection.value==='live'&&++ticks<4)return;
  ticks=0;void this.refresh();
 },15000);}
 stop(){this.running=false;if(typeof window!=='undefined')window.removeEventListener('focus',this.onForeground);if(typeof document!=='undefined')document.removeEventListener('visibilitychange',this.onForeground);clearTimeout(this.foregroundTimer);clearInterval(this.watcher);clearInterval(this.poll);this.unsubscribe?.();this.authInstance=null;this.switchUser('');}
 private reconcile(){const auth=this.auth();if(auth&&auth!==this.authInstance){this.unsubscribe?.();this.authInstance=auth;if(typeof auth.onAuthStateChanged==='function')this.unsubscribe=auth.onAuthStateChanged(()=>this.zone.run(()=>this.switchUser(this.user()?.uid||'')));}this.switchUser(this.user()?.uid||'');}
 private messagingReady=false;
 private async prepareMessaging(generation:number,uid:string){
  const current=()=>this.running && this.generation===generation && this.user()?.uid===uid;
  try{
   const token=await this.user()?.getIdToken();
   if(!token||!current())return;
   const policy=await gdPhoneRead(this.http,new HttpHeaders({Authorization:'Bearer '+token}));
   if(!current())return;
   if(policy.required===false && !policy.canRestoreCustomer){
    this.messagingReady=true;
    this.delay=1000;
    void this.refresh();
    void this.connect();
    return;
   }
  }catch(e:any){
   if(e?.error?.error==='account_disabled')return;
  }
  if(current()){
   this.retry=setTimeout(()=>{if(current())void this.prepareMessaging(generation,uid);},this.delay);
   this.delay=Math.min(15000,this.delay*2);
  }
 }
 private switchUser(uid:string){if(uid===this.uid)return;this.generation++;this.uid=uid;this.socket?.close();this.socket=undefined;clearTimeout(this.retry);clearTimeout(this.debounce);clearTimeout(this.toastTimer);this.state.reset();this.invalidated=false;this.pending=false;this.queued=false;this.summary.next({unreadMessages:0,unreadThreads:0,latest:[]});this.notice.next(null);this.connection.next('offline');this.delay=1000;this.messagingReady=false;if(uid&&this.running)void this.prepareMessaging(this.generation,uid);}
 private invalidated=false;
 private delta(a:MessageSummary,b:MessageSummary){
  const index=(x:MessageSummary)=>new Map((x.latest||[]).map(row=>
   [row.id,JSON.stringify([row.lastMessageId,row.count,row.assetName,row.type,row.assetId])] as const));
  const left=index(a),right=index(b);
  const ids=[...new Set([...left.keys(),...right.keys()])].filter(id=>left.get(id)!==right.get(id));
  if(!ids.length&&(a.unreadThreads!==b.unreadThreads||a.unreadMessages!==b.unreadMessages))return null;
  return ids;
 }
 async refresh(force=false){if(!this.messagingReady||!this.uid||!this.running)return;if(force)this.invalidated=true;if(this.pending){this.queued=true;return;}const generation=this.generation,uid=this.uid,user=this.user(),request=++this.inFlight;if(user?.uid!==uid){this.reconcile();return;}this.pending=true;const invalidate=this.invalidated;this.invalidated=false;
  try{const token=await user.getIdToken();if(generation!==this.generation)return;const result=await firstValueFrom(this.http.get<MessageSummary>('/api/messaging/unread',{headers:{Authorization:'Bearer '+token}}).pipe(timeout(10000)));if(generation!==this.generation||this.user()?.uid!==uid)return;const diff=this.delta(this.summary.value,result);const affected=invalidate&&!diff?.length?null:diff;const notice=this.state.accept(result);this.summary.next(result);if(notice){this.notice.next(notice);clearTimeout(this.toastTimer);this.toastTimer=setTimeout(()=>this.notice.next(null),8000);}if(affected===null||affected.length)this.changes.next(affected);}
  catch(e:any){if(generation===this.generation&&invalidate)this.invalidated=true;if(generation===this.generation&&[401,403,503].includes(e.status)){this.state.reset();this.summary.next({unreadMessages:0,unreadThreads:0,latest:[]});this.notice.next(null);}}
  finally{if(generation===this.generation&&request===this.inFlight){this.pending=false;if(this.queued){this.queued=false;void this.refresh();}}}
 }
 dismiss(){clearTimeout(this.toastTimer);this.notice.next(null);}
 private async connect(){const generation=this.generation,uid=this.uid;this.connection.next('connecting');try{const user=this.user();if(user?.uid!==uid)throw Error('session');const token=await user.getIdToken();if(generation!==this.generation||!this.running)return;const ws=new WebSocket(`${location.protocol==='https:'?'wss:':'ws:'}//${location.host}/api/messaging/ws`);this.socket=ws;
 const current=()=>generation===this.generation&&this.socket===ws&&this.running;
 ws.onopen=()=>{if(current())ws.send(JSON.stringify({type:'auth',token}));else ws.close();};
 ws.onmessage=e=>this.zone.run(()=>{if(!current())return;let m:any;try{m=JSON.parse(e.data);}catch{return;}if(m.type==='ready'){this.connection.next('live');this.delay=1000;}if(m.type==='ready'||m.type==='changed'){clearTimeout(this.debounce);this.debounce=setTimeout(()=>{
   if(current()&&document.visibilityState==='visible')void this.refresh(true);
  },200);}});
 ws.onerror=()=>this.zone.run(()=>{if(current())this.connection.next('offline');});
 ws.onclose=()=>this.zone.run(()=>{if(current())this.scheduleReconnect(generation);});
 }catch{if(generation===this.generation)this.scheduleReconnect(generation);}}
 private scheduleReconnect(generation:number){this.connection.next('offline');if(!this.running||!this.uid)return;clearTimeout(this.retry);this.retry=setTimeout(()=>{if(generation===this.generation)void this.connect();},this.delay);this.delay=Math.min(30000,this.delay*2);}
}
