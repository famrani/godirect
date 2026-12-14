#!/usr/bin/env python3
"""Depuis boatify. Ne modifie pas les droits ni le statut de vérification Firebase."""
import argparse,difflib,subprocess
from pathlib import Path
parser=argparse.ArgumentParser()
parser.add_argument('--check',action='store_true')
args=parser.parse_args()
login=Path('app/src/app/login')
server=Path('server/src/app/services')
signup=login/'signup/signup.component.ts'
verify=login/'verify-phone.component.ts'
account=server/'account-access.service.ts'
for name,marker in [('registration-phone.ts','if(hasOptionalRegistrationPhone(profile))return'),('auth-session.service.ts','phoneVerificationOptional:hasOptionalRegistrationPhone(profile)'),('customer-entry.ts','!hasOptionalRegistrationPhone(profile)')]:
    if marker not in ''.join((server/name).read_text().split()):
        raise SystemExit('Version serveur à vérifier : '+name+' (aucun changement)')
old={p:p.read_bytes().decode() for p in (signup,verify,account)}
new={p:s.replace('\r\n','\n') for p,s in old.items()}
def edit(p,a,b):
    if b in new[p]:return
    if new[p].count(a)!=1: raise SystemExit('Version différente : '+str(p)+' (aucun changement)')
    new[p]=new[p].replace(a,b)
edit(signup,'get phoneLabel(){return this.copy(',"""get phoneLabel(){
    if(this.customerRegistration)return this.copy('Téléphone de contact (facultatif)','Contact phone (optional)');
    return this.copy(""")
edit(verify,"<h1>{{copy('Confirmez votre numéro", """<p *ngIf="!ready && busy" role="status">{{copy('Connexion en cours…','Signing in…')}}</p>
      <h1 *ngIf="ready">{{copy('Confirmez votre numéro""")
edit(verify,"<p>{{copy('GoDirect vous envoie", """<p *ngIf="ready">{{copy('GoDirect vous envoie""")
edit(verify,'this.busy=true;this.error=\'\';\n    try{\n      const user=await this.auth.user().catch',"""this.ready=false;
    this.busy=true;this.error='';
    try{
      const user=await this.auth.user().catch""")
edit(verify,'*ngIf="verificationId && !verified"','*ngIf="ready && verificationId && !verified"')
edit(verify,'Impossible de reprendre la vérification. Réessayez.','Impossible de poursuivre la connexion. Réessayez.')
edit(verify,'Could not resume verification. Please retry.','Could not continue signing in. Please retry.')
edit(account,"import {verifiedRegistrationPhone} from './registration-phone.js';","import {hasOptionalRegistrationPhone,verifiedRegistrationPhone} from './registration-phone.js';")
edit(account,'...(input.phone!==undefined?{pendingPhoneVerification:',"""...(hasOptionalRegistrationPhone({...old,role}) ? {pendingPhoneVerification:null} :
            input.phone!==undefined?{pendingPhoneVerification:""")
patch=''
for p,s in new.items():
    if '\r\n' in old[p]: s=s.replace('\n','\r\n')
    if s==old[p]: continue
    print(p)
    for line in difflib.unified_diff(old[p].splitlines(True),s.splitlines(True),'a/'+str(p),'b/'+str(p)):
        patch+=line if line.endswith('\n') else line+'\n\\ No newline at end of file\n'
if not patch:
    print('Déjà en place.')
    raise SystemExit(0)
cmd=['git','apply','--whitespace=nowarn']
subprocess.run(cmd+['--check','-'],input=patch.encode(),check=True)
if not args.check: subprocess.run(cmd+['-'],input=patch.encode(),check=True)
print('Contrôle réussi.' if args.check else 'Correctif appliqué.')
