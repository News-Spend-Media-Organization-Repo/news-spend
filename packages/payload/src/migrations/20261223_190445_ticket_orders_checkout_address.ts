import type { MigrateDownArgs, MigrateUpArgs } from '@payloadcms/db-postgres'
import { sql } from '@payloadcms/db-postgres'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "ticket_orders" ADD COLUMN "checkout_origin" varchar;
  ALTER TABLE "ticket_orders" ADD COLUMN "checkout_return_url" varchar;`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "ticket_orders" DROP COLUMN "checkout_origin";
  ALTER TABLE "ticket_orders" DROP COLUMN "checkout_return_url";`)
}
