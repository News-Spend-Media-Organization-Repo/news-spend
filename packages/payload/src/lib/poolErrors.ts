import type { postgresAdapter } from "@payloadcms/db-postgres";

type PostgresAdapterObj = ReturnType<typeof postgresAdapter>;

type ErrorListener = (error: Error & { code?: string }) => void;

type PoolClient = {
  on(event: "error", listener: ErrorListener): unknown;
  once(event: "error", listener: ErrorListener): unknown;
};

type Pool = {
  on(event: "error", listener: ErrorListener): unknown;
  on(event: "connect", listener: (client: PoolClient) => void): unknown;
};

type ErrorLogger = {
  error(details: Record<string, unknown>, message: string): void;
};

const ignore = () => undefined;

/**
 * Keep the process alive when Postgres drops a connection.
 *
 * An `error` event nobody listens for ends the process, and every open
 * connection emits one when Postgres restarts. A bare pg Pool leaves two gaps:
 * it re-emits the error of an idle connection, and a connection held by a
 * transaction has no listener at all between queries. Recovery needs nothing
 * from us: the pool discards the broken connection and opens another on
 * demand, and a query cut off part-way still rejects to its caller.
 *
 * Every pool in the process needs this. One without it is enough to end it.
 *
 * Log fields picked off the error, never the error itself: pg attaches the
 * client to it, and the client carries the database password.
 */
export const handlePoolErrors = (pool: Pool, logger: ErrorLogger): void => {
  // Already logged by the client's own listener below.
  pool.on("error", ignore);
  pool.on("connect", (client) => {
    // One drop can emit several errors; only the first says why.
    client.once("error", (error) => {
      logger.error(
        { code: error.code, reason: error.message },
        "Postgres connection dropped"
      );
    });
    client.on("error", ignore);
  });
};

/** {@link handlePoolErrors} for the pool Payload's adapter creates itself. */
export const withPoolErrorHandler = (
  adapterObj: PostgresAdapterObj
): PostgresAdapterObj => ({
  ...adapterObj,
  init: (args) => {
    const adapter = adapterObj.init(args);

    class PoolWithHandler extends adapter.pg.Pool {
      constructor(...options: ConstructorParameters<typeof adapter.pg.Pool>) {
        super(...options);
        handlePoolErrors(this, args.payload.logger);
      }
    }

    // Inherit rather than copy or mutate: `pg` is a shared module object, and
    // createDatabase still needs its Client.
    adapter.pg = Object.create(adapter.pg, {
      Pool: { value: PoolWithHandler },
    });

    return adapter;
  },
});
