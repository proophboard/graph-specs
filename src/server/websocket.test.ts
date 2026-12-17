import { describe, expect, it } from "vitest";
import { acceptKey, encodeTextFrame } from "./websocket.js";

describe("websocket", () => {
  it("computes the RFC 6455 example accept key", () => {
    expect(acceptKey("dGhlIHNhbXBsZSBub25jZQ==")).toBe("s3pPLMBiTxaQ9kYGzzhZRbK+xOo=");
  });
  it("encodes short and medium text frames", () => {
    expect([...encodeTextFrame("hi")]).toEqual([0x81, 2, 0x68, 0x69]);
    const big = encodeTextFrame("x".repeat(300));
    expect(big[1]).toBe(126);
    expect(big.readUInt16BE(2)).toBe(300);
  });
});
