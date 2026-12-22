import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, cp, rm, realpath } from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import { PGlite } from "@electric-sql/pglite";

test("Дисковая база, миграция, закрытое приглашение, первый администратор и очистка", async () => {
  assert.ok(!process.env.DATABASE_URL);
  const parent = await realpath(tmpdir());
  const folder = await mkdtemp(path.join(parent, "svoi-test-"));
  const cli = (...args: string[]) =>
    execFileSync(
      process.execPath,
      [
        path.resolve("node_modules/tsx/dist/cli.mjs"),
        path.resolve("scripts/manage.ts"),
        ...args,
      ],
      {
        cwd: folder,
        env: {
          ...process.env,
          NODE_ENV: "development",
          SVOI_TEST: "0",
          SVOI_DEMO: "0",
          DATABASE_URL: "",
        },
        windowsHide: true,
        stdio: "pipe",
        encoding: "utf8",
      },
    );
  try {
    await cp("supabase", path.join(folder, "supabase"), { recursive: true });
    cli("migrate");
    assert.match(cli("invite"), /на 7 дней/);
    const dbPath = path.join(folder, ".local/private/db");
    const a = new PGlite(dbPath);
    const uid = crypto.randomUUID();
    try {
      await a.query(
        "insert into svoi.accounts(id,email) values($1,'admin@example.invalid')",
        [uid],
      );
      await a.query(
        "insert into svoi.profiles(id,name,nick,cohort) values($1,'Администратор Тест','tester','Группа')",
        [uid],
      );
      await a.query("insert into svoi.user_roles(uid) values($1)", [uid]);
      await a.query(
        "insert into svoi.sessions(token,uid,expires) values('old',$1,now()+interval '1 hour')",
        [uid],
      );
    } finally {
      await a.close();
    }
    cli("admin", "admin@example.invalid");
    assert.throws(() => cli("admin", "admin@example.invalid"));
    cli("cleanup");
    const b = new PGlite(dbPath);
    try {
      assert.equal(
        (
          await b.query<{ role: string }>(
            "select role from svoi.user_roles where uid=$1",
            [uid],
          )
        ).rows[0].role,
        "admin",
      );
      assert.ok(!(await b.query("select * from svoi.sessions")).rows.length);
    } finally {
      await b.close();
    }
  } finally {
    const absolute = await realpath(folder);
    if (
      path.dirname(absolute) === parent &&
      path.basename(absolute).startsWith("svoi-test-")
    )
      await rm(absolute, { recursive: true });
  }
});
