ALTER TABLE "gorgias_accounts" ADD COLUMN "history_from" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "gorgias_accounts" ADD COLUMN "history_cursor" text;--> statement-breakpoint
ALTER TABLE "gorgias_accounts" ADD COLUMN "history_reached" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "gorgias_accounts" ADD COLUMN "history_done" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "gorgias_accounts" ADD COLUMN "history_end" boolean DEFAULT false NOT NULL;