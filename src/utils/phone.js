// Normalisasi nomor WhatsApp Indonesia ke format internasional tanpa '+', mis. 6281234567890.
// Menerima: 0812-3456-7890, +62 812 3456 7890, 62812..., 812...
function normalizeWhatsapp(input) {
  if (typeof input !== 'string') return null;
  let digits = input.replace(/[^\d]/g, '');
  if (!digits) return null;
  if (digits.startsWith('0')) digits = '62' + digits.slice(1);
  else if (digits.startsWith('8')) digits = '62' + digits;
  if (!/^62\d{8,13}$/.test(digits)) return null;
  return digits;
}
module.exports = { normalizeWhatsapp };
