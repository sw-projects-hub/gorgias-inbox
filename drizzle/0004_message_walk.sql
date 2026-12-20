ALTER TABLE "gorgias_accounts" ADD COLUMN "messages_cursor" text;--> statement-breakpoint
ALTER TABLE "gorgias_accounts" ADD COLUMN "messages_reached" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "gorgias_accounts" ADD COLUMN "messages_done" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "gorgias_accounts" ADD COLUMN "messages_walk_start" timestamp with time zone;