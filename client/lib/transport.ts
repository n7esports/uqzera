import {
  getRelayUrl,
  type RelayClient,
  type RelayConnectionStatus,
} from "./contracts/relayClient";
import { initCrypto } from "./crypto";
import { WebSocketRelayClient } from "./relay/relayClient";
import {
  type SignedEnvelope,
  type SignedReceipt,
  verifySignedEnvelope,
  verifySignedReceipt,
} from "./protocol";

export interface TransportCallbacks {
  onMessage: (_packet: SignedEnvelope) => void | Promise<void>;
  onReceipt?: (_receipt: SignedReceipt) => void | Promise<void>;
  onConnectionChange: (_status: "connecting" | "connected" | "disconnected") => void;
  onError: (_error: Error) => void;
}

export type RelayStatus = "connecting" | "connected" | "disconnected";
export type DeliveryResult = "sent" | "queued";

const MAX_RECENTLY_SEEN_MESSAGE_IDS = 1000;

function parseSignedEnvelope(value: unknown): SignedEnvelope | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return null;
  }
  const packet = value as Record<string, unknown>;
  if (
    packet.type !== "message" ||
    typeof packet.id !== "string" ||
    !/^[A-Za-z0-9-]{1,128}$/.test(packet.id) ||
    typeof packet.senderPubKey !== "string" ||
    typeof packet.senderEncryptionPubKey !== "string" ||
    (packet.recipientSigningPubKey !== undefined &&
      typeof packet.recipientSigningPubKey !== "string") ||
    typeof packet.signature !== "string" ||
    typeof packet.envelope !== "object" ||
    packet.envelope === null ||
    Array.isArray(packet.envelope)
  ) {
    return null;
  }
  const envelope = packet.envelope as Record<string, unknown>;
  if (
    typeof envelope.recipientPubKey !== "string" ||
    typeof envelope.ephemeralPubKey !== "string" ||
    typeof envelope.nonce !== "string" ||
    typeof envelope.ciphertext !== "string" ||
    typeof envelope.timestamp !== "number" ||
    !Number.isSafeInteger(envelope.counter) ||
    (envelope.counter as number) < 0
  ) {
    return null;
  }
  return value as SignedEnvelope;
}

export class TransportManager {
  private readonly client: RelayClient;
  private readonly defaultRelayUrl: string | undefined;
  private activeRelayUrl: string | undefined;
  private callbacks: TransportCallbacks | null = null;
  private recipientPubKey: string | null = null;
  private relayStatus: RelayConnectionStatus = "offline";
  private unsubscribeMessages: (() => void) | null = null;
  private unsubscribeStatus: (() => void) | null = null;
  private unsubscribeErrors: (() => void) | null = null;
  private readonly seenMessageIds = new Set<string>();
  private ignoredReceiptCount = 0;
  private stopped = true;
  private signingPrivateKey: Uint8Array | null = null;
  private messageProcessing: Promise<void> = Promise.resolve();

  constructor(
    _relayClient: RelayClient = new WebSocketRelayClient(),
    _relayUrl = getRelayUrl(process.env.NEXT_PUBLIC_RELAY_URL),
  ) {
    this.client = _relayClient;
    this.defaultRelayUrl = _relayUrl;
    this.activeRelayUrl = _relayUrl;
  }

  start(
    _vaultKey: Uint8Array,
    recipientPubKey: string,
    callbacks: TransportCallbacks,
    signingPrivateKey?: Uint8Array,
    relayUrl?: string,
  ): void {
    this.activeRelayUrl =
      relayUrl !== undefined ? getRelayUrl(relayUrl) : this.defaultRelayUrl;
    this.signingPrivateKey?.fill(0);
    this.signingPrivateKey = signingPrivateKey ? signingPrivateKey.slice() : null;
    if (this.client instanceof WebSocketRelayClient) {
      if (this.signingPrivateKey) {
        const keyCopy = this.signingPrivateKey;
        this.client.setProofSigner({
          async sign(message: Uint8Array): Promise<Uint8Array> {
            const sodium = await initCrypto();
            return sodium.crypto_sign_detached(message, keyCopy);
          },
        });
      } else {
        this.client.setProofSigner(null);
      }
    }
    this.recipientPubKey = recipientPubKey;
    this.callbacks = callbacks;
    this.stopped = false;
    this.unsubscribeMessages?.();
    this.unsubscribeStatus?.();
    this.unsubscribeErrors?.();
    this.unsubscribeMessages = this.client.subscribe(
      recipientPubKey,
      (sealed) => {
        this.messageProcessing = this.messageProcessing
          .then(() => this.handleFrame(sealed))
          .catch((error: unknown) => {
            this.callbacks?.onError(
              error instanceof Error
                ? error
                : new Error("Could not process an incoming relay frame."),
            );
          });
      },
    );
    this.unsubscribeStatus = this.client.onStatus((status) => {
      this.relayStatus = status;
      this.setConnectionStatus(status);
    });
    if (this.client instanceof WebSocketRelayClient) {
      this.unsubscribeErrors = this.client.onError((error) => {
        this.callbacks?.onError(error);
      });
    } else {
      this.unsubscribeErrors = null;
    }

    if (this.activeRelayUrl) {
      void this.client.connect(this.activeRelayUrl).catch((error: unknown) => {
        this.callbacks?.onError(
          error instanceof Error
            ? error
            : new Error("Could not connect to the relay."),
        );
      });
    } else {
      this.relayStatus = "offline";
      this.setConnectionStatus("offline");
    }
  }

  stop(): void {
    const callbacks = this.callbacks;
    const wasStopped = this.stopped;
    this.stopped = true;
    this.unsubscribeMessages?.();
    this.unsubscribeStatus?.();
    this.unsubscribeErrors?.();
    this.unsubscribeMessages = null;
    this.unsubscribeStatus = null;
    this.unsubscribeErrors = null;
    this.recipientPubKey = null;
    this.callbacks = null;
    this.relayStatus = "offline";
    this.activeRelayUrl = this.defaultRelayUrl;
    this.seenMessageIds.clear();
    this.signingPrivateKey?.fill(0);
    this.signingPrivateKey = null;
    if (this.client instanceof WebSocketRelayClient) {
      this.client.setProofSigner(null);
      void this.client.connect("").catch(() => {});
    }
    if (!wasStopped) {
      callbacks?.onConnectionChange("disconnected");
    }
  }

  async sendEnvelope(packet: SignedEnvelope): Promise<void> {
    if (this.stopped) throw new Error("Relay transport is not running.");
    if (!this.activeRelayUrl || this.relayStatus !== "connected") {
      throw new Error("Relay is offline; message remains in the encrypted outbox.");
    }
    await this.client.publish(
      packet.recipientSigningPubKey ?? packet.envelope.recipientPubKey,
      JSON.stringify(packet),
    );
  }

  async sendReceipt(receipt: SignedReceipt): Promise<void> {
    if (this.stopped) return;
    if (!this.activeRelayUrl || this.relayStatus !== "connected") return;
    if (this.client instanceof WebSocketRelayClient) {
      await this.client.publishReceipt(receipt);
    }
  }

  getIgnoredReceiptCount(): number {
    return this.ignoredReceiptCount;
  }

  private async handleFrame(sealed: string): Promise<void> {
    if (this.stopped) return;
    let value: unknown;
    try {
      value = JSON.parse(sealed);
    } catch {
      return;
    }

    if (isReceiptFrame(value)) {
      if (!this.callbacks?.onReceipt) {
        this.ignoredReceiptCount += 1;
        console.info("Ignored relay receipt frame", this.ignoredReceiptCount);
        return;
      }
      const receipt = parseSignedReceipt(value);
      if (!receipt) return;
      if (!(await verifySignedReceipt(receipt))) return;
      if (this.stopped) return;
      await this.callbacks.onReceipt(receipt);
      await this.acknowledge(receipt.id);
      return;
    }

    const packet = parseSignedEnvelope(value);
    if (!packet) return;
    if (this.seenMessageIds.has(packet.id)) {
      await this.acknowledge(packet.id);
      return;
    }
    if (!(await verifySignedEnvelope(packet, { checkReplay: true }))) return;
    if (this.stopped) return;
    await this.callbacks?.onMessage(packet);
    this.rememberMessage(packet.id);
    await this.acknowledge(packet.id);
  }

  private rememberMessage(messageId: string): void {
    this.seenMessageIds.add(messageId);
    if (this.seenMessageIds.size > MAX_RECENTLY_SEEN_MESSAGE_IDS) {
      const oldest = this.seenMessageIds.values().next().value;
      if (oldest !== undefined) this.seenMessageIds.delete(oldest);
    }
  }

  private async acknowledge(messageId: string): Promise<void> {
    try {
      await this.client.ack(messageId);
    } catch (error) {
      this.callbacks?.onError(
        error instanceof Error
          ? error
          : new Error("Could not acknowledge the relay message."),
      );
    }
  }

  private setConnectionStatus(status: RelayConnectionStatus): void {
    if (this.stopped) return;
    this.callbacks?.onConnectionChange(
      status === "offline" ? "disconnected" : status,
    );
  }
}

function isReceiptFrame(value: unknown): boolean {
  return (
    typeof value === "object" &&
    value !== null &&
    "type" in value &&
    value.type === "receipt"
  );
}

function parseSignedReceipt(value: unknown): SignedReceipt | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return null;
  }
  const r = value as Record<string, unknown>;
  if (
    r.type !== "receipt" ||
    typeof r.id !== "string" ||
    typeof r.messageId !== "string" ||
    (r.status !== "delivered" && r.status !== "read") ||
    typeof r.senderPubKey !== "string" ||
    typeof r.senderEncryptionPubKey !== "string" ||
    typeof r.recipientPubKey !== "string" ||
    typeof r.timestamp !== "number" ||
    !Number.isSafeInteger(r.timestamp) ||
    typeof r.signature !== "string"
  ) {
    return null;
  }
  return value as SignedReceipt;
}

export const transportManager = new TransportManager();
