const { AppError } = require('../utils/errors');
const env = require('../config/env');

const notFoundHandler = (req, res) =>
  res.status(404).json({ success: false, error: { code: 'ROUTE_NOT_FOUND', message: `Endpoint ${req.method} ${req.originalUrl} tidak ada.` } });

// eslint-disable-next-line no-unused-vars
const errorHandler = (err, req, res, next) => {
  if (err instanceof AppError) {
    const error = { code: err.code, message: err.message };
    if (err.details !== undefined) error.details = err.details;
    return res.status(err.status).json({ success: false, error });
  }
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ success: false, error: { code: 'INVALID_JSON', message: 'Body JSON tidak valid.' } });
  }
  if (err.code === 'P2002') {
    return res.status(409).json({ success: false, error: { code: 'CONFLICT', message: 'Data sudah ada (duplikat).' } });
  }
  if (err.code === 'P2003') {
    return res.status(409).json({ success: false, error: { code: 'CONFLICT', message: 'Data masih dipakai oleh data lain.' } });
  }
  if (!env.isTest) console.error(err);
  res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Terjadi kesalahan pada server.' } });
};

module.exports = { notFoundHandler, errorHandler };
