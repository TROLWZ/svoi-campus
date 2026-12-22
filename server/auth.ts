import {
  createHash,
  createHmac,
  randomBytes,
  randomInt,
  scrypt,
  timingSafeEqual,
  createCipheriv,
  createDecipheriv,
} from "node:crypto";
import { Secret, TOTP } from "otpauth";
import QRCode from "qrcode";
import { z } from "zod";
import {
  cloud,
  demo,
  local,
  required,
  store,
  tx,
  type DB,
  type Row,
} from "./db";
import { createProfile } from "./seed";
import { cohortCode } from "../lib/cohort";

export class Problem extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}
export function check(
  value: unknown,
  msg = "Нет прав доступа",
  status = 403,
): asserts value {
  if (!value) throw new Problem(msg, status);
}
export const digest = (s: string) =>
  createHash("sha256").update(s).digest("hex");
export const id = z.uuid();
export const info = z.object({
  name: z
    .string()
    .trim()
    .min(3)
    .max(70)
    .regex(/^\p{L}[\p{L}.-]* +[\p{L} .-]+$/u),
  nick: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9_]{3,24}$/),
  cohort: z
    .string()
    .trim()
    .min(1)
    .max(30)
    .transform(cohortCode)
    .pipe(
      z
        .string()
        .max(30)
        .regex(/[\p{L}\p{N}]/u),
    ),
});
const emailSchema = z.string().trim().toLowerCase().pipe(z.email().max(254));
const passwordSchema = z.string().min(10).max(100);
export async function throttle(key: string, n: number, seconds: number) {
  const result = await tx((db) =>
    db.one(
      `insert into limits as l values($1,1,now()+$2*interval '1 second')
 on conflict(key) do update set n=case when l.expires<=now() then 1 else l.n+1 end,
 expires=case when l.expires<=now() then excluded.expires else l.expires end returning n`,
      digest(key),
      seconds,
    ),
  );
  check(
    result && result.n <= n,
    "Слишком много попыток. Попробуйте позже.",
    429,
  );
}
async function hash(password: string, salt = randomBytes(16).toString("hex")) {
  const key = await new Promise<Buffer>((resolve, reject) =>
    scrypt(
      password,
      salt,
      64,
      { N: 32768, maxmem: 64 * 1024 * 1024 },
      (err, data) => (err ? reject(err) : resolve(data)),
    ),
  );
  return salt + ":" + key.toString("hex");
}
async function codeHash(email: string, purpose: string, code: string) {
  return createHmac("sha256", (await store()).secret)
    .update(JSON.stringify([email, purpose, code]))
    .digest("hex");
}
export async function sendCode(b: Row) {
  const email = emailSchema.parse(b.email),
    purpose = z.enum(["signup", "reset"]).parse(b.purpose);
  await throttle("send:" + email, 3, 900);
  if (purpose === "signup") {
    const mode = await tx((db) => db.one("select registration from platform"));
    check(mode?.registration !== "closed", "Регистрация приостановлена");
  }
  const code = String(randomInt(10000000, 100000000));
  const token = await codeHash(email, purpose, code);
  await tx((db) =>
    db.one(
      "insert into challenges values($1,$2,$3,now()+interval '10 minutes') on conflict(email,purpose) do update set digest=excluded.digest,expires=excluded.expires",
      email,
      purpose,
      token,
    ),
  );
  if (local)
    console.log("СВОИ. Код для " + email + " (" + purpose + "): " + code);
  else {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + required("RESEND_API_KEY"),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: required("MAIL_FROM"),
        to: [email],
        subject:
          "СВОИ. " +
          (purpose === "signup"
            ? "Подтверждение почты"
            : "Восстановление пароля"),
        text:
          "Ваш код: " + code + ". Действует 10 минут. Никому его не сообщайте.",
      }),
    });
    check(r.ok, "Не удалось отправить письмо", 503);
  }
  return { local };
}
async function issue(db: DB, uid: string) {
  const token = randomBytes(32).toString("hex");
  await db.one(
    "insert into sessions(token,uid,expires) values($1,$2,now()+interval '30 days')",
    digest(token),
    uid,
  );
  return token;
}
export async function authenticate(action: string, b: Row) {
  if (action === "demo") {
    check(demo);
    return tx(async (db) => {
      const a = await db.one(
        "select id from accounts where email='demo0@example.invalid' and demo and not exists(select from user_roles where uid=accounts.id and role<>'student')",
      );
      check(a, "Демоаккаунт недоступен");
      return issue(db, a.id);
    });
  }
  const email = emailSchema.parse(b.email),
    password = passwordSchema.parse(b.password);
  await throttle("attempt:" + email, 10, 600);
  if (action === "login") {
    const a = await tx((db) =>
      db.one("select * from accounts where email=$1 and not demo", email),
    );
    let valid = false;
    if (local) {
      const computed = await hash(password, a?.hash?.split(":")[0]);
      valid =
        !!a?.hash &&
        timingSafeEqual(Buffer.from(a.hash), Buffer.from(computed));
    } else {
      const supa = cloud();
      const { data, error } = await supa.auth.signInWithPassword({
        email,
        password,
      });
      valid =
        !error && a?.id === data.user?.id && !!data.user?.email_confirmed_at;
      if (data.session) await supa.auth.signOut({ scope: "local" });
    }
    check(a && valid, "Неверная почта или пароль", 401);
    return tx(async (db) => {
      check(
        await db.one(
          "select id from accounts where id=$1 and hash is not distinct from $2 for update",
          a.id,
          a.hash,
        ),
        "Войдите заново",
      );
      return issue(db, a.id);
    });
  }
  const purpose = z.enum(["signup", "reset"]).parse(action);
  const token = await codeHash(
    email,
    purpose,
    z
      .string()
      .regex(/^\d{8}$/)
      .parse(b.code),
  );
  let remote: string | undefined;
  try {
    return await tx(async (db) => {
      const ok = await db.one(
        "delete from challenges where email=$1 and purpose=$2 and digest=$3 and expires>now() returning email",
        email,
        purpose,
        token,
      );
      check(ok, "Неверный или просроченный код", 400);
      if (action === "reset") {
        const a = await db.one(
          "select id from accounts where email=$1 and not demo for update",
          email,
        );
        check(a, "Аккаунт не найден", 404);
        if (local)
          await db.one(
            "update accounts set hash=$2 where id=$1",
            a.id,
            await hash(password),
          );
        else
          check(
            !(await cloud().auth.admin.updateUserById(a.id, { password }))
              .error,
            "Не удалось обновить пароль",
            400,
          );
        await db.one("delete from sessions where uid=$1", a.id);
        return issue(db, a.id);
      }
      const p = info.parse(b);
      const mode = (await db.one(
        "select registration from platform for share",
      ))!.registration;
      check(mode !== "closed", "Регистрация приостановлена");
      if (mode === "invite")
        check(
          await db.one(
            "update invite_codes set used=now() where digest=$1 and expires>now() and used is null returning used",
            digest(z.string().trim().parse(b.invite)),
          ),
          "Приглашение недействительно",
          400,
        );
      check(
        !(await db.one(
          "select 1 from accounts where email=$1 union all select 1 from profiles where nick=$2",
          email,
          p.nick,
        )),
        "Почта или никнейм заняты",
        409,
      );
      let uid: string;
      if (local)
        uid = (await db.one(
          "insert into accounts(email,hash) values($1,$2) returning id",
          email,
          await hash(password),
        ))!.id;
      else {
        const { data, error } = await cloud().auth.admin.createUser({
          email,
          password,
          email_confirm: true,
        });
        check(
          !error && data.user,
          "Не удалось создать аккаунт. Проверьте адрес и пароль.",
          400,
        );
        uid = remote = data.user.id;
        await db.one(
          "insert into accounts(id,email) values($1,$2)",
          uid,
          email,
        );
      }
      await createProfile(db, uid, p.name, p.nick, p.cohort);
      return issue(db, uid);
    });
  } catch (e) {
    if (remote) await cloud().auth.admin.deleteUser(remote);
    throw e;
  }
}
export type Viewer = {
  uid: string;
  ticket: string;
  role: string;
  staff: boolean;
  admin: boolean;
  reveal: boolean;
  banned: boolean;
  mfa: boolean;
  setup: boolean;
  demo: boolean;
};
export async function viewer(db: DB, token: string): Promise<Viewer> {
  const ticket = digest(token);
  const v = await db.one(
    `select s.uid,r.role,a.demo,s.mfa,a.factor is null as setup,
 rights($1,'moderate') staff,rights($1,'manage') as admin,rights($1,'reveal') reveal,
 exists(select from active_sanctions where uid=s.uid and kind in ('ban','permanent')) banned
 from sessions s join user_roles r using(uid) join accounts a on a.id=s.uid
 where s.token=$1 and s.expires>now()`,
    ticket,
  );
  check(v, "Войдите в аккаунт", 401);
  return { ...v, ticket } as Viewer;
}
function factor(secret: string, label: string) {
  return new TOTP({
    issuer: "СВОИ.",
    label,
    secret: Secret.fromBase32(secret),
  });
}
export async function secondFactor(db: DB, v: Viewer, code?: string) {
  check(v.role !== "student" && !v.mfa && !v.banned);
  const key = (await store()).secret;
  const a = (await db.one(
    "select a.factor,a.last_step,p.nick,s.pending from accounts a join profiles p using(id) join sessions s on s.uid=a.id where s.token=$1 for update",
    v.ticket,
  ))!;
  if (!code) {
    check(!a.factor);
    const secret = new Secret({ size: 20 }).base32;
    const iv = randomBytes(12),
      cipher = createCipheriv("aes-256-gcm", key, iv);
    const data = Buffer.concat([
      iv,
      cipher.update(secret),
      cipher.final(),
      cipher.getAuthTag(),
    ]).toString("base64");
    await db.one(
      "update sessions set pending=$1 where token=$2",
      data,
      v.ticket,
    );
    return {
      secret,
      qr: await QRCode.toDataURL(factor(secret, a.nick).toString()),
    };
  }
  check(a.factor || a.pending, "Сначала подключите аутентификатор");
  const raw = Buffer.from(a.factor || a.pending, "base64"),
    dec = createDecipheriv("aes-256-gcm", key, raw.subarray(0, 12));
  dec.setAuthTag(raw.subarray(-16));
  const f = factor(
    Buffer.concat([dec.update(raw.subarray(12, -16)), dec.final()]).toString(),
    a.nick,
  );
  const now = Date.now(),
    delta = f.validate({ token: code, window: 1, timestamp: now }),
    step = Math.floor(now / 30000) + (delta ?? 0);
  check(
    delta !== null && step > Number(a.last_step),
    "Неверный или уже использованный код",
    400,
  );
  await db.one(
    "update accounts set factor=$1,last_step=$2 where id=$3",
    a.factor || a.pending,
    step,
    v.uid,
  );
  await db.one(
    "update sessions set mfa=true,pending=null,expires=least(expires,now()+interval '12 hours') where token=$1",
    v.ticket,
  );
  return { ok: true };
}
export async function invite(db: DB, uid: string | null) {
  const code = randomBytes(12).toString("base64url");
  await db.one(
    "insert into invite_codes(digest,label,issued_by,expires) values($1,$2,$3,now()+interval '7 days')",
    digest(code),
    "…" + code.slice(-4),
    uid,
  );
  return code;
}
