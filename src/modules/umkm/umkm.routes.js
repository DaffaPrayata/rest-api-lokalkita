const router = require('express').Router();
const prisma = require('../../lib/prisma');
const { catalogAccess } = require('../../middleware/auth');
const validate = require('../../middleware/validate');
const asyncHandler = require('../../utils/asyncHandler');
const { ok } = require('../../utils/response');
const { notFound } = require('../../utils/errors');
const { umkmDetail, umkmSummary, productView } = require('../../utils/serializers');
const { z, pagination, idParam, buildMeta } = require('../../utils/schemas');

router.use(catalogAccess);

const listQuery = z.object({
  search: z.string().trim().max(100).optional(),
  district: z.string().trim().max(100).optional(),
  ...pagination,
});

router.get(
  '/',
  validate({ query: listQuery }),
  asyncHandler(async (req, res) => {
    const q = req.validatedQuery;
    const where = { isActive: true };
    if (q.district) {
      where.district = /^\d+$/.test(q.district)
        ? { id: Number(q.district) }
        : { name: { equals: q.district, mode: 'insensitive' } };
    }
    if (q.search) where.name = { contains: q.search, mode: 'insensitive' };

    const [total, rows] = await Promise.all([
      prisma.umkm.count({ where }),
      prisma.umkm.findMany({
        where,
        include: { district: true },
        orderBy: { name: 'asc' },
        skip: (q.page - 1) * q.limit,
        take: q.limit,
      }),
    ]);
    ok(res, rows.map(umkmSummary), buildMeta(q.page, q.limit, total));
  })
);

// Profil UMKM + katalog produk usaha tersebut (F11).
router.get(
  '/:id',
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    const umkm = await prisma.umkm.findFirst({
      where: { id: req.params.id, isActive: true },
      include: {
        district: true,
        products: { where: { isActive: true }, include: { category: true }, orderBy: { name: 'asc' } },
      },
    });
    if (!umkm) throw notFound('UMKM tidak ditemukan.');
    const products = umkm.products.map((p) => productView({ ...p, umkm }));
    ok(res, { ...umkmDetail(umkm), products });
  })
);

module.exports = router;
