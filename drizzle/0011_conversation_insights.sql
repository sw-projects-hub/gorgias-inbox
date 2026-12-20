CREATE TABLE "conversation_insights" (
	"conversation_id" uuid PRIMARY KEY NOT NULL,
	"basis" timestamp with time zone NOT NULL,
	"summary" text NOT NULL,
	"intent" text NOT NULL,
	"mood" text NOT NULL,
	"urgency" integer NOT NULL,
	"next_step" text NOT NULL,
	"lang" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "conversation_insights" ADD CONSTRAINT "conversation_insights_conversation_id_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."conversations"("id") ON DELETE cascade ON UPDATE no action;