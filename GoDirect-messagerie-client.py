#!/usr/bin/env python3
from pathlib import Path
import re,subprocess,argparse,difflib
parser=argparse.ArgumentParser()
parser.add_argument('--check',action='store_true')
args=parser.parse_args()
a=Path('app/src/app')
msg=a/'messaging/messaging.component.ts'
html=msg.with_suffix('.html')
css=a.parent/'styles.css'
paths=(msg,html,css)
if not all(p.is_file() for p in paths):raise SystemExit('Relancez depuis boatify avec app/src/styles.css et le composant de messagerie.')
old={p:p.read_bytes().decode() for p in paths}
new={p:s.replace('\r\n','\n') for p,s in old.items()}
def edit(p,rx,value):
 matches=list(re.finditer(rx,new[p],re.S))
 if len(matches)!=1:raise SystemExit(f'Contrôle impossible dans {p} ({len(matches)} correspondances pour {rx[:48]}). Aucun changement.')
 m=matches[0]
 new[p]=new[p][:m.start()]+value+new[p][m.end():]
if 'gdShowSentThread' not in new[msg]:
 edit(msg,r'async\s+sendAvailability\s*\(\s*\)\s*\{',"""private async gdShowSentThread(id:string){
  this.contactKey='';this.contactRequest++;this.contactLoading=false;
  this.contactMode=false;this.availabilityRequest=false;this.bookingContact=false;
  this.contactInfo=null;this.availabilityMessage='';this.availabilitySent=true;
  this.resetInbox();this.interlocutorFilter='';this.contextAsset='';
  this.pane='chat';this.composeOpen=false;
  this.changeDetector?.markForCheck();
  try{
   await this.router.navigate(['/messages'],{queryParams:{threadId:id},replaceUrl:true});
  }catch{if(!this.destroyed)this.error=this.t(16);}
  if(this.destroyed||this.selected?.id!==id)return;
  this.changeDetector?.detectChanges();
  requestAnimationFrame(()=>{
   const el=this.stream?.nativeElement;
   if(!this.destroyed&&this.selected?.id===id&&el&&this.pane==='chat'){
    el.scrollTop=el.scrollHeight;this.readVisible();
   }
  });
 }
 async sendAvailability(){
  const initialKey=this.contactKey;""")
 edit(msg,r'await\s+this\.send\(\s*\)\s*;\s*if\s*\(\s*!this\.draft\s*&&\s*!this\.error\s*\)\s*\{[^{}]*this\.availabilitySent\s*=\s*true\s*;?\s*\}',"""const id=this.selected.id;
   const seq=this.selection;
   const sent=await this.sendMessage(this.draft.trim(),undefined,true);
   if(sent&&!this.destroyed&&this.selection===seq&&this.contactKey===initialKey&&this.availabilityRequest){
    await this.gdShowSentThread(id);
   }""")
 edit(msg,r'if\s*\(\s*!this\.selected\?\.id\s*\|\|\s*!this\.availabilityRequest\s*\)\s*return;',"""if(this.destroyed||this.contactKey!==initialKey||!this.selected?.id||!this.availabilityRequest)return;""")
 edit(msg,r'finally\s*\{\s*this\.availabilitySending\s*=\s*false\s*;?\s*\}',"""finally{this.availabilitySending=false;if(!this.destroyed)this.changeDetector?.markForCheck();}""")
if 'gd-inbox-view' not in new[html]:
 edit(html,r'class="messaging-shell"', 'class="messaging-shell gd-inbox-view"')
 edit(html,r'class="chat-layout"', '''class="chat-layout" *ngIf="!availabilityRequest"''')
if '/* gd-inbox-view */' not in new[css]:
 new[css]+="""

/* gd-inbox-view */
body:has(app-root .gd-inbox-view) {margin:0; padding-bottom:0; overflow:hidden}
app-root:has(.gd-inbox-view) {
 display:flex; flex-direction:column; box-sizing:border-box;
 height:100vh; height:100dvh; min-height:0; overflow:hidden;
 padding-bottom:var(--gd-mobile-nav-height,0px);
}
app-root:has(.gd-inbox-view) > :is(app-shared-header,app-release-footer) {flex:none}
app-root:has(.gd-inbox-view) > router-outlet + *:has(.gd-inbox-view) {
 flex:1 1 0; min-height:0; min-width:0; overflow:hidden;
}
app-root app-platform-layout:has(.gd-inbox-view),
app-root .platform-shell:has(.gd-inbox-view),
app-root .platform-content:has(.gd-inbox-view) {
 display:flex; flex-direction:column; height:100%; min-height:0; padding-block:0;
 box-sizing:border-box;
}
app-root main.messaging-shell.gd-inbox-view {
 display:flex; flex-direction:column; flex:1 1 0; min-height:0; overflow:hidden;
 margin:0; padding:0; width:100%; max-width:none;
}
app-root .gd-inbox-view > .direct-contact {
 width:100%; min-height:0; overflow-y:auto; overscroll-behavior:contain;
 margin:0 auto;
}
app-root .gd-inbox-view:has(.conversation) > .direct-contact {max-height:30%}
app-root main.gd-inbox-view > .chat-layout {
 flex:1 1 0; height:auto; min-height:0; overflow:hidden;
}
app-root .gd-inbox-view .chat-layout > :is(aside,.info,.conversation),
app-root .gd-inbox-view .conversation > .messages {min-height:0}
app-root .gd-inbox-view .conversation > :is(.heading,form) {flex:none;background:white}
app-root .gd-inbox-view .conversation > .messages {
 flex:1 1 0; overflow-y:auto; overscroll-behavior:contain; background:#f0f5f2;
 display:flex; flex-direction:column;
}
app-root .gd-inbox-view .messages > * {flex:none}
app-root .gd-inbox-view .messages::before {content:'';margin-top:auto}
app-root .gd-inbox-view .messages > article:not(.mine):not(.event) {
 background:white; align-self:flex-start;
}
app-root .gd-inbox-view .messages > article:not(.event) {
 margin-block:5px; box-shadow:0 1px 3px #153d3020;
}
"""
patch=''
for p,s in new.items():
 if '\r\n' in old[p]:s=s.replace('\n','\r\n')
 if s==old[p]:continue
 print(p)
 patch+=f'diff --git a/{p} b/{p}\n'
 if not p.exists():patch+='new file mode 100644\n'
 for line in difflib.unified_diff(old[p].splitlines(True),s.splitlines(True),'a/'+str(p) if p.exists() else '/dev/null','b/'+str(p)):
  patch+=line if line.endswith('\n') else line+'\n\\ No newline at end of file\n'
if not patch:
 print('Déjà en place.')
 raise SystemExit(0)
cmd=['git','apply','--whitespace=nowarn']
subprocess.run(cmd+['--check','-'],input=patch.encode(),check=True)
if not args.check:subprocess.run(cmd+['-'],input=patch.encode(),check=True)

print('Contrôle réussi, sans écriture.' if args.check else 'Correctif appliqué.')
