export type GdTextSize = 'small' | 'medium' | 'large';

export function initTextSize() {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const installed = window.matchMedia?.('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true;
  const key = installed ? 'gd.font.pwa' : 'gd.font.browser';
  let saved: string | null = null;
  try { saved = window.localStorage.getItem(key); } catch { /* Private storage */ }
  const size: GdTextSize = saved === 'small' || saved === 'medium' || saved === 'large'
    ? saved : installed ? 'small' : 'medium';
  document.documentElement.setAttribute('data-gd-font', size);
  return { key, size };
}

export const gdText = {
  state: initTextSize(),
  get size(): GdTextSize { return this.state?.size ?? 'medium'; },
  select(value: string) {
    if (!this.state || (value !== 'small' && value !== 'medium' && value !== 'large')) return;
    this.state.size = value;
    document.documentElement.setAttribute('data-gd-font', value);
    try { window.localStorage.setItem(this.state.key, value); } catch { /* Session only */ }
  }
};
