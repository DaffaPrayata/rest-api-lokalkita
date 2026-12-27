const router = require('express').Router();
const prisma = require('../../lib/prisma');
const { authenticate, requireRole } = require('../../middleware/auth');
const validate = require('../../middleware/validate');
const asyncHandler = require('../../utils/asyncHandler');
const { ok, created } = require('../../utils/response');
const { notFound, badRequest } = require('../../utils/errors');
const { normalizeWhatsapp } = require('../../utils/phone');
const { umkmDetail, productView } = require('../../utils/serializers');
const { z, emptyToUndefined, queryBool, pagination, idParam, urlField, buildMeta } = require('../../utils/schemas');

// Seluruh /admin/* : wajib login DAN role ADMIN (dicek di Back-End).
router.use(authenticate, requireRole('ADMIN'));

const STATUSES = ['READY_STOCK', 'LIMITED_STOCK', 'PRE_ORDER', 'OUT_OF_STOCK'];

const optionalText = (max) =>
  z.preprocess((v) => (typeof v === 'string' && v.trim() === '' ? null : v), z.string().trim().max(max).nullable().optional());
const optionalUrl = z.preprocess((v) => (typeof v === 'string' && v.trim() === '' ? null : v), urlField.nullable().optional());

const whatsappField = z.string().trim().transform((v, ctx) => {
  const n = normalizeWhatsapp(v);
  if (!n) ctx.addIssue({ code: 'custom', message: 'Nomor WhatsApp tidak valid (contoh: 081234567890).' });
  return n;
});

// ---------- UMKM ----------
const umkmCreate = z.object({
  name: z.string().trim().min(2).max(120),
  story: optionalText(2000),
  logoUrl: optionalUrl,
  address: z.string().trim().min(3).max(300),
  districtId: z.coerce.number().int().positive(),
  whatsapp: whatsappField,
  isActive: z.boolean().default(true),
});
const umkmUpdate = umkmCreate.partial().extend({ isActive: z.boolean().optional() });

async function ensureDistrict(districtId) {
  if (districtId === undefined) return;
  if (!(await prisma.district.findUnique({ where: { id: districtId } }))) {
    throw badRequest('Kecamatan tidak ditemukan.', [{ field: 'districtId', message: 'Kecamatan tidak ditemukan.' }], 'VALIDATION_ERROR');
  }
}

router.get(
  '/umkm',
  validate({
    query: z.object({
      search: z.string().trim().max(100).optional(),
      districtId: z.coerce.number().int().positive().optional(),
      isActive: queryBool.optional(),
      ...pagination,
    }),
  }),
  asyncHandler(async (req, res) => {
    const q = req.validatedQuery;
    const where = {};
    if (q.search) where.name = { contains: q.search, mode: 'insensitive' };
    if (q.districtId) where.districtId = q.districtId;
    if (q.isActive !== undefined) where.isActive = q.isActive;
    const [total, rows] = await Promise.all([
      prisma.umkm.count({ where }),
      prisma.umkm.findMany({ where, include: { district: true }, orderBy: { id: 'desc' }, skip: (q.page - 1) * q.limit, take: q.limit }),
    ]);
    ok(res, rows.map(umkmDetail), buildMeta(q.page, q.limit, total));
  })
);

router.get(
  '/umkm/:id',
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    const u = await prisma.umkm.findUnique({ where: { id: req.params.id }, include: { district: true } });
    if (!u) throw notFound('UMKM tidak ditemukan.');
    ok(res, umkmDetail(u));
  })
);

router.post(
  '/umkm',
  validate({ body: umkmCreate }),
  asyncHandler(async (req, res) => {
    await ensureDistrict(req.body.districtId);
    const u = await prisma.umkm.create({ data: req.body, include: { district: true } });
    created(res, umkmDetail(u));
  })
);

router.patch(
  '/umkm/:id',
  validate({ params: idParam, body: umkmUpdate }),
  asyncHandler(async (req, res) => {
    if (!(await prisma.umkm.findUnique({ where: { id: req.params.id } }))) throw notFound('UMKM tidak ditemukan.');
    await ensureDistrict(req.body.districtId);
    const u = await prisma.umkm.update({ where: { id: req.params.id }, data: req.body, include: { district: true } });
    ok(res, umkmDetail(u));
  })
);

// "Hapus" = nonaktifkan (soft delete). Data tetap ada; hilang dari katalog dan tidak bisa dipesan.
router.delete(
  '/umkm/:id',
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    if (!(await prisma.umkm.findUnique({ where: { id: req.params.id } }))) throw notFound('UMKM tidak ditemukan.');
    const u = await prisma.umkm.update({ where: { id: req.params.id }, data: { isActive: false }, include: { district: true } });
    ok(res, umkmDetail(u));
  })
);

// ---------- Produk ----------
const productCreate = z.object({
  umkmId: z.coerce.number().int().positive(),
  categoryId: z.coerce.number().int().positive(),
  name: z.string().trim().min(2).max(150),
  description: optionalText(3000),
  imageUrl: optionalUrl,
  price: z.coerce.number().int('Harga harus bilangan bulat (Rupiah).').min(1, 'Harga minimal 1.').max(1_000_000_000),
  availabilityStatus: z.enum(STATUSES).default('READY_STOCK'),
  isActive: z.boolean().default(true),
});
const productUpdate = productCreate.partial().extend({ availabilityStatus: z.enum(STATUSES).optional(), isActive: z.boolean().optional() });
const productInclude = { category: true, umkm: { include: { district: true } } };

async function ensureRefs({ umkmId, categoryId }) {
  const details = [];
  if (umkmId !== undefined && !(await prisma.umkm.findUnique({ where: { id: umkmId } }))) details.push({ field: 'umkmId', message: 'UMKM tidak ditemukan.' });
  if (categoryId !== undefined && !(await prisma.category.findUnique({ where: { id: categoryId } }))) details.push({ field: 'categoryId', message: 'Kategori tidak ditemukan.' });
  if (details.length) throw badRequest('Data yang dikirim tidak valid.', details, 'VALIDATION_ERROR');
}

router.get(
  '/products',
  validate({
    query: z.object({
      search: z.string().trim().max(100).optional(),
      umkmId: z.coerce.number().int().positive().optional(),
      categoryId: z.coerce.number().int().positive().optional(),
      availability: z.enum(STATUSES).optional(),
      isActive: queryBool.optional(),
      ...pagination,
    }),
  }),
  asyncHandler(async (req, res) => {
    const q = req.validatedQuery;
    const where = {};
    if (q.search) where.name = { contains: q.search, mode: 'insensitive' };
    if (q.umkmId) where.umkmId = q.umkmId;
    if (q.categoryId) where.categoryId = q.categoryId;
    if (q.availability) where.availabilityStatus = q.availability;
    if (q.isActive !== undefined) where.isActive = q.isActive;
    const [total, rows] = await Promise.all([
      prisma.product.count({ where }),
      prisma.product.findMany({ where, include: productInclude, orderBy: { id: 'desc' }, skip: (q.page - 1) * q.limit, take: q.limit }),
    ]);
    ok(res, rows.map(productView), buildMeta(q.page, q.limit, total));
  })
);

router.get(
  '/products/:id',
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    const p = await prisma.product.findUnique({ where: { id: req.params.id }, include: productInclude });
    if (!p) throw notFound('Produk tidak ditemukan.');
    ok(res, productView(p));
  })
);

router.post(
  '/products',
  validate({ body: productCreate }),
  asyncHandler(async (req, res) => {
    await ensureRefs(req.body);
    const p = await prisma.product.create({ data: { ...req.body, availabilityUpdatedAt: new Date() }, include: productInclude });
    created(res, productView(p));
  })
);

// Mengirim availabilityStatus (sama atau berbeda) selalu memperbarui availabilityUpdatedAt.
router.patch(
  '/products/:id',
  validate({ params: idParam, body: productUpdate }),
  asyncHandler(async (req, res) => {
    if (!(await prisma.product.findUnique({ where: { id: req.params.id } }))) throw notFound('Produk tidak ditemukan.');
    await ensureRefs(req.body);
    const data = { ...req.body };
    if (data.availabilityStatus !== undefined) data.availabilityUpdatedAt = new Date();
    const p = await prisma.product.update({ where: { id: req.params.id }, data, include: productInclude });
    ok(res, productView(p));
  })
);

router.delete(
  '/products/:id',
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    if (!(await prisma.product.findUnique({ where: { id: req.params.id } }))) throw notFound('Produk tidak ditemukan.');
    const p = await prisma.product.update({ where: { id: req.params.id }, data: { isActive: false }, include: productInclude });
    ok(res, productView(p));
  })
);

// ---------- Kategori (opsional; data awal diisi lewat seed) ----------
const categoryBody = z.object({ name: z.string().trim().min(2).max(60) });
router.post(
  '/categories',
  validate({ body: categoryBody }),
  asyncHandler(async (req, res) => created(res, await prisma.category.create({ data: req.body })))
);
router.patch(
  '/categories/:id',
  validate({ params: idParam, body: categoryBody }),
  asyncHandler(async (req, res) => {
    if (!(await prisma.category.findUnique({ where: { id: req.params.id } }))) throw notFound('Kategori tidak ditemukan.');
    ok(res, await prisma.category.update({ where: { id: req.params.id }, data: req.body }));
  })
);

module.exports = router;
