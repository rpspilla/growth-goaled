CREATE TYPE "public"."asset_kind" AS ENUM('one_pager', 'document', 'slides', 'proposal');--> statement-breakpoint
CREATE TABLE "discussion_assets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"discussion_id" uuid NOT NULL,
	"kind" "asset_kind" NOT NULL,
	"title" text NOT NULL,
	"brief" text NOT NULL,
	"revisions" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"content" jsonb NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"model" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "discussion_assets" ADD CONSTRAINT "discussion_assets_discussion_id_advisor_discussions_id_fk" FOREIGN KEY ("discussion_id") REFERENCES "public"."advisor_discussions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discussion_assets" ADD CONSTRAINT "discussion_assets_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "discussion_assets_discussion_idx" ON "discussion_assets" USING btree ("discussion_id","created_at");