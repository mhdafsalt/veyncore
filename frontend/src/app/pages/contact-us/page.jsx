import Page, { metadata as canonicalMetadata } from '../contact/page';

export const metadata = {
  ...canonicalMetadata,
  robots: {
    index: false,
    follow: true,
  },
};

export default Page;
