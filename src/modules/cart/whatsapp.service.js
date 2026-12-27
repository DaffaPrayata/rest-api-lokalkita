const { itemIssue } = require('./cart.service');

const rupiah = (n) => 'Rp' + String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.');

// SATU-satunya template pesan WhatsApp. Ubah di sini bila tim memilih format lain.
function buildMessage(items, subtotal) {
  const lines = items.map(
    (it, i) => `${i + 1}. ${it.name} — ${it.quantity} × ${rupiah(it.unitPrice)} = ${rupiah(it.lineTotal)}`
  );
  return [
    'Halo Kak, saya menemukan produk Kakak melalui LokalKita dan ingin memesan:',
    ...lines,
    `Subtotal: ${rupiah(subtotal)}.`,
    'Mohon konfirmasi ketersediaan produk, informasi pembayaran, dan pilihan pengambilan atau pengiriman. Terima kasih.',
  ].join('\n');
}

// Click to Chat (wa.me), BUKAN WhatsApp Business API. Nomor = nomor UMKM, bukan admin.
const buildUrl = (whatsapp, message) => `https://wa.me/${whatsapp}?text=${encodeURIComponent(message)}`;

// Validasi ulang keranjang untuk satu UMKM. Kembalikan { ok:false, ... } atau { ok:true, data }.
function validateGroup(cartItems, expectedSubtotal) {
  const umkm = cartItems[0].product.umkm;

  const issues = cartItems
    .map((ci) => ({ ci, issue: itemIssue(ci.product) }))
    .filter((x) => x.issue)
    .map(({ ci, issue }) => ({
      cartItemId: ci.id,
      productId: ci.product.id,
      name: ci.product.name,
      code: issue.code,
      message: issue.message,
    }));
  if (issues.length) return { ok: false, type: 'CART_INVALID', issues };

  const items = cartItems.map((ci) => ({
    productId: ci.product.id,
    name: ci.product.name,
    quantity: ci.quantity,
    unitPrice: ci.product.price, // harga dari server, bukan dari client
    lineTotal: ci.product.price * ci.quantity,
    availabilityStatus: ci.product.availabilityStatus,
    availabilityUpdatedAt: ci.product.availabilityUpdatedAt,
  }));
  const subtotal = items.reduce((n, it) => n + it.lineTotal, 0);

  if (expectedSubtotal !== undefined && expectedSubtotal !== subtotal) {
    return { ok: false, type: 'PRICE_CHANGED', expectedSubtotal, currentSubtotal: subtotal, items };
  }

  const advisories = items
    .filter((it) => it.availabilityStatus === 'LIMITED_STOCK' || it.availabilityStatus === 'PRE_ORDER')
    .map((it) => ({
      productId: it.productId,
      name: it.name,
      availabilityStatus: it.availabilityStatus,
      message:
        it.availabilityStatus === 'LIMITED_STOCK'
          ? 'Ketersediaan terbatas, konfirmasi jumlah ke penjual.'
          : 'Produk dibuat sesuai pesanan (Pre-order), konfirmasi waktu ke penjual.',
    }));

  const message = buildMessage(items, subtotal);
  return {
    ok: true,
    data: {
      umkm: { id: umkm.id, name: umkm.name, whatsapp: umkm.whatsapp },
      items,
      subtotal,
      totalQuantity: items.reduce((n, it) => n + it.quantity, 0),
      advisories,
      message,
      whatsappUrl: buildUrl(umkm.whatsapp, message),
      validatedAt: new Date().toISOString(),
    },
  };
}

module.exports = { validateGroup, buildMessage, buildUrl, rupiah };
