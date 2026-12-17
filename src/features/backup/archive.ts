import { migrateEnvelope, type Session } from "../../lib/crypto/records";
import { createVault, unlock, type Vault } from "../../lib/crypto/vault";
import { prepareChange, requireId, stageChange, type PendingOperation, type StoredRecord } from "../../lib/local-db/changes";
import { readPackage, reserveEncryption, savePackage } from "../../lib/local-db/key-packages";
import { openRepository } from "../../lib/local-db/repository";

export const maxBytes = 16 * 1024 * 1024;
const maxOperations = 20000;
const encoder = new TextEncoder();
const invalid = () => new Error("INVALID_BACKUP");

function encode(bytes: Uint8Array) {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 8192) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  }
  return btoa(binary);
}

function decode(value: string) {
  if (typeof value !== "string") throw invalid();
  const bytes = Uint8Array.from(atob(value), c => c.charCodeAt(0));
  if (encode(bytes) !== value) throw invalid();
  return bytes;
}

function stringify(value: unknown) {
  return JSON.stringify(value, (_, item) => item instanceof Uint8Array ? { bytes: encode(item) } : item);
}

function parse(text: string) {
  return JSON.parse(text, (_, item) =>
    item && typeof item === "object" && Object.hasOwn(item, "bytes") ? decode(item.bytes) : item);
}

function params(label: string, header: string, iv: Uint8Array<ArrayBuffer>) {
  if (iv.length !== 12) throw invalid();
  return { name: "AES-GCM", iv, additionalData: encoder.encode("health-diary.backup." + label + "." + header) };
}

const nonce = () => crypto.getRandomValues(new Uint8Array(12));

// В локальной версии все ревизии ещё находятся в очереди.
function validate(vaultId: string, records: StoredRecord[], operations: PendingOperation[]) {
  if (!Array.isArray(records) || !Array.isArray(operations) ||
      operations.length > maxOperations || records.length > operations.length) throw invalid();
  const heads = new Map<string, StoredRecord>();
  const ids = new Set<string>();
  operations.sort((a, b) => Number(a.baseVersion) - Number(b.baseVersion));
  for (const op of operations) {
    const current = heads.get(op.recordId);
    if (ids.has(op.opId) || op.recordId !== op.payload.recordId ||
        op.afterId !== current?.pendingId || op.baseVersion !== (current?.envelope.version ?? "0") ||
        op.state !== "pending" || op.attempts !== 0 || !Number.isSafeInteger(op.nextAt)) throw invalid();
    ids.add(op.opId);
    const change = prepareChange(vaultId, {
      opId: op.opId, envelope: op.payload, expectedRevision: current?.localRevision ?? 0,
    });
    heads.set(op.recordId, stageChange(change, current).record);
  }
  for (const row of records) {
    const head = heads.get(row.recordId);
    if (!head || row.localRevision !== head.localRevision || row.pendingId !== head.pendingId ||
        row.confirmedVersion !== "0" || stringify(row.envelope) !== stringify(head.envelope)) throw invalid();
    heads.delete(row.recordId);
  }
  if (heads.size) throw invalid();
}

export async function exportBackup(session: Session) {
  const { vaultId, revision, signal } = session;
  signal.throwIfAborted();
  const vault = await readPackage();
  if (vault?.vaultId !== vaultId || vault.revision !== revision) throw invalid();
  const db = openRepository(vaultId);
  const snapshot = await db.snapshot().finally(db.close);
  validate(vaultId, snapshot.records, snapshot.operations);
  const body = encoder.encode(stringify(snapshot));
  if (body.length > maxBytes) throw invalid();
  const header = stringify({ format: 1, vault });
  const raw = crypto.getRandomValues(new Uint8Array(32));
  const iv = nonce();
  const wrapIv = nonce();
  try {
    await reserveEncryption(vaultId, revision);
    signal.throwIfAborted();
    const key = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt"]);
    const wrapped = await crypto.subtle.encrypt(params("key", header, wrapIv), session.key, raw);
    const encrypted = await crypto.subtle.encrypt(params("data", header, iv), key, body);
    const result = JSON.stringify([header, encode(wrapIv), encode(new Uint8Array(wrapped)), encode(iv), encode(new Uint8Array(encrypted))]);
    signal.throwIfAborted();
    if (result.length > maxBytes) throw invalid();
    return result;
  } finally {
    raw.fill(0);
    body.fill(0);
  }
}

export async function prepareRestore(text: string, method: "password" | "recovery",
  secret: string, password: string, signal: AbortSignal) {
  signal.throwIfAborted();
  if (text.length > maxBytes || await readPackage()) throw invalid();
  const parts: unknown = JSON.parse(text);
  if (!Array.isArray(parts) || parts.length !== 5 || JSON.stringify(parts) !== text ||
      !parts.every(part => typeof part === "string")) throw invalid();
  const [header, wrapIv, wrapped, iv, encrypted] = parts;
  if (header.length > 2048 || wrapped.length !== 64) throw invalid();
  const info: { format: number; vault: Vault } = parse(header);
  const vault = info.vault;
  if (info.format !== 1 || stringify(info) !== header) throw invalid();
  requireId(vault.vaultId);
  const source = { ...vault, key: await unlock(vault, method, secret), signal };
  const raw = new Uint8Array(await crypto.subtle.decrypt(params("key", header, decode(wrapIv)), source.key, decode(wrapped)));
  try {
    const key = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["decrypt"]);
    const bytes = await crypto.subtle.decrypt(params("data", header, decode(iv)), key, decode(encrypted));
    const snapshot = parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    validate(vault.vaultId, snapshot.records, snapshot.operations);
    signal.throwIfAborted();
    const draft = await createVault(password);
    const target = { ...draft.vault, key: await unlock(draft.vault, "password", password), signal };
    const heads = new Map<string, StoredRecord>();
    const operations: PendingOperation[] = [];
    for (const op of snapshot.operations as PendingOperation[]) {
      const envelope = await migrateEnvelope(source, target, op.payload);
      const current = heads.get(envelope.recordId);
      const next = stageChange({ envelope, opId: op.opId, expectedRevision: current?.localRevision ?? 0 }, current);
      heads.set(envelope.recordId, next.record);
      operations.push({ ...next.operation, nextAt: op.nextAt });
    }
    signal.throwIfAborted();
    return { ...draft, records: [...heads.values()], operations };
  } finally {
    raw.fill(0);
  }
}

export type RestoreDraft = Awaited<ReturnType<typeof prepareRestore>>;

export async function activateRestore(draft: RestoreDraft, signal: AbortSignal) {
  if (await readPackage()) throw invalid();
  signal.throwIfAborted();
  const db = openRepository(draft.vault.vaultId);
  try {
    await db.importSnapshot(draft.records, draft.operations, signal);
    signal.throwIfAborted();
    await savePackage(draft.vault, undefined, draft.operations.length);
  } finally {
    db.close();
  }
}
