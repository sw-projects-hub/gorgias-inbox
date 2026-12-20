CREATE TABLE "address_checks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"test" boolean DEFAULT false NOT NULL,
	"shop_id" uuid,
	"store_id" uuid,
	"shop_name" text NOT NULL,
	"order_id" text NOT NULL,
	"order_name" text NOT NULL,
	"order_url" text,
	"ordered_at" timestamp with time zone,
	"customer_name" text NOT NULL,
	"country_code" text,
	"original" jsonb NOT NULL,
	"address_hash" text NOT NULL,
	"status" text NOT NULL,
	"issues" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"suggested" jsonb,
	"confidence" text,
	"final" jsonb,
	"note" text,
	"error" text,
	"checked_at" timestamp with time zone DEFAULT now() NOT NULL,
	"decided_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "address_checks" ADD CONSTRAINT "address_checks_shop_id_shopify_shops_id_fk" FOREIGN KEY ("shop_id") REFERENCES "public"."shopify_shops"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "address_checks" ADD CONSTRAINT "address_checks_store_id_stores_id_fk" FOREIGN KEY ("store_id") REFERENCES "public"."stores"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "address_checks_order" ON "address_checks" USING btree ("order_id");