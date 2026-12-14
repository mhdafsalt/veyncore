import Page, { metadata as canonicalMetadata } from '../pages/contact/page';

export const metadata = {
  ...canonicalMetadata,
  robots: {
    index: false,
    follow: true,
  },
};

export default Page;
