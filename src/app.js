const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const env = require('./config/env');
const { notFoundHandler, errorHandler } = require('./middleware/errorHandler');

const app = express();

app.disable('x-powered-by');
app.set('trust proxy', 1); // di balik proxy Railway/Render
app.use(helmet());
app.use(
  cors({
    origin(origin, cb) {
      // tanpa Origin = Postman/curl/aplikasi mobile -> diizinkan
      if (!origin || env.corsOrigins.includes(origin)) return cb(null, true);
      cb(null, false);
    },
    methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  })
);
app.use(express.json({ limit: '1mb' }));

app.get('/health', (req, res) => res.json({ success: true, data: { status: 'ok', service: 'lokalkita-api' } }));

app.use('/auth', require('./modules/auth/auth.routes'));
app.use('/', require('./modules/catalog/catalog.routes')); // /products, /categories, /districts
app.use('/umkm', require('./modules/umkm/umkm.routes'));
app.use('/cart', require('./modules/cart/cart.routes'));
app.use('/admin', require('./modules/admin/admin.routes'));

app.use(notFoundHandler);
app.use(errorHandler);

module.exports = app;
