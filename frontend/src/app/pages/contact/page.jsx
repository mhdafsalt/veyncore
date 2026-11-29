import React from 'react';
import ContactPage from '@/components/ContactPage/ContactPage';

export const metadata = {
  title: {
    absolute: 'VEYNCORE – Contact Us',
  },
  description:
    'Get in touch with the VEYNCORE concierge team for order inquiries, size advice, WhatsApp ordering, and brand support.',
  alternates: {
    canonical: 'https://www.veyncore.in/pages/contact',
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
    },
  },
  openGraph: {
    title: 'VEYNCORE – Contact Us',
    description:
      'Get in touch with the VEYNCORE concierge team for order inquiries, size advice, WhatsApp ordering, and brand support.',
    url: 'https://www.veyncore.in/pages/contact',
    siteName: 'VEYNCORE',
    locale: 'en_IN',
    type: 'website',
  },
};

export default function Page() {
  return <ContactPage />;
}
