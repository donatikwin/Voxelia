import type { Metadata, Viewport } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Voxelia • Живой мир',
  description: 'Пиксельный город, который строят жители',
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
  themeColor: '#5e9e3e',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ru">
      <body>{children}</body>
    </html>
  );
}
