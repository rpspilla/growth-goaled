CREATE TYPE "public"."brief_status" AS ENUM('generating', 'ready', 'failed');--> statement-breakpoint
CREATE TYPE "public"."call_status" AS ENUM('uploaded', 'transcribing', 'analyzing', 'ready', 'failed');--> statement-breakpoint
CREATE TYPE "public"."transcript_source" AS ENUM('recording', 'pasted', 'file');--> statement-breakpoint
CREATE TABLE "advisor_briefs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"conversation_id" uuid,
	"call_id" uuid,
	"status" "brief_status" DEFAULT 'generating' NOT NULL,
	"content" jsonb,
	"covers_until" timestamp with time zone,
	"error" text,
	"model" text,
	"tokens_in" integer,
	"tokens_out" integer,
	"started_at" timestamp with time zone,
	"reviewed_at" timestamp with time zone,
	"edited_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "recorded_calls" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"title" text NOT NULL,
	"held_on" date NOT NULL,
	"blob_url" text,
	"filename" text,
	"mime" text,
	"size" integer,
	"transcript" text,
	"transcript_source" "transcript_source",
	"duration_seconds" integer,
	"status" "call_status" DEFAULT 'uploaded' NOT NULL,
	"error" text,
	"uploaded_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "advisor_briefs" ADD CONSTRAINT "advisor_briefs_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "advisor_briefs" ADD CONSTRAINT "advisor_briefs_conversation_id_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."conversations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "advisor_briefs" ADD CONSTRAINT "advisor_briefs_call_id_recorded_calls_id_fk" FOREIGN KEY ("call_id") REFERENCES "public"."recorded_calls"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "advisor_briefs" ADD CONSTRAINT "advisor_briefs_edited_by_users_id_fk" FOREIGN KEY ("edited_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recorded_calls" ADD CONSTRAINT "recorded_calls_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recorded_calls" ADD CONSTRAINT "recorded_calls_uploaded_by_users_id_fk" FOREIGN KEY ("uploaded_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "advisor_briefs_company_idx" ON "advisor_briefs" USING btree ("company_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "advisor_briefs_conversation_idx" ON "advisor_briefs" USING btree ("conversation_id");--> statement-breakpoint
CREATE UNIQUE INDEX "advisor_briefs_call_idx" ON "advisor_briefs" USING btree ("call_id");--> statement-breakpoint
CREATE INDEX "recorded_calls_company_idx" ON "recorded_calls" USING btree ("company_id","held_on");