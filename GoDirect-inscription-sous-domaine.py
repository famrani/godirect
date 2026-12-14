#!/usr/bin/env python3
from pathlib import Path
import argparse,subprocess,difflib,re
parser=argparse.ArgumentParser()
parser.add_argument('--check',action='store_true')
args=parser.parse_args()
a=Path('app/src/app')
b=Path('server/src/app/services')
ts=a/'login/signup/signup.component.ts'
service=a/'services/signup-confirmation.ts'
entry=b/'customer-entry.ts'
mail=b/'signup-email.ts'
paths=(ts,service,entry,mail)
for p in paths:
 if not p.is_file():raise SystemExit('Fichier absent : '+str(p)+' — lancer depuis boatify.')
old={p:p.read_bytes().decode() for p in paths}
new={p:v.replace('\r\n','\n') for p,v in old.items()}
def edit(p,pattern,f):
 hits=list(re.finditer(pattern,new[p]))
 if len(hits)!=1:raise SystemExit('Version différente, aucun changement : '+str(p)+' / '+pattern[:60])
 m=hits[0]
 new[p]=new[p][:m.start()]+f(m)+new[p][m.end():]
if 'gdSignupEntryState' not in new[service]:
 edit(service,r'const\s+reply\s*=\s*await\s+firstValueFrom',lambda m:"""const requested=typeof window==='undefined'?'':new URLSearchParams(window.location.search).get('returnUrl')||'';
  const gdSignupEntryState=requested.startsWith('/account/verify-phone?')
    ? new URLSearchParams(requested.slice(requested.indexOf('?')+1)).get('customerEntry') : null;
  """+m[0])
 edit(service,r"""(['"]/api/me/verification-email['"]\s*,\s*)\{\s*language\s*\}""",lambda m:m[1]+'{language,customerEntry:gdSignupEntryState}')
if 'gdCheckSignupEmail' not in new[ts]:
 edit(ts,r'get\s+gdContinue\s*\(\s*\)\s*\{[^{}]*\}',lambda m:"""get gdContinue(){return this.verificationBusy?this.copy('Patientez…','Please wait…'):this.copy('J’ai confirmé mon adresse','I’ve confirmed my email');}""")
 edit(ts,r'(?m)^([ \t]*)(?:async\s+)?closeSuccessModal\s*\(\s*\)\s*(?::\s*void\s*)?\{',lambda m:"""  private async gdCheckSignupEmail():Promise<boolean>{
    const user=this.firebaseUser();
    this.verificationBusy=true;
    try{
      if(!user?.uid || (this.gdImmediateUid && user.uid!==this.gdImmediateUid))throw Error();
      await user.reload();
      if(this.firebaseUser()?.uid!==user.uid)throw Error();
      if(user.emailVerified!==true){
        this.successModalMessage=this.copy(
          'Votre adresse n’est pas encore confirmée. Cliquez sur le lien reçu par e-mail, puis revenez ici pour continuer.',
          'Your email is still unconfirmed. Follow the link in your inbox, then return here to continue.');
        this.verificationRetry=true;
        return false;
      }
      await user.getIdToken(true);
      if(this.firebaseUser()?.uid!==user.uid)throw Error();
      return true;
    }catch{
      this.successModalMessage=this.copy('Vérification impossible. Réessayez ou reconnectez-vous avec le compte créé.','Could not check your email. Retry or sign in again with the new account.');
      return false;
    }finally{
      this.verificationBusy=false;
      this.gdChanges.markForCheck();
    }
  }
  async closeSuccessModal() {
    if(this.verificationBusy || !this.showSuccessModal || !await this.gdCheckSignupEmail())return;
""")
if 'gdSignupSiteForEntry' not in new[entry]:
 new[entry]="import {godirectHostnameMode as gdSignupMode} from './deployment-config.js';\n"+new[entry]
 edit(entry,r'const\s+pending\s*=\s*new Map<string,\s*Flow>\(\);',lambda m:m[0]+r"""
 // Only use a site previously established by /start. Never put the entry secret in mail.
 app.locals.gdSignupSiteForEntry=(key:unknown,host:string)=>{
   if(typeof key!=='string')return '';
   const flow=pending.get(key);
   if(!flow || flow.expires<=Date.now() || flow.central!=='https://'+host)return '';
   return new URL(flow.origin).hostname;
 };
""")
 edit(entry,r"""app\.get\(\s*['"]/api/customer-entry/start['"]""",lambda m:r"""app.get('/api/customer-entry/email-return/:site',wrap(async(req:any,res:any)=>{
  const label=req.params.site;
  if(typeof label!=='string'||!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))return res.sendStatus(400);
  const host=label+'.godirect.fr';
  if(portalFor(host)!=='asset'||gdSignupMode(host)!==gdSignupMode(req.hostname)||
     !await domainScope(store,host))return res.sendStatus(404);
  return res.redirect(303,'https://'+host+'/account/login');
 }));
 """+m[0])
 edit(entry,r'if\s*\(user\.disabled\)\s*return res\.sendStatus\(403\);',lambda m:m[0]+"""
  if(user.email && user.emailVerified!==true)return res.status(403).json({error:'email_verification_required'});
""")
if 'gdSignupSiteForEntry' not in new[mail]:
 new[mail]="import {domainAssetId as gdSignupLabel} from './asset-domain.js';\n"+new[mail]
 edit(mail,r"""const\s+link\s*=\s*await\s+store\.auth\.generateEmailVerificationLink\(\s*account\.email\s*,\s*\{\s*url\s*:\s*origin\s*\+\s*['"]/account/login['"]\s*\}\s*\);""",lambda m:r"""const requestHost=(req.get('host')||'').toLowerCase().replace(/:443$/,'');
   const site=req.app.locals.gdSignupSiteForEntry?.(req.body?.customerEntry,requestHost)||requestHost;
   const label=gdSignupLabel(site);
   const destination=label && label.length<=63 && godirectHostnameMode(site)===mode
     ? '/api/customer-entry/email-return/'+label : '/account/login';
   const link=await store.auth.generateEmailVerificationLink(account.email,{url:origin+destination});""")
# Keep the registration form on the current storefront. Legacy central signups
# still use their original customerEntry state.
if 'gdLocalSignupTarget' not in new[ts]:
 edit(ts,r"""if\s*\(\s*portalFor\(location\.hostname\)\s*===\s*['"]asset['"]\s*\)\s*\{[^{}]*?location\.replace\(\s*['"]/api/customer-entry/start\?['"][^;]*;\s*return\s*;?\s*\}""",lambda m:'')
 edit(ts,r"""private\s+async\s+openPhoneVerification\s*\([^)]*\)\s*\{\s*const\s+requested\s*=\s*this\.route\.snapshot\.queryParamMap\.get\(['"]returnUrl['"]\)\s*;""",lambda m:r"""private gdLocalSignupTarget(raw:string|null):string{
    const path=siteReturn(raw,location.hostname,'/');
    const url=new URL(path,location.origin);
    if(url.origin!==location.origin || !/^\/(?:$|(?:messages|account\/(?:profile|bookings|ratings)|boat|car|property|parking|pool)(?:\/|$))/.test(url.pathname))return '/';
    return url.pathname+url.search+url.hash;
  }

  """+re.sub(r'const\s+requested','const originalTarget',m[0],count=1)+"""
    const requested=portalFor(location.hostname)==='asset' && this.customerRegistration
      ? this.gdLocalSignupTarget(originalTarget) : originalTarget;""")
if 'const site=req.app.locals.gdSignupSiteForEntry' in new[mail]:
 new[mail]=new[mail].replace('const site=req.app.locals.gdSignupSiteForEntry','const site=gdSignupLabel(requestHost)?requestHost:req.app.locals.gdSignupSiteForEntry')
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
