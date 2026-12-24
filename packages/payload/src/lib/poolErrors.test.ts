import { afterEach, describe, expect, it } from "bun:test";
import type { AddressInfo } from "node:net";
import { createServer, type Server, type Socket } from "node:net";
import { inspect } from "node:util";

import { postgresAdapter } from "@payloadcms/db-postgres";

import { withPoolErrorHandler } from "./poolErrors";

const PASSWORD = "not-a-real-password";

const message = (type: string, body: Buffer): Buffer => {
  const header = Buffer.alloc(5);
  header.write(type, 0, "latin1");
  header.writeInt32BE(body.length + 4, 1);
  return Buffer.concat([header, body]);
};

/** What Postgres sends each client as it restarts: a FATAL, then a hang-up. */
const ADMIN_SHUTDOWN = message(
  "E",
  Buffer.from(
    "SFATAL\0VFATAL\0C57P01\0Mterminating connection due to administrator command\0\0",
    "latin1"
  )
);
const AUTHENTICATION_OK = message("R", Buffer.alloc(4));
const READY_FOR_QUERY = message("Z", Buffer.from("I", "latin1"));

const servers: Server[] = [];

/** Just enough of Postgres to let a client connect and then be dropped. */
const startPostgres = async () => {
  const sockets: Socket[] = [];
  const server = createServer((socket) => {
    sockets.push(socket);
    socket.on("error", () => undefined);
    socket.once("data", () => {
      socket.write(Buffer.concat([AUTHENTICATION_OK, READY_FOR_QUERY]));
    });
  });
  servers.push(server);
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });
  return {
    port: (server.address() as AddressInfo).port,
    restart: () => {
      for (const socket of sockets.splice(0)) {
        socket.end(ADMIN_SHUTDOWN);
      }
    },
  };
};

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

afterEach(() => {
  for (const server of servers.splice(0)) {
    server.close();
  }
});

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
