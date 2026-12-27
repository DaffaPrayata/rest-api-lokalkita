const { test, describe, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { api, prisma, resetDb, seedFixture, registerCustomer, loginAdmin, bearer } = require('./helpers');

let fx, cust, adminToken;

before(async () => {
  await resetDb();
});
after(async () => {
  await prisma.$disconnect();
});

describe('Auth (F01)', () => {
  before(async () => {
    await resetDb();
    fx = await seedFixture();
  });

  test('register publik membuat CUSTOMER + keranjang 1:1', async () => {
    const { res, user } = await registerCustomer('a@test.id');
    assert.equal(res.status, 201);
    assert.equal(user.role, 'CUSTOMER');
    assert.ok(res.body.data.token);
    assert.equal(res.body.data.user.passwordHash, undefined);
    assert.equal(await prisma.cart.count({ where: { userId: user.id } }), 1);
  });

  test('register tidak bisa memilih role ADMIN', async () => {
    const res = await api().post('/auth/register').send({ name: 'Hacker', email: 'h@test.id', password: 'Rahasia123', role: 'ADMIN' });
    assert.equal(res.status, 201);
    assert.equal(res.body.data.user.role, 'CUSTOMER');
  });

  test('email duplikat -> 409 EMAIL_TAKEN', async () => {
    const res = await api().post('/auth/register').send({ name: 'Dup', email: 'a@test.id', password: 'Rahasia123' });
    assert.equal(res.status, 409);
    assert.equal(res.body.error.code, 'EMAIL_TAKEN');
  });

  test('validasi: password pendek & email salah -> 400 VALIDATION_ERROR', async () => {
    const res = await api().post('/auth/register').send({ name: 'X', email: 'bukan-email', password: '123' });
    assert.equal(res.status, 400);
    assert.equal(res.body.error.code, 'VALIDATION_ERROR');
    assert.ok(res.body.error.details.length >= 2);
  });

  test('login benar, login salah, /me, logout', async () => {
    const ok = await api().post('/auth/login').send({ email: 'a@test.id', password: 'Rahasia123' });
    assert.equal(ok.status, 200);
    const bad = await api().post('/auth/login').send({ email: 'a@test.id', password: 'salah-salah' });
    assert.equal(bad.status, 401);
    assert.equal(bad.body.error.code, 'INVALID_CREDENTIALS');
    const me = await api().get('/auth/me').set(bearer(ok.body.data.token));
    assert.equal(me.status, 200);
    assert.equal(me.body.data.user.email, 'a@test.id');
    const out = await api().post('/auth/logout').set(bearer(ok.body.data.token));
    assert.equal(out.status, 200);
  });

  test('tanpa token / token rusak -> 401', async () => {
    assert.equal((await api().get('/auth/me')).body.error.code, 'TOKEN_MISSING');
    const res = await api().get('/auth/me').set(bearer('abc.def.ghi'));
    assert.equal(res.status, 401);
    assert.equal(res.body.error.code, 'TOKEN_INVALID');
  });
});

describe('Katalog, pencarian, filter (F02-F05, F09-F12)', () => {
  let token;
  before(async () => {
    await resetDb();
    fx = await seedFixture();
    token = (await registerCustomer()).token;
  });

  test('katalog wajib login (PUBLIC_CATALOG=false)', async () => {
    assert.equal((await api().get('/products')).status, 401);
    assert.equal((await api().get('/categories')).status, 401);
  });

  test('daftar produk + meta paginasi + field ketersediaan', async () => {
    const res = await api().get('/products').set(bearer(token));
    assert.equal(res.status, 200);
    assert.equal(res.body.meta.total, 5);
    const b = res.body.data.find((p) => p.name === 'Brownies Cokelat');
    assert.equal(b.price, 45000);
    assert.equal(b.availabilityStatus, 'READY_STOCK');
    assert.ok(b.availabilityUpdatedAt);
    assert.equal(b.isOrderable, true);
    assert.equal(b.umkm.district.name, 'Pauh');
    const h = res.body.data.find((p) => p.name === 'Kue Habis');
    assert.equal(h.isOrderable, false);
  });

  test('search nama produk dan nama UMKM (tidak sensitif huruf besar/kecil)', async () => {
    const a = await api().get('/products?search=brownies').set(bearer(token));
    assert.deepEqual(a.body.data.map((p) => p.name), ['Brownies Cokelat']);
    const b = await api().get('/products?search=KOPI%20MINANG').set(bearer(token));
    assert.equal(b.body.meta.total, 2);
  });

  test('filter kecamatan (nama / id / alias region) + kategori digabung', async () => {
    const byName = await api().get('/products?district=pauh&category=makanan').set(bearer(token));
    assert.equal(byName.body.meta.total, 3);
    const byId = await api().get(`/products?district=${fx.barat.id}`).set(bearer(token));
    assert.equal(byId.body.meta.total, 2);
    const region = await api().get('/products?region=Pauh').set(bearer(token));
    assert.equal(region.body.meta.total, 3);
    const mix = await api().get('/products?district=Pauh&category=Minuman').set(bearer(token));
    assert.equal(mix.body.meta.total, 0);
    assert.deepEqual(mix.body.data, []); // empty state
  });

  test('sort & paginasi', async () => {
    const res = await api().get('/products?sort=price_desc&limit=2&page=1').set(bearer(token));
    assert.deepEqual(res.body.data.map((p) => p.price), [70000, 65000]);
    assert.equal(res.body.meta.totalPages, 3);
  });

  test('query tidak valid -> 400', async () => {
    const res = await api().get('/products?limit=999&sort=aneh').set(bearer(token));
    assert.equal(res.status, 400);
  });

  test('detail produk, 404 untuk id tak ada / nonaktif', async () => {
    const ok = await api().get(`/products/${fx.brownies.id}`).set(bearer(token));
    assert.equal(ok.status, 200);
    assert.equal(ok.body.data.umkm.name, 'Dapur Uni Rani');
    assert.equal((await api().get('/products/99999').set(bearer(token))).status, 404);
    await prisma.product.update({ where: { id: fx.brownies.id }, data: { isActive: false } });
    assert.equal((await api().get(`/products/${fx.brownies.id}`).set(bearer(token))).status, 404);
    await prisma.product.update({ where: { id: fx.brownies.id }, data: { isActive: true } });
  });

  test('profil UMKM memuat katalog produk; UMKM nonaktif -> 404 & produknya hilang dari katalog', async () => {
    const res = await api().get(`/umkm/${fx.rani.id}`).set(bearer(token));
    assert.equal(res.status, 200);
    assert.equal(res.body.data.whatsapp, '6281200000001');
    assert.equal(res.body.data.products.length, 3);
    await prisma.umkm.update({ where: { id: fx.rani.id }, data: { isActive: false } });
    assert.equal((await api().get(`/umkm/${fx.rani.id}`).set(bearer(token))).status, 404);
    assert.equal((await api().get('/products?district=Pauh').set(bearer(token))).body.meta.total, 0);
    await prisma.umkm.update({ where: { id: fx.rani.id }, data: { isActive: true } });
  });

  test('kategori & kecamatan', async () => {
    assert.equal((await api().get('/categories').set(bearer(token))).body.data.length, 2);
    assert.equal((await api().get('/districts').set(bearer(token))).body.data.length, 2);
  });
});

describe('Hak akses: customer vs admin', () => {
  let token;
  before(async () => {
    await resetDb();
    fx = await seedFixture();
    token = (await registerCustomer()).token;
    adminToken = await loginAdmin();
  });

  test('customer mengakses endpoint admin -> 403', async () => {
    for (const [m, p] of [['get', '/admin/umkm'], ['get', '/admin/products'], ['post', '/admin/umkm'], ['post', '/admin/products'], ['patch', `/admin/products/${fx.brownies.id}`]]) {
      const res = await api()[m](p).set(bearer(token)).send({});
      assert.equal(res.status, 403, `${m} ${p}`);
    }
  });
  test('tanpa token ke endpoint admin -> 401', async () => {
    assert.equal((await api().get('/admin/umkm')).status, 401);
  });
  test('admin tidak punya keranjang (CUSTOMER saja) -> 403', async () => {
    assert.equal((await api().get('/cart').set(bearer(adminToken))).status, 403);
  });
  test('keranjang tanpa login -> 401', async () => {
    assert.equal((await api().get('/cart')).status, 401);
  });
});

describe('Admin CRUD (F07)', () => {
  before(async () => {
    await resetDb();
    fx = await seedFixture();
    adminToken = await loginAdmin();
  });

  test('tambah UMKM (nomor WA dinormalisasi) lalu produk -> tampil di katalog customer', async () => {
    const u = await api().post('/admin/umkm').set(bearer(adminToken)).send({
      name: 'Dapur Baru', address: 'Jl. C', districtId: fx.pauh.id, whatsapp: '0812-3456-7890', story: '', logoUrl: '',
    });
    assert.equal(u.status, 201);
    assert.equal(u.body.data.whatsapp, '6281234567890');
    assert.equal(u.body.data.story, null);

    const p = await api().post('/admin/products').set(bearer(adminToken)).send({
      umkmId: u.body.data.id, categoryId: fx.makanan.id, name: 'Donat', price: 12000, availabilityStatus: 'READY_STOCK',
    });
    assert.equal(p.status, 201);

    const { token } = await registerCustomer('c@test.id');
    const found = await api().get('/products?search=donat&district=Pauh').set(bearer(token));
    assert.equal(found.body.meta.total, 1);
  });

  test('data tidak valid ditolak: harga negatif/desimal, UMKM/kategori tak ada, WA salah, URL salah', async () => {
    const h = { ...bearer(adminToken) };
    const bad = await api().post('/admin/products').set(h).send({ umkmId: 9999, categoryId: 9999, name: 'X', price: -5 });
    assert.equal(bad.status, 400);
    const dec = await api().post('/admin/products').set(h).send({ umkmId: fx.rani.id, categoryId: fx.makanan.id, name: 'Kue', price: 100.5 });
    assert.equal(dec.status, 400);
    const noRef = await api().post('/admin/products').set(h).send({ umkmId: 9999, categoryId: fx.makanan.id, name: 'Kue', price: 1000 });
    assert.equal(noRef.status, 400);
    assert.equal(noRef.body.error.details[0].field, 'umkmId');
    const wa = await api().post('/admin/umkm').set(h).send({ name: 'Zz', address: 'Jl X', districtId: fx.pauh.id, whatsapp: '123' });
    assert.equal(wa.status, 400);
    const url = await api().post('/admin/umkm').set(h).send({ name: 'Zz', address: 'Jl X', districtId: fx.pauh.id, whatsapp: '081200000009', logoUrl: 'bukan url' });
    assert.equal(url.status, 400);
    const dist = await api().post('/admin/umkm').set(h).send({ name: 'Zz', address: 'Jl X', districtId: 9999, whatsapp: '081200000009' });
    assert.equal(dist.status, 400);
  });

  test('ubah status memperbarui availabilityUpdatedAt; ubah harga tidak', async () => {
    const before = await prisma.product.findUnique({ where: { id: fx.brownies.id } });
    await new Promise((r) => setTimeout(r, 15));
    const price = await api().patch(`/admin/products/${fx.brownies.id}`).set(bearer(adminToken)).send({ price: 50000 });
    assert.equal(price.status, 200);
    assert.equal(new Date(price.body.data.availabilityUpdatedAt).getTime(), before.availabilityUpdatedAt.getTime());
    const st = await api().patch(`/admin/products/${fx.brownies.id}`).set(bearer(adminToken)).send({ availabilityStatus: 'OUT_OF_STOCK' });
    assert.equal(st.status, 200);
    assert.ok(new Date(st.body.data.availabilityUpdatedAt).getTime() > before.availabilityUpdatedAt.getTime());
    assert.equal(st.body.data.isOrderable, false);
    const invalid = await api().patch(`/admin/products/${fx.brownies.id}`).set(bearer(adminToken)).send({ availabilityStatus: 'HABIS' });
    assert.equal(invalid.status, 400);
  });

  test('DELETE = nonaktifkan (soft), data tetap ada & bisa diaktifkan lagi', async () => {
    const d = await api().delete(`/admin/products/${fx.bolu.id}`).set(bearer(adminToken));
    assert.equal(d.status, 200);
    assert.equal(d.body.data.isActive, false);
    const list = await api().get('/admin/products?isActive=false').set(bearer(adminToken));
    assert.ok(list.body.data.some((p) => p.id === fx.bolu.id));
    const re = await api().patch(`/admin/products/${fx.bolu.id}`).set(bearer(adminToken)).send({ isActive: true });
    assert.equal(re.body.data.isActive, true);
    assert.equal((await api().delete('/admin/umkm/99999').set(bearer(adminToken))).status, 404);
  });

  test('kategori: tambah & ubah; duplikat -> 409', async () => {
    const c = await api().post('/admin/categories').set(bearer(adminToken)).send({ name: 'Fashion' });
    assert.equal(c.status, 201);
    assert.equal((await api().post('/admin/categories').set(bearer(adminToken)).send({ name: 'Fashion' })).status, 409);
    const u = await api().patch(`/admin/categories/${c.body.data.id}`).set(bearer(adminToken)).send({ name: 'Busana' });
    assert.equal(u.body.data.name, 'Busana');
  });
});

describe('Keranjang (F06)', () => {
  let a, b;
  beforeEach(async () => {
    await resetDb();
    fx = await seedFixture();
    a = await registerCustomer('a@test.id');
    b = await registerCustomer('b@test.id');
  });

  const add = (t, productId, quantity) => api().post('/cart/items').set(bearer(t)).send({ productId, quantity });

  test('tambah, gabung quantity untuk produk sama, kelompok per UMKM + subtotal per UMKM', async () => {
    assert.equal((await add(a.token, fx.brownies.id, 2)).status, 201);
    await add(a.token, fx.bolu.id, 1);
    await add(a.token, fx.brownies.id, 1); // menjadi 3
    const res = await add(a.token, fx.kopiA.id, 1);
    const cart = res.body.data;
    assert.equal(cart.umkmCount, 2);
    assert.equal(cart.totalItems, 5);
    const g = cart.groups.find((x) => x.umkm.name === 'Dapur Uni Rani');
    assert.equal(g.items.length, 2);
    assert.equal(g.subtotal, 3 * 45000 + 35000);
    assert.equal(cart.groups.find((x) => x.umkm.name === 'Kopi Minang').subtotal, 65000);
    assert.equal(cart.total, undefined); // tidak ada total gabungan
    assert.equal(g.canOrder, true);
  });

  test('quantity default 1; validasi: 0, negatif, desimal, >99 ditolak', async () => {
    assert.equal((await api().post('/cart/items').set(bearer(a.token)).send({ productId: fx.brownies.id })).body.data.totalItems, 1);
    for (const q of [0, -1, 1.5, 100, 'abc']) {
      assert.equal((await add(a.token, fx.brownies.id, q)).status, 400, `qty ${q}`);
    }
    await add(a.token, fx.brownies.id, 99);
    assert.equal((await add(a.token, fx.brownies.id, 99)).status, 400); // 1+99+99 > 99
  });

  test('produk Out of Stock / nonaktif / tidak ada tidak bisa ditambahkan', async () => {
    const oos = await add(a.token, fx.habis.id, 1);
    assert.equal(oos.status, 409);
    assert.equal(oos.body.error.code, 'PRODUCT_NOT_ORDERABLE');
    await prisma.product.update({ where: { id: fx.kopiA.id }, data: { isActive: false } });
    assert.equal((await add(a.token, fx.kopiA.id, 1)).status, 404);
    assert.equal((await add(a.token, 99999, 1)).status, 404);
  });

  test('ubah jumlah & hapus item', async () => {
    const cart = (await add(a.token, fx.brownies.id, 1)).body.data;
    const id = cart.groups[0].items[0].id;
    const up = await api().patch(`/cart/items/${id}`).set(bearer(a.token)).send({ quantity: 4 });
    assert.equal(up.body.data.groups[0].subtotal, 4 * 45000);
    assert.equal((await api().patch(`/cart/items/${id}`).set(bearer(a.token)).send({ quantity: 0 })).status, 400);
    const del = await api().delete(`/cart/items/${id}`).set(bearer(a.token));
    assert.equal(del.body.data.groups.length, 0);
  });

  test('keranjang orang lain ditolak (tidak bisa ubah/hapus/divalidasi) dan data terpisah', async () => {
    const cart = (await add(a.token, fx.brownies.id, 1)).body.data;
    const id = cart.groups[0].items[0].id;
    assert.equal((await api().patch(`/cart/items/${id}`).set(bearer(b.token)).send({ quantity: 9 })).status, 404);
    assert.equal((await api().delete(`/cart/items/${id}`).set(bearer(b.token))).status, 404);
    assert.equal((await api().get('/cart').set(bearer(b.token))).body.data.groups.length, 0);
    assert.equal((await api().post(`/cart/whatsapp/${fx.rani.id}`).set(bearer(b.token)).send({})).status, 404);
    assert.equal((await prisma.cartItem.findUnique({ where: { id } })).quantity, 1);
  });

  test('status berubah saat di keranjang: item ditandai issue, subtotal tidak menghitungnya', async () => {
    await add(a.token, fx.brownies.id, 1);
    await add(a.token, fx.bolu.id, 1);
    await prisma.product.update({ where: { id: fx.bolu.id }, data: { availabilityStatus: 'OUT_OF_STOCK' } });
    const g = (await api().get('/cart').set(bearer(a.token))).body.data.groups[0];
    assert.equal(g.hasIssues, true);
    assert.equal(g.canOrder, false);
    assert.equal(g.subtotal, 45000);
    assert.equal(g.items.find((i) => i.name === 'Bolu Pisang').issue.code, 'OUT_OF_STOCK');
  });

  test('kosongkan keranjang per UMKM dan keseluruhan', async () => {
    await add(a.token, fx.brownies.id, 1);
    await add(a.token, fx.kopiA.id, 1);
    const r1 = await api().delete(`/cart/umkm/${fx.rani.id}`).set(bearer(a.token));
    assert.equal(r1.body.data.umkmCount, 1);
    const r2 = await api().delete('/cart').set(bearer(a.token));
    assert.equal(r2.body.data.umkmCount, 0);
  });
});

describe('Validasi & WhatsApp Order (F13)', () => {
  let a;
  beforeEach(async () => {
    await resetDb();
    fx = await seedFixture();
    a = await registerCustomer('a@test.id');
    await api().post('/cart/items').set(bearer(a.token)).send({ productId: fx.brownies.id, quantity: 2 });
    await api().post('/cart/items').set(bearer(a.token)).send({ productId: fx.bolu.id, quantity: 1 });
    await api().post('/cart/items').set(bearer(a.token)).send({ productId: fx.kopiA.id, quantity: 1 });
  });
  const wa = (umkmId, body = {}) => api().post(`/cart/whatsapp/${umkmId}`).set(bearer(a.token)).send(body);

  test('sukses: subtotal Rp125.000, pesan benar, link wa.me ke nomor UMKM (bukan admin)', async () => {
    const res = await wa(fx.rani.id, { expectedSubtotal: 125000 });
    assert.equal(res.status, 200);
    const d = res.body.data;
    assert.equal(d.subtotal, 125000);
    assert.equal(d.totalQuantity, 3);
    assert.ok(d.whatsappUrl.startsWith('https://wa.me/6281200000001?text='));
    const text = decodeURIComponent(d.whatsappUrl.split('?text=')[1]);
    assert.equal(text, d.message);
    assert.match(d.message, /1\. Brownies Cokelat — 2 × Rp45\.000 = Rp90\.000/);
    assert.match(d.message, /2\. Bolu Pisang — 1 × Rp35\.000 = Rp35\.000/);
    assert.match(d.message, /Subtotal: Rp125\.000\./);
    assert.equal(d.advisories.length, 1); // Bolu = LIMITED_STOCK
    assert.equal(d.advisories[0].availabilityStatus, 'LIMITED_STOCK');
  });

  test('dua UMKM = dua pesan terpisah, masing-masing ke nomornya', async () => {
    const k = await wa(fx.kopi.id);
    assert.equal(k.body.data.subtotal, 65000);
    assert.ok(k.body.data.whatsappUrl.startsWith('https://wa.me/6281200000002?text='));
    assert.ok(!k.body.data.message.includes('Brownies'));
  });

  test('Out of Stock -> 409 CART_INVALID, TANPA link', async () => {
    await prisma.product.update({ where: { id: fx.bolu.id }, data: { availabilityStatus: 'OUT_OF_STOCK' } });
    const res = await wa(fx.rani.id);
    assert.equal(res.status, 409);
    assert.equal(res.body.error.code, 'CART_INVALID');
    assert.equal(res.body.error.details.issues[0].code, 'OUT_OF_STOCK');
    assert.equal(JSON.stringify(res.body).includes('wa.me'), false);
    // UMKM lain tetap bisa
    assert.equal((await wa(fx.kopi.id)).status, 200);
  });

  test('harga berubah -> 409 PRICE_CHANGED (tanpa link); setelah konfirmasi subtotal baru -> lolos', async () => {
    await prisma.product.update({ where: { id: fx.brownies.id }, data: { price: 50000 } });
    const res = await wa(fx.rani.id, { expectedSubtotal: 125000 });
    assert.equal(res.status, 409);
    assert.equal(res.body.error.code, 'PRICE_CHANGED');
    assert.equal(res.body.error.details.currentSubtotal, 135000);
    assert.equal(JSON.stringify(res.body).includes('wa.me'), false);
    const again = await wa(fx.rani.id, { expectedSubtotal: 135000 });
    assert.equal(again.status, 200);
    assert.equal(again.body.data.subtotal, 135000);
  });

  test('harga dari client tidak dipercaya (field tambahan diabaikan)', async () => {
    const res = await wa(fx.rani.id, { unitPrice: 1, price: 1, subtotal: 1 });
    assert.equal(res.body.data.subtotal, 125000);
  });

  test('produk / UMKM nonaktif diblokir', async () => {
    await prisma.product.update({ where: { id: fx.bolu.id }, data: { isActive: false } });
    assert.equal((await wa(fx.rani.id)).body.error.details.issues[0].code, 'PRODUCT_INACTIVE');
    await prisma.product.update({ where: { id: fx.bolu.id }, data: { isActive: true } });
    await prisma.umkm.update({ where: { id: fx.rani.id }, data: { isActive: false } });
    const res = await wa(fx.rani.id);
    assert.equal(res.status, 409);
    assert.equal(res.body.error.details.issues[0].code, 'UMKM_INACTIVE');
  });

  test('UMKM tanpa item di keranjang -> 404; id tidak valid -> 400; tanpa login -> 401', async () => {
    await api().delete(`/cart/umkm/${fx.kopi.id}`).set(bearer(a.token));
    assert.equal((await wa(fx.kopi.id)).status, 404);
    assert.equal((await api().post('/cart/whatsapp/abc').set(bearer(a.token)).send({})).status, 400);
    assert.equal((await api().post(`/cart/whatsapp/${fx.rani.id}`).send({})).status, 401);
  });

  test('validasi tidak mengubah keranjang/stok (tanpa reservasi atau pengurangan)', async () => {
    await wa(fx.rani.id);
    const cart = (await api().get('/cart').set(bearer(a.token))).body.data;
    assert.equal(cart.totalItems, 4);
    assert.equal((await prisma.product.findUnique({ where: { id: fx.brownies.id } })).availabilityStatus, 'READY_STOCK');
  });
});

describe('Infrastruktur', () => {
  test('/health, 404 route, JSON rusak, CORS', async () => {
    assert.equal((await api().get('/health')).body.data.status, 'ok');
    const nf = await api().get('/tidak-ada');
    assert.equal(nf.status, 404);
    assert.equal(nf.body.error.code, 'ROUTE_NOT_FOUND');
    const bad = await api().post('/auth/login').set('Content-Type', 'application/json').send('{rusak');
    assert.equal(bad.status, 400);
    assert.equal(bad.body.error.code, 'INVALID_JSON');
    const cors = await api().get('/health').set('Origin', 'http://localhost:5173');
    assert.equal(cors.headers['access-control-allow-origin'], 'http://localhost:5173');
    const blocked = await api().get('/health').set('Origin', 'http://evil.example');
    assert.equal(blocked.headers['access-control-allow-origin'], undefined);
  });
});
