#!/usr/bin/env python3
"""GoDirect — lecture publique des annonces pendant la vérification SMS."""
import argparse,difflib,re,subprocess
from pathlib import Path
parser=argparse.ArgumentParser()
parser.add_argument('--check',action='store_true')
args=parser.parse_args()
p=Path('server/src/app/services/registration-phone.ts')
if not p.exists():raise SystemExit('Depuis le dossier boatify, relancez le script.')
old=p.read_bytes().decode('utf-8')
s=old.replace('\r\n','\n')
if 'gdPublicListingRead' in s:
 if s.count('gdPublicListingRead')==2 and 'gdPublicListingRead(req)' in s:print('Déjà en place.');raise SystemExit(0)
 raise SystemExit('Installation partielle. Aucun changement.')
def single(pattern,source):
 hits=list(re.finditer(pattern,source))
 if len(hits)!=1:raise SystemExit('Structure inattendue dans '+str(p)+' près de '+pattern[:50]+'. Aucun changement.')
 return hits[0]
start=single(r'export\s+function\s+registrationPhoneGuard\s*\(',s).start()
body=s[start:]
call=single(r'await\s+assertRegistrationPhone\s*\(\s*store\s*,\s*identity\s*\)',body)
handler=single(r'catch\s*\(\s*(\w+)(?:\s*:\s*(?:any|unknown))?\s*\)\s*\{\s*next\(\s*\1\s*\)\s*;?\s*\}',body[call.end():])
helper=r"""// Only downgrade requests for public listing data. The normal route still
// checks the hostname, publication status and visibility as for any visitor.
function gdPublicListingRead(req:Request):boolean {
  if(req.method!=='GET'||req.query?.preview!==undefined||req.query?.excludeBookingId!==undefined)return false;
  const path=req.path.replace(/\/$/,'');
  return path==='/assets'||path==='/asset-types'||
    /^\/assets\/[a-zA-Z0-9_-]{1,180}(?:\/faqs)?$/.test(path)||
    /^\/resources\/(?:property|boat|car|parking|pool)(?:\/[a-zA-Z0-9_-]{1,180})?$/.test(path)||
    /^\/listing-content\/(?:property|boat|car|parking|pool)\/[a-zA-Z0-9_-]{1,180}$/.test(path)||
    /^\/listings\/(?:property|boat|car|parking|pool)\/[a-zA-Z0-9_-]{1,180}\/visibility$/.test(path)||
    /^\/assets\/(?:property|boat|car|parking|pool)\/[a-zA-Z0-9_-]{1,180}\/calendar$/.test(path);
}

"""
replacement="""catch (error) {
      if((error as any)?.status===403 && (error as any)?.message==='phone_verification_required' && gdPublicListingRead(req)){
        // Do not pass an authenticated preview or private calendar to the next handler.
        delete req.headers.authorization;
        return next();
      }
      return next(error);
    }"""
i=call.end()
new=s[:start]+helper+body[:i+handler.start()]+replacement+body[i+handler.end():]
if '\r\n' in old:new=new.replace('\n','\r\n')
patch='diff --git a/{0} b/{0}\n'.format(p)
for line in difflib.unified_diff(old.splitlines(True),new.splitlines(True),'a/'+str(p),'b/'+str(p)):
 patch+=line if line.endswith('\n') else line+'\n\\ No newline at end of file\n'
cmd=['git','apply','--whitespace=nowarn']
subprocess.run(cmd+['--check','-'],input=patch.encode(),check=True)
if not args.check:subprocess.run(cmd+['-'],input=patch.encode(),check=True)
print('Contrôle réussi, sans écriture.' if args.check else 'Correctif appliqué à '+str(p))
