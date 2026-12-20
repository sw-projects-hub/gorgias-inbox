# Helpdesk

Обединена кутия за имейли, Facebook Messenger, Instagram съобщения и FB/IG коментари.
Next.js 16 + Postgres (Drizzle ORM). Готово за Render.

## Локално

```bash
npm install
cp .env.example .env.local      # DATABASE_URL към локалния Postgres
npm run db:up                   # Postgres 17 в Docker на порт 5433
npm run db:migrate              # създава таблиците
npm run db:seed                 # демо разговори (изтрива inbox таблиците!)
npm run dev
```

Отвори http://localhost:3000/inbox

## База данни

- Схемата е в `src/db/schema.ts`.
- След промяна: `npm run db:generate` (нова миграция в `drizzle/`), после `npm run db:migrate`.
- `npm run db:studio` отваря Drizzle Studio за преглед на данните.

## Deploy в Render

`render.yaml` е Blueprint: създава Postgres и web service, свързва `DATABASE_URL`
и пуска миграциите преди всеки deploy (`preDeployCommand`).

## Какво има

- 3-панелен inbox: изгледи (Входящи, Мои, Неразпределени, Чакат отговор, Висок приоритет, Звезда, Отложени, Затворени),
  филтри по канал, таг, отговорник и приоритет, търсене и 5 начина за подреждане.
- Тагове с цветове, приоритет, отговорник, статус, отлагане, звезда, групови действия.
- Различен изглед за имейл, чат (DM) и коментар (с публикацията отгоре); вътрешни бележки; шаблони.
- Клавиши: J/K, E (затвори), S (звезда), X (избери), / (търсене), ⌘↵ (изпрати).
- Настройки → Канали: добавяне на имейл (Gmail, Outlook, IMAP, Gorgias), FB/IG съобщения и коментари.

## Следващи стъпки

1. Реална синхронизация: Gorgias API, Gmail/Outlook OAuth или IMAP, Meta Graph API (Messenger, IG, коментари).
2. Вход и потребители (сега първият агент е „аз“, `src/lib/current-agent.ts`).
3. Shopify: поръчки в панела на клиента.
4. AI асистент, обучен върху магазина.
5. Форма за връщане / замяна, вързана с Shopify.
