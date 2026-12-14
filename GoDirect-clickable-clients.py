#!/usr/bin/env python3
from pathlib import Path
import argparse,subprocess,re,difflib
parser=argparse.ArgumentParser()
parser.add_argument('--check',action='store_true')
args=parser.parse_args()
a=Path('app/src/app/workspace')
ts,html,css=[a/('owner-customers.component.'+ext) for ext in ('ts','html','scss')]
old={p:p.read_bytes().decode() for p in (ts,html,css)}
new={p:v.replace('\r\n','\n') for p,v in old.items()}
def edit(p,pattern,f):
 hits=list(re.finditer(pattern,new[p]))
 if len(hits)!=1:raise SystemExit('No changes. Check '+str(p)+' near '+pattern[:70])
 m=hits[0]
 new[p]=new[p][:m.start()]+f(m)+new[p][m.end():]
if 'gdOpenClientRow' not in new[html]:
 edit(html,r'<tr\b(?=[^>]*\*ngFor="let c of filtered")[^>]*>',lambda m:m[0][:-1]+''' [class.gd-client-row]="!concierge && !busy" (click)="gdOpenClientRow($event,c.id)">''')
 edit(html,r'<button\b(?=[^>]*\(click\)="select\(c.id\)")[^>]*>\s*\{\{\s*t\(.open.\)\s*\}\}\s*</button>',lambda m:m[0].replace('<button','<button *ngIf="concierge"',1))
 edit(html,r'\{\{\s*c\.profile\.name\s*\}\}',lambda m:"""<ng-container *ngIf="concierge; else gdClientName">{{c.profile.name}}</ng-container><ng-template #gdClientName><button type="button" class="gd-client-name" [disabled]="busy" (click)="select(c.id)" [attr.aria-label]="t('open') + ' ' + (c.profile.name || c.profile.email)">{{c.profile.name || c.profile.email}}</button></ng-template>""")
if 'gdOpenClientRow' not in new[ts]:
 edit(ts,r'async\s+select\s*\(\s*id\s*:\s*string\s*\)',lambda m:"""gdOpenClientRow(event:MouseEvent,id:string){
  if(this.busy || this.concierge || event.defaultPrevented)return;
  const target=event.target;
  if(!(target instanceof Element) || target.closest('button,a,input,select,option,textarea,label,[role="button"]'))return;
  void this.select(id);
 }
 """+m[0])
if '.gd-client-row' not in new[css]:
 new[css]+="""
.gd-client-row{cursor:pointer}
.gd-client-row:hover>td,.gd-client-row:focus-within>td{background:#edf5f2}
button.gd-client-name{background:transparent;color:inherit;font:inherit;border:0;padding:0;margin:0;text-align:left;box-shadow:none;border-radius:3px}
button.gd-client-name:focus-visible{outline:2px solid #17463d;outline-offset:4px}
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
