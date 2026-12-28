import type { MigrateDownArgs, MigrateUpArgs } from "@payloadcms/db-postgres";
import { sql } from "@payloadcms/db-postgres";

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "partner_conversions" ADD COLUMN "user_order_number" varchar;
  ALTER TABLE "partner_conversions" ADD COLUMN "order_number_submitted_at" timestamp(3) with time zone;
  CREATE INDEX "partner_conversions_user_order_number_idx" ON "partner_conversions" USING btree ("user_order_number");`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   DROP INDEX "partner_conversions_user_order_number_idx";
  ALTER TABLE "partner_conversions" DROP COLUMN "user_order_number";
  ALTER TABLE "partner_conversions" DROP COLUMN "order_number_submitted_at";`)
}
