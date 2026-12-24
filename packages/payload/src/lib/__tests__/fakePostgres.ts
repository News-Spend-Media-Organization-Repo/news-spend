import type { AddressInfo } from "node:net";
import { createServer, type Server, type Socket } from "node:net";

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
export const startPostgres = async () => {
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

export const stopPostgres = () => {
  for (const server of servers.splice(0)) {
    server.close();
  }
};
