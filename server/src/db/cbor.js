const MAX_UINT64 = 0xffffffffffffffffn;

function encodeHead(majorType, argument) {
  const mt = majorType << 5;
  const n = typeof argument === "bigint" ? argument : BigInt(argument);
  if (n < 0n || n > MAX_UINT64) {
    throw new RangeError("CBOR unsigned argument out of uint64 range.");
  }
  if (n <= 23n) {
    return Buffer.from([mt | Number(n)]);
  }
  if (n <= 0xffn) {
    return Buffer.from([mt | 24, Number(n)]);
  }
  if (n <= 0xffffn) {
    const buf = Buffer.allocUnsafe(3);
    buf[0] = mt | 25;
    buf.writeUInt16BE(Number(n), 1);
    return buf;
  }
  if (n <= 0xffffffffn) {
    const buf = Buffer.allocUnsafe(5);
    buf[0] = mt | 26;
    buf.writeUInt32BE(Number(n), 1);
    return buf;
  }
  const buf = Buffer.allocUnsafe(9);
  buf[0] = mt | 27;
  buf.writeBigUInt64BE(n, 1);
  return buf;
}

/**
 * Encodes a value using RFC 8949 Section 4.2.1 Core Deterministic CBOR.
 * Rejects floats, undefined, symbols, functions, and duplicate map keys.
 */
export function encodeDeterministicCbor(value) {
  if (value === null) {
    return Buffer.from([0xf6]);
  }
  if (value === false) {
    return Buffer.from([0xf4]);
  }
  if (value === true) {
    return Buffer.from([0xf5]);
  }
  if (typeof value === "number") {
    if (!Number.isSafeInteger(value)) {
      throw new TypeError("Deterministic CBOR forbids floats and unsafe JS numbers; use BigInt for uint64.");
    }
    if (value >= 0) {
      return encodeHead(0, BigInt(value));
    }
    return encodeHead(1, BigInt(-1 - value));
  }
  if (typeof value === "bigint") {
    if (value >= 0n) {
      if (value > MAX_UINT64) {
        throw new RangeError("Unsigned BigInt exceeds uint64 max.");
      }
      return encodeHead(0, value);
    }
    const negArg = -1n - value;
    if (negArg > MAX_UINT64) {
      throw new RangeError("Negative BigInt exceeds CBOR nint range.");
    }
    return encodeHead(1, negArg);
  }
  if (Buffer.isBuffer(value) || value instanceof Uint8Array) {
    const bytes = Buffer.isBuffer(value) ? value : Buffer.from(value.buffer, value.byteOffset, value.byteLength);
    return Buffer.concat([encodeHead(2, bytes.length), bytes]);
  }
  if (typeof value === "string") {
    const utf8 = Buffer.from(value, "utf8");
    return Buffer.concat([encodeHead(3, utf8.length), utf8]);
  }
  if (Array.isArray(value)) {
    const parts = [encodeHead(4, value.length)];
    for (const item of value) {
      parts.push(encodeDeterministicCbor(item));
    }
    return Buffer.concat(parts);
  }
  if (value instanceof Map) {
    const encodedEntries = [];
    for (const [k, v] of value.entries()) {
      encodedEntries.push({
        keyBytes: encodeDeterministicCbor(k),
        valBytes: encodeDeterministicCbor(v),
      });
    }
    encodedEntries.sort((a, b) => Buffer.compare(a.keyBytes, b.keyBytes));
    for (let i = 1; i < encodedEntries.length; i += 1) {
      if (Buffer.compare(encodedEntries[i - 1].keyBytes, encodedEntries[i].keyBytes) === 0) {
        throw new Error("Duplicate key in deterministic CBOR Map.");
      }
    }
    const parts = [encodeHead(5, encodedEntries.length)];
    for (const entry of encodedEntries) {
      parts.push(entry.keyBytes, entry.valBytes);
    }
    return Buffer.concat(parts);
  }
  if (typeof value === "object") {
    const keys = Object.keys(value);
    const encodedEntries = [];
    for (const k of keys) {
      if (value[k] === undefined) {
        throw new TypeError("Deterministic CBOR forbids undefined object properties.");
      }
      encodedEntries.push({
        keyBytes: encodeDeterministicCbor(k),
        valBytes: encodeDeterministicCbor(value[k]),
      });
    }
    encodedEntries.sort((a, b) => Buffer.compare(a.keyBytes, b.keyBytes));
    const parts = [encodeHead(5, encodedEntries.length)];
    for (const entry of encodedEntries) {
      parts.push(entry.keyBytes, entry.valBytes);
    }
    return Buffer.concat(parts);
  }
  throw new TypeError(`Unsupported type for deterministic CBOR: ${typeof value}`);
}

function decodeHead(buf, offset) {
  if (offset >= buf.length) {
    throw new Error("Unexpected EOF in CBOR stream.");
  }
  const initial = buf[offset];
  const majorType = initial >> 5;
  const ai = initial & 0x1f;
  if (ai === 31) {
    throw new Error("Indefinite-length CBOR items are forbidden in deterministic CBOR.");
  }
  if (ai <= 23) {
    return { majorType, value: BigInt(ai), nextOffset: offset + 1 };
  }
  if (ai === 24) {
    if (offset + 2 > buf.length) throw new Error("Unexpected EOF in 1-byte CBOR uint.");
    const v = BigInt(buf[offset + 1]);
    if (v <= 23n) throw new Error("Non-canonical CBOR integer encoding (1-byte used for <=23).");
    return { majorType, value: v, nextOffset: offset + 2 };
  }
  if (ai === 25) {
    if (offset + 3 > buf.length) throw new Error("Unexpected EOF in 2-byte CBOR uint.");
    const v = BigInt(buf.readUInt16BE(offset + 1));
    if (v <= 0xffn) throw new Error("Non-canonical CBOR integer encoding (2-byte used for <=0xff).");
    return { majorType, value: v, nextOffset: offset + 3 };
  }
  if (ai === 26) {
    if (offset + 5 > buf.length) throw new Error("Unexpected EOF in 4-byte CBOR uint.");
    const v = BigInt(buf.readUInt32BE(offset + 1));
    if (v <= 0xffffn) throw new Error("Non-canonical CBOR integer encoding (4-byte used for <=0xffff).");
    return { majorType, value: v, nextOffset: offset + 5 };
  }
  if (ai === 27) {
    if (offset + 9 > buf.length) throw new Error("Unexpected EOF in 8-byte CBOR uint.");
    const v = buf.readBigUInt64BE(offset + 1);
    if (v <= 0xffffffffn) throw new Error("Non-canonical CBOR integer encoding (8-byte used for <=0xffffffff).");
    return { majorType, value: v, nextOffset: offset + 9 };
  }
  throw new Error(`Unsupported or reserved CBOR additional info: ${ai}`);
}

function decodeItem(buf, offset, options) {
  const { majorType, value, nextOffset } = decodeHead(buf, offset);
  if (majorType === 0) {
    const num = value <= BigInt(Number.MAX_SAFE_INTEGER) && !options.preferBigInt ? Number(value) : value;
    return { value: num, nextOffset };
  }
  if (majorType === 1) {
    const signed = -1n - value;
    const num =
      signed >= BigInt(Number.MIN_SAFE_INTEGER) && !options.preferBigInt ? Number(signed) : signed;
    return { value: num, nextOffset };
  }
  if (majorType === 2) {
    const len = Number(value);
    if (nextOffset + len > buf.length) throw new Error("Unexpected EOF in CBOR byte string.");
    return { value: Buffer.from(buf.subarray(nextOffset, nextOffset + len)), nextOffset: nextOffset + len };
  }
  if (majorType === 3) {
    const len = Number(value);
    if (nextOffset + len > buf.length) throw new Error("Unexpected EOF in CBOR text string.");
    const slice = buf.subarray(nextOffset, nextOffset + len);
    const text = new TextDecoder("utf-8", { fatal: true }).decode(slice);
    return { value: text, nextOffset: nextOffset + len };
  }
  if (majorType === 4) {
    const count = Number(value);
    const arr = [];
    let cursor = nextOffset;
    for (let i = 0; i < count; i += 1) {
      const decoded = decodeItem(buf, cursor, options);
      arr.push(decoded.value);
      cursor = decoded.nextOffset;
    }
    return { value: arr, nextOffset: cursor };
  }
  if (majorType === 5) {
    const count = Number(value);
    const map = new Map();
    let cursor = nextOffset;
    let prevKeySlice = null;
    for (let i = 0; i < count; i += 1) {
      const keyStart = cursor;
      const decodedKey = decodeItem(buf, cursor, options);
      const keySlice = buf.subarray(keyStart, decodedKey.nextOffset);
      if (prevKeySlice !== null && Buffer.compare(prevKeySlice, keySlice) >= 0) {
        throw new Error("Non-canonical CBOR map key order or duplicate map key.");
      }
      prevKeySlice = keySlice;
      const decodedVal = decodeItem(buf, decodedKey.nextOffset, options);
      map.set(decodedKey.value, decodedVal.value);
      cursor = decodedVal.nextOffset;
    }
    if (!options.mapsAsObjects) {
      return { value: map, nextOffset: cursor };
    }
    const obj = Object.create(null);
    for (const [k, v] of map.entries()) {
      if (typeof k !== "string") {
        throw new Error("Expected string map keys when mapsAsObjects is enabled.");
      }
      obj[k] = v;
    }
    return { value: obj, nextOffset: cursor };
  }
  if (majorType === 6) {
    throw new Error("CBOR tags are forbidden in strict deterministic CBOR.");
  }
  if (majorType === 7) {
    const initial = buf[offset];
    if (initial === 0xf4) return { value: false, nextOffset };
    if (initial === 0xf5) return { value: true, nextOffset };
    if (initial === 0xf6) return { value: null, nextOffset };
    throw new Error(`Unsupported or floating-point CBOR simple value: 0x${initial.toString(16)}`);
  }
  throw new Error(`Unknown CBOR major type: ${majorType}`);
}

export function decodeDeterministicCbor(input, options = {}) {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(input);
  const decoded = decodeItem(buf, 0, options);
  if (decoded.nextOffset !== buf.length) {
    throw new Error("Trailing bytes after CBOR top-level item.");
  }
  return decoded.value;
}

const RELAY_TIME_SIG_DOMAIN = Buffer.from("uqzera:v1.11.3:relay-time-sig\x00", "utf8");

/**
 * Builds the canonical signing input for C-28 relayTimeSig:
 * b"uqzera:v1.11.3:relay-time-sig\x00" || CBOR_det({
 *   0: peerMin (32B),
 *   1: peerMax (32B),
 *   2: sessionGeneration (uint64),
 *   3: proposalHash (32B),
 *   4: proposalCreatedAtMs (uint64),
 *   5: expiresAtMs (uint64),
 * })
 */
export function buildRelayTimeSigTranscript({
  peerMin,
  peerMax,
  sessionGeneration,
  proposalHash,
  proposalCreatedAtMs,
  expiresAtMs,
}) {
  const pMin = Buffer.isBuffer(peerMin) ? peerMin : Buffer.from(peerMin);
  const pMax = Buffer.isBuffer(peerMax) ? peerMax : Buffer.from(peerMax);
  const pHash = Buffer.isBuffer(proposalHash) ? proposalHash : Buffer.from(proposalHash);
  if (pMin.length !== 32 || pMax.length !== 32 || pHash.length !== 32) {
    throw new Error("peerMin, peerMax, and proposalHash must each be 32 bytes.");
  }
  if (Buffer.compare(pMin, pMax) >= 0) {
    throw new Error("peerMin must be strictly less than peerMax in raw byte order.");
  }
  const gen = BigInt(sessionGeneration);
  const created = BigInt(proposalCreatedAtMs);
  const expires = BigInt(expiresAtMs);
  if (gen < 0n || created < 0n || expires < 0n) {
    throw new Error("uint64 fields in relayTimeSig transcript must be non-negative.");
  }
  const cborPayload = encodeDeterministicCbor(
    new Map([
      [0, pMin],
      [1, pMax],
      [2, gen],
      [3, pHash],
      [4, created],
      [5, expires],
    ]),
  );
  return Buffer.concat([RELAY_TIME_SIG_DOMAIN, cborPayload]);
}
