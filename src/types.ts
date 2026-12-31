import type { FooterConfig } from '../shared/footerConfig';

export interface ServiceItem {
  icon: string;
  title: string;
  text: string;
}

export interface SupportPhone {
  label: string;
  number: string;
  note: string;
}

export interface PaymentMethod {
  key: string;
  label: string;
  hint: string;
  details: string;
  proof: boolean;
  enabled: boolean;
  logo?: string;
  paymentUrl?: string;
  checkoutUrl?: string;
  returnUrl?: string;
  passOrderParams?: boolean;
  order?: number;
}

export interface DeliveryMethod {
  key: string;
  label: string;
  fee: number;
  days: string;
  enabled: boolean;
}

export interface StoreSettings {
  storeName: string;
  tagline: string;
  logo: string;
  announce: string;
  currency: string;
  deliveryFee: number;
  freeFrom: number;
  heroBadge: string;
  heroTitle: string;
  heroAccent: string;
  heroText: string;
  heroImage: string;
  heroCta: string;
  heroCta2: string;
  catsTitle: string;
  catsSubtitle: string;
  bestTitle: string;
  bestSubtitle: string;
  allTitle: string;
  allSubtitle: string;
  servicesTitle: string;
  servicesSubtitle: string;
  services: ServiceItem[];
  supportTitle: string;
  supportSubtitle: string;
  supportNote: string;
  supportPhones: SupportPhone[];
  footerNote: string;
  phone: string;
  whatsapp: string;
  whatsappButton: boolean;
  whatsappMessage: string;
  facebookUrl: string;
  facebookButton: boolean;
  paymentMethods: PaymentMethod[];
  deliveryMethods: DeliveryMethod[];
  androidPackageName?: string;
  androidSha256?: string;
  promoPopupEnabled?: boolean;
  promoPopupTitle?: string;
  promoPopupSubtitle?: string;
  promoPopupBadge?: string;
  promoPopupMediaType?: 'image' | 'video';
  promoPopupMediaUrl?: string;
  promoPopupCtaLabel?: string;
  promoPopupCtaLink?: string;
  promoOffers?: PromoOfferSlide[];
  newYearOffer?: NewYearOfferConfig;
  footerConfig?: FooterConfig;
  updatedAt?: string;
}

export interface NewYearOfferSections {
  hero: boolean;
  offers: boolean;
  bestSellers: boolean;
  categories: boolean;
}

export interface NewYearOfferConfig {
  enabled: boolean;
  badgeText: string;
  title: string;
  subtitle: string;
  primaryColor: string;
  accentColor: string;
  bgColor: string;
  bannerImage: string;
  heroCtaLabel: string;
  heroCtaLink: string;
  enterStoreLabel: string;
  enterStoreLink: string;
  offersSectionTitle: string;
  offersSectionSubtitle: string;
  bestSellersTitle: string;
  bestSellersSubtitle: string;
  categoriesTitle: string;
  categoriesSubtitle: string;
  featuredProductIds: string[];
  sections: NewYearOfferSections;
  startDate: string;
  endDate: string;
  updatedAt?: string;
}

export interface TrashedProduct {
  product: Product;
  deletedAt: string;
  deletedBy?: string;
}

export interface PromoOfferSlide {
  id: string;
  enabled: boolean;
  badge: string;
  title: string;
  subtitle: string;
  mediaType: 'image' | 'video';
  mediaUrl: string;
  ctaLabel: string;
  ctaLink: string;
}

export interface Category {
  id: string;
  key: string;
  label: string;
  blurb: string;
  icon: string;
  iconImage: string;
  order: number;
  parent: string;
}

export interface Product {
  id: string;
  sku: string;
  name: string;
  category: string;
  price: number;
  oldPrice: number | null;
  badge: string;
  rating: number;
  ownerRating?: number;
  reviewCount?: number;
  desc: string;
  features: string[];
  image: string;
  images: string[];
  credit: string;
  sortOrder?: number;
  outOfStock?: boolean;
  createdAt: string;
}

export interface CartItem {
  sku: string;
  name: string;
  price: number;
  image: string;
  qty: number;
}

export type OrderStatus =
  | 'pending'
  | 'new'
  | 'pending_deposit'
  | 'paid'
  | 'preparing'
  | 'shipped'
  | 'done'
  | 'incomplete'
  | 'cancelled';

export interface OrderCustomer {
  name: string;
  phone: string;
  city: string;
  address: string;
  notes: string;
}

export interface Order {
  id: string;
  orderNo: string;
  customerUid?: string;
  items: CartItem[];
  itemsCount: number;
  subtotal: number;
  delivery: number;
  total: number;
  deliveryKey: string;
  deliveryLabel: string;
  deliveryDays: string;
  customer: OrderCustomer;
  payment: string;
  paymentLabel: string;
  paymentRef: string;
  paymentProof: string;
  paymentVerified: boolean;
  status: OrderStatus;
  placedAt: string;
  updatedAt?: string;
}

export interface OrderTrackingInfo {
  orderNo: string;
  status: OrderStatus;
  itemsCount: number;
  subtotal: number;
  delivery: number;
  total: number;
  deliveryLabel: string;
  deliveryDays: string;
  paymentLabel: string;
  paymentVerified: boolean;
  itemsSummary: Array<{ name: string; qty: number; price: number }>;
  placedAt: string;
  updatedAt: string;
}

export interface CustomerProfile {
  uid?: string;
  email?: string;
  name: string;
  phone: string;
  city: string;
  address: string;
  favorites?: string[];
}

export interface ManagerRecord {
  uid?: string;
  username?: string;
  email: string;
  name: string;
  role: 'manager';
  active: boolean;
  via?: 'credentials';
  addedByUid?: string;
  createdAt: string;
}

export interface AdminUserRecord {
  uid: string;
  username: string;
  email: string;
  name?: string;
  role: 'owner' | 'manager';
  active: boolean;
  addedByUid?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface StoreBackupMeta {
  id: string;
  label: string;
  trigger: 'auto' | 'manual';
  productsCount: number;
  categoriesCount: number;
  chunkCount: number;
  totalBytes: number;
  createdAt: string;
  createdByUid?: string;
}

export interface AppwriteBackupMeta {
  fileId: string;
  name: string;
  sizeBytes: number;
  createdAt: string;
  trigger: 'auto' | 'manual' | 'pre-restore';
  encrypted: boolean;
  algorithm: string;
  checksumSha256: string;
  productsCount: number;
  categoriesCount: number;
  ordersCount: number;
}

export interface AppwriteBackupStatus {
  appwriteConfigured: boolean;
  encryptionConfigured: boolean;
  bucketId: string;
  intervalHours: number;
  maxRetained: number;
  nativePlanNote: string;
  lastBackupAt: string | null;
  lastAutoBackupAt: string | null;
  lastBackupFileId: string | null;
  lastError: string | null;
}

export interface AppwriteRestoreResult {
  ok: boolean;
  productsRestored: number;
  categoriesRestored: number;
  ordersRestored: number;
  preRestoreBackupId?: string | null;
}
