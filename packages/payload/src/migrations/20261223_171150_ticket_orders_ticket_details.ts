import type { MigrateDownArgs, MigrateUpArgs } from '@payloadcms/db-postgres'
import { sql } from '@payloadcms/db-postgres'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   CREATE TYPE "public"."enum_ticket_orders_payment_stage" AS ENUM('unpaid', 'checking');
  ALTER TABLE "ticket_orders" ADD COLUMN "purchase_expires_at" timestamp(3) with time zone;
  ALTER TABLE "ticket_orders" ADD COLUMN "payment_stage" "enum_ticket_orders_payment_stage";
  ALTER TABLE "ticket_orders" ADD COLUMN "event_image_url" varchar;
  ALTER TABLE "ticket_orders" ADD COLUMN "event_venue" varchar;
  ALTER TABLE "ticket_orders" ADD COLUMN "event_address" varchar;
  ALTER TABLE "ticket_orders" ADD COLUMN "event_ends_at" timestamp(3) with time zone;
  ALTER TABLE "ticket_orders" ADD COLUMN "event_timezone" varchar;
  ALTER TABLE "ticket_orders" ADD COLUMN "event_cancelled_at" timestamp(3) with time zone;
  CREATE INDEX "ticket_orders_event_ends_at_idx" ON "ticket_orders" USING btree ("event_ends_at");`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   DROP INDEX "ticket_orders_event_ends_at_idx";
  ALTER TABLE "ticket_orders" DROP COLUMN "purchase_expires_at";
  ALTER TABLE "ticket_orders" DROP COLUMN "payment_stage";
  ALTER TABLE "ticket_orders" DROP COLUMN "event_image_url";
  ALTER TABLE "ticket_orders" DROP COLUMN "event_venue";
  ALTER TABLE "ticket_orders" DROP COLUMN "event_address";
  ALTER TABLE "ticket_orders" DROP COLUMN "event_ends_at";
  ALTER TABLE "ticket_orders" DROP COLUMN "event_timezone";
  ALTER TABLE "ticket_orders" DROP COLUMN "event_cancelled_at";
  DROP TYPE "public"."enum_ticket_orders_payment_stage";`)
}
