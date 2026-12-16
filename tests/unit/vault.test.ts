import { expect, it } from "vitest";
import { createVault, replacePassword, unlock } from "../../src/lib/crypto/vault";

it("обе обёртки открывают один ключ даже после смены пароля и восстановления", async () => {
  const first = crypto.randomUUID();
  const second = crypto.randomUUID();
  const third = crypto.randomUUID();
  const { vault, code } = await createVault(first);
  const key = await unlock(vault, "password", first);
  expect(key.extractable).toBe(false);
  const params = { name: "AES-GCM", iv: crypto.getRandomValues(new Uint8Array(12)) };
  const input = new TextEncoder().encode("synthetic");
  const encrypted = await crypto.subtle.encrypt(params, key, input);
  const changed = await replacePassword(vault, "password", first, second);
  await expect(unlock(changed, "password", first)).rejects.toThrow();
  const restored = await replacePassword(changed, "recovery", code, third);
  for (const active of [
    await unlock(changed, "password", second),
    await unlock(restored, "recovery", code),
    await unlock(restored, "password", third),
  ]) {
    expect(new Uint8Array(await crypto.subtle.decrypt(params, active, encrypted))).toEqual(input);
  }
}, 30_000);

it("отклоняет короткую фразу, подмену идентификатора, параметров и тега", async () => {
  await expect(createVault("short")).rejects.toThrow("SHORT_PASSWORD");
  const password = crypto.randomUUID();
  const { vault, code } = await createVault(password);
  await expect(unlock({ ...vault, vaultId: crypto.randomUUID() }, "recovery", code)).rejects.toThrow();
  await expect(unlock({ ...vault, iterations: 1 }, "password", password)).rejects.toThrow();
  vault.password.ciphertext[47] ^= 1;
  await expect(unlock(vault, "password", password)).rejects.toThrow();
  await expect(unlock(vault, "recovery", code)).resolves.toBeDefined();
}, 15_000);
