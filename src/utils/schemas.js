const { z } = require('zod');

const emptyToUndefined = (v) => (v === '' || v === null ? undefined : v);

// Query boolean: 'true' | 'false'
const queryBool = z.enum(['true', 'false']).transform((v) => v === 'true');

const pagination = {
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
};

const idParam = z.object({ id: z.coerce.number().int().positive() });

// URL gambar (foto/logo) disimpan sebagai URL. Boleh dikosongkan (null).
const urlField = z.string().trim().url('URL tidak valid.').max(2048);

const buildMeta = (page, limit, total) => ({
  page,
  limit,
  total,
  totalPages: Math.max(1, Math.ceil(total / limit)),
});

module.exports = { z, emptyToUndefined, queryBool, pagination, idParam, urlField, buildMeta };
