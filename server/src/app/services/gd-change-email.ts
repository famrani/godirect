import type {Request,Response} from 'express';
import type {FirebaseService} from './firebase.service.js';
import {godirectHostnameMode} from './deployment-config.js';
import {z} from 'zod';

export function gdChangeEmail(store:FirebaseService){
 return async(req:Request,res:Response)=>{
  res.set('Cache-Control','no-store');
  const token=/^Bearer (\S+)$/i.exec(req.get('authorization')||'')?.[1];
  const user=token?await store.auth.verifyIdToken(token,true).catch(()=>null):null;
  const now=Date.now();
  if(!user?.uid||!user.email||!Number.isFinite(user.auth_time)||Math.abs(now/1000-user.auth_time)>300)
   return res.status(401).json({error:'reauthentication_required'});
  const origin=req.get('origin')||'',host=req.get('host')?.toLowerCase();
  if(!host||origin!=='https://'+host||!godirectHostnameMode(host)||!/^(?:[a-z0-9-]+\.)?godirect\.fr$/.test(host))
   return res.status(403).json({error:'invalid_origin'});
  const parsed=z.string().trim().max(254).email().safeParse(req.body?.email);
  if(!parsed.success||parsed.data.toLowerCase()===user.email.toLowerCase())
   return res.status(400).json({error:'invalid_email'});
  const account=await store.auth.getUser(user.uid);
  if(account.disabled||!account.email||account.email!==user.email)return res.status(401).json({error:'reauthentication_required'});
  const env=process.env,dedicated=!!env.GODIRECT_SIGNUP_SMTP_PASS;
  const smtpHost=dedicated?'smtp.gmail.com':env.SMTP_HOST;
  const login=dedicated?(env.GODIRECT_SIGNUP_SMTP_USER||'alegria.boat01@gmail.com'):env.SMTP_USER;
  const pass=dedicated?env.GODIRECT_SIGNUP_SMTP_PASS:env.SMTP_PASS;
  const from=dedicated?login:(env.NOTIFICATIONS_FROM_ADDRESS||env.CONTACT_FROM_ADDRESS||login);
  const port=dedicated?465:Number(env.SMTP_PORT||587);
  const secure=dedicated||env.SMTP_SECURE==='true'||(env.SMTP_SECURE===undefined&&port===465);
  if(!smtpHost||!login||!pass||!from||!Number.isInteger(port)||port<1||port>65535)
   return res.status(503).json({error:'mail_not_configured'});
  const lock=store.db.ref('gdChangeEmailCooldown/'+user.uid);
  await lock.once('value');
  const claim=await lock.transaction(last=>Number(last||0)>now?undefined:now+60000,undefined,false);
  if(!claim.committed)return res.status(429).json({error:'please_wait'});
  try{
   const next=parsed.data;
   const generated=await store.auth.generateVerifyAndChangeEmailLink(account.email,next);
   const code=new URL(generated).searchParams.get('oobCode');
   if(!code)throw Error('missing_code');
   const link=origin+'/account/confirm-email-change#code='+encodeURIComponent(code);
   const moduleName='nodemailer',loaded=await import(moduleName),mailer=loaded.default||loaded;
   const smtp=mailer.createTransport({host:smtpHost,port,secure,requireTLS:!secure,auth:{user:login,pass},connectionTimeout:8000,greetingTimeout:8000,socketTimeout:12000});
   const fr=req.body?.language!=='en';
   const subject=fr?'GoDirect · Confirmez votre nouvelle adresse e-mail':'GoDirect · Confirm your new email address';
   const intro=fr?'Ouvrez ce lien et confirmez votre nouvelle adresse pour vous connecter à GoDirect.':'Open this link and confirm your new GoDirect sign-in email.';
   const warning=fr?'Si vous n’avez pas demandé ce changement, ignorez cet e-mail.':'If you did not request this change, ignore this email.';
   const sent=await smtp.sendMail({from:{name:'GoDirect',address:from},to:next,subject,
    text:[intro,link,warning].join('\n\n'),
    html:'<div style="font:16px Arial;color:#153f35;padding:24px"><h2>GoDirect</h2><p>'+intro+'</p><p><a style="display:inline-block;background:#16473d;color:white;padding:13px 20px;border-radius:8px;text-decoration:none" href="'+link+'">'+(fr?'Confirmer mon e-mail':'Confirm my email')+'</a></p><p>'+warning+'</p></div>',
    disableFileAccess:true,disableUrlAccess:true});
   if(!sent.accepted?.some((v:unknown)=>String(v).toLowerCase()===next.toLowerCase()))throw Error('delivery');
   return res.json({sent:true});
  }catch(e:any){
   if(['auth/email-already-exists','auth/email-already-in-use','auth/invalid-email'].includes(e?.code))
    return res.status(409).json({error:'email_unavailable'});
   return res.status(502).json({error:'email_delivery_failed'});
  }
 };
}

export async function gdSyncLoginEmail(store:FirebaseService,user:any,profile:any){
 if(!profile?.email||!user.email_verified||!user.email||profile.email===user.email)return;
 const current=await store.auth.getUser(user.uid);
 if(current.disabled||!current.emailVerified||current.email!==user.email)return;
 const ref=store.db.ref('backendusers/'+user.uid);
 await ref.transaction(p=>p&&p.email===profile.email?{...p,email:current.email,emailverified:true}:undefined,undefined,false);
}
