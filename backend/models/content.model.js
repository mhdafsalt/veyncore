import mongoose from 'mongoose';

const shippingSenderSchema = new mongoose.Schema(
  {
    name: { type: String, trim: true, default: 'VEYNCORE' },
    phone: { type: String, trim: true, default: '' },
    addressLine: { type: String, trim: true, default: '' },
    cityDistrict: { type: String, trim: true, default: '' },
    state: { type: String, trim: true, default: '' },
    pincode: { type: String, trim: true, default: '' },
  },
  { _id: false }
);

const bannerGalleryItemSchema = new mongoose.Schema(
  {
    image: { type: String, required: true, trim: true },
    order: { type: Number, default: 0 },
    destinationType: {
      type: String,
      enum: ['none', 'selects', 'objects', 'custom'],
      default: 'none',
    },
    destinationPath: { type: String, trim: true, default: '' },
    destinationLabel: { type: String, trim: true, default: '' },
  },
  { _id: false }
);

const bottomBannerSchema = new mongoose.Schema(
  {
    galleryImages: { type: [bannerGalleryItemSchema], default: [] },
    imageDesktop: { type: String, default: '' },
    imageMobile: { type: String, default: '' },
    altText: { type: String, default: '' },
    buttonLink: { type: String, default: '' },
    headingEnabled: { type: Boolean, default: true },
    headingText: { type: String, trim: true, maxlength: 120, default: 'THE VEYN EDIT.' },
    active: { type: Boolean, default: false },
  },
  { _id: false }
);

const promotionalBannerSchema = new mongoose.Schema(
  {
    id: {
      type: String,
      default: () => `promo-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    },
    desktopImage: { type: String, trim: true, default: '' },
    mobileImage: { type: String, trim: true, default: '' },
    heading: { type: String, trim: true, maxlength: 140, default: '' },
    description: { type: String, trim: true, maxlength: 400, default: '' },
    buttonText: { type: String, trim: true, maxlength: 60, default: '' },
    buttonLink: { type: String, trim: true, maxlength: 500, default: '' },
    desktopPosition: { type: String, trim: true, default: 'center center' },
    mobilePosition: { type: String, trim: true, default: 'center center' },
    isActive: { type: Boolean, default: true },
    displayOrder: { type: Number, default: 0 },
  },
  { _id: false }
);

const contentSchema = new mongoose.Schema(
  {
    key: {
      type: String,
      required: true,
      unique: true,
      default: 'main_site_content',
    },
    announcements: [
      {
        id: { type: String, default: () => `ann-${Date.now()}-${Math.random().toString(36).substr(2, 4)}` },
        text: { type: String, required: true },
        active: { type: Boolean, default: true },
        sortOrder: { type: Number, default: 0 },
      },
    ],
    subcategories: [
      {
        id: { type: String, default: () => `sub-${Date.now()}-${Math.random().toString(36).substr(2, 4)}` },
        mainCategory: {
          type: String,
          enum: ['VEYN-SELECTS', 'VEYN-OBJECTS'],
          default: 'VEYN-SELECTS',
        },
        label: { type: String, required: true },
        href: { type: String, required: true },
        image: { type: String, default: '' },
        isGlow: { type: Boolean, default: false },
        sortOrder: { type: Number, default: 0 },
        active: { type: Boolean, default: true },
      },
    ],
    heroSlides: [
      {
        id: { type: String, default: () => `slide-${Date.now()}-${Math.random().toString(36).substr(2, 4)}` },
        targetSection: {
          type: String,
          enum: ['VEYN-SELECTS', 'VEYN-OBJECTS'],
          default: 'VEYN-SELECTS',
        },
        title: { type: String, default: '' },
        subtitle: { type: String, default: '' },
        tag: { type: String, default: '' },
        desktopImage: { type: String, default: '' },
        mobileImage: { type: String, default: '' },
        image: { type: String, default: '' },
        href: { type: String, default: '/collections/all-drops' },
        description: { type: String, default: '' },
        sortOrder: { type: Number, default: 0 },
        active: { type: Boolean, default: true },
      },
    ],
    swipeCategories: [
      {
        id: { type: String, default: () => `swp-${Date.now()}-${Math.random().toString(36).substr(2, 4)}` },
        targetSection: {
          type: String,
          enum: ['VEYN-SELECTS', 'VEYN-OBJECTS'],
          default: 'VEYN-SELECTS',
        },
        key: { type: String, required: true }, // e.g. 'baggy', 'bootcut', 'wide', 'straight', 'bags', 'chains'
        label: { type: String, required: true },
        image: { type: String, default: '' },
        collectionPath: { type: String, default: '/collections/all-drops' },
        sortOrder: { type: Number, default: 0 },
        active: { type: Boolean, default: true },
      },
    ],
    bottomBanner: {
      type: bottomBannerSchema,
      default: () => ({
        galleryImages: [],
        imageDesktop: '',
        imageMobile: '',
        altText: '',
        buttonLink: '',
        headingEnabled: true,
        headingText: 'THE VEYN EDIT.',
        active: false,
      }),
    },
    bottomBannerObjects: {
      type: bottomBannerSchema,
      default: () => ({
        galleryImages: [],
        imageDesktop: '',
        imageMobile: '',
        altText: '',
        buttonLink: '',
        headingEnabled: true,
        headingText: 'THE VEYN EDIT.',
        active: false,
      }),
    },
    promotionalBanners: {
      type: [promotionalBannerSchema],
      default: [],
    },
    shippingSender: {
      type: shippingSenderSchema,
      select: false,
      default: () => ({
        name: 'VEYNCORE',
        phone: '',
        addressLine: '',
        cityDistrict: '',
        state: '',
        pincode: '',
      }),
    },
  },
  {
    timestamps: true,
  }
);

const SiteContent =
  mongoose.models.SiteContent || mongoose.model('SiteContent', contentSchema);

export default SiteContent;
