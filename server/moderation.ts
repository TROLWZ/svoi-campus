import type { DB, Row } from "./db";
import { check, id, invite, type Viewer } from "./auth";
import { notify } from "./feed";
import { z } from "zod";
import { punishments } from "../lib/options";
const reason = z.string().trim().min(3).max(700);
const history = `select s.id,s.kind,s.reason,s.created,s.ends,s.revoked,s.uid,p.name,p.avatar,m.name moderator,s.cid,
 a.id appeal,a.result,a.accepted,a.body from sanctions s join profiles p on p.id=s.uid left join profiles m on m.id=s.actor left join appeals a on a.sid=s.id`;
export async function accountStatus(db: DB, v: Viewer, action: string, b: Row) {
  if (action === "appeal") {
    const sid = id.parse(b.id);
    check(
      await db.one(
        "select 1 from sanctions where id=$1 and uid=$2 and revoked is null",
        sid,
        v.uid,
      ),
    );
    await db.one(
      "insert into appeals(sid,body) values($1,$2)",
      sid,
      reason.parse(b.body),
    );
    return {};
  }
  return {
    items: await db.all(
      `select s.id,s.kind,s.reason,s.created,s.ends,s.revoked,a.result,a.accepted,a.body from sanctions s left join appeals a on a.sid=s.id where s.uid=$1 order by s.created desc`,
      v.uid,
    ),
  };
}
async function inspect(db: DB, target: string) {
  const user = await db.one(
    "select p.id,p.name,p.nick,p.cohort,p.avatar,r.role,r.reveal from profiles p join user_roles r on r.uid=p.id where p.id=$1",
    target,
  );
  check(user, "Аккаунт удалён", 404);
  return {
    user,
    items: await db.all(
      history + " where s.uid=$1 order by s.created desc",
      target,
    ),
  };
}
export async function moderation(
  db: DB,
  v: Viewer,
  action: string,
  b: Row,
): Promise<Row> {
  check(v.staff);
  async function log(text: string, target?: string, detail?: string) {
    await db.one(
      "insert into moderation_logs(actor,action,target,detail) values($1,$2,$3,$4)",
      v.uid,
      text,
      target ?? null,
      detail ?? null,
    );
  }
  if (action === "list") {
    const table = z
      .enum([
        "overview",
        "users",
        "posts",
        "comments",
        "groups",
        "reports",
        "warnings",
        "bans",
        "appeals",
        "invites",
        "log",
        "settings",
      ])
      .parse(b.tab);
    if (["appeals", "invites", "log", "settings"].includes(table))
      check(v.admin);
    const q = z
      .string()
      .trim()
      .max(100)
      .parse(b.q || "");
    const offset = z
      .number()
      .int()
      .min(0)
      .max(1000000)
      .parse(b.offset || 0);
    const queries = {
      overview:
        "select (select count(*) from profiles) users,(select count(*) from posts) posts,(select count(*) from reports where status in ('Новая','На рассмотрении')) reports,(select count(*) from communities) groups",
      users:
        "select p.id,p.name,p.nick,p.cohort,p.avatar,r.role,r.reveal from profiles p join user_roles r on r.uid=p.id order by p.name,p.id",
      posts:
        "select p.id,p.body,p.created,a.name,p.pending,p.byline author from posts p left join profiles a on a.id=p.byline order by p.created desc",
      comments:
        "select c.id,c.body,c.created,c.pid,c.uid author,p.name from comments c join profiles p on p.id=c.uid order by c.created desc",
      groups:
        "select id,name,slug,avatar from communities order by created desc",
      reports: `select r.id,r.status,r.kind,r.target,r.reason,r.created,c.pid,g.slug from reports r left join comments c on c.id=r.target and r.kind='comment' left join communities g on g.id=r.target and r.kind='group' order by r.created desc`,
      warnings:
        history +
        " where s.kind in ('warning','verbal') order by s.created desc",
      bans:
        history +
        " where s.kind not in ('warning','verbal') order by s.created desc",
      appeals: history + " where a.id is not null order by a.created desc",
      invites:
        "select label,used,created,expires from invite_codes order by created desc",
      log: `select l.*,a.name from (select actor,action,target,detail,created from moderation_logs union all select actor,'Установлен автор',pid,reason,created from anonymous_access_logs) l left join profiles a on a.id=l.actor order by l.created desc`,
      settings: "select * from platform",
    };
    const items = await db.all(
      `select * from (${queries[table]}) t where strpos(lower(row_to_json(t)::text),lower($1))>0 limit 31 offset ${offset}`,
      q,
    );
    return { items: items.slice(0, 30), more: items.length > 30 };
  }
  if (action === "invite") {
    check(v.admin);
    await log("Выпуск приглашения");
    return { code: await invite(db, v.uid) };
  }
  if (action === "settings") {
    check(v.admin);
    const mode = z.enum(["open", "closed", "invite"]).parse(b.registration);
    await db.one(
      "update platform set registration=$1,allow_anon=$2",
      mode,
      z.boolean().parse(b.allow_anon),
    );
    await log(
      "Настройки платформы",
      undefined,
      mode + ", анонимность: " + b.allow_anon,
    );
    return {};
  }
  const target = id.parse(b.id);
  if (action === "reveal") {
    check(v.reveal);
    const row = await db.one(
      "select reveal_author($1,$2,$3) uid",
      v.ticket,
      target,
      reason.parse(b.reason),
    );
    return inspect(db, row!.uid);
  }
  if (action === "inspect") return inspect(db, target);
  if (action === "role") {
    check(v.admin && v.uid !== target);
    const role = z.enum(["student", "moderator"]).parse(b.role),
      reveal = role === "moderator" && b.reveal === true;
    check(
      await db.one(
        "update user_roles set role=$2,reveal=$3 where uid=$1 and role<>'admin' and not exists(select from accounts where id=$1 and demo) returning uid",
        target,
        role,
        reveal,
      ),
      "Демоаккаунты и администраторы защищены",
    );
    await db.one("delete from sessions where uid=$1", target);
    await log("Изменение прав", target, role + (reveal ? " + раскрытие" : ""));
    return {};
  }
  if (action === "report") {
    const status = z
      .enum(["На рассмотрении", "Решена", "Отклонена"])
      .parse(b.status);
    const r = await db.one(
      "update reports set status=$2 where id=$1 and status in ('Новая','На рассмотрении') returning uid",
      target,
      status,
    );
    check(r, "Жалоба уже закрыта", 409);
    if (r.uid) await notify(db, r.uid, "Ваша жалоба • " + status);
    await log("Жалоба", target, status);
    return {};
  }
  if (action === "sanction") {
    const type = z
      .enum(Object.keys(punishments) as (keyof typeof punishments)[])
      .parse(b.kind);
    const why = reason.parse(b.reason);
    const r = await db.one(
      "select role from user_roles where uid=$1 for update",
      target,
    );
    check(
      target !== v.uid &&
        r &&
        r.role !== "admin" &&
        (v.admin || (r.role === "student" && type !== "permanent")),
    );
    const hours = ["permanent", "warning", "verbal"].includes(type)
      ? null
      : z.number().positive().max(8760).parse(b.hours);
    const pid = b.pid ? id.parse(b.pid) : null,
      cid = b.cid ? id.parse(b.cid) : null;
    if (pid) {
      // Never use a guessed account as a test of anonymous authorship.
      check(
        await db.one(
          `select 1 from posts p where p.id=$1 and (p.byline=$2 or
 (p.byline is null and rights($3,'reveal') and exists(select from anonymous_access_logs where pid=p.id and actor=$4)
 and exists(select from post_owners where pid=p.id and uid=$2)))`,
          pid,
          target,
          v.ticket,
          v.uid,
        ),
      );
    }
    if (cid)
      check(
        await db.one(
          "select 1 from comments where id=$1 and uid=$2",
          cid,
          target,
        ),
      );
    const s = (await db.one(
      "insert into sanctions(uid,actor,kind,reason,pid,cid,ends) values($1,$2,$3,$4,$5,$6,now()+$7::float*interval '1 hour') returning id,ends",
      target,
      v.uid,
      type,
      why,
      pid,
      cid,
      hours,
    ))!;
    await notify(
      db,
      target,
      punishments[type] + (hours ? " на " + hours + " ч" : "") + " • " + why,
      "status",
    );
    await log(punishments[type], s.id, why);
    return {};
  }
  check(action === "revoke" || (action === "resolve" && v.admin));
  const s = await db.one(
    "select s.*,r.role from sanctions s join user_roles r on r.uid=s.uid where s.id=$1 for update",
    target,
  );
  check(
    s &&
      (v.admin ||
        (s.kind !== "permanent" && s.role === "student" && s.uid !== v.uid)),
  );
  const why = reason.parse(b.reason);
  if (action === "resolve") {
    const accept = z.boolean().parse(b.accept);
    check(
      await db.one(
        "update appeals set result=$2,accepted=$3 where sid=$1 and result is null returning id",
        target,
        why,
        accept,
      ),
    );
    await notify(
      db,
      s.uid,
      "Апелляция " + (accept ? "принята" : "отклонена") + " • " + why,
      "status",
    );
    await log(
      accept ? "Апелляция принята" : "Апелляция отклонена",
      target,
      why,
    );
  }
  if (action === "revoke" || b.accept === true) {
    await db.one(
      "update sanctions set revoked=now() where id=$1 and revoked is null",
      target,
    );
    await log("Отмена меры", target, why);
    await notify(db, s.uid, "Мера отменена • " + why, "status");
  }
  return {};
}
