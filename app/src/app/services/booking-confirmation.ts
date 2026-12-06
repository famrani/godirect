import Swal from 'sweetalert2';
import {boatPath} from './boat-routing';

export async function showBookingConfirmation(booking:any,type:string,assetId:string,admin:boolean,language:string){
  const fr=language==='fr';
  const confirmed=booking.status==='confirmed';
  const description=confirmed
    ?(fr?'Votre réservation est confirmée.':'Your booking is confirmed.')
    :admin
      ?(fr?'La demande est enregistrée. Consultez la réservation pour suivre son statut.':'The request is saved. Open the booking to track its status.')
      :booking.platformBookingFee
        ?(fr?'Votre demande est en attente. Ouvrez la réservation pour régler les frais GoDirect et enregistrer la garantie si elle est requise.':'Your request is pending. Open the booking to pay the GoDirect fee and save a card if a guarantee is required.')
        :(fr?'Votre demande est en attente. Ouvrez la réservation pour consulter les prochaines étapes.':'Your request is pending. Open the booking to see the next steps.');
  const result=await Swal.fire({
    titleText:confirmed?(fr?'Réservation confirmée':'Booking confirmed'):(fr?'Demande de réservation envoyée':'Booking request sent'),
    text:description,
    icon:'success',
    showCancelButton:true,
    confirmButtonText:fr?'Ouvrir la réservation':'Open booking',
    cancelButtonText:fr?'Fermer':'Close',
    confirmButtonColor:'#164b40',
    reverseButtons:true
  });
  if(result.isConfirmed){
    const path=boatPath(admin?'/admin/reservations':'/my-bookings',assetId,type);
    location.assign(path+'?'+new URLSearchParams({bookingId:String(booking.id)}));
  }
}
