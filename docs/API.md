# Kontrak API LokalKita (v1.0)

Base URL lokal: `http://localhost:3000` · Semua request/response **JSON** · Tanpa prefix versi.

## Konvensi
**Auth:** header `Authorization: Bearer <token>` (token dari `/auth/login` atau `/auth/register`).

**Respons sukses**
```json
{ "success": true, "data": { }, "meta": { "page": 1, "limit": 20, "total": 5, "totalPages": 1 } }
```
`meta` hanya ada pada endpoint berdaftar (paginasi).

**Respons error**
```json
{ "success": false, "error": { "code": "VALIDATION_ERROR", "message": "…", "details": [ { "field": "email", "message": "…" } ] } }
```

| HTTP | `error.code` | Arti |
|---|---|---|
| 400 | `VALIDATION_ERROR` / `INVALID_JSON` / `BAD_REQUEST` | Input tidak valid |
| 401 | `TOKEN_MISSING` / `TOKEN_INVALID` / `SESSION_EXPIRED` / `INVALID_CREDENTIALS` | Belum login / token salah / kedaluwarsa → arahkan ke login |
| 403 | `FORBIDDEN` | Role tidak berhak (mis. customer ke `/admin/*`) |
| 404 | `NOT_FOUND` / `ROUTE_NOT_FOUND` | Tidak ditemukan (juga untuk item keranjang milik orang lain) |
| 409 | `EMAIL_TAKEN` · `PRODUCT_NOT_ORDERABLE` · `CART_INVALID` · `PRICE_CHANGED` · `CONFLICT` | Konflik aturan bisnis |
| 429 | `TOO_MANY_REQUESTS` | Terlalu banyak percobaan login/register |
| 500 | `INTERNAL_ERROR` | Kesalahan server |

**Enum**
- `role`: `CUSTOMER` · `ADMIN`
- `availabilityStatus`: `READY_STOCK` · `LIMITED_STOCK` · `PRE_ORDER` (bisa dipesan) · `OUT_OF_STOCK` (tidak bisa)

Status adalah informasi dari laporan terakhir UMKM, **bukan jumlah stok**. Tampilkan `availabilityUpdatedAt`.

Harga: integer Rupiah (45000 = Rp45.000).

---
## Auth
### POST /auth/register  (publik)
Body: `{ "name": "Budi", "email": "budi@mail.id", "password": "min 8 karakter" }`
→ `201` `{ token, user: { id, name, email, role: "CUSTOMER" } }`. Error: `409 EMAIL_TAKEN`.

### POST /auth/login  (publik)
Body: `{ "email", "password" }` → `200` `{ token, user }`. Error: `401 INVALID_CREDENTIALS`.
Admin memakai endpoint yang sama (akun dibuat lewat seed).

### GET /auth/me  → `{ user }`
### POST /auth/logout  → `{ message }`
JWT stateless: **client menghapus token** setelah memanggil endpoint ini.

---
## Katalog (login wajib bila `PUBLIC_CATALOG=false`)
### GET /products
Pencarian + filter + paginasi.

| Query | Keterangan |
|---|---|
| `search` | Nama produk **atau** nama UMKM (tidak sensitif huruf) |
| `district` (alias `region`) | Id **atau** nama kecamatan, mis. `Pauh` |
| `category` | Id **atau** nama kategori, mis. `Makanan` |
| `availability` | Salah satu enum status |
| `sort` | `newest` (default) · `price_asc` · `price_desc` · `name` |
| `page`, `limit` | default 1 dan 20 (maks 100) |

Contoh: `GET /products?district=Pauh&category=Makanan&search=brownies`

Hanya produk aktif dari UMKM aktif yang tampil. Produk `OUT_OF_STOCK` **tetap tampil** dengan `isOrderable:false`.

Item:
```json
{ "id": 1, "name": "Brownies Cokelat", "description": "…", "imageUrl": null, "price": 45000,
  "availabilityStatus": "READY_STOCK", "availabilityUpdatedAt": "2026-12-20T08:00:00.000Z",
  "isOrderable": true, "isActive": true,
  "category": { "id": 1, "name": "Makanan" },
  "umkm": { "id": 1, "name": "Dapur Uni Rani", "logoUrl": null, "district": { "id": 11, "name": "Pauh" }, "isActive": true } }
```
Hasil kosong → `data: []`, `meta.total: 0` (tampilkan empty state).

### GET /products/:id → satu produk (format sama). `404` bila tidak ada / nonaktif.
### GET /categories → `[ { id, name } ]`
### GET /districts → `[ { id, name } ]` (isi dropdown kecamatan)
### GET /umkm?search=&district=&page=&limit= → daftar ringkas UMKM aktif
### GET /umkm/:id → profil UMKM
`{ id, name, story, logoUrl, address, district, whatsapp, isActive, products: [ …format produk… ] }`

---
## Keranjang (role CUSTOMER; hanya milik sendiri)
Bentuk respons keranjang (dipakai semua endpoint di bawah):
```json
{ "groups": [ {
    "umkm": { "id": 1, "name": "Dapur Uni Rani", "logoUrl": null, "district": {…}, "isActive": true },
    "items": [ { "id": 10, "productId": 1, "name": "Brownies Cokelat", "imageUrl": null,
                 "unitPrice": 45000, "quantity": 2, "lineTotal": 90000,
                 "availabilityStatus": "READY_STOCK", "availabilityUpdatedAt": "…",
                 "isOrderable": true, "issue": null } ],
    "subtotal": 125000, "hasIssues": false, "canOrder": true } ],
  "totalItems": 3, "umkmCount": 1 }
```
- Dikelompokkan per UMKM, **subtotal per UMKM** (tidak ada total gabungan).
- `issue` bila item bermasalah: `{ code: "OUT_OF_STOCK" | "PRODUCT_INACTIVE" | "UMKM_INACTIVE", message }`. Subtotal hanya menghitung item yang dapat dipesan. Tombol WhatsApp aktif bila `canOrder: true`.
- `items[].id` = id item keranjang untuk PATCH/DELETE.

| Endpoint | Body | Hasil |
|---|---|---|
| `GET /cart` | – | Keranjang |
| `POST /cart/items` | `{ productId, quantity? }` (default 1, 1–99) | `201` keranjang. Produk sama → jumlah digabung. `409 PRODUCT_NOT_ORDERABLE` bila Out of Stock |
| `PATCH /cart/items/:id` | `{ quantity }` | Keranjang |
| `DELETE /cart/items/:id` | – | Keranjang |
| `DELETE /cart/umkm/:id` | – | Kosongkan item satu UMKM (mis. setelah pesan terkirim) |
| `DELETE /cart` | – | Kosongkan semua |

---
## WhatsApp Order (F13)
### POST /cart/whatsapp/:umkmId
Validasi ulang keranjang **satu UMKM** di server (status, aktif, harga terbaru, jumlah, subtotal). Body opsional: `{ "expectedSubtotal": 125000 }` = subtotal yang terakhir dilihat customer, untuk mendeteksi harga berubah.

**200** (valid → boleh redirect):
```json
{ "umkm": { "id": 1, "name": "Dapur Uni Rani", "whatsapp": "6281200000001" },
  "items": [ { "productId": 1, "name": "Brownies Cokelat", "quantity": 2, "unitPrice": 45000, "lineTotal": 90000, "availabilityStatus": "READY_STOCK", "availabilityUpdatedAt": "…" } ],
  "subtotal": 125000, "totalQuantity": 3,
  "advisories": [ { "productId": 2, "name": "Bolu Pisang", "availabilityStatus": "LIMITED_STOCK", "message": "Ketersediaan terbatas, konfirmasi jumlah ke penjual." } ],
  "message": "Halo Kak, saya menemukan produk Kakak melalui LokalKita dan ingin memesan:\n1. …",
  "whatsappUrl": "https://wa.me/6281200000001?text=Halo%20Kak…",
  "validatedAt": "2026-12-20T11:00:00.000Z" }
```
FE/Mobile **membuka `whatsappUrl`** (Click to Chat). Customer sendiri yang menekan Kirim; sistem tidak tahu apakah pesan terkirim.

**409 — JANGAN redirect** (respons tidak berisi link):
- `CART_INVALID` → `details.issues: [ { cartItemId, productId, name, code, message } ]`. Minta customer menyesuaikan keranjang.
- `PRICE_CHANGED` → `details: { expectedSubtotal, currentSubtotal, items }`. Tampilkan subtotal baru; bila customer setuju, panggil ulang dengan `expectedSubtotal = currentSubtotal`.

**404** bila tidak ada item UMKM itu di keranjang. Gagal jaringan → tampilkan error + coba lagi.

Harga yang dikirim client **diabaikan**; server selalu memakai harga di database.

---
## Admin (wajib role ADMIN, dicek di server)
Customer → `403`. Tanpa token → `401`.

### UMKM
| Endpoint | Keterangan |
|---|---|
| `GET /admin/umkm?search=&districtId=&isActive=&page=&limit=` | Termasuk yang nonaktif |
| `GET /admin/umkm/:id` | |
| `POST /admin/umkm` | `{ name, story?, logoUrl?, address, districtId, whatsapp, isActive? }` → `201` |
| `PATCH /admin/umkm/:id` | Field parsial, termasuk `isActive` |
| `DELETE /admin/umkm/:id` | **Menonaktifkan** (soft), bukan menghapus |

`whatsapp` diterima dalam format `0812-3456-7890` / `+62 812…` dan disimpan sebagai `6281234567890`.

### Produk
| Endpoint | Keterangan |
|---|---|
| `GET /admin/products?search=&umkmId=&categoryId=&availability=&isActive=&page=&limit=` | |
| `GET /admin/products/:id` | |
| `POST /admin/products` | `{ umkmId, categoryId, name, description?, imageUrl?, price, availabilityStatus?, isActive? }` → `201` |
| `PATCH /admin/products/:id` | Parsial. Bila `availabilityStatus` dikirim, `availabilityUpdatedAt` diperbarui otomatis |
| `DELETE /admin/products/:id` | Menonaktifkan |

### Kategori (opsional)
`POST /admin/categories` `{ name }` · `PATCH /admin/categories/:id` `{ name }`

---
## Skenario gagal yang sudah diuji
Customer ke route admin → 403 · Keranjang orang lain → 404 · Data admin tidak valid → 400 · Out of Stock diblokir (409) · Harga berubah → 409 `PRICE_CHANGED` · Pencarian kosong → `data: []` · Token kedaluwarsa → 401 `SESSION_EXPIRED`.
