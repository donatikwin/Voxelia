import type { MetadataRoute } from 'next';
import { allowIndexing, siteUrl } from './seo';

export default function robots(): MetadataRoute.Robots {
  if (process.env.NODE_ENV === 'development') {
    return { rules: { userAgent: '*', disallow: '/' } };
  }

  return {
    rules: { userAgent: '*', allow: '/', disallow: '/api/' },
    sitemap: allowIndexing ? new URL('/sitemap.xml', siteUrl).href : undefined,
  };
}
