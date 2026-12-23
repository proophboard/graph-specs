import { createHash } from "node:crypto";
import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";

/**
 * Minimal server-side WebSocket (RFC 6455) used to push events to browsers.
 * Only supports what we need: handshake, outgoing text frames, ping/close handling.
 * Incoming data frames from clients are ignored.
 */

const GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";

export function acceptKey(clientKey: string): string {
  return createHash("sha1").update(clientKey + GUID).digest("base64");
}

export function encodeTextFrame(text: string): Buffer {
  const payload = Buffer.from(text, "utf8");
  const len = payload.length;
  let header: Buffer;
  if (len < 126) {
    header = Buffer.from([0x81, len]);
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x81;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x81;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, payload]);
}

export class WebSocketHub {
  private clients = new Set<Duplex>();

  get size(): number {
    return this.clients.size;
  }

  /** Call from the http server's `upgrade` event. */
  handleUpgrade(req: IncomingMessage, socket: Duplex): void {
    const key = req.headers["sec-websocket-key"];
    if (typeof key !== "string") {
      socket.end("HTTP/1.1 400 Bad Request\r\n\r\n");
      return;
    }
    socket.write(
      "HTTP/1.1 101 Switching Protocols\r\n" +
        "Upgrade: websocket\r\n" +
        "Connection: Upgrade\r\n" +
        `Sec-WebSocket-Accept: ${acceptKey(key)}\r\n\r\n`,
    );
    this.clients.add(socket);
    const drop = () => this.clients.delete(socket);
    socket.on("close", drop);
    socket.on("error", drop);
    socket.on("data", (buf: Buffer) => {
      const first = buf[0] ?? 0;
      const opcode = first & 0x0f;
      const isMasked = ((buf[1] ?? 0) & 0x80) !== 0;

      if (opcode === 0x8) {
        // close: echo and end
        socket.end(Buffer.from([0x88, 0x00]));
        drop();
      } else if (opcode === 0x9) {
        // ping -> pong (control frames carry <126 bytes; we send an empty pong)
        socket.write(Buffer.from([0x8a, 0x00]));
      } else if (opcode === 0x1 && isMasked) {
        // text frame from client (masked)
        try {
          // Minimal unmasking to see if it's a ping message
          const len = (buf[1] ?? 0) & 0x7f;
          if (len < 126) {
            const mask = buf.slice(2, 6);
            const payload = buf.slice(6, 6 + len);
            const unmasked = Buffer.alloc(len);
            for (let i = 0; i < len; i++) {
              unmasked[i] = payload[i]! ^ mask[i % 4]!;
            }
            const msg = JSON.parse(unmasked.toString("utf8"));
            if (msg.type === "ping") {
              socket.write(encodeTextFrame(JSON.stringify({ type: "ping" })));
            }
          }
        } catch {
          // ignore malformed JSON or other frames
        }
      }
    });
  }

  broadcast(message: unknown): void {
    const frame = encodeTextFrame(JSON.stringify(message));
    for (const client of this.clients) client.write(frame);
  }

  closeAll(): void {
    for (const client of this.clients) client.destroy();
    this.clients.clear();
  }
}
