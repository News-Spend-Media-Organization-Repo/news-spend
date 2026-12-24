import logger from "@news-spend-media/logger";
import { handlePoolErrors } from "@news-spend-media/payload/lib/poolErrors";
import pg from "pg";

export const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URI,
});

handlePoolErrors(pool, logger);
