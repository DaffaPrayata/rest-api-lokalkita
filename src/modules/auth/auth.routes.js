const router = require('express').Router();
const bcrypt = require('bcryptjs');
const rateLimit = require('express-rate-limit');
const prisma = require('../../lib/prisma');
const env = require('../../config/env');
const validate = require('../../middleware/validate');
const { authenticate, signToken } = require('../../middleware/auth');
const asyncHandler = require('../../utils/asyncHandler');
const { ok, created } = require('../../utils/response');
const { conflict, unauthorized } = require('../../utils/errors');
const { userView } = require('../../utils/serializers');
const { z } = require('../../utils/schemas');

const limiter = env.isTest
  ? (req, res, next) => next()
  : rateLimit({
      windowMs: 15 * 60 * 1000,
      limit: 30,
      standardHeaders: true,
      legacyHeaders: false,
      message: { success: false, error: { code: 'TOO_MANY_REQUESTS', message: 'Terlalu banyak percobaan. Coba lagi nanti.' } },
    });

const registerSchema = z.object({
  name: z.string().trim().min(2, 'Nama minimal 2 karakter.').max(100),
  email: z.string().trim().toLowerCase().email('Format email tidak valid.').max(254),
  password: z.string().min(8, 'Password minimal 8 karakter.').max(72, 'Password maksimal 72 karakter.'),
});
const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email('Format email tidak valid.'),
  password: z.string().min(1, 'Password wajib diisi.'),
});

// Registrasi publik selalu membuat role CUSTOMER. Akun admin hanya lewat seed.
router.post(
  '/register',
  limiter,
  validate({ body: registerSchema }),
  asyncHandler(async (req, res) => {
    const { name, email, password } = req.body;
    const exists = await prisma.user.findUnique({ where: { email } });
    if (exists) throw conflict('Email sudah terdaftar.', 'EMAIL_TAKEN');

    const passwordHash = await bcrypt.hash(password, 10);
    const user = await prisma.user.create({
      data: { name, email, passwordHash, role: 'CUSTOMER', cart: { create: {} } },
    });
    created(res, { token: signToken(user), user: userView(user) });
  })
);

const DUMMY_HASH = bcrypt.hashSync('dummy-password', 10);

router.post(
  '/login',
  limiter,
  validate({ body: loginSchema }),
  asyncHandler(async (req, res) => {
    const { email, password } = req.body;
    const user = await prisma.user.findUnique({ where: { email } });
    const valid = await bcrypt.compare(password, user ? user.passwordHash : DUMMY_HASH);
    if (!user || !valid) throw unauthorized('Email atau password salah.', 'INVALID_CREDENTIALS');
    ok(res, { token: signToken(user), user: userView(user) });
  })
);

router.get('/me', authenticate, (req, res) => ok(res, { user: userView(req.user) }));

// JWT bersifat stateless: logout = client menghapus token. Endpoint ini memvalidasi token & mengonfirmasi.
router.post('/logout', authenticate, (req, res) => ok(res, { message: 'Logout berhasil. Hapus token di sisi client.' }));

module.exports = router;
