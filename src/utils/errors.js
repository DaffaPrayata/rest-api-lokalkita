// Error aplikasi dengan kode HTTP dan kode mesin yang stabil untuk FE/Mobile.
class AppError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

const badRequest = (message, details, code = 'BAD_REQUEST') => new AppError(400, code, message, details);
const unauthorized = (message = 'Autentikasi diperlukan.', code = 'UNAUTHORIZED') => new AppError(401, code, message);
const forbidden = (message = 'Anda tidak memiliki akses.') => new AppError(403, 'FORBIDDEN', message);
const notFound = (message = 'Data tidak ditemukan.') => new AppError(404, 'NOT_FOUND', message);
const conflict = (message, code = 'CONFLICT', details) => new AppError(409, code, message, details);

module.exports = { AppError, badRequest, unauthorized, forbidden, notFound, conflict };
