const ORDERABLE = new Set(['READY_STOCK', 'LIMITED_STOCK', 'PRE_ORDER']);
const isOrderableStatus = (status) => ORDERABLE.has(status);

const umkmSummary = (u) => ({
  id: u.id,
  name: u.name,
  logoUrl: u.logoUrl,
  district: u.district ? { id: u.district.id, name: u.district.name } : undefined,
  isActive: u.isActive,
});

const umkmDetail = (u) => ({
  id: u.id,
  name: u.name,
  story: u.story,
  logoUrl: u.logoUrl,
  address: u.address,
  district: u.district ? { id: u.district.id, name: u.district.name } : undefined,
  whatsapp: u.whatsapp,
  isActive: u.isActive,
  createdAt: u.createdAt,
  updatedAt: u.updatedAt,
});

const productView = (p) => ({
  id: p.id,
  name: p.name,
  description: p.description,
  imageUrl: p.imageUrl,
  price: p.price,
  availabilityStatus: p.availabilityStatus,
  availabilityUpdatedAt: p.availabilityUpdatedAt,
  isOrderable: isOrderableStatus(p.availabilityStatus) && p.isActive && (p.umkm ? p.umkm.isActive : true),
  isActive: p.isActive,
  category: p.category ? { id: p.category.id, name: p.category.name } : undefined,
  umkm: p.umkm ? umkmSummary(p.umkm) : undefined,
  createdAt: p.createdAt,
  updatedAt: p.updatedAt,
});

const userView = (u) => ({ id: u.id, name: u.name, email: u.email, role: u.role });

module.exports = { isOrderableStatus, umkmSummary, umkmDetail, productView, userView };
