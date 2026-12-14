#!/usr/bin/env python3
from pathlib import Path
import argparse,subprocess,difflib,re
parser=argparse.ArgumentParser()
parser.add_argument('--check',action='store_true')
args=parser.parse_args()
base=Path('app/src/app')
signup=base/'login/signup/signup.component.ts'
profile=base/'workspace/workspace.component.ts'
html=profile.with_suffix('.html')
helper=base/'services/signup-confirmation.ts'
server=Path('server/src/app/services/signup-email.ts')
old={p:p.read_bytes().decode() for p in (signup,profile,html,server)}
old[helper]=helper.read_text() if helper.exists() else ''
new={p:v.replace('\r\n','\n') for p,v in old.items()}
def change(p,a,b):
 if b in new[p]:return
 if new[p].count(a)!=1:raise SystemExit('Version différente, aucun changement : '+str(p)+' / '+a[:45])
 new[p]=new[p].replace(a,b)
code="""import {HttpClient} from '@angular/common/http';
import {firstValueFrom,timeout} from 'rxjs';
import {sendEmailVerification} from 'firebase/auth';

export async function signupConfirmation(http:HttpClient,user:any,language:string){
  if(!user?.getIdToken)throw Error('authentication_required');
  const headers={Authorization:'Bearer '+await user.getIdToken()};
  try{
    const reply=await firstValueFrom(http.post<{status:string}>(
      '/api/me/verification-email',{language},{headers}).pipe(timeout(45000)));
    if(reply?.status==='sent'||reply?.status==='already_verified')return reply.status;
    throw Error('unexpected_verification_response');
  }catch(e:any){
    // Avoid duplicates on timeouts and respect the server's cooldown.
    const unavailable=e?.status===503 && ['signup_email_origin_missing','signup_email_origin_invalid','signup_email_smtp_missing'].includes(e?.error?.error);
    if(!unavailable && !(e?.status===502 && e?.error?.error==='verification_email_unavailable'))throw e;
    if(user.emailVerified)return 'already_verified';
    if(typeof user.sendEmailVerification==='function')await user.sendEmailVerification();
    else await sendEmailVerification(user);
    return 'sent';
  }
}
"""
if old[helper] and new[helper]!=code:raise SystemExit('Fichier différent : '+str(helper))
new[helper]=code
for p,rel in [(signup,'../../')]:
 imp="import {signupConfirmation} from '"+rel+"services/signup-confirmation';\n"
 if imp not in new[p]:new[p]=imp+new[p]
if 'return signupConfirmation(this.http' not in new[signup]:
 a=new[signup].index('  private async sendVerificationEmail(')
 b=new[signup].index('  async retryVerification()',a)
 new[signup]=new[signup][:a]+"""  private async sendVerificationEmail(user=this.firebaseUser()){
    return signupConfirmation(this.http,user,this.legalLanguage.currentLanguage);
  }
"""+new[signup][b:]
 if 'timeout(' not in new[signup]:new[signup]=new[signup].replace("import { timeout } from 'rxjs';",'')
change(signup,"await this.sendVerificationEmail();\n      }catch{","await this.sendVerificationEmail(user);\n      }catch{")
change(signup,"const avatarWarning=await this.saveSelectedAvatar(user.uid);","""if(savedProfile?.emailverified!==true){
        try{await this.sendVerificationEmail();}
        catch{
          this.verificationRetry=true;
          this.openSuccessModal(this.copy('Envoi du mail impossible. Réessayez ici ou depuis votre profil.','Email could not be sent. Retry here or from your profile.'));
          return;
        }
      }
      const avatarWarning=await this.saveSelectedAvatar(uid);""")
def profile_button():
 if 'resendSignupConfirmation(' in new[html] and 'resendSignupConfirmation(' in new[profile]:
  return 'déjà installé'
 text=new[html]
 target=None
 for pattern in [
     r'<(?:p|div|section)\b[^>]*\*ngIf="[^"]*verifiedEmail[^"]*"[^>]*>',
     r'<input\b[^>]*(?:id="profile-email"|profile\.email)[^>]*>(?:\s*</label>)?',
     r'<ng-template\b[^>]*#unverifiedEmail\b[^>]*>',
     r'<div\b[^>]*class="profile-phone"[^>]*>']:
  matches=list(re.finditer(pattern,text))
  if len(matches)==1:
   m=matches[0]
   target=m.start() if 'profile-phone' in m[0] else m.end()
   break
 if target is None or 'resendSignupConfirmation(' in text:
  return 'non installé (structure HTML inconnue)'
 if 'resendSignupConfirmation(' not in new[profile]:
  anchor=re.search(r'(?m)^\s*verifiedEmail\s*:\s*(?:string\s*\|\s*null|null\s*\|\s*string)\s*=\s*null\s*;',new[profile])
  if not anchor or not all(k in new[profile] for k in ['get emailVerified','this.auth.user(', 'this.changeDetector','this.language','this.http','this.uid','fr(']):
   return 'non installé (structure TypeScript inconnue)'
  method="""
 confirmationBusy=false;
 confirmationNotice='';
 async resendSignupConfirmation(){
  if(this.confirmationBusy||this.emailVerified)return;
  this.confirmationBusy=true;
  this.confirmationNotice='';
  try{
   const user=await this.auth.user();
   if(user.uid!==this.uid)throw Error('authentication_changed');
   const result=await signupConfirmation(this.http,user,this.language.currentLanguage);
   if(result==='already_verified'){
    this.verifiedEmail=String(user.email||'').trim().toLowerCase();
    this.confirmationNotice=this.fr('Email already verified.','Adresse déjà vérifiée.');
   }else this.confirmationNotice=this.fr('Email sent. Check your spam folder too.','E-mail envoyé. Pensez à vérifier vos spams.');
  }catch(e:any){
   this.confirmationNotice=e?.status===429||e?.code==='auth/too-many-requests'
    ?this.fr('Please wait before retrying.','Patientez avant de réessayer.')
    :this.fr('Unable to send the email. Please retry.','Envoi impossible. Veuillez réessayer.');
  }finally{this.confirmationBusy=false;this.changeDetector.markForCheck();}
 }
"""
  pos=anchor.end()
  new[profile]=new[profile][:pos]+method+new[profile][pos:]
  imp="import {signupConfirmation} from '../services/signup-confirmation';\n"
  if imp not in new[profile]:new[profile]=imp+new[profile]
 block="""
  <span *ngIf="verifiedEmail!==null && profile.email && !emailVerified">
    <button type="button" [disabled]="confirmationBusy" (click)="resendSignupConfirmation()">
      {{confirmationBusy ? fr('Sending…','Envoi…') : fr('Resend confirmation email','Renvoyer le mail de confirmation')}}
    </button>
  </span>
  <span role="status" *ngIf="confirmationNotice">{{confirmationNotice}}</span>
"""
 new[html]=text[:target]+block+text[target:]
 return 'emplacement identifié'
print('Bouton du profil :',profile_button())
try:
 for k in ['signup_email_origin_missing','signup_email_origin_invalid','signup_email_smtp_missing']:
  a="return res.status(503).json({error:'"+k+"'});"
  change(server,a,"{console.warn('[GoDirect signup email] "+k+"');"+a+"}")
 change(server,"return res.json({status:'sent'});","console.info('[GoDirect signup email] smtp_accepted');\n   return res.json({status:'sent'});")
except SystemExit:
 new[server]=old[server].replace('\r\n','\n')
 print('Journaux supplémentaires non installés (version serveur différente).')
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
