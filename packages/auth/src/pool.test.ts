import { afterAll, expect, it } from "bun:test";

import {
  startPostgres,
  stopPostgres,
} from "@news-spend-media/payload/lib/__tests__/fakePostgres";

afterAll(stopPostgres);

// regression: sign-in has its own pool, so the handler on Payload's did not
// stop a Postgres restart from ending the API process
it("survives Postgres dropping sign-in's connections", async () => {
  const postgres = await startPostgres();
  const original = process.env.DATABASE_URI;
  process.env.DATABASE_URI = `postgres://postgres:not-a-real-password@127.0.0.1:${postgres.port}/railway`;
  const { pool } = await import("./pool");
  process.env.DATABASE_URI = original;

  const idle = await pool.connect();
  const held = await pool.connect();
  const ended = Promise.all(
    [idle, held].map(
      (client) => new Promise<void>((resolve) => client.once("end", resolve))
    )
  );
  idle.release();
  postgres.restart();
  await ended;
  held.release();

  const next = await pool.connect();
  expect([idle, held]).not.toContain(next);
  next.release();
  await pool.end();
});
