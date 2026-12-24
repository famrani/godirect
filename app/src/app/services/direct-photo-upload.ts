import {HttpClient,HttpHeaders} from '@angular/common/http';
import {firstValueFrom,timeout} from 'rxjs';
import {MEDIA_ROUTES} from './media-routes';

interface PhotoResult {ok:boolean;path:string;url:string;contentType:string;size:number}
interface SignedPhoto {mode:'direct';url:string;nonce:string;expiry:number;ticket:string}

export async function uploadPhoto(http:HttpClient,form:FormData,headers:HttpHeaders):Promise<PhotoResult> {
  const file = form.get('file');
  if (!file || typeof file === 'string') throw Error('image_file_required');
  const scope:Record<string,string> = {};
  for (const key of ['category','subject','resourceType','resourceId','assetType','assetId','boatId']) {
    const value = form.get(key);
    if (typeof value === 'string') scope[key] = value;
  }
  const meta = {...scope,size:file.size,name:file.name,mime:file.type.toLowerCase()};
  const base = MEDIA_ROUTES.upload;
  const job = await firstValueFrom(http.post<SignedPhoto|{mode:'proxy'}>(base+'/sign',meta,{headers}).pipe(timeout(30000)));
  if (job.mode === 'proxy') return firstValueFrom(http.post<PhotoResult>(base,form,{headers}).pipe(timeout(60000)));
  if (job.mode !== 'direct' || new URL(job.url).origin !== 'https://storage.googleapis.com')
    throw Error('invalid_photo_destination');
  const controller = new AbortController();
  const timer = setTimeout(()=>controller.abort(),240000);
  try {
    // No application interceptors, cookies, bearer token or redirects on the signed request.
    const response = await fetch(job.url,{
      method:'PUT',body:file,credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',
      signal:controller.signal,headers:{'Content-Type':meta.mime,'x-goog-if-generation-match':'0',
        'x-goog-content-length-range':file.size+','+file.size}
    });
    if (!response.ok) throw Error('photo_transfer_failed');
  } catch {
    throw Error('Transfert de la photo impossible. Vérifiez la connexion et réessayez.');
  } finally { clearTimeout(timer); }
  const {nonce,expiry,ticket} = job;
  for (let attempt=0;;attempt++) {
    try {
      return await firstValueFrom(http.post<PhotoResult>(base+'/complete',{...meta,nonce,expiry,ticket},{headers}).pipe(timeout(60000)));
    } catch (e:any) {
      if (attempt || (![0,502,503,504].includes(e?.status) && e?.name !== 'TimeoutError')) throw e;
      await new Promise(resolve=>setTimeout(resolve,750));
    }
  }
}
