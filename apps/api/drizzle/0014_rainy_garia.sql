ALTER TYPE "public"."fund_method" ADD VALUE 'stripe';--> statement-breakpoint
ALTER TYPE "public"."fund_method" ADD VALUE 'nepal_qr';--> statement-breakpoint
ALTER TYPE "public"."payout_method" ADD VALUE 'esewa';--> statement-breakpoint
ALTER TYPE "public"."payout_method" ADD VALUE 'khalti';--> statement-breakpoint
ALTER TABLE "advertiser_fund_requests" ADD COLUMN "processor_session_id" text;--> statement-breakpoint
ALTER TABLE "advertiser_fund_requests" ADD COLUMN "surcharge_micro" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "advertiser_fund_requests" ADD COLUMN "local_amount_minor" bigint;--> statement-breakpoint
ALTER TABLE "advertiser_fund_requests" ADD COLUMN "local_currency" text;--> statement-breakpoint
ALTER TABLE "advertiser_fund_requests" ADD COLUMN "paid_reported_at" timestamp with time zone;--> statement-breakpoint
CREATE UNIQUE INDEX "advertiser_fund_requests_processor_session_uidx" ON "advertiser_fund_requests" USING btree ("processor_session_id");