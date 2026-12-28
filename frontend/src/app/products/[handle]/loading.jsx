import React from 'react';
import StoreHeader from '@/components/StoreHeader/StoreHeader';
import Footer from '@/components/Footer/Footer';
import { PDP_SKELETON_CRITICAL_CSS } from '@/lib/pdpCriticalCss';
import './ProductDetailSkeleton.css';

/**
 * Instant streaming loading state for Product Details Page.
 * Inlines zero-specificity critical skeleton CSS so the very first visible frame
 * is properly styled even before external route CSS chunks finish downloading.
 */
export default function ProductDetailLoading() {
  return (
    <main className="product-page-wrapper">
      <style dangerouslySetInnerHTML={{ __html: PDP_SKELETON_CRITICAL_CSS }} />
      {/* 1. Header with active category placeholder */}
      <StoreHeader initialCategory="VEYN-SELECTS" />

      {/* 2. Instant Zero-CLS Product Skeleton */}
      <div className="product-page pdp-skeleton">
        <div className="product-page__container">
          <div className="product-layout">
            {/* Left Column: Media Gallery Skeleton */}
            <div className="product-layout__media">
              <div className="pdp-skeleton__gallery">
                <div className="pdp-skeleton__main-image" />
                <div className="pdp-skeleton__thumbs">
                  <div className="pdp-skeleton__thumb" />
                  <div className="pdp-skeleton__thumb" />
                  <div className="pdp-skeleton__thumb" />
                  <div className="pdp-skeleton__thumb" />
                  <div className="pdp-skeleton__thumb" />
                </div>
              </div>
            </div>

            {/* Right Column: Details Skeleton */}
            <div className="product-layout__info">
              <div className="pdp-skeleton__info">
                <div className="pdp-skeleton__vendor" />
                <div className="pdp-skeleton__title" />
                <div className="pdp-skeleton__price-row">
                  <div className="pdp-skeleton__price" />
                  <div className="pdp-skeleton__compare" />
                </div>
                <div className="pdp-skeleton__note" />
                <div className="pdp-skeleton__divider" />

                {/* Size Selector Skeleton */}
                <div className="pdp-skeleton__size-header">
                  <div className="pdp-skeleton__size-label" />
                  <div className="pdp-skeleton__size-chart-btn" />
                </div>
                <div className="pdp-skeleton__sizes">
                  <div className="pdp-skeleton__size-box" />
                  <div className="pdp-skeleton__size-box" />
                  <div className="pdp-skeleton__size-box" />
                  <div className="pdp-skeleton__size-box" />
                  <div className="pdp-skeleton__size-box" />
                </div>

                {/* Actions Skeleton */}
                <div className="pdp-skeleton__actions">
                  <div className="pdp-skeleton__cart-row">
                    <div className="pdp-skeleton__stepper" />
                    <div className="pdp-skeleton__btn pdp-skeleton__btn--add" />
                  </div>
                  <div className="pdp-skeleton__btn pdp-skeleton__btn--wa" />
                </div>

                {/* Estimated Delivery Placeholder */}
                <div className="pdp-skeleton__delivery-card" />

                {/* Accordions Skeleton */}
                <div className="pdp-skeleton__accordions">
                  <div className="pdp-skeleton__accordion-item" />
                  <div className="pdp-skeleton__accordion-item" />
                  <div className="pdp-skeleton__accordion-item" />
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* 3. Footer */}
      <Footer />
    </main>
  );
}
