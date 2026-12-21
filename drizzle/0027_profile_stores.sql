CREATE TABLE "profile_stores" (
	"profile_id" uuid NOT NULL,
	"store_id" uuid NOT NULL,
	CONSTRAINT "profile_stores_profile_id_store_id_pk" PRIMARY KEY("profile_id","store_id")
);
--> statement-breakpoint
ALTER TABLE "stores" DROP CONSTRAINT "stores_profile_id_profiles_id_fk";
--> statement-breakpoint
ALTER TABLE "profile_stores" ADD CONSTRAINT "profile_stores_profile_id_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "profile_stores" ADD CONSTRAINT "profile_stores_store_id_stores_id_fk" FOREIGN KEY ("store_id") REFERENCES "public"."stores"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
-- Keep today's links: every store stays in the profile it was in.
INSERT INTO "profile_stores" ("profile_id", "store_id") SELECT "profile_id", "id" FROM "stores" WHERE "profile_id" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "stores" DROP COLUMN "profile_id";