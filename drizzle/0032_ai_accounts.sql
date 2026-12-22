CREATE TABLE "ai_accounts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"provider" text DEFAULT 'anthropic' NOT NULL,
	"label" text NOT NULL,
	"api_key_enc" text NOT NULL,
	"disabled" boolean DEFAULT false NOT NULL,
	"last_error" text,
	"verified_at" timestamp with time zone,
	"last_used_at" timestamp with time zone,
	"position" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "ai_settings" ALTER COLUMN "api_key_enc" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "ai_settings" ADD COLUMN "main_account_id" uuid;--> statement-breakpoint
ALTER TABLE "ai_settings" ADD COLUMN "fast_account_id" uuid;--> statement-breakpoint
ALTER TABLE "ai_settings" ADD COLUMN "fallback" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "ai_usage" ADD COLUMN "account_id" uuid;--> statement-breakpoint
ALTER TABLE "ai_settings" ADD CONSTRAINT "ai_settings_main_account_id_ai_accounts_id_fk" FOREIGN KEY ("main_account_id") REFERENCES "public"."ai_accounts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_settings" ADD CONSTRAINT "ai_settings_fast_account_id_ai_accounts_id_fk" FOREIGN KEY ("fast_account_id") REFERENCES "public"."ai_accounts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
-- The one key saved before accounts becomes the first account, used by both roles.
INSERT INTO "ai_accounts" ("label", "api_key_enc", "last_error", "verified_at", "created_at")
SELECT 'Основен акаунт', "api_key_enc", "last_error", "verified_at", "created_at" FROM "ai_settings"
WHERE "api_key_enc" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "ai_accounts");--> statement-breakpoint
UPDATE "ai_settings" SET
  "main_account_id" = (SELECT "id" FROM "ai_accounts" ORDER BY "created_at" LIMIT 1),
  "fast_account_id" = (SELECT "id" FROM "ai_accounts" ORDER BY "created_at" LIMIT 1),
  "api_key_enc" = NULL,
  "last_error" = NULL
WHERE "api_key_enc" IS NOT NULL;
