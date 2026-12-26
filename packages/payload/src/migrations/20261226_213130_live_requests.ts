import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   CREATE TYPE "public"."enum_witness_reports_review_status" AS ENUM('pending', 'checking', 'verified', 'rejected');
  CREATE TYPE "public"."enum_live_requests_state" AS ENUM('Nationwide', 'Abia', 'Adamawa', 'Akwa Ibom', 'Anambra', 'Bauchi', 'Bayelsa', 'Benue', 'Borno', 'Cross River', 'Delta', 'Ebonyi', 'Edo', 'Ekiti', 'Enugu', 'FCT Abuja', 'Gombe', 'Imo', 'Jigawa', 'Kaduna', 'Kano', 'Katsina', 'Kebbi', 'Kogi', 'Kwara', 'Lagos', 'Nasarawa', 'Niger', 'Ogun', 'Ondo', 'Osun', 'Oyo', 'Plateau', 'Rivers', 'Sokoto', 'Taraba', 'Yobe', 'Zamfara');
  CREATE TYPE "public"."enum_live_requests_status" AS ENUM('draft', 'open', 'closed');
  CREATE TYPE "public"."enum_live_request_areas_state" AS ENUM('Abia', 'Adamawa', 'Akwa Ibom', 'Anambra', 'Bauchi', 'Bayelsa', 'Benue', 'Borno', 'Cross River', 'Delta', 'Ebonyi', 'Edo', 'Ekiti', 'Enugu', 'FCT Abuja', 'Gombe', 'Imo', 'Jigawa', 'Kaduna', 'Kano', 'Katsina', 'Kebbi', 'Kogi', 'Kwara', 'Lagos', 'Nasarawa', 'Niger', 'Ogun', 'Ondo', 'Osun', 'Oyo', 'Plateau', 'Rivers', 'Sokoto', 'Taraba', 'Yobe', 'Zamfara');
  CREATE TYPE "public"."enum_live_request_confirmations_answer" AS ENUM('seen', 'not-seen');
  CREATE TABLE "live_requests" (
  	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  	"title" varchar NOT NULL,
  	"instructions" varchar NOT NULL,
  	"state" "enum_live_requests_state" NOT NULL,
  	"area" varchar,
  	"status" "enum_live_requests_status" DEFAULT 'draft' NOT NULL,
  	"closes_at" timestamp(3) with time zone NOT NULL,
  	"alert_sent_at" timestamp(3) with time zone,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  CREATE TABLE "live_requests_rels" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"order" integer,
  	"parent_id" uuid NOT NULL,
  	"path" varchar NOT NULL,
  	"admins_id" uuid
  );
  
  CREATE TABLE "live_request_areas" (
  	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  	"user_id" uuid NOT NULL,
  	"state" "enum_live_request_areas_state" NOT NULL,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  CREATE TABLE "live_request_areas_rels" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"order" integer,
  	"parent_id" uuid NOT NULL,
  	"path" varchar NOT NULL,
  	"admins_id" uuid
  );
  
  CREATE TABLE "live_request_confirmations" (
  	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  	"report_id" uuid NOT NULL,
  	"user_id" uuid NOT NULL,
  	"answer" "enum_live_request_confirmations_answer" NOT NULL,
  	"key" varchar NOT NULL,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  CREATE TABLE "live_request_confirmations_rels" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"order" integer,
  	"parent_id" uuid NOT NULL,
  	"path" varchar NOT NULL,
  	"admins_id" uuid
  );
  
  ALTER TABLE "witness_reports" ADD COLUMN "live_request_id" uuid;
  ALTER TABLE "witness_reports" ADD COLUMN "reporter_id" uuid;
  ALTER TABLE "witness_reports" ADD COLUMN "review_status" "enum_witness_reports_review_status" DEFAULT 'pending';
  ALTER TABLE "witness_reports" ADD COLUMN "public_summary" varchar;
  ALTER TABLE "payload_locked_documents_rels" ADD COLUMN "live_requests_id" uuid;
  ALTER TABLE "payload_locked_documents_rels" ADD COLUMN "live_request_areas_id" uuid;
  ALTER TABLE "payload_locked_documents_rels" ADD COLUMN "live_request_confirmations_id" uuid;
  ALTER TABLE "live_requests_rels" ADD CONSTRAINT "live_requests_rels_parent_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."live_requests"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "live_requests_rels" ADD CONSTRAINT "live_requests_rels_admins_fk" FOREIGN KEY ("admins_id") REFERENCES "public"."admins"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "live_request_areas" ADD CONSTRAINT "live_request_areas_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "live_request_areas_rels" ADD CONSTRAINT "live_request_areas_rels_parent_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."live_request_areas"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "live_request_areas_rels" ADD CONSTRAINT "live_request_areas_rels_admins_fk" FOREIGN KEY ("admins_id") REFERENCES "public"."admins"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "live_request_confirmations" ADD CONSTRAINT "live_request_confirmations_report_id_witness_reports_id_fk" FOREIGN KEY ("report_id") REFERENCES "public"."witness_reports"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "live_request_confirmations" ADD CONSTRAINT "live_request_confirmations_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "live_request_confirmations_rels" ADD CONSTRAINT "live_request_confirmations_rels_parent_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."live_request_confirmations"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "live_request_confirmations_rels" ADD CONSTRAINT "live_request_confirmations_rels_admins_fk" FOREIGN KEY ("admins_id") REFERENCES "public"."admins"("id") ON DELETE cascade ON UPDATE no action;
  CREATE INDEX "live_requests_status_idx" ON "live_requests" USING btree ("status");
  CREATE INDEX "live_requests_updated_at_idx" ON "live_requests" USING btree ("updated_at");
  CREATE INDEX "live_requests_created_at_idx" ON "live_requests" USING btree ("created_at");
  CREATE INDEX "live_requests_rels_order_idx" ON "live_requests_rels" USING btree ("order");
  CREATE INDEX "live_requests_rels_parent_idx" ON "live_requests_rels" USING btree ("parent_id");
  CREATE INDEX "live_requests_rels_path_idx" ON "live_requests_rels" USING btree ("path");
  CREATE INDEX "live_requests_rels_admins_id_idx" ON "live_requests_rels" USING btree ("admins_id");
  CREATE UNIQUE INDEX "live_request_areas_user_idx" ON "live_request_areas" USING btree ("user_id");
  CREATE INDEX "live_request_areas_state_idx" ON "live_request_areas" USING btree ("state");
  CREATE INDEX "live_request_areas_updated_at_idx" ON "live_request_areas" USING btree ("updated_at");
  CREATE INDEX "live_request_areas_created_at_idx" ON "live_request_areas" USING btree ("created_at");
  CREATE INDEX "live_request_areas_rels_order_idx" ON "live_request_areas_rels" USING btree ("order");
  CREATE INDEX "live_request_areas_rels_parent_idx" ON "live_request_areas_rels" USING btree ("parent_id");
  CREATE INDEX "live_request_areas_rels_path_idx" ON "live_request_areas_rels" USING btree ("path");
  CREATE INDEX "live_request_areas_rels_admins_id_idx" ON "live_request_areas_rels" USING btree ("admins_id");
  CREATE INDEX "live_request_confirmations_report_idx" ON "live_request_confirmations" USING btree ("report_id");
  CREATE INDEX "live_request_confirmations_user_idx" ON "live_request_confirmations" USING btree ("user_id");
  CREATE UNIQUE INDEX "live_request_confirmations_key_idx" ON "live_request_confirmations" USING btree ("key");
  CREATE INDEX "live_request_confirmations_updated_at_idx" ON "live_request_confirmations" USING btree ("updated_at");
  CREATE INDEX "live_request_confirmations_created_at_idx" ON "live_request_confirmations" USING btree ("created_at");
  CREATE INDEX "live_request_confirmations_rels_order_idx" ON "live_request_confirmations_rels" USING btree ("order");
  CREATE INDEX "live_request_confirmations_rels_parent_idx" ON "live_request_confirmations_rels" USING btree ("parent_id");
  CREATE INDEX "live_request_confirmations_rels_path_idx" ON "live_request_confirmations_rels" USING btree ("path");
  CREATE INDEX "live_request_confirmations_rels_admins_id_idx" ON "live_request_confirmations_rels" USING btree ("admins_id");
  ALTER TABLE "witness_reports" ADD CONSTRAINT "witness_reports_live_request_id_live_requests_id_fk" FOREIGN KEY ("live_request_id") REFERENCES "public"."live_requests"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "witness_reports" ADD CONSTRAINT "witness_reports_reporter_id_users_id_fk" FOREIGN KEY ("reporter_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_live_requests_fk" FOREIGN KEY ("live_requests_id") REFERENCES "public"."live_requests"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_live_request_areas_fk" FOREIGN KEY ("live_request_areas_id") REFERENCES "public"."live_request_areas"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_live_request_confirmations_fk" FOREIGN KEY ("live_request_confirmations_id") REFERENCES "public"."live_request_confirmations"("id") ON DELETE cascade ON UPDATE no action;
  CREATE INDEX "witness_reports_live_request_idx" ON "witness_reports" USING btree ("live_request_id");
  CREATE INDEX "witness_reports_reporter_idx" ON "witness_reports" USING btree ("reporter_id");
  CREATE INDEX "payload_locked_documents_rels_live_requests_id_idx" ON "payload_locked_documents_rels" USING btree ("live_requests_id");
  CREATE INDEX "payload_locked_documents_rels_live_request_areas_id_idx" ON "payload_locked_documents_rels" USING btree ("live_request_areas_id");
  CREATE INDEX "payload_locked_documents_rels_live_request_confirmations_idx" ON "payload_locked_documents_rels" USING btree ("live_request_confirmations_id");`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "live_requests" DISABLE ROW LEVEL SECURITY;
  ALTER TABLE "live_requests_rels" DISABLE ROW LEVEL SECURITY;
  ALTER TABLE "live_request_areas" DISABLE ROW LEVEL SECURITY;
  ALTER TABLE "live_request_areas_rels" DISABLE ROW LEVEL SECURITY;
  ALTER TABLE "live_request_confirmations" DISABLE ROW LEVEL SECURITY;
  ALTER TABLE "live_request_confirmations_rels" DISABLE ROW LEVEL SECURITY;
  DROP TABLE "live_requests" CASCADE;
  DROP TABLE "live_requests_rels" CASCADE;
  DROP TABLE "live_request_areas" CASCADE;
  DROP TABLE "live_request_areas_rels" CASCADE;
  DROP TABLE "live_request_confirmations" CASCADE;
  DROP TABLE "live_request_confirmations_rels" CASCADE;
  ALTER TABLE "witness_reports" DROP CONSTRAINT IF EXISTS "witness_reports_live_request_id_live_requests_id_fk";
  
  ALTER TABLE "witness_reports" DROP CONSTRAINT IF EXISTS "witness_reports_reporter_id_users_id_fk";
  
  ALTER TABLE "payload_locked_documents_rels" DROP CONSTRAINT IF EXISTS "payload_locked_documents_rels_live_requests_fk";
  
  ALTER TABLE "payload_locked_documents_rels" DROP CONSTRAINT IF EXISTS "payload_locked_documents_rels_live_request_areas_fk";
  
  ALTER TABLE "payload_locked_documents_rels" DROP CONSTRAINT IF EXISTS "payload_locked_documents_rels_live_request_confirmations_fk";
  
  DROP INDEX "witness_reports_live_request_idx";
  DROP INDEX "witness_reports_reporter_idx";
  DROP INDEX "payload_locked_documents_rels_live_requests_id_idx";
  DROP INDEX "payload_locked_documents_rels_live_request_areas_id_idx";
  DROP INDEX "payload_locked_documents_rels_live_request_confirmations_idx";
  ALTER TABLE "witness_reports" DROP COLUMN "live_request_id";
  ALTER TABLE "witness_reports" DROP COLUMN "reporter_id";
  ALTER TABLE "witness_reports" DROP COLUMN "review_status";
  ALTER TABLE "witness_reports" DROP COLUMN "public_summary";
  ALTER TABLE "payload_locked_documents_rels" DROP COLUMN "live_requests_id";
  ALTER TABLE "payload_locked_documents_rels" DROP COLUMN "live_request_areas_id";
  ALTER TABLE "payload_locked_documents_rels" DROP COLUMN "live_request_confirmations_id";
  DROP TYPE "public"."enum_witness_reports_review_status";
  DROP TYPE "public"."enum_live_requests_state";
  DROP TYPE "public"."enum_live_requests_status";
  DROP TYPE "public"."enum_live_request_areas_state";
  DROP TYPE "public"."enum_live_request_confirmations_answer";`)
}
