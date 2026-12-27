const router = require('express').Router();
const prisma = require('../../lib/prisma');
const { catalogAccess } = require('../../middleware/auth');
const validate = require('../../middleware/validate');
const asyncHandler = require('../../utils/asyncHandler');
const { ok } = require('../../utils/response');
const { notFound } = require('../../utils/errors');
const { productView } = require('../../utils/serializers');
const { z, pagination, idParam, buildMeta } = require('../../utils/schemas');

// Filter dapat berupa id numerik ATAU nama (tidak sensitif huruf besar/kecil).
const idOrName = (value) =>
  /^\d+$/.test(value) ? { id: Number(value) } : { name: { equals: value, mode: 'insensitive' } };

const listQuery = z.object({
  search: z.string().trim().max(100).optional(),
  district: z.string().trim().max(100).optional(),
  region: z.string().trim().max(100).optional(), // alias 'district' (istilah dokumen)
  category: z.string().trim().max(100).optional(),
  availability: z.enum(['READY_STOCK', 'LIMITED_STOCK', 'PRE_ORDER', 'OUT_OF_STOCK']).optional(),
  sort: z.enum(['newest', 'price_asc', 'price_desc', 'name']).default('newest'),
  ...pagination,
});

const ORDER_BY = {
  newest: [{ createdAt: 'desc' }, { id: 'desc' }],
  price_asc: [{ price: 'asc' }, { id: 'asc' }],
  price_desc: [{ price: 'desc' }, { id: 'asc' }],
  name: [{ name: 'asc' }, { id: 'asc' }],
};

const productInclude = {
  category: true,
  umkm: { include: { district: true } },
};

// Pencarian + filter kecamatan + kategori digabung di sini (F05, F09, F10).
router.get(
  '/products',
  catalogAccess,
  validate({ query: listQuery }),
  asyncHandler(async (req, res) => {
    const q = req.validatedQuery;
    const district = q.district ?? q.region;

    const umkmWhere = { isActive: true };
    if (district) umkmWhere.district = idOrName(district);

    const where = { isActive: true, umkm: umkmWhere };
    if (q.category) where.category = idOrName(q.category);
    if (q.availability) where.availabilityStatus = q.availability;
    if (q.search) {
      where.OR = [
        { name: { contains: q.search, mode: 'insensitive' } },
        { umkm: { name: { contains: q.search, mode: 'insensitive' } } },
      ];
    }

    const [total, rows] = await Promise.all([
      prisma.product.count({ where }),
      prisma.product.findMany({
        where,
        include: productInclude,
        orderBy: ORDER_BY[q.sort],
        skip: (q.page - 1) * q.limit,
        take: q.limit,
      }),
    ]);
    ok(res, rows.map(productView), buildMeta(q.page, q.limit, total));
  })
);

router.get(
  '/products/:id',
  catalogAccess,
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    const product = await prisma.product.findFirst({
      where: { id: req.params.id, isActive: true, umkm: { isActive: true } },
      include: productInclude,
    });
    if (!product) throw notFound('Produk tidak ditemukan.');
    ok(res, productView(product));
  })
);

router.get(
  '/categories',
  catalogAccess,
  asyncHandler(async (req, res) => {
    ok(res, await prisma.category.findMany({ orderBy: { name: 'asc' } }));
  })
);

router.get(
  '/districts',
  catalogAccess,
  asyncHandler(async (req, res) => {
    ok(res, await prisma.district.findMany({ orderBy: { name: 'asc' } }));
  })
);

module.exports = router;
