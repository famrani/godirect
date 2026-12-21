import {validBookingName,validBookingPhone,validBookingPlate,validBookingEmail} from './booking-fields';

export function bookingError(key:string,f:any,capacity:number|null,fr:boolean):string{
 const v=String(f[key]??'');
 switch(key){
  case 'customerName':return validBookingName(v)?'':fr?'Saisissez un nom sans chiffre ni symbole.':'Enter a name without numbers or symbols.';
  case 'customerEmail':return validBookingEmail(v)?'':fr?'Adresse invalide. Exemple : nom@exemple.fr':'Enter a valid address, e.g. name@example.org';
  case 'customerPhone':return validBookingPhone(v)?'':fr?'Utilisez 06 12 34 56 78 ou un numéro international avec +.':'Use a French number or an international number with +.';
  case 'vehiclePlate':return validBookingPlate(v)?'':fr?'Immatriculation invalide. Exemple : AB-123-CD':'Enter a plate such as AB-123-CD.';
  case 'guests':return Number.isSafeInteger(f.guests)&&f.guests>0&&(!capacity||f.guests<=capacity)?'':
    (fr?'Nombre entier de personnes à partir de 1':'Whole number of guests from 1')+(capacity?' (max. '+capacity+')':'');
  case 'comments':return v.length<=2000?'':fr?'2 000 caractères maximum.':'Maximum 2,000 characters.';
  case 'driverAge':return Number.isInteger(f.driverAge)&&f.driverAge>=18&&f.driverAge<=100?'':fr?'Âge compris entre 18 et 100 ans.':'Enter an age from 18 to 100.';
  case 'licenseCountry':return /^[a-z]{2,3}$/i.test(v.trim())?'':fr?'Code pays de 2 ou 3 lettres, par exemple FR.':'Enter a 2 or 3 letter country code.';
  case 'pickupLocation':case 'returnLocation':return v.trim()&&v.trim().length<=200?'':fr?'Indiquez un lieu (200 caractères maximum).':'Enter a location (up to 200 characters).';
  case 'startTime':case 'endTime':{
   if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(v))return fr?'Indiquez une heure valide.':'Enter a valid time.';
   const day=key==='startTime'?f.startDate:f.endDate;
   if(!day)return '';
   const t=new Date(day+'T'+v);
   if(!Number.isFinite(+t)||t.getHours()!==Number(v.slice(0,2))||t.getDate()!==Number(day.slice(8)))return fr?'Date ou heure invalide.':'Invalid date or time.';
   if(key==='startTime'&&+t<=Date.now())return fr?'Choisissez un début dans le futur.':'Select a future start.';
   if(key==='endTime'&&+t<=Date.parse(f.startDate+'T'+f.startTime))return fr?'La fin doit suivre le début.':'End must follow start.';
  }
 }
 return '';
}
