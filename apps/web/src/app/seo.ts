import type { Metadata } from 'next';

export const siteUrl = 'https://voxelia.live/';
export const homeTitle = 'Voxelia — живой пиксельный город в браузере';
export const homeDescription =
  'Voxelia — браузерная градостроительная игра в стиле пиксель-арт. Наблюдай за жизнью виртуального города, его жителями и строительством в реальном времени.';

export const socialImage = {
  url: new URL('/og-image.png', siteUrl).href,
  width: 1200,
  height: 630,
  type: 'image/png',
  alt: 'Voxelia — живой изометрический пиксельный город',
};

export const allowIndexing =
  process.env.NODE_ENV === 'production' &&
  (!process.env.VERCEL_ENV || process.env.VERCEL_ENV === 'production') &&
  (!process.env.VERCEL_TARGET_ENV || process.env.VERCEL_TARGET_ENV === 'production') &&
  process.env.SEO_NOINDEX !== '1';

export const publicRobots: Metadata['robots'] = allowIndexing
  ? {
      index: true,
      follow: true,
      googleBot: {
        index: true,
        follow: true,
        'max-image-preview': 'large',
        'max-snippet': -1,
        'max-video-preview': -1,
      },
    }
  : { index: false, follow: false };
