'use client';

import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/context/AuthContext';
import { API_BASE_URL } from '@/lib/constants';

// Modular Subcomponents
import AdminTopBar from './AdminTopBar/AdminTopBar';
import AdminSidebar from './AdminSidebar/AdminSidebar';
import AdminOverview from './AdminOverview/AdminOverview';
import AdminProducts from './AdminProducts/AdminProducts';
import ProductModal from './AdminProducts/ProductModal';
import AdminSubcategories from './AdminSubcategories/AdminSubcategories';
import AdminHeroSlides from './AdminHeroSlides/AdminHeroSlides';
import AdminPromotionalBanners from './AdminPromotionalBanners/AdminPromotionalBanners';
import AdminAnnouncements from './AdminAnnouncements/AdminAnnouncements';
import AdminBottomBanner from './AdminBottomBanner/AdminBottomBanner';
import AdminUsers from './AdminUsers/AdminUsers';
import AdminSubscribers from './AdminSubscribers/AdminSubscribers';
import AdminWhatsAppOrders from './AdminWhatsAppOrders/AdminWhatsAppOrders';
import AdminLaunchSale from './AdminLaunchSale/AdminLaunchSale';
import AdminCoupons from './AdminCoupons/AdminCoupons';
import ItemModal from './AdminCommon/ItemModal';
import DeleteConfirmModal from './AdminCommon/DeleteConfirmModal';
import AdminToast from './AdminCommon/AdminToast';
import { invalidateCachedProduct } from '@/lib/productCache';
import { invalidateProductsCache } from '@/lib/productsApi';
import { invalidateSubcategoriesCache } from '../SubCategories/SubCategories';
import { invalidateLaunchSalesCache } from '../LaunchSale/LaunchSale';
import {
  invalidateBottomBannerCache,
  seedBottomBannerCache,
  invalidatePromotionalBannersCache,
  seedPromotionalBannersCache,
} from '@/lib/siteContentCache';
import { revalidateSiteContentCache } from '@/app/actions/revalidateContent';
import {
  broadcastFloatingOfferUpdated,
} from '../FloatingOffer/FloatingOfferWidget';
import { getProductMediaType } from '@/lib/imageUtils';
import {
  computeInventorySummary,
  normalizeSizeList,
  parseCommaSeparatedSizes,
  normalizeColorName,
  normalizeHexColor,
  normalizeSku,
  generateStableVariantId,
  generateVariantSku,
  deriveProductImagesFromColors,
  getColorVariantMedia,
} from '@/lib/inventoryUtils';
import {
  isShadesProduct,
  normalizeOptionalAccessories,
} from '@/lib/shadesAccessories';
import { revalidateProductCache } from '@/app/actions/revalidateProduct';
import {
  istDateTimeToUtcIso,
  utcToIstDateTimeInputs,
  isFutureIstDateTime,
} from '@/lib/istDateUtils';

import './AdminDashboard.css';

export default function AdminDashboard() {
  const router = useRouter();
  const { user, token, isAuthenticated, isLoading, logout, openAuthModal } = useAuth();

  // Active Tab: 'overview' | 'products' | 'media' | 'subcategories' | 'hero' | 'announcements' | 'swipeCategories' | 'bottomBanner' | 'objectsBanner' | 'users'
  const [activeTab, setActiveTab] = useState('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Overview metrics
  const [metrics, setMetrics] = useState({
    totalUsers: 0,
    vipUsers: 0,
    adminCount: 0,
    totalProducts: 0,
    selectsCount: 0,
    objectsCount: 0,
    whatsappClicks: 0,
    recentWhatsAppClicks: [],
    recentUsers: [],
  });

  // Dynamic Data Lists
  const [products, setProducts] = useState([]);
  const [siteContent, setSiteContent] = useState(null);
  const [usersList, setUsersList] = useState([]);
  const [mediaFiles, setMediaFiles] = useState([]);
  const [launchSales, setLaunchSales] = useState([]);
  const [coupons, setCoupons] = useState([]);

  // Loading States
  const [loadingOverview, setLoadingOverview] = useState(true);
  const [loadingProducts, setLoadingProducts] = useState(false);
  const [loadingContent, setLoadingContent] = useState(false);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [loadingMedia, setLoadingMedia] = useState(false);
  const [loadingLaunchSales, setLoadingLaunchSales] = useState(false);
  const [loadingCoupons, setLoadingCoupons] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [savingSubcategorySection, setSavingSubcategorySection] = useState(null);
  const [toast, setToast] = useState(null);

  // Product Modal State
  const [isProductModalOpen, setIsProductModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState(null);
  const [productSubmitError, setProductSubmitError] = useState('');
  const [productFormData, setProductFormData] = useState({
    title: '',
    handle: '',
    category: 'VEYN-SELECTS',
    subCategory: '',
    fit: '',
    price: '',
    comparePrice: '',
    badge: 'NEW',
    images: [],
    thumbnail: '',
    productGif: '',
    productMediaType: '',
    productMedia: [],
    availableSizes: '28, 30, 32, 34, 36',
    description: '',
    swipeCategory: '',
    featured: false,
    newArrival: false,
    stock: 50,
    inStock: true,
    publishStatus: 'published',
    scheduledDate: '',
    scheduledTime: '',
    measurements: null,
    sizeChartImage: '',
  });

  // Item Modal State (for Subcategories, Hero Slides, Announcements, Swipe Categories)
  const [isItemModalOpen, setIsItemModalOpen] = useState(false);
  const [itemModalConfig, setItemModalConfig] = useState({
    type: '',
    isEdit: false,
    index: -1,
    title: '',
  });
  const [itemFormData, setItemFormData] = useState({});

  // Delete Confirmation Modal State
  const [deleteModalConfig, setDeleteModalConfig] = useState({
    isOpen: false,
    type: '', // 'product' | 'contentItem' | 'media'
    id: null,
    index: -1,
    title: '',
    sectionKey: '',
  });

  // Trigger Toast Notification
  const showToast = useCallback((message, type = 'success') => {
    setToast({ message, type });
    setTimeout(() => {
      setToast(null);
    }, 3800);
  }, []);

  // Auth Header Helper
  const getAuthHeaders = useCallback(() => {
    const storedToken =
      token || (typeof window !== 'undefined' ? localStorage.getItem('veyncore_token') : '');
    return {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${storedToken}`,
    };
  }, [token]);

  const unsavedMediaUrlsRef = useRef(new Set());

  const cleanupOrphanedSessionUrls = useCallback(
    async (urlsList = []) => {
      const cleaned = [
        ...new Set(
          (Array.isArray(urlsList) ? urlsList : [])
            .map((u) => (typeof u === 'string' ? u.trim() : ''))
            .filter(Boolean)
        ),
      ];
      if (cleaned.length === 0) return;
      try {
        await fetch(`${API_BASE_URL}/api/upload/cleanup-orphans`, {
          method: 'POST',
          headers: getAuthHeaders(),
          body: JSON.stringify({ urls: cleaned }),
        });
      } catch {}
    },
    [getAuthHeaders]
  );

  const handleTrackSessionUpload = useCallback((url) => {
    const clean = typeof url === 'string' ? url.trim() : '';
    if (clean) unsavedMediaUrlsRef.current.add(clean);
  }, []);

  const handleRemoveSessionUpload = useCallback(
    (url) => {
      const clean = typeof url === 'string' ? url.trim() : '';
      if (!clean) return;
      if (unsavedMediaUrlsRef.current.has(clean)) {
        unsavedMediaUrlsRef.current.delete(clean);
        cleanupOrphanedSessionUrls([clean]);
      }
    },
    [cleanupOrphanedSessionUrls]
  );

  const handleCloseProductModal = useCallback(() => {
    const orphaned = Array.from(unsavedMediaUrlsRef.current);
    unsavedMediaUrlsRef.current.clear();
    if (orphaned.length > 0) {
      cleanupOrphanedSessionUrls(orphaned);
    }
    setIsProductModalOpen(false);
    setEditingProduct(null);
    setProductSubmitError('');
  }, [cleanupOrphanedSessionUrls]);

  // Fetch Overview Metrics
  const fetchOverview = useCallback(async () => {
    try {
      setLoadingOverview(true);
      const res = await fetch(`${API_BASE_URL}/api/admin/overview`, {
        headers: getAuthHeaders(),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setMetrics(data.data);
      }
    } catch (err) {
      console.error('Failed to fetch admin overview:', err);
    } finally {
      setLoadingOverview(false);
    }
  }, [getAuthHeaders]);

  // Fetch Products (Admin list includes Published, Scheduled, and Draft products)
  const fetchProducts = useCallback(async () => {
    try {
      setLoadingProducts(true);
      const res = await fetch(`${API_BASE_URL}/api/products/admin/list?limit=250`, {
        cache: 'no-store',
        headers: getAuthHeaders(),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setProducts(data.data);
      }
    } catch (err) {
      console.error('Failed to fetch products:', err);
    } finally {
      setLoadingProducts(false);
    }
  }, [getAuthHeaders]);

  // Fetch Site Content
  const fetchContent = useCallback(async ({ silent = false } = {}) => {
    try {
      if (!silent) {
        setLoadingContent(true);
      }
      const res = await fetch(`${API_BASE_URL}/api/content?t=${Date.now()}`, {
        cache: 'no-store',
        headers: getAuthHeaders(),
      });
      const data = await res.json();
      if (res.ok && data.success && data.data) {
        setSiteContent(data.data);
      } else if (!res.ok) {
        // Fallback to same-origin relative endpoint if cross-origin proxy had issues
        try {
          const fallbackRes = await fetch(`/api/content?t=${Date.now()}`, {
            cache: 'no-store',
            headers: getAuthHeaders(),
          });
          const fallbackData = await fallbackRes.json();
          if (fallbackRes.ok && fallbackData.success && fallbackData.data) {
            setSiteContent(fallbackData.data);
          }
        } catch (_) {}
      }
    } catch (err) {
      console.error('Failed to fetch site content, attempting same-origin fallback:', err);
      try {
        const fallbackRes = await fetch(`/api/content?t=${Date.now()}`, {
          cache: 'no-store',
          headers: getAuthHeaders(),
        });
        const fallbackData = await fallbackRes.json();
        if (fallbackRes.ok && fallbackData.success && fallbackData.data) {
          setSiteContent(fallbackData.data);
        }
      } catch (fbErr) {
        console.error('Same-origin fallback also failed:', fbErr);
      }
    } finally {
      if (!silent) {
        setLoadingContent(false);
      }
    }
  }, [getAuthHeaders]);

  // Fetch Users
  const fetchUsers = useCallback(async () => {
    try {
      setLoadingUsers(true);
      const res = await fetch(`${API_BASE_URL}/api/admin/users`, {
        headers: getAuthHeaders(),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setUsersList(data.data);
      }
    } catch (err) {
      console.error('Failed to fetch users:', err);
    } finally {
      setLoadingUsers(false);
    }
  }, [getAuthHeaders]);

  // Fetch Media Files
  const fetchMediaFiles = useCallback(async () => {
    try {
      setLoadingMedia(true);
      const res = await fetch(`${API_BASE_URL}/api/upload`, {
        headers: getAuthHeaders(),
      });
      const data = await res.json();
      if (res.ok && data.success && Array.isArray(data.data)) {
        setMediaFiles(data.data);
      }
    } catch (err) {
      console.error('Failed to fetch media files:', err);
    } finally {
      setLoadingMedia(false);
    }
  }, [getAuthHeaders]);

  // Fetch Launch Sales
  const fetchLaunchSales = useCallback(async () => {
    setLoadingLaunchSales(true);
    try {
      const res = await fetch(`${API_BASE_URL}/api/launch-sales`, {
        cache: 'no-store',
        headers: getAuthHeaders(),
      });
      const data = await res.json();
      if (res.ok && data.success && Array.isArray(data.data)) {
        setLaunchSales(data.data);
        setMetrics((prev) => ({
          ...prev,
          launchSalesCount: data.data.length,
        }));
      }
    } catch (err) {
      console.warn('[Admin Error] Failed to load launch sales:', err);
    } finally {
      setLoadingLaunchSales(false);
    }
  }, [getAuthHeaders]);

  // Fetch Coupons
  const fetchCoupons = useCallback(async () => {
    setLoadingCoupons(true);
    try {
      const res = await fetch(`${API_BASE_URL}/api/coupons`, {
        headers: getAuthHeaders(),
      });
      const data = await res.json();
      if (res.ok && data.success && Array.isArray(data.data)) {
        setCoupons(data.data);
        setMetrics((prev) => ({
          ...prev,
          couponsCount: data.data.length,
        }));
      }
    } catch (err) {
      console.warn('[Admin Error] Failed to load coupons:', err);
    } finally {
      setLoadingCoupons(false);
    }
  }, [getAuthHeaders]);

  // Initial Load
  useEffect(() => {
    if (!isLoading && user && user.role === 'admin') {
      fetchOverview();
      fetchProducts();
      fetchContent();
      fetchUsers();
      fetchMediaFiles();
      fetchLaunchSales();
      fetchCoupons();
    }
  }, [isLoading, user, fetchOverview, fetchProducts, fetchContent, fetchUsers, fetchMediaFiles, fetchLaunchSales, fetchCoupons]);

  // Re-fetch content automatically whenever navigating to content-related sections
  useEffect(() => {
    if (
      ['subcategories', 'hero', 'promotionalBanners', 'announcements', 'bottomBanner', 'objectsBanner'].includes(
        activeTab
      )
    ) {
      fetchContent();
    }
    if (activeTab === 'launchSale') {
      fetchLaunchSales();
      if (products.length === 0) fetchProducts();
    }
    if (activeTab === 'coupons') {
      fetchCoupons();
      fetchContent({ silent: true });
      fetchProducts();
    }
  }, [activeTab, fetchContent, fetchLaunchSales, fetchCoupons, products.length, fetchProducts]);

  // Seed Catalog Action
  const handleSeedCatalog = async () => {
    if (
      !window.confirm(
        'Seed default catalog products into MongoDB? Existing database products will be preserved unless forced.'
      )
    )
      return;
    try {
      const res = await fetch(`${API_BASE_URL}/api/products/admin/seed?force=true`, {
        method: 'POST',
        headers: getAuthHeaders(),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        showToast(data.message, 'success');
        fetchProducts();
        fetchOverview();
      } else {
        showToast(data.message || 'Seeding failed', 'error');
      }
    } catch (err) {
      showToast('Error seeding catalog', 'error');
    }
  };

  // Seed Content Action
  const handleSeedContent = async () => {
    if (
      !window.confirm(
        'Reset all site content (Hero, Announcements, Subcategories, Bottom Banner) to factory defaults?'
      )
    )
      return;
    try {
      const res = await fetch(`${API_BASE_URL}/api/content/admin/seed`, {
        method: 'POST',
        headers: getAuthHeaders(),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        showToast('Site content reset to factory defaults.', 'success');
        fetchContent();
      } else {
        showToast(data.message || 'Reset failed', 'error');
      }
    } catch (err) {
      showToast('Error resetting content', 'error');
    }
  };

  // =========================================================================
  // PRODUCT HANDLERS
  // =========================================================================
  const handleOpenAddProduct = () => {
    unsavedMediaUrlsRef.current.clear();
    setEditingProduct(null);
    const defaultSizes = ['28', '30', '32', '34', '36'];
    setProductFormData({
      title: '',
      handle: '',
      category: 'VEYN-SELECTS',
      subCategory: '',
      fit: '',
      price: '',
      comparePrice: '',
      badge: 'NEW',
      images: [],
      thumbnail: '',
      productGif: '',
      productMediaType: '',
      productMedia: [],
      availableSizes: defaultSizes.join(', '),
      inventoryMode: 'size',
      hasColorVariants: false,
      confirmColorConversion: false,
      sizeVariants: defaultSizes.map((size) => ({
        size,
        stock: 0,
        reservedStock: 0,
        sku: '',
      })),
      colorVariants: [],
      description: '',
      swipeCategory: '',
      featured: false,
      newArrival: false,
      stock: 0,
      reservedStock: 0,
      inStock: false,
      measurements: null,
      sizeChartImage: '',
      optionalAccessories: normalizeOptionalAccessories({}, { isShades: false }),
      publishStatus: 'published',
      scheduledDate: '',
      scheduledTime: '',
    });
    setProductSubmitError('');
    setIsProductModalOpen(true);
  };

  const handleOpenEditProduct = (product) => {
    if (!product || typeof product !== 'object') return;
    unsavedMediaUrlsRef.current.clear();
    setEditingProduct(product);

    const resolvedCategory = product.category || 'VEYN-SELECTS';
    const isObjCat = String(resolvedCategory).toUpperCase().includes('OBJECT');
    const resolvedPublishStatus = ['published', 'scheduled', 'draft'].includes(product.publishStatus)
      ? product.publishStatus
      : 'published';
    const istInputs =
      resolvedPublishStatus === 'scheduled' && product.scheduledPublishAt
        ? utcToIstDateTimeInputs(product.scheduledPublishAt)
        : { date: '', time: '' };

    const rawImages = Array.isArray(product.images)
      ? product.images.filter((img) => typeof img === 'string' && img.trim()).map((img) => img.trim())
      : [];
    const primaryThumb = typeof product.thumbnail === 'string' ? product.thumbnail.trim() : '';
    const mergedInitialImages = [];
    const seenImg = new Set();
    if (primaryThumb) {
      seenImg.add(primaryThumb);
      mergedInitialImages.push(primaryThumb);
    }
    for (const imgUrl of rawImages) {
      if (!seenImg.has(imgUrl)) {
        seenImg.add(imgUrl);
        mergedInitialImages.push(imgUrl);
      }
    }
    const initialImages = mergedInitialImages;

    const isColorMode =
      product.inventoryMode === 'color_size' ||
      (Boolean(product.hasColorVariants) &&
        Array.isArray(product.colorVariants) &&
        product.colorVariants.length > 0);

    const isSizeMode =
      !isColorMode &&
      product.inventoryMode === 'size' &&
      Array.isArray(product.sizeVariants) &&
      product.sizeVariants.length > 0;

    const savedColorVariants = isColorMode
      ? (product.colorVariants || []).map((c) => {
          const normalizedMedia = getColorVariantMedia(c);
          return {
            colorId: String(c?.colorId || generateStableVariantId('col')).trim(),
            name: normalizeColorName(c?.name),
            hex: normalizeHexColor(c?.hex) || '#111827',
            skuPrefix: String(c?.skuPrefix || '').trim().toUpperCase(),
            images: normalizedMedia.map((m) => m.url),
            media: normalizedMedia,
            isActive: c?.isActive !== false,
            sizeVariants: Array.isArray(c?.sizeVariants)
              ? c.sizeVariants.map((sv) => ({
                  variantId: String(sv?.variantId || generateStableVariantId('var')).trim(),
                  size: String(sv?.size || '').trim().toUpperCase(),
                  sku: normalizeSku(sv?.sku),
                  stock: Math.max(0, Math.floor(Number(sv?.stock) || 0)),
                  reservedStock: Math.max(0, Math.floor(Number(sv?.reservedStock) || 0)),
                  isActive: sv?.isActive !== false,
                }))
              : [],
          };
        })
      : [];

    const savedVariants = isSizeMode
      ? product.sizeVariants.map((v) => ({
          size: String(v?.size || '').trim().toUpperCase(),
          stock: Math.max(0, Math.floor(Number(v?.stock) || 0)),
          reservedStock: Math.max(0, Math.floor(Number(v?.reservedStock) || 0)),
          sku: typeof v?.sku === 'string' ? v.sku : '',
        }))
      : [];

    const initialSizes = isColorMode
      ? normalizeSizeList(
          savedColorVariants.flatMap((c) => (c.sizeVariants || []).map((sv) => sv.size))
        ).join(', ')
      : isSizeMode
      ? savedVariants.map((v) => v.size).join(', ')
      : Array.isArray(product.availableSizes)
      ? product.availableSizes
          .map((s) => String(s ?? '').trim())
          .filter(Boolean)
          .join(', ')
      : typeof product.availableSizes === 'string' && product.availableSizes.trim()
      ? product.availableSizes
      : isObjCat
      ? 'ONE SIZE'
      : '28, 30, 32, 34, 36';

    const validMeasurements =
      product.measurements &&
      typeof product.measurements === 'object' &&
      !Array.isArray(product.measurements)
        ? product.measurements
        : null;

    const invSummary = computeInventorySummary(product);

    setProductFormData({
      title: product.title ?? '',
      handle: product.handle ?? '',
      category: resolvedCategory,
      subCategory: product.subCategory || (isObjCat ? 'BAGS' : 'BAGGY'),
      fit: product.fit ?? '',
      price: product.price ?? '',
      comparePrice: product.comparePrice ?? '',
      badge: product.badge ?? '',
      images: initialImages,
      productGif: product.productGif ?? '',
      productMediaType: product.productGif
        ? product.productMediaType || getProductMediaType(product.productGif)
        : '',
      productMedia: Array.isArray(product.productMedia)
        ? product.productMedia
            .filter((item) => item && typeof item.url === 'string' && item.url.trim())
            .map((item) => ({
              url: item.url.trim(),
              mediaType: getProductMediaType(item.url.trim(), item.mediaType),
            }))
        : [],
      availableSizes: initialSizes,
      inventoryMode: isColorMode ? 'color_size' : isSizeMode ? 'size' : 'legacy',
      hasColorVariants: isColorMode,
      confirmColorConversion: false,
      sizeVariants: savedVariants,
      colorVariants: savedColorVariants,
      description: product.description ?? '',
      swipeCategory: product.swipeCategory ?? '',
      featured: Boolean(product.featured),
      newArrival: Boolean(product.newArrival),
      stock: invSummary.totalPhysicalStock,
      reservedStock: invSummary.totalReservedStock,
      inStock: invSummary.inStock,
      measurements: validMeasurements,
      sizeChartImage: product.sizeChartImage ?? '',
      optionalAccessories: normalizeOptionalAccessories(product.optionalAccessories, {
        isShades: isShadesProduct(product),
      }),
      publishStatus: resolvedPublishStatus,
      scheduledDate: istInputs.date,
      scheduledTime: istInputs.time,
    });
    setProductSubmitError('');
    setIsProductModalOpen(true);
  };

  const handleSaveProduct = async (e) => {
    e.preventDefault();
    if (isSaving) return;
    setProductSubmitError('');
    const desiredPublishStatus = productFormData.publishStatus || 'published';
    let scheduledPublishAtIso = null;

    if (desiredPublishStatus === 'scheduled') {
      if (!productFormData.scheduledDate || !productFormData.scheduledTime) {
        const msg = 'Please select both a scheduled publish date and time (IST).';
        setProductSubmitError(msg);
        showToast(msg, 'error');
        return;
      }
      if (!isFutureIstDateTime(productFormData.scheduledDate, productFormData.scheduledTime)) {
        const msg = 'Scheduled publish date and time must be in the future (IST).';
        setProductSubmitError(msg);
        showToast(msg, 'error');
        return;
      }
      scheduledPublishAtIso = istDateTimeToUtcIso(
        productFormData.scheduledDate,
        productFormData.scheduledTime
      );
      if (!scheduledPublishAtIso) {
        const msg = 'Invalid scheduled date or time.';
        setProductSubmitError(msg);
        showToast(msg, 'error');
        return;
      }
    }

    try {
      setIsSaving(true);
      const isObject = String(productFormData.category || '').toUpperCase().includes('OBJECT');
      const isColorInventoryMode = productFormData.inventoryMode === 'color_size';
      const isSizeInventoryMode = productFormData.inventoryMode === 'size';
      const cleanTitle = String(productFormData.title ?? '').toUpperCase().trim();
      const cleanHandle =
        String(productFormData.handle ?? '').trim() ||
        cleanTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)+/g, '');
      const parsedSizes = isObject
        ? ['ONE SIZE']
        : Array.isArray(productFormData.availableSizes)
        ? normalizeSizeList(productFormData.availableSizes)
        : typeof productFormData.availableSizes === 'string' && productFormData.availableSizes.trim()
        ? parseCommaSeparatedSizes(productFormData.availableSizes)
        : ['28', '30', '32', '34', '36'];

      let cleanedImages = (Array.isArray(productFormData.images) ? productFormData.images : [])
        .map((img) => String(img ?? '').trim())
        .filter(Boolean);

      if (!isColorInventoryMode && cleanedImages.length === 0) {
        const msg =
          'Please upload at least one image (JPG, JPEG, PNG, or WEBP) for the main product thumbnail.';
        setProductSubmitError(msg);
        showToast(msg, 'error');
        setIsSaving(false);
        return;
      }

      let stockNum = 0;
      let availableNum = 0;
      let cleanedSizeVariants = [];
      let cleanedColorVariants = [];
      let derivedColorThumbnail = '';
      if (isColorInventoryMode) {
        const rawColors = Array.isArray(productFormData.colorVariants)
          ? productFormData.colorVariants
          : [];
        if (rawColors.length === 0) {
          const msg = 'Please add at least one color variant.';
          setProductSubmitError(msg);
          showToast(msg, 'error');
          setIsSaving(false);
          return;
        }
        const usedSkus = new Set();
        cleanedColorVariants = rawColors.map((c) => {
          const cleanColorName = normalizeColorName(c?.name);
          const cleanHex = normalizeHexColor(c?.hex) || '#111827';
          const cleanColorMedia = getColorVariantMedia(c);
          const cleanColorImages = cleanColorMedia.map((m) => m.url);
          const rawSizes = Array.isArray(c?.sizeVariants) ? c.sizeVariants : [];
          const cleanSizeRows = rawSizes.map((sv) => {
            const sz = String(sv?.size || '').trim().toUpperCase();
            let skuVal = normalizeSku(sv?.sku);
            if (!skuVal) {
              const base = generateVariantSku({
                productHandle: cleanHandle,
                productTitle: cleanTitle,
                colorName: cleanColorName,
                colorSkuPrefix: c?.skuPrefix,
                size: sz,
              });
              let cand = base;
              let n = 2;
              while (usedSkus.has(cand)) {
                cand = `${base}-${n}`;
                n += 1;
              }
              skuVal = cand;
            }
            usedSkus.add(skuVal);
            const rowStock = Math.max(0, Math.floor(Number(sv?.stock) || 0));
            const rowReserved = Math.max(0, Math.floor(Number(sv?.reservedStock) || 0));
            stockNum += rowStock;
            if (c?.isActive !== false && sv?.isActive !== false) {
              availableNum += Math.max(0, rowStock - rowReserved);
            }
            return {
              variantId: String(sv?.variantId || generateStableVariantId('var')).trim(),
              size: sz,
              sku: skuVal,
              stock: rowStock,
              isActive: sv?.isActive !== false,
            };
          });

          return {
            colorId: String(c?.colorId || generateStableVariantId('col')).trim(),
            name: cleanColorName,
            hex: cleanHex,
            skuPrefix: String(c?.skuPrefix || '').trim().toUpperCase(),
            images: cleanColorImages,
            media: cleanColorMedia,
            isActive: c?.isActive !== false,
            sizeVariants: cleanSizeRows,
          };
        });

        const derivedColorMedia = deriveProductImagesFromColors(cleanedColorVariants, cleanedImages);
        cleanedImages = derivedColorMedia.images;
        derivedColorThumbnail = derivedColorMedia.thumbnail;
        if (cleanedImages.length === 0) {
          const msg =
            'Please upload at least one image, GIF, or MP4 inside one of your product colors.';
          setProductSubmitError(msg);
          showToast(msg, 'error');
          setIsSaving(false);
          return;
        }
      } else if (isSizeInventoryMode) {
        const rawVariants = Array.isArray(productFormData.sizeVariants)
          ? productFormData.sizeVariants
          : [];
        if (rawVariants.length === 0) {
          const msg = 'Please configure at least one size variant stock row.';
          setProductSubmitError(msg);
          showToast(msg, 'error');
          setIsSaving(false);
          return;
        }
        cleanedSizeVariants = rawVariants.map((v) => ({
          size: String(v?.size || '').trim().toUpperCase(),
          stock: Math.max(0, Math.floor(Number(v?.stock) || 0)),
          sku: typeof v?.sku === 'string' ? v.sku.trim() : '',
        }));
        stockNum = cleanedSizeVariants.reduce((sum, v) => sum + v.stock, 0);
        availableNum = rawVariants.reduce((sum, v) => {
          const s = Math.max(0, Math.floor(Number(v?.stock) || 0));
          const r = Math.max(0, Math.floor(Number(v?.reservedStock) || 0));
          return sum + Math.max(0, s - r);
        }, 0);
      } else {
        const parsedStock = parseInt(productFormData.stock, 10);
        stockNum =
          productFormData.stock !== '' &&
          productFormData.stock !== undefined &&
          productFormData.stock !== null &&
          !Number.isNaN(parsedStock)
            ? Math.max(0, parsedStock)
            : productFormData.inStock !== false
            ? 50
            : 0;
        availableNum = Math.max(0, stockNum - Math.max(0, Number(productFormData.reservedStock || 0)));
      }

      const cleanSubCat = String(productFormData.subCategory ?? '').trim();

      const parseNumericInput = (val) => {
        if (val === '' || val === null || val === undefined) return { empty: true, value: null };
        const str = typeof val === 'string' ? val.replace(/,/g, '').trim() : String(val);
        if (!str) return { empty: true, value: null };
        const num = Number(str);
        return Number.isFinite(num) && num >= 0 ? { empty: false, value: num } : { empty: false, invalid: true };
      };

      const parsedPrice = parseNumericInput(productFormData.price);
      if (parsedPrice.empty || parsedPrice.invalid) {
        const msg = 'Please enter a valid Sale Price (0 or higher).';
        setProductSubmitError(msg);
        showToast(msg, 'error');
        setIsSaving(false);
        return;
      }

      const parsedCompare = parseNumericInput(productFormData.comparePrice);
      if (parsedCompare.invalid) {
        const msg = 'Compare price must be a valid number (0 or higher).';
        setProductSubmitError(msg);
        showToast(msg, 'error');
        setIsSaving(false);
        return;
      }

      const normalizedHandleSlug = String(cleanHandle || '')
        .toLowerCase()
        .replace(/[^a-z0-9-]+/g, '-')
        .replace(/-+/g, '-')
        .replace(/^-+|-+$/g, '');

      const trimmedMediaUrl = String(productFormData.productGif ?? '').trim();
      const seenExtraUrls = new Set(trimmedMediaUrl ? [trimmedMediaUrl] : []);
      const cleanedExtraMedia = [];
      for (const entry of Array.isArray(productFormData.productMedia) ? productFormData.productMedia : []) {
        const entryUrl = String(typeof entry === 'string' ? entry : entry?.url || '').trim();
        const entryType = typeof entry === 'object' && entry ? entry.mediaType : '';
        if (!entryUrl || seenExtraUrls.has(entryUrl)) continue;
        seenExtraUrls.add(entryUrl);
        cleanedExtraMedia.push({
          url: entryUrl,
          mediaType: getProductMediaType(entryUrl, entryType),
        });
      }
      const derivedColorSizes = isColorInventoryMode
        ? normalizeSizeList(
            cleanedColorVariants
              .filter((c) => c.isActive !== false)
              .flatMap((c) => c.sizeVariants.filter((sv) => sv.isActive !== false).map((sv) => sv.size))
          )
        : [];
      const payload = {
        title: cleanTitle,
        handle: normalizedHandleSlug || cleanHandle,
        category: productFormData.category || 'VEYN-SELECTS',
        subCategory: cleanSubCat,
        fit: String(productFormData.fit ?? '').trim() || cleanSubCat.toLowerCase(),
        price: parsedPrice.value,
        comparePrice: !parsedCompare.empty && parsedCompare.value > 0 ? parsedCompare.value : null,
        badge: productFormData.badge ?? '',
        images: cleanedImages,
        thumbnail: derivedColorThumbnail || cleanedImages[0],
        productGif: trimmedMediaUrl,
        productMediaType: trimmedMediaUrl
          ? getProductMediaType(trimmedMediaUrl, productFormData.productMediaType)
          : '',
        productMedia: cleanedExtraMedia,
        availableSizes:
          isColorInventoryMode && derivedColorSizes.length > 0
            ? derivedColorSizes
            : isSizeInventoryMode && cleanedSizeVariants.length > 0
            ? cleanedSizeVariants.map((v) => v.size)
            : parsedSizes.length > 0
            ? parsedSizes
            : ['28', '30', '32', '34', '36'],
        inventoryMode: isColorInventoryMode ? 'color_size' : isSizeInventoryMode ? 'size' : 'legacy',
        hasColorVariants: isColorInventoryMode,
        ...(isColorInventoryMode
          ? {
              colorVariants: cleanedColorVariants,
              confirmColorConversion: Boolean(productFormData.confirmColorConversion),
            }
          : isSizeInventoryMode
          ? { sizeVariants: cleanedSizeVariants }
          : {}),
        description: productFormData.description ?? '',
        swipeCategory:
          String(productFormData.swipeCategory ?? '').trim() || cleanSubCat.toLowerCase(),
        featured: Boolean(productFormData.featured),
        newArrival: Boolean(productFormData.newArrival),
        stock: stockNum,
        inStock: availableNum > 0,
        measurements: isObject ? null : (productFormData.measurements || null),
        sizeChartImage: isObject ? '' : (productFormData.sizeChartImage ?? ''),
        optionalAccessories: normalizeOptionalAccessories(productFormData.optionalAccessories, {
          isShades: isShadesProduct(productFormData),
        }),
        publishStatus: desiredPublishStatus,
        ...(desiredPublishStatus === 'scheduled'
          ? {
              scheduledDate: productFormData.scheduledDate,
              scheduledTime: productFormData.scheduledTime,
              scheduledPublishAt: scheduledPublishAtIso,
            }
          : {
              scheduledPublishAt: null,
            }),
      };

      const isEdit = Boolean(editingProduct && (editingProduct._id || editingProduct.id || editingProduct.handle));
      const editKey = editingProduct?._id || editingProduct?.id || editingProduct?.handle;
      const url = isEdit
        ? `${API_BASE_URL}/api/products/${encodeURIComponent(String(editKey))}`
        : `${API_BASE_URL}/api/products`;
      const method = isEdit ? 'PUT' : 'POST';

      const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timeoutId = controller ? setTimeout(() => controller.abort(), 45000) : null;
      let res;
      try {
        res = await fetch(url, {
          method,
          headers: getAuthHeaders(),
          body: JSON.stringify(payload),
          ...(controller ? { signal: controller.signal } : {}),
        });
      } finally {
        if (timeoutId) clearTimeout(timeoutId);
      }

      const rawText = await res.text();
      let data = null;
      if (rawText) {
        try {
          data = JSON.parse(rawText);
        } catch {
          data = null;
        }
      }

      if (res.ok && data?.success) {
        const savedDoc = data.data;
        invalidateCachedProduct(editKey);
        if (editingProduct?.handle) invalidateCachedProduct(editingProduct.handle);
        if (savedDoc?.handle) invalidateCachedProduct(savedDoc.handle);
        if (savedDoc?._id) invalidateCachedProduct(savedDoc._id);
        invalidateProductsCache();

        if (savedDoc) {
          setProducts((prev) => {
            if (!isEdit) return [savedDoc, ...prev];
            return prev.map((item) =>
              (savedDoc._id && item._id === savedDoc._id) ||
              (editingProduct?._id && item._id === editingProduct._id) ||
              (editingProduct?.handle && item.handle === editingProduct.handle)
                ? savedDoc
                : item
            );
          });
        }

        await revalidateProductCache([
          editingProduct?.handle,
          editingProduct?._id,
          savedDoc?.handle,
          savedDoc?._id,
        ]).catch(() => {});

        const successMsg =
          desiredPublishStatus === 'scheduled'
            ? isEdit
              ? 'Product schedule updated.'
              : 'Product scheduled for automatic publishing!'
            : desiredPublishStatus === 'draft'
            ? 'Product saved as unpublished draft.'
            : isEdit
            ? 'Product updated successfully.'
            : 'Product created and listed live!';
        showToast(successMsg, 'success');
        setProductSubmitError('');
        unsavedMediaUrlsRef.current.clear();
        setIsProductModalOpen(false);
        setEditingProduct(null);
        fetchProducts();
        fetchOverview();
      } else {
        let errMsg;
        if (res.status === 401 || res.status === 403) {
          errMsg =
            data?.message ||
            'Your admin session has expired. Your form edits are preserved — please sign in again and retry.';
        } else if (res.status === 409) {
          errMsg =
            data?.message ||
            'Another product already uses this URL handle. Please enter a unique URL handle.';
        } else if (res.status === 413) {
          errMsg =
            'Product payload is too large to save in one request. Please verify your uploaded media assets.';
        } else if (res.status >= 500) {
          errMsg = data?.message
            ? `${data.message} Please retry saving — your entered details are kept.`
            : `Server error (${res.status}) while saving product. Your form data has been kept — please retry.`;
        } else {
          errMsg =
            data?.message ||
            `Unable to save product (HTTP ${res.status}). Please review your fields and try again.`;
        }
        setProductSubmitError(errMsg);
        showToast(errMsg, 'error');
      }
    } catch (err) {
      const errMsg =
        err?.name === 'AbortError'
          ? 'Save request timed out on the current connection. Your form data has been kept — please retry.'
          : err?.message && !/unexpected token|json/i.test(err.message)
          ? `${err.message} Your form data has been kept.`
          : 'Network error while saving product. Your form data has been kept — please retry.';
      setProductSubmitError(errMsg);
      showToast(errMsg, 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const handlePublishProductNow = async (product) => {
    try {
      const targetId = product._id || product.id || product.handle;
      const res = await fetch(`${API_BASE_URL}/api/products/${targetId}/publish-now`, {
        method: 'PATCH',
        headers: getAuthHeaders(),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        invalidateCachedProduct(product.handle);
        invalidateCachedProduct(product._id);
        invalidateProductsCache();
        revalidateProductCache([product.handle, product._id, data.data?.handle, data.data?._id]).catch(() => {});
        showToast(`"${product.title}" is now published live!`, 'success');
        fetchProducts();
        fetchOverview();
      } else {
        showToast(data.message || 'Could not publish product', 'error');
      }
    } catch (err) {
      showToast('Error publishing product', 'error');
    }
  };

  const handleToggleStock = async (product) => {
    if (product?.inventoryMode === 'size' || product?.inventoryMode === 'color_size' || product?.hasColorVariants) {
      handleOpenEditProduct(product);
      showToast(
        product?.inventoryMode === 'color_size' || product?.hasColorVariants
          ? 'This product uses color + size variants. Edit per-color variant stock below.'
          : 'This product uses size-wise inventory. Update per-size quantities below.',
        'info'
      );
      return;
    }
    try {
      const isCurrentlyInStock = product.inStock !== false && (product.stock === undefined || product.stock > 0);
      const nextInStock = !isCurrentlyInStock;
      const nextStock = nextInStock ? (product.stock && product.stock > 0 ? product.stock : 50) : 0;
      const res = await fetch(`${API_BASE_URL}/api/products/${product.handle || product._id}`, {
        method: 'PUT',
        headers: getAuthHeaders(),
        body: JSON.stringify({ inStock: nextInStock, stock: nextStock }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        invalidateCachedProduct();
        invalidateProductsCache();
        revalidateProductCache([product.handle, product._id, data.data?.handle, data.data?._id]).catch(() => {});
        showToast(
          `Product marked as ${nextInStock ? `IN STOCK (${nextStock})` : 'SOLD OUT'}.`,
          'success'
        );
        fetchProducts();
      }
    } catch (err) {
      showToast('Error toggling stock status', 'error');
    }
  };

  const handleDeleteProduct = (product) => {
    setDeleteModalConfig({
      isOpen: true,
      type: 'product',
      id: product._id || product.id || product.handle,
      title: product.title,
    });
  };

  // =========================================================================
  // LAUNCH SALE ACTION HANDLERS
  // =========================================================================
  const handleCreateLaunchSale = async (payload) => {
    setIsSaving(true);
    try {
      const res = await fetch(`${API_BASE_URL}/api/launch-sales`, {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        invalidateCachedProduct();
        invalidateProductsCache();
        invalidateLaunchSalesCache();
        revalidateProductCache([
          payload?.productId,
          data.data?.productId?.handle,
          data.data?.productId?._id,
        ]).catch(() => {});
        showToast('Launch sale product added successfully.', 'success');
        await fetchLaunchSales();
        return true;
      } else {
        showToast(data.message || 'Failed to create launch sale.', 'error');
        return false;
      }
    } catch (err) {
      showToast('Network error creating launch sale.', 'error');
      return false;
    } finally {
      setIsSaving(false);
    }
  };

  const handleUpdateLaunchSale = async (id, payload) => {
    setIsSaving(true);
    try {
      const res = await fetch(`${API_BASE_URL}/api/launch-sales/${id}`, {
        method: 'PUT',
        headers: getAuthHeaders(),
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        invalidateCachedProduct();
        invalidateProductsCache();
        invalidateLaunchSalesCache();
        revalidateProductCache([
          payload?.productId,
          data.data?.productId?.handle,
          data.data?.productId?._id,
        ]).catch(() => {});
        showToast('Launch sale updated successfully.', 'success');
        await fetchLaunchSales();
        return true;
      } else {
        showToast(data.message || 'Failed to update launch sale.', 'error');
        return false;
      }
    } catch (err) {
      showToast('Network error updating launch sale.', 'error');
      return false;
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggleLaunchSaleStatus = async (id) => {
    try {
      const res = await fetch(`${API_BASE_URL}/api/launch-sales/${id}/status`, {
        method: 'PATCH',
        headers: getAuthHeaders(),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        invalidateCachedProduct();
        invalidateProductsCache();
        invalidateLaunchSalesCache();
        revalidateProductCache([
          data.data?.productId?.handle,
          data.data?.productId?._id,
        ]).catch(() => {});
        showToast(data.message || 'Launch sale status updated.', 'success');
        fetchLaunchSales();
      } else {
        showToast(data.message || 'Failed to update status.', 'error');
      }
    } catch (err) {
      showToast('Error updating launch sale status.', 'error');
    }
  };

  const handleDeleteLaunchSale = async (id) => {
    setIsSaving(true);
    try {
      const res = await fetch(`${API_BASE_URL}/api/launch-sales/${id}`, {
        method: 'DELETE',
        headers: getAuthHeaders(),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        invalidateCachedProduct();
        invalidateProductsCache();
        invalidateLaunchSalesCache();
        revalidateProductCache([]).catch(() => {});
        showToast('Launch sale entry removed. Product preserved in catalog.', 'success');
        fetchLaunchSales();
      } else {
        showToast(data.message || 'Failed to delete launch sale.', 'error');
      }
    } catch (err) {
      showToast('Error deleting launch sale.', 'error');
    } finally {
      setIsSaving(false);
    }
  };

  // =========================================================================
  // COUPON MANAGEMENT HANDLERS
  // =========================================================================
  const handleCreateCoupon = async (payload) => {
    setIsSaving(true);
    try {
      const res = await fetch(`${API_BASE_URL}/api/coupons`, {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        broadcastFloatingOfferUpdated();
        showToast(data.message || 'Coupon created successfully.', 'success');
        fetchCoupons();
        return { success: true };
      }
      showToast(data.message || 'Failed to create coupon.', 'error');
      return { success: false, message: data.message };
    } catch (err) {
      showToast('Network error creating coupon.', 'error');
      return { success: false, message: 'Network error creating coupon.' };
    } finally {
      setIsSaving(false);
    }
  };

  const handleUpdateCoupon = async (id, payload) => {
    setIsSaving(true);
    try {
      const res = await fetch(`${API_BASE_URL}/api/coupons/${id}`, {
        method: 'PUT',
        headers: getAuthHeaders(),
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        broadcastFloatingOfferUpdated();
        showToast(data.message || 'Coupon updated successfully.', 'success');
        fetchCoupons();
        return { success: true };
      }
      showToast(data.message || 'Failed to update coupon.', 'error');
      return { success: false, message: data.message };
    } catch (err) {
      showToast('Network error updating coupon.', 'error');
      return { success: false, message: 'Network error updating coupon.' };
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggleCouponStatus = async (id) => {
    try {
      const res = await fetch(`${API_BASE_URL}/api/coupons/${id}/status`, {
        method: 'PATCH',
        headers: getAuthHeaders(),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        broadcastFloatingOfferUpdated();
        showToast(data.message || 'Coupon status updated.', 'success');
        fetchCoupons();
      } else {
        showToast(data.message || 'Failed to update coupon status.', 'error');
      }
    } catch (err) {
      showToast('Error updating coupon status.', 'error');
    }
  };

  const handleDeleteCoupon = async (id) => {
    setIsSaving(true);
    try {
      const res = await fetch(`${API_BASE_URL}/api/coupons/${id}`, {
        method: 'DELETE',
        headers: getAuthHeaders(),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        broadcastFloatingOfferUpdated();
        showToast(data.message || 'Coupon deleted.', 'success');
        fetchCoupons();
      } else {
        showToast(data.message || 'Failed to delete coupon.', 'error');
      }
    } catch (err) {
      showToast('Error deleting coupon.', 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const handlePreviewCouponMarketing = useCallback(
    async (draftPayload, signal) => {
      try {
        const res = await fetch(`${API_BASE_URL}/api/coupons/preview-marketing`, {
          method: 'POST',
          headers: getAuthHeaders(),
          body: JSON.stringify(draftPayload),
          signal,
        });
        const data = await res.json();
        if (res.ok && data.success) {
          return data.data;
        }
        return null;
      } catch (err) {
        return null;
      }
    },
    [getAuthHeaders]
  );

  // =========================================================================
  // CONTENT SECTION HANDLERS (SUBCATEGORIES, HERO, ANNOUNCEMENTS, SWIPE)
  // =========================================================================
  const isLockedSubcategoryItem = (sub) => {
    const idLower = String(sub?.id || '').trim().toLowerCase();
    const labelUpper = String(sub?.label || '').replace(/⚡|⚡️/g, '').trim().toUpperCase();
    return idLower === 'home' || labelUpper === 'HOME' || idLower === 'all-drops' || idLower === 'all-drops-obj' || labelUpper === 'ALL DROPS';
  };

  const getLowestAvailableSubcategorySortOrder = (list, mainCategory, excludeIndex = -1) => {
    const targetMain = mainCategory === 'VEYN-OBJECTS' ? 'VEYN-OBJECTS' : 'VEYN-SELECTS';
    const used = new Set();
    (list || []).forEach((s, idx) => {
      if (idx === excludeIndex) return;
      const itemMain = s?.mainCategory === 'VEYN-OBJECTS' ? 'VEYN-OBJECTS' : 'VEYN-SELECTS';
      if (itemMain !== targetMain || isLockedSubcategoryItem(s)) return;
      const num = Number(s?.sortOrder);
      if (Number.isInteger(num) && num >= 3) {
        used.add(num);
      }
    });
    let candidate = 3;
    while (used.has(candidate)) {
      candidate += 1;
    }
    return candidate;
  };

  const handleOpenItemModal = (type, isEdit = false, index = -1, extraDefaults = {}) => {
    const sectionList = siteContent?.[type] || [];
    const item = isEdit && index >= 0 ? sectionList[index] : {};

    setItemModalConfig({
      type,
      isEdit,
      index,
      title: isEdit ? `EDIT ${type.toUpperCase()}` : `ADD TO ${type.toUpperCase()}`,
    });

    let defaultData = { active: true, ...extraDefaults };
    if (type === 'heroSlides') {
      defaultData = {
        targetSection: 'VEYN-SELECTS',
        desktopImage: '',
        mobileImage: '',
        image: '',
        href: '/collections/all-drops',
        active: true,
        ...extraDefaults,
      };
    } else if (type === 'subcategories' && !isEdit) {
      const targetMain = extraDefaults.mainCategory === 'VEYN-OBJECTS' ? 'VEYN-OBJECTS' : 'VEYN-SELECTS';
      const nextSortOrder = getLowestAvailableSubcategorySortOrder(sectionList, targetMain);
      defaultData = {
        mainCategory: targetMain,
        sortOrder: nextSortOrder,
        active: true,
        ...extraDefaults,
      };
    }

    setItemFormData(isEdit ? { ...item } : defaultData);
    setIsItemModalOpen(true);
  };

  const handleSaveContentItem = async (e) => {
    e.preventDefault();
    try {
      setIsSaving(true);
      const { type, isEdit, index } = itemModalConfig;
      const currentList = [...(siteContent?.[type] || [])];

      const preparedData = { ...itemFormData };
      if (type === 'heroSlides') {
        const cleanDesktop = String(preparedData.desktopImage || '').trim();
        const cleanMobile = String(preparedData.mobileImage || '').trim();
        const cleanLegacy = String(preparedData.image || '').trim();
        if (!cleanDesktop && !cleanMobile && !cleanLegacy) {
          showToast('Please provide at least a Desktop / Laptop Hero Image.', 'error');
          setIsSaving(false);
          return;
        }
        preparedData.desktopImage = cleanDesktop;
        preparedData.mobileImage = cleanMobile;
        preparedData.image = cleanLegacy || cleanDesktop || cleanMobile;
      } else if (type === 'subcategories') {
        preparedData.mainCategory =
          preparedData.mainCategory === 'VEYN-OBJECTS' ? 'VEYN-OBJECTS' : 'VEYN-SELECTS';
        if (preparedData.label) {
          preparedData.label = String(preparedData.label).trim().toUpperCase();
        }

        const subIdLower = String(preparedData.id || '').trim().toLowerCase();
        const subLabelUpper = String(preparedData.label || '').replace(/⚡|⚡️/g, '').trim().toUpperCase();
        const lockedPos =
          subIdLower === 'home' || subLabelUpper === 'HOME'
            ? 1
            : subIdLower === 'all-drops' || subIdLower === 'all-drops-obj' || subLabelUpper === 'ALL DROPS'
            ? 2
            : null;

        if (lockedPos !== null) {
          preparedData.sortOrder = lockedPos;
        } else {
          const existingSort = isEdit && index >= 0 ? currentList[index]?.sortOrder : undefined;
          let candidateOrder;
          if (
            preparedData.sortOrder === '' ||
            preparedData.sortOrder === undefined ||
            preparedData.sortOrder === null ||
            !Number.isFinite(Number(preparedData.sortOrder))
          ) {
            if (existingSort !== undefined && existingSort !== null && Number.isFinite(Number(existingSort))) {
              candidateOrder = Math.max(3, Number(existingSort));
            } else {
              candidateOrder = getLowestAvailableSubcategorySortOrder(
                currentList,
                preparedData.mainCategory,
                isEdit ? index : -1
              );
            }
          } else {
            candidateOrder = Number(preparedData.sortOrder);
            if (!Number.isInteger(candidateOrder) || candidateOrder < 3) {
              candidateOrder = getLowestAvailableSubcategorySortOrder(
                currentList,
                preparedData.mainCategory,
                isEdit ? index : -1
              );
            }
          }

          const duplicateEntry = currentList.find((other, idx) => {
            if (isEdit && idx === index) return false;
            const otherMain = other?.mainCategory === 'VEYN-OBJECTS' ? 'VEYN-OBJECTS' : 'VEYN-SELECTS';
            if (otherMain !== preparedData.mainCategory || isLockedSubcategoryItem(other)) return false;
            return Number(other?.sortOrder) === candidateOrder;
          });

          if (duplicateEntry) {
            showToast(
              `Sort Order ${candidateOrder} is already occupied by "${duplicateEntry.label || duplicateEntry.id}" in ${preparedData.mainCategory}. Choose an available position.`,
              'error'
            );
            setIsSaving(false);
            return;
          }

          preparedData.sortOrder = candidateOrder;
        }
      }

      if (isEdit && index >= 0) {
        const existing = currentList[index] || {};
        currentList[index] = {
          ...existing,
          ...preparedData,
          id: preparedData.id || existing.id || existing._id || `item-${Date.now()}-${index}`,
        };
      } else {
        const newItem = {
          ...preparedData,
          id:
            preparedData.id ||
            preparedData.key ||
            `item-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
          active: preparedData.active !== false,
        };
        currentList.push(newItem);
      }

      // Optimistically update React state immediately so the new/edited item appears with 0ms delay!
      setSiteContent((prev) => ({
        ...(prev || {}),
        [type]: currentList,
      }));

      let res = await fetch(`${API_BASE_URL}/api/content/${type}`, {
        method: 'PUT',
        headers: getAuthHeaders(),
        body: JSON.stringify({ items: currentList }),
      });

      // Same-origin fallback only if network/proxy unreachable (never swallow 4xx validation errors)
      if (!res.ok && (res.status >= 500 || res.status === 404)) {
        try {
          const fbRes = await fetch(`/api/content/${type}`, {
            method: 'PUT',
            headers: getAuthHeaders(),
            body: JSON.stringify({ items: currentList }),
          });
          if (fbRes.ok || (fbRes.status >= 400 && fbRes.status < 500)) {
            res = fbRes;
          }
        } catch (_) {}
      }

      const data = await res.json();
      if (res.ok && data.success) {
        if (type === 'heroSlides') {
          [preparedData.desktopImage, preparedData.mobileImage, preparedData.image].forEach((u) => {
            const clean = String(u || '').trim();
            if (clean) unsavedMediaUrlsRef.current.delete(clean);
          });
          revalidateSiteContentCache().catch(() => {});
        }
        showToast('Site content updated and published live.', 'success');
        setIsItemModalOpen(false);
        const updatedList = Array.isArray(data.data) ? data.data : currentList;
        setSiteContent((prev) => ({
          ...(prev || {}),
          [type]: updatedList,
        }));
        if (type === 'subcategories') {
          invalidateSubcategoriesCache(updatedList);
        }
        fetchContent({ silent: true });
      } else {
        showToast(data.message || 'Save failed', 'error');
        fetchContent({ silent: true });
      }
    } catch (err) {
      showToast('Error saving content', 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const handleSaveSubcategorySortOrders = async (targetMainCategory, updatesByRawIndex) => {
    const normalizedMain = targetMainCategory === 'VEYN-OBJECTS' ? 'VEYN-OBJECTS' : 'VEYN-SELECTS';
    if (!updatesByRawIndex || Object.keys(updatesByRawIndex).length === 0) return true;
    if (savingSubcategorySection === normalizedMain) return false;

    const previousList = [...(siteContent?.subcategories || [])];
    try {
      setSavingSubcategorySection(normalizedMain);
      const currentList = [...previousList];

      for (const [rawIdxStr, newOrder] of Object.entries(updatesByRawIndex)) {
        const rawIdx = Number(rawIdxStr);
        const parsedOrder = Number(newOrder);
        if (!Number.isInteger(rawIdx) || !currentList[rawIdx] || !Number.isFinite(parsedOrder)) continue;
        const rowItem = currentList[rawIdx];
        const rowMain = rowItem.mainCategory === 'VEYN-OBJECTS' ? 'VEYN-OBJECTS' : 'VEYN-SELECTS';
        if (rowMain !== normalizedMain || isLockedSubcategoryItem(rowItem)) continue;
        if (!Number.isInteger(parsedOrder) || parsedOrder < 3) {
          showToast('Positions 1 and 2 are locked for HOME and ALL DROPS. Sort Order must be 3 or higher.', 'error');
          setSavingSubcategorySection(null);
          return false;
        }
        currentList[rawIdx] = {
          ...rowItem,
          sortOrder: parsedOrder,
        };
      }

      // Enforce unique sortOrder (>= 3) within the saved mainCategory only
      const seenOrders = new Map();
      for (let i = 0; i < currentList.length; i++) {
        const entry = currentList[i];
        if (!entry || isLockedSubcategoryItem(entry)) continue;
        const entryMain = entry.mainCategory === 'VEYN-OBJECTS' ? 'VEYN-OBJECTS' : 'VEYN-SELECTS';
        if (entryMain !== normalizedMain) continue;
        const orderNum = Number(entry.sortOrder);
        if (!Number.isInteger(orderNum) || orderNum < 3) continue;
        const existing = seenOrders.get(orderNum);
        const wasUpdated = Object.prototype.hasOwnProperty.call(updatesByRawIndex, String(i));
        if (existing && (wasUpdated || existing.wasUpdated)) {
          showToast(
            `Duplicate Sort Order ${orderNum} in ${normalizedMain}: already assigned to "${existing.label}". Choose a unique number.`,
            'error'
          );
          setSavingSubcategorySection(null);
          return false;
        }
        if (!existing || wasUpdated) {
          seenOrders.set(orderNum, {
            label: entry.label || entry.id || 'Category',
            wasUpdated,
          });
        }
      }

      let res = await fetch(`${API_BASE_URL}/api/content/subcategories`, {
        method: 'PUT',
        headers: getAuthHeaders(),
        body: JSON.stringify({ items: currentList }),
      });

      if (!res.ok && (res.status >= 500 || res.status === 404)) {
        try {
          const fbRes = await fetch('/api/content/subcategories', {
            method: 'PUT',
            headers: getAuthHeaders(),
            body: JSON.stringify({ items: currentList }),
          });
          if (fbRes.ok || (fbRes.status >= 400 && fbRes.status < 500)) res = fbRes;
        } catch (_) {}
      }

      const data = await res.json();
      if (res.ok && data.success) {
        const updatedList = Array.isArray(data.data) ? data.data : currentList;
        setSiteContent((prev) => ({
          ...(prev || {}),
          subcategories: updatedList,
        }));
        invalidateSubcategoriesCache(updatedList);
        showToast(`${normalizedMain} display order saved and published live.`, 'success');
        fetchContent({ silent: true });
        return true;
      }

      setSiteContent((prev) => ({
        ...(prev || {}),
        subcategories: previousList,
      }));
      showToast(data.message || `Failed to save ${normalizedMain} order. Previous order preserved.`, 'error');
      fetchContent({ silent: true });
      return false;
    } catch (err) {
      setSiteContent((prev) => ({
        ...(prev || {}),
        subcategories: previousList,
      }));
      showToast(`Error saving ${normalizedMain} order. Previous order preserved.`, 'error');
      return false;
    } finally {
      setSavingSubcategorySection(null);
    }
  };

  const handleToggleContentItem = async (type, index, field = 'active') => {
    try {
      const currentList = [...(siteContent?.[type] || [])];
      if (!currentList[index]) return;

      currentList[index] = {
        ...currentList[index],
        [field]: !currentList[index][field],
        id: currentList[index].id || currentList[index]._id || `item-${Date.now()}-${index}`,
      };

      // Optimistically update React state immediately for instant response
      setSiteContent((prev) => ({
        ...prev,
        [type]: currentList,
      }));

      const res = await fetch(`${API_BASE_URL}/api/content/${type}`, {
        method: 'PUT',
        headers: getAuthHeaders(),
        body: JSON.stringify({ items: currentList }),
      });

      const data = await res.json();
      if (res.ok && data.success) {
        showToast('Status toggled.', 'success');
        if (Array.isArray(data.data)) {
          setSiteContent((prev) => ({
            ...prev,
            [type]: data.data,
          }));
        }
        if (type === 'subcategories') {
          invalidateSubcategoriesCache(Array.isArray(data.data) ? data.data : currentList);
        }
        if (type === 'heroSlides') {
          revalidateSiteContentCache().catch(() => {});
        }
        fetchContent({ silent: true });
      } else {
        showToast(data.message || 'Toggle failed', 'error');
        fetchContent();
      }
    } catch (err) {
      showToast('Error updating status', 'error');
    }
  };

  const handleDeleteContentItem = (type, index) => {
    const item = siteContent?.[type]?.[index];
    setDeleteModalConfig({
      isOpen: true,
      type: 'contentItem',
      sectionKey: type,
      index,
      id: item?.id || item?._id || item?.key,
      title: item?.title || item?.label || item?.text || 'Item',
    });
  };

  // =========================================================================
  // BOTTOM BANNER HANDLER
  // =========================================================================
  const handleSaveBottomBanner = async (bannerPayload, targetSection = 'VEYN-SELECTS') => {
    try {
      setIsSaving(true);
      const sectionKey = targetSection === 'VEYN-OBJECTS' ? 'bottomBannerObjects' : 'bottomBanner';
      const res = await fetch(`${API_BASE_URL}/api/content/${sectionKey}`, {
        method: 'PUT',
        headers: getAuthHeaders(),
        body: JSON.stringify(bannerPayload),
      });

      const data = await res.json();
      if (res.ok && data.success) {
        const savedBanner = data.data || bannerPayload;
        setSiteContent((prev) => ({
          ...(prev || {}),
          [sectionKey]: savedBanner,
        }));
        invalidateBottomBannerCache(targetSection);
        seedBottomBannerCache(targetSection, savedBanner);
        await revalidateSiteContentCache().catch(() => {});
        showToast(
          `${targetSection === 'VEYN-OBJECTS' ? 'VEYN-OBJECTS' : 'VEYN-SELECTS'} campaign banner saved live.`,
          'success'
        );
        fetchContent({ silent: true });
        return { ok: true, data: savedBanner };
      } else {
        const msg = data.message || 'Save failed';
        showToast(msg, 'error');
        return { ok: false, message: msg };
      }
    } catch (err) {
      showToast('Error saving banner', 'error');
      return { ok: false, message: err?.message || 'Error saving banner' };
    } finally {
      setIsSaving(false);
    }
  };

  // =========================================================================
  // PROMOTIONAL BANNERS HANDLER (After New Arrivals)
  // =========================================================================
  const handleSavePromotionalBanners = async (nextBannersList) => {
    try {
      setIsSaving(true);
      const bodyPayload = JSON.stringify({
        items: Array.isArray(nextBannersList) ? nextBannersList : [],
      });
      let res = null;
      try {
        res = await fetch(`${API_BASE_URL}/api/content/promotionalBanners`, {
          method: 'PUT',
          headers: getAuthHeaders(),
          body: bodyPayload,
        });
      } catch (_) {
        res = null;
      }

      if (!res || (!res.ok && (res.status >= 500 || res.status === 404))) {
        try {
          const fbRes = await fetch('/api/content/promotionalBanners', {
            method: 'PUT',
            headers: getAuthHeaders(),
            body: bodyPayload,
          });
          if (fbRes.ok || (fbRes.status >= 400 && fbRes.status < 500)) {
            res = fbRes;
          }
        } catch (_) {}
      }

      if (!res) {
        const msg = 'Unable to reach server while updating promotional banners.';
        showToast(msg, 'error');
        return { ok: false, message: msg };
      }

      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        const savedList = Array.isArray(data.data) ? data.data : nextBannersList;
        savedList.forEach((b) => {
          [b?.desktopImage, b?.mobileImage].forEach((u) => {
            const clean = String(u || '').trim();
            if (clean) unsavedMediaUrlsRef.current.delete(clean);
          });
        });
        setSiteContent((prev) => ({
          ...(prev || {}),
          promotionalBanners: savedList,
        }));
        invalidatePromotionalBannersCache();
        seedPromotionalBannersCache(savedList);
        await revalidateSiteContentCache().catch(() => {});
        showToast('Promotional banners updated and published live.', 'success');
        fetchContent({ silent: true });
        return { ok: true, data: savedList };
      }

      const msg = data?.message || 'Failed to save promotional banners.';
      showToast(msg, 'error');
      return { ok: false, message: msg };
    } catch (err) {
      const msg = err?.message || 'Error saving promotional banners.';
      showToast(msg, 'error');
      return { ok: false, message: msg };
    } finally {
      setIsSaving(false);
    }
  };

  // =========================================================================
  // MEDIA FILE HANDLERS
  // =========================================================================
  const handleDeleteMedia = (filename) => {
    setDeleteModalConfig({
      isOpen: true,
      type: 'media',
      id: filename,
      title: filename,
    });
  };

  // Confirm Delete Handler (Routes to Product, ContentItem, or Media)
  const handleConfirmDelete = async () => {
    const { type, id, sectionKey, index } = deleteModalConfig;
    try {
      setIsSaving(true);

      if (type === 'product') {
        const res = await fetch(`${API_BASE_URL}/api/products/${id}`, {
          method: 'DELETE',
          headers: getAuthHeaders(),
        });
        const data = await res.json();
        if (res.ok && data.success) {
          invalidateCachedProduct();
          invalidateProductsCache();
          revalidateProductCache([id]).catch(() => {});
          showToast('Product deleted from inventory.', 'success');
          fetchProducts();
          fetchOverview();
        } else {
          showToast(data.message || 'Delete failed', 'error');
        }
      } else if (type === 'contentItem') {
        let currentList = [...(siteContent?.[sectionKey] || [])];
        if (typeof index === 'number' && index >= 0 && index < currentList.length) {
          currentList.splice(index, 1);
        } else if (id) {
          currentList = currentList.filter(
            (item) => (item.id || item._id || item.key) !== id
          );
        }

        // Optimistically update React state immediately so the item vanishes with 0ms delay!
        setSiteContent((prev) => ({
          ...prev,
          [sectionKey]: currentList,
        }));

        const res = await fetch(`${API_BASE_URL}/api/content/${sectionKey}`, {
          method: 'PUT',
          headers: getAuthHeaders(),
          body: JSON.stringify({ items: currentList }),
        });
        const data = await res.json();
        if (res.ok && data.success) {
          showToast('Item deleted from section.', 'success');
          if (Array.isArray(data.data)) {
            setSiteContent((prev) => ({
              ...prev,
              [sectionKey]: data.data,
            }));
          }
          if (sectionKey === 'subcategories') {
            invalidateSubcategoriesCache(Array.isArray(data.data) ? data.data : currentList);
          }
          if (sectionKey === 'heroSlides' || sectionKey === 'promotionalBanners') {
            if (sectionKey === 'promotionalBanners') {
              invalidatePromotionalBannersCache();
              seedPromotionalBannersCache(Array.isArray(data.data) ? data.data : currentList);
            }
            revalidateSiteContentCache().catch(() => {});
          }
          fetchContent({ silent: true });
        } else {
          showToast(data.message || 'Delete failed', 'error');
          fetchContent();
        }
      } else if (type === 'media') {
        const res = await fetch(`${API_BASE_URL}/api/upload/${encodeURIComponent(id)}`, {
          method: 'DELETE',
          headers: getAuthHeaders(),
        });
        const data = await res.json();
        if (res.ok && data.success) {
          showToast('Media file deleted.', 'success');
          fetchMediaFiles();
        } else {
          showToast(data.message || 'Delete failed', 'error');
        }
      }
    } catch (err) {
      showToast('Error deleting item', 'error');
    } finally {
      setIsSaving(false);
      setDeleteModalConfig({ isOpen: false, type: '', id: null, index: -1, title: '', sectionKey: '' });
    }
  };

  // Authentication Guards
  if (isLoading) {
    return (
      <div className="admin-loading-screen">
        <div className="admin-loading-spinner" />
        <p className="admin-loading-text">AUTHENTICATING ADMINISTRATOR ACCESS...</p>
      </div>
    );
  }

  if (!isAuthenticated || !user || user.role !== 'admin') {
    return (
      <div className="admin-access-denied">
        <div className="admin-denied-card">
          <span className="admin-denied-badge">403 FORBIDDEN</span>
          <h1 className="admin-denied-heading">RESTRICTED SECTOR</h1>
          <p className="admin-denied-sub">
            The VEYNCORE Administration Command Center is reserved strictly for authorized syndicate personnel.
          </p>
          <div className="admin-denied-buttons">
            <Link href="/" className="admin-btn admin-btn--outline">
              BACK TO STOREFRONT
            </Link>
            <button
              type="button"
              className="admin-btn admin-btn--black"
              onClick={() => openAuthModal && openAuthModal('login')}
            >
              ADMINISTRATOR SIGN IN
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="admin-app">
      {/* Toast Notification */}
      <AdminToast toast={toast} />

      {/* Top Navbar */}
      <AdminTopBar
        user={user}
        mobileMenuOpen={mobileMenuOpen}
        setMobileMenuOpen={setMobileMenuOpen}
      />

      {/* Main Layout (Sidebar + Modular Content Views) */}
      <div className="admin-layout">
        <AdminSidebar
          activeTab={activeTab}
          setActiveTab={setActiveTab}
          mobileMenuOpen={mobileMenuOpen}
          setMobileMenuOpen={setMobileMenuOpen}
          metrics={{
            ...metrics,
            promoBannersCount: Array.isArray(siteContent?.promotionalBanners)
              ? siteContent.promotionalBanners.length
              : 0,
          }}
          mediaCount={mediaFiles.length}
          onSeedCatalog={handleSeedCatalog}
          onSeedContent={handleSeedContent}
          onSignOut={() => {
            logout();
            router.push('/');
          }}
        />

        <main className="admin-main">
          {activeTab === 'overview' && (
            <AdminOverview
              metrics={metrics}
              products={products}
              siteContent={siteContent}
              onAddProduct={handleOpenAddProduct}
              onNavigateTab={(tab) => {
                setActiveTab(tab);
                if (tab === 'media') fetchMediaFiles();
              }}
            />
          )}

          {activeTab === 'whatsappOrders' && (
            <AdminWhatsAppOrders
              metrics={metrics}
              getAuthHeaders={getAuthHeaders}
            />
          )}

          {activeTab === 'products' && (
            <AdminProducts
              products={products}
              loading={loadingProducts}
              onAddProduct={handleOpenAddProduct}
              onEditProduct={handleOpenEditProduct}
              onDeleteProduct={handleDeleteProduct}
              onToggleStock={handleToggleStock}
              onPublishNow={handlePublishProductNow}
            />
          )}

          {activeTab === 'launchSale' && (
            <AdminLaunchSale
              launchSales={launchSales}
              products={products}
              loading={loadingLaunchSales}
              onRefresh={fetchLaunchSales}
              onCreateSale={handleCreateLaunchSale}
              onUpdateSale={handleUpdateLaunchSale}
              onToggleStatus={handleToggleLaunchSaleStatus}
              onDeleteSale={handleDeleteLaunchSale}
              isSaving={isSaving}
            />
          )}

          {activeTab === 'coupons' && (
            <AdminCoupons
              coupons={coupons}
              subcategories={siteContent?.subcategories || []}
              products={products}
              loading={loadingCoupons}
              onRefresh={() => {
                fetchCoupons();
                fetchContent({ silent: true });
                fetchProducts();
              }}
              onCreateCoupon={handleCreateCoupon}
              onUpdateCoupon={handleUpdateCoupon}
              onToggleStatus={handleToggleCouponStatus}
              onDeleteCoupon={handleDeleteCoupon}
              onPreviewMarketing={handlePreviewCouponMarketing}
              isSaving={isSaving}
            />
          )}

          {activeTab === 'subcategories' && (
            <AdminSubcategories
              subcategories={siteContent?.subcategories || []}
              loading={loadingContent}
              isSaving={isSaving}
              savingSection={savingSubcategorySection}
              onRefresh={fetchContent}
              onAddItem={(mainCategory) => handleOpenItemModal('subcategories', false, -1, { mainCategory })}
              onEditItem={(idx) => handleOpenItemModal('subcategories', true, idx)}
              onDeleteItem={(idx) => handleDeleteContentItem('subcategories', idx)}
              onToggleItem={(idx, field) => handleToggleContentItem('subcategories', idx, field)}
              onSaveSortOrders={handleSaveSubcategorySortOrders}
            />
          )}

          {activeTab === 'hero' && (
            <AdminHeroSlides
              heroSlides={siteContent?.heroSlides || []}
              loading={loadingContent}
              onRefresh={fetchContent}
              onAddSlide={() => handleOpenItemModal('heroSlides', false)}
              onEditSlide={(idx) => handleOpenItemModal('heroSlides', true, idx)}
              onDeleteSlide={(idx) => handleDeleteContentItem('heroSlides', idx)}
              onToggleSlide={(idx, field) => handleToggleContentItem('heroSlides', idx, field)}
            />
          )}

          {activeTab === 'promotionalBanners' && (
            <AdminPromotionalBanners
              banners={siteContent?.promotionalBanners || []}
              subcategories={siteContent?.subcategories || []}
              products={products || []}
              loading={loadingContent}
              isSaving={isSaving}
              onRefresh={fetchContent}
              onSaveBanners={handleSavePromotionalBanners}
              onRequestDelete={(idx, title) =>
                setDeleteModalConfig({
                  isOpen: true,
                  type: 'contentItem',
                  sectionKey: 'promotionalBanners',
                  index: idx,
                  id:
                    siteContent?.promotionalBanners?.[idx]?.id ||
                    siteContent?.promotionalBanners?.[idx]?._id,
                  title: title || 'Promotional Banner',
                })
              }
              onTrackSessionUpload={handleTrackSessionUpload}
              onRemoveSessionUpload={handleRemoveSessionUpload}
            />
          )}

          {activeTab === 'announcements' && (
            <AdminAnnouncements
              announcements={siteContent?.announcements || []}
              loading={loadingContent}
              onRefresh={fetchContent}
              onAddAnnouncement={() => handleOpenItemModal('announcements', false)}
              onEditAnnouncement={(idx) => handleOpenItemModal('announcements', true, idx)}
              onDeleteAnnouncement={(idx) => handleDeleteContentItem('announcements', idx)}
              onToggleAnnouncement={(idx, field) => handleToggleContentItem('announcements', idx, field)}
            />
          )}

          {activeTab === 'bottomBanner' && (
            <AdminBottomBanner
              initialSection="VEYN-SELECTS"
              bannerData={siteContent?.bottomBanner}
              bannerDataObjects={siteContent?.bottomBannerObjects}
              subcategories={siteContent?.subcategories || []}
              products={products || []}
              onSaveBanner={handleSaveBottomBanner}
              isSaving={isSaving}
            />
          )}

          {activeTab === 'objectsBanner' && (
            <AdminBottomBanner
              initialSection="VEYN-OBJECTS"
              bannerData={siteContent?.bottomBanner}
              bannerDataObjects={siteContent?.bottomBannerObjects}
              subcategories={siteContent?.subcategories || []}
              products={products || []}
              onSaveBanner={handleSaveBottomBanner}
              isSaving={isSaving}
            />
          )}

          {activeTab === 'users' && (
            <AdminUsers
              users={usersList}
              loading={loadingUsers}
              onRefresh={fetchUsers}
            />
          )}

          {activeTab === 'subscribers' && (
            <AdminSubscribers
              token={token}
              showToast={showToast}
            />
          )}
        </main>
      </div>

      {/* Modular Modals */}
      <ProductModal
        isOpen={isProductModalOpen}
        onClose={handleCloseProductModal}
        editingProduct={editingProduct}
        formData={productFormData}
        setFormData={setProductFormData}
        onSubmit={handleSaveProduct}
        isSaving={isSaving}
        submitError={productSubmitError}
        onClearSubmitError={() => setProductSubmitError('')}
        siteContent={siteContent}
        products={products}
        onTrackSessionUpload={handleTrackSessionUpload}
        onRemoveSessionUpload={handleRemoveSessionUpload}
      />

      <ItemModal
        isOpen={isItemModalOpen}
        onClose={() => {
          const orphaned = Array.from(unsavedMediaUrlsRef.current);
          unsavedMediaUrlsRef.current.clear();
          if (orphaned.length > 0) {
            cleanupOrphanedSessionUrls(orphaned);
          }
          setIsItemModalOpen(false);
        }}
        config={itemModalConfig}
        formData={itemFormData}
        setFormData={setItemFormData}
        onSubmit={handleSaveContentItem}
        isSaving={isSaving}
        siteContent={siteContent}
        products={products}
        onTrackSessionUpload={handleTrackSessionUpload}
        onRemoveSessionUpload={handleRemoveSessionUpload}
      />

      <DeleteConfirmModal
        isOpen={deleteModalConfig.isOpen}
        onClose={() =>
          setDeleteModalConfig({ isOpen: false, type: '', id: null, index: -1, title: '', sectionKey: '' })
        }
        onConfirm={handleConfirmDelete}
        title={deleteModalConfig.title}
        message={`Are you sure you want to permanently delete "${deleteModalConfig.title}"?`}
        isDeleting={isSaving}
      />
    </div>
  );
}
