/** Preserve the public reference already displayed on older bookings. */
export function bookingReference(id: unknown): string {
  return typeof id==='string' && id ? 'GD-'+id.slice(-8) : '';
}

export function bookingReferenceQuery(search: string): string {
  return search.trim().toLowerCase().replace(/^gd(?:\s*[-–—]\s*|\s+|$)/, '');
}

export function matchesBookingReference(id: unknown, search: string): boolean {
  const value=bookingReferenceQuery(search);
  if(!value)return true;
  if(typeof id!=='string'||!id)return false;
  return bookingReference(id).slice(3).toLowerCase().startsWith(value)||
    id.toLowerCase()===search.trim().toLowerCase();
}
