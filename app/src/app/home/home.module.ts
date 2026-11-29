import {BookingDayPickerComponent} from '../shared/booking-day-picker.component';
import {BookingQuestionComponent} from '../messaging/booking-question.component';
import {MessageLinkComponent} from '../messaging/message-link.component';
import {CarBookingComponent} from '../assets/car/pages/booking/car-booking.component';
import {SimpleListingComponent} from '../simple-listing/simple-listing.component';
import {ProfileRolesComponent} from '../profile-roles/profile-roles.component';
import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { IonicModule } from '@ionic/angular';

import { HomeRoutingModule } from './home.router.module';
import { HomeComponent } from './home/home.component';
import { OutingsComponent } from './outings/outings.component';
import { BoatComponent } from './boat/boat.component';
import { GalleryComponent } from './gallery/gallery.component';
import { ContactComponent } from './contact/contact.component';
import { CrewComponent } from './crew/crew.component';
import { FullDayComponent } from './tours/full-day/full-day.component';
import { SunsetCruiseComponent } from './tours/sunset-cruise/sunset-cruise.component';
import { EvjfEvgComponent } from './tours/evjf-evg/evjf-evg.component';
import { BusinessOutingComponent } from './tours/business-outing/business-outing.component';
import { TermsComponent } from './terms/terms.component';
import { SafetyInstructionsComponent } from './safety-instructions/safety-instructions.component';
import { DepositComponent } from './deposit/deposit.component';
import { AccountSummaryComponent } from './account-summary/account-summary.component';
import { MyProfileComponent } from './my-profile/my-profile.component';
import { MyFeedbacksComponent } from './my-feedbacks/my-feedbacks.component';
import { AdminFeedbacksComponent } from './admin-feedbacks/admin-feedbacks.component';
import { AdminOutingsComponent } from './admin-outings/admin-outings.component';
import { AdminOutingDetailComponent } from './admin-outing-detail/admin-outing-detail.component';
import { AdminManageOutingsComponent } from './admin-manage-outings/admin-manage-outings.component';
import { GuestFaqComponent } from './guest-faq/guest-faq.component';
import { GuestJourneyComponent } from './guest-journey/guest-journey.component';
import { BookingsComponent } from './bookings/bookings.component';
import { MyBookingsComponent } from './my-bookings/my-bookings.component';
import { MyPaymentsComponent } from './my-payments/my-payments.component';
import { MyOffersComponent } from './my-offers/my-offers.component';
import { BookingDetailComponent } from './booking-detail/booking-detail.component';
import { BookingInvoiceComponent } from './booking-invoice/booking-invoice.component';
import { AdminWarrantyChargeComponent } from './admin-warranty-charge/admin-warranty-charge.component';
import { AdminOffersComponent } from './admin-offers/admin-offers.component';
import { OfferConfirmationComponent } from './offer-confirmation/offer-confirmation.component';
import { AdminExternalBookingsComponent } from './admin-external-bookings/admin-external-bookings.component';
import { BookingProcessComponent } from './booking-process/booking-process.component';
import { OnlineBookingComponent } from './online-booking/online-booking.component';
import { SeaToysComponent } from './sea-toys/sea-toys.component';
import { AdminPricingModelComponent } from './admin-pricing-model/admin-pricing-model.component';
import { AdminFleetComponent } from './admin-fleet/admin-fleet.component';
import { SiteTextPipe } from './site-text.pipe';
import { AdminSiteContentComponent } from './admin-site-content/admin-site-content.component';
import { AdminBoatCalendarComponent } from './admin-boat-calendar/admin-boat-calendar.component';
import { ResourceHomeComponent } from './resource-home/resource-home.component';
import { ResourceBookingComponent } from './resource-booking/resource-booking.component';
import { GenericAssetHomeComponent } from './generic-asset-home/generic-asset-home.component';
import { GenericAssetBookingComponent } from './generic-asset-booking/generic-asset-booking.component';

import { ResourceRoutePipe } from '../services/resource-route.pipe';
@NgModule({
  declarations: [
    HomeComponent,
    OutingsComponent,
    BoatComponent,
    GalleryComponent,
    ContactComponent,
    CrewComponent,
    FullDayComponent,
    SunsetCruiseComponent,
    EvjfEvgComponent,
    BusinessOutingComponent,
    TermsComponent,
    SafetyInstructionsComponent,
    DepositComponent,
    AccountSummaryComponent,
    MyProfileComponent,
    MyFeedbacksComponent,
    AdminFeedbacksComponent,
    AdminOutingsComponent,
    AdminOutingDetailComponent,
    AdminManageOutingsComponent,
    GuestFaqComponent,
    GuestJourneyComponent,
    BookingsComponent,
    MyBookingsComponent,
    MyPaymentsComponent,
    MyOffersComponent,
    BookingDetailComponent,
    BookingInvoiceComponent,
    AdminWarrantyChargeComponent,
    AdminOffersComponent,
    OfferConfirmationComponent,
    AdminExternalBookingsComponent,
    BookingProcessComponent,
    OnlineBookingComponent,
    AdminPricingModelComponent,
    AdminFleetComponent,
    SeaToysComponent,
    AdminSiteContentComponent,
    AdminBoatCalendarComponent,
    ResourceHomeComponent,
    ResourceBookingComponent,
    GenericAssetHomeComponent,
    GenericAssetBookingComponent,
  ],
  imports: [BookingDayPickerComponent,BookingQuestionComponent,MessageLinkComponent,CarBookingComponent,SimpleListingComponent,ProfileRolesComponent,
    CommonModule,
    ResourceRoutePipe,
    FormsModule,
    RouterModule,
    IonicModule,
    HomeRoutingModule,
    SiteTextPipe,
  ],
})
export class HomeModule {}
