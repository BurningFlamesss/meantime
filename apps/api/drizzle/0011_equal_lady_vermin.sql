CREATE TYPE "public"."fund_method" AS ENUM('bank_transfer', 'wire', 'card', 'other');--> statement-breakpoint
CREATE TYPE "public"."fund_request_status" AS ENUM('pending', 'approved', 'rejected', 'cancelled');--> statement-breakpoint
CREATE TABLE "advertiser_fund_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"advertiser_id" uuid NOT NULL,
	"amount_micro" bigint NOT NULL,
	"method" "fund_method" NOT NULL,
	"reference" text NOT NULL,
	"payer_reference" text,
	"status" "fund_request_status" DEFAULT 'pending' NOT NULL,
	"receipt_reference" text,
	"reviewer_notes" text,
	"requested_at" timestamp with time zone DEFAULT now() NOT NULL,
	"resolved_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "user_rewards" ADD COLUMN "shipping_sealed" text;--> statement-breakpoint
ALTER TABLE "advertiser_fund_requests" ADD CONSTRAINT "advertiser_fund_requests_advertiser_id_advertisers_id_fk" FOREIGN KEY ("advertiser_id") REFERENCES "public"."advertisers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "advertiser_fund_requests_advertiser_idx" ON "advertiser_fund_requests" USING btree ("advertiser_id","requested_at");--> statement-breakpoint
CREATE INDEX "advertiser_fund_requests_status_idx" ON "advertiser_fund_requests" USING btree ("status","requested_at");--> statement-breakpoint
CREATE UNIQUE INDEX "advertiser_fund_requests_reference_uidx" ON "advertiser_fund_requests" USING btree ("reference");--> statement-breakpoint
ALTER TABLE "user_rewards" DROP COLUMN "shipping_name";--> statement-breakpoint
ALTER TABLE "user_rewards" DROP COLUMN "shipping_address";