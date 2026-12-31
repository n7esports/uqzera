import { initCrypto, verifySignature } from "./crypto";

const MAX_UINT64 = BigInt("0xffffffffffffffff");
const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder("utf-8", { fatal: true });

export function isByteView(value: unknown): value is Uint8Array {
  return (
    value instanceof Uint8Array ||
    (ArrayBuffer.isView(value) && !(value instanceof DataView))
  );
}

export function toNativeBytes(view: Uint8Array): Uint8Array {
  const out = new Uint8Array(view.byteLength);
  out.set(new Uint8Array(view.buffer, view.byteOffset, view.byteLength));
  return out;
}

export function compareBytesLexicographic(a: Uint8Array, b: Uint8Array): number {
  const minLen = Math.min(a.byteLength, b.byteLength);
  for (let i = 0; i < minLen; i += 1) {
    if (a[i] !== b[i]) {
      return a[i] < b[i] ? -1 : 1;
    }
  }
  if (a.byteLength === b.byteLength) return 0;
  return a.byteLength < b.byteLength ? -1 : 1;
}

export function concatBytes(...parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((acc, part) => acc + part.byteLength, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(new Uint8Array(part.buffer, part.byteOffset, part.byteLength), offset);
    offset += part.byteLength;
  }
  return out;
}

/**
 * 2-byte big-endian uint16 length prefix: `u16be(utf8.byteLength) || utf8`.
 */
export function lengthPrefixU16(value: string | Uint8Array): Uint8Array {
  const bytes = typeof value === "string" ? textEncoder.encode(value) : toNativeBytes(value);
  if (bytes.byteLength > 0xffff) {
    throw new RangeError("Length-prefixed field exceeds uint16 max (65535 bytes).");
  }
  const out = new Uint8Array(2 + bytes.byteLength);
  out[0] = (bytes.byteLength >>> 8) & 0xff;
  out[1] = bytes.byteLength & 0xff;
  out.set(bytes, 2);
  return out;
}

function writeUint64BE(target: Uint8Array, offset: number, value: bigint): void {
  let rem = value;
  for (let i = 7; i >= 0; i -= 1) {
    target[offset + i] = Number(rem & BigInt(0xff));
    rem >>= BigInt(8);
  }
}

function readUint64BE(source: Uint8Array, offset: number): bigint {
  let acc = BigInt(0);
  for (let i = 0; i < 8; i += 1) {
    acc = (acc << BigInt(8)) | BigInt(source[offset + i]);
  }
  return acc;
}

function encodeHead(majorType: number, argument: number | bigint): Uint8Array {
  const mt = majorType << 5;
  const n = typeof argument === "bigint" ? argument : BigInt(argument);
  if (n < BigInt(0) || n > MAX_UINT64) {
    throw new RangeError("CBOR unsigned argument out of uint64 range.");
  }
  if (n <= BigInt(23)) {
    return Uint8Array.of(mt | Number(n));
  }
  if (n <= BigInt(0xff)) {
    return Uint8Array.of(mt | 24, Number(n));
  }
  if (n <= BigInt(0xffff)) {
    const num = Number(n);
    return Uint8Array.of(mt | 25, (num >>> 8) & 0xff, num & 0xff);
  }
  if (n <= BigInt(0xffffffff)) {
    const num = Number(n);
    return Uint8Array.of(
      mt | 26,
      (num >>> 24) & 0xff,
      (num >>> 16) & 0xff,
      (num >>> 8) & 0xff,
      num & 0xff,
    );
  }
  const out = new Uint8Array(9);
  out[0] = mt | 27;
  writeUint64BE(out, 1, n);
  return out;
}

export class CborCanonicalError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CborCanonicalError";
  }
}

/**
 * Encodes a value using RFC 8949 Section 4.2.1 Core Deterministic CBOR.
 * Rejects floats, undefined, functions, symbols, and duplicate map keys.
 */
export function encodeDeterministicCbor(value: unknown): Uint8Array {
  if (value === null) return Uint8Array.of(0xf6);
  if (value === false) return Uint8Array.of(0xf4);
  if (value === true) return Uint8Array.of(0xf5);

  if (typeof value === "number") {
    if (!Number.isSafeInteger(value)) {
      throw new CborCanonicalError("Deterministic CBOR forbids floats and unsafe integers; use bigint for uint64.");
    }
    if (value >= 0) return encodeHead(0, BigInt(value));
    return encodeHead(1, BigInt(-1 - value));
  }

  if (typeof value === "bigint") {
    if (value >= BigInt(0)) {
      if (value > MAX_UINT64) {
        throw new CborCanonicalError("Unsigned bigint exceeds uint64 max.");
      }
      return encodeHead(0, value);
    }
    const negArg = BigInt(-1) - value;
    if (negArg > MAX_UINT64) {
      throw new CborCanonicalError("Negative bigint exceeds CBOR nint range.");
    }
    return encodeHead(1, negArg);
  }

  if (isByteView(value)) {
    const bytes = toNativeBytes(value);
    return concatBytes(encodeHead(2, bytes.byteLength), bytes);
  }

  if (typeof value === "string") {
    const utf8 = textEncoder.encode(value);
    return concatBytes(encodeHead(3, utf8.byteLength), utf8);
  }

  if (Array.isArray(value)) {
    const parts: Uint8Array[] = [encodeHead(4, value.length)];
    for (const item of value) {
      parts.push(encodeDeterministicCbor(item));
    }
    return concatBytes(...parts);
  }

  if (value instanceof Map) {
    const entries: Array<{ keyBytes: Uint8Array; valBytes: Uint8Array }> = [];
    for (const [k, v] of value.entries()) {
      entries.push({
        keyBytes: encodeDeterministicCbor(k),
        valBytes: encodeDeterministicCbor(v),
      });
    }
    entries.sort((a, b) => compareBytesLexicographic(a.keyBytes, b.keyBytes));
    for (let i = 1; i < entries.length; i += 1) {
      if (compareBytesLexicographic(entries[i - 1].keyBytes, entries[i].keyBytes) === 0) {
        throw new CborCanonicalError("Duplicate key in deterministic CBOR Map.");
      }
    }
    const parts: Uint8Array[] = [encodeHead(5, entries.length)];
    for (const entry of entries) {
      parts.push(entry.keyBytes, entry.valBytes);
    }
    return concatBytes(...parts);
  }

  if (typeof value === "object") {
    const record = value as Record<string, unknown>;
    const keys = Object.keys(record);
    const entries: Array<{ keyBytes: Uint8Array; valBytes: Uint8Array }> = [];
    for (const k of keys) {
      if (record[k] === undefined) {
        throw new CborCanonicalError("Deterministic CBOR forbids undefined object properties.");
      }
      entries.push({
        keyBytes: encodeDeterministicCbor(k),
        valBytes: encodeDeterministicCbor(record[k]),
      });
    }
    entries.sort((a, b) => compareBytesLexicographic(a.keyBytes, b.keyBytes));
    const parts: Uint8Array[] = [encodeHead(5, entries.length)];
    for (const entry of entries) {
      parts.push(entry.keyBytes, entry.valBytes);
    }
    return concatBytes(...parts);
  }

  throw new CborCanonicalError(`Unsupported type for deterministic CBOR: ${typeof value}`);
}

export interface DecodeCborOptions {
  preferBigInt?: boolean;
  mapsAsObjects?: boolean;
}

function decodeHead(
  buf: Uint8Array,
  offset: number,
): { majorType: number; value: bigint; nextOffset: number } {
  if (offset >= buf.byteLength) {
    throw new CborCanonicalError("Unexpected EOF in CBOR stream.");
  }
  const initial = buf[offset];
  const majorType = initial >>> 5;
  const ai = initial & 0x1f;
  if (ai === 31) {
    throw new CborCanonicalError("Indefinite-length CBOR items are forbidden.");
  }
  if (ai <= 23) {
    return { majorType, value: BigInt(ai), nextOffset: offset + 1 };
  }
  if (ai === 24) {
    if (offset + 2 > buf.byteLength) throw new CborCanonicalError("Unexpected EOF in 1-byte CBOR uint.");
    const v = BigInt(buf[offset + 1]);
    if (v <= BigInt(23)) {
      throw new CborCanonicalError("Non-canonical CBOR integer encoding (1-byte used for <=23).");
    }
    return { majorType, value: v, nextOffset: offset + 2 };
  }
  if (ai === 25) {
    if (offset + 3 > buf.byteLength) throw new CborCanonicalError("Unexpected EOF in 2-byte CBOR uint.");
    const v = BigInt((buf[offset + 1] << 8) | buf[offset + 2]);
    if (v <= BigInt(0xff)) {
      throw new CborCanonicalError("Non-canonical CBOR integer encoding (2-byte used for <=0xff).");
    }
    return { majorType, value: v, nextOffset: offset + 3 };
  }
  if (ai === 26) {
    if (offset + 5 > buf.byteLength) throw new CborCanonicalError("Unexpected EOF in 4-byte CBOR uint.");
    const v =
      (BigInt(buf[offset + 1]) << BigInt(24)) |
      (BigInt(buf[offset + 2]) << BigInt(16)) |
      (BigInt(buf[offset + 3]) << BigInt(8)) |
      BigInt(buf[offset + 4]);
    if (v <= BigInt(0xffff)) {
      throw new CborCanonicalError("Non-canonical CBOR integer encoding (4-byte used for <=0xffff).");
    }
    return { majorType, value: v, nextOffset: offset + 5 };
  }
  if (ai === 27) {
    if (offset + 9 > buf.byteLength) throw new CborCanonicalError("Unexpected EOF in 8-byte CBOR uint.");
    const v = readUint64BE(buf, offset + 1);
    if (v <= BigInt(0xffffffff)) {
      throw new CborCanonicalError("Non-canonical CBOR integer encoding (8-byte used for <=0xffffffff).");
    }
    return { majorType, value: v, nextOffset: offset + 9 };
  }
  throw new CborCanonicalError(`Unsupported CBOR additional info: ${ai}`);
}

function decodeItem(
  buf: Uint8Array,
  offset: number,
  options: DecodeCborOptions,
): { value: unknown; nextOffset: number } {
  const { majorType, value, nextOffset } = decodeHead(buf, offset);
  if (majorType === 0) {
    const out =
      !options.preferBigInt && value <= BigInt(Number.MAX_SAFE_INTEGER)
        ? Number(value)
        : value;
    return { value: out, nextOffset };
  }
  if (majorType === 1) {
    const signed = BigInt(-1) - value;
    const out =
      !options.preferBigInt && signed >= BigInt(Number.MIN_SAFE_INTEGER)
        ? Number(signed)
        : signed;
    return { value: out, nextOffset };
  }
  if (majorType === 2) {
    const len = Number(value);
    if (nextOffset + len > buf.byteLength) {
      throw new CborCanonicalError("Unexpected EOF in CBOR byte string.");
    }
    return {
      value: buf.slice(nextOffset, nextOffset + len),
      nextOffset: nextOffset + len,
    };
  }
  if (majorType === 3) {
    const len = Number(value);
    if (nextOffset + len > buf.byteLength) {
      throw new CborCanonicalError("Unexpected EOF in CBOR text string.");
    }
    let text: string;
    try {
      text = textDecoder.decode(buf.subarray(nextOffset, nextOffset + len));
    } catch {
      throw new CborCanonicalError("Invalid UTF-8 inside CBOR text string.");
    }
    return { value: text, nextOffset: nextOffset + len };
  }
  if (majorType === 4) {
    const count = Number(value);
    const arr: unknown[] = [];
    let cursor = nextOffset;
    for (let i = 0; i < count; i += 1) {
      const item = decodeItem(buf, cursor, options);
      arr.push(item.value);
      cursor = item.nextOffset;
    }
    return { value: arr, nextOffset: cursor };
  }
  if (majorType === 5) {
    const count = Number(value);
    const map = new Map<unknown, unknown>();
    let cursor = nextOffset;
    let prevKeyBytes: Uint8Array | null = null;
    for (let i = 0; i < count; i += 1) {
      const keyStart = cursor;
      const decodedKey = decodeItem(buf, cursor, options);
      const keySlice = buf.subarray(keyStart, decodedKey.nextOffset);
      if (prevKeyBytes !== null && compareBytesLexicographic(prevKeyBytes, keySlice) >= 0) {
        throw new CborCanonicalError("Non-canonical CBOR map key order or duplicate map key.");
      }
      prevKeyBytes = keySlice;
      const decodedVal = decodeItem(buf, decodedKey.nextOffset, options);
      map.set(decodedKey.value, decodedVal.value);
      cursor = decodedVal.nextOffset;
    }
    if (!options.mapsAsObjects) {
      return { value: map, nextOffset: cursor };
    }
    const obj: Record<string, unknown> = Object.create(null);
    for (const [k, v] of map.entries()) {
      if (typeof k !== "string") {
        throw new CborCanonicalError("Expected text map keys when mapsAsObjects is enabled.");
      }
      obj[k] = v;
    }
    return { value: obj, nextOffset: cursor };
  }
  if (majorType === 6) {
    throw new CborCanonicalError("CBOR tags are forbidden in strict deterministic CBOR.");
  }
  if (majorType === 7) {
    const initial = buf[offset];
    if (initial === 0xf4) return { value: false, nextOffset };
    if (initial === 0xf5) return { value: true, nextOffset };
    if (initial === 0xf6) return { value: null, nextOffset };
    throw new CborCanonicalError(`Unsupported or float CBOR simple value: 0x${initial.toString(16)}`);
  }
  throw new CborCanonicalError(`Unknown CBOR major type: ${majorType}`);
}

export function decodeDeterministicCbor<T = unknown>(
  input: Uint8Array,
  options: DecodeCborOptions = {},
): T {
  const buf = toNativeBytes(input);
  const decoded = decodeItem(buf, 0, options);
  if (decoded.nextOffset !== buf.byteLength) {
    throw new CborCanonicalError("Trailing bytes after top-level CBOR item.");
  }
  return decoded.value as T;
}

const RELAY_TIME_SIG_DOMAIN = textEncoder.encode("uqzera:v1.11.3:relay-time-sig\x00");

export interface RelayTimeSigFields {
  peerMin: Uint8Array;
  peerMax: Uint8Array;
  sessionGeneration: bigint | number;
  proposalHash: Uint8Array;
  proposalCreatedAtMs: bigint | number;
  expiresAtMs: bigint | number;
}

/**
 * Builds the canonical C-28 relayTimeSig transcript matching Phase 2 server byte-for-byte:
 * `b"uqzera:v1.11.3:relay-time-sig\x00" || CBOR_det({ 0..5 })`
 */
export function buildRelayTimeSigTranscript(fields: RelayTimeSigFields): Uint8Array {
  const pMin = toNativeBytes(fields.peerMin);
  const pMax = toNativeBytes(fields.peerMax);
  const pHash = toNativeBytes(fields.proposalHash);
  if (pMin.byteLength !== 32 || pMax.byteLength !== 32 || pHash.byteLength !== 32) {
    throw new Error("peerMin, peerMax, and proposalHash must each be 32 bytes.");
  }
  if (compareBytesLexicographic(pMin, pMax) >= 0) {
    throw new Error("peerMin must be strictly less than peerMax in raw byte order.");
  }
  const gen = BigInt(fields.sessionGeneration);
  const created = BigInt(fields.proposalCreatedAtMs);
  const expires = BigInt(fields.expiresAtMs);
  if (gen < BigInt(0) || created < BigInt(0) || expires < BigInt(0)) {
    throw new Error("uint64 fields in relayTimeSig transcript must be non-negative.");
  }
  const cborMap = new Map<number, unknown>([
    [0, pMin],
    [1, pMax],
    [2, gen],
    [3, pHash],
    [4, created],
    [5, expires],
  ]);
  return concatBytes(RELAY_TIME_SIG_DOMAIN, encodeDeterministicCbor(cborMap));
}

export async function verifyRelayTimeSigClient(
  fields: RelayTimeSigFields & {
    relaySigningPublicKey: Uint8Array;
    relayTimeSig: Uint8Array;
  },
): Promise<boolean> {
  await initCrypto();
  if (
    fields.relaySigningPublicKey.byteLength !== 32 ||
    fields.relayTimeSig.byteLength !== 64
  ) {
    return false;
  }
  try {
    const transcript = buildRelayTimeSigTranscript(fields);
    return await verifySignature(
      transcript,
      toNativeBytes(fields.relayTimeSig),
      toNativeBytes(fields.relaySigningPublicKey),
    );
  } catch {
    return false;
  }
}
