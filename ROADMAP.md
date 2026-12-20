# Roadmap

Поддържа се от оркестратора (Claude) и George. Колегите предлагат през Issues с етикет `idea`.

## Сега (в работа)
- Онбординг след прехвърлянето от Mencho: CLAUDE.md, `.env.example`, проверка за Render (issue #1).
- Първи deploy в Render през хъба с **същия `APP_SECRET` като локалния** и пренос на локалната база
  (`pg_dump` → Render Postgres), за да останат свързаните Gorgias/Shopify/Claude акаунти.

## Следващо (одобрено)
- **Вход и потребители** – блокер за публичен адрес: сега всеки с URL-а вижда разговори, поръчки и настройки
  и може да праща отговори от името на магазина. Минимум: защита на всичко освен `/r/*`, `/api/returns/*`
  и `/api/health` (напр. Basic Auth в `proxy.ts` или вход с имейл), после истински агенти вместо `src/lib/current-agent.ts`.
- Синхронизация с Gorgias на сървъра (Render Cron Job или webhook от Gorgias) – сега върви само докато някой
  е отворил inbox-а в браузъра (`sync-button.tsx`), а дневните сканирания – само при заявки към `/api/health`.
- Минимални автоматични тестове (напр. Vitest за `src/lib/returns/rules.ts`, `mapcho/rules.ts`, `inbox/filters.ts`)
  и CI, който пуска `npm run lint`, `npx tsc --noEmit` и `npm run build`.
- Обновяване на README (секцията „Следващи стъпки“ е остаряла – Gorgias, Shopify, AI и връщания вече са направени).

## Идеи (чакат преглед)
- Директни канали без Gorgias: Gmail/Outlook OAuth, IMAP/SMTP, Meta Graph API – сега диалогът в
  Настройки → Канали само записва канала като „disconnected“, реална връзка няма.
- Ротация на `APP_SECRET` (скрипт, който декриптира със стария и криптира с новия ключ).
- Мониторинг на разходите за Claude с лимит/предупреждение (данните вече са в `ai_usage`).

## Известни проблеми
- `render.yaml` (от автора) има `APP_SECRET: generateValue: true` – ако някой го ползва като Blueprint,
  ще се генерира нов ключ и запазените API ключове в базата стават нечетими. Хъбът deploy-ва сам, затова
  файлът не се ползва; да се реши дали да се изтрие.
- Миграциите трябва да се пуснат преди старт (`npx drizzle-kit migrate`); `drizzle-kit` е в devDependencies,
  т.е. build-ът трябва да инсталира и dev пакетите (не ползвай `npm ci --omit=dev` / `NODE_ENV=production` при install).
- TLS към базата се включва само ако `DATABASE_URL` съдържа `render.com` (`src/db/index.ts`) – друг хостинг
  с TLS ще изисква промяна.
- `npm run db:seed` изтрива inbox таблиците – никога срещу production.
- Няма автоматични тестове.

## Отхвърлено (и защо)
- 
