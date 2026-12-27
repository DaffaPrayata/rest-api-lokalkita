process.env.NODE_ENV = 'test';
const request = require('supertest');
const bcrypt = require('bcryptjs');
const app = require('../src/app');
const prisma = require('../src/lib/prisma');

const api = () => request(app);

async function resetDb() {
  await prisma.$executeRawUnsafe(
    'TRUNCATE TABLE cart_items, carts, products, umkm, categories, districts, users RESTART IDENTITY CASCADE'
  );
}

// Fixture: 2 kecamatan, 2 kategori, 2 UMKM, 5 produk (berbagai status), 1 admin.
async function seedFixture() {
  const pauh = await prisma.district.create({ data: { name: 'Pauh' } });
  const barat = await prisma.district.create({ data: { name: 'Padang Barat' } });
  const makanan = await prisma.category.create({ data: { name: 'Makanan' } });
  const minuman = await prisma.category.create({ data: { name: 'Minuman' } });

  const rani = await prisma.umkm.create({
    data: { name: 'Dapur Uni Rani', address: 'Jl. A', districtId: pauh.id, whatsapp: '6281200000001' },
  });
  const kopi = await prisma.umkm.create({
    data: { name: 'Kopi Minang', address: 'Jl. B', districtId: barat.id, whatsapp: '6281200000002' },
  });

  const brownies = await prisma.product.create({
    data: { umkmId: rani.id, categoryId: makanan.id, name: 'Brownies Cokelat', price: 45000, availabilityStatus: 'READY_STOCK' },
  });
  const bolu = await prisma.product.create({
    data: { umkmId: rani.id, categoryId: makanan.id, name: 'Bolu Pisang', price: 35000, availabilityStatus: 'LIMITED_STOCK' },
  });
  const habis = await prisma.product.create({
    data: { umkmId: rani.id, categoryId: makanan.id, name: 'Kue Habis', price: 10000, availabilityStatus: 'OUT_OF_STOCK' },
  });
  const kopiA = await prisma.product.create({
    data: { umkmId: kopi.id, categoryId: minuman.id, name: 'Kopi Arabika', price: 65000, availabilityStatus: 'READY_STOCK' },
  });
  const po = await prisma.product.create({
    data: { umkmId: kopi.id, categoryId: minuman.id, name: 'Kopi Pre-order', price: 70000, availabilityStatus: 'PRE_ORDER' },
  });

  await prisma.user.create({
    data: { name: 'Admin', email: 'admin@test.id', passwordHash: await bcrypt.hash('AdminPass123', 4), role: 'ADMIN' },
  });
  return { pauh, barat, makanan, minuman, rani, kopi, brownies, bolu, habis, kopiA, po };
}

async function registerCustomer(email = 'budi@test.id') {
  const res = await api().post('/auth/register').send({ name: 'Budi', email, password: 'Rahasia123' });
  return { token: res.body.data.token, user: res.body.data.user, res };
}
async function loginAdmin() {
  const res = await api().post('/auth/login').send({ email: 'admin@test.id', password: 'AdminPass123' });
  return res.body.data.token;
}
const bearer = (t) => ({ Authorization: `Bearer ${t}` });

module.exports = { api, prisma, resetDb, seedFixture, registerCustomer, loginAdmin, bearer };
