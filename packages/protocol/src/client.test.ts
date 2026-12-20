import { expect, test } from "bun:test";
import { TakiClient } from "./client";

class FakeWS {
  static all: FakeWS[] = [];
  sent: string[] = [];
  onopen?: () => void;
  onmessage?: (e: { data: string }) => void;
  onclose?: (e: { code: number }) => void;
  onerror?: () => void;
  constructor(public url: string) {
    FakeWS.all.push(this);
  }
  send(s: string) {
    this.sent.push(s);
  }
  close() {
    this.onclose?.({ code: 1000 });
  }
}

test("saluda con el token, encola mientras conecta y reconecta solo", async () => {
  FakeWS.all = [];
  const c = new TakiClient({ url: "ws://x/ws", role: "phone", getToken: () => "tok", WebSocketImpl: FakeWS as any });
  const got: string[] = [];
  c.on((m) => got.push(m.type));
  c.connect();
  c.send({ type: "ready" });
  const ws = FakeWS.all[0];
  ws.onopen!();
  expect(ws.sent.map((s) => JSON.parse(s))).toEqual([{ type: "hello", role: "phone", token: "tok" }, { type: "ready" }]);
  ws.onmessage!({ data: JSON.stringify({ type: "pong" }) });
  expect(got).toEqual(["pong"]);
  ws.onclose!({ code: 1006 });
  expect(c.state).toBe("closed");
  await new Promise((r) => setTimeout(r, 350));
  expect(FakeWS.all.length).toBe(2);
  c.close();
});
