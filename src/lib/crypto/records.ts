import { requireId, type Envelope } from "../local-db/changes";
import { reserveEncryption } from "../local-db/key-packages";

export type Session = {
  vaultId: string;
  revision: number;
  key: CryptoKey;
  signal: AbortSignal;
};

type Header = Omit<Envelope, "iv" | "ciphertext">;

function parameters(header: Header, iv: Uint8Array<ArrayBuffer>) {
  const { vaultId, recordId, version, format, keyVersion, deleted } = header;
  requireId(vaultId);
  requireId(recordId);
  if (typeof version !== "string" || !/^[1-9]\d{0,18}$/.test(version) ||
      BigInt(version) > BigInt("9223372036854775807") || format !== 1 ||
      keyVersion !== 1 || typeof deleted !== "boolean" || iv.length !== 12) {
    throw new Error("INVALID_HEADER");
  }
  const fields = ["health-diary.record", format, vaultId, recordId, version, deleted, keyVersion];
  return { name: "AES-GCM", iv, tagLength: 128,
    additionalData: new TextEncoder().encode(JSON.stringify(fields)) };
}

export async function encryptRecord(
  session: Session, recordId: string, version: string, content: Uint8Array | null,
): Promise<Envelope> {
  const { vaultId, revision, key, signal } = session;
  signal.throwIfAborted();
  const header: Header = { vaultId, recordId, version, deleted: content === null, format: 1, keyVersion: 1 };
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const params = parameters(header, iv);
  const bytes = content === null ? new Uint8Array(0) : new Uint8Array(content);
  try {
    await reserveEncryption(vaultId, revision);
    signal.throwIfAborted();
    const ciphertext = new Uint8Array(await crypto.subtle.encrypt(params, key, bytes));
    signal.throwIfAborted();
    return { ...header, iv, ciphertext };
  } finally {
    bytes.fill(0);
  }
}

export async function decryptRecord(session: Session, recordId: string, envelope: Envelope) {
  const { signal, key } = session;
  signal.throwIfAborted();
  if (session.vaultId !== envelope.vaultId || recordId !== envelope.recordId) {
    throw new Error("RECORD_MISMATCH");
  }
  const deleted = envelope.deleted;
  const params = parameters(envelope, new Uint8Array(envelope.iv));
  const bytes = new Uint8Array(await crypto.subtle.decrypt(params, key, new Uint8Array(envelope.ciphertext)));
  if (signal.aborted || deleted) {
    bytes.fill(0);
    signal.throwIfAborted();
    return null;
  }
  return bytes;
}
