/**
 * Copies a text, also on a plain http address of the home network, where browsers have no `navigator.clipboard`. Call it
 * straight from a click. Rejects when the browser refuses: say then that the person has to copy by hand.
 */
export async function copyText(text: string): Promise<void> {
  if (navigator.clipboard) return navigator.clipboard.writeText(text);
  const before = document.activeElement;
  const field = document.createElement('textarea');
  field.value = text;
  field.readOnly = true;
  field.setAttribute('aria-hidden', 'true');
  // 16 px: an iPhone zooms the page for smaller text in a field.
  field.style.cssText = 'position:fixed;top:0;left:0;opacity:0;font-size:16px';
  // Outside of an open dialog nothing can take the focus.
  (before?.closest('dialog') ?? document.body).append(field);
  field.select();
  field.setSelectionRange(0, text.length);
  const copied = document.execCommand('copy');
  field.remove();
  if (before instanceof HTMLElement) before.focus({ preventScroll: true });
  if (!copied) throw new Error('The browser refused to copy');
}
