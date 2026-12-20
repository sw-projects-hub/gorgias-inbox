CREATE TABLE "delivery_notices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"test" boolean DEFAULT false NOT NULL,
	"store_id" uuid,
	"shop_name" text NOT NULL,
	"order_id" text NOT NULL,
	"order_name" text NOT NULL,
	"tracking_number" text NOT NULL,
	"courier" text,
	"customer_name" text NOT NULL,
	"customer_email" text NOT NULL,
	"lang" text NOT NULL,
	"subject" text NOT NULL,
	"body" text NOT NULL,
	"reason" text NOT NULL,
	"cod_amount" text,
	"error" text,
	"gorgias_ticket_id" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"decided_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "delivery_notices" ADD CONSTRAINT "delivery_notices_store_id_stores_id_fk" FOREIGN KEY ("store_id") REFERENCES "public"."stores"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "delivery_notices_tracking_kind" ON "delivery_notices" USING btree ("tracking_number","kind");