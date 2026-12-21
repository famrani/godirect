import {HttpClient} from '@angular/common/http';
import {firstValueFrom,timeout} from 'rxjs';


export async function signupConfirmation(http:HttpClient,user:any,language:string,gd8OwnerSignup=false){
  if(!user?.getIdToken)throw Error('authentication_required');
  const headers={Authorization:'Bearer '+await user.getIdToken()};
  const requested=typeof window==='undefined'?'':new URLSearchParams(window.location.search).get('returnUrl')||'';
  const gdSignupEntryState=requested.startsWith('/account/verify-phone?')
    ? new URLSearchParams(requested.slice(requested.indexOf('?')+1)).get('customerEntry') : null;
  const reply=await firstValueFrom(http.post<{status:string}>(
    '/api/me/verification-email',{language,...(gd8OwnerSignup?{gd8OwnerSignup:true}:{customerEntry:gdSignupEntryState})},{headers}).pipe(timeout(60000)));
  if(reply?.status==='sent'||reply?.status==='already_verified')return reply.status;
  throw Error('unexpected_verification_response');
}
