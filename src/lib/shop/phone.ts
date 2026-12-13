/**
 * A customer phone as saved on the order: E.164 «+373XXXXXXXX». Moldovan
 * local forms («060000000», «60000000», «+373 060 000 000», «00373…») get the
 * country code; other numbers keep their digits with a «+».
 */
export function shopPhoneE164(phone: string): string {
  let d: string = phone.replace(/\D/g, "");
  if (d.startsWith("00")) d = d.slice(2);
  if (d.length === 12 && d.startsWith("3730")) d = `373${d.slice(4)}`;
  else if (d.length === 9 && d.startsWith("0")) d = `373${d.slice(1)}`;
  else if (d.length === 8) d = `373${d}`;
  return `+${d}`;
}
