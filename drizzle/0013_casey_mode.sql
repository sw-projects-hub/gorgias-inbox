CREATE TABLE "casey_choices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"conversation_id" uuid,
	"profile_id" uuid,
	"intent" text NOT NULL,
	"mood" text NOT NULL,
	"summary" text NOT NULL,
	"recommended" text,
	"chosen" text NOT NULL,
	"custom" boolean DEFAULT false NOT NULL,
	"took_recommended" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "conversation_insights" ADD COLUMN "options" jsonb;--> statement-breakpoint
ALTER TABLE "casey_choices" ADD CONSTRAINT "casey_choices_conversation_id_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."conversations"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "casey_choices" ADD CONSTRAINT "casey_choices_profile_id_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "casey_choices_intent_idx" ON "casey_choices" USING btree ("intent","created_at");