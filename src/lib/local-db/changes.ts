export type Envelope = {
  vaultId: string;
  recordId: string;
  version: string;
  deleted: boolean;
  format: 1;
  keyVersion: number;
  iv: Uint8Array;
  ciphertext: Uint8Array;
};

export type Change = {
  opId: string;
  expectedRevision: number;
  envelope: Envelope;
};

export type StoredRecord = {
  recordId: string;
  localRevision: number;
  confirmedVersion: string;
  pendingId?: string;
  envelope: Envelope;
};

export type PendingOperation = {
  opId: string;
  recordId: string;
  baseVersion: string;
  afterId?: string;
  payload: Envelope;
  attempts: number;
  nextAt: number;
  state: "pending" | "sending" | "blocked";
};

export function requireId(id: string) {
  if (typeof id !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id)) {
    throw new Error("INVALID_ID");
  }
  return id;
}

// Копируем только поля протокола. Лишние поля формы не попадут в IndexedDB.
export function prepareChange(vaultId: string, input: Change): Change {
  const { opId, expectedRevision, envelope } = input;
  const { recordId, version, deleted, format, keyVersion, iv, ciphertext } = envelope;
  requireId(opId);
  requireId(recordId);
  if (envelope.vaultId !== requireId(vaultId)) throw new Error("VAULT_MISMATCH");
  if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0 ||
      expectedRevision >= Number.MAX_SAFE_INTEGER ||
      typeof version !== "string" || !/^[1-9]\d{0,18}$/.test(version) ||
      BigInt(version) > BigInt("9223372036854775807") ||
      typeof deleted !== "boolean" || format !== 1 ||
      !Number.isSafeInteger(keyVersion) || keyVersion < 1 ||
      !(iv instanceof Uint8Array) || iv.length !== 12 ||
      !(ciphertext instanceof Uint8Array) || ciphertext.length < 16) {
    throw new Error("INVALID_ENVELOPE");
  }
  return {
    opId, expectedRevision,
    envelope: {
      vaultId, recordId, version, deleted, format, keyVersion,
      iv: new Uint8Array(iv),
      ciphertext: new Uint8Array(ciphertext),
    },
  };
}

export function stageChange(change: Change, current?: StoredRecord) {
  const { envelope, expectedRevision, opId } = change;
  const { recordId } = envelope;
  if ((current?.localRevision ?? 0) !== expectedRevision) {
    throw new Error("STALE_REVISION");
  }
  const baseVersion = current?.envelope.version ?? "0";
  if (BigInt(envelope.version) !== BigInt(baseVersion) + BigInt(1)) {
    throw new Error("VERSION_MISMATCH");
  }
  const record: StoredRecord = {
    recordId, envelope, localRevision: expectedRevision + 1,
    confirmedVersion: current?.confirmedVersion ?? "0", pendingId: opId,
  };
  const operation: PendingOperation = {
    opId, recordId, baseVersion, afterId: current?.pendingId,
    payload: envelope, attempts: 0, nextAt: Date.now(), state: "pending",
  };
  return { record, operation };
}

export interface WriteTransaction {
  read(recordId: string): Promise<StoredRecord | undefined>;
  putRecord(record: StoredRecord): Promise<unknown>;
  addOperation(operation: PendingOperation): Promise<unknown>;
}

// Адаптер открывает одну транзакцию на records и outbox и откатывает её при ошибке.
export async function writeChange(tx: WriteTransaction, change: Change) {
  const current = await tx.read(change.envelope.recordId);
  const { record, operation } = stageChange(change, current);
  await tx.putRecord(record);
  await tx.addOperation(operation);
  return record;
}
