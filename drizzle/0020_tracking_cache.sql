CREATE TABLE "tracking_cache" (
	"number" text PRIMARY KEY NOT NULL,
	"data" jsonb,
	"error" text,
	"fetched_at" timestamp with time zone DEFAULT now() NOT NULL
);
