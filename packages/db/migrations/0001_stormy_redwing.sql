CREATE TYPE "public"."confidence" AS ENUM('high', 'medium', 'low');--> statement-breakpoint
CREATE TYPE "public"."profile_status" AS ENUM('draft', 'approved');--> statement-breakpoint
CREATE TYPE "public"."track" AS ENUM('ai_pm', 'growth_ecom', 'launch_tpm');--> statement-breakpoint
CREATE TABLE "settings" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"json" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "agent_runs" ADD COLUMN "cache_read_tokens" integer;--> statement-breakpoint
ALTER TABLE "agent_runs" ADD COLUMN "search_count" integer;--> statement-breakpoint
ALTER TABLE "companies" ADD COLUMN "careers_url" text;--> statement-breakpoint
ALTER TABLE "companies" ADD COLUMN "last_fetched_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "cv_versions" ADD COLUMN "file_name" text;--> statement-breakpoint
ALTER TABLE "cv_versions" ADD COLUMN "mime_type" text;--> statement-breakpoint
ALTER TABLE "cv_versions" ADD COLUMN "file_data" "bytea";--> statement-breakpoint
ALTER TABLE "evaluations" ADD COLUMN "confidence" "confidence";--> statement-breakpoint
ALTER TABLE "evaluations" ADD COLUMN "track" "track";--> statement-breakpoint
ALTER TABLE "evaluations" ADD COLUMN "hard_gates_hit" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "company_name" text;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "source_ref" text;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "parsed_json" jsonb;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "filter_reason" text;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "evaluated_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "profile_versions" ADD COLUMN "status" "profile_status" DEFAULT 'draft' NOT NULL;--> statement-breakpoint
ALTER TABLE "profile_versions" ADD COLUMN "approved_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "settings" ADD CONSTRAINT "settings_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;