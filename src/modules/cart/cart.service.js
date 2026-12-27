const prisma = require('../../lib/prisma');
const { isOrderableStatus } = require('../../utils/serializers');

const itemInclude = {
  product: { include: { umkm: { include: { district: true } } } },
};

async function getOrCreateCart(userId) {
  return prisma.cart.upsert({ where: { userId }, update: {}, create: { userId } });
}

// Alasan sebuah item keranjang tidak dapat diajukan ke WhatsApp.
function itemIssue(product) {
  if (!product.umkm.isActive) return { code: 'UMKM_INACTIVE', message: 'UMKM ini sedang tidak aktif.' };
  if (!product.isActive) return { code: 'PRODUCT_INACTIVE', message: 'Produk ini sudah tidak tersedia di katalog.' };
  if (!isOrderableStatus(product.availabilityStatus)) return { code: 'OUT_OF_STOCK', message: 'Produk sedang tidak tersedia (Out of Stock).' };
  return null;
}

function itemView(ci) {
  const p = ci.product;
  const issue = itemIssue(p);
  return {
    id: ci.id,
    productId: p.id,
    name: p.name,
    imageUrl: p.imageUrl,
    unitPrice: p.price, // selalu harga terbaru dari server
    quantity: ci.quantity,
    lineTotal: p.price * ci.quantity,
    availabilityStatus: p.availabilityStatus,
    availabilityUpdatedAt: p.availabilityUpdatedAt,
    isOrderable: issue === null,
    issue,
  };
}

// Keranjang dikelompokkan per UMKM, subtotal per UMKM (tanpa total gabungan).
async function buildCartView(userId) {
  const cart = await getOrCreateCart(userId);
  const rows = await prisma.cartItem.findMany({
    where: { cartId: cart.id },
    include: itemInclude,
    orderBy: { id: 'asc' },
  });

  const groups = new Map();
  for (const ci of rows) {
    const u = ci.product.umkm;
    if (!groups.has(u.id)) {
      groups.set(u.id, {
        umkm: { id: u.id, name: u.name, logoUrl: u.logoUrl, district: { id: u.district.id, name: u.district.name }, isActive: u.isActive },
        items: [],
        subtotal: 0,
        hasIssues: false,
        canOrder: false,
      });
    }
    const g = groups.get(u.id);
    const view = itemView(ci);
    g.items.push(view);
    if (view.isOrderable) g.subtotal += view.lineTotal; // subtotal hanya produk yang dapat dipesan
    else g.hasIssues = true;
  }
  const list = [...groups.values()].map((g) => ({ ...g, canOrder: g.items.length > 0 && !g.hasIssues }));
  return {
    groups: list,
    totalItems: rows.reduce((n, r) => n + r.quantity, 0),
    umkmCount: list.length,
  };
}

module.exports = { getOrCreateCart, buildCartView, itemIssue, itemInclude };
