import type { Metadata, Viewport } from 'next';
import { publicRobots, siteUrl, socialImage } from '../seo';

const title = 'Что такое Voxelia — браузерная игра о строительстве города';
const description = 'Узнай, как устроена Voxelia, как развивается виртуальный город и какую роль играют его жители в создании общего мира.';
const canonical = new URL('/about', siteUrl).href;

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#172b40',
};

export const metadata: Metadata = {
  title: { absolute: title },
  description,
  alternates: { canonical },
  robots: publicRobots,
  openGraph: {
    title,
    description,
    url: canonical,
    type: 'website',
    siteName: 'Voxelia',
    locale: 'ru_RU',
    images: [socialImage],
  },
  twitter: {
    card: 'summary_large_image',
    title,
    description,
    images: [{ url: socialImage.url, alt: socialImage.alt }],
  },
};

export default function AboutPage() {
  return (
    <main className="city-about">
      <article>
        <a href="/">← На игровую карту</a>
        <h1>Что такое Voxelia</h1>
        <p>Вокселия — небольшой виртуальный город в браузере. Изометрическая карта в стиле пиксель-арт показывает дома, дороги, леса и берега. На карте можно менять масштаб и открывать карточки клеток.</p>

        <h2>Как развивается город</h2>
        <p>Дома строятся по этапам. По мере строительства на карте меняется вид здания, а время от начала работ определяет текущую стадию. Правки редактора появляются на публичной карте в реальном времени.</p>

        <h2>Жители и времена года</h2>
        <p>Жители ходят по городу, заходят в дома и встречают друг друга на прогулках. Летний и зимний облик города зависит от сезона, который задаёт редактор. Днём и ночью меняется освещение, а в темноте загораются окна и фонари.</p>

        <h2>Участие сообщества</h2>
        <p>Сейчас гости наблюдают за городом на общей карте. Команда развивает город через редактор. Заселение и голосования через Telegram запланированы.</p>

        <h2>Частые вопросы</h2>
        <dl>
          <dt>Нужен ли аккаунт для просмотра?</dt>
          <dd>Карта доступна в браузере без входа.</dd>
          <dt>Можно ли построить свой дом?</dt>
          <dd>На текущем этапе строительство доступно администратору через редактор.</dd>
          <dt>Как управлять картой на телефоне?</dt>
          <dd>Перемещай карту одним пальцем, меняй масштаб двумя или кнопками. Коснись клетки, чтобы открыть её карточку.</dd>
        </dl>
      </article>
    </main>
  );
}
