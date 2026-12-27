// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import {
  encodeDeterministicCbor,
  decodeDeterministicCbor,
  DeterministicCborError,
} from "../cbor";
import {
  initCrypto,
  computeCrc10Atm,
  encodeRecoveryCodeCrockford,
  decodeRecoveryCodeCrockford,
  RecoveryCodeError,
  derivePrfWrappingKey,
  evaluateWebAuthnPrfCeremony,
  WebAuthnPrfError,
  PRF_UNLOCK_HKDF_LABEL,
  PRF_ROOT_HKDF_LABEL,
  type StoredPrfCredentialRecord,
} from "../crypto";
import {
  wrapUnlockSlot,
  unwrapUnlockSlot,
  wrapRootSlot,
  unwrapRootSlot,
  wrapRecoverySlot,
  unwrapRecoverySlot,
  validateManifestWrappingSlots,
  ManifestSlotError,
  type ManifestWrappingSlots,
} from "../dek";
import {
  PROVISIONAL_RK_STORAGE_KEY,
  SupersededRecordError,
  RecoveryStateBlockedError,
  encryptAuthorizedVaultRecord,
  decryptAuthorizedVaultRecord,
  evaluateVaultRecoveryState,
  assertVaultOperationPermitted,
  prepareRecoveryKit,
  finalizeRecoveryKit,
  readProvisionalRecoveryKitStaging,
} from "../vault";
import {
  buildChunkAad,
  encryptSqliteDatabaseChunks,
  decryptSqliteDatabaseChunks,
  SqliteChunkIntegrityError,
} from "../sqliteStore";

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.byteLength; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

async function buildSignedEdDsaWebAuthnAssertion(params: {
  rpId: string;
  origin: string;
  challenge: Uint8Array;
  flags?: number;
  signCount?: number;
  prfFirst?: ArrayBuffer | Uint8Array | null;
}) {
  const sodium = await initCrypto();
  const kp = sodium.crypto_sign_keypair();
  const credentialId = crypto.getRandomValues(new Uint8Array(16));

  const clientDataObj = {
    type: "webauthn.get",
    challenge: toBase64Url(params.challenge),
    origin: params.origin,
    crossOrigin: false,
  };
  const clientDataJSON = new TextEncoder().encode(JSON.stringify(clientDataObj));

  const rpIdBytes = new TextEncoder().encode(params.rpId);
  const rpIdCopy = new Uint8Array(rpIdBytes.byteLength);
  rpIdCopy.set(rpIdBytes);
  const rpIdHash = new Uint8Array(await crypto.subtle.digest("SHA-256", rpIdCopy.buffer));

  const authenticatorData = new Uint8Array(37);
  authenticatorData.set(rpIdHash, 0);
  // Default UP (0x01) | UV (0x04) = 0x05
  authenticatorData[32] = params.flags ?? 0x05;
  const sc = params.signCount ?? 1;
  authenticatorData[33] = (sc >>> 24) & 0xff;
  authenticatorData[34] = (sc >>> 16) & 0xff;
  authenticatorData[35] = (sc >>> 8) & 0xff;
  authenticatorData[36] = sc & 0xff;

  const cdCopy = new Uint8Array(clientDataJSON.byteLength);
  cdCopy.set(clientDataJSON);
  const clientDataHash = new Uint8Array(await crypto.subtle.digest("SHA-256", cdCopy.buffer));

  const signedPayload = new Uint8Array(authenticatorData.byteLength + 32);
  signedPayload.set(authenticatorData, 0);
  signedPayload.set(clientDataHash, authenticatorData.byteLength);
  const signature = sodium.crypto_sign_detached(signedPayload, kp.privateKey);

  const credentialRecord: StoredPrfCredentialRecord = {
    credentialId,
    rpId: params.rpId,
    expectedOrigin: params.origin,
    algorithm: "EdDSA",
    publicKeyBytes: kp.publicKey,
    lastSignCount: 0,
  };

  const mockCredential = {
    id: toBase64Url(credentialId),
    rawId: credentialId.buffer.slice(0),
    type: "public-key",
    response: {
      clientDataJSON: clientDataJSON.buffer.slice(0),
      authenticatorData: authenticatorData.buffer.slice(0),
      signature: signature.buffer.slice(0),
      userHandle: null,
    },
    getClientExtensionResults: () =>
      params.prfFirst === undefined
        ? {}
        : params.prfFirst === null
          ? { prf: { results: {} } }
          : { prf: { results: { first: params.prfFirst } } },
  } as unknown as Credential;

  return { credentialRecord, mockCredential, kp, sodium };
}

describe("UQZERA Vault Protocol v1.11.3 Phase 1 Gate 1 Adversarial Suite (T-25..T-56)", () => {
  it("T-25: RFC 8949 Core Deterministic CBOR canonical encoding and rejection of non-canonical encodings", () => {
    const map = new Map<unknown, unknown>([
      [10, "ten"],
      [2, new Uint8Array([0xde, 0xad])],
      [0, true],
      [256, BigInt("9007199254740993")],
    ]);
    const encoded = encodeDeterministicCbor(map);
    const decoded = decodeDeterministicCbor<Map<unknown, unknown>>(encoded, { preferBigInt: true });
    expect(decoded.get(BigInt(0))).toBe(true);
    expect(decoded.get(BigInt(10))).toBe("ten");
    expect(decoded.get(BigInt(256))).toBe(BigInt("9007199254740993"));

    // Reject non-minimal integer (value 1 encoded in 2 bytes: 0x18, 0x01)
    expect(() => decodeDeterministicCbor(new Uint8Array([0x18, 0x01]))).toThrow(DeterministicCborError);
    // Reject indefinite-length byte string (0x5f, 0xff)
    expect(() => decodeDeterministicCbor(new Uint8Array([0x5f, 0xff]))).toThrow(DeterministicCborError);
    // Reject unsorted / duplicate map keys ({ 1: 0, 0: 0 } -> 0xa2, 0x01, 0x00, 0x00, 0x00)
    expect(() => decodeDeterministicCbor(new Uint8Array([0xa2, 0x01, 0x00, 0x00, 0x00]))).toThrow(
      DeterministicCborError,
    );
    expect(() => decodeDeterministicCbor(new Uint8Array([0xa2, 0x01, 0x00, 0x01, 0x01]))).toThrow(
      DeterministicCborError,
    );
    // Reject CBOR tags (0xc0...) and floats (0xfb...)
    expect(() => decodeDeterministicCbor(new Uint8Array([0xc0, 0x00]))).toThrow(DeterministicCborError);
    expect(() =>
      decodeDeterministicCbor(new Uint8Array([0xfb, 0x3f, 0xf0, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00])),
    ).toThrow(DeterministicCborError);
    // Reject trailing bytes
    expect(() => decodeDeterministicCbor(new Uint8Array([0x01, 0x00]))).toThrow(DeterministicCborError);
  });

  it("T-26: ManifestWrappingSlots unlockSlots (prf-v1 / pw-v1) are strictly VMK-only and reject injected root fields", async () => {
    const vaultId = new Uint8Array(16).fill(0x11);
    const wrappingKey = crypto.getRandomValues(new Uint8Array(32));
    const vmk = crypto.getRandomValues(new Uint8Array(32));

    const slot = await wrapUnlockSlot({
      wrappingKey,
      vmk,
      vaultId,
      vmkEpoch: BigInt(1),
      slotId: "unlock-prf-1",
      scheme: "prf-v1",
      deviceRole: "secondary",
    });

    const unwrapped = await unwrapUnlockSlot({
      wrappingKey,
      slot,
      vaultId,
      vmkEpoch: BigInt(1),
      deviceRole: "secondary",
    });
    expect(unwrapped.vmk).toEqual(vmk);
    expect("ikRoot" in unwrapped).toBe(false);

    // Forge an unlock slot whose plaintext CBOR illegally injects extra key 1 (e.g. root key)
    const maliciousPlaintext = encodeDeterministicCbor(
      new Map<number, unknown>([
        [0, vmk],
        [1, crypto.getRandomValues(new Uint8Array(32))],
      ]),
    );
    const aad = encodeDeterministicCbor(
      new Map<number, unknown>([
        [0, "uqzera:v1.11.3:slot-aad"],
        [1, vaultId],
        [2, BigInt(1)],
        [3, "forged-unlock"],
        [4, "pw-v1"],
        [5, "secondary"],
      ]),
    );
    const aesKey = await crypto.subtle.importKey("raw", wrappingKey.buffer.slice(0), "AES-GCM", false, [
      "encrypt",
    ]);
    const nonce = crypto.getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(
      await crypto.subtle.encrypt(
        { name: "AES-GCM", iv: nonce.buffer, additionalData: aad.buffer.slice(0) },
        aesKey,
        maliciousPlaintext.buffer.slice(0),
      ),
    );

    await expect(
      unwrapUnlockSlot({
        wrappingKey,
        slot: {
          slotId: "forged-unlock",
          scheme: "pw-v1",
          salt: new Uint8Array(16),
          nonce,
          ciphertext: ct,
        },
        vaultId,
        vmkEpoch: BigInt(1),
        deviceRole: "secondary",
      }),
    ).rejects.toThrow(ManifestSlotError);
  });

  it("T-27: ManifestWrappingSlots rootSlots (root-prf-v1 / root-pw-v1) enforce Primary-only isolation", async () => {
    const vaultId = new Uint8Array(16).fill(0x22);
    const wrappingKey = crypto.getRandomValues(new Uint8Array(32));
    const ikRoot = crypto.getRandomValues(new Uint8Array(32));
    const vmk = crypto.getRandomValues(new Uint8Array(32));

    // Secondary device cannot wrap or hold rootSlots
    await expect(
      wrapRootSlot({
        wrappingKey,
        ikRoot,
        vmk,
        vaultId,
        vmkEpoch: BigInt(2),
        slotId: "root-sec",
        scheme: "root-prf-v1",
        deviceRole: "secondary",
      }),
    ).rejects.toMatchObject({ code: "PRIMARY_ONLY_ROOT_SLOT" });

    const primaryRootSlot = await wrapRootSlot({
      wrappingKey,
      ikRoot,
      vmk,
      vaultId,
      vmkEpoch: BigInt(2),
      slotId: "root-prim",
      scheme: "root-pw-v1",
      deviceRole: "primary",
    });

    const unwrapped = await unwrapRootSlot({
      wrappingKey,
      slot: primaryRootSlot,
      vaultId,
      vmkEpoch: BigInt(2),
      deviceRole: "primary",
    });
    expect(unwrapped.ikRoot).toEqual(ikRoot);
    expect(unwrapped.vmk).toEqual(vmk);

    // Secondary device attempting to unwrap or validate manifest containing rootSlots fails closed
    await expect(
      unwrapRootSlot({
        wrappingKey,
        slot: primaryRootSlot,
        vaultId,
        vmkEpoch: BigInt(2),
        deviceRole: "secondary",
      }),
    ).rejects.toMatchObject({ code: "PRIMARY_ONLY_ROOT_SLOT" });

    const badSecondaryManifest: ManifestWrappingSlots = {
      vaultId,
      vmkEpoch: BigInt(2),
      deviceRole: "secondary",
      unlockSlots: [],
      rootSlots: [primaryRootSlot],
      recoverySlot: null,
    };
    expect(() => validateManifestWrappingSlots(badSecondaryManifest)).toThrow(ManifestSlotError);
  });

  it("T-28: recoverySlot (rk-v1) wraps IK_root + VMK + anchor and binds vaultId and vmkEpoch in AAD", async () => {
    const vaultId = new Uint8Array(16).fill(0x33);
    const rk16 = crypto.getRandomValues(new Uint8Array(16));
    const ikRoot = crypto.getRandomValues(new Uint8Array(32));
    const vmk = crypto.getRandomValues(new Uint8Array(32));
    const anchor = crypto.getRandomValues(new Uint8Array(32));

    const slot = await wrapRecoverySlot({
      recoveryKey: rk16,
      ikRoot,
      vmk,
      anchor,
      vaultId,
      vmkEpoch: BigInt(3),
    });

    const unwrapped = await unwrapRecoverySlot({
      recoveryKey: rk16,
      slot,
      vaultId,
      vmkEpoch: BigInt(3),
    });
    expect(unwrapped.ikRoot).toEqual(ikRoot);
    expect(unwrapped.vmk).toEqual(vmk);
    expect(unwrapped.anchor).toEqual(anchor);

    // Wrong vmkEpoch or wrong vaultId fails AEAD verification
    await expect(
      unwrapRecoverySlot({
        recoveryKey: rk16,
        slot,
        vaultId,
        vmkEpoch: BigInt(4),
      }),
    ).rejects.toMatchObject({ code: "SLOT_DECRYPT_FAILED" });
  });

  it("T-29: Superseded records in supersededRecordIds or non-activeRecordId are rejected even when AEAD decrypts", async () => {
    const vaultId = new Uint8Array(16).fill(0x44);
    const vmk = crypto.getRandomValues(new Uint8Array(32));
    const secretOld = new TextEncoder().encode("old-record-plaintext");
    const secretNew = new TextEncoder().encode("active-record-plaintext");

    const oldRec = await encryptAuthorizedVaultRecord({
      vaultId,
      vmkEpoch: BigInt(5),
      recordId: "rec-001",
      vmk,
      plaintext: secretOld,
    });
    const activeRec = await encryptAuthorizedVaultRecord({
      vaultId,
      vmkEpoch: BigInt(5),
      recordId: "rec-002",
      vmk,
      plaintext: secretNew,
    });

    const manifest = {
      vaultId,
      vmkEpoch: BigInt(5),
      activeRecordId: "rec-002",
      supersededRecordIds: ["rec-001"],
    };

    // Active record decrypts normally
    const okPlain = await decryptAuthorizedVaultRecord({
      manifest,
      recordId: activeRec.recordId,
      vmk,
      nonce: activeRec.nonce,
      ciphertext: activeRec.ciphertext,
    });
    expect(new TextDecoder().decode(okPlain)).toBe("active-record-plaintext");

    // Superseded record encrypted under the EXACT SAME valid VMK & epoch MUST throw SupersededRecordError!
    await expect(
      decryptAuthorizedVaultRecord({
        manifest,
        recordId: oldRec.recordId,
        vmk,
        nonce: oldRec.nonce,
        ciphertext: oldRec.ciphertext,
      }),
    ).rejects.toThrow(SupersededRecordError);
  });

  it("T-30 & T-33: v1.5 Crockford Base32 + CRC-10/ATM (poly=0x233) matches both exact test vectors and detects bit errors", () => {
    // Exact v1.5 Test Vector 1: 0x00 * 16 -> CRC-10 = 0x000 -> 0000-0000-0000-0000-0000-0000-0000
    const tv1 = new Uint8Array(16).fill(0x00);
    expect(computeCrc10Atm(tv1)).toBe(0x000);
    const encodedTv1 = encodeRecoveryCodeCrockford(tv1);
    expect(encodedTv1).toBe("0000-0000-0000-0000-0000-0000-0000");
    expect(decodeRecoveryCodeCrockford(encodedTv1)).toEqual(tv1);

    // Exact v1.5 Test Vector 2: 0x00 * 15 || 0x01 -> CRC-10 = 0x233 -> 0000-0000-0000-0000-0000-0000-066C
    const tv2 = new Uint8Array(16).fill(0x00);
    tv2[15] = 0x01;
    expect(computeCrc10Atm(tv2)).toBe(0x233);
    const encodedTv2 = encodeRecoveryCodeCrockford(tv2);
    expect(encodedTv2).toBe("0000-0000-0000-0000-0000-0000-066C");
    expect(decodeRecoveryCodeCrockford(encodedTv2)).toEqual(tv2);

    // Case-insensitivity + Crockford O->0, I/L->1 normalization
    expect(decodeRecoveryCodeCrockford("oooo-oooo-oooo-oooo-oooo-oooo-o66c")).toEqual(tv2);

    // Reject 'U' (excluded from Crockford Base32 to prevent accidental obscenity / ambiguity)
    expect(() => decodeRecoveryCodeCrockford("0000-0000-0000-0000-0000-0000-066U")).toThrow(RecoveryCodeError);

    // Reject single-character / single-bit corruption via CRC-10/ATM ('0668' keeps 2 low pad bits == 0, flips CRC bit)
    expect(() => decodeRecoveryCodeCrockford("0000-0000-0000-0000-0000-0000-0668")).toThrow(
      /CRC-10\/ATM checksum/,
    );
    expect(() => decodeRecoveryCodeCrockford("1000-0000-0000-0000-0000-0000-066C")).toThrow(
      /CRC-10\/ATM checksum/,
    );
    // Reject non-zero trailing 2 padding bits ('066D' = 13 = 0b01101 sets low pad bit)
    expect(() => decodeRecoveryCodeCrockford("0000-0000-0000-0000-0000-0000-066D")).toThrow(RecoveryCodeError);
  });

  it("T-35 & T-38: C-11 ChunkAAD multi-chunk SQLite encryption rejects chunk swap, truncation, writeSalt splice, and epoch tamper", async () => {
    const vaultId = new Uint8Array(16).fill(0x55);
    const dbGenId = new Uint8Array(16).fill(0xaa);
    const vmk = crypto.getRandomValues(new Uint8Array(32));
    const sqliteBytes = new Uint8Array(350);
    for (let i = 0; i < sqliteBytes.byteLength; i += 1) {
      sqliteBytes[i] = i & 0xff;
    }

    const bundle1 = await encryptSqliteDatabaseChunks({
      vmk,
      vaultId,
      vmkEpoch: BigInt(1),
      dbGenId,
      recordId: "sqlite-rec-1",
      sqliteBytes,
      chunkSizeBytes: 128, // 3 chunks (128, 128, 94)
    });
    expect(bundle1.totalChunks).toBe(3);

    const roundTrip = await decryptSqliteDatabaseChunks({
      vmk,
      bundle: bundle1,
      expectedVaultId: vaultId,
      expectedVmkEpoch: BigInt(1),
      expectedDbGenId: dbGenId,
      manifest: { activeRecordId: "sqlite-rec-1", supersededRecordIds: [] },
    });
    expect(roundTrip).toEqual(sqliteBytes);

    // 1. Chunk swap / reorder (swap chunk 0 and chunk 1 ciphertexts)
    const swappedBundle = {
      ...bundle1,
      chunks: [
        { ...bundle1.chunks[1], chunkIndex: 0 },
        { ...bundle1.chunks[0], chunkIndex: 1 },
        bundle1.chunks[2],
      ],
    };
    await expect(
      decryptSqliteDatabaseChunks({
        vmk,
        bundle: swappedBundle,
        expectedVaultId: vaultId,
        expectedVmkEpoch: BigInt(1),
      }),
    ).rejects.toThrow(SqliteChunkIntegrityError);

    // 2. Truncated chunk sequence (claim totalChunks = 2 with first 2 chunks -> fails ChunkAAD totalChunks=3)
    const truncatedBundle = {
      ...bundle1,
      totalChunks: 2,
      chunks: bundle1.chunks.slice(0, 2),
    };
    await expect(
      decryptSqliteDatabaseChunks({
        vmk,
        bundle: truncatedBundle,
        expectedVaultId: vaultId,
        expectedVmkEpoch: BigInt(1),
      }),
    ).rejects.toThrow(SqliteChunkIntegrityError);

    // 3. Torn-write / cross-commit writeSalt splice (mix chunk 2 from a second write into bundle 1)
    const bundle2 = await encryptSqliteDatabaseChunks({
      vmk,
      vaultId,
      vmkEpoch: BigInt(1),
      dbGenId,
      recordId: "sqlite-rec-1",
      sqliteBytes,
      chunkSizeBytes: 128,
    });
    const splicedBundle = {
      ...bundle1,
      chunks: [bundle1.chunks[0], bundle1.chunks[1], bundle2.chunks[2]],
    };
    await expect(
      decryptSqliteDatabaseChunks({
        vmk,
        bundle: splicedBundle,
        expectedVaultId: vaultId,
        expectedVmkEpoch: BigInt(1),
      }),
    ).rejects.toMatchObject({ code: "CHUNK_AEAD_AUTH_FAILED" });

    // 4. Superseded SQLite recordId rejected via manifest check
    await expect(
      decryptSqliteDatabaseChunks({
        vmk,
        bundle: bundle1,
        expectedVaultId: vaultId,
        expectedVmkEpoch: BigInt(1),
        manifest: { activeRecordId: "sqlite-rec-2", supersededRecordIds: ["sqlite-rec-1"] },
      }),
    ).rejects.toThrow(SupersededRecordError);

    // Verify buildChunkAad deterministic output
    const aadA = buildChunkAad({
      vaultId,
      vmkEpoch: BigInt(1),
      dbGenId,
      recordId: "r1",
      chunkIndex: 0,
      totalChunks: 3,
      writeSalt: bundle1.writeSalt,
    });
    const aadB = buildChunkAad({
      vaultId,
      vmkEpoch: BigInt(1),
      dbGenId,
      recordId: "r1",
      chunkIndex: 0,
      totalChunks: 3,
      writeSalt: bundle1.writeSalt,
    });
    expect(aadA).toEqual(aadB);
  });

  it("T-40 & T-41: C-26 WebAuthn PRF single-ceremony evaluation, full assertion checks, distinct HKDF labels, and memzero", async () => {
    const challenge = crypto.getRandomValues(new Uint8Array(32));
    const prfSalt = crypto.getRandomValues(new Uint8Array(32));
    const hkdfSalt = crypto.getRandomValues(new Uint8Array(16));
    const prfRawBuffer = new Uint8Array(32);
    for (let i = 0; i < 32; i += 1) prfRawBuffer[i] = (i + 1) * 3;

    // Distinct HKDF domain separation labels
    expect(PRF_UNLOCK_HKDF_LABEL).toBe("uqzera:v1.9:unlock-prf");
    expect(PRF_ROOT_HKDF_LABEL).toBe("uqzera:v1.9:root-prf");
    const unlockKey = await derivePrfWrappingKey({
      prfOut: new Uint8Array(prfRawBuffer),
      hkdfSalt,
      purpose: "unlock",
    });
    const rootKey = await derivePrfWrappingKey({
      prfOut: new Uint8Array(prfRawBuffer),
      hkdfSalt,
      purpose: "root",
    });
    expect(unlockKey.byteLength).toBe(32);
    expect(rootKey.byteLength).toBe(32);
    expect(unlockKey).not.toEqual(rootKey);

    // Single-ceremony navigator.credentials.get() verification + in-place buffer zeroing
    const mutablePrfBuf = prfRawBuffer.buffer.slice(0);
    const { credentialRecord, mockCredential } = await buildSignedEdDsaWebAuthnAssertion({
      rpId: "uqzera.vercel.app",
      origin: "https://uqzera.vercel.app",
      challenge,
      prfFirst: mutablePrfBuf,
    });
    const getSpy = vi.fn(async () => mockCredential);

    const res = await evaluateWebAuthnPrfCeremony({
      credential: credentialRecord,
      prfSalt,
      hkdfSalt,
      purpose: "unlock",
      challenge,
      credentialsGet: getSpy,
    });

    expect(getSpy).toHaveBeenCalledTimes(1);
    expect(res.wrappingKey).toEqual(unlockKey);
    expect(res.signCount).toBe(1);
    // Verify mutable PRF ArrayBuffer was zeroed in-place in finally
    expect(new Uint8Array(mutablePrfBuf).every((b) => b === 0)).toBe(true);

    // Reject missing UV flag (flags = 0x01 UP only, no UV 0x04)
    const noUv = await buildSignedEdDsaWebAuthnAssertion({
      rpId: "uqzera.vercel.app",
      origin: "https://uqzera.vercel.app",
      challenge,
      flags: 0x01,
      prfFirst: crypto.getRandomValues(new Uint8Array(32)).buffer,
    });
    await expect(
      evaluateWebAuthnPrfCeremony({
        credential: noUv.credentialRecord,
        prfSalt,
        hkdfSalt,
        purpose: "unlock",
        challenge,
        credentialsGet: async () => noUv.mockCredential,
      }),
    ).rejects.toMatchObject({ code: "WEBAUTHN_FLAGS_MISSING" });

    // Reject wrong origin
    const wrongOrigin = await buildSignedEdDsaWebAuthnAssertion({
      rpId: "uqzera.vercel.app",
      origin: "https://evil.example",
      challenge,
      prfFirst: crypto.getRandomValues(new Uint8Array(32)).buffer,
    });
    wrongOrigin.credentialRecord.expectedOrigin = "https://uqzera.vercel.app";
    await expect(
      evaluateWebAuthnPrfCeremony({
        credential: wrongOrigin.credentialRecord,
        prfSalt,
        hkdfSalt,
        purpose: "unlock",
        challenge,
        credentialsGet: async () => wrongOrigin.mockCredential,
      }),
    ).rejects.toMatchObject({ code: "WEBAUTHN_CLIENT_DATA_INVALID" });

    // Reject forged signature
    const badSig = await buildSignedEdDsaWebAuthnAssertion({
      rpId: "uqzera.vercel.app",
      origin: "https://uqzera.vercel.app",
      challenge,
      prfFirst: crypto.getRandomValues(new Uint8Array(32)).buffer,
    });
    const resp = (badSig.mockCredential as PublicKeyCredential).response as AuthenticatorAssertionResponse;
    new Uint8Array(resp.signature)[0] ^= 0xff;
    await expect(
      evaluateWebAuthnPrfCeremony({
        credential: badSig.credentialRecord,
        prfSalt,
        hkdfSalt,
        purpose: "unlock",
        challenge,
        credentialsGet: async () => badSig.mockCredential,
      }),
    ).rejects.toMatchObject({ code: "WEBAUTHN_SIGNATURE_INVALID" });
  });

  it("T-46: C-26 strict prfOut.length === 32 rejects missing, empty, 16B, 31B, 33B, and 64B PRF outputs", async () => {
    const hkdfSalt = crypto.getRandomValues(new Uint8Array(16));
    for (const invalidLen of [0, 16, 31, 33, 64]) {
      await expect(
        derivePrfWrappingKey({
          prfOut: new Uint8Array(invalidLen),
          hkdfSalt,
          purpose: "root",
        }),
      ).rejects.toMatchObject({ code: "WEBAUTHN_PRF_LENGTH_INVALID" });

      const challenge = crypto.getRandomValues(new Uint8Array(32));
      const { credentialRecord, mockCredential } = await buildSignedEdDsaWebAuthnAssertion({
        rpId: "uqzera.vercel.app",
        origin: "https://uqzera.vercel.app",
        challenge,
        prfFirst: new Uint8Array(invalidLen).buffer,
      });
      await expect(
        evaluateWebAuthnPrfCeremony({
          credential: credentialRecord,
          prfSalt: new Uint8Array(32),
          hkdfSalt,
          purpose: "root",
          challenge,
          credentialsGet: async () => mockCredential,
        }),
      ).rejects.toThrow(WebAuthnPrfError);
    }

    // Missing PRF extension output altogether
    const challenge = crypto.getRandomValues(new Uint8Array(32));
    const missingPrf = await buildSignedEdDsaWebAuthnAssertion({
      rpId: "uqzera.vercel.app",
      origin: "https://uqzera.vercel.app",
      challenge,
      prfFirst: null,
    });
    await expect(
      evaluateWebAuthnPrfCeremony({
        credential: missingPrf.credentialRecord,
        prfSalt: new Uint8Array(32),
        hkdfSalt,
        purpose: "unlock",
        challenge,
        credentialsGet: async () => missingPrf.mockCredential,
      }),
    ).rejects.toMatchObject({ code: "WEBAUTHN_PRF_LENGTH_INVALID" });
  });

  it("T-53 & T-56: C-15 Recovery Kit staging (uqzera.vault.provisional_rk), full read-back verification, and blocking recovery states", async () => {
    window.localStorage.removeItem(PROVISIONAL_RK_STORAGE_KEY);

    // 1. Evaluate C-15 recovery state machine transitions
    expect(
      evaluateVaultRecoveryState({
        hasPersistedVaultData: true,
        hasValidUnlockOrRootFactor: true,
        hasFinalizedRecoverySlot: false,
      }),
    ).toBe("RECOVERY_CRITICAL_KIT_MISSING");

    expect(
      evaluateVaultRecoveryState({
        hasPersistedVaultData: true,
        hasValidUnlockOrRootFactor: false,
        hasFinalizedRecoverySlot: false,
      }),
    ).toBe("RECOVERY_UNRECOVERABLE_KEY_LOSS");

    // Block root rotation & destructive actions in RECOVERY_CRITICAL_KIT_MISSING
    expect(() =>
      assertVaultOperationPermitted("RECOVERY_CRITICAL_KIT_MISSING", "root_rotation"),
    ).toThrow(RecoveryStateBlockedError);
    expect(() =>
      assertVaultOperationPermitted("RECOVERY_CRITICAL_KIT_MISSING", "destructive_action"),
    ).toThrow(RecoveryStateBlockedError);

    // Block silent wipe & mutations in RECOVERY_UNRECOVERABLE_KEY_LOSS while allowing read-only encrypted export
    expect(() =>
      assertVaultOperationPermitted("RECOVERY_UNRECOVERABLE_KEY_LOSS", "silent_wipe"),
    ).toThrow(RecoveryStateBlockedError);
    expect(() =>
      assertVaultOperationPermitted("RECOVERY_UNRECOVERABLE_KEY_LOSS", "read_encrypted_export"),
    ).not.toThrow();

    // 2. RECOVERY_KIT_PREPARE stages encrypted slot without raw RK in uqzera.vault.provisional_rk
    const vaultId = new Uint8Array(16).fill(0x77);
    const ikRoot = crypto.getRandomValues(new Uint8Array(32));
    const vmk = crypto.getRandomValues(new Uint8Array(32));
    const anchor = crypto.getRandomValues(new Uint8Array(32));

    const prepared = await prepareRecoveryKit({
      vaultId,
      vmkEpoch: BigInt(9),
      ikRoot,
      vmk,
      anchor,
    });

    const stagedRaw = window.localStorage.getItem(PROVISIONAL_RK_STORAGE_KEY);
    expect(stagedRaw).toBeTruthy();
    expect(stagedRaw).not.toContain(prepared.crockfordCode);
    expect(readProvisionalRecoveryKitStaging()?.kitId).toBe(prepared.kitId);

    // Tampered .uqzera-key file (corrupted AEAD tag) fails read-back verification and keeps provisional staging intact
    const tamperedFile = new Uint8Array(prepared.uqzeraKeyFileBytes);
    tamperedFile[tamperedFile.byteLength - 1] ^= 0xff;
    await expect(finalizeRecoveryKit({ uqzeraKeyFileBytes: tamperedFile })).rejects.toThrow();
    expect(readProvisionalRecoveryKitStaging()?.kitId).toBe(prepared.kitId);

    // Valid .uqzera-key full file read-back finalizes and clears provisional staging
    const finalizedFile = await finalizeRecoveryKit({
      uqzeraKeyFileBytes: prepared.uqzeraKeyFileBytes,
    });
    expect(finalizedFile.finalizedKitId).toBe(prepared.kitId);
    expect(finalizedFile.verifiedMethod).toBe("file");
    expect(readProvisionalRecoveryKitStaging()).toBeNull();

    // Prepare a second kit and finalize via 28-char Crockford Base32 + CRC-10/ATM scan-back
    const prepared2 = await prepareRecoveryKit({
      vaultId,
      vmkEpoch: BigInt(10),
      ikRoot,
      vmk,
      anchor,
    });
    await expect(
      finalizeRecoveryKit({ crockfordCode: "0000-0000-0000-0000-0000-0000-0000" }),
    ).rejects.toThrow();
    expect(readProvisionalRecoveryKitStaging()?.kitId).toBe(prepared2.kitId);

    const finalizedCode = await finalizeRecoveryKit({
      crockfordCode: prepared2.crockfordCode,
    });
    expect(finalizedCode.finalizedKitId).toBe(prepared2.kitId);
    expect(finalizedCode.verifiedMethod).toBe("crockford");
    expect(readProvisionalRecoveryKitStaging()).toBeNull();

    expect(
      evaluateVaultRecoveryState({
        hasPersistedVaultData: true,
        hasValidUnlockOrRootFactor: true,
        hasFinalizedRecoverySlot: true,
        hasUnfinalizedProvisionalKit: false,
      }),
    ).toBe("HEALTHY");
  });
});
