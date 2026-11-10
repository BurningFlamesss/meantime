CREATE TYPE "public"."insight_review_type" AS ENUM('automated', 'human');--> statement-breakpoint
CREATE TYPE "public"."insight_source" AS ENUM('editorial', 'advertiser');--> statement-breakpoint
CREATE TYPE "public"."insight_status" AS ENUM('draft', 'needs_review', 'approved', 'published', 'rejected', 'suspended', 'expired');--> statement-breakpoint
CREATE TYPE "public"."interest_type" AS ENUM('declared', 'discovered');--> statement-breakpoint
CREATE TYPE "public"."reward_claim_status" AS ENUM('eligible', 'requested', 'approved', 'fulfilled', 'rejected', 'cancelled');--> statement-breakpoint
CREATE TYPE "public"."reward_milestone_status" AS ENUM('active', 'paused', 'retired');--> statement-breakpoint
CREATE TYPE "public"."reward_type" AS ENUM('digital', 'physical');--> statement-breakpoint
CREATE TABLE "insight_deliveries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"insight_id" uuid NOT NULL,
	"delivered_at" timestamp with time zone DEFAULT now() NOT NULL,
	"clicked_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "insight_preferences" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"topics" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"include_sponsored" boolean DEFAULT true NOT NULL,
	"max_per_day" integer DEFAULT 5 NOT NULL,
	"discovery_enabled" boolean DEFAULT true NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "insight_reviews" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"insight_id" uuid NOT NULL,
	"review_type" "insight_review_type" NOT NULL,
	"reviewer_id" text,
	"decision" text NOT NULL,
	"reason" text,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "insights" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"title" text NOT NULL,
	"introduction" text NOT NULL,
	"content" text NOT NULL,
	"category_id" text NOT NULL,
	"source_type" "insight_source" DEFAULT 'editorial' NOT NULL,
	"advertiser_id" uuid,
	"destination_url" text,
	"cta_label" text,
	"estimated_read_seconds" integer DEFAULT 60 NOT NULL,
	"source_attribution" text,
	"author_attribution" text,
	"editorial_status" "insight_status" DEFAULT 'draft' NOT NULL,
	"moderation_decision" "moderation_decision",
	"moderation_score" integer,
	"moderation_reasons" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"published_at" timestamp with time zone,
	"last_reviewed_at" timestamp with time zone,
	"expires_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "interest_interactions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"category_id" text NOT NULL,
	"interaction_type" text NOT NULL,
	"source_entity_id" text,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "reward_milestones" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"required_verified_views" integer NOT NULL,
	"reward_type" "reward_type" NOT NULL,
	"reward_description" text NOT NULL,
	"estimated_cost_micro" bigint DEFAULT 0 NOT NULL,
	"bonus_micro" bigint DEFAULT 0 NOT NULL,
	"status" "reward_milestone_status" DEFAULT 'paused' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user_interests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"category_id" text NOT NULL,
	"interest_type" "interest_type" NOT NULL,
	"confidence" integer DEFAULT 0 NOT NULL,
	"source" text,
	"dismissed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user_rewards" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"milestone_id" uuid NOT NULL,
	"claim_status" "reward_claim_status" DEFAULT 'eligible' NOT NULL,
	"shipping_name" text,
	"shipping_address" text,
	"shipping_country" text,
	"claimed_at" timestamp with time zone,
	"reviewed_at" timestamp with time zone,
	"fulfilled_at" timestamp with time zone,
	"reviewer_notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "campaigns" ADD COLUMN "target_interest_categories" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "campaigns" ADD COLUMN "objective" text;--> statement-breakpoint
ALTER TABLE "campaigns" ADD COLUMN "total_budget_micro" bigint;--> statement-breakpoint
ALTER TABLE "campaigns" ADD COLUMN "starts_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "campaigns" ADD COLUMN "ends_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "impressions" ADD COLUMN "waiting_session_id" uuid;--> statement-breakpoint
ALTER TABLE "impressions" ADD COLUMN "rotation_index" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "referrals" ADD COLUMN "funding_status" text DEFAULT 'unfunded' NOT NULL;--> statement-breakpoint
ALTER TABLE "referrals" ADD COLUMN "funded_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "referrals" ADD COLUMN "payable_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "referrals" ADD COLUMN "reversed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "insight_deliveries" ADD CONSTRAINT "insight_deliveries_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "insight_deliveries" ADD CONSTRAINT "insight_deliveries_insight_id_insights_id_fk" FOREIGN KEY ("insight_id") REFERENCES "public"."insights"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "insight_preferences" ADD CONSTRAINT "insight_preferences_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "insight_reviews" ADD CONSTRAINT "insight_reviews_insight_id_insights_id_fk" FOREIGN KEY ("insight_id") REFERENCES "public"."insights"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "insights" ADD CONSTRAINT "insights_advertiser_id_advertisers_id_fk" FOREIGN KEY ("advertiser_id") REFERENCES "public"."advertisers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "interest_interactions" ADD CONSTRAINT "interest_interactions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_interests" ADD CONSTRAINT "user_interests_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_rewards" ADD CONSTRAINT "user_rewards_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_rewards" ADD CONSTRAINT "user_rewards_milestone_id_reward_milestones_id_fk" FOREIGN KEY ("milestone_id") REFERENCES "public"."reward_milestones"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "insight_deliveries_user_idx" ON "insight_deliveries" USING btree ("user_id","delivered_at");--> statement-breakpoint
CREATE UNIQUE INDEX "insight_deliveries_user_insight_uidx" ON "insight_deliveries" USING btree ("user_id","insight_id");--> statement-breakpoint
CREATE INDEX "insight_reviews_insight_idx" ON "insight_reviews" USING btree ("insight_id","created_at");--> statement-breakpoint
CREATE INDEX "insights_status_idx" ON "insights" USING btree ("editorial_status","published_at");--> statement-breakpoint
CREATE INDEX "insights_category_idx" ON "insights" USING btree ("category_id");--> statement-breakpoint
CREATE INDEX "insights_advertiser_idx" ON "insights" USING btree ("advertiser_id");--> statement-breakpoint
CREATE INDEX "interest_interactions_user_idx" ON "interest_interactions" USING btree ("user_id","occurred_at");--> statement-breakpoint
CREATE UNIQUE INDEX "reward_milestones_name_uidx" ON "reward_milestones" USING btree ("name");--> statement-breakpoint
CREATE UNIQUE INDEX "user_interests_unique" ON "user_interests" USING btree ("user_id","category_id","interest_type");--> statement-breakpoint
CREATE INDEX "user_interests_user_idx" ON "user_interests" USING btree ("user_id","interest_type");--> statement-breakpoint
CREATE UNIQUE INDEX "user_rewards_user_milestone_uidx" ON "user_rewards" USING btree ("user_id","milestone_id");