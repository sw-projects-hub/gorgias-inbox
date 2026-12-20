/**
 * Demo data so the UI can be built and judged before real channels are connected.
 * Run: npm run db:seed   (wipes inbox tables first)
 */
import { config } from "dotenv";
config({ path: ".env.local" });

import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as s from "../src/db/schema";

const client = postgres(process.env.DATABASE_URL!, { max: 1 });
const db = drizzle(client, { schema: s });

const now = Date.now();
const ago = (min: number) => new Date(now - min * 60_000);

async function main() {
  await db.delete(s.messages);
  await db.delete(s.conversationTags);
  await db.delete(s.conversations);
  await db.delete(s.customers);
  await db.delete(s.tags);
  await db.delete(s.channels);
  await db.delete(s.agents);

  const [ivan, maria, georgi] = await db
    .insert(s.agents)
    .values([
      { name: "Иван Петров", email: "ivan@example.com", color: "#6366f1" },
      { name: "Мария Димитрова", email: "maria@example.com", color: "#ec4899" },
      { name: "Георги Колев", email: "georgi@example.com", color: "#14b8a6" },
    ])
    .returning();

  const ch = await db
    .insert(s.channels)
    .values([
      { type: "email", provider: "gmail", name: "Support", address: "support@mystore.bg", color: "#2563eb" },
      { type: "email", provider: "gorgias", name: "Поръчки (Gorgias)", address: "orders@mystore.bg", color: "#7c3aed" },
      { type: "facebook_messenger", provider: "meta", name: "MyStore BG", address: "facebook.com/mystorebg", color: "#0866ff" },
      { type: "instagram_dm", provider: "meta", name: "@mystore.bg", address: "instagram.com/mystore.bg", color: "#e1306c" },
      { type: "facebook_comments", provider: "meta", name: "MyStore BG · коментари", address: "facebook.com/mystorebg", color: "#0866ff" },
      { type: "instagram_comments", provider: "meta", name: "@mystore.bg · коментари", address: "instagram.com/mystore.bg", color: "#e1306c" },
    ])
    .returning();
  const [support, ordersMail, fb, ig, fbc, igc] = ch;

  const tagRows = await db
    .insert(s.tags)
    .values([
      { name: "Връщане", color: "#ef4444" },
      { name: "Замяна", color: "#f97316" },
      { name: "Доставка", color: "#3b82f6" },
      { name: "Размер", color: "#8b5cf6" },
      { name: "Плащане", color: "#10b981" },
      { name: "Рекламация", color: "#dc2626" },
      { name: "Въпрос за продукт", color: "#0ea5e9" },
      { name: "VIP", color: "#eab308" },
      { name: "Спам", color: "#71717a" },
    ])
    .returning();
  const tag = Object.fromEntries(tagRows.map((t) => [t.name, t.id]));

  type Seed = {
    channel: s.Channel;
    customer: Partial<typeof s.customers.$inferInsert> & { name: string };
    subject?: string;
    status?: s.ConversationStatus;
    priority?: s.Priority;
    assignee?: s.Agent;
    starred?: boolean;
    unread?: boolean;
    snoozeMin?: number;
    tags?: string[];
    post?: { caption: string; imageUrl?: string };
    msgs: { k: "in" | "out" | "note"; t: number; body: string; by?: s.Agent }[];
  };

  const seeds: Seed[] = [
    {
      channel: support,
      customer: { name: "Петя Иванова", email: "petya.ivanova@abv.bg", phone: "+359 888 123 456", location: "София", ordersCount: 4, totalSpent: "389.60" },
      subject: "Искам да върна обувките от поръчка #10482",
      priority: "high",
      tags: ["Връщане", "Размер"],
      assignee: maria,
      msgs: [
        { k: "in", t: 190, body: "Здравейте,\n\nПолучих поръчка #10482 вчера, но маратонките са ми малки (взех 38). Мога ли да ги върна или да ги заменя за 39?\n\nБлагодаря,\nПетя" },
        { k: "note", t: 150, by: maria, body: "Провери наличност на 39 преди да предложим замяна." },
        { k: "in", t: 25, body: "Здравейте отново, има ли новини? Бих предпочела замяна, ако има 39." },
      ],
    },
    {
      channel: ordersMail,
      customer: { name: "Николай Стоянов", email: "n.stoyanov@gmail.com", location: "Пловдив", ordersCount: 1, totalSpent: "129.90" },
      subject: "Къде е пратката ми? Поръчка #10511",
      priority: "normal",
      tags: ["Доставка"],
      msgs: [
        { k: "in", t: 300, body: "Поръчах преди 5 дни и още нищо. Номерът за проследяване не показва движение. Какво се случва?" },
      ],
    },
    {
      channel: ig,
      customer: { name: "Деси Маринова", instagramHandle: "@desi.marinova", location: "Варна", ordersCount: 7, totalSpent: "1240.00" },
      priority: "normal",
      tags: ["Въпрос за продукт", "VIP"],
      starred: true,
      assignee: ivan,
      msgs: [
        { k: "in", t: 48, body: "Здравейте 😊 Якето от последния ви пост има ли го в бежово?" },
        { k: "out", t: 40, by: ivan, body: "Здравейте, Деси! Да, имаме го в бежово, размери S и M 🙌" },
        { k: "in", t: 6, body: "Супер! А ако го поръчам днес, кога ще пристигне във Варна?" },
      ],
    },
    {
      channel: fb,
      customer: { name: "Стефан Георгиев", facebookName: "Stefan Georgiev", location: "Бургас" },
      priority: "low",
      msgs: [{ k: "in", t: 75, body: "Работите ли в неделя? Искам да мина през магазина." }],
    },
    {
      channel: igc,
      customer: { name: "Калина Петкова", instagramHandle: "@kalina.p" },
      post: { caption: "Новата колекция есен/зима е тук 🍂 Кой модел е твоят фаворит?" },
      tags: ["Въпрос за продукт"],
      msgs: [{ k: "in", t: 12, body: "Колко струва втората рокля? 😍" }],
    },
    {
      channel: fbc,
      customer: { name: "Тодор Ангелов", facebookName: "Тодор Ангелов" },
      post: { caption: "🔥 Black Friday: -40% на всички обувки само до неделя!" },
      priority: "urgent",
      tags: ["Рекламация"],
      msgs: [
        { k: "in", t: 33, body: "Поръчах преди 2 седмици и още нищо не съм получил, никой не отговаря на имейли!! Това е измама." },
      ],
    },
    {
      channel: support,
      customer: { name: "Елена Христова", email: "elena.h@yahoo.com", location: "София", ordersCount: 12, totalSpent: "2310.45" },
      subject: "Грешен цвят на поръчка #10377",
      priority: "high",
      tags: ["Замяна", "VIP"],
      assignee: georgi,
      starred: true,
      unread: false,
      msgs: [
        { k: "in", t: 1440, body: "Поръчах черна чанта, а получих кафява. Моля за замяна." },
        { k: "out", t: 1400, by: georgi, body: "Здравейте, Елена! Съжаляваме за грешката. Ще изпратим куриер да вземе чантата и едновременно ще получите черната. Удобно ли ви е утре?" },
        { k: "in", t: 1380, body: "Да, утре след 14:00 е идеално." },
        { k: "out", t: 1370, by: georgi, body: "Чудесно, заявихме куриер за утре 14–18ч." },
      ],
      status: "pending",
    },
    {
      channel: ordersMail,
      customer: { name: "Мартин Василев", email: "martin.v@outlook.com", ordersCount: 2, totalSpent: "210.00" },
      subject: "Плащане с карта не минава",
      priority: "high",
      tags: ["Плащане"],
      msgs: [{ k: "in", t: 95, body: "Опитвам се да платя с карта 3 пъти и ми излиза грешка. Може ли наложен платеж?" }],
    },
    {
      channel: ig,
      customer: { name: "Ралица Тодорова", instagramHandle: "@ralitsa.t" },
      tags: ["Размер"],
      msgs: [{ k: "in", t: 220, body: "Какви са размерите на дънките? Нося 27 на талия" }],
    },
    {
      channel: igc,
      customer: { name: "promo_followers_4u", instagramHandle: "@promo_followers_4u" },
      post: { caption: "Новата колекция есен/зима е тук 🍂 Кой модел е твоят фаворит?" },
      priority: "low",
      tags: ["Спам"],
      msgs: [{ k: "in", t: 15, body: "Want 10k followers? DM us 🔥🔥" }],
    },
    {
      channel: fb,
      customer: { name: "Милена Костова", facebookName: "Milena Kostova", location: "Русе", ordersCount: 3, totalSpent: "275.30" },
      tags: ["Доставка"],
      assignee: ivan,
      msgs: [
        { k: "in", t: 500, body: "Здравейте, може ли да сменя адреса за доставка на поръчка #10520?" },
        { k: "out", t: 480, by: ivan, body: "Здравейте! Да, кажете ни новия адрес." },
        { k: "in", t: 470, body: "гр. Русе, ул. Борисова 15, ет. 3" },
      ],
    },
    {
      channel: support,
      customer: { name: "Христо Николов", email: "hristo.n@abv.bg" },
      subject: "Фактура за фирма",
      priority: "low",
      status: "snoozed",
      snoozeMin: -600,
      assignee: maria,
      unread: false,
      msgs: [
        { k: "in", t: 2900, body: "Здравейте, може ли фактура на фирма към поръчка #10301? Данни: ..." },
        { k: "out", t: 2800, by: maria, body: "Здравейте! Ще ви я изпратим до края на седмицата." },
      ],
    },
    {
      channel: fbc,
      customer: { name: "Ива Станева", facebookName: "Ива Станева" },
      post: { caption: "🔥 Black Friday: -40% на всички обувки само до неделя!" },
      tags: ["Въпрос за продукт"],
      msgs: [{ k: "in", t: 58, body: "Важи ли намалението и за ботушите?" }],
    },
    {
      channel: ordersMail,
      customer: { name: "Борис Митев", email: "boris.mitev@gmail.com", ordersCount: 5, totalSpent: "640.00" },
      subject: "Рекламация – скъсан шев след 1 седмица",
      priority: "urgent",
      tags: ["Рекламация", "Връщане"],
      assignee: georgi,
      msgs: [
        { k: "in", t: 130, body: "Якето, което купих миналата седмица, се разшива на ръкава. Прилагам снимки. Искам пълно възстановяване на сумата." },
      ],
    },
    {
      channel: support,
      customer: { name: "Анна Попова", email: "anna.popova@mail.bg" },
      subject: "Благодаря!",
      status: "closed",
      unread: false,
      assignee: ivan,
      msgs: [
        { k: "in", t: 4000, body: "Искам само да кажа, че обслужването ви е страхотно. Пратката пристигна за 1 ден!" },
        { k: "out", t: 3900, by: ivan, body: "Благодарим ви, Анна! Радваме се 💛" },
      ],
    },
    {
      channel: ig,
      customer: { name: "Виктория Генова", instagramHandle: "@viki.genova", ordersCount: 1, totalSpent: "89.00" },
      tags: ["Замяна"],
      msgs: [{ k: "in", t: 360, body: "Здрасти, искам да заменя блузата за по-голям размер, как става?" }],
    },
    {
      channel: igc,
      customer: { name: "Петър Дончев", instagramHandle: "@petar.donchev" },
      post: { caption: "Нови маратонки 👟 Налични в 6 цвята" },
      msgs: [{ k: "in", t: 410, body: "Има ли ги в 46 номер?" }],
    },
    {
      channel: support,
      customer: { name: "Симона Илиева", email: "simona.ilieva@gmail.com", ordersCount: 2, totalSpent: "158.80" },
      subject: "Отказ от поръчка #10530",
      priority: "high",
      msgs: [{ k: "in", t: 8, body: "Здравейте, искам да откажа поръчка #10530, преди да е изпратена. Благодаря!" }],
    },
  ];

  for (const sd of seeds) {
    const [customer] = await db.insert(s.customers).values(sd.customer).returning();
    const sorted = [...sd.msgs].sort((a, b) => b.t - a.t);
    const last = sorted[sorted.length - 1];
    const lastPublic = [...sorted].reverse().find((m) => m.k !== "note")!;
    const status = sd.status ?? "open";
    const [conv] = await db
      .insert(s.conversations)
      .values({
        channelId: sd.channel.id,
        customerId: customer.id,
        subject: sd.subject ?? null,
        status,
        priority: sd.priority ?? "normal",
        assigneeId: sd.assignee?.id ?? null,
        starred: sd.starred ?? false,
        unread: sd.unread ?? true,
        snoozedUntil: sd.snoozeMin ? ago(sd.snoozeMin) : null,
        post: sd.post ?? null,
        lastMessageAt: ago(last.t),
        lastMessagePreview: lastPublic.body.slice(0, 200),
        waitingSince: lastPublic.k === "in" && status !== "closed" ? ago(lastPublic.t) : null,
        createdAt: ago(sorted[0].t),
      })
      .returning();

    await db.insert(s.messages).values(
      sorted.map((m) => ({
        conversationId: conv.id,
        kind: m.k === "in" ? ("inbound" as const) : m.k === "out" ? ("outbound" as const) : ("note" as const),
        authorType: m.k === "in" ? ("customer" as const) : ("agent" as const),
        agentId: m.by?.id ?? null,
        body: m.body,
        createdAt: ago(m.t),
      })),
    );

    if (sd.tags?.length) {
      await db.insert(s.conversationTags).values(sd.tags.map((n) => ({ conversationId: conv.id, tagId: tag[n] })));
    }
  }

  console.log(`Seeded ${seeds.length} conversations across ${ch.length} channels.`);
  await client.end();
}

main().catch(async (e) => {
  console.error(e);
  await client.end();
  process.exit(1);
});
