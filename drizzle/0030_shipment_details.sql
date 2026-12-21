ALTER TABLE "shipments" ADD COLUMN "amount" numeric;--> statement-breakpoint
ALTER TABLE "shipments" ADD COLUMN "currency" text;--> statement-breakpoint
ALTER TABLE "shipments" ADD COLUMN "cod" boolean;--> statement-breakpoint
ALTER TABLE "shipments" ADD COLUMN "reason" text;--> statement-breakpoint
ALTER TABLE "shipments" ADD COLUMN "delivered_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "shipments" ADD COLUMN "pickup_days" integer;