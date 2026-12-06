import type { IncomingMessage, Server } from "node:http";
import type { Duplex } from "node:stream";

import { WebSocketServer } from "ws";

import { allowedOrigins } from "../middlewares/cors.js";
import { attachTerminal } from "../services/terminalSessions.js";

export const TERMINAL_SOCKET_PATH = "/api/runtime/terminal";

function reject(socket: Duplex, status: number, message: string): void {
  socket.write(`HTTP/1.1 ${status} ${message}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
  socket.destroy();
}

/** Atende ws://127.0.0.1:PORT/api/runtime/terminal?ticket=... no mesmo servidor HTTP da API. */
export function attachTerminalServer(server: Server): WebSocketServer {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 1024 * 1024 });

  server.on("upgrade", (request: IncomingMessage, socket: Duplex, head: Buffer) => {
    const url = new URL(request.url ?? "/", "http://localhost");
    if (url.pathname !== TERMINAL_SOCKET_PATH) {
      reject(socket, 404, "Not Found");
      return;
    }
    const origin = request.headers.origin;
    if (origin && !allowedOrigins.has(origin)) {
      reject(socket, 403, "Forbidden");
      return;
    }
    wss.handleUpgrade(request, socket, head, (ws) => {
      attachTerminal(ws, url.searchParams.get("ticket"));
    });
  });

  return wss;
}
