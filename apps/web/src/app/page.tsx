import type { Metadata } from 'next';
import GameView from '@/ui/GameView';
import { homeDescription, homeTitle, publicRobots, siteUrl, socialImage } from './seo';

const socialTitle = 'Voxelia — живой мир, который мы строим вместе';
const yandexVerification = process.env.SEO_YANDEX_VERIFICATION;
const bingVerification = process.env.SEO_BING_VERIFICATION;

export const metadata: Metadata = {
  title: homeTitle,
  description: homeDescription,
  alternates: { canonical: siteUrl },
  robots: publicRobots,
  verification: {
    google: 'dbb-wVgfLikOpdXmLWY3cwfuU4O4F9JhRXQ7aJkDsyc',
    yandex: yandexVerification,
    other: bingVerification ? { 'msvalidate.01': bingVerification } : undefined,
  },
  openGraph: {
    title: socialTitle,
    description: 'Открой виртуальный город в стиле пиксель-арт. Наблюдай за его жителями, строительством домов и развитием города в реальном времени.',
    type: 'website',
    siteName: 'Voxelia',
    url: siteUrl,
    locale: 'ru_RU',
    images: [socialImage],
  },
  twitter: {
    card: 'summary_large_image',
    title: socialTitle,
    description: 'Исследуй пиксельный город и наблюдай за его развитием в реальном времени прямо в браузере.',
    images: [{ url: socialImage.url, alt: socialImage.alt }],
  },
};

const entity = { name: 'Voxelia', alternateName: 'Вокселия', url: siteUrl, inLanguage: 'ru' };
const websiteId = `${siteUrl}#website`;
const gameId = `${siteUrl}#game`;

const structuredData = {
  '@context': 'https://schema.org',
  '@graph': [
    { '@type': 'WebSite', '@id': websiteId, ...entity, about: { '@id': gameId } },
    {
      '@type': 'VideoGame',
      '@id': gameId,
      ...entity,
      applicationCategory: 'GameApplication',
      gamePlatform: 'Web browser',
      operatingSystem: 'Web browser',
      genre: ['City-building', 'Simulation'],
      description: 'Voxelia — браузерная градостроительная игра с живым виртуальным городом, пиксельной графикой и строительством в реальном времени.',
      image: socialImage.url,
      mainEntityOfPage: { '@id': websiteId },
    },
  ],
};

export default function Page() {
  return (
    <main className="city-map">
      <GameView />
      <section className="city-intro" aria-labelledby="city-title">
        <h1 id="city-title">Voxelia — живой виртуальный город</h1>
        <p>Voxelia — браузерная игра о развитии небольшого города в стиле пиксель-арт. Здесь строятся дома, появляются новые жители, меняются времена года и постепенно формируется история города.</p>
        <a href="/about">Об игре</a>
      </section>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData).replace(/</g, '\\u003c') }}
      />
    </main>
  );
}
