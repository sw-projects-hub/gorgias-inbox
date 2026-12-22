import {
  bigint,
  boolean,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  unique,
  uniqueIndex,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { relations } from "drizzle-orm";

/* ───────────── Enums ───────────── */

export const channelType = pgEnum("channel_type", [
  "email",
  "facebook_messenger",
  "instagram_dm",
  "facebook_comments",
  "instagram_comments",
  "chat",
  "other",
]);

/** How a channel is connected. `gorgias` = pulled from the Gorgias API. */
export const channelProvider = pgEnum("channel_provider", ["gmail", "outlook", "imap", "gorgias", "meta"]);

export const channelStatus = pgEnum("channel_status", ["connected", "syncing", "error", "disconnected"]);

export const conversationStatus = pgEnum("conversation_status", ["open", "pending", "snoozed", "closed"]);

export const priority = pgEnum("priority", ["urgent", "high", "normal", "low"]);

export const messageKind = pgEnum("message_kind", ["inbound", "outbound", "note"]);

export const authorType = pgEnum("author_type", ["customer", "agent", "bot", "system"]);

/* ───────────── Tables ───────────── */

/** One row per connected Gorgias helpdesk (one per store). */
export const gorgiasAccounts = pgTable("gorgias_accounts", {
  id: uuid("id").primaryKey().defaultRandom(),
  /** Label shown in the inbox, e.g. the store name. */
  name: text("name").notNull(),
  domain: text("domain").notNull().unique(),
  email: text("email").notNull(),
  /** AES-GCM encrypted with APP_SECRET; never leaves the server. */
  apiKeyEnc: text("api_key_enc").notNull(),
  color: text("color").notNull().default("#6366f1"),
  /** Newest ticket update seen: the incremental sync walks down to here. */
  syncCursor: timestamp("sync_cursor", { withTimezone: true }),
  /** History: tickets updated after this date are loaded ("Зареди по-стари" moves it back). */
  historyFrom: timestamp("history_from", { withTimezone: true }),
  /** Gorgias page cursor where the history walk continues; null = start from the newest. */
  historyCursor: text("history_cursor"),
  /** Oldest ticket update reached by the history walk so far. */
  historyReached: timestamp("history_reached", { withTimezone: true }),
  /** The walk reached historyFrom. */
  historyDone: boolean("history_done").notNull().default(false),
  /** No older tickets exist in Gorgias at all. */
  historyEnd: boolean("history_end").notNull().default(false),
  /** Bulk message walk (/messages, 100 per call): page cursor, oldest message reached, done flag. */
  messagesCursor: text("messages_cursor"),
  messagesReached: timestamp("messages_reached", { withTimezone: true }),
  messagesDone: boolean("messages_done").notNull().default(false),
  /** When the current walk began: conversations it covers count as synced as of then. */
  messagesWalkStart: timestamp("messages_walk_start", { withTimezone: true }),
  syncRunningSince: timestamp("sync_running_since", { withTimezone: true }),
  lastRunAt: timestamp("last_run_at", { withTimezone: true }),
  lastSuccessAt: timestamp("last_success_at", { withTimezone: true }),
  lastError: text("last_error"),
  /** Gorgias view sections whose store was deleted in the app: sync doesn't bring them back. */
  ignoredSections: bigint("ignored_sections", { mode: "number" }).array().notNull().default([]),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const agents = pgTable("agents", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  color: text("color").notNull().default("#6366f1"),
  /** scrypt hash ("scrypt$salt$hash"); null = this agent can't sign in yet. */
  passwordHash: text("password_hash"),
  /** Admins manage the team (Настройки → Екип). The ADMIN_EMAIL login is always an admin. */
  isAdmin: boolean("is_admin").notNull().default(false),
  /** A disabled agent can't sign in and their sessions stop working. */
  disabled: boolean("disabled").notNull().default(false),
  /** Bumped to sign the agent out everywhere (a new password, "Изход от всички устройства"). */
  sessionVersion: integer("session_version").notNull().default(0),
  lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * A profile groups stores that share products and rules (e.g. the same shop in several countries).
 * The app shows one profile at a time; AI rules and the knowledge base belong to a profile.
 */
export const profiles = pgTable("profiles", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  color: text("color").notNull().default("#6366f1"),
  position: integer("position").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * A store (brand/market) groups channels, e.g. "CavoWear - Slovakia". One Gorgias account can hold
 * many stores; they're read from the account's view sections, or made by hand.
 */
export const stores = pgTable(
  "stores",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    accountId: uuid("account_id").references(() => gorgiasAccounts.id, { onDelete: "cascade" }),
    /** The Gorgias view section this store mirrors; null for stores made in the app. */
    gorgiasSectionId: bigint("gorgias_section_id", { mode: "number" }),
    name: text("name").notNull(),
    /** Renamed in the app: sync no longer copies the Gorgias section name. */
    nameManual: boolean("name_manual").notNull().default(false),
    color: text("color").notNull().default("#6366f1"),
    position: integer("position").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique("stores_account_section_uq").on(t.accountId, t.gorgiasSectionId)],
);

/** Which stores a profile shows. A store can be in several profiles; in none = only under "Всички профили". */
export const profileStores = pgTable(
  "profile_stores",
  {
    profileId: uuid("profile_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    storeId: uuid("store_id")
      .notNull()
      .references(() => stores.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.profileId, t.storeId] })],
);

export const channels = pgTable("channels", {
  id: uuid("id").primaryKey().defaultRandom(),
  type: channelType("type").notNull(),
  provider: channelProvider("provider").notNull(),
  /** Display name, e.g. "Support BG" or "@mystore". */
  name: text("name").notNull(),
  /** Email address, page handle or IG username. */
  address: text("address").notNull(),
  status: channelStatus("status").notNull().default("connected"),
  color: text("color").notNull().default("#64748b"),
  /** Provider credentials / ids. Never sent to the client. */
  config: jsonb("config").$type<Record<string, unknown>>().notNull().default({}),
  lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }),
  accountId: uuid("account_id").references(() => gorgiasAccounts.id, { onDelete: "cascade" }),
  /** Gorgias integration this channel mirrors; null = fallback bucket per channel type. */
  gorgiasIntegrationId: bigint("gorgias_integration_id", { mode: "number" }),
  /** "<accountId>:<integrationId|none>:<channel type>" – one Facebook integration feeds several channel types. */
  gorgiasKey: text("gorgias_key").unique(),
  storeId: uuid("store_id").references(() => stores.id, { onDelete: "set null" }),
  /** Set when the user moved the channel by hand; sync then leaves its store alone. */
  storeManual: boolean("store_manual").notNull().default(false),
  /** Order inside its store in the inbox sidebar (drag & drop). */
  position: integer("position").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const customers = pgTable("customers", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  email: text("email"),
  phone: text("phone"),
  instagramHandle: text("instagram_handle"),
  facebookName: text("facebook_name"),
  location: text("location"),
  shopifyCustomerId: text("shopify_customer_id"),
  ordersCount: integer("orders_count").notNull().default(0),
  totalSpent: numeric("total_spent", { precision: 12, scale: 2 }).notNull().default("0"),
  note: text("note"),
  accountId: uuid("account_id").references(() => gorgiasAccounts.id, { onDelete: "cascade" }),
  gorgiasId: bigint("gorgias_id", { mode: "number" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [unique("customers_account_gorgias_uq").on(t.accountId, t.gorgiasId)]);

export const tags = pgTable("tags", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull().unique(),
  color: text("color").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Tags and agents are shared across stores by name / email; these map them to each account's Gorgias ids. */
export const tagAccounts = pgTable(
  "tag_accounts",
  {
    tagId: uuid("tag_id").notNull().references(() => tags.id, { onDelete: "cascade" }),
    accountId: uuid("account_id").notNull().references(() => gorgiasAccounts.id, { onDelete: "cascade" }),
    gorgiasId: bigint("gorgias_id", { mode: "number" }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.accountId, t.gorgiasId] }), index("tag_accounts_tag_idx").on(t.tagId)],
);

export const agentAccounts = pgTable(
  "agent_accounts",
  {
    agentId: uuid("agent_id").notNull().references(() => agents.id, { onDelete: "cascade" }),
    accountId: uuid("account_id").notNull().references(() => gorgiasAccounts.id, { onDelete: "cascade" }),
    gorgiasId: bigint("gorgias_id", { mode: "number" }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.accountId, t.gorgiasId] }), index("agent_accounts_agent_idx").on(t.agentId)],
);

export const conversations = pgTable(
  "conversations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    channelId: uuid("channel_id")
      .notNull()
      .references(() => channels.id, { onDelete: "cascade" }),
    customerId: uuid("customer_id")
      .notNull()
      .references(() => customers.id, { onDelete: "cascade" }),
    subject: text("subject"),
    status: conversationStatus("status").notNull().default("open"),
    priority: priority("priority").notNull().default("normal"),
    assigneeId: uuid("assignee_id").references(() => agents.id, { onDelete: "set null" }),
    starred: boolean("starred").notNull().default(false),
    unread: boolean("unread").notNull().default(true),
    snoozedUntil: timestamp("snoozed_until", { withTimezone: true }),
    /** For comments: the post/reel the thread lives under. */
    post: jsonb("post").$type<{ caption: string; imageUrl?: string; url?: string } | null>(),
    lastMessageAt: timestamp("last_message_at", { withTimezone: true }).notNull().defaultNow(),
    lastMessagePreview: text("last_message_preview").notNull().default(""),
    /** Time the customer has been waiting for us (null when we replied last). */
    waitingSince: timestamp("waiting_since", { withTimezone: true }),
    externalId: text("external_id"),
    accountId: uuid("account_id").references(() => gorgiasAccounts.id, { onDelete: "cascade" }),
    gorgiasId: bigint("gorgias_id", { mode: "number" }),
    /** Raw Gorgias channel, e.g. "instagram-direct-message". */
    gorgiasChannel: text("gorgias_channel"),
    gorgiasUpdatedAt: timestamp("gorgias_updated_at", { withTimezone: true }),
    messagesSyncedAt: timestamp("messages_synced_at", { withTimezone: true }),
    spam: boolean("spam").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("conversations_status_idx").on(t.status, t.lastMessageAt),
    index("conversations_channel_idx").on(t.channelId),
    index("conversations_assignee_idx").on(t.assigneeId),
    index("conversations_account_idx").on(t.accountId),
    unique("conversations_account_gorgias_uq").on(t.accountId, t.gorgiasId),
  ],
);

/**
 * What the AI assistant made of a conversation: a short Bulgarian summary, the customer's intent,
 * mood and urgency, and the next step. Redone when the conversation changes (`basis`).
 */
export const conversationInsights = pgTable("conversation_insights", {
  conversationId: uuid("conversation_id")
    .primaryKey()
    .references(() => conversations.id, { onDelete: "cascade" }),
  /** lastMessageAt the analysis was made for: a newer message means it's out of date. */
  basis: timestamp("basis", { withTimezone: true }).notNull(),
  summary: text("summary").notNull(),
  /** where_is_order | return | exchange | cancel | complaint | product_question | payment | address_change | other */
  intent: text("intent").notNull(),
  /** angry | upset | neutral | happy */
  mood: text("mood").notNull(),
  /** 1 (can wait) … 5 (fix now). */
  urgency: integer("urgency").notNull(),
  nextStep: text("next_step").notNull(),
  /** Something the agent must not miss (Bulgarian), e.g. "Поръчката вече е изпратена". */
  warning: text("warning"),
  /** Кейси's guess that this is spam (null: not looked at yet), and why. */
  spam: boolean("spam"),
  spamReason: text("spam_reason"),
  /** Three ways to answer (Кейси mode), made for the same `basis`; null until asked for. */
  options: jsonb("options").$type<CaseyOption[] | null>(),
  lang: text("lang"),
  /** What the customer's images show, in a sentence, so later analyses needn't send them again. */
  imageNote: text("image_note"),
  /** The newest customer attachment `imageNote` covers: a newer one means the images are sent again. */
  imageBasis: timestamp("image_basis", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export type CaseyOption = {
  title: string;
  detail: string;
  instructions: string;
  recommended: boolean;
  /** What picking it does: write a reply (default), close without one, or mark as spam. */
  action?: "reply" | "close" | "spam";
};

/**
 * What the agent picked in Кейси mode, so later suggestions follow how the team handles such cases.
 */
export const caseyChoices = pgTable(
  "casey_choices",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    conversationId: uuid("conversation_id").references(() => conversations.id, { onDelete: "set null" }),
    profileId: uuid("profile_id").references(() => profiles.id, { onDelete: "set null" }),
    intent: text("intent").notNull(),
    mood: text("mood").notNull(),
    summary: text("summary").notNull(),
    /** The option offered as recommended, and what the agent chose instead or agreed with. */
    recommended: text("recommended"),
    chosen: text("chosen").notNull(),
    /** The agent wrote it themselves instead of picking one of the three. */
    custom: boolean("custom").notNull().default(false),
    tookRecommended: boolean("took_recommended").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("casey_choices_intent_idx").on(t.intent, t.createdAt)],
);

/** "Remind me" for a case put off in Кейси mode. */
export const caseyReminders = pgTable(
  "casey_reminders",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    remindAt: timestamp("remind_at", { withTimezone: true }).notNull(),
    firedAt: timestamp("fired_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("casey_reminders_due_idx").on(t.firedAt, t.remindAt)],
);

export const conversationTags = pgTable(
  "conversation_tags",
  {
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    tagId: uuid("tag_id")
      .notNull()
      .references(() => tags.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.conversationId, t.tagId] }), index("conversation_tags_tag_idx").on(t.tagId)],
);

export const messages = pgTable(
  "messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    kind: messageKind("kind").notNull(),
    authorType: authorType("author_type").notNull(),
    agentId: uuid("agent_id").references(() => agents.id, { onDelete: "set null" }),
    body: text("body").notNull(),
    attachments: jsonb("attachments").$type<{ name: string; url: string; size?: number; type?: string }[]>().notNull().default([]),
    externalId: text("external_id"),
    bodyHtml: text("body_html"),
    /** Language the customer wrote in (ISO 639-1), detected by Claude; set once checked, even when not translated. */
    lang: text("lang"),
    /** Bulgarian translation of `body`; null when it's already in a language we don't translate. */
    translation: text("translation"),
    /** The whole email text when the inbox shows a shortened one (quoted earlier mails Gorgias hides behind "…"). */
    fullText: text("full_text"),
    subject: text("subject"),
    senderName: text("sender_name"),
    senderAddress: text("sender_address"),
    gorgiasId: bigint("gorgias_id", { mode: "number" }),
    gorgiasChannel: text("gorgias_channel"),
    gorgiasIntegrationId: bigint("gorgias_integration_id", { mode: "number" }),
    /** Gorgias `source` ({type, from, to, extra}) — needed to reply on the same thread. */
    source: jsonb("source").$type<GorgiasSource | null>(),
    /** Social comments: hidden from the public on Facebook/Instagram, or deleted there. */
    hiddenAt: timestamp("hidden_at", { withTimezone: true }),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("messages_conversation_idx").on(t.conversationId, t.createdAt),
    unique("messages_conversation_gorgias_uq").on(t.conversationId, t.gorgiasId),
  ],
);

/** Key/value store for sync cursors and status. */
export const syncState = pgTable("sync_state", {
  key: text("key").primaryKey(),
  value: jsonb("value").$type<Record<string, unknown>>().notNull().default({}),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export type GorgiasAddress = { address?: string | null; name?: string | null };
export type GorgiasSource = {
  type?: string | null;
  from?: GorgiasAddress | null;
  to?: GorgiasAddress[] | null;
  cc?: GorgiasAddress[] | null;
  bcc?: GorgiasAddress[] | null;
  extra?: Record<string, unknown> | null;
};

/* ───────────── Relations ───────────── */

export const conversationsRelations = relations(conversations, ({ one, many }) => ({
  account: one(gorgiasAccounts, { fields: [conversations.accountId], references: [gorgiasAccounts.id] }),
  channel: one(channels, { fields: [conversations.channelId], references: [channels.id] }),
  customer: one(customers, { fields: [conversations.customerId], references: [customers.id] }),
  assignee: one(agents, { fields: [conversations.assigneeId], references: [agents.id] }),
  messages: many(messages),
  conversationTags: many(conversationTags),
}));

export const conversationTagsRelations = relations(conversationTags, ({ one }) => ({
  conversation: one(conversations, { fields: [conversationTags.conversationId], references: [conversations.id] }),
  tag: one(tags, { fields: [conversationTags.tagId], references: [tags.id] }),
}));

export const messagesRelations = relations(messages, ({ one }) => ({
  conversation: one(conversations, { fields: [messages.conversationId], references: [conversations.id] }),
  agent: one(agents, { fields: [messages.agentId], references: [agents.id] }),
}));

export const channelsRelations = relations(channels, ({ one, many }) => ({
  conversations: many(conversations),
  store: one(stores, { fields: [channels.storeId], references: [stores.id] }),
}));
export const storesRelations = relations(stores, ({ many }) => ({ channels: many(channels) }));
export const customersRelations = relations(customers, ({ many }) => ({ conversations: many(conversations) }));

export type GorgiasAccount = typeof gorgiasAccounts.$inferSelect;
/* ───────────── Shopify ───────────── */

/**
 * A connected Shopify shop. Two ways in: an Admin API token from an older admin-created custom app ("token"),
 * or a Dev Dashboard app's client id + secret ("client"), exchanged for a 24 h token that is cached here.
 */
export const shopifyShops = pgTable("shopify_shops", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  /** "mystore.myshopify.com" */
  shopDomain: text("shop_domain").notNull().unique(),
  authType: text("auth_type").$type<"token" | "client">().notNull(),
  accessTokenEnc: text("access_token_enc"),
  tokenExpiresAt: timestamp("token_expires_at", { withTimezone: true }),
  clientId: text("client_id"),
  clientSecretEnc: text("client_secret_enc"),
  /** The helpdesk store (from Gorgias) this shop sells for: its conversations look here first. */
  storeId: uuid("store_id").references(() => stores.id, { onDelete: "set null" }),
  currency: text("currency"),
  /** Shop's own public domain, for links (e.g. "cavowear.com"). */
  primaryDomain: text("primary_domain"),
  lastError: text("last_error"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
export type ShopifyShop = typeof shopifyShops.$inferSelect;

export type Store = typeof stores.$inferSelect;
export type Profile = typeof profiles.$inferSelect;
export type ConversationInsight = typeof conversationInsights.$inferSelect;
export type Channel = typeof channels.$inferSelect;
export type Customer = typeof customers.$inferSelect;
export type Tag = typeof tags.$inferSelect;
export type Agent = typeof agents.$inferSelect;
export type Conversation = typeof conversations.$inferSelect;
export type Message = typeof messages.$inferSelect;
export type ChannelType = (typeof channelType.enumValues)[number];
export type ChannelProvider = (typeof channelProvider.enumValues)[number];
export type ConversationStatus = (typeof conversationStatus.enumValues)[number];
export type Priority = (typeof priority.enumValues)[number];

/**
 * The Claude API connection (one row). The key is entered in Settings → Integrations, never in .env.
 */
/**
 * AI accounts (an API key each, e.g. two Claude Console organisations). Each role in ai_settings uses one;
 * when its account fails for good (no credit, revoked key) the call goes to the next working one.
 */
export const aiAccounts = pgTable("ai_accounts", {
  id: uuid("id").primaryKey().defaultRandom(),
  /** Only "anthropic" so far (Claude Console keys). */
  provider: text("provider").notNull().default("anthropic"),
  label: text("label").notNull(),
  /** AES-GCM encrypted with APP_SECRET; never leaves the server. */
  apiKeyEnc: text("api_key_enc").notNull(),
  /** Switched off by the team: kept, but never called. */
  disabled: boolean("disabled").notNull().default(false),
  lastError: text("last_error"),
  verifiedAt: timestamp("verified_at", { withTimezone: true }),
  lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
  position: integer("position").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
export type AiAccount = typeof aiAccounts.$inferSelect;

export const aiSettings = pgTable("ai_settings", {
  id: uuid("id").primaryKey().defaultRandom(),
  /** Before ai_accounts: the one key. Moved to ai_accounts by migration 0032; no longer read. */
  apiKeyEnc: text("api_key_enc"),
  /** The account for each role (null = the first working account). */
  mainAccountId: uuid("main_account_id").references(() => aiAccounts.id, { onDelete: "set null" }),
  fastAccountId: uuid("fast_account_id").references(() => aiAccounts.id, { onDelete: "set null" }),
  /** When a role's account fails for good, use the next working account instead of stopping. */
  fallback: boolean("fallback").notNull().default(true),
  model: text("model").notNull().default("claude-opus-5-5"),
  /** The cheaper model for routine work: analysis, reading translations, the dashboard greeting. */
  fastModel: text("fast_model").notNull().default("claude-haiku-5-5"),
  lastError: text("last_error"),
  verifiedAt: timestamp("verified_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
export type AiSettings = typeof aiSettings.$inferSelect;

/**
 * Settings the app's pages keep in the browser (notifications, Кейси mode, the day goal), saved here too,
 * so they survive another browser, another address or cleared site data.
 */
export const userPrefs = pgTable("user_prefs", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** One Claude API call: what it was for and what it cost (the API bills tokens). */
export const aiUsage = pgTable(
  "ai_usage",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** analysis | translate | reply_translate | draft | options | ask | briefing */
    feature: text("feature").notNull(),
    model: text("model").notNull(),
    inputTokens: integer("input_tokens").notNull().default(0),
    outputTokens: integer("output_tokens").notNull().default(0),
    cacheReadTokens: integer("cache_read_tokens").notNull().default(0),
    cacheWriteTokens: integer("cache_write_tokens").notNull().default(0),
    costUsd: numeric("cost_usd", { precision: 12, scale: 6 }).notNull().default("0"),
    /** The AI account that answered (null before accounts, or when unknown). */
    accountId: uuid("account_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("ai_usage_created_idx").on(t.createdAt)],
);

/* ───────────── Returns and exchanges ───────────── */

/** One line of the order, as the customer sees it in the return form. */
export type ReturnLine = {
  id: string;
  title: string;
  variantTitle: string | null;
  quantity: number;
  image: string | null;
  price: string;
  productId: string | null;
  variantId: string | null;
  /** False for items that can't come back (swimwear); `blocked` says why, in Bulgarian, for the agent. */
  returnable: boolean;
  blocked: string | null;
};

/** What the customer asked for, per item, and how the parcel comes back. */
export type ReturnChoice = {
  items: {
    lineId: string;
    quantity: number;
    reason: "size" | "fit" | "changed_mind" | "defect" | "wrong_item" | "not_as_pictured" | "other";
    note: string | null;
    action: "refund" | "exchange";
    exchange: { variantId: string; title: string } | null;
  }[];
  shipping: { method: "locker" | "courier"; address: string | null; phone: string | null; date: string | null };
  comment: string | null;
};

export type ReturnStatus = "sent" | "submitted" | "approved" | "rejected" | "received" | "done";

/**
 * A return or exchange: made when the agent sends the customer a form link (status "sent"),
 * filled in by the customer ("submitted"), then handled by the team.
 */
export const returnRequests = pgTable(
  "return_requests",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** The secret part of the customer's link. */
    token: text("token").notNull().unique(),
    conversationId: uuid("conversation_id").references(() => conversations.id, { onDelete: "set null" }),
    storeId: uuid("store_id").references(() => stores.id, { onDelete: "set null" }),
    shopId: uuid("shop_id").references(() => shopifyShops.id, { onDelete: "set null" }),
    /** Made in test mode: fake order, never touches Shopify. */
    test: boolean("test").notNull().default(false),
    orderId: text("order_id").notNull(),
    orderName: text("order_name").notNull(),
    customerName: text("customer_name").notNull(),
    customerEmail: text("customer_email"),
    /** Language of the form (ISO 639-1). */
    lang: text("lang").notNull().default("en"),
    currency: text("currency"),
    lines: jsonb("lines").$type<ReturnLine[]>().notNull(),
    /** Delivery date from the tracking (Shopify fulfillment); null when the carrier hasn't confirmed it. */
    deliveredAt: timestamp("delivered_at", { withTimezone: true }),
    /** Last day to ask for a return: 14 days after delivery. */
    deadline: timestamp("deadline", { withTimezone: true }),
    status: text("status").$type<ReturnStatus>().notNull().default("sent"),
    choice: jsonb("choice").$type<ReturnChoice | null>(),
    /** Who pays the shipping back: the store when an item is defective or wrong, otherwise the customer. */
    shippingPaidBy: text("shipping_paid_by").$type<"customer" | "store" | null>(),
    /** The team's note, e.g. why a request was rejected. */
    agentNote: text("agent_note"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    submittedAt: timestamp("submitted_at", { withTimezone: true }),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("return_requests_status_idx").on(t.test, t.status, t.createdAt), index("return_requests_conversation_idx").on(t.conversationId)],
);
export type ReturnRequest = typeof returnRequests.$inferSelect;

/** Photos the customer attached (a defect, a wrong item), as small JPEGs. */
export const returnPhotos = pgTable(
  "return_photos",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    requestId: uuid("request_id")
      .notNull()
      .references(() => returnRequests.id, { onDelete: "cascade" }),
    lineId: text("line_id"),
    /** Base64 JPEG. */
    data: text("data").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("return_photos_request_idx").on(t.requestId)],
);

/** A shipment's tracking history as read from the tracking page, kept a while so it isn't read again for every question. */
export type TrackingEvent = { at: string; status: string; details: string | null };
/**
 * Every parcel of the last 3 months, for the delivery statistics: where it ended up. Filled by the
 * shipment scan from Shopify orders and their tracking; parcels that reached their end aren't read again.
 */
export type ShipmentOutcome = "taken" | "not_taken" | "travelling" | "lost";
export type NotTakenReason = "refused" | "not_collected" | "absent" | "address" | "other";
export const shipments = pgTable(
  "shipments",
  {
    trackingNumber: text("tracking_number").primaryKey(),
    storeId: uuid("store_id").references(() => stores.id, { onDelete: "cascade" }),
    shopName: text("shop_name").notNull(),
    orderId: text("order_id").notNull(),
    orderName: text("order_name").notNull(),
    orderedAt: timestamp("ordered_at", { withTimezone: true }).notNull(),
    country: text("country"),
    courier: text("courier"),
    outcome: text("outcome").$type<ShipmentOutcome>().notNull(),
    /** The tracking state behind it (delivered, at_pickup_point, returning…), or "shopify_delivered". */
    state: text("state").notNull(),
    /** Who decided: the tracking rules, Claude (for unclear histories) or Shopify's own "Delivered". */
    decidedBy: text("decided_by").notNull().default("rules"),
    note: text("note"),
    lastEventAt: text("last_event_at"),
    /** The order's total in the store's currency, and whether it was cash on delivery. */
    amount: numeric("amount"),
    currency: text("currency"),
    cod: boolean("cod"),
    /** Why it wasn't taken (refused, not_collected, absent, address, other), read from the tracking. */
    reason: text("reason").$type<NotTakenReason>(),
    deliveredAt: timestamp("delivered_at", { withTimezone: true }),
    /** Days it waited at an office / locker before it was taken or sent back. */
    pickupDays: integer("pickup_days"),
    /** Reached its end (delivered, or back with us): not read again. */
    final: boolean("final").notNull().default(false),
    checkedAt: timestamp("checked_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("shipments_ordered_idx").on(t.orderedAt), index("shipments_store_idx").on(t.storeId)],
);

export type TrackingData = { courier: string | null; carrierUrl: string | null; events: TrackingEvent[] };
export const trackingCache = pgTable("tracking_cache", {
  number: text("number").primaryKey(),
  data: jsonb("data").$type<TrackingData>(),
  error: text("error"),
  fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * A message to a customer about their parcel, prepared from its tracking: arriving in 1–2 days,
 * waiting at an office / locker, or a reminder before it goes back. Sent only after the team approves.
 */
export type NoticeKind = "arriving" | "at_pickup" | "pickup_reminder";
export type NoticeStatus = "pending" | "sent" | "skipped" | "failed";
export const deliveryNotices = pgTable(
  "delivery_notices",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    kind: text("kind").$type<NoticeKind>().notNull(),
    status: text("status").$type<NoticeStatus>().notNull().default("pending"),
    test: boolean("test").notNull().default(false),
    storeId: uuid("store_id").references(() => stores.id, { onDelete: "cascade" }),
    shopName: text("shop_name").notNull(),
    orderId: text("order_id").notNull(),
    orderName: text("order_name").notNull(),
    trackingNumber: text("tracking_number").notNull(),
    courier: text("courier"),
    customerName: text("customer_name").notNull(),
    customerEmail: text("customer_email").notNull(),
    lang: text("lang").notNull(),
    subject: text("subject").notNull(),
    body: text("body").notNull(),
    /** Why it was prepared, for the team: "Пристига пн–вт", "Чака в автомат от 2 дни". */
    reason: text("reason").notNull(),
    codAmount: text("cod_amount"),
    error: text("error"),
    gorgiasTicketId: bigint("gorgias_ticket_id", { mode: "number" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
  },
  (t) => [uniqueIndex("delivery_notices_tracking_kind").on(t.trackingNumber, t.kind)],
);

/**
 * What Кейси (or the team) tied to a customer beyond their own email: an order they mentioned by
 * number, an email or phone they gave in a chat, or an order under another name. App-only (Gorgias
 * is not changed). "linked" ones count everywhere (orders panel, drafts, other conversations);
 * "suggested" ones wait for the team to confirm; "rejected" ones are never suggested again.
 */
export type LinkKind = "order" | "email";
export type LinkStatus = "linked" | "suggested" | "rejected";
export type LinkSource = "order_number" | "email_in_text" | "phone_in_text" | "name" | "image" | "manual";
export const customerLinks = pgTable(
  "customer_links",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    customerId: uuid("customer_id")
      .notNull()
      .references(() => customers.id, { onDelete: "cascade" }),
    kind: text("kind").$type<LinkKind>().notNull(),
    /** Order name ("1-BG8379") or email address. */
    value: text("value").notNull(),
    status: text("status").$type<LinkStatus>().notNull(),
    source: text("source").$type<LinkSource>().notNull(),
    /** For orders: the shop, the order's email and the name on it. */
    shopId: uuid("shop_id"),
    orderEmail: text("order_email"),
    orderCustomer: text("order_customer"),
    /** Why, in Bulgarian, e.g. "Клиентът написа номера на поръчката в Instagram". */
    reason: text("reason"),
    conversationId: uuid("conversation_id").references(() => conversations.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("customer_links_uq").on(t.customerId, t.kind, t.value)],
);

/** Which message each conversation was last checked for links at (so a check runs once per new message). */
export const linkScans = pgTable("link_scans", {
  conversationId: uuid("conversation_id")
    .primaryKey()
    .references(() => conversations.id, { onDelete: "cascade" }),
  basis: timestamp("basis", { withTimezone: true }).notNull(),
});

/**
 * Мапи: a check of one Shopify order's shipping address (open, unfulfilled, tagged "Confirmed").
 * "issue" ones wait for the team; a fix is written to Shopify only when the team applies it. The
 * team's decisions (applied as suggested, changed, or "it's fine") are what Мапи learns from.
 */
export type AddressFields = {
  firstName: string;
  lastName: string;
  company: string;
  address1: string;
  address2: string;
  city: string;
  zip: string;
  province: string;
  provinceCode: string;
  countryCode: string;
  phone: string;
};
/** "problem": a courier may fail or call; "format": only tidiness. */
export type AddressIssue = { field: keyof AddressFields | "other"; problem: string; level?: "problem" | "format" };
/** One thing Мапи verified, shown to the team even when all is fine ("95042 is Grammichele's postcode"). */
export type AddressCheckItem = { field: keyof AddressFields | "other"; ok: boolean; note: string };
/** "gone": the order left the list (shipped, cancelled, tag removed) before anyone decided. */
export type AddressCheckStatus = "ok" | "issue" | "applied" | "dismissed" | "failed" | "gone";
export const addressChecks = pgTable(
  "address_checks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    test: boolean("test").notNull().default(false),
    shopId: uuid("shop_id").references(() => shopifyShops.id, { onDelete: "cascade" }),
    storeId: uuid("store_id").references(() => stores.id, { onDelete: "set null" }),
    shopName: text("shop_name").notNull(),
    orderId: text("order_id").notNull(),
    orderName: text("order_name").notNull(),
    orderUrl: text("order_url"),
    orderedAt: timestamp("ordered_at", { withTimezone: true }),
    customerName: text("customer_name").notNull(),
    countryCode: text("country_code"),
    /** The address as it is in Shopify when checked; a new check runs when it changes. */
    original: jsonb("original").$type<AddressFields>().notNull(),
    addressHash: text("address_hash").notNull(),
    status: text("status").$type<AddressCheckStatus>().notNull(),
    issues: jsonb("issues").$type<AddressIssue[]>().notNull().default([]),
    checks: jsonb("checks").$type<AddressCheckItem[]>().notNull().default([]),
    suggested: jsonb("suggested").$type<AddressFields | null>(),
    confidence: text("confidence").$type<"high" | "medium" | "low">(),
    /** What the team wrote to Shopify (may differ from the suggestion: that's a lesson). */
    final: jsonb("final").$type<AddressFields | null>(),
    /** The team's own words on why, for Мапи's next suggestions. */
    note: text("note"),
    /** Decided by hand on the Поръчки page, without (or regardless of) Мапи's check. */
    manual: boolean("manual").notNull().default(false),
    error: text("error"),
    checkedAt: timestamp("checked_at", { withTimezone: true }).notNull().defaultNow(),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
  },
  (t) => [uniqueIndex("address_checks_order").on(t.orderId)],
);

/** Мапи's memory of OpenStreetMap answers: does this street exist in this town? One lookup per street. */
export const streetLookups = pgTable("street_lookups", {
  key: text("key").primaryKey(),
  countryCode: text("country_code").notNull(),
  city: text("city").notNull(),
  street: text("street").notNull(),
  found: boolean("found").notNull(),
  /** The street's name in OpenStreetMap, and the town it lies in. */
  road: text("road"),
  place: text("place"),
  lat: text("lat"),
  lon: text("lon"),
  checkedAt: timestamp("checked_at", { withTimezone: true }).notNull().defaultNow(),
});

/* ───────────── Knowledge base (shared with the n8n bot) ───────────── */

/**
 * The team's rules, policies and reply templates, one text per version (the newest is in use).
 * Кейси reads it for every draft; the n8n Gorgias bot reads and writes it over /api/kb.
 */
export const kbVersions = pgTable(
  "kb_versions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    content: text("content").notNull(),
    /** What changed, e.g. "Правило 27: тестери". */
    note: text("note"),
    /** Agent name, or "API" for a write over /api/kb. */
    author: text("author"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("kb_versions_created_idx").on(t.createdAt)],
);

/* ───────────── Requests sent to the fulfillment CRM ───────────── */

export type CrmRequestKind = "replacement" | "return";
export type CrmRequestStatus = "sent" | "failed";

/** A replacement / return the agent asked the CRM for from a conversation; a person approves it in the CRM. */
export const crmRequests = pgTable(
  "crm_requests",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    conversationId: uuid("conversation_id").references(() => conversations.id, { onDelete: "set null" }),
    orderNumber: text("order_number").notNull(),
    kind: text("kind").$type<CrmRequestKind>().notNull(),
    reason: text("reason").notNull(),
    status: text("status").$type<CrmRequestStatus>().notNull(),
    /** The CRM's id / link for the request, when it answered with one. */
    crmId: text("crm_id"),
    crmUrl: text("crm_url"),
    error: text("error"),
    agentId: uuid("agent_id").references(() => agents.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("crm_requests_conv_idx").on(t.conversationId)],
);
