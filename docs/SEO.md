# SEO Voxelia

Публичные страницы — игровая карта на `/` и описание игры на `/about`. Карта показывает город в Canvas, а заголовок, описание и ссылка «Об игре» входят в исходный HTML. Страница `/about` не загружает PixiJS, чанки и спрайты.

## Файлы и добавление страниц

- `apps/web/src/app/layout.tsx` задаёт язык, базовый URL, шаблон заголовка и брендовые иконки.
- `apps/web/src/app/seo.ts` хранит основной URL, параметры общего изображения и правила индексации по окружениям.
- `apps/web/src/app/page.tsx` содержит метаданные карты, токены подтверждения и связанный JSON-LD для `WebSite` и `VideoGame`. Изображение для соцсетей лежит в `apps/web/public/og-image.png`. Используйте снимок реального игрового рендера и герб Voxelia при обновлении карточки.
- `apps/web/src/app/about/page.tsx` задаёт собственные метаданные. Для новых страниц используйте короткий `title` с шаблоном `%s — Voxelia` или `title.absolute`, если бренд уже входит в формулировку. Добавьте уникальный `description`, канонический URL, `publicRobots`, отображаемый заголовок и ссылку с другой публичной страницы.
- `apps/web/src/app/sitemap.ts` генерирует sitemap из списка реально доступных публичных страниц. При создании новостей, истории города и публичных карточек объектов добавляйте только канонические страницы. Указывайте дату существенного изменения контента в формате `YYYY-MM-DD` и обновляйте её при изменении соответствующей страницы. Для будущих коллекций используйте фактическую дату обновления материала.
- `apps/web/src/app/robots.ts` разрешает обход публичного HTML и его ресурсов. API исключены, а `/editor` и `/login` остаются доступны для чтения директивы `noindex, nofollow` из HTTP-заголовка и метаданных. Доступ к редактору проверяется отдельно.
- `apps/web/public/site.webmanifest` задаёт название, описание, цвета и иконки для установки.

## Окружения и адреса

На Vercel `VERCEL_ENV` и `VERCEL_TARGET_ENV` определяют окружение. Оставляйте системные переменные доступными во время сборки. Для preview на другом хостинге ставьте `SEO_NOINDEX=1` перед сборкой. В development и preview ответы получают `X-Robots-Tag: noindex, nofollow`, публичные страницы дублируют директиву в HTML, а sitemap пуст. В preview роботы могут читать директиву, в development robots.txt закрывает обход. Для production вне Vercel соберите приложение в production-режиме без `SEO_NOINDEX=1`. Сборка для каждого окружения создаёт собственные статические метаданные.

Канонический адрес карты — `https://voxelia.live/`. При формировании canonical и Open Graph Next.js сериализует корень как `https://voxelia.live`. Оба написания открывают одну и ту же страницу. Параметры UTM, камеры и запуска остаются в адресе запроса, а canonical указывает на карту без параметров. App Router нормализует завершающий слеш на внутренних маршрутах. Перенаправления с HTTP и `www` выполняет Vercel. При переносе настройте постоянные редиректы на `https://voxelia.live` с сохранением пути и query string, обеспечив DNS и сертификат для `www`.

## Подтверждение и публикация

1. После публикации откройте исходный HTML `https://voxelia.live/` и проверьте в `<head>` токен `google-site-verification`. Добавьте в Google Search Console ресурс с префиксом URL `https://voxelia.live/`, выберите HTML-тег и подтвердите права. Затем отправьте `https://voxelia.live/sitemap.xml` в разделе «Файлы Sitemap» и проверьте индексируемость `/` и `/about` в инструменте проверки URL. Для доменного ресурса используйте подтверждение через DNS. [Инструкция Google](https://support.google.com/webmasters/answer/9008080)
2. Добавьте `https://voxelia.live/` в Яндекс Вебмастер. При выборе HTML-тега укажите полученный код в `SEO_YANDEX_VERIFICATION` и пересоберите production. Проверьте `yandex-verification` в исходном `<head>`, нажмите «Проверить» и добавьте `https://voxelia.live/sitemap.xml`. [Проверка прав](https://yandex.com/support/webmaster/en/service/rights) · [Файлы Sitemap](https://yandex.com/support/webmaster/en/controlling-robot/sitemap)
3. Для Bing Webmaster Tools укажите выданный код в `SEO_BING_VERIFICATION` и проверьте метатег `msvalidate.01` после сборки. [Инструкция Bing](https://www.bing.com/webmasters/help/add-and-verify-site-12184f8b)
4. Проверьте ответы `200` для карты, `/about`, `/robots.txt`, `/sitemap.xml`, `/og-image.png` и иконок. Сверьте canonical, Open Graph, Twitter Card и отсутствие `noindex` на обеих публичных страницах. Проверьте опубликованный JSON-LD. [Валидатор Schema.org](https://validator.schema.org/)
5. Отправьте обе ссылки в Telegram, WhatsApp и Discord и проверьте заголовок, описание и читаемость изображения на телефоне. Сервисы могут кэшировать старые карточки. При необходимости обновите кеш в инструменте предпросмотра платформы и повторите проверку. [Sharing Debugger](https://developers.facebook.com/tools/debug/)
