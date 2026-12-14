#!/usr/bin/env python3
from pathlib import Path
import argparse,subprocess,difflib,re
parser=argparse.ArgumentParser()
parser.add_argument('--check',action='store_true')
args=parser.parse_args()
s=Path('server/src/app/services/password-reset.ts')
w=Path('server/src/app/components/webServer.component.ts')
for p in (s,w):
 if not p.is_file():raise SystemExit('Missing '+str(p)+' — run from boatify after installing the backend reset form.')
old={p:p.read_bytes().decode() for p in (s,w)}
new={p:v.replace('\r\n','\n') for p,v in old.items()}
def edit(p,pattern,replacement):
 matches=list(re.finditer(pattern,new[p]))
 if len(matches)!=1:raise SystemExit('Unexpected version of '+str(p)+' — no files changed. Please share this file.')
 m=matches[0]
 new[p]=new[p][:m.start()]+replacement(m)+new[p][m.end():]
helper=r"""
function resetSite(host:string,mode:string){
 const name=host.toLowerCase().replace(/:443$/,'');
 if(!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.godirect\.fr$/.test(name))return '';
 return godirectHostnameMode(name)===mode ? name : '';
}

// Use the existing Firebase continuation domain. Carry only the site label.
function resetContinueUrl(req:Request,origin:string){
 const mode=godirectHostnameMode(new URL(origin).hostname);
 const name=mode && resetSite(req.get('host')||'',mode);
 if(!name || origin==='https://'+name)return origin+'/account/login';
 return origin+'/api/account/password-reset/return/'+name.split('.')[0];
}

export function passwordResetReturn(req:Request,res:Response){
 res.set('Cache-Control','no-store');
 res.set('Referrer-Policy','no-referrer');
 const mode=process.env.STRIPE_OWNER_MODE;
 const label=req.params['site'];
 if((mode!=='live'&&mode!=='test') || typeof label!=='string' ||
    godirectHostnameMode(req.get('host')||'')!==mode)return res.status(400).end();
 const name=resetSite(label+'.godirect.fr',mode);
 if(!name)return res.status(400).end();
 return res.redirect(303,'https://'+name+'/account/login');
}

"""
if 'function passwordResetReturn(' not in new[s]:
 edit(s,r'export\s+function\s+createPasswordResetHandler\s*\(',lambda m:helper+m[0])
 edit(s,r'url\s*:\s*config\.origin\s*\+\s*[\'"]/account/login[\'"]',lambda m:'url:config.origin')
 edit(s,r'void\s+deliver\(\s*email\s*,[^,;]+,\s*config\s*\)',lambda m:m[0][:m[0].rindex('config')]+'{...config,origin:resetContinueUrl(req,config.origin)})')
if '/api/account/password-reset/return/:site' not in new[w]:
 edit(w,r"import\s*\{\s*createPasswordResetHandler\s*\}\s*from\s*['\"]\.\./services/password-reset\.js['\"]",lambda m:m[0].replace('createPasswordResetHandler','createPasswordResetHandler,passwordResetReturn'))
 edit(w,r"""this\.app\.post\(\s*['"]/api/account/password-reset['"]""",lambda m:"this.app.get('/api/account/password-reset/return/:site',passwordResetReturn);\n    "+m[0])
if 'resetContinueUrl(req,config.origin)' not in new[s] or new[w].count('passwordResetReturn')!=2:raise SystemExit('Unexpected reset implementation, no changes.')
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
