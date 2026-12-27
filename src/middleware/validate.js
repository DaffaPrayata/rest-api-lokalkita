const { ZodError } = require('zod');
const { badRequest } = require('../utils/errors');

// validate({ body, query, params }) -> hasil parse menggantikan req.body/req.validatedQuery/req.params
function validate(schemas) {
  return (req, res, next) => {
    try {
      if (schemas.body) req.body = schemas.body.parse(req.body ?? {});
      if (schemas.query) req.validatedQuery = schemas.query.parse(req.query);
      if (schemas.params) req.params = schemas.params.parse(req.params);
      next();
    } catch (err) {
      if (err instanceof ZodError) {
        const details = err.issues.map((i) => ({ field: i.path.join('.'), message: i.message }));
        return next(badRequest('Data yang dikirim tidak valid.', details, 'VALIDATION_ERROR'));
      }
      next(err);
    }
  };
}
module.exports = validate;
