import {HttpClient} from '@angular/common/http';
import {firstValueFrom,timeout} from 'rxjs';


export async function signupConfirmation(http:HttpClient,user:any,language:string){
  if(!user?.getIdToken)throw Error('authentication_required');
  const headers={Authorization:'Bearer '+await user.getIdToken()};
  const reply=await firstValueFrom(http.post<{status:string}>(
    '/api/me/verification-email',{language},{headers}).pipe(timeout(60000)));
  if(reply?.status==='sent'||reply?.status==='already_verified')return reply.status;
  throw Error('unexpected_verification_response');
}
