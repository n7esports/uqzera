/**
 * Canonical Share ID encoder for UQZERA device identities.
 *
 * Format: `uqz1.` + 128 lowercase hex characters representing:
 *   bytes 0..32: X25519 encryption public key
 *   bytes 32..64: Ed25519 signing public key
 */
export function buildShareId(
  identity: {
    encryptionPublicKey: Uint8Array;
    signingPublicKey: Uint8Array;
  } | null,
): string {
  if (!identity) return "";
  const { encryptionPublicKey, signingPublicKey } = identity;
  if (encryptionPublicKey.length !== 32 || signingPublicKey.length !== 32) {
    return "";
  }
  const combined = new Uint8Array(64);
  combined.set(encryptionPublicKey, 0);
  combined.set(signingPublicKey, 32);
  let hex = "";
  for (let i = 0; i < combined.length; i += 1) {
    hex += combined[i].toString(16).padStart(2, "0");
  }
  return `uqz1.${hex}`;
}

export function truncateShareId(shareId: string): string {
  if (!shareId) return "";
  if (shareId.length <= 18) return shareId;
  return `${shareId.slice(0, 12)}...${shareId.slice(-4)}`;
}
