import test from "node:test";
import assert from "node:assert/strict";
import {
  authenticate,
  sendCode,
  viewer,
  invite,
  secondFactor,
} from "../server/auth";
import { tx, close } from "../server/db";
import { TOTP, Secret } from "otpauth";
process.env.SVOI_TEST = "1";
test("Почта, приглашение, вход, права и второй фактор", async () => {
  assert.ok(!process.env.DATABASE_URL);
  const a = {
    email: "a@example.com",
    purpose: "signup",
    name: "Тест Первый",
    nick: "first",
    cohort: "ИС-21",
    password: "sample_test_134",
    role: "admin",
    code: "",
    invite: "",
  };
  const log = console.log;
  try {
    console.log = (s) => {
      a.code = s.slice(-8);
    };
    await sendCode(a);
    console.log = log;
    await assert.rejects(authenticate("signup", a));
    a.invite = await tx((db) => invite(db, null));
    const token = await authenticate("signup", a);
    assert.equal((await tx((d) => viewer(d, token))).role, "student");
    await assert.rejects(
      authenticate("login", { ...a, password: a.password + "0" }),
    );
    const old = await authenticate("login", a);
    console.log = (s) => {
      a.code = s.slice(-8);
    };
    await sendCode({ ...a, purpose: "reset" });
    console.log = log;
    const reset = { ...a, password: a.password + "new" };
    await authenticate("reset", reset);
    await assert.rejects(tx((d) => viewer(d, old)));
    await assert.rejects(authenticate("reset", reset));
    await assert.rejects(authenticate("login", a));
    const t = await authenticate("login", reset);
    await tx((d) => d.one("update user_roles set role='admin'"));
    const v = await tx((d) => viewer(d, t));
    assert.equal(v.admin, false);
    const { secret } = await tx((d) => secondFactor(d, v));
    const code = new TOTP({ secret: Secret.fromBase32(secret!) }).generate();
    await tx((d) => secondFactor(d, v, code));
    assert.equal((await tx((d) => viewer(d, t))).admin, true);
  } finally {
    console.log = log;
    await close();
  }
});
