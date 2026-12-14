import {HttpClient} from '@angular/common/http';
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
