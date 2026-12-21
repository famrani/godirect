// Run from the repository root with Node 24. Uses simulated session and router events.
const fs=require('node:fs'),assert=require('node:assert/strict');
const read=name=>fs.readFileSync('app/src/app/messaging/'+name+'.ts','utf8');
const source=read('message-notifications.component');
const helpers=read('message-unread').replace(/^import .*$/gm,'').replaceAll('export ','');
const code=helpers+'\n'+source.slice(source.indexOf('const COPY:'),source.indexOf('@Component'))+source.slice(source.indexOf('export class')).replace('export class','class');
class Subscription{items=[];add(fn){this.items.push(fn)}unsubscribe(){this.items.forEach(fn=>fn.unsubscribe())}}
class NavigationEnd{}
function stream(){const listeners=new Set();return {
 subscribe(fn){listeners.add(fn);return {unsubscribe:()=>listeners.delete(fn)}},
 next(value){this.value=value;for(const fn of listeners)fn(value)}
}}
const [View,count]=Function('Subscription','NavigationEnd','messagingText','assetContactText',
 require('node:module').stripTypeScriptTypes(code,{mode:'transform'})+';return [MessageNotificationsComponent,unreadCount]')(
 Subscription,NavigationEnd,()=>'Messagerie',()=>'Contacter');
const summary=stream(),events=stream(),router={url:'/home',events};
let renders=0;
const access={onOwnerSite:true,isAuthenticated:false},service={summary,uid:'',start(){},stop(){}};
const view=new View(service,{currentLanguage:'fr'},router,access,{markForCheck(){renders++}});
assert(source.includes('notifications.uid || access.isAuthenticated || contactOwner'));
assert(source.includes('<app-message-badge>'));
view.ngOnInit();assert(view.contactOwner);
access.isAuthenticated=true;service.uid='customer';
summary.next({unreadMessages:0,latest:[]});
assert.equal(renders,1);assert(!view.contactOwner);assert(!view.inMessages);
summary.next({unreadMessages:4,latest:[{id:'one'}]});
assert.equal(renders,2);assert.equal(count(summary.value),4);
assert.match(view.label(),/4 messages non lus/);assert.deepEqual(view.destination(),{threadId:'one'});
router.url='/messages?contactType=boat&contactAsset=boat-gdqa-owner01-4&availability=1';
events.next(new NavigationEnd());assert.equal(renders,3);assert(!view.inMessages);
router.url='/messages?threadId=one';assert(view.inMessages);
router.url='/messages';assert(view.inMessages);
router.url='/owner/listings';assert(!view.inMessages);
summary.next({unreadMessages:0,latest:[]});assert.deepEqual(view.destination(),{});
view.ngOnDestroy();events.next(new NavigationEnd());summary.next({});assert.equal(renders,4);
console.log('PASS launcher: restored login, unread, availability, inbox, owner, reset, cleanup');
