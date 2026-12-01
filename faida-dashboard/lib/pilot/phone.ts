/**
 * Kenyan phone numbers to international digits (2547XXXXXXXX / 2541XXXXXXXX).
 * Accepts 07…, 01…, 7…, 1…, +254…, 254…, with spaces or dashes.
 * Returns null when the number can't be a Kenyan mobile number.
 */
export function normaliseKenyanPhone(input: string): string | null {
  let d = String(input || "").replace(/\D/g, "");
  if (d.startsWith("00254")) d = d.slice(2);
  if (d.startsWith("0") && d.length === 10) d = `254${d.slice(1)}`;
  else if (d.length === 9 && /^[17]/.test(d)) d = `254${d}`;
  return /^254[17]\d{8}$/.test(d) ? d : null;
}

/** For screens: +254 7•• ••• 678 */
export function maskPhone(phone: string | null): string {
  if (!phone) return "—";
  return `+${phone.slice(0, 3)} ${phone.slice(3, 4)}•• ••• ${phone.slice(-3)}`;
}
