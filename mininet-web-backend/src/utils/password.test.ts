import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { hashPassword, verifyPassword } from "@/utils/password.ts";

describe("hashPassword", () => {
  it("não guarda a senha em claro", async () => {
    const hash = await hashPassword("senha-de-desenvolvimento");

    assert.ok(!hash.includes("senha-de-desenvolvimento"));
    assert.match(hash, /^\$2[aby]\$12\$/);
  });

  it("gera hashes diferentes para a mesma senha (salt aleatório)", async () => {
    const [first, second] = await Promise.all([hashPassword("123456789"), hashPassword("123456789")]);

    assert.notEqual(first, second);
  });
});

describe("verifyPassword", () => {
  it("aceita a senha correta e recusa a errada", async () => {
    const hash = await hashPassword("senha-correta");

    assert.equal(await verifyPassword("senha-correta", hash), true);
    assert.equal(await verifyPassword("senha-errada", hash), false);
  });

  it("recusa um hash malformado em vez de lançar", async () => {
    assert.equal(await verifyPassword("qualquer", "nao-e-um-hash"), false);
  });
});
