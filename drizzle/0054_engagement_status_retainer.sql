ALTER TABLE "companies" ALTER COLUMN "engagement_type" SET DATA TYPE text;--> statement-breakpoint
-- Advisory, Fractional and Project engagements were all live engagements: they become Active.
UPDATE "companies" SET "engagement_type" = 'active' WHERE "engagement_type" IS NOT NULL;--> statement-breakpoint
DROP TYPE "public"."engagement_type";--> statement-breakpoint
CREATE TYPE "public"."engagement_type" AS ENUM('active', 'inactive');--> statement-breakpoint
ALTER TABLE "companies" ALTER COLUMN "engagement_type" SET DATA TYPE "public"."engagement_type" USING "engagement_type"::"public"."engagement_type";--> statement-breakpoint
ALTER TABLE "companies" ADD COLUMN "monthly_retainer" text;