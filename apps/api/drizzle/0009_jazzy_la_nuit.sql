CREATE TABLE "insight_reactions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"insight_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "insights" ADD COLUMN "submitted_by_user_id" uuid;--> statement-breakpoint
ALTER TABLE "payout_destinations" ADD COLUMN "label" text;--> statement-breakpoint
ALTER TABLE "payout_destinations" ADD COLUMN "holder" text;--> statement-breakpoint
ALTER TABLE "payout_destinations" ADD COLUMN "bank" text;--> statement-breakpoint
ALTER TABLE "payout_destinations" ADD COLUMN "last4" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "preferred_payout_method" "payout_method" DEFAULT 'paypal' NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "extension_enabled" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "extension_mode" text DEFAULT 'ads' NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "extension_placement" text DEFAULT 'thinking_indicator' NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "extension_display_mode" text DEFAULT 'persist_until_5s' NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "extension_platforms" jsonb DEFAULT '["openai","gemini","grok","claude","deepseek"]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "insight_reactions" ADD CONSTRAINT "insight_reactions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "insight_reactions" ADD CONSTRAINT "insight_reactions_insight_id_insights_id_fk" FOREIGN KEY ("insight_id") REFERENCES "public"."insights"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "insight_reactions_unique" ON "insight_reactions" USING btree ("user_id","insight_id","kind");--> statement-breakpoint
CREATE INDEX "insight_reactions_insight_idx" ON "insight_reactions" USING btree ("insight_id","kind");--> statement-breakpoint
ALTER TABLE "insights" ADD CONSTRAINT "insights_submitted_by_user_id_users_id_fk" FOREIGN KEY ("submitted_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;