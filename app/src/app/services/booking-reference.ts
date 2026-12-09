/** Preserve the public reference already displayed on older bookings. */
export function bookingReference(id: unknown): string {
  return typeof id==='string' && id ? 'GD-'+id.slice(-8) : '';
}

export function matchesBookingReference(id: unknown, search: string): boolean {
  const value=search.trim().toLowerCase();
  if(!value)return true;
  const reference=bookingReference(id).toLowerCase();
  return !!reference&&(value===reference||value===reference.slice(3)||
    (typeof id==='string'&&value===id.toLowerCase()));
}
