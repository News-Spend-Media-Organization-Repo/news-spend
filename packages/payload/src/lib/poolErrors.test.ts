import { afterEach, describe, expect, it } from "bun:test";
import { inspect } from "node:util";

import { postgresAdapter } from "@payloadcms/db-postgres";

import { startPostgres, stopPostgres } from "./__tests__/fakePostgres";
import { withPoolErrorHandler } from "./poolErrors";

const PASSWORD = "not-a-real-password";

const createPool = (port: number) => {
  const logged: unknown[][] = [];
  const logger = { error: (...args: unknown[]) => logged.push(args) };
  const adapter = withPoolErrorHandler(
    postgresAdapter({
      pool: {
        connectionString: `postgres://postgres:${PASSWORD}@127.0.0.1:${port}/railway`,
      },
    })
  ).init({ payload: { logger } as never });

  return { logged, pool: new adapter.pg.Pool(adapter.poolOptions) };
};

const dropIdleClient = async () => {
  const postgres = await startPostgres();
  const { logged, pool } = createPool(postgres.port);
  const client = await pool.connect();
  client.release();

  const removed = new Promise<void>((resolve) => {
    pool.once("remove", () => resolve());
  });
  postgres.restart();
  await removed;
  // The pool reports the error just after it removes the client.
  await new Promise((resolve) => setTimeout(resolve, 20));

  return { logged, pool };
};

afterEach(stopPostgres);

describe("withPoolErrorHandler", () => {
  // regression: Postgres restarted on 13 Dec 2026 and the unhandled pool error
  // took the API process down with it
  it("survives Postgres dropping an idle connection", async () => {
    const { pool } = await dropIdleClient();

    const client = await pool.connect();
    client.release();

    expect(pool.totalCount).toBe(1);
    await pool.end();
  });

  // A transaction holds its connection between queries, when neither the pool
  // nor a query is listening for errors on it.
  it("survives Postgres dropping a connection that is checked out", async () => {
    const postgres = await startPostgres();
    const { logged, pool } = createPool(postgres.port);
    const client = await pool.connect();

    const ended = new Promise<void>((resolve) => {
      client.once("end", () => resolve());
    });
    postgres.restart();
    await ended;
    client.release();

    const next = await pool.connect();
    expect(next).not.toBe(client);
    next.release();
    expect(inspect(logged, { depth: null })).not.toContain(PASSWORD);
    expect(logged).toHaveLength(1);
    await pool.end();
  });

  // regression: the same crash printed the whole pg client, password included
  it("logs the reason without the connection details", async () => {
    const { logged, pool } = await dropIdleClient();

    expect(logged).toEqual([
      [
        {
          code: "57P01",
          reason: "terminating connection due to administrator command",
        },
        "Postgres connection dropped",
      ],
    ]);
    expect(inspect(logged, { depth: null })).not.toContain(PASSWORD);
    await pool.end();
  });
});
