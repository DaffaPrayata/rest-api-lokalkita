const jwt = require('jsonwebtoken');
const env = require('../config/env');
const prisma = require('../lib/prisma');
const asyncHandler = require('../utils/asyncHandler');
const { unauthorized, forbidden } = require('../utils/errors');

const signToken = (user) =>
  jwt.sign({ sub: String(user.id), role: user.role }, env.jwtSecret, { expiresIn: env.jwtExpiresIn });

// Wajib login. Role selalu dibaca ulang dari database (bukan dipercaya dari token).
const authenticate = asyncHandler(async (req, res, next) => {
  const header = req.headers.authorization || '';
  const [scheme, token] = header.split(' ');
  if (scheme !== 'Bearer' || !token) throw unauthorized('Token tidak ditemukan.', 'TOKEN_MISSING');

  let payload;
  try {
    payload = jwt.verify(token, env.jwtSecret);
  } catch (err) {
    if (err.name === 'TokenExpiredError') throw unauthorized('Sesi telah berakhir. Silakan login kembali.', 'SESSION_EXPIRED');
    throw unauthorized('Token tidak valid.', 'TOKEN_INVALID');
  }

  const user = await prisma.user.findUnique({ where: { id: Number(payload.sub) } });
  if (!user) throw unauthorized('Akun tidak ditemukan.', 'TOKEN_INVALID');
  req.user = user;
  next();
});

// Pemeriksaan role dilakukan di Back-End, bukan hanya menyembunyikan menu di UI.
const requireRole = (...roles) => (req, res, next) => {
  if (!req.user) return next(unauthorized());
  if (!roles.includes(req.user.role)) return next(forbidden('Akses ditolak untuk role Anda.'));
  next();
};

// Katalog: wajib login (sesuai dokumen) kecuali PUBLIC_CATALOG=true.
const catalogAccess = env.publicCatalog ? (req, res, next) => next() : authenticate;

module.exports = { signToken, authenticate, requireRole, catalogAccess };
