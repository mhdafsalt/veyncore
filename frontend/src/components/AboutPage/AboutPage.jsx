'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import StoreHeader from '@/components/StoreHeader/StoreHeader';
import Footer from '@/components/Footer/Footer';
import { WHATSAPP_NUMBER } from '@/lib/constants';
import {
  FaWhatsapp,
  FaChevronDown,
  FaArrowRight,
  FaCheckCircle,
  FaLayerGroup,
  FaRulerCombined,
  FaTruck,
  FaUndoAlt,
  FaShieldAlt,
} from 'react-icons/fa';
import './AboutPage.css';

/**
 * FAQ Data for AEO (Answer Engine Optimization) & User Navigation
 * Answers are concise, factual, and strictly based on verified website features.
 */
const FAQS = [
  {
    id: 'faq-1',
    question: 'What is VEYNCORE?',
    answer:
      'VEYNCORE is an independent online fashion store in India, bringing together contemporary streetwear, everyday essentials and carefully curated fashion pieces. Built around individuality, self-expression and modern aesthetics, we aim to make distinctive fashion accessible to those who define their own style.',
  },
  {
    id: 'faq-2',
    question: 'What type of clothing does VEYNCORE offer?',
    answer:
      'VEYNCORE offers a curated selection of contemporary streetwear and everyday fashion, featuring oversized T-shirts, relaxed-fit baggy pants, straight-fit denim, bootcut trousers and other distinctive clothing pieces. Through VEYN-SELECTS, we bring together thoughtfully sourced fashion finds, while VEYN-OBJECTS features lifestyle accessories and everyday essentials designed to complement your personal style.',
  },
  {
    id: 'faq-3',
    question: 'Where can I shop VEYNCORE collections?',
    answer:
      'You can explore the latest VEYNCORE collections directly through our official online store at veyncore.in. Browse our curated selection of streetwear, oversized T-shirts, baggy pants, denim and lifestyle accessories, check product details and size guides, and place your order conveniently through our official WhatsApp ordering channel. Shop the latest collections and discover fashion that reflects your individuality.',
  },
  {
    id: 'faq-4',
    question: 'What is VEYN-SELECTS?',
    answer:
      'VVEYN-SELECTS is VEYNCORE’s dedicated curated fashion collection, featuring carefully handpicked denim, distinctive streetwear and statement clothing pieces. Each selection reflects our creative direction, with a focus on contemporary style, relaxed silhouettes, individuality and quality. Every piece is thoughtfully sourced and quality-checked before dispatch to maintain our standards.',
  },
  {
    id: 'faq-5',
    question: 'How can I place an order with VEYNCORE?',
    answer:
      'Shopping with VEYNCORE is simple and convenient. Explore our latest collections at veyncore.in, select your preferred products and check the available sizes and product details. To place an order, connect with us directly through our official WhatsApp channel at +91 94463 91166. Our team will assist you with product inquiries, sizing guidance, availability confirmation and order processing to ensure a smooth shopping experience.',
  },
  {
    id: 'faq-6',
    question: 'Does VEYNCORE offer online shopping?',
    answer:
      'Yes, VEYNCORE is an online fashion store offering a convenient way to explore and shop contemporary streetwear and curated fashion collections from anywhere in India. Customers can browse our latest collections, explore product details and size guides, and place orders directly through our official WhatsApp ordering channel. We offer delivery across India, making VEYNCORE collections accessible to customers nationwide.',
  },
  {
    id: 'faq-7',
    question: 'How can I contact VEYNCORE?',
    answer:
      'You can reach VEYNCORE through our official customer support channels for assistance with product inquiries, sizing, orders and general questions. Connect with our team directly via WhatsApp at +91 94463 91166, email us at veyncore.in@gmail.com, or submit your message through the contact form on our official website. We’re here to help make your shopping experience smooth and convenient.  Customer Support Hours: Monday – Saturday, 10:00 AM – 8:00 PM IST',
  },
  {
    id: 'faq-8',
    question: 'Where can I find shipping and return information?',
    answer:
      'You can find VEYNCORE’s official shipping, return and exchange policies in the footer section of our website. Orders are generally delivered within 3–7 working days from dispatch, depending on the delivery location. If you receive a damaged, defective or incorrect product, you can report the issue within 7 days of delivery, subject to our return policy conditions. To support your claim, a continuous, unedited unboxing video showing the entire process from start to finish, without any cuts, pauses or interruptions, is mandatory. We recommend reviewing our policies before placing an order for complete information about delivery, returns and exchanges.',
  },
];

export default function AboutPage() {
  const [openFaq, setOpenFaq] = useState(null);

  const toggleFaq = (id) => {
    setOpenFaq((prev) => (prev === id ? null : id));
  };

  // Structured Data Schema Graph (AboutPage + Organization + BreadcrumbList + FAQPage)
  const schemaData = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'AboutPage',
        '@id': 'https://www.veyncore.in/pages/about#webpage',
        url: 'https://www.veyncore.in/pages/about',
        name: 'About VEYNCORE | IDENTITY RUNS DEEP',
        description:
          'VEYNCORE is an independent online fashion store in India, bringing together contemporary streetwear, everyday essentials and carefully curated fashion pieces. Built around individuality, self-expression and modern aesthetics.',
        inLanguage: 'en-IN',
        isPartOf: {
          '@type': 'WebSite',
          '@id': 'https://www.veyncore.in/#website',
          url: 'https://www.veyncore.in',
          name: 'VEYNCORE',
          description: 'Contemporary Streetwear & Curated Fashion Store',
        },
      },
      {
        '@type': 'Organization',
        '@id': 'https://www.veyncore.in/#organization',
        name: 'VEYNCORE',
        url: 'https://www.veyncore.in',
        logo: {
          '@type': 'ImageObject',
          url: 'https://www.veyncore.in/images/veyncoreLogo_black.svg',
          caption: 'VEYNCORE Streetwear',
        },
        email: 'veyncore.in@gmail.com',
        telephone: '+919446391166',
        contactPoint: [
          {
            '@type': 'ContactPoint',
            telephone: '+919446391166',
            contactType: 'customer service',
            areaServed: 'IN',
            availableLanguage: ['en', 'hi'],
          },
        ],
      },
      {
        '@type': 'BreadcrumbList',
        '@id': 'https://www.veyncore.in/pages/about#breadcrumb',
        itemListElement: [
          {
            '@type': 'ListItem',
            position: 1,
            name: 'Home',
            item: 'https://www.veyncore.in',
          },
          {
            '@type': 'ListItem',
            position: 2,
            name: 'About VEYNCORE',
            item: 'https://www.veyncore.in/pages/about',
          },
        ],
      },
      {
        '@type': 'FAQPage',
        '@id': 'https://www.veyncore.in/pages/about#faq',
        mainEntity: FAQS.map((faq) => ({
          '@type': 'Question',
          name: faq.question,
          acceptedAnswer: {
            '@type': 'Answer',
            text: faq.answer,
          },
        })),
      },
    ],
  };

  return (
    <div className="about-page">
      {/* Dynamic JSON-LD Structured Data for Search & Answer Engines */}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(schemaData) }}
      />

      {/* Global Store Header (activeCategory null on institutional pages) */}
      <StoreHeader
        initialCategory={null}
        showMainCategories={true}
        showSubCategories={false}
      />

      <main className="about-page__main" id="main-content">
        {/* =================================================================
            1. HERO SECTION
            ================================================================= */}
        <section className="about-hero" aria-label="About VEYNCORE Hero">
          <div className="about-hero__container">
            <span className="about-hero__eyebrow">
              CONTEMPORARY STREETWEAR &bull; CURATED FASHION
            </span>
            <h1 className="about-hero__title">ABOUT VEYNCORE</h1>
            <p className="about-hero__statement">
              IDENTITY RUNS DEEP.
            </p>
            <p className="about-hero__desc">
              VEYNCORE is an independent online fashion store in India, bringing together contemporary streetwear, everyday essentials and carefully curated fashion pieces. Built around individuality, self-expression and modern aesthetics, we aim to make distinctive fashion accessible to those who define their own style.
            </p>
            <p className="about-hero__desc" style={{ marginTop: '-18px' }}>
              From oversized T-shirts and baggy jeans to relaxed-fit clothing, denim and lifestyle accessories, our collections are thoughtfully selected to reflect the evolving world of streetwear and contemporary fashion.
            </p>

            {/* Quick Metrics & Architecture Strip */}
            <div className="about-metrics" role="list">
              <div className="about-metric" role="listitem">
                <span className="about-metric__label">BRAND LINES</span>
                <span className="about-metric__value">VEYN SELECTS & OBJECTS</span>
              </div>
              <div className="about-metric" role="listitem">
                <span className="about-metric__label">SIGNATURE FITS</span>
                <span className="about-metric__value">OVERSIZED, BAGGY & STRAIGHT</span>
              </div>
              <div className="about-metric" role="listitem">
                <span className="about-metric__label">ORDERING CHANNELS</span>
                <span className="about-metric__value">ONLINE CART & WHATSAPP</span>
              </div>
              <div className="about-metric" role="listitem">
                <span className="about-metric__label">PAN-INDIA DELIVERY</span>
                <span className="about-metric__value">3–7 WORKING DAYS</span>
              </div>
            </div>
          </div>
        </section>

        {/* =================================================================
            2. OUR APPROACH
            ================================================================= */}
        <section className="about-section about-intro" aria-labelledby="heading-approach">
          <div className="about-container">
            <div className="about-section-header">
              <span className="about-section-tag">BRAND PHILOSOPHY</span>
              <h2 id="heading-approach" className="about-section-title">
                OUR APPROACH
              </h2>
            </div>

            <div className="about-intro__content">
              <p className="about-intro__lead">
                At <strong>VEYNCORE</strong>, we believe fashion is more than just clothing. It’s a reflection of personality, attitude and individuality. Our focus is on discovering and curating fashion pieces that combine everyday comfort, distinctive style and versatility.
              </p>
              <p className="about-text">
                Every collection reflects our creative direction, with an emphasis on modern silhouettes, relaxed fits and timeless streetwear influences.
              </p>
            </div>
          </div>
        </section>

        {/* =================================================================
            3. OUR COLLECTIONS
            ================================================================= */}
        <section className="about-section about-collections" aria-labelledby="heading-collections">
          <div className="about-container">
            <div className="about-section-header">
              <span className="about-section-tag">OUR WARDROBE</span>
              <h2 id="heading-collections" className="about-section-title">
                OUR COLLECTIONS
              </h2>
              <p className="about-section-desc">
                Explore a curated selection of oversized T-shirts, baggy pants, denim, streetwear essentials and lifestyle accessories. Through VEYN-SELECTS and VEYN-OBJECTS, we bring together fashion and everyday essentials that complement individual style.
              </p>
            </div>

            <div className="about-grid about-grid--4">
              {/* Category 1: Oversized T-Shirts */}
              <article className="about-card">
                <div className="about-card__header">
                  <span className="about-card__index">01</span>
                  <h3 className="about-card__title">Oversized T-Shirts</h3>
                </div>
                <p className="about-card__text">
                  Signature relaxed-fit tees featuring dropped shoulders,
                  structured ribbed collars, and heavyweight cotton drape.
                  Engineered to hold their sculptural shape throughout all-day
                  movement.
                </p>
                <Link href="/collections/all-drops" className="about-card__link">
                  <span>Explore Drops</span>
                  <FaArrowRight aria-hidden="true" />
                </Link>
              </article>

              {/* Category 2: Denim & Baggy Pants */}
              <article className="about-card">
                <div className="about-card__header">
                  <span className="about-card__index">02</span>
                  <h3 className="about-card__title">Denim & Baggy Pants</h3>
                </div>
                <p className="about-card__text">
                  Wide-leg cuts and spacious leg openings designed with
                  intentional stacking over footwear. Premium washed denim and
                  relaxed trousers that blend skate-culture volume with contemporary
                  streetwear aesthetics.
                </p>
                <Link href="/collections/all" className="about-card__link">
                  <span>View Denim Fits</span>
                  <FaArrowRight aria-hidden="true" />
                </Link>
              </article>

              {/* Category 3: Straight-Fit & Bootcut Pants */}
              <article className="about-card">
                <div className="about-card__header">
                  <span className="about-card__index">03</span>
                  <h3 className="about-card__title">Straight-Fit & Bootcut</h3>
                </div>
                <p className="about-card__text">
                  Clean vertical lines with tailored knee-to-hem flares that break
                  effortlessly over sneakers and boots. Versatile streetwear
                  trousers that easily bridge casual daywear and elevated evening
                  ensembles.
                </p>
                <Link href="/collections/all" className="about-card__link">
                  <span>Browse Pants</span>
                  <FaArrowRight aria-hidden="true" />
                </Link>
              </article>

              {/* Category 4: Curated Curation (VEYN SELECTS & OBJECTS) */}
              <article className="about-card">
                <div className="about-card__header">
                  <span className="about-card__index">04</span>
                  <h3 className="about-card__title">Curated Selects & Objects</h3>
                </div>
                <p className="about-card__text">
                  Handpicked fashion pieces via <strong>VEYN-SELECTS</strong> and
                  functional lifestyle accessories through{' '}
                  <strong>VEYN-OBJECTS</strong>. Thoughtfully curated to provide
                  the subtle details that complete your style identity.
                </p>
                <Link href="/veyn-objects" className="about-card__link">
                  <span>Discover Objects</span>
                  <FaArrowRight aria-hidden="true" />
                </Link>
              </article>
            </div>
          </div>
        </section>

        {/* =================================================================
            4. OUR BRAND PHILOSOPHY
            ================================================================= */}
        <section className="about-section about-philosophy" aria-labelledby="heading-philosophy">
          <div className="about-container">
            <div className="about-section-header">
              <span className="about-section-tag">CORE PRINCIPLES</span>
              <h2 id="heading-philosophy" className="about-section-title">
                Our Brand Philosophy
              </h2>
              <p className="about-section-desc">
                Everything we design, source, and curate is guided by five
                foundational pillars.
              </p>
            </div>

            <div className="about-pillars">
              <div className="about-pillar">
                <div className="about-pillar__marker">01</div>
                <div className="about-pillar__content">
                  <h3 className="about-pillar__title">Authentic Individuality</h3>
                  <p className="about-pillar__text">
                    We reject mass uniformity. Streetwear at VEYNCORE is an open
                    canvas where personal taste leads and conventional styling rules
                    step aside.
                  </p>
                </div>
              </div>

              <div className="about-pillar">
                <div className="about-pillar__marker">02</div>
                <div className="about-pillar__content">
                  <h3 className="about-pillar__title">Everyday Function & Ease</h3>
                  <p className="about-pillar__text">
                    Streetwear must be lived in. We prioritize comfortable
                    silhouettes, breathable weights, and unrestrictive cuts that
                    perform throughout daily city life.
                  </p>
                </div>
              </div>

              <div className="about-pillar">
                <div className="about-pillar__marker">03</div>
                <div className="about-pillar__content">
                  <h3 className="about-pillar__title">Modern Street Aesthetics</h3>
                  <p className="about-pillar__text">
                    From monochromatic palettes to sculptural oversized lines, our
                    visual language is rooted in timeless street culture, architectural
                    shapes, and understated luxury.
                  </p>
                </div>
              </div>

              <div className="about-pillar">
                <div className="about-pillar__marker">04</div>
                <div className="about-pillar__content">
                  <h3 className="about-pillar__title">Personal Self-Expression</h3>
                  <p className="about-pillar__text">
                    Fashion is not just what you wear—it is how you move through
                    the world. Our garments are intentionally versatile to give
                    you complete creative freedom.
                  </p>
                </div>
              </div>

              <div className="about-pillar">
                <div className="about-pillar__marker">05</div>
                <div className="about-pillar__content">
                  <h3 className="about-pillar__title">Disciplined Curation</h3>
                  <p className="about-pillar__text">
                    Rather than overwhelming catalogs, we curate focused collections
                    where every cut, seam, and colorway serves a deliberate role in
                    a modern wardrobe.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* =================================================================
            5. SHOP WITH VEYNCORE
            ================================================================= */}
        <section className="about-section about-why" aria-labelledby="heading-why">
          <div className="about-container">
            <div className="about-section-header">
              <span className="about-section-tag">CUSTOMER EXPERIENCE</span>
              <h2 id="heading-why" className="about-section-title">
                SHOP WITH VEYNCORE
              </h2>
              <p className="about-section-desc">
                Discover contemporary clothing and streetwear through our online store. We offer shipping across India, with free shipping available in selected areas. For product inquiries, sizing assistance and orders, connect with us directly through WhatsApp.
              </p>
              <p className="about-section-desc" style={{ marginTop: '12px', color: '#334155' }}>
                Whether you’re looking for oversized fits, relaxed denim or everyday streetwear, VEYNCORE brings together pieces that let you express your identity.
              </p>
            </div>

            <div className="about-features-grid">
              <div className="about-feature">
                <div className="about-feature__icon">
                  <FaLayerGroup aria-hidden="true" />
                </div>
                <h3 className="about-feature__title">Dual Brand Architecture</h3>
                <p className="about-feature__text">
                  Clear separation between <strong>VEYN-SELECTS</strong> (apparel
                  and curated denim drops) and <strong>VEYN-OBJECTS</strong> (accessories
                  and daily essentials) for focused shopping.
                </p>
              </div>

              <div className="about-feature">
                <div className="about-feature__icon">
                  <FaWhatsapp aria-hidden="true" />
                </div>
                <h3 className="about-feature__title">Instant WhatsApp Concierge</h3>
                <p className="about-feature__text">
                  Direct personal communication via our official WhatsApp channel
                  (+91 94463 91166) for real-time sizing advice, drop inquiries,
                  and express order confirmations.
                </p>
              </div>

              <div className="about-feature">
                <div className="about-feature__icon">
                  <FaRulerCombined aria-hidden="true" />
                </div>
                <h3 className="about-feature__title">Accurate Measurement Charts</h3>
                <p className="about-feature__text">
                  Detailed manual measurements (chest, length, waist, inseam)
                  displayed clearly on product pages to help you choose your ideal
                  fit before ordering.
                </p>
              </div>

              <div className="about-feature">
                <div className="about-feature__icon">
                  <FaTruck aria-hidden="true" />
                </div>
                <h3 className="about-feature__title">Pan-India Tracked Shipping</h3>
                <p className="about-feature__text">
                  Reliable door-to-door courier delivery across India, typically
                  completed within 3–7 working days from dispatch with tracking
                  updates sent via WhatsApp and email.
                </p>
              </div>

              <div className="about-feature">
                <div className="about-feature__icon">
                  <FaUndoAlt aria-hidden="true" />
                </div>
                <h3 className="about-feature__title">Transparent 7-Day Policy</h3>
                <p className="about-feature__text">
                  Clear resolution guidelines with a 7-day reporting window for
                  damaged, defective, or incorrect deliveries backed by continuous
                  unboxing video verification.
                </p>
              </div>

              <div className="about-feature">
                <div className="about-feature__icon">
                  <FaShieldAlt aria-hidden="true" />
                </div>
                <h3 className="about-feature__title">Direct Brand Authenticity</h3>
                <p className="about-feature__text">
                  Every product is sourced, cataloged, and quality-checked
                  directly by VEYNCORE, ensuring 100% original pieces delivered
                  directly to your doorstep.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* =================================================================
            6. VEYN-SELECTS CURATED LINE DEEP DIVE
            ================================================================= */}
        <section className="about-section about-selects" aria-labelledby="heading-selects">
          <div className="about-container">
            <div className="about-selects__wrapper">
              <div className="about-selects__content">
                <span className="about-section-tag">CURATION SPOTLIGHT</span>
                <h2 id="heading-selects" className="about-selects__title">
                  VEYN-SELECTS: Thoughtfully Curated Fashion
                </h2>
                <p className="about-selects__lead">
                  A dedicated collection of fashion pieces handpicked to reflect
                  VEYNCORE’s unique vision and creative direction.
                </p>
                <p className="about-text">
                  Every piece in <strong>VEYN-SELECTS</strong> is thoughtfully
                  sourced and quality-checked, with an uncompromising focus on
                  streetwear aesthetics, silhouette volume, and individuality.
                  From heavyweight drop-shoulder tees to statement denim washes,
                  SELECTS represents our most intentional aesthetic exploration.
                </p>
                <div className="about-selects__points">
                  <div className="about-selects__point">
                    <FaCheckCircle className="about-selects__check" aria-hidden="true" />
                    <span>Handpicked cuts that complement contemporary streetwear outfits</span>
                  </div>
                  <div className="about-selects__point">
                    <FaCheckCircle className="about-selects__check" aria-hidden="true" />
                    <span>Rigorous pre-dispatch quality checks for finish and construction</span>
                  </div>
                  <div className="about-selects__point">
                    <FaCheckCircle className="about-selects__check" aria-hidden="true" />
                    <span>Limited drop rotations ensuring distinctive wardrobe originality</span>
                  </div>
                </div>
                <div className="about-selects__actions">
                  <Link href="/collections/all-drops" className="about-btn about-btn--black">
                    EXPLORE VEYN-SELECTS
                  </Link>
                  <Link href="/veyn-objects" className="about-btn about-btn--outline">
                    VIEW VEYN-OBJECTS
                  </Link>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* =================================================================
            7. FREQUENTLY ASKED QUESTIONS (FAQ - AEO OPTIMIZED)
            ================================================================= */}
        <section className="about-section about-faq" aria-labelledby="heading-faq">
          <div className="about-container">
            <div className="about-section-header about-section-header--centered">
              <span className="about-section-tag">FREQUENTLY ASKED QUESTIONS</span>
              <h2 id="heading-faq" className="about-section-title">
                Common Questions About VEYNCORE
              </h2>
              <p className="about-section-desc">
                Everything you need to know about our collections, sizing, orders, and delivery.
              </p>
            </div>

            <div className="about-faq__list" role="region" aria-label="FAQ List">
              {FAQS.map((faq, index) => {
                const isOpen = openFaq === faq.id;
                return (
                  <div
                    key={faq.id}
                    className={`about-faq__item ${isOpen ? 'about-faq__item--open' : ''}`}
                  >
                    <button
                      type="button"
                      className="about-faq__question-btn"
                      onClick={() => toggleFaq(faq.id)}
                      aria-expanded={isOpen}
                      aria-controls={`faq-answer-${index}`}
                      id={`faq-question-${index}`}
                    >
                      <span className="about-faq__question-text">
                        <span className="about-faq__num">0{index + 1}.</span> {faq.question}
                      </span>
                      <FaChevronDown
                        className={`about-faq__chevron ${
                          isOpen ? 'about-faq__chevron--rotated' : ''
                        }`}
                        aria-hidden="true"
                      />
                    </button>
                    <div
                      id={`faq-answer-${index}`}
                      role="region"
                      aria-labelledby={`faq-question-${index}`}
                      className={`about-faq__answer-wrap ${
                        isOpen ? 'about-faq__answer-wrap--open' : ''
                      }`}
                    >
                      <div className="about-faq__answer-inner">
                        <p className="about-faq__answer-text">{faq.answer}</p>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* =================================================================
            8. CALL TO ACTION & CONNECT
            ================================================================= */}
        <section className="about-cta" aria-label="Connect with VEYNCORE">
          <div className="about-container">
            <div className="about-cta__card">
              <span className="about-cta__tag">VEYNCORE &mdash; IDENTITY RUNS DEEP.</span>
              <h2 className="about-cta__title">EXPLORE THE COLLECTIONS. DEFINE YOUR OWN STYLE.</h2>
              <p className="about-cta__desc">
                Discover contemporary clothing and streetwear through our online store. Connect with us directly through WhatsApp for sizing and orders.
              </p>
              <div className="about-cta__actions">
                <Link href="/collections/all-drops" className="about-btn about-btn--white">
                  EXPLORE COLLECTIONS
                </Link>
                <a
                  href={`https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(
                    'Hello VEYNCORE, I would like to learn more about your latest collections.'
                  )}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="about-btn about-btn--whatsapp"
                >
                  <FaWhatsapp aria-hidden="true" /> CHAT ON WHATSAPP
                </a>
                <Link href="/pages/contact" className="about-btn about-btn--ghost">
                  CONTACT SUPPORT
                </Link>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* Global Store Footer */}
      <Footer />
    </div>
  );
}
