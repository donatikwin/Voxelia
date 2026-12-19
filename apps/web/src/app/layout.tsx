import type { Metadata, Viewport } from 'next';
import { homeDescription, homeTitle, siteUrl } from './seo';
import './globals.css';

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: { default: homeTitle, template: '%s — Voxelia' },
  description: homeDescription,
  applicationName: 'Voxelia',
  creator: 'Voxelia',
  publisher: 'Voxelia',
  category: 'games',
  manifest: '/site.webmanifest',
  icons: {
    icon: [
      { url: '/favicon.ico', type: 'image/x-icon' },
      ...[16, 32, 48, 64, 96, 128, 180, 192, 256, 512].map((size) => ({
        url: `/favicon-${size}x${size}.png`,
        sizes: `${size}x${size}`,
        type: 'image/png',
      })),
      { url: '/favicon.svg', sizes: 'any', type: 'image/svg+xml' },
    ],
    apple: [
      { url: '/apple-touch-icon-120x120.png', sizes: '120x120', type: 'image/png' },
      { url: '/apple-touch-icon-152x152.png', sizes: '152x152', type: 'image/png' },
      { url: '/apple-touch-icon.png', sizes: '180x180', type: 'image/png' },
    ],
  },
  appleWebApp: { capable: true, title: 'Voxelia', statusBarStyle: 'black-translucent' },
};

/**
 * Телефон: ширина по устройству, без системного зума страницы (жесты щипка забирает карта),
 * на весь экран с вырезом — отступы под «чёлку» берутся из env(safe-area-inset-*).
 */
export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: 'cover',
  themeColor: '#172b40',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ru">
      <body>{children}</body>
    </html>
  );
}
