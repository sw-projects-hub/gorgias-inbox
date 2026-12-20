ALTER TABLE "gorgias_accounts" ADD COLUMN "ignored_sections" bigint[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "stores" ADD COLUMN "name_manual" boolean DEFAULT false NOT NULL;