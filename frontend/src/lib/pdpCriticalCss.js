/**
 * Zero-specificity (:where) critical CSS for Product Details Page and its streaming skeleton.
 * Keeps initial paint and Next.js loading.jsx transitions fully styled from frame 0 before
 * route CSS chunks finish downloading, while never overriding ProductDetail.css / Skeleton CSS.
 */

const PDP_SHARED_LAYOUT_CSS = `
:where(.product-page){width:100%;min-height:100vh;background-color:#ffffff;color:#111111;padding-bottom:44px;box-sizing:border-box;}
:where(.product-page__container){max-width:1360px;margin:0 auto;padding:0 24px;box-sizing:border-box;}
:where(.product-layout){display:grid;grid-template-columns:minmax(0,1.15fr) minmax(0,0.85fr);gap:56px;align-items:start;padding-top:24px;}
:where(.product-layout__media,.product-layout__info){width:100%;min-width:0;box-sizing:border-box;}
@media (max-width:991px){
  :where(.product-page__container){padding:0 20px;}
  :where(.product-layout){grid-template-columns:1fr;gap:28px;padding-top:16px;}
}
@media (max-width:768px){
  :where(.product-page){padding-bottom:32px;}
  :where(.product-page__container){padding:0 8px;}
  :where(.product-layout){grid-template-columns:1fr;gap:22px;padding-top:8px;}
  :where(.product-layout__media){padding:0 8px;box-sizing:border-box;}
  :where(.product-layout__info){padding:0 6px;box-sizing:border-box;}
}
`;

export const PDP_SKELETON_CRITICAL_CSS = `
${PDP_SHARED_LAYOUT_CSS}
@keyframes pdp-shimmer{0%{background-position:-200% 0;}100%{background-position:200% 0;}}
:where(.pdp-skeleton__gallery){position:sticky;top:calc(var(--navbar-height,56px) + var(--maincat-height,44px) + var(--subcat-height,41px) + 12px);display:flex;flex-direction:column;gap:16px;width:100%;}
:where(.pdp-skeleton__main-image){width:100%;aspect-ratio:3/4;background:linear-gradient(90deg,#f6f6f6 25%,#eeeeee 50%,#f6f6f6 75%);background-size:200% 100%;animation:pdp-shimmer 1.5s infinite ease-in-out;border-radius:4px;}
:where(.pdp-skeleton__thumbs){display:flex;gap:10px;overflow:hidden;}
:where(.pdp-skeleton__thumb){flex:0 0 calc((100% - 40px)/5);aspect-ratio:3/4;background:#f6f6f6;border-radius:3px;}
:where(.pdp-skeleton__info){display:flex;flex-direction:column;width:100%;}
:where(.pdp-skeleton__vendor){width:110px;height:16px;background:#f3f3f3;border-radius:2px;margin-bottom:8px;}
:where(.pdp-skeleton__title){width:82%;max-width:420px;height:32px;background:linear-gradient(90deg,#f6f6f6 25%,#eeeeee 50%,#f6f6f6 75%);background-size:200% 100%;animation:pdp-shimmer 1.5s infinite ease-in-out;border-radius:4px;margin-bottom:14px;}
:where(.pdp-skeleton__price-row){display:flex;align-items:baseline;gap:12px;margin-bottom:20px;}
:where(.pdp-skeleton__price){width:120px;height:24px;background:#f3f3f3;border-radius:3px;}
:where(.pdp-skeleton__compare){width:76px;height:18px;background:#f3f3f3;border-radius:3px;}
:where(.pdp-skeleton__note){width:220px;height:14px;background:#f6f6f6;border-radius:2px;margin-bottom:16px;}
:where(.pdp-skeleton__divider){width:100%;height:1px;background:#e5e5e5;margin:0 0 24px;}
:where(.pdp-skeleton__size-header){display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;}
:where(.pdp-skeleton__size-label){width:76px;height:16px;background:#f3f3f3;border-radius:2px;}
:where(.pdp-skeleton__size-chart-btn){width:96px;height:14px;background:#f6f6f6;border-radius:2px;}
:where(.pdp-skeleton__sizes){display:flex;gap:8px;flex-wrap:nowrap;margin-bottom:24px;}
:where(.pdp-skeleton__size-box){flex:1;max-width:72px;height:44px;background:#f6f6f6;border:1px solid #eeeeee;border-radius:4px;}
:where(.pdp-skeleton__actions){display:flex;flex-direction:column;gap:12px;margin-bottom:28px;}
:where(.pdp-skeleton__cart-row){display:flex;gap:12px;width:100%;}
:where(.pdp-skeleton__stepper){width:116px;height:52px;flex:0 0 auto;background:#f6f6f6;border:1px solid #eeeeee;border-radius:4px;}
:where(.pdp-skeleton__btn){width:100%;height:52px;border-radius:4px;background:linear-gradient(90deg,#f6f6f6 25%,#eeeeee 50%,#f6f6f6 75%);background-size:200% 100%;animation:pdp-shimmer 1.5s infinite ease-in-out;}
:where(.pdp-skeleton__btn--add){flex:1 1 0%;min-width:0;}
:where(.pdp-skeleton__btn--wa){height:52px;background:#eef5f0;}
:where(.pdp-skeleton__delivery-card){width:100%;height:155px;border:1px solid #e5e5e5;border-radius:2px;background:#fafafa;margin-bottom:24px;}
:where(.pdp-skeleton__accordions){display:flex;flex-direction:column;border-top:1px solid #e5e5e5;margin-bottom:18px;}
:where(.pdp-skeleton__accordion-item){width:100%;height:50px;border-bottom:1px solid #e5e5e5;background:#ffffff;}
@media (max-width:991px){:where(.pdp-skeleton__gallery){position:static;}}
@media (max-width:768px){
  :where(.pdp-skeleton__thumbs){display:none;}
  :where(.pdp-skeleton__sizes){gap:6px;}
  :where(.pdp-skeleton__size-box){height:42px;}
  :where(.pdp-skeleton__delivery-card){height:145px;margin-bottom:20px;}
}
`;

export const PDP_CRITICAL_LAYOUT_CSS = `
${PDP_SHARED_LAYOUT_CSS}
:where(.product-gallery){position:sticky;top:calc(var(--navbar-height,56px) + var(--maincat-height,44px) + var(--subcat-height,41px) + 12px);display:flex;flex-direction:column;gap:16px;}
:where(.product-gallery__viewer){position:relative;width:100%;aspect-ratio:3/4;background-color:#f6f6f6;border-radius:4px;overflow:hidden;user-select:none;}
:where(.product-gallery__track){position:relative;width:100%;height:100%;}
:where(.product-gallery__slide){display:none;position:absolute;inset:0;width:100%;height:100%;overflow:hidden;}
:where(.product-gallery__slide--active){display:block;}
:where(.product-gallery__shimmer){position:absolute;inset:0;z-index:0;background:linear-gradient(90deg,#f6f6f6 25%,#ececec 50%,#f6f6f6 75%);background-size:200% 100%;pointer-events:none;}
:where(.product-gallery__preview-image){position:absolute;inset:0;z-index:1;display:block;width:100%;height:100%;max-width:100%;object-fit:cover;object-position:center top;pointer-events:none;}
:where(.product-gallery__main-image){position:absolute;inset:0;z-index:2;display:block;width:100%;height:100%;max-width:100%;object-fit:cover;object-position:center top;}
:where(.product-gallery__main-image--pending-preview){opacity:0;}
:where(.product-gallery__main-video){position:absolute;inset:0;display:block;width:100%;height:100%;object-fit:cover;object-position:center;background-color:#f6f6f6;}
:where(.product-gallery__badge){position:absolute;top:14px;left:14px;z-index:4;display:inline-flex;align-items:center;gap:6px;padding:5px 10px;background-color:#000000;color:#ffffff;font-size:10px;font-weight:700;line-height:1;letter-spacing:0.12em;text-transform:uppercase;border-radius:2px;white-space:nowrap;}
:where(.product-gallery__badge svg){width:9px;height:9px;display:block;flex-shrink:0;}
:where(.product-gallery__counter){position:absolute;top:14px;right:14px;z-index:4;background-color:rgba(0,0,0,0.76);color:#ffffff;font-size:11px;font-weight:600;padding:4px 10px;border-radius:20px;}
:where(.product-gallery__arrow){position:absolute;top:50%;transform:translateY(-50%);z-index:4;width:42px;height:42px;border-radius:50%;background-color:rgba(0,0,0,0.85);color:#ffffff;border:none;display:flex;align-items:center;justify-content:center;}
:where(.product-gallery__arrow--prev){left:14px;}
:where(.product-gallery__arrow--next){right:14px;}
:where(.product-gallery__zoom-btn){position:absolute;bottom:14px;right:14px;z-index:4;width:38px;height:38px;border-radius:50%;background-color:rgba(255,255,255,0.9);color:#000000;border:1px solid rgba(0,0,0,0.08);display:flex;align-items:center;justify-content:center;}
:where(.product-gallery__thumbnails){display:flex;gap:10px;overflow-x:auto;padding-bottom:4px;}
:where(.product-gallery__thumb){position:relative;flex:0 0 calc((100% - 40px)/5);aspect-ratio:3/4;padding:0;border:1.5px solid transparent;border-radius:3px;background-color:#f7f7f7;overflow:hidden;}
:where(.product-gallery__thumb-image){display:block;width:100%;height:100%;object-fit:cover;object-position:center top;}
:where(.product-gallery__mobile-share-btn){display:none;}
:where(.product-details){display:flex;flex-direction:column;}
:where(.product-details__vendor){font-size:13px;font-weight:600;letter-spacing:0.12em;text-transform:uppercase;color:#111111;margin-bottom:8px;}
:where(.product-details__title){font-size:26px;font-weight:700;letter-spacing:0.04em;text-transform:uppercase;color:#000000;line-height:1.25;margin:0 0 14px;}
:where(.product-details__pricing){display:flex;align-items:baseline;flex-wrap:nowrap;gap:12px;margin-bottom:20px;white-space:nowrap;}
:where(.product-details__sale-price){font-size:20px;font-weight:700;color:#000000;letter-spacing:0.02em;white-space:nowrap;}
:where(.product-details__compare-price){font-size:15px;color:#888888;text-decoration:line-through;white-space:nowrap;}
:where(.product-details__discount-badge){background-color:#dc2626;color:#ffffff;font-size:10px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;padding:3px 8px;border-radius:2px;}
:where(.product-details__tax-note){font-size:12px;color:#777777;margin:0 0 16px;}
:where(.product-details__divider){border:0;height:1px;background-color:#e5e5e5;margin:0 0 24px;}
:where(.product-color-selector,.product-size-selector){margin-bottom:24px;}
:where(.product-color-selector__header,.product-size-selector__header){display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;}
:where(.product-color-options){display:flex;flex-wrap:wrap;gap:8px;}
:where(.product-color-swatch){display:inline-flex;align-items:center;justify-content:center;gap:8px;min-width:72px;height:44px;padding:0 14px;background-color:#ffffff;color:#000000;border:1.5px solid #000000;border-radius:4px;font-size:13px;font-weight:700;text-transform:uppercase;}
:where(.product-color-swatch--active){background-color:#000000;color:#ffffff;}
:where(.product-color-swatch__dot){width:13px;height:13px;border-radius:50%;flex-shrink:0;}
:where(.product-size-chart-btn){background:none;border:none;display:inline-flex;align-items:center;gap:6px;font-size:11px;font-weight:700;text-transform:uppercase;color:#000000;padding:4px 0;}
:where(.product-size-options){display:flex;flex-wrap:nowrap;gap:8px;width:100%;}
:where(.product-size-swatch){flex:1;min-width:0;max-width:72px;height:44px;padding:0 4px;background-color:#ffffff;color:#000000;border:1.5px solid #000000;border-radius:4px;font-size:13px;font-weight:700;display:flex;align-items:center;justify-content:center;white-space:nowrap;box-sizing:border-box;}
:where(.product-size-swatch--active){background-color:#000000;color:#ffffff;}
:where(.product-actions){display:flex;flex-direction:column;gap:12px;margin-bottom:28px;}
:where(.product-cart-row){display:flex;align-items:stretch;gap:12px;width:100%;}
:where(.product-quantity-stepper){display:inline-flex;align-items:center;border:1.5px solid #000000;border-radius:4px;height:52px;background-color:#ffffff;flex:0 0 auto;box-sizing:border-box;}
:where(.product-quantity-stepper__btn){width:40px;height:100%;background:none;border:none;font-size:16px;font-weight:600;color:#000000;display:flex;align-items:center;justify-content:center;}
:where(.product-quantity-stepper__value){min-width:38px;text-align:center;font-size:13px;font-weight:700;color:#000000;}
:where(.product-btn){width:100%;height:52px;border-radius:4px;font-size:13.5px;font-weight:700;text-transform:uppercase;display:flex;align-items:center;justify-content:center;gap:10px;box-sizing:border-box;}
:where(.product-btn--add){flex:1 1 0%;min-width:0;background-color:#000000;color:#ffffff;border:1.5px solid #000000;}
:where(.product-btn--whatsapp){background-color:#25D366;color:#ffffff;border:1.5px solid #25D366;padding:0 20px;}
:where(.product-btn__whatsapp-icon){width:22px;height:22px;flex-shrink:0;display:inline-block;}
:where(.estimated-delivery){width:100%;background-color:#ffffff;border:1px solid #e5e5e5;border-radius:2px;padding:18px 20px;margin-bottom:24px;box-sizing:border-box;--ed-icon-size:38px;--ed-icon-half:19px;}
:where(.estimated-delivery__header){display:flex;align-items:center;justify-content:space-between;flex-wrap:nowrap;gap:8px 14px;padding-bottom:14px;margin-bottom:16px;border-bottom:1px solid #f0f0f0;}
:where(.estimated-delivery__heading){margin:0;font-size:11.5px;font-weight:800;letter-spacing:0.12em;text-transform:uppercase;color:#111111;white-space:nowrap;}
:where(.estimated-delivery__range){margin:0;font-size:13.5px;font-weight:700;letter-spacing:0.02em;color:#111111;white-space:nowrap;}
:where(.estimated-delivery__steps){list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));align-items:start;}
:where(.estimated-delivery__step){position:relative;display:flex;flex-direction:column;align-items:center;text-align:center;min-width:0;padding:0 6px;}
:where(.estimated-delivery__connector){position:absolute;top:var(--ed-icon-half);left:calc(50% + var(--ed-icon-half) + 6px);right:calc(-50% + var(--ed-icon-half) + 6px);height:0;border-top:1.5px dashed #cfcfcf;transform:translateY(-50%);pointer-events:none;z-index:1;}
:where(.estimated-delivery__icon-wrap){position:relative;z-index:2;width:var(--ed-icon-size);height:var(--ed-icon-size);border-radius:50%;display:flex;align-items:center;justify-content:center;margin-bottom:10px;background-color:#ffffff;border:1px solid #d4d4d4;box-sizing:border-box;flex-shrink:0;}
:where(.estimated-delivery__icon-wrap--current){background-color:#111111;border-color:#111111;color:#ffffff;}
:where(.estimated-delivery__icon){width:17px;height:17px;display:block;}
:where(.estimated-delivery__label){font-size:12px;font-weight:600;color:#111111;line-height:1.25;margin-bottom:3px;}
:where(.estimated-delivery__date){font-size:11px;font-weight:500;color:#717171;line-height:1.35;}
:where(.product-accordions){border-top:1px solid #e5e5e5;margin-bottom:18px;}
:where(.product-accordion-item){border-bottom:1px solid #e5e5e5;}
:where(.product-accordion__header){width:100%;background:none;border:none;padding:16px 0;display:flex;justify-content:space-between;align-items:center;text-align:left;}
:where(.product-accordion__title){font-size:13px;font-weight:600;letter-spacing:0.08em;text-transform:uppercase;color:#000000;}
:where(.product-accordion__icon){display:flex;align-items:center;justify-content:center;flex-shrink:0;}
:where(.product-accordion__icon svg){width:16px;height:16px;display:block;}
:where(.product-accordion__panel){display:grid;grid-template-rows:0fr;opacity:0;visibility:hidden;}
:where(.product-accordion__panel--open){grid-template-rows:1fr;opacity:1;visibility:visible;}
:where(.product-accordion__panel-inner){overflow:hidden;min-height:0;}
:where(.product-share){display:flex;align-items:center;gap:14px;}
:where(.product-share__label){font-size:11px;font-weight:700;letter-spacing:0.1em;text-transform:uppercase;color:#888888;}
:where(.product-share__links){display:flex;align-items:center;gap:8px;}
:where(.product-share__btn){width:34px;height:34px;border-radius:50%;border:1px solid #e0e0e0;display:flex;align-items:center;justify-content:center;}
:where(.product-share__btn svg){width:16px;height:16px;display:block;}
:where(.product-related){margin-top:30px;}
:where(.product-related__header){margin-bottom:28px;}
:where(.product-related__heading){font-size:20px;font-weight:800;letter-spacing:0.08em;text-transform:uppercase;color:#000000;margin:0 0 10px;}
:where(.product-related__bar){width:40px;height:2px;background-color:#000000;}
:where(.product-related__grid){display:grid;grid-template-columns:repeat(4,1fr);gap:16px;}
:where(.product-related-card){display:flex;flex-direction:column;}
:where(.product-related-card__media){position:relative;display:block;width:100%;aspect-ratio:3/4;background-color:#f7f7f7;border-radius:3px;overflow:hidden;}
:where(.product-related-card__image){width:100%;height:100%;object-fit:cover;object-position:center top;display:block;}
:where(.product-related-card__badge){position:absolute;top:10px;left:10px;background-color:#000000;color:#ffffff;font-size:0.72rem;font-weight:700;padding:4px 8px;border-radius:2px;display:inline-flex;align-items:center;gap:4px;}
@media (max-width:991px){
  :where(.product-gallery){position:static;}
  :where(.product-related__grid){grid-template-columns:repeat(2,1fr);gap:12px;}
}
@media (min-width:1200px){:where(.product-details__title){font-size:30px;}}
@media (max-width:768px){
  :where(.product-gallery__track){display:flex;flex-direction:row;overflow-x:auto;overflow-y:hidden;scroll-snap-type:x mandatory;-webkit-overflow-scrolling:touch;overscroll-behavior-x:contain;scrollbar-width:none;touch-action:pan-x pan-y pinch-zoom;}
  :where(.product-gallery__slide){position:relative;flex:0 0 100%;width:100%;min-width:100%;height:100%;display:block;scroll-snap-align:start;scroll-snap-stop:always;overflow:hidden;}
  :where(.product-gallery__thumbnails,.product-gallery__arrow,.product-gallery__zoom-btn){display:none;}
  :where(.product-gallery__mobile-share-btn){display:flex;position:absolute;top:14px;right:14px;z-index:5;width:38px;height:38px;align-items:center;justify-content:center;background:transparent;border:none;color:#111111;}
  :where(.product-gallery__mobile-share-btn svg){width:20px;height:20px;display:block;}
  :where(.product-gallery__counter){top:auto;right:auto;bottom:14px;left:14px;background-color:rgba(255,255,255,0.72);backdrop-filter:blur(4px);-webkit-backdrop-filter:blur(4px);color:#111111;font-size:13px;padding:5px 12px;border-radius:4px;}
  :where(.product-size-options){gap:6px;}
  :where(.product-size-swatch){height:42px;font-size:12.5px;padding:0 2px;}
  :where(.estimated-delivery){padding:14px 12px 15px;margin-bottom:20px;--ed-icon-size:32px;--ed-icon-half:16px;}
  :where(.estimated-delivery__header){padding:0 2px 11px;margin-bottom:14px;gap:8px;}
  :where(.estimated-delivery__heading){font-size:11px;letter-spacing:0.09em;}
  :where(.estimated-delivery__range){font-size:12.5px;}
  :where(.estimated-delivery__step){padding:0 4px;}
  :where(.estimated-delivery__connector){left:calc(50% + var(--ed-icon-half) + 5px);right:calc(-50% + var(--ed-icon-half) + 5px);}
  :where(.estimated-delivery__icon-wrap){margin-bottom:8px;}
  :where(.estimated-delivery__icon){width:14px;height:14px;}
  :where(.estimated-delivery__label){font-size:11px;margin-bottom:2px;}
  :where(.estimated-delivery__date){font-size:10.5px;line-height:1.3;white-space:nowrap;}
  :where(.product-accordions){margin-bottom:12px;}
  :where(.product-related){margin-top:22px;}
}
`;
