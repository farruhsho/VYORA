/** Digits after the decimal point of a currency: 2 for KGS and USD, 0 for JPY. */
export function fractionDigits(currency: string): number {
  try {
    return (
      new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ??
      2
    );
  } catch {
    return 2;
  }
}

/** `99.50` KGS -> 9950. Null when the text is not an amount of that currency. */
export function minorFrom(text: string, currency: string): number | null {
  const trimmed = text.trim().replace(',', '.');
  const digits = fractionDigits(currency);
  const pattern = digits === 0 ? /^\d+$/ : new RegExp(`^\\d+(\\.\\d{1,${digits}})?$`);
  if (!pattern.test(trimmed)) return null;
  return Math.round(Number(trimmed) * 10 ** digits);
}
