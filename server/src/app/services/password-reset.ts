import type {Request,Response} from 'express';
import type {FirebaseService} from './firebase.service.js';
import {godirectHostnameMode} from './deployment-config.js';
import {createHash} from 'node:crypto';

function settings(){
 const env=process.env,mode=env.STRIPE_OWNER_MODE;
 if(mode!=='test'&&mode!=='live')return null;
 const origin=godirectHostnameMode('godirect.fr')===mode?'https://godirect.fr':'https://test-platform.godirect.fr';
 const dedicated=!!env.GODIRECT_SIGNUP_SMTP_PASS;
 const host=dedicated?'smtp.gmail.com':env.SMTP_HOST;
 const user=dedicated?'alegria.boat01@gmail.com':env.SMTP_USER;
 const pass=dedicated?env.GODIRECT_SIGNUP_SMTP_PASS:env.SMTP_PASS;
 const from=dedicated?user:(env.NOTIFICATIONS_FROM_ADDRESS||env.CONTACT_FROM_ADDRESS||user);
 const port=dedicated?465:Number(env.SMTP_PORT||587);
 const secure=dedicated||env.SMTP_SECURE==='true'||(env.SMTP_SECURE===undefined&&port===465);
 if(!host||!user||!pass||!from||!/^\S+@[^\s<>]+\.[^\s<>]+$/.test(from)||!Number.isInteger(port)||port<1||port>65535)return null;
 return {origin,from,smtp:{host,port,secure,requireTLS:!secure,auth:{user,pass},connectionTimeout:8000,greetingTimeout:8000,socketTimeout:12000}};
}

export function resetMail(link:string,fr:boolean){
 const href=link.replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
 const subject=fr?'GoDirect — Réinitialisez votre mot de passe':'GoDirect — Reset your password';
 const intro=fr?'Vous avez demandé à réinitialiser votre mot de passe GoDirect. Utilisez le bouton ci-dessous pour en choisir un nouveau.':'You requested a password reset for your GoDirect account. Use the button below to choose a new password.';
 const action=fr?'Choisir mon mot de passe':'Choose a new password';
 const ignore=fr?'Si vous n’avez pas fait cette demande, ignorez cet e-mail. Votre mot de passe reste inchangé.':'If you did not request this, ignore this email. Your password will remain unchanged.';
 return {subject,text:[intro,action,link,ignore,'GoDirect'].join('\n\n'),
 html:`<!doctype html><html lang="${fr?'fr':'en'}"><body style="margin:0;padding:24px 12px;background:#f7f6f1;color:#153f36;font:16px/1.5 Arial,sans-serif"><div style="max-width:480px;margin:auto;background:white;border-radius:16px;padding:28px"><strong style="font-size:24px">GoDirect<span style="color:#80a030">.</span></strong><p>${intro}</p><p style="margin:26px 0"><a href="${href}" style="display:inline-block;background:#153f36;color:white;text-decoration:none;padding:13px 20px;border-radius:10px;font-weight:bold">${action}</a></p><p style="font-size:14px;color:#49645d">${ignore}</p></div></body></html>`,
 disableFileAccess:true,disableUrlAccess:true};
}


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

export function createPasswordResetHandler(store:FirebaseService){
 const limits=new Map<string,{until:number,count:number}>();
 function allow(key:string,count:number,ms:number){
  const now=Date.now(),record=limits.get(key);
  if(record&&record.until>now)return ++record.count<=count;
  if(limits.size>=10000){
   limits.forEach((v,k)=>{if(v.until<=now)limits.delete(k);});
   if(limits.size>=10000)return false;
  }
  limits.set(key,{until:now+ms,count:1});return true;
 }
 async function deliver(email:string,fr:boolean,config:NonNullable<ReturnType<typeof settings>>){
  let stage='lookup';
  try{
   const account=await store.auth.getUserByEmail(email);
   if(account.disabled||!account.email)return;
   stage='link';
   const link=await store.auth.generatePasswordResetLink(account.email,{url:config.origin});
   if(new URL(link).protocol!=='https:')throw Error('invalid_link');
   stage='smtp';
   const moduleName='nodemailer';
   const loaded=await import(moduleName),mailer=loaded.default||loaded;
   const result=await mailer.createTransport(config.smtp).sendMail({
     ...resetMail(link,fr),from:{name:'GoDirect',address:config.from},to:{address:account.email,name:''}
   });
   if(!result.accepted?.length)throw Error('recipient_rejected');
   console.info('[GoDirect password reset] smtp_accepted');
  }catch(e:any){
   if(e?.code!=='auth/user-not-found')console.error('[GoDirect password reset]',stage,'failed');
  }
 }
 return async(req:Request,res:Response)=>{
  res.set('Cache-Control','no-store');
  const email=typeof req.body?.email==='string'?req.body.email.trim():'';
  if(email.length>254||!/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@.,;<>]+$/.test(email))return res.status(400).json({error:'invalid_email'});
  const config=settings();
  if(!config){console.error('[GoDirect password reset] configuration_missing');return res.status(503).json({error:'reset_unavailable'});}
  if(!allow('ip:'+req.ip,10,600000)||!allow('all',60,60000))return res.status(429).json({error:'retry_later'});
  const key=createHash('sha256').update(email.toLowerCase()).digest('hex');
  // Do not expose lookup or SMTP results through response status or latency.
  if(allow(key,1,120000))void deliver(email,req.body?.language!=='en',{...config,origin:resetContinueUrl(req,config.origin)});
  return res.status(202).json({status:'accepted'});
 };
}
