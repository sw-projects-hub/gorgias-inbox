CREATE TABLE "return_photos" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"request_id" uuid NOT NULL,
	"line_id" text,
	"data" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "return_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"token" text NOT NULL,
	"conversation_id" uuid,
	"store_id" uuid,
	"shop_id" uuid,
	"test" boolean DEFAULT false NOT NULL,
	"order_id" text NOT NULL,
	"order_name" text NOT NULL,
	"customer_name" text NOT NULL,
	"customer_email" text,
	"lang" text DEFAULT 'en' NOT NULL,
	"currency" text,
	"lines" jsonb NOT NULL,
	"delivered_at" timestamp with time zone,
	"deadline" timestamp with time zone,
	"status" text DEFAULT 'sent' NOT NULL,
	"choice" jsonb,
	"shipping_paid_by" text,
	"agent_note" text,
	"expires_at" timestamp with time zone NOT NULL,
	"submitted_at" timestamp with time zone,
	"decided_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "return_requests_token_unique" UNIQUE("token")
);
--> statement-breakpoint
ALTER TABLE "return_photos" ADD CONSTRAINT "return_photos_request_id_return_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."return_requests"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "return_requests" ADD CONSTRAINT "return_requests_conversation_id_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."conversations"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "return_requests" ADD CONSTRAINT "return_requests_store_id_stores_id_fk" FOREIGN KEY ("store_id") REFERENCES "public"."stores"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "return_requests" ADD CONSTRAINT "return_requests_shop_id_shopify_shops_id_fk" FOREIGN KEY ("shop_id") REFERENCES "public"."shopify_shops"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "return_photos_request_idx" ON "return_photos" USING btree ("request_id");--> statement-breakpoint
CREATE INDEX "return_requests_status_idx" ON "return_requests" USING btree ("test","status","created_at");--> statement-breakpoint
CREATE INDEX "return_requests_conversation_idx" ON "return_requests" USING btree ("conversation_id");