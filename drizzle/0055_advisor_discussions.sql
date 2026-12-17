CREATE TYPE "public"."discussion_source_kind" AS ENUM('file', 'link', 'text');--> statement-breakpoint
CREATE TABLE "advisor_discussion_messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"discussion_id" uuid NOT NULL,
	"role" "message_role" NOT NULL,
	"content" text NOT NULL,
	"author_id" uuid,
	"model" text,
	"tokens_in" integer,
	"tokens_out" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "advisor_discussion_sources" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"discussion_id" uuid NOT NULL,
	"kind" "discussion_source_kind" NOT NULL,
	"name" text NOT NULL,
	"blob_url" text,
	"mime" text,
	"size" integer,
	"url" text,
	"text" text,
	"added_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "advisor_discussions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"created_by" uuid,
	"title" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "advisor_discussion_messages" ADD CONSTRAINT "advisor_discussion_messages_discussion_id_advisor_discussions_id_fk" FOREIGN KEY ("discussion_id") REFERENCES "public"."advisor_discussions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "advisor_discussion_messages" ADD CONSTRAINT "advisor_discussion_messages_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "advisor_discussion_sources" ADD CONSTRAINT "advisor_discussion_sources_discussion_id_advisor_discussions_id_fk" FOREIGN KEY ("discussion_id") REFERENCES "public"."advisor_discussions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "advisor_discussion_sources" ADD CONSTRAINT "advisor_discussion_sources_added_by_users_id_fk" FOREIGN KEY ("added_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "advisor_discussions" ADD CONSTRAINT "advisor_discussions_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "advisor_discussions" ADD CONSTRAINT "advisor_discussions_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "advisor_discussion_messages_discussion_idx" ON "advisor_discussion_messages" USING btree ("discussion_id","created_at");--> statement-breakpoint
CREATE INDEX "advisor_discussion_sources_discussion_idx" ON "advisor_discussion_sources" USING btree ("discussion_id","created_at");--> statement-breakpoint
CREATE INDEX "advisor_discussions_company_idx" ON "advisor_discussions" USING btree ("company_id","updated_at");