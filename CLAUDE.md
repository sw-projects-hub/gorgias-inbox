@AGENTS.md

# gorgias-inbox (Helpdesk)

## Описание
Обединен helpdesk inbox за един екип: имейли (през Gorgias), Facebook Messenger, Instagram съобщения и FB/IG коментари
на едно място. Към всеки разговор се виждат Shopify поръчките на клиента (с редакция на поръчка), проследяване на пратки,
AI асистент „Кейси“ (Claude) за анализ, чернови, превод и дневен план, форма за връщания/замени за клиенти (`/r/[token]`),
известия за доставки и „Мапи“ – проверка на адреси за доставка (OpenStreetMap/maplibre).
Gorgias е източникът на истина: всяка промяна по разговор от Gorgias първо се праща към Gorgias, после се пише локално.

Проектът е прехвърлен от Mencho. Собственик в GitHub: @newerasmell (George).

## Стек
- TypeScript, **Next.js 16 (App Router)**, React 19 – виж `AGENTS.md`: API-тата се различават от старите версии,
  чети `node_modules/next/dist/docs/` преди промени (напр. `PageProps`/`RouteContext` са глобални типове от `next typegen`).
- Tailwind CSS 4 + shadcn/ui (radix-ui), lucide-react, sonner, next-themes
- Postgres 17 + Drizzle ORM (драйвер `postgres` / postgres.js), миграции с drizzle-kit
- `@anthropic-ai/sdk` (Claude), zod 4, date-fns, maplibre-gl
- Външни API: Gorgias REST, Shopify Admin API, Claude API, Nominatim/Photon (OSM), openfreemap tiles, куриерски сайтове за tracking

## Команди
```bash
npm install
cp .env.example .env.local   # попълни DATABASE_URL и APP_SECRET
npm run db:up                # Postgres 17 в Docker, порт 5433
npm run db:migrate           # прилага миграциите от drizzle/
npm run db:seed              # по избор: демо данни – ИЗТРИВА inbox таблиците!
npm run dev                  # http://localhost:3000/inbox

npm run lint                 # ESLint (eslint-config-next)
npx tsc --noEmit             # типове (след `npm run build` или `npx next typegen`)
npm run build                # production build – ползвай го като smoke test
npm start                    # слуша на $PORT (по подразбиране 3000)

npm run db:generate          # нова миграция след промяна в src/db/schema.ts
npm run db:studio            # Drizzle Studio
```
Автоматични тестове още няма. Преди PR: `npm run lint`, `npm run build`, `npx tsc --noEmit` трябва да минават.

## Архитектура
- `src/app/(app)/…` – страниците на приложението (общ layout с лява лента `components/layout/app-rail.tsx`):
  `assistant` (Кейси, начална страница – `/` пренасочва тук), `inbox`, `dashboard`, `returns`, `notices`, `mapcho`, `settings/*`.
  Всяка секция има свой `actions.ts` със Server Actions (`"use server"`, входът се валидира със zod).
- `src/app/api/*` – route handlers: `health` (статус на интеграциите + пуска дневните сканирания), `prefs`, `tracking`,
  `files` (прикачени файлове), `casey/thread`, `returns/[token]` и `returns/photo` (публични за клиента).
- `src/app/r/[token]` – публичната форма за връщане за клиенти (без вход).
- `src/db/schema.ts` – цялата схема; `src/db/index.ts` – един pool (postgres.js), TLS само за външни Render URL-и.
  Миграциите са в `drizzle/` (генерирани, не се редактират на ръка).
- `src/lib/` – бизнес логика, само на сървъра (`import "server-only"`):
  - `gorgias/` – клиент, синхронизация (`sync.ts`), push на промени към Gorgias (`push.ts`), акаунти, магазини
  - `shopify/` – поръчки, редакция на поръчки, магазини
  - `ai/` – Claude клиент, разходи (`ai_usage`), чернови, превод, анализ, история; `assistant/` – логиката на Кейси
  - `returns/`, `notices/`, `mapcho/`, `tracking/`, `links/` (свързване на клиенти), `notify/`, `inbox/` (заявки и филтри)
  - `crypto.ts` – AES-256-GCM с ключ от `APP_SECRET`; така се пазят API ключовете в базата
  - `current-agent.ts` – „кой съм аз“ (няма вход: първият Gorgias акаунт / първият агент)
  - `test-mode.ts` – тестов режим с фалшив магазин и поръчки
- `src/components/` – UI по секции; `components/ui/` – shadcn компоненти (генерирани).
- Няма фонови процеси/cron: синхронизацията с Gorgias се пуска от браузъра (`sync-button.tsx`, на 60 s при отворен таб),
  а дневните сканирания – от заявките към `/api/health`.
- Няма файлово хранилище: всички данни (вкл. снимки за връщания) са в Postgres.

## Стил
- TypeScript strict, импорти през `@/…`, двойни кавички, точка и запетая, 2 интервала; редовете могат да са дълги (~140).
- UI текстовете са на **български**; коментарите в кода са на английски, кратки, обясняват „защо“.
- Server Actions за мутации, Server Components за четене; `revalidatePath` след промяна.
- Всичко, което чете базата или ключове, е в `src/lib` с `import "server-only"`.
- Нови UI елементи – от shadcn (`components.json`), иконите от lucide-react.
- Промяна на схемата → `npm run db:generate` и комит на новата миграция заедно със `schema.ts`.

## Забранени зони (само с одобрение от George)
- `APP_SECRET` и `src/lib/crypto.ts` – смяна на ключа/алгоритъма прави запазените API ключове нечетими.
- Съществуващите миграции в `drizzle/` – само нови, никога редакция на стари.
- `scripts/seed.ts` срещу production база – изтрива данни.
- Логиката „първо Gorgias, после локално“ в `src/lib/gorgias/push.ts` и `inbox/actions.ts`.
- Публичните маршрути `/r/[token]` и `/api/returns/*` (виждат се от клиенти).
- `.github/workflows/`.
- Никакви секрети в кода или в `.env.example`.
