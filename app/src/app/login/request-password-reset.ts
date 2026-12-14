import {HttpClient} from '@angular/common/http';
import {firstValueFrom,timeout} from 'rxjs';
export async function requestPasswordReset(http:HttpClient,email:string,language='fr'):Promise<void>{
  const response=await firstValueFrom(http.post<{status:string}>('/api/account/password-reset',
    {email:email.trim(),language}).pipe(timeout(15000)));
  if(response?.status!=='accepted')throw Error('reset_unavailable');
}
