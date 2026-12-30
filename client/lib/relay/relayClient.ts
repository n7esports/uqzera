import type {
  RelayClient,
  RelayConnectionStatus,
} from "../contracts/relayClient";

export type RelayStatus = RelayConnectionStatus;

export interface RelayProofSigner {
  sign(_message: Uint8Array): Promise<Uint8Array> | Uint8Array;
}

export type RelayTokenProvider = () => Promise<{
  token: string;
  expiresAt: number;
} | null>;

export interface DeviceAuthContext {
  rootHashHex: string;
  deviceIdHex: string;
  deviceEpoch: bigint | number;
}

export interface PendingRekeyPackageDto {
  id: string;
  targetEpoch: string;
  opaquePackage: string; // base64
}

export interface WebSocketRelayClientOptions {
  signer?: RelayProofSigner;
  tokenProvider?: RelayTokenProvider;
  onStaleDeviceDetected?: (_details: { endpoint: string; code: string }) => void;
  fetchImpl?: typeof fetch;
}

const INITIAL_BACKOFF_MS = 500;
const MAX_BACKOFF_MS = 30_000;
const REQUEST_TIMEOUT_MS = 10_000;
const TOKEN_REFRESH_SKEW_MS = 30_000;
const textEncoder = new TextEncoder();

type MessageHandler = (_sealed: string) => void;

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function isLoopbackWsUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return (
      parsed.protocol === "ws:" &&
      (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1" || parsed.hostname === "::1")
    );
  } catch {
    return false;
  }
}

function createDefaultTokenProvider(getUrl: () => string): RelayTokenProvider | null {
  if (typeof window === "undefined" || typeof fetch !== "function") {
    return null;
  }
  return async () => {
    if (isLoopbackWsUrl(getUrl())) {
      return null;
    }
    const response = await fetch("/api/relay/token", {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
    });
    if (!response.ok) return null;
    const data: unknown = await response.json();
    if (!isRecord(data)) return null;
    if (typeof data.token !== "string" || typeof data.expiresAt !== "number") {
      return null;
    }
    return { token: data.token, expiresAt: data.expiresAt };
  };
}

function isThenable<T>(value: T | Promise<T>): value is Promise<T> {
  return typeof value === "object" && value !== null && "then" in value && typeof value.then === "function";
}

export class WebSocketRelayClient implements RelayClient {
  private url: string;
  private socket: WebSocket | null = null;
  private connectionPromise: Promise<void> | null = null;
  private rejectConnection: ((_error: Error) => void) | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectAttempt = 0;
  private status: RelayStatus;
  private signer: RelayProofSigner | null;
  private tokenProvider: RelayTokenProvider | null;
  private cachedToken: { token: string; expiresAt: number } | null = null;
  private tokenPromise: Promise<string | null> | null = null;
  private serverChallenge: string | null = null;
  private socketAuthenticated = false;
  private readonly pendingSubscribeIds = new Map<string, { channelId: string; retried: boolean }>();
  private readonly ackedSubscriptions = new Set<string>();
  private connectEpoch = 0;
  private readonly statusListeners = new Set<
    (_status: RelayStatus) => void
  >();
  private readonly errorListeners = new Set<(_error: Error) => void>();
  private readonly subscriptions = new Map<string, Set<MessageHandler>>();
  private readonly inboundRoutes = new Map<string, string>();
  private readonly pendingRequests = new Map<
    string,
    { resolve: () => void; reject: (_error: Error) => void; timer: ReturnType<typeof setTimeout> }
  >();
  private onStaleDeviceDetected: ((_details: { endpoint: string; code: string }) => void) | null;
  private fetchImpl: typeof fetch | null;

  constructor(
    url = process.env.NEXT_PUBLIC_RELAY_URL ?? "",
    options: WebSocketRelayClientOptions = {},
  ) {
    this.url = url.trim();
    this.signer = options.signer ?? null;
    this.tokenProvider = options.tokenProvider ?? createDefaultTokenProvider(() => this.url);
    this.onStaleDeviceDetected = options.onStaleDeviceDetected ?? null;
    this.fetchImpl = options.fetchImpl ?? (typeof fetch === "function" ? fetch.bind(globalThis) : null);
    this.status = this.url ? "disconnected" : "offline";
    if (this.url) void this.connect(this.url).catch(() => {});
  }

  onError(callback: (_error: Error) => void): () => void {
    this.errorListeners.add(callback);
    return () => this.errorListeners.delete(callback);
  }

  private emitError(error: Error): void {
    for (const listener of this.errorListeners) {
      try {
        listener(error);
      } catch {
        // Ignore listener errors
      }
    }
  }

  setStaleDeviceHandler(
    handler: ((_details: { endpoint: string; code: string }) => void) | null,
  ): void {
    this.onStaleDeviceDetected = handler;
  }

  setProofSigner(signer: RelayProofSigner | null): void {
    this.signer = signer;
    if (signer && this.status === "connected" && this.socket?.readyState === WebSocket.OPEN) {
      for (const channelId of this.subscriptions.keys()) {
        this.sendSubscription(channelId);
      }
    }
  }

  setTokenProvider(provider: RelayTokenProvider | null): void {
    this.tokenProvider = provider;
    this.cachedToken = null;
    this.tokenPromise = null;
  }

  async connect(url: string): Promise<void> {
    const nextUrl = url.trim();
    const urlChanged = this.url !== nextUrl;
    if (urlChanged) {
      this.connectEpoch += 1;
      this.cachedToken = null;
      this.serverChallenge = null;
      this.socketAuthenticated = false;
      this.pendingSubscribeIds.clear();
      this.ackedSubscriptions.clear();
      if (this.socket) {
        const previousSocket = this.socket;
        this.socket = null;
        previousSocket.onclose = null;
        previousSocket.onerror = null;
        previousSocket.close();
      }
      this.rejectConnection?.(new Error("Relay URL changed during connection."));
      this.connectionPromise = null;
      this.rejectConnection = null;
    }
    this.url = nextUrl;
    if (!this.url) {
      if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
      this.setStatus("offline");
      return;
    }

    if (this.socket?.readyState === WebSocket.OPEN) return;
    if (this.connectionPromise) return this.connectionPromise;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (!this.getCachedAuthToken() && this.tokenProvider) {
      const epoch = this.connectEpoch;
      const pending = (async () => {
        // Warm the short-lived server-issued relay token before opening the socket.
        await this.getAuthToken().catch(() => null);
        if (this.connectEpoch !== epoch || !this.url) return;
        this.connectionPromise = null;
        return this.openSocket();
      })();
      this.connectionPromise = pending;
      return pending;
    }
    return this.openSocket();
  }

  async publish(channelId: string, sealed: string): Promise<void> {
    if (!this.url) return;
    const parsed: unknown = JSON.parse(sealed);
    if (
      !isSignedEnvelope(parsed) ||
      (parsed.recipientSigningPubKey ?? parsed.envelope.recipientPubKey) !== channelId
    ) {
      throw new Error("Relay publish packet does not match its recipient channel.");
    }
    await this.sendRequest({
      type: "publish",
      packet: parsed,
    });
  }

  async publishReceipt(receipt: {
    id: string;
    messageId: string;
    status: "delivered" | "read";
    recipientPubKey: string;
    senderPubKey?: string;
    senderEncryptionPubKey?: string;
    timestamp?: number;
    signature?: string;
  }): Promise<void> {
    if (!this.url) return;
    await this.sendRequest(
      {
        type: "receipt",
        messageId: receipt.messageId,
        status: receipt.status,
        recipientPubKey: receipt.recipientPubKey,
        ...(receipt.senderPubKey ? { senderPubKey: receipt.senderPubKey } : {}),
        ...(receipt.senderEncryptionPubKey
          ? { senderEncryptionPubKey: receipt.senderEncryptionPubKey }
          : {}),
        ...(receipt.timestamp !== undefined ? { timestamp: receipt.timestamp } : {}),
        ...(receipt.signature ? { signature: receipt.signature } : {}),
      },
      receipt.id,
    );
  }

  subscribe(channelId: string, onMessage: (_sealed: string) => void): () => void {
    let handlers = this.subscriptions.get(channelId);
    if (!handlers) {
      handlers = new Set();
      this.subscriptions.set(channelId, handlers);
      if (this.status === "connected") {
        this.sendSubscription(channelId);
      }
    }

    handlers.add(onMessage);
    return () => {
      handlers?.delete(onMessage);
      if (handlers?.size === 0) this.subscriptions.delete(channelId);
    };
  }

  async ack(msgId: string): Promise<void> {
    if (!this.url) return;
    const recipientPubKey = this.inboundRoutes.get(msgId);
    if (!recipientPubKey) return;
    if (!this.signer) {
      throw new Error("Relay proof-of-possession signer is required for ack.");
    }
    const id = crypto.randomUUID();
    const timestamp = Date.now();
    const challenge = this.serverChallenge;
    const canonical = textEncoder.encode(
      challenge
        ? `ack:${id}:${recipientPubKey}:${msgId}:${timestamp}:${challenge}`
        : `ack:${id}:${recipientPubKey}:${msgId}:${timestamp}`,
    );
    const signature = bytesToBase64(await this.signer.sign(canonical));
    await this.sendRequest(
      {
        type: "ack",
        messageId: msgId,
        recipientPubKey,
        timestamp,
        signature,
        ...(challenge ? { challenge } : {}),
      },
      id,
    );
    this.inboundRoutes.delete(msgId);
  }

  onStatus(callback: (_status: RelayStatus) => void): () => void {
    this.statusListeners.add(callback);
    callback(this.status);
    return () => this.statusListeners.delete(callback);
  }

  private getCachedAuthToken(): string | null {
    if (!this.cachedToken) return null;
    if (this.cachedToken.expiresAt - TOKEN_REFRESH_SKEW_MS <= Date.now()) {
      this.cachedToken = null;
      return null;
    }
    return this.cachedToken.token;
  }

  private async getAuthToken(): Promise<string | null> {
    const cached = this.getCachedAuthToken();
    if (cached) return cached;
    if (!this.tokenProvider) return null;
    if (this.tokenPromise) return this.tokenPromise;
    const provider = this.tokenProvider;
    const pending = provider()
      .then((fresh) => {
        if (!fresh) return null;
        if (this.tokenProvider === provider) {
          this.cachedToken = fresh;
        }
        return fresh.token;
      })
      .finally(() => {
        if (this.tokenPromise === pending) {
          this.tokenPromise = null;
        }
      });
    this.tokenPromise = pending;
    return pending;
  }

  private openSocket(): Promise<void> {
    if (!this.url) return Promise.resolve();
    if (this.socket) return this.connectionPromise ?? Promise.resolve();
    this.setStatus("connecting");

    let socket: WebSocket;
    try {
      socket = new WebSocket(this.url);
    } catch (error) {
      this.setStatus("disconnected");
      this.scheduleReconnect();
      return Promise.reject(error);
    }

    const connection = new Promise<void>((resolve, reject) => {
      let opened = false;
      this.socket = socket;
      this.rejectConnection = reject;
      socket.onopen = () => {
        if (this.socket !== socket) return;
        opened = true;
        this.connectionPromise = null;
        this.rejectConnection = null;
        this.reconnectAttempt = 0;
        this.setStatus("connected");
        for (const channelId of this.subscriptions.keys()) {
          this.sendSubscription(channelId);
        }
        resolve();
      };
      socket.onmessage = (event) => {
        if (this.socket === socket) this.handleMessage(event.data);
      };
      socket.onerror = () => {
        const err = new Error(
          "Relay WebSocket connection failed or was blocked by browser/network.",
        );
        this.emitError(err);
        this.disconnect(socket);
        this.rejectPendingRequests(err);
        if (!opened) {
          this.connectionPromise = null;
          this.rejectConnection = null;
          reject(err);
        }
      };
      socket.onclose = (ev) => {
        const reason = ev?.reason ? ` (${ev.reason})` : "";
        const err = new Error(`Relay WebSocket closed${reason}.`);
        if (ev?.code && ev.code !== 1000 && ev.code !== 1001) {
          this.emitError(err);
        }
        this.disconnect(socket);
        this.rejectPendingRequests(err);
        if (!opened) {
          this.connectionPromise = null;
          this.rejectConnection = null;
          reject(new Error(`Relay WebSocket closed before connecting${reason}.`));
        }
      };
    });
    this.connectionPromise = connection;
    return connection;
  }

  private disconnect(socket: WebSocket): void {
    if (this.socket !== socket) return;
    this.socket = null;
    this.cachedToken = null;
    this.serverChallenge = null;
    this.socketAuthenticated = false;
    this.pendingSubscribeIds.clear();
    this.ackedSubscriptions.clear();
    this.setStatus("disconnected");
    this.scheduleReconnect();
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer || !this.url) return;
    const delay = Math.min(
      INITIAL_BACKOFF_MS * 2 ** this.reconnectAttempt,
      MAX_BACKOFF_MS,
    );
    this.reconnectAttempt += 1;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      void this.connect(this.url).catch(() => {});
    }, delay);
  }

  private send(message: Record<string, unknown>): void {
    const serialized = JSON.stringify(message);
    if (this.socket?.readyState === WebSocket.OPEN) {
      try {
        this.socket.send(serialized);
        return;
      } catch {
        throw new Error("Relay WebSocket send failed.");
      }
    }
    throw new Error("Relay is not connected.");
  }

  private async sendRequest(
    message: Record<string, unknown>,
    requestId = crypto.randomUUID(),
  ): Promise<void> {
    if (this.socket?.readyState !== WebSocket.OPEN) {
      throw new Error("Relay is not connected.");
    }
    const token = await this.getAuthToken().catch(() => null);
    if (this.socket?.readyState !== WebSocket.OPEN) {
      throw new Error("Relay is not connected.");
    }
    const payload = token
      ? { ...message, authToken: token, id: requestId }
      : { ...message, id: requestId };
    return new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pendingRequests.delete(requestId);
        reject(new Error("Relay request timed out."));
      }, REQUEST_TIMEOUT_MS);
      this.pendingRequests.set(requestId, { resolve, reject, timer });
      try {
        this.send(payload);
      } catch (error) {
        clearTimeout(timer);
        this.pendingRequests.delete(requestId);
        reject(error instanceof Error ? error : new Error("Relay request failed."));
      }
    });
  }

  private rejectPendingRequests(error: Error): void {
    for (const [id, request] of this.pendingRequests) {
      clearTimeout(request.timer);
      request.reject(error);
      this.pendingRequests.delete(id);
    }
  }

  private handleMessage(data: unknown): void {
    if (typeof data !== "string") return;

    let parsed: unknown;
    try {
      parsed = JSON.parse(data);
    } catch {
      return;
    }

    if (!isRecord(parsed)) return;
    if (
      parsed.type === "challenge" &&
      typeof parsed.nonce === "string" &&
      parsed.nonce.length > 0
    ) {
      this.serverChallenge = parsed.nonce;
      // Re-subscribe any channel not yet acknowledged on this socket using the fresh challenge
      if (this.socket?.readyState === WebSocket.OPEN && this.signer) {
        for (const channelId of this.subscriptions.keys()) {
          if (!this.ackedSubscriptions.has(channelId)) {
            this.sendSubscription(channelId);
          }
        }
      }
      return;
    }
    if (
      parsed.status === "error" &&
      parsed.message === "Relay authentication failed"
    ) {
      this.cachedToken = null;
      this.socketAuthenticated = false;
      if (typeof parsed.id === "string") {
        const subMeta = this.pendingSubscribeIds.get(parsed.id);
        if (subMeta) {
          this.pendingSubscribeIds.delete(parsed.id);
          if (!subMeta.retried && this.socket?.readyState === WebSocket.OPEN) {
            this.sendSubscription(subMeta.channelId, true);
            return;
          }
        }
      }
      this.emitError(new Error("Relay authentication failed. Retrying with fresh token."));
    }
    if (parsed.type === "message" && isSignedEnvelope(parsed.packet)) {
      const route =
        parsed.packet.recipientSigningPubKey ??
        parsed.packet.envelope.recipientPubKey;
      this.inboundRoutes.set(parsed.packet.id, route);
      this.dispatch(route, JSON.stringify(parsed.packet));
      return;
    }

    if (
      parsed.type === "receipt" &&
      typeof parsed.recipientPubKey === "string"
    ) {
      if (typeof parsed.id === "string") {
        this.inboundRoutes.set(parsed.id, parsed.recipientPubKey);
      }
      this.dispatch(parsed.recipientPubKey, JSON.stringify(parsed));
      return;
    }

    if (typeof parsed.id === "string" && typeof parsed.status === "string") {
      if (parsed.status === "ok") {
        this.socketAuthenticated = true;
        const subMeta = this.pendingSubscribeIds.get(parsed.id);
        if (subMeta) {
          this.pendingSubscribeIds.delete(parsed.id);
          this.ackedSubscriptions.add(subMeta.channelId);
        }
      } else {
        this.pendingSubscribeIds.delete(parsed.id);
      }
      if (parsed.status === "error" && parsed.code === "STALE_DEVICE_REKEY_REQUIRED") {
        this.onStaleDeviceDetected?.({ endpoint: "WS /ws", code: "STALE_DEVICE_REKEY_REQUIRED" });
      }
      const request = this.pendingRequests.get(parsed.id);
      if (!request) return;
      clearTimeout(request.timer);
      this.pendingRequests.delete(parsed.id);
      if (parsed.status === "ok") request.resolve();
      else {
        request.reject(
          new Error(
            typeof parsed.message === "string" && parsed.message
              ? parsed.message
              : "Relay rejected the request.",
          ),
        );
      }
      return;
    }
  }

  private getHttpBaseUrl(): string {
    if (!this.url) {
      throw new Error("Relay URL is not configured.");
    }
    const parsed = new URL(this.url);
    if (parsed.protocol === "wss:") parsed.protocol = "https:";
    else if (parsed.protocol === "ws:") parsed.protocol = "http:";
    return parsed.origin;
  }

  private buildDeviceHeaders(device?: DeviceAuthContext): Record<string, string> {
    if (!device) return { "content-type": "application/json" };
    return {
      "content-type": "application/json",
      "x-uqzera-root-hash": device.rootHashHex,
      "x-uqzera-device-id": device.deviceIdHex,
      "x-uqzera-device-epoch": BigInt(device.deviceEpoch).toString(),
    };
  }

  async requestRelayHttp<T = Record<string, unknown>>(params: {
    method: "GET" | "POST";
    pathname: string;
    body?: Record<string, unknown>;
    device?: DeviceAuthContext;
  }): Promise<T> {
    if (!this.fetchImpl) {
      throw new Error("HTTP fetch is unavailable in this environment.");
    }
    const base = this.getHttpBaseUrl();
    const res = await this.fetchImpl(`${base}${params.pathname}`, {
      method: params.method,
      headers: this.buildDeviceHeaders(params.device),
      ...(params.body ? { body: JSON.stringify(params.body) } : {}),
    });
    const payload = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      const code = typeof payload.code === "string" ? payload.code : `HTTP_${res.status}`;
      if (res.status === 403 && code === "STALE_DEVICE_REKEY_REQUIRED") {
        this.onStaleDeviceDetected?.({
          endpoint: `${params.method} ${params.pathname}`,
          code,
        });
      }
      const err = new Error(
        typeof payload.message === "string" ? payload.message : `Relay HTTP ${res.status}`,
      ) as Error & { statusCode?: number; code?: string; details?: unknown };
      err.statusCode = res.status;
      err.code = code;
      err.details = payload.details;
      throw err;
    }
    return payload as T;
  }

  async fetchPendingRekey(device: DeviceAuthContext): Promise<PendingRekeyPackageDto[]> {
    const out = await this.requestRelayHttp<{ status: string; packages: PendingRekeyPackageDto[] }>({
      method: "GET",
      pathname: "/rekey/pending",
      device,
    });
    return out.packages ?? [];
  }

  async fetchLatestCheckpoint(device?: DeviceAuthContext): Promise<{
    checkpointSeq: string;
    tombstoneCount: number;
    authorityStatus: string;
  }> {
    return this.requestRelayHttp({
      method: "GET",
      pathname: "/checkpoint/latest",
      device,
    });
  }

  async ackRekey(
    device: DeviceAuthContext,
    ackedEpoch: bigint | number,
  ): Promise<{ status: string; ackedEpoch: string }> {
    return this.requestRelayHttp({
      method: "POST",
      pathname: "/rekey/ack",
      device,
      body: { ackedEpoch: BigInt(ackedEpoch).toString() },
    });
  }

  async proposeSessionCas(
    body: {
      idA: string;
      idB: string;
      proposerId: string;
      sessionGeneration: string;
      proposalHash: string;
    },
    device?: DeviceAuthContext,
  ): Promise<Record<string, unknown>> {
    return this.requestRelayHttp({
      method: "POST",
      pathname: "/session/propose",
      device,
      body,
    });
  }

  async commitSessionCas(
    body: {
      idA: string;
      idB: string;
      senderId: string;
      sessionGeneration: string;
      proposalHash: string;
      payloadBytes: string;
    },
    device?: DeviceAuthContext,
  ): Promise<Record<string, unknown>> {
    return this.requestRelayHttp({
      method: "POST",
      pathname: "/session/commit",
      device,
      body,
    });
  }

  async abortSessionCas(
    body: {
      idA: string;
      idB: string;
      senderId: string;
      sessionGeneration: string;
      reason?: string;
    },
    device?: DeviceAuthContext,
  ): Promise<Record<string, unknown>> {
    return this.requestRelayHttp({
      method: "POST",
      pathname: "/session/abort",
      device,
      body,
    });
  }

  private dispatch(channelId: string, sealed: string): void {
    for (const handler of this.subscriptions.get(channelId) ?? []) {
      handler(sealed);
    }
  }

  private sendSubscription(channelId: string, retried = false): void {
    // Fail closed: never send an unsigned subscribe request.
    if (!this.signer) return;
    const id = crypto.randomUUID();
    const timestamp = Date.now();
    const challenge = this.serverChallenge;
    const canonical = textEncoder.encode(
      challenge
        ? `subscribe:${id}:${channelId}:${timestamp}:${challenge}`
        : `subscribe:${id}:${channelId}:${timestamp}`,
    );
    const maybeSig = this.signer.sign(canonical);
    const needsToken = !this.socketAuthenticated;
    const cachedToken = needsToken ? this.getCachedAuthToken() : null;

    const dispatchFrame = (sigBytes: Uint8Array, token: string | null) => {
      if (this.socket?.readyState !== WebSocket.OPEN) return;
      const payload: Record<string, unknown> = {
        type: "subscribe",
        id,
        recipientPubKey: channelId,
        timestamp,
        signature: bytesToBase64(sigBytes),
        ...(challenge ? { challenge } : {}),
      };
      if (token && !this.socketAuthenticated) payload.authToken = token;
      this.pendingSubscribeIds.set(id, { channelId, retried });
      try {
        this.send(payload);
      } catch {
        this.pendingSubscribeIds.delete(id);
        // Reconnect flow will re-subscribe once the socket opens again.
      }
    };

    if (!isThenable(maybeSig) && (!needsToken || cachedToken || !this.tokenProvider)) {
      dispatchFrame(maybeSig, cachedToken);
      return;
    }

    void Promise.all([
      Promise.resolve(maybeSig),
      !needsToken
        ? Promise.resolve(null)
        : cachedToken
          ? Promise.resolve(cachedToken)
          : this.getAuthToken().catch(() => null),
    ])
      .then(([sigBytes, token]) => {
        dispatchFrame(sigBytes, token);
      })
      .catch(() => {});
  }

  private setStatus(status: RelayStatus): void {
    if (this.status === status) return;
    this.status = status;
    for (const listener of this.statusListeners) listener(status);
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isSignedEnvelope(value: unknown): value is {
  type: "message";
  id: string;
  senderPubKey: string;
  senderEncryptionPubKey: string;
  recipientSigningPubKey?: string;
  signature: string;
  envelope: { recipientPubKey: string };
} {
  if (!isRecord(value) || !isRecord(value.envelope)) return false;
  return (
    value.type === "message" &&
    typeof value.id === "string" &&
    typeof value.senderPubKey === "string" &&
    typeof value.senderEncryptionPubKey === "string" &&
    (value.recipientSigningPubKey === undefined ||
      typeof value.recipientSigningPubKey === "string") &&
    typeof value.signature === "string" &&
    typeof value.envelope.recipientPubKey === "string"
  );
}
