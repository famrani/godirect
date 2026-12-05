export const PLATFORM_BOOKING_ACCOUNT='godirect_platform';
export const bookingFeeStripeMode=()=>String(process.env.STRIPE_SECRET_KEY||'').startsWith('sk_test_')?'test':'live';
export const bookingFee=(rentalAmount:number)=>Math.round(Math.round(rentalAmount * 100) * 5 / 100) / 100;
export const stripeBookingOptions=(account:string)=>account===PLATFORM_BOOKING_ACCOUNT?{}:{stripeAccount:account};
