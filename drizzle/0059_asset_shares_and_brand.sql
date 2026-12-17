CREATE TABLE "asset_shares" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"asset_id" uuid NOT NULL,
	"token_hash" text NOT NULL,
	"recipients" text[] NOT NULL,
	"note" text,
	"kind" "asset_kind" NOT NULL,
	"title" text NOT NULL,
	"content" jsonb NOT NULL,
	"version" integer NOT NULL,
	"brand" jsonb,
	"sent_by" uuid,
	"sent_by_name" text,
	"revoked_at" timestamp with time zone,
	"first_viewed_at" timestamp with time zone,
	"views" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "companies" ADD COLUMN "brand_color" text;--> statement-breakpoint
ALTER TABLE "companies" ADD COLUMN "brand_logo_url" text;--> statement-breakpoint
ALTER TABLE "asset_shares" ADD CONSTRAINT "asset_shares_asset_id_discussion_assets_id_fk" FOREIGN KEY ("asset_id") REFERENCES "public"."discussion_assets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "asset_shares" ADD CONSTRAINT "asset_shares_sent_by_users_id_fk" FOREIGN KEY ("sent_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "asset_shares_token_idx" ON "asset_shares" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "asset_shares_asset_idx" ON "asset_shares" USING btree ("asset_id","created_at");