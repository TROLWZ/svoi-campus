import { PGlite } from "@electric-sql/pglite";
import { Pool } from "pg";
import { readFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import { randomBytes } from "node:crypto";
import { cohortCode } from "../lib/cohort";

export const local = !process.env.DATABASE_URL;
export const demo =
  local &&
  process.env.NODE_ENV === "development" &&
  process.env.SVOI_DEMO !== "0";
const dir = path.resolve(
  ".local",
  process.env.SVOI_DEMO === "0" ? "private" : ".",
);
export function required(name: string) {
  const v = process.env[name];
  if (!v) throw Error("Не задана переменная " + name);
  return v;
}
export function cloud() {
  return createClient(
    required("SUPABASE_URL"),
    required("SUPABASE_SECRET_KEY"),
    {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
        detectSessionInUrl: false,
      },
    },
  );
}
export type Row = Record<string, any>;
export interface DB {
  all: (sql: string, ...args: unknown[]) => Promise<Row[]>;
  one: (sql: string, ...args: unknown[]) => Promise<Row | undefined>;
  exec: (sql: string) => Promise<void>;
}
type Store = { pool?: Pool; lite?: PGlite; secret: Buffer };
const shared = globalThis as typeof globalThis & { svoiStore?: Promise<Store> };
async function init(): Promise<Store> {
  if (!local) {
    const secret = Buffer.from(required("APP_SECRET"), "hex");
    if (secret.length !== 32 || required("APP_SECRET").length !== 64)
      throw Error("APP_SECRET должен содержать 64 hex-символа");
    return {
      pool: new Pool({
        connectionString: required("DATABASE_URL"),
        max: 5,
        ssl: { rejectUnauthorized: true },
      }),
      secret,
    };
  }
  if (process.env.NODE_ENV === "production")
    throw Error("Для production необходим DATABASE_URL");
  const memory = process.env.SVOI_TEST === "1";
  if (!memory) await mkdir(dir, { recursive: true });
  const lite = new PGlite(memory ? "memory://" : dir + "/db");
  const store = { lite, secret: randomBytes(32) };
  await run(store, async (db) => {
    await db.exec(
      "create table if not exists public.local_key(k bytea not null)",
    );
    const key = await db.one("select k from public.local_key");
    if (key) store.secret = Buffer.from(key.k);
    else await db.one("insert into public.local_key values ($1)", store.secret);
    await migrate(db);
    if (demo) {
      const { seed } = await import("./seed");
      await seed(db);
    }
  });
  return store;
}
async function run<T>(s: Store, fn: (db: DB) => Promise<T>): Promise<T> {
  const use = async (conn: {
    query: (q: string, args?: any[]) => Promise<{ rows: Row[] }>;
    exec?: (q: string) => Promise<unknown>;
  }) => {
    const all: DB["all"] = async (q, ...args) =>
      (await conn.query(q, args)).rows;
    await conn.query("set local search_path=svoi,pg_catalog");
    return fn({
      all,
      one: async (q, ...args) => (await all(q, ...args))[0],
      exec: async (q) => {
        if (conn.exec) await conn.exec(q);
        else await conn.query(q);
      },
    });
  };
  if (s.lite) return s.lite.transaction((c) => use(c));
  const c = await s.pool!.connect();
  try {
    await c.query("begin");
    const v = await use(c);
    await c.query("commit");
    return v;
  } catch (e) {
    await c.query("rollback");
    throw e;
  } finally {
    c.release();
  }
}
export const store = () => (shared.svoiStore ??= init());
export async function tx<T>(fn: (db: DB) => Promise<T>) {
  return run(await store(), fn);
}
export async function migrate(db: DB) {
  if (!(await db.one("select to_regclass('svoi.accounts') as t"))?.t)
    await db.exec(
      await readFile(path.resolve("supabase/migrations/001_svoi.sql"), "utf8"),
    );
  if (
    !(await db.one(
      "select 1 from information_schema.columns where table_schema='svoi' and table_name='posts' and column_name='study_group'",
    ))
  ) {
    await db.exec(
      await readFile(
        path.resolve("supabase/migrations/002_study_groups.sql"),
        "utf8",
      ),
    );
    for (const { cohort } of await db.all(
      "select distinct cohort from profiles",
    )) {
      const code = cohortCode(cohort);
      if (code !== cohort && code.length <= 30)
        await db.one(
          "update profiles set cohort=$2 where cohort=$1",
          cohort,
          code,
        );
    }
  }
}
export async function close() {
  const s = await store();
  await s.lite?.close();
  await s.pool?.end();
  delete shared.svoiStore;
}
