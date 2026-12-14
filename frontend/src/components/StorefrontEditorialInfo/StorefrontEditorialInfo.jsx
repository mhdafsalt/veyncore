import React from 'react';
import Link from 'next/link';
import './StorefrontEditorialInfo.css';

const CONTENT_BY_SECTION = {
  'VEYN-SELECTS': {
    eyebrow: 'VEYNCORE · IDENTITY RUNS DEEP.',
    heading: 'VEYN-SELECTS — Curated Contemporary Denim & Fashion',
    lead: 'VEYNCORE is a curated fashion and lifestyle brand offering distinctive contemporary styles, carefully selected fashion pieces and accessories.',
    detail:
      'VEYN-SELECTS is our curated collection of distinctive fashion pieces, including baggy, straight, wide, bootcut, and cargo denim alongside contemporary tops—selected for design, individuality, and quality.',
    facts: [
      {
        label: 'Ordering & Payments',
        value: 'WhatsApp Checkout with UPI / Prepaid or Cash on Delivery (COD ₹50 fee)',
      },
      {
        label: 'Shipping Across India',
        value: 'Free shipping in Kerala (PINs 67, 68, 69) · ₹50 outside Kerala · 3–7 day delivery',
      },
      {
        label: 'Return Policy',
        value: '7-day damaged, defective, or incorrect item policy with unedited unboxing video',
      },
    ],
    links: [
      { href: '/collections/all-drops', label: 'All Selects Drops' },
      { href: '/veyn-objects', label: 'Explore VEYN-OBJECTS' },
      { href: '/collections/launch-sale', label: 'Launch Sale' },
      { href: '/pages/about', label: 'About VEYNCORE & FAQ' },
      { href: '/pages/shipping-policy', label: 'Shipping Policy' },
    ],
  },
  'VEYN-OBJECTS': {
    eyebrow: 'VEYNCORE · IDENTITY RUNS DEEP.',
    heading: 'VEYN-OBJECTS — Curated Watches, Shades & Lifestyle Accessories',
    lead: 'VEYN-OBJECTS is VEYNCORE’s curated collection of lifestyle objects and accessories, featuring watches, shades, and statement additions chosen to complement everyday styling.',
    detail:
      'Each piece is selected for distinct design, wearable versatility, and individuality. Shades also support optional Zipper (+₹50) and Brand Kit (+₹200) add-on accessories.',
    facts: [
      {
        label: 'Ordering & Payments',
        value: 'WhatsApp Checkout with UPI / Prepaid or Cash on Delivery (COD ₹50 fee)',
      },
      {
        label: 'Shipping Across India',
        value: 'Free shipping in Kerala (PINs 67, 68, 69) · ₹50 outside Kerala · 3–7 day delivery',
      },
      {
        label: 'Support & Returns',
        value: 'Direct support on WhatsApp (+91 94463 91166) · 7-day unboxing-verified exchange policy',
      },
    ],
    links: [
      { href: '/collections/objects-drops', label: 'All Objects Drops' },
      { href: '/', label: 'Explore VEYN-SELECTS' },
      { href: '/collections/launch-sale', label: 'Launch Sale' },
      { href: '/pages/about', label: 'About VEYNCORE & FAQ' },
      { href: '/pages/contact', label: 'Contact Support' },
    ],
  },
};

export default function StorefrontEditorialInfo({ section = 'VEYN-SELECTS' }) {
  const copy = CONTENT_BY_SECTION[section] || CONTENT_BY_SECTION['VEYN-SELECTS'];

  return (
    <section
      className="vc-editorial-band"
      aria-label={`${section} brand overview`}
    >
      <div className="vc-editorial-inner">
        <div className="vc-editorial-copy">
          <p className="vc-editorial-eyebrow">{copy.eyebrow}</p>
          <h1 className="vc-editorial-heading">{copy.heading}</h1>
          <p className="vc-editorial-text">{copy.lead}</p>
          <p className="vc-editorial-text vc-editorial-text--muted">{copy.detail}</p>
        </div>

        <div className="vc-editorial-facts">
          {copy.facts.map((fact) => (
            <div key={fact.label} className="vc-editorial-fact">
              <h2 className="vc-editorial-fact-label">{fact.label}</h2>
              <p className="vc-editorial-fact-value">{fact.value}</p>
            </div>
          ))}
        </div>

        <nav className="vc-editorial-links" aria-label="Collection and policy links">
          {copy.links.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              prefetch={false}
              className="vc-editorial-link"
            >
              {item.label}
            </Link>
          ))}
        </nav>
      </div>
    </section>
  );
}
