CREATE TABLE "street_lookups" (
	"key" text PRIMARY KEY NOT NULL,
	"country_code" text NOT NULL,
	"city" text NOT NULL,
	"street" text NOT NULL,
	"found" boolean NOT NULL,
	"road" text,
	"place" text,
	"lat" text,
	"lon" text,
	"checked_at" timestamp with time zone DEFAULT now() NOT NULL
);
