import type { MetadataRoute } from 'next';
import { allowIndexing, siteUrl } from './seo';

// Обновляйте дату при содержательном изменении HTML соответствующей страницы.
const pages = [
  { path: '/', lastModified: '2026-12-19' },
  { path: '/about', lastModified: '2026-12-19' },
];

export default function sitemap(): MetadataRoute.Sitemap {
  if (!allowIndexing) return [];

  return pages.map(({ path, lastModified }) => ({
    url: new URL(path, siteUrl).href,
    lastModified,
  }));
}
