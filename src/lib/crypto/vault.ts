const iterations = 600_000;
const utf8 = new TextEncoder();
const random = (length: number) => crypto.getRandomValues(new Uint8Array(length));
const hex = (bytes: Uint8Array) => Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");

type Bytes = Uint8Array<ArrayBuffer>;
type Wrapper = { iv: Bytes; ciphertext: Bytes };
export type Vault = {
  vaultId: string;
  format: 1;
  revision: number;
  iterations: number;
  salt: Bytes;
  password: Wrapper;
  recovery: Wrapper;
};

type Method = "password" | "recovery";
type Metadata = Omit<Vault, Method>;

function parameters(info: Metadata, method: Method, iv: Bytes) {
  if (info.format !== 1 || info.iterations !== iterations || info.salt.length !== 16 ||
      iv.length !== 12 || !Number.isSafeInteger(info.revision) || info.revision < 1) {
    throw new Error("INVALID_PACKAGE");
  }
  // Версия парольной обёртки меняется независимо от ключа восстановления.
  const fields: (string | number)[] = ["health-diary", info.format, info.vaultId, method];
  if (method === "password") fields.push(info.revision, iterations, hex(info.salt));
  return { name: "AES-GCM", iv, tagLength: 128, additionalData: utf8.encode(JSON.stringify(fields)) };
}

async function derive(info: Metadata, method: Method, secret: string) {
  if (method === "recovery") {
    const value = secret.trim().toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(value)) throw new Error("INVALID_RECOVERY");
    const bytes = Uint8Array.from(value.match(/../g)!, pair => parseInt(pair, 16));
    try {
      return await crypto.subtle.importKey("raw", bytes, "AES-GCM", false, ["encrypt", "decrypt"]);
    } finally {
      bytes.fill(0);
    }
  }
  const bytes = utf8.encode(secret);
  try {
    const base = await crypto.subtle.importKey("raw", bytes, "PBKDF2", false, ["deriveKey"]);
    return await crypto.subtle.deriveKey(
      { name: "PBKDF2", hash: "SHA-256", salt: info.salt, iterations },
      base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"],
    );
  } finally {
    bytes.fill(0);
  }
}

async function seal(info: Metadata, method: Method, secret: string, raw: Bytes) {
  const iv = random(12);
  const params = parameters(info, method, iv);
  const key = await derive(info, method, secret);
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt(params, key, raw));
  return { iv, ciphertext };
}

async function open(vault: Vault, method: Method, secret: string) {
  const { iv, ciphertext } = vault[method];
  if (ciphertext.length !== 48) throw new Error("INVALID_PACKAGE");
  const params = parameters(vault, method, iv);
  const key = await derive(vault, method, secret);
  return new Uint8Array(await crypto.subtle.decrypt(params, key, ciphertext));
}

function checkPassword(password: string) {
  if (Array.from(password.trim()).length < 15) throw new Error("SHORT_PASSWORD");
}

export async function createVault(password: string) {
  checkPassword(password);
  const info: Metadata = {
    vaultId: crypto.randomUUID(), format: 1, revision: 1, iterations, salt: random(16),
  };
  const raw = random(32);
  const recoveryBytes = random(32);
  try {
    const code = hex(recoveryBytes);
    const vault: Vault = {
      ...info,
      password: await seal(info, "password", password, raw),
      recovery: await seal(info, "recovery", code, raw),
    };
    await verify(vault, "password", password, raw);
    await verify(vault, "recovery", code, raw);
    return { vault, code };
  } finally {
    raw.fill(0);
    recoveryBytes.fill(0);
  }
}

async function verify(vault: Vault, method: Method, secret: string, raw: Bytes) {
  const copy = await open(vault, method, secret);
  try {
    if (!copy.every((byte, i) => byte === raw[i])) throw new Error("INVALID_PACKAGE");
  } finally {
    copy.fill(0);
  }
}

export async function unlock(vault: Vault, method: Method, secret: string) {
  const raw = await open(vault, method, secret);
  try {
    return await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
  } finally {
    raw.fill(0);
  }
}

export async function replacePassword(vault: Vault, method: Method, secret: string, password: string) {
  checkPassword(password);
  const raw = await open(vault, method, secret);
  try {
    const next = { ...vault, revision: vault.revision + 1, salt: random(16) };
    next.password = await seal(next, "password", password, raw);
    await verify(next, "password", password, raw);
    return next;
  } finally {
    raw.fill(0);
  }
}
