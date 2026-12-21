CREATE TABLE "shipments" (
	"tracking_number" text PRIMARY KEY NOT NULL,
	"store_id" uuid,
	"shop_name" text NOT NULL,
	"order_id" text NOT NULL,
	"order_name" text NOT NULL,
	"ordered_at" timestamp with time zone NOT NULL,
	"country" text,
	"courier" text,
	"outcome" text NOT NULL,
	"state" text NOT NULL,
	"decided_by" text DEFAULT 'rules' NOT NULL,
	"note" text,
	"last_event_at" text,
	"final" boolean DEFAULT false NOT NULL,
	"checked_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "shipments" ADD CONSTRAINT "shipments_store_id_stores_id_fk" FOREIGN KEY ("store_id") REFERENCES "public"."stores"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "shipments_ordered_idx" ON "shipments" USING btree ("ordered_at");--> statement-breakpoint
CREATE INDEX "shipments_store_idx" ON "shipments" USING btree ("store_id");