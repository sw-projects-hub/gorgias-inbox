CREATE TABLE "stores" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"account_id" uuid,
	"gorgias_section_id" bigint,
	"name" text NOT NULL,
	"color" text DEFAULT '#6366f1' NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "stores_account_section_uq" UNIQUE("account_id","gorgias_section_id")
);
--> statement-breakpoint
ALTER TABLE "channels" ADD COLUMN "store_id" uuid;--> statement-breakpoint
ALTER TABLE "channels" ADD COLUMN "store_manual" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "stores" ADD CONSTRAINT "stores_account_id_gorgias_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."gorgias_accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "channels" ADD CONSTRAINT "channels_store_id_stores_id_fk" FOREIGN KEY ("store_id") REFERENCES "public"."stores"("id") ON DELETE set null ON UPDATE no action;