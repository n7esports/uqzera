import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WebSocketRelayClient, type RelayProofSigner } from "./relayClient";

class MockWebSocket {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;
  static instances: MockWebSocket[] = [];

  readyState = MockWebSocket.CONNECTING;
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onmessage: ((_event: { data: unknown }) => void) | null = null;
  send = vi.fn();

  readonly url: string;

  constructor(url: string) {
    this.url = url;
    MockWebSocket.instances.push(this);
  }

  open(): void {
    this.readyState = MockWebSocket.OPEN;
    this.onopen?.();
  }

  close(): void {
    this.readyState = MockWebSocket.CLOSED;
    this.onclose?.();
  }

  message(data: unknown): void {
    this.onmessage?.({ data });
  }
}

function sentMessages(socket: MockWebSocket): Array<Record<string, unknown>> {
  return socket.send.mock.calls.map(([message]) => JSON.parse(message as string));
}

function makeSignedEnvelopePacket(
  id: string,
  recipientPubKey: string,
): Record<string, unknown> {
  return {
    type: "message",
    id,
    senderPubKey: `uqz1.${"b2".repeat(64)}`,
    senderEncryptionPubKey: `uqz1.${"c3".repeat(64)}`,
    signature: "test-signature",
    envelope: {
      recipientPubKey,
      ephemeralPubKey: `uqz1.${"d4".repeat(64)}`,
      nonce: "test-nonce",
      ciphertext: "test-ciphertext",
      timestamp: 1_800_000_000_000,
      counter: 0,
    },
  };
}

function createTestSigner(): RelayProofSigner {
  return {
    sign: (message: Uint8Array) => {
      const out = new Uint8Array(64);
      out.set(message.subarray(0, Math.min(64, message.length)));
      return out;
    },
  };
}

beforeEach(() => {
  MockWebSocket.instances = [];
  vi.stubGlobal("WebSocket", MockWebSocket);
  vi.stubEnv("NEXT_PUBLIC_RELAY_URL", "");
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("WebSocketRelayClient", () => {
  it("stays safely offline when no relay URL is configured", async () => {
    const client = new WebSocketRelayClient();
    const onStatus = vi.fn();

    client.onStatus(onStatus);
    expect(onStatus).toHaveBeenCalledWith("offline");
    expect(MockWebSocket.instances).toHaveLength(0);
    await client.publish("channel-1", "sealed");
    await client.ack("message-1");
    await client.connect("");
    expect(MockWebSocket.instances).toHaveLength(0);
  });

  it("connects, subscribes, publishes, acknowledges and delivers messages with proof-of-possession", async () => {
    const tokenProvider = vi.fn(async () => ({
      token: "v1.9999999999999.abc.sig",
      expiresAt: Date.now() + 300_000,
    }));
    vi.stubEnv("NEXT_PUBLIC_RELAY_TOKEN", "should-be-ignored");
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});

    const client = new WebSocketRelayClient("", {
      signer: createTestSigner(),
      tokenProvider,
    });
    const connection = client.connect("wss://relay.example.test");
    await vi.waitFor(() => expect(MockWebSocket.instances).toHaveLength(1));

    const onMessage = vi.fn();
    client.subscribe("channel-1", onMessage);
    const socket = MockWebSocket.instances[0];
    const packet = makeSignedEnvelopePacket("message-1", "channel-1");

    expect(socket.url).toBe("wss://relay.example.test");
    socket.open();
    await connection;

    const publish = client.publish("channel-1", JSON.stringify(packet));
    await vi.waitFor(() => expect(sentMessages(socket)).toHaveLength(2));
    const publishRequest = sentMessages(socket)[1];
    socket.message(JSON.stringify({ id: publishRequest.id, status: "ok" }));
    await publish;

    socket.message(JSON.stringify({ type: "message", packet }));
    const acknowledge = client.ack("message-1");
    await vi.waitFor(() => expect(sentMessages(socket)).toHaveLength(3));
    const ackRequest = sentMessages(socket)[2];
    socket.message(JSON.stringify({ id: ackRequest.id, status: "ok" }));
    await acknowledge;

    expect(sentMessages(socket)).toEqual([
      {
        type: "subscribe",
        id: expect.any(String),
        recipientPubKey: "channel-1",
        timestamp: expect.any(Number),
        signature: expect.any(String),
        authToken: "v1.9999999999999.abc.sig",
      },
      {
        type: "publish",
        id: expect.any(String),
        packet,
        authToken: "v1.9999999999999.abc.sig",
      },
      {
        type: "ack",
        id: expect.any(String),
        messageId: "message-1",
        recipientPubKey: "channel-1",
        timestamp: expect.any(Number),
        signature: expect.any(String),
        authToken: "v1.9999999999999.abc.sig",
      },
    ]);
    expect(onMessage).toHaveBeenCalledWith(JSON.stringify(packet));
    expect(logSpy).not.toHaveBeenCalled();
  });

  it("fails closed when acknowledging without a proof-of-possession signer", async () => {
    const client = new WebSocketRelayClient();
    const connection = client.connect("wss://relay.example.test");
    const socket = MockWebSocket.instances[0];
    socket.open();
    await connection;

    const packet = makeSignedEnvelopePacket("message-1", "channel-1");
    socket.message(JSON.stringify({ type: "message", packet }));

    await expect(client.ack("message-1")).rejects.toThrow(
      "Relay proof-of-possession signer is required for ack.",
    );
    expect(sentMessages(socket)).toEqual([]);
  });

  it("reports connection status changes and lets listeners unsubscribe", () => {
    const client = new WebSocketRelayClient("wss://relay.example.test", {
      signer: createTestSigner(),
    });
    const onStatus = vi.fn();
    const unsubscribe = client.onStatus(onStatus);
    const socket = MockWebSocket.instances[0];

    socket.open();
    socket.close();
    unsubscribe();

    expect(onStatus.mock.calls.map(([status]) => status)).toEqual([
      "connecting",
      "connected",
      "disconnected",
    ]);
  });

  it("reconnects with exponentially increasing delays", () => {
    vi.useFakeTimers();
    const client = new WebSocketRelayClient("wss://relay.example.test", {
      signer: createTestSigner(),
    });
    const first = MockWebSocket.instances[0];
    client.subscribe("channel-1", vi.fn());
    first.open();
    first.close();

    vi.advanceTimersByTime(499);
    expect(MockWebSocket.instances).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(MockWebSocket.instances).toHaveLength(2);
    MockWebSocket.instances[1].close();

    vi.advanceTimersByTime(999);
    expect(MockWebSocket.instances).toHaveLength(2);
    vi.advanceTimersByTime(1);
    expect(MockWebSocket.instances).toHaveLength(3);
    MockWebSocket.instances[2].open();
    expect(sentMessages(MockWebSocket.instances[2])).toEqual([
      {
        type: "subscribe",
        id: expect.any(String),
        recipientPubKey: "channel-1",
        timestamp: expect.any(Number),
        signature: expect.any(String),
      },
    ]);
  });

  it("rejects publishes while connecting", async () => {
    const client = new WebSocketRelayClient("wss://relay.example.test", {
      signer: createTestSigner(),
    });
    const packet = makeSignedEnvelopePacket("message-1", "channel-1");
    const publish = client.publish("channel-1", JSON.stringify(packet));
    const socket = MockWebSocket.instances[0];

    await expect(publish).rejects.toThrow("Relay is not connected.");
    socket.open();

    expect(sentMessages(socket)).toEqual([]);
  });

  it("deduplicates concurrent connect() token fetches and re-subscribes when proof signer is attached late", async () => {
    const tokenProvider = vi.fn(async () => ({
      token: "v1.9999999999999.abc.sig",
      expiresAt: Date.now() + 300_000,
    }));
    const client = new WebSocketRelayClient("", { tokenProvider });
    client.subscribe("channel-1", vi.fn());

    const c1 = client.connect("wss://relay.example.test");
    const c2 = client.connect("wss://relay.example.test");
    await vi.waitFor(() => expect(MockWebSocket.instances).toHaveLength(1));
    expect(tokenProvider).toHaveBeenCalledTimes(1);

    const socket = MockWebSocket.instances[0];
    socket.open();
    await Promise.all([c1, c2]);
    // No signer yet -> failed closed, nothing sent.
    expect(sentMessages(socket)).toEqual([]);

    // Attaching proof signer after open immediately subscribes active channels.
    client.setProofSigner(createTestSigner());
    await vi.waitFor(() => expect(sentMessages(socket)).toHaveLength(1));
    expect(sentMessages(socket)[0]).toMatchObject({
      type: "subscribe",
      recipientPubKey: "channel-1",
      authToken: "v1.9999999999999.abc.sig",
    });
  });

  it("clears cached auth token when relay responds with authentication failure", async () => {
    let callCount = 0;
    const tokenProvider = vi.fn(async () => {
      callCount += 1;
      return {
        token: `v1.9999999999999.${"0".repeat(31)}${callCount}.sig${callCount}`,
        expiresAt: Date.now() + 300_000,
      };
    });
    const client = new WebSocketRelayClient("", {
      signer: createTestSigner(),
      tokenProvider,
    });
    const connection = client.connect("wss://relay.example.test");
    await vi.waitFor(() => expect(MockWebSocket.instances).toHaveLength(1));
    const socket = MockWebSocket.instances[0];
    socket.open();
    await connection;

    const packet = makeSignedEnvelopePacket("message-auth", "channel-1");
    const firstPublish = client.publish("channel-1", JSON.stringify(packet));
    await vi.waitFor(() => expect(sentMessages(socket)).toHaveLength(1));
    const firstReq = sentMessages(socket)[0];
    socket.message(
      JSON.stringify({
        id: firstReq.id,
        status: "error",
        message: "Relay authentication failed",
      }),
    );
    await expect(firstPublish).rejects.toThrow("Relay authentication failed");

    // Next publish must fetch a fresh token rather than reusing the rejected one.
    const secondPublish = client.publish("channel-1", JSON.stringify(packet));
    await vi.waitFor(() => expect(sentMessages(socket)).toHaveLength(2));
    const secondReq = sentMessages(socket)[1];
    expect(secondReq.authToken).not.toBe(firstReq.authToken);
    socket.message(JSON.stringify({ id: secondReq.id, status: "ok" }));
    await secondPublish;
    expect(tokenProvider).toHaveBeenCalledTimes(2);
  });

  it("binds subscribe and ack frames to server challenge nonce and fetches fresh token on reconnect", async () => {
    let callCount = 0;
    const tokenProvider = vi.fn(async () => {
      callCount += 1;
      return {
        token: `v1.9999999999999.${"0".repeat(31)}${callCount}.sig${callCount}`,
        expiresAt: Date.now() + 300_000,
      };
    });
    const client = new WebSocketRelayClient("", {
      signer: createTestSigner(),
      tokenProvider,
    });
    const connection = client.connect("wss://relay.example.test");
    await vi.waitFor(() => expect(MockWebSocket.instances).toHaveLength(1));
    const socket = MockWebSocket.instances[0];
    socket.open();
    await connection;

    socket.message(JSON.stringify({ type: "challenge", nonce: "srv-challenge-xyz" }));
    client.subscribe("channel-1", vi.fn());
    await vi.waitFor(() => expect(sentMessages(socket)).toHaveLength(1));
    expect(sentMessages(socket)[0]).toMatchObject({
      type: "subscribe",
      recipientPubKey: "channel-1",
      challenge: "srv-challenge-xyz",
    });

    const packet = makeSignedEnvelopePacket("message-ch", "channel-1");
    socket.message(JSON.stringify({ type: "message", packet }));
    const ackPromise = client.ack("message-ch");
    await vi.waitFor(() => expect(sentMessages(socket)).toHaveLength(2));
    const ackReq = sentMessages(socket)[1];
    expect(ackReq).toMatchObject({
      type: "ack",
      messageId: "message-ch",
      challenge: "srv-challenge-xyz",
    });
    socket.message(JSON.stringify({ id: ackReq.id, status: "ok" }));
    await ackPromise;

    // Disconnect and reconnect must fetch a fresh single-use token.
    vi.useFakeTimers();
    socket.close();
    vi.advanceTimersByTime(500);
    await vi.runAllTimersAsync();
    expect(tokenProvider).toHaveBeenCalledTimes(2);
  });
});

