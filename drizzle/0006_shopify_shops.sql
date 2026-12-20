CREATE TABLE "shopify_shops" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"shop_domain" text NOT NULL,
	"auth_type" text NOT NULL,
	"access_token_enc" text,
	"token_expires_at" timestamp with time zone,
	"client_id" text,
	"client_secret_enc" text,
	"store_id" uuid,
	"currency" text,
	"primary_domain" text,
	"last_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "shopify_shops_shop_domain_unique" UNIQUE("shop_domain")
);
--> statement-breakpoint
ALTER TABLE "shopify_shops" ADD CONSTRAINT "shopify_shops_store_id_stores_id_fk" FOREIGN KEY ("store_id") REFERENCES "public"."stores"("id") ON DELETE set null ON UPDATE no action;