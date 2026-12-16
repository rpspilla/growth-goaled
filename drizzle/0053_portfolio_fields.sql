CREATE TYPE "public"."engagement_type" AS ENUM('advisory', 'fractional', 'project');--> statement-breakpoint
CREATE TYPE "public"."equity_unit" AS ENUM('shares', 'percent');--> statement-breakpoint
ALTER TABLE "companies" ADD COLUMN "engagement_type" "engagement_type";--> statement-breakpoint
ALTER TABLE "companies" ADD COLUMN "equity_value" numeric;--> statement-breakpoint
ALTER TABLE "companies" ADD COLUMN "equity_unit" "equity_unit";--> statement-breakpoint
ALTER TABLE "companies" ADD COLUMN "gp_contact" text;--> statement-breakpoint
ALTER TABLE "companies" ADD COLUMN "next_step" text;