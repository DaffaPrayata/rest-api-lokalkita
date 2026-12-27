// Seed: kecamatan baku Kota Padang, kategori awal, akun admin internal, dan (opsional) data contoh SIMULASI.
require('dotenv').config();
const bcrypt = require('bcryptjs');
const prisma = require('../src/lib/prisma');

const DISTRICTS = [
  'Bungus Teluk Kabung', 'Koto Tangah', 'Kuranji', 'Lubuk Begalung', 'Lubuk Kilangan',
  'Nanggalo', 'Padang Barat', 'Padang Selatan', 'Padang Timur', 'Padang Utara', 'Pauh',
];
const CATEGORIES = ['Makanan', 'Minuman', 'Fashion', 'Kerajinan', 'Oleh-oleh'];

async function seedBase() {
  for (const name of DISTRICTS) {
    await prisma.district.upsert({ where: { name }, update: {}, create: { name } });
  }
  for (const name of CATEGORIES) {
    await prisma.category.upsert({ where: { name }, update: {}, create: { name } });
  }

  const email = (process.env.ADMIN_EMAIL || 'admin@lokalkita.id').toLowerCase();
  const password = process.env.ADMIN_PASSWORD;
  if (!password) throw new Error('ADMIN_PASSWORD belum diisi di .env');
  const passwordHash = await bcrypt.hash(password, 10);
  await prisma.user.upsert({
    where: { email },
    update: { passwordHash, role: 'ADMIN' },
    create: { name: process.env.ADMIN_NAME || 'Admin LokalKita', email, passwordHash, role: 'ADMIN' },
  });
  console.log(`Seed dasar selesai. Admin: ${email}`);
}

// Data contoh bersifat SIMULASI (nama usaha/nomor/harga fiktif) - jangan dipakai sebagai data nyata.
async function seedDemo() {
  if ((await prisma.umkm.count()) > 0) {
    console.log('Data UMKM sudah ada, seed demo dilewati.');
    return;
  }
  const d = Object.fromEntries((await prisma.district.findMany()).map((x) => [x.name, x.id]));
  const c = Object.fromEntries((await prisma.category.findMany()).map((x) => [x.name, x.id]));

  const rani = await prisma.umkm.create({
    data: {
      name: 'Dapur Uni Rani (simulasi)', story: 'Dapur rumahan di Pauh yang membuat kue dan brownies. Data contoh untuk demo.',
      address: 'Jl. Contoh No. 1, Pauh', districtId: d['Pauh'], whatsapp: '6281200000001',
    },
  });
  const kopi = await prisma.umkm.create({
    data: {
      name: 'Kopi Minang (simulasi)', story: 'Kopi lokal Sumatera Barat. Data contoh untuk demo.',
      address: 'Jl. Contoh No. 2, Padang Barat', districtId: d['Padang Barat'], whatsapp: '6281200000002',
    },
  });
  const sanjai = await prisma.umkm.create({
    data: {
      name: 'Sanjai Ibu Nur (simulasi)', story: 'Keripik sanjai khas Bukittinggi. Data contoh untuk demo.',
      address: 'Jl. Contoh No. 3, Padang Timur', districtId: d['Padang Timur'], whatsapp: '6281200000003',
    },
  });

  const now = new Date();
  await prisma.product.createMany({
    data: [
      { umkmId: rani.id, categoryId: c['Makanan'], name: 'Brownies Cokelat', description: 'Brownies cokelat panggang, per kotak (contoh)', price: 45000, availabilityStatus: 'READY_STOCK', availabilityUpdatedAt: now },
      { umkmId: rani.id, categoryId: c['Makanan'], name: 'Bolu Pisang', description: 'Bolu pisang lembut, per kotak (contoh)', price: 35000, availabilityStatus: 'LIMITED_STOCK', availabilityUpdatedAt: now },
      { umkmId: rani.id, categoryId: c['Makanan'], name: 'Kue Ulang Tahun Custom', description: 'Dibuat sesuai pesanan (contoh)', price: 150000, availabilityStatus: 'PRE_ORDER', availabilityUpdatedAt: now },
      { umkmId: kopi.id, categoryId: c['Minuman'], name: 'Kopi Arabika Solok 200g', description: 'Biji kopi sangrai (contoh)', price: 65000, availabilityStatus: 'READY_STOCK', availabilityUpdatedAt: now },
      { umkmId: kopi.id, categoryId: c['Minuman'], name: 'Kopi Robusta 200g', description: 'Biji kopi sangrai (contoh)', price: 50000, availabilityStatus: 'OUT_OF_STOCK', availabilityUpdatedAt: now },
      { umkmId: sanjai.id, categoryId: c['Oleh-oleh'], name: 'Keripik Sanjai Original', description: 'Keripik singkong pedas manis, per bungkus (contoh)', price: 25000, availabilityStatus: 'READY_STOCK', availabilityUpdatedAt: now },
    ],
  });
  console.log('Seed demo (data SIMULASI) selesai.');
}

async function main() {
  await seedBase();
  if (process.env.SEED_DEMO !== 'false') await seedDemo();
}

main()
  .catch((e) => { console.error(e); process.exit(1); })
  .finally(() => prisma.$disconnect());
