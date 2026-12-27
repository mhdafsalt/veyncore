import SiteContent from '../models/content.model.js';
import Subcategory from '../models/subcategory.model.js';
import {
  getCachedResponse,
  setCachedResponse,
  invalidateContentCaches,
  invalidateCouponCaches,
} from '../utils/responseCache.js';
import { getSafeErrorMessage, logSecurityEvent } from '../utils/securityUtils.js';

const PUBLIC_CONTENT_SECTIONS = new Set([
  'announcements',
  'subcategories',
  'heroSlides',
  'swipeCategories',
  'bottomBanner',
  'bottomBannerObjects',
  'promotionalBanners',
]);

const EDITABLE_CONTENT_SECTIONS = new Set([
  'announcements',
  'subcategories',
  'heroSlides',
  'swipeCategories',
  'bottomBanner',
  'bottomBannerObjects',
  'promotionalBanners',
]);

const isSafeNavigationUrl = (raw) => {
  const val = String(raw || '').trim();
  if (!val) return true;
  if (val.length > 500 || /[<>"'`\\]/.test(val)) return false;
  return /^(\/(?!\/)|#|https?:\/\/)/i.test(val);
};

// Initial empty content structure (no hardcoded static default content)
const DEFAULT_CONTENT = {
  key: 'main_site_content',
  announcements: [],
  subcategories: [],
  heroSlides: [],
  swipeCategories: [],
  promotionalBanners: [],
  bottomBanner: {
    galleryImages: [],
    imageDesktop: '',
    imageMobile: '',
    altText: '',
    buttonLink: '',
    headingEnabled: true,
    headingText: 'THE VEYN EDIT.',
    active: false,
  },
  bottomBannerObjects: {
    galleryImages: [],
    imageDesktop: '',
    imageMobile: '',
    altText: '',
    buttonLink: '',
    headingEnabled: true,
    headingText: 'THE VEYN EDIT.',
    active: false,
  },
};

/**
 * Identify fixed-position default categories (1 = HOME, 2 = ALL DROPS) per mainCategory.
 */
const getLockedSubcategoryPosition = (item) => {
  const idNorm = String(item?.id || '').trim().toLowerCase();
  const labelNorm = String(item?.label || '')
    .replace(/⚡|⚡️/g, '')
    .trim()
    .toUpperCase();
  if (idNorm === 'home' || labelNorm === 'HOME') return 1;
  if (idNorm === 'all-drops' || idNorm === 'all-drops-obj' || labelNorm === 'ALL DROPS') return 2;
  return null;
};

/**
 * Parse numeric sortOrder safely without silently overwriting valid numeric strings.
 */
const parseSortOrder = (value, fallback = 0) => {
  if (value === '' || value === null || value === undefined) return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};

/**
 * Stably sort subcategories with HOME (1) and ALL DROPS (2) locked first,
 * followed by remaining categories in ascending numeric sortOrder.
 */
const sortSubcategoriesList = (list = []) =>
  [...list]
    .map((item, idx) => ({ item, idx }))
    .sort((a, b) => {
      const lockA = getLockedSubcategoryPosition(a.item);
      const lockB = getLockedSubcategoryPosition(b.item);
      const tierA = lockA ?? 3;
      const tierB = lockB ?? 3;
      if (tierA !== tierB) return tierA - tierB;

      const orderA = parseSortOrder(a.item?.sortOrder, Number.MAX_SAFE_INTEGER);
      const orderB = parseSortOrder(b.item?.sortOrder, Number.MAX_SAFE_INTEGER);
      if (orderA !== orderB) return orderA - orderB;
      return a.idx - b.idx;
    })
    .map(({ item }) => item);

/**
 * GET /api/content
 * Retrieve current dynamic site content (auto-creates empty structure if none exists)
 */
export const getContent = async (req, res) => {
  try {
    const cacheKey = 'content:all';
    let contentObj = getCachedResponse(cacheKey);
    if (!contentObj) {
      const [initialContent, atlasSubs] = await Promise.all([
        SiteContent.findOne({ key: 'main_site_content' }).lean(),
        Subcategory.find({}).sort({ sortOrder: 1, _id: 1 }).lean().catch(() => null),
      ]);
      let content = initialContent;

      if (!content) {
        const created = await SiteContent.create(DEFAULT_CONTENT);
        content = created.toObject ? created.toObject() : created;
      }

      contentObj = { ...content };

      // Reflect subcategories from MongoDB Atlas subcategories collection (returns all for admin)
      if (atlasSubs && atlasSubs.length > 0) {
        contentObj.subcategories = sortSubcategoriesList(atlasSubs);
      } else if (Array.isArray(contentObj.subcategories)) {
        contentObj.subcategories = sortSubcategoriesList(contentObj.subcategories);
      }
      if (Array.isArray(contentObj.promotionalBanners)) {
        contentObj.promotionalBanners = [...contentObj.promotionalBanners]
          .map((item, idx) => ({ item, idx }))
          .sort((a, b) => {
            const ordA = Number.isFinite(Number(a.item?.displayOrder)) ? Number(a.item.displayOrder) : a.idx;
            const ordB = Number.isFinite(Number(b.item?.displayOrder)) ? Number(b.item.displayOrder) : b.idx;
            return ordA !== ordB ? ordA - ordB : a.idx - b.idx;
          })
          .map(({ item }) => item);
      } else {
        contentObj.promotionalBanners = [];
      }
      setCachedResponse(cacheKey, contentObj, 30 * 1000);
    }

    res.set('Cache-Control', 'public, max-age=15, s-maxage=30, stale-while-revalidate=60');
    return res.status(200).json({
      success: true,
      data: contentObj,
    });
  } catch (error) {
    console.error('[Content Controller] Error fetching content:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to retrieve site content.',
      error: getSafeErrorMessage(error, 'CONTENT_FETCH_ERROR'),
    });
  }
};

/**
 * GET /api/content/:section
 * Retrieve specific public section (strictly allowlisted; blocks select:false private fields like shippingSender)
 */
export const getSectionContent = async (req, res) => {
  try {
    const section = String(req.params?.section || '').trim();
    if (!PUBLIC_CONTENT_SECTIONS.has(section)) {
      if (section.toLowerCase().includes('sender')) {
        logSecurityEvent('warn', 'RESTRICTED_CONTENT_SECTION_PROBE', req, { section });
      }
      return res.status(404).json({
        success: false,
        message: 'Section not found.',
      });
    }
    const activeOnly = req.query.activeOnly === 'true';
    const cacheKey = `content:section:${section}:${activeOnly ? 'active' : 'all'}`;
    let sectionData = getCachedResponse(cacheKey);

    if (sectionData === null) {
      if (section === 'subcategories') {
        const query = activeOnly ? { active: true } : {};
        const atlasSubcategories = await Subcategory.find(query)
          .sort({ sortOrder: 1, _id: 1 })
          .lean()
          .catch(() => null);

        if (atlasSubcategories && atlasSubcategories.length > 0) {
          sectionData = sortSubcategoriesList(atlasSubcategories);
        } else {
          const content = await SiteContent.findOne({ key: 'main_site_content' })
            .select('subcategories')
            .lean();
          const raw = content?.subcategories ?? DEFAULT_CONTENT.subcategories;
          const filtered = activeOnly ? raw.filter((s) => s.active !== false) : raw;
          sectionData = sortSubcategoriesList(filtered);
        }
      } else if (section === 'promotionalBanners') {
        const content = await SiteContent.findOne({ key: 'main_site_content' })
          .select('promotionalBanners')
          .lean();
        const raw = Array.isArray(content?.promotionalBanners) ? content.promotionalBanners : [];
        const sorted = [...raw]
          .map((item, idx) => ({ item, idx }))
          .sort((a, b) => {
            const ordA = Number.isFinite(Number(a.item?.displayOrder)) ? Number(a.item.displayOrder) : a.idx;
            const ordB = Number.isFinite(Number(b.item?.displayOrder)) ? Number(b.item.displayOrder) : b.idx;
            return ordA !== ordB ? ordA - ordB : a.idx - b.idx;
          })
          .map(({ item }) => item);
        sectionData = activeOnly
          ? sorted.filter((b) => b && b.isActive !== false && (b.desktopImage || b.mobileImage))
          : sorted;
      } else {
        const content = await SiteContent.findOne({ key: 'main_site_content' })
          .select(section)
          .lean();
        sectionData = content?.[section] !== undefined ? content[section] : DEFAULT_CONTENT[section];
      }

      if (sectionData === undefined) {
        return res.status(404).json({
          success: false,
          message: `Section "${section}" not found.`,
        });
      }
      setCachedResponse(cacheKey, sectionData, 30 * 1000);
    }

    res.set('Cache-Control', 'public, max-age=15, s-maxage=30, stale-while-revalidate=60');
    return res.status(200).json({
      success: true,
      section,
      data: sectionData,
    });
  } catch (error) {
    console.error('[Content Controller] Error fetching section:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to retrieve section content.',
      error: getSafeErrorMessage(error, 'CONTENT_SECTION_FETCH_ERROR'),
    });
  }
};

/**
 * PUT /api/content/:section
 * Admin only: Update specific allowlisted section of site content
 */
export const updateSectionContent = async (req, res) => {
  try {
    const section = String(req.params?.section || '').trim();
    if (!EDITABLE_CONTENT_SECTIONS.has(section)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid or non-editable content section.',
      });
    }
    const bodyData = req.body;

    let content = await SiteContent.findOne({ key: 'main_site_content' });
    if (!content) {
      content = await SiteContent.create(DEFAULT_CONTENT);
    }

    // Determine payload format: array items can arrive as { items: [...] }, [ ... ], or { [section]: [...] }
    let sectionData = bodyData;
    if (bodyData && typeof bodyData === 'object') {
      if (Array.isArray(bodyData.items)) {
        sectionData = bodyData.items;
      } else if (Array.isArray(bodyData[section])) {
        sectionData = bodyData[section];
      }
    }

    let syncedSubcategoriesResponse = null;

    // Validate and sanitize if array section
    if (section === 'announcements') {
      const list = Array.isArray(sectionData) ? sectionData : [];
      sectionData = list
        .filter((item) => item && (item.text || item.id))
        .map((item, idx) => ({
          id: String(item.id || item._id || `ann-${Date.now()}-${idx}`),
          text: String(item.text || '').trim(),
          active: item.active !== false,
          sortOrder: typeof item.sortOrder === 'number' ? item.sortOrder : idx,
        }));
    } else if (section === 'subcategories') {
      const list = Array.isArray(sectionData) ? sectionData : [];
      let existingAtlasDocs = [];
      try {
        existingAtlasDocs = await Subcategory.find({}).lean();
      } catch (_) {}

      const existingByObjectId = new Map();
      const existingByMainAndId = new Map();
      existingAtlasDocs.forEach((doc) => {
        if (doc._id) existingByObjectId.set(String(doc._id), doc);
        const mainCat = doc.mainCategory === 'VEYN-OBJECTS' ? 'VEYN-OBJECTS' : 'VEYN-SELECTS';
        if (doc.id) existingByMainAndId.set(`${mainCat}::${doc.id}`, doc);
        if (doc.slug) existingByMainAndId.set(`${mainCat}::${doc.slug}`, doc);
      });

      const preparedSubcategories = list
        .filter((item) => item && (item.label || item.id))
        .map((item, idx) => {
          const mainCategory = item.mainCategory === 'VEYN-OBJECTS' ? 'VEYN-OBJECTS' : 'VEYN-SELECTS';
          const rawId = String(item.id || item._id || `sub-${Date.now()}-${idx}`).trim();
          const matchedDoc =
            (item._id && existingByObjectId.get(String(item._id))) ||
            existingByMainAndId.get(`${mainCategory}::${rawId}`) ||
            null;

          const labelUpper = String(item.label || '').trim().toUpperCase();
          const lockedPos = getLockedSubcategoryPosition({ id: rawId, label: labelUpper });

          const fallbackOrder =
            matchedDoc && matchedDoc.sortOrder !== undefined && matchedDoc.sortOrder !== null
              ? parseSortOrder(matchedDoc.sortOrder, idx + 3)
              : idx + 3;

          let resolvedSortOrder = parseSortOrder(item.sortOrder, fallbackOrder);
          const rawExplicitSort =
            item.sortOrder !== undefined && item.sortOrder !== null && item.sortOrder !== ''
              ? Number(item.sortOrder)
              : null;
          const existingSort =
            matchedDoc && matchedDoc.sortOrder !== undefined && matchedDoc.sortOrder !== null
              ? parseSortOrder(matchedDoc.sortOrder, lockedPos !== null ? lockedPos : 3)
              : null;
          const sortModifiedOrNew =
            !matchedDoc ||
            matchedDoc.mainCategory !== mainCategory ||
            (existingSort !== null && resolvedSortOrder !== existingSort);

          if (lockedPos !== null) {
            // Preserve existing DB value if untouched on an unrelated save; enforce 1/2 if new or updated
            const untouchedExisting =
              matchedDoc &&
              existingSort !== null &&
              resolvedSortOrder === existingSort;
            resolvedSortOrder = untouchedExisting ? resolvedSortOrder : lockedPos;
          } else if (sortModifiedOrNew && resolvedSortOrder < 3) {
            return {
              _validationError: `Positions 1 and 2 are locked for HOME and ALL DROPS. Sort Order for "${labelUpper || rawId}" in ${mainCategory} must be 3 or higher.`,
            };
          } else if (!matchedDoc && rawExplicitSort !== null && Number.isFinite(rawExplicitSort) && rawExplicitSort < 3) {
            return {
              _validationError: `Positions 1 and 2 are locked for HOME and ALL DROPS. Sort Order for "${labelUpper || rawId}" in ${mainCategory} must be 3 or higher.`,
            };
          }

          return {
            _matchedObjectId: matchedDoc?._id || null,
            _lockedPos: lockedPos,
            _sortChanged: sortModifiedOrNew,
            id: rawId,
            slug: String(item.slug || matchedDoc?.slug || rawId).trim(),
            parentCategory: mainCategory,
            mainCategory,
            label: labelUpper,
            href: String(item.href || '#').trim(),
            image: String(item.image || '').trim(),
            isGlow: Boolean(item.isGlow),
            sortOrder: resolvedSortOrder,
            active: item.active !== false,
          };
        });

      const invalidSortEntry = preparedSubcategories.find((entry) => entry._validationError);
      if (invalidSortEntry) {
        return res.status(400).json({
          success: false,
          message: invalidSortEntry._validationError,
        });
      }

      // Enforce unique sortOrder (>= 3) per mainCategory for non-locked subcategories
      const occupiedByMain = {
        'VEYN-SELECTS': new Map(),
        'VEYN-OBJECTS': new Map(),
      };
      for (const entry of preparedSubcategories) {
        if (entry._lockedPos !== null) continue;
        const mainMap = occupiedByMain[entry.mainCategory];
        const existingEntry = mainMap.get(entry.sortOrder);
        if (existingEntry && (entry._sortChanged || existingEntry._sortChanged)) {
          return res.status(400).json({
            success: false,
            message: `Duplicate Sort Order ${entry.sortOrder} in ${entry.mainCategory}: already assigned to "${existingEntry.label || existingEntry.id}". Each category must have a unique Sort Order starting from 3.`,
          });
        }
        if (!existingEntry || entry._sortChanged) {
          mainMap.set(entry.sortOrder, entry);
        }
      }

      const sortedPrepared = sortSubcategoriesList(preparedSubcategories);
      sectionData = sortedPrepared.map(
        ({ _matchedObjectId, _lockedPos, _sortChanged, ...embeddedFields }) => embeddedFields
      );

      // Non-destructive targeted sync to MongoDB Subcategory collection (preserves existing _id & timestamps)
      try {
        const retainedObjectIds = new Set();
        const bulkOps = [];

        sortedPrepared.forEach((entry) => {
          const { _matchedObjectId, _lockedPos, _sortChanged, ...docFields } = entry;
          if (_matchedObjectId) {
            retainedObjectIds.add(String(_matchedObjectId));
            bulkOps.push({
              updateOne: {
                filter: { _id: _matchedObjectId },
                update: { $set: docFields },
              },
            });
          } else {
            bulkOps.push({
              insertOne: {
                document: docFields,
              },
            });
          }
        });

        existingAtlasDocs.forEach((existingDoc) => {
          if (existingDoc._id && !retainedObjectIds.has(String(existingDoc._id))) {
            bulkOps.push({
              deleteOne: {
                filter: { _id: existingDoc._id },
              },
            });
          }
        });

        if (bulkOps.length > 0) {
          await Subcategory.bulkWrite(bulkOps, { ordered: false });
        }

        const atlasAfterSync = await Subcategory.find({}).sort({ sortOrder: 1, _id: 1 }).lean();
        syncedSubcategoriesResponse = sortSubcategoriesList(atlasAfterSync);
      } catch (syncErr) {
        console.error('[Content Controller] Error syncing subcategories to MongoDB Atlas:', syncErr);
      }
    } else if (section === 'heroSlides') {
      const list = Array.isArray(sectionData) ? sectionData : [];
      const existingSlidesById = new Map();
      if (Array.isArray(content?.heroSlides)) {
        content.heroSlides.forEach((slide) => {
          const slideId = String(slide?.id || slide?._id || '').trim();
          if (slideId) existingSlidesById.set(slideId, slide);
        });
      }

      sectionData = list
        .filter((item) => item && (item.desktopImage || item.mobileImage || item.image || item.id))
        .map((item, idx) => {
          const resolvedId = String(item.id || item._id || `slide-${Date.now()}-${idx}`).trim();
          const existingSlide = existingSlidesById.get(resolvedId) || null;
          const nextDesktopImage =
            item.desktopImage !== undefined
              ? String(item.desktopImage || '').trim()
              : String(existingSlide?.desktopImage || '').trim();
          const nextMobileImage =
            item.mobileImage !== undefined
              ? String(item.mobileImage || '').trim()
              : String(existingSlide?.mobileImage || '').trim();
          const rawLegacyImage =
            item.image !== undefined
              ? String(item.image || '').trim()
              : String(existingSlide?.image || '').trim();
          const fallbackLegacyImage = rawLegacyImage || nextDesktopImage || nextMobileImage;

          return {
            id: resolvedId,
            targetSection: item.targetSection === 'VEYN-OBJECTS' ? 'VEYN-OBJECTS' : 'VEYN-SELECTS',
            title: String(item.title || '').trim(),
            subtitle: String(item.subtitle || '').trim(),
            tag: String(item.tag || '').trim(),
            desktopImage: nextDesktopImage,
            mobileImage: nextMobileImage,
            image: fallbackLegacyImage,
            href: isSafeNavigationUrl(item.href) ? String(item.href || '/collections/all-drops').trim() : '/collections/all-drops',
            description: String(item.description || '').trim(),
            sortOrder: typeof item.sortOrder === 'number' ? item.sortOrder : idx,
            active: item.active !== false,
          };
        })
        .filter((slide) => slide.desktopImage || slide.mobileImage || slide.image);
    } else if (section === 'swipeCategories') {
      const list = Array.isArray(sectionData) ? sectionData : [];
      sectionData = list
        .filter((item) => item && (item.key || item.label || item.id))
        .map((item, idx) => ({
          id: String(item.id || item._id || `swp-${Date.now()}-${idx}`),
          targetSection: item.targetSection === 'VEYN-OBJECTS' ? 'VEYN-OBJECTS' : 'VEYN-SELECTS',
          key: String(item.key || '').trim().toLowerCase(),
          label: String(item.label || '').trim(),
          image: String(item.image || '').trim(),
          collectionPath: isSafeNavigationUrl(item.collectionPath)
            ? String(item.collectionPath || '/collections/all-drops').trim()
            : '/collections/all-drops',
          sortOrder: typeof item.sortOrder === 'number' ? item.sortOrder : idx,
          active: item.active !== false,
        }));
    } else if (section === 'bottomBanner' || section === 'bottomBannerObjects') {
      const fallbackAlt = section === 'bottomBannerObjects' ? 'VEYN-OBJECTS Campaign' : 'VEYNCORE Campaign';
      const obj = sectionData && typeof sectionData === 'object' ? sectionData : {};

      const ALLOWED_DEST_TYPES = new Set(['none', 'selects', 'objects', 'custom']);
      const isValidBannerUrl = (raw) => {
        const val = String(raw || '').trim();
        if (!val) return false;
        return /^(\/(?!\/)|https?:\/\/|data:image\/)/i.test(val);
      };
      const isValidInternalDestPath = (raw) => {
        const val = String(raw || '').trim();
        if (!val || val.length > 300) return false;
        if (/\s/.test(val) || /[<>"'`\\]/.test(val)) return false;
        return /^\/(?!\/)/.test(val);
      };

      const hasGalleryPayload = Array.isArray(obj.galleryImages);
      let normalizedGallery = [];

      if (hasGalleryPayload) {
        const sortedInput = [...obj.galleryImages]
          .map((item, idx) => ({
            rawImage: typeof item === 'string' ? item : item?.image,
            rawDestType: typeof item === 'object' && item !== null ? item.destinationType : 'none',
            rawDestPath: typeof item === 'object' && item !== null ? item.destinationPath : '',
            rawDestLabel: typeof item === 'object' && item !== null ? item.destinationLabel : '',
            order:
              typeof item === 'object' && item !== null && Number.isFinite(Number(item.order))
                ? Number(item.order)
                : idx,
            idx,
          }))
          .sort((a, b) => (a.order !== b.order ? a.order - b.order : a.idx - b.idx));

        const seenUrls = new Set();
        for (const entry of sortedInput) {
          const url = String(entry.rawImage || '').trim();
          if (!url) continue;
          if (!isValidBannerUrl(url)) {
            return res.status(400).json({
              success: false,
              message: `Invalid gallery image URL: "${url}". Please upload or enter a valid image URL.`,
            });
          }
          if (seenUrls.has(url)) {
            return res.status(400).json({
              success: false,
              message: 'Duplicate gallery images are not allowed. Each image in the gallery must be unique.',
            });
          }
          seenUrls.add(url);

          const rawType = String(entry.rawDestType || 'none').trim().toLowerCase();
          const destType = ALLOWED_DEST_TYPES.has(rawType) ? rawType : 'none';
          const destPath = String(entry.rawDestPath || '').trim();
          const destLabel = String(entry.rawDestLabel || '').trim();

          if (destType !== 'none') {
            if (!isValidInternalDestPath(destPath)) {
              return res.status(400).json({
                success: false,
                message: `Invalid destination route for gallery image #${normalizedGallery.length + 1}. Destinations must be a valid internal route starting with "/".`,
              });
            }
          }

          normalizedGallery.push({
            image: url,
            order: normalizedGallery.length,
            destinationType: destType === 'none' || !destPath ? 'none' : destType,
            destinationPath: destType === 'none' ? '' : destPath,
            destinationLabel: destType === 'none' ? '' : destLabel,
          });
        }

        if (normalizedGallery.length < 4) {
          return res.status(400).json({
            success: false,
            message: `Minimum 4 gallery images are required (currently ${normalizedGallery.length}). Please upload ${4 - normalizedGallery.length} more image(s).`,
          });
        }

        if (normalizedGallery.length > 5) {
          return res.status(400).json({
            success: false,
            message: 'Maximum 5 gallery images are allowed.',
          });
        }
      } else if (Array.isArray(content?.[section]?.galleryImages)) {
        normalizedGallery = content[section].galleryImages;
      }

      if (obj.headingText !== undefined && obj.headingText !== null && typeof obj.headingText !== 'string') {
        return res.status(400).json({
          success: false,
          message: 'Banner heading text must be a valid string.',
        });
      }

      const existingDesktop = String(content?.[section]?.imageDesktop || '').trim();
      const existingMobile = String(content?.[section]?.imageMobile || '').trim();
      const existingButtonLink = String(content?.[section]?.buttonLink || '').trim();
      const existingHeadingEnabled =
        content?.[section]?.headingEnabled !== undefined
          ? Boolean(content[section].headingEnabled)
          : true;
      const existingHeadingText =
        content?.[section]?.headingText !== undefined && content?.[section]?.headingText !== null
          ? String(content[section].headingText).trim()
          : 'THE VEYN EDIT.';

      const nextHeadingEnabled =
        obj.headingEnabled !== undefined ? Boolean(obj.headingEnabled) : existingHeadingEnabled;
      const nextHeadingText =
        obj.headingText !== undefined && obj.headingText !== null
          ? String(obj.headingText).trim()
          : existingHeadingText;

      if (nextHeadingText.length > 120) {
        return res.status(400).json({
          success: false,
          message: 'Banner heading text must be 120 characters or fewer.',
        });
      }

      sectionData = {
        galleryImages: normalizedGallery,
        imageDesktop: obj.imageDesktop !== undefined ? String(obj.imageDesktop || '').trim() : existingDesktop,
        imageMobile: obj.imageMobile !== undefined ? String(obj.imageMobile || '').trim() : existingMobile,
        altText: String(obj.altText || fallbackAlt).trim(),
        buttonLink: obj.buttonLink !== undefined ? String(obj.buttonLink || '').trim() : existingButtonLink,
        headingEnabled: nextHeadingEnabled,
        headingText: nextHeadingText,
        active: obj.active !== false,
      };
    } else if (section === 'promotionalBanners') {
      const list = Array.isArray(sectionData) ? sectionData : [];
      const existingById = new Map();
      if (Array.isArray(content?.promotionalBanners)) {
        content.promotionalBanners.forEach((b) => {
          const bid = String(b?.id || b?._id || '').trim();
          if (bid) existingById.set(bid, b);
        });
      }

      const isValidImgUrl = (raw) => {
        const val = String(raw || '').trim();
        if (!val) return false;
        return /^(\/(?!\/)|https?:\/\/|data:image\/)/i.test(val);
      };

      const isValidBtnLink = (raw) => {
        const val = String(raw || '').trim();
        if (!val) return true;
        if (val.length > 500 || /[<>"'`\\]/.test(val)) return false;
        return /^(\/(?!\/)|#|https?:\/\/)/i.test(val);
      };

      const ALLOWED_POSITIONS = new Set([
        'center center',
        'center top',
        'center 25%',
        'center bottom',
        'left center',
        'right center',
      ]);

      const prepared = [];
      for (let idx = 0; idx < list.length; idx += 1) {
        const item = list[idx];
        if (!item || typeof item !== 'object') continue;
        const resolvedId = String(item.id || item._id || `promo-${Date.now()}-${idx}`).trim();
        const existingItem = existingById.get(resolvedId) || null;

        const nextDesktop =
          item.desktopImage !== undefined
            ? String(item.desktopImage || '').trim()
            : String(existingItem?.desktopImage || '').trim();
        const nextMobile =
          item.mobileImage !== undefined
            ? String(item.mobileImage || '').trim()
            : String(existingItem?.mobileImage || '').trim();

        if (!nextDesktop && !nextMobile) {
          return res.status(400).json({
            success: false,
            message: `Promotional banner #${idx + 1} requires at least a desktop or mobile image.`,
          });
        }
        if ((nextDesktop && !isValidImgUrl(nextDesktop)) || (nextMobile && !isValidImgUrl(nextMobile))) {
          return res.status(400).json({
            success: false,
            message: `Promotional banner #${idx + 1} contains an invalid image URL.`,
          });
        }

        const nextHeading = String(item.heading !== undefined ? item.heading : existingItem?.heading || '').trim();
        const nextDesc = String(item.description !== undefined ? item.description : existingItem?.description || '').trim();
        const nextBtnText = String(item.buttonText !== undefined ? item.buttonText : existingItem?.buttonText || '').trim();
        const nextBtnLink = String(item.buttonLink !== undefined ? item.buttonLink : existingItem?.buttonLink || '').trim();

        if (nextHeading.length > 140) {
          return res.status(400).json({
            success: false,
            message: 'Promotional banner heading must be 140 characters or fewer.',
          });
        }
        if (nextDesc.length > 400) {
          return res.status(400).json({
            success: false,
            message: 'Promotional banner description must be 400 characters or fewer.',
          });
        }
        if (nextBtnText.length > 60) {
          return res.status(400).json({
            success: false,
            message: 'Promotional banner CTA button text must be 60 characters or fewer.',
          });
        }
        if (!isValidBtnLink(nextBtnLink)) {
          return res.status(400).json({
            success: false,
            message: 'Promotional banner CTA destination URL must start with "/", "#", "http://", or "https://".',
          });
        }

        const rawDeskPos = String(item.desktopPosition || existingItem?.desktopPosition || 'center center').trim().toLowerCase();
        const rawMobPos = String(item.mobilePosition || existingItem?.mobilePosition || 'center center').trim().toLowerCase();
        const parsedOrder = Number(item.displayOrder);

        prepared.push({
          _origIdx: idx,
          id: resolvedId,
          desktopImage: nextDesktop,
          mobileImage: nextMobile,
          heading: nextHeading,
          description: nextDesc,
          buttonText: nextBtnText,
          buttonLink: nextBtnLink,
          desktopPosition: ALLOWED_POSITIONS.has(rawDeskPos) ? rawDeskPos : 'center center',
          mobilePosition: ALLOWED_POSITIONS.has(rawMobPos) ? rawMobPos : 'center center',
          isActive: item.isActive !== undefined ? Boolean(item.isActive) : item.active !== undefined ? Boolean(item.active) : true,
          displayOrder: Number.isFinite(parsedOrder) ? parsedOrder : idx,
        });
      }

      prepared.sort((a, b) =>
        a.displayOrder !== b.displayOrder ? a.displayOrder - b.displayOrder : a._origIdx - b._origIdx
      );
      sectionData = prepared.map(({ _origIdx, ...fields }) => fields);
    }

    content[section] = sectionData;
    content.markModified(section);
    await content.save();
    invalidateContentCaches();
    if (section === 'subcategories') {
      invalidateCouponCaches();
    }

    return res.status(200).json({
      success: true,
      message: `Section "${section}" updated successfully.`,
      data: section === 'subcategories' && syncedSubcategoriesResponse ? syncedSubcategoriesResponse : content[section],
    });
  } catch (error) {
    console.error(`[Content Controller] Error updating section "${req.params?.section}":`, error);
    return res.status(500).json({
      success: false,
      message: 'Failed to update site content section.',
      error: getSafeErrorMessage(error, 'CONTENT_UPDATE_ERROR'),
    });
  }
};

/**
 * POST /api/content/seed
 * Admin only: Reset / Seed content to factory defaults
 */
export const seedContent = async (req, res) => {
  try {
    await SiteContent.deleteMany({});
    const content = await SiteContent.create(DEFAULT_CONTENT);
    invalidateContentCaches();

    return res.status(200).json({
      success: true,
      message: 'Site content seeded successfully to defaults.',
      data: content,
    });
  } catch (error) {
    console.error('[Content Controller] Error seeding content:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to seed site content.',
      error: getSafeErrorMessage(error, 'CONTENT_SEED_ERROR'),
    });
  }
};

export default {
  getContent,
  getSectionContent,
  updateSectionContent,
  seedContent,
};
