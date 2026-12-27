const router = require('express').Router();
const prisma = require('../../lib/prisma');
const { authenticate, requireRole } = require('../../middleware/auth');
const validate = require('../../middleware/validate');
const asyncHandler = require('../../utils/asyncHandler');
const { ok, created } = require('../../utils/response');
const { notFound, badRequest, conflict } = require('../../utils/errors');
const { z, idParam } = require('../../utils/schemas');
const { getOrCreateCart, buildCartView, itemIssue, itemInclude } = require('./cart.service');
const { validateGroup } = require('./whatsapp.service');

// Keranjang hanya untuk CUSTOMER dan selalu terikat ke pemilik token.
router.use(authenticate, requireRole('CUSTOMER'));

const MAX_QTY = 99;
const qty = z.coerce.number().int('Jumlah harus bilangan bulat.').min(1, 'Jumlah minimal 1.').max(MAX_QTY, `Jumlah maksimal ${MAX_QTY}.`);

router.get('/', asyncHandler(async (req, res) => ok(res, await buildCartView(req.user.id))));

router.post(
  '/items',
  validate({ body: z.object({ productId: z.coerce.number().int().positive(), quantity: qty.default(1) }) }),
  asyncHandler(async (req, res) => {
    const { productId, quantity } = req.body;
    const product = await prisma.product.findUnique({ where: { id: productId }, include: { umkm: true } });
    if (!product || !product.isActive || !product.umkm.isActive) throw notFound('Produk tidak ditemukan.');
    const issue = itemIssue(product);
    if (issue) throw conflict(issue.message, 'PRODUCT_NOT_ORDERABLE');

    const cart = await getOrCreateCart(req.user.id);
    const existing = await prisma.cartItem.findUnique({ where: { cartId_productId: { cartId: cart.id, productId } } });
    const newQty = (existing ? existing.quantity : 0) + quantity;
    if (newQty > MAX_QTY) throw badRequest(`Jumlah per produk maksimal ${MAX_QTY}.`, undefined, 'VALIDATION_ERROR');

    await prisma.cartItem.upsert({
      where: { cartId_productId: { cartId: cart.id, productId } },
      update: { quantity: newQty },
      create: { cartId: cart.id, productId, quantity: newQty },
    });
    created(res, await buildCartView(req.user.id));
  })
);

// Item milik user lain diperlakukan sebagai tidak ditemukan (404), tidak membocorkan keberadaannya.
async function findOwnItem(userId, itemId) {
  const item = await prisma.cartItem.findFirst({ where: { id: itemId, cart: { userId } } });
  if (!item) throw notFound('Item keranjang tidak ditemukan.');
  return item;
}

router.patch(
  '/items/:id',
  validate({ params: idParam, body: z.object({ quantity: qty }) }),
  asyncHandler(async (req, res) => {
    await findOwnItem(req.user.id, req.params.id);
    await prisma.cartItem.update({ where: { id: req.params.id }, data: { quantity: req.body.quantity } });
    ok(res, await buildCartView(req.user.id));
  })
);

router.delete(
  '/items/:id',
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    await findOwnItem(req.user.id, req.params.id);
    await prisma.cartItem.delete({ where: { id: req.params.id } });
    ok(res, await buildCartView(req.user.id));
  })
);

// Kosongkan seluruh keranjang.
router.delete(
  '/',
  asyncHandler(async (req, res) => {
    const cart = await getOrCreateCart(req.user.id);
    await prisma.cartItem.deleteMany({ where: { cartId: cart.id } });
    ok(res, await buildCartView(req.user.id));
  })
);

// Kosongkan item satu UMKM (mis. setelah customer selesai mengirim pesan WhatsApp ke UMKM tersebut).
router.delete(
  '/umkm/:id',
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    const cart = await getOrCreateCart(req.user.id);
    await prisma.cartItem.deleteMany({ where: { cartId: cart.id, product: { umkmId: req.params.id } } });
    ok(res, await buildCartView(req.user.id));
  })
);

// F13: validasi ulang keranjang satu UMKM sebelum membuka WhatsApp.
// Berhasil -> subtotal + pesan + link wa.me. Gagal -> TANPA link (FE tidak boleh redirect).
router.post(
  '/whatsapp/:id',
  validate({
    params: idParam,
    body: z.object({ expectedSubtotal: z.coerce.number().int().min(0).optional() }),
  }),
  asyncHandler(async (req, res) => {
    const cart = await getOrCreateCart(req.user.id);
    const cartItems = await prisma.cartItem.findMany({
      where: { cartId: cart.id, product: { umkmId: req.params.id } },
      include: itemInclude,
      orderBy: { id: 'asc' },
    });
    if (!cartItems.length) throw notFound('Tidak ada item dari UMKM ini di keranjang.');

    const result = validateGroup(cartItems, req.body.expectedSubtotal);
    if (result.ok) return ok(res, result.data);

    if (result.type === 'PRICE_CHANGED') {
      throw conflict('Harga berubah sejak terakhir Anda lihat. Periksa subtotal terbaru lalu konfirmasi.', 'PRICE_CHANGED', {
        expectedSubtotal: result.expectedSubtotal,
        currentSubtotal: result.currentSubtotal,
        items: result.items,
      });
    }
    throw conflict('Sebagian produk tidak dapat dipesan. Sesuaikan keranjang Anda.', 'CART_INVALID', { issues: result.issues });
  })
);

module.exports = router;
