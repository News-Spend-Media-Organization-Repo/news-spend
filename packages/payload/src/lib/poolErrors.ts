import type { postgresAdapter } from "@payloadcms/db-postgres";

type PostgresAdapterObj = ReturnType<typeof postgresAdapter>;

const ignore = () => undefined;

/**
 * Keep the process alive when Postgres drops a connection.
 *
 * An `error` event nobody listens for ends the process, and every open
 * connection emits one when Postgres restarts. Payload's adapter leaves two
 * gaps: the pool re-emits the error of an idle connection, and a connection
 * held by a transaction has no listener at all between queries. Recovery needs
 * nothing from us: the pool discards the broken connection and opens another
 * on demand, and a query cut off part-way still rejects to its caller.
 *
 * Log fields picked off the error, never the error itself: pg attaches the
 * client to it, and the client carries the database password.
 */
export const withPoolErrorHandler = (
  adapterObj: PostgresAdapterObj
): PostgresAdapterObj => ({
  ...adapterObj,
  init: (args) => {
    const adapter = adapterObj.init(args);

    class Pool extends adapter.pg.Pool {
      constructor(...options: ConstructorParameters<typeof adapter.pg.Pool>) {
        super(...options);
        // Already logged by the client's own listener below.
        this.on("error", ignore);
        this.on("connect", (client) => {
          // One drop can emit several errors; only the first says why.
          client.once("error", (error: Error & { code?: string }) => {
            args.payload.logger.error(
              { code: error.code, reason: error.message },
              "Postgres connection dropped"
            );
          });
          client.on("error", ignore);
        });
      }
    }

    // Inherit rather than copy or mutate: `pg` is a shared module object, and
    // createDatabase still needs its Client.
    adapter.pg = Object.create(adapter.pg, { Pool: { value: Pool } });

    return adapter;
  },
});
