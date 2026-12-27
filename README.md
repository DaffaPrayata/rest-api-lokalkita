# LokalKita Backend

REST API untuk **LokalKita** (Capstone Metro Institute Season 2 — Kelompok 8): katalog produk UMKM Kota Padang dengan pemesanan lewat WhatsApp. Mengacu pada dokumen *Simplified MVP V1.0* (revisi 7 Desember 2026).

Satu API + satu database dipakai bersama oleh **Web Customer**, **Web Admin**, dan **Mobile Customer**.

## Stack
Node.js (>= 18) · Express 4 · PostgreSQL · Prisma 6 (driver adapter `pg`) · JWT + bcryptjs · Zod · Postman

## Menjalankan di lokal
```bash
npm install
cp .env.example .env          # lalu isi DATABASE_URL, JWT_SECRET, ADMIN_PASSWORD
npm run db:deploy             # menerapkan migrasi (membuat tabel)
npm run db:seed               # kecamatan, kategori, akun admin, data contoh SIMULASI
npm run dev                   # http://localhost:3000
```
Cek: `GET http://localhost:3000/health`

Akun admin berasal dari `ADMIN_EMAIL` / `ADMIN_PASSWORD` di `.env` (dibuat lewat seed; **tidak ada registrasi admin publik**). Set `SEED_DEMO=false` bila tidak ingin data contoh.

## Skrip
| Perintah | Fungsi |
|---|---|
| `npm run dev` | Server dengan auto-reload |
| `npm start` | Server produksi |
| `npm run db:deploy` | Terapkan migrasi yang ada (produksi / pertama kali) |
| `npm run db:migrate` | Buat migrasi baru saat skema berubah (dev) |
| `npm run db:seed` | Isi data awal (aman dijalankan ulang) |
| `npm test` | Tes otomatis (butuh database test, lihat bawah) |

## Menjalankan tes
Tes memakai database sungguhan dan **mengosongkan semua tabel**, jadi pakai database terpisah:
```bash
createdb lokalkita_test
# .env berisi DATABASE_URL yang menunjuk ke lokalkita_test, NODE_ENV tidak perlu diubah
npm run db:deploy && npm test
```

## Struktur
```
prisma/            schema.prisma, migrations/, seed.js
src/
  app.js server.js
  config/env.js
  lib/prisma.js
  middleware/      auth (JWT + role), validate (Zod), errorHandler
  modules/         auth · catalog (products, categories, districts) · umkm · cart (+ whatsapp) · admin
  utils/           response, errors, phone, serializers, schemas
tests/             40 tes (auth, RBAC, katalog, admin, keranjang, validasi WhatsApp)
docs/API.md        kontrak API untuk FE & Mobile
docs/LokalKita.postman_collection.json
```

## Keputusan desain (sesuai dokumen; ubah bila tim memutuskan lain)
| Topik | Keputusan di kode | Catatan |
|---|---|---|
| Database / ORM | PostgreSQL + Prisma | Saran mentor |
| Role | `CUSTOMER`, `ADMIN` | "Super Admin" hanya label UI |
| Keranjang | Disimpan di server, 1 user = 1 cart (`carts.user_id` unik) | Jika diputuskan lokal, kontrak validasi berubah |
| Katalog | Wajib login | Set `PUBLIC_CATALOG=true` untuk membukanya tanpa login |
| Foto/logo | URL (`imageUrl`, `logoUrl`) | Upload file belum ada |
| Logout | JWT stateless; client menghapus token | Endpoint `/auth/logout` hanya konfirmasi |
| Kecamatan | Tabel `districts` (seed 11 kecamatan Kota Padang) | Usulan tim, perlu disepakati |
| "Hapus" data | Nonaktifkan (`isActive=false`) | Tidak ada hard delete |
| Template pesan WA | Satu fungsi: `src/modules/cart/whatsapp.service.js` | Dua dokumen punya format berbeda; ubah di satu tempat |
| Harga | Integer Rupiah; selalu dihitung dari server | Harga dari client tidak dipercaya |

## Batasan MVP (sengaja tidak ada)
Checkout/pesanan/riwayat, payment, stok aktual & reservasi, GPS/peta, dashboard seller, WhatsApp Business API. Sistem berhenti di pembukaan WhatsApp; itu bukan bukti transaksi berhasil.

## Deploy (usulan: Railway / Render)
1. Buat PostgreSQL di Railway/Render, salin connection string ke `DATABASE_URL`.
2. Set env: `NODE_ENV=production`, `JWT_SECRET` (>= 32 karakter acak), `CORS_ORIGINS` (URL web FE di Vercel), `ADMIN_*`, `PUBLIC_CATALOG`, `SEED_DEMO`.
3. Build command: `npm install && npx prisma generate`. Start command: `npm run db:deploy && npm start`.
4. Sekali setelah deploy pertama: jalankan `npm run db:seed` (shell Railway/Render).
5. Berikan base URL HTTPS ke FE & Mobile.

> Aplikasi Mobile (APK) tidak terkena CORS; CORS hanya untuk web.

## Koordinasi repo GitHub (untuk FE & Mobile)
- Repo terpisah disarankan: `lokalkita-backend`, `lokalkita-web`, `lokalkita-mobile`.
- Branch: `main` (stabil/deploy) · `develop` (integrasi) · `feature/<nama>` → Pull Request ke `develop`.
- **Jangan commit `.env`** (sudah di `.gitignore`). Bagikan nilai rahasia lewat kanal pribadi.
- Kontrak API ada di `docs/API.md` dan koleksi Postman. Perubahan kontrak diumumkan ke tim sebelum merge.

## Catatan teknis
- `schema.prisma` memakai `engineType = "client"` + `@prisma/adapter-pg` (tanpa mesin biner Rust; mudah di Railway/Windows).
- Migrasi awal `20261220000000_init` ditulis manual dan diuji pada PostgreSQL 16. Jika `npm run db:migrate` menunjukkan *drift*, hapus folder `prisma/migrations` lalu jalankan `npx prisma migrate dev --name init` pada database kosong.
- Constraint tambahan di migrasi: `cart_items.quantity > 0` (CHECK).
