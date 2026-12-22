import type { DB } from "./db";
import { type Viewer, check, id } from "./auth";
import { blocked, inGroup, posts } from "./feed";
import { z } from "zod";
import { cohortCode } from "../lib/cohort";
export const person = `a.id,a.nick,a.name,a.avatar,a.cover,a.bio,s.private,s.hide_cohort,case when not s.hide_cohort or a.id=$1 then a.cohort end cohort,exists(select from follows where uid=$1 and target=a.id) following`;
export const peopleFrom = `profiles a join user_settings s on s.uid=a.id`;
const listed = `(a.id=$1 or not s.hide_cohort) and not ${blocked("a.id")}`;

async function directory(db: DB, uid: string) {
  return db.all(
    `select a.cohort code, count(*)::int students, bool_or(a.id=$1) mine
    from ${peopleFrom} where ${listed}
    group by a.cohort order by mine desc, a.cohort`,
    uid,
  );
}
export const groups = `select g.*,(select count(*)::int from community_members where gid=g.id) members,(select role from community_members where gid=g.id and uid=$1) role,exists(select from community_join_requests where uid=$1 and gid=g.id) requested from communities g`;

export async function overview(db: DB, v: Viewer) {
  const me = (await db.one(
    `select ${person} from ${peopleFrom} where a.id=$1`,
    v.uid,
  ))!;
  const settings = await db.one("select * from platform");
  const unread = (await db.one(
    "select count(*)::int n from notifications where uid=$1 and not seen",
    v.uid,
  ))!.n;
  const base = {
    me,
    settings,
    unread,
    banned: v.banned,
    role: v.role,
    staff: v.staff,
    admin: v.admin,
    reveal: v.reveal,
    setup: v.setup,
    demo: v.demo,
  };
  if (v.banned || (v.role !== "student" && !v.mfa)) return base;
  return {
    ...base,
    mine: await db.all(
      groups + " where " + inGroup + " order by g.name",
      v.uid,
    ),
    suggested: await db.all(
      groups +
        " where not " +
        inGroup +
        " order by members desc,g.name limit 4",
      v.uid,
    ),
    cohorts: await directory(db, v.uid),
    classmates: await db.all(
      `select ${person} from ${peopleFrom} where ${listed} and a.id<>$1 and a.cohort=$2 order by a.name limit 3`,
      v.uid,
      me.cohort,
    ),
  };
}
export async function page(db: DB, v: Viewer, route: string, offset: number) {
  const [kind, key = "", tab = ""] = route.split("/");
  check(
    [
      "feed",
      "subscriptions",
      "saved",
      "anon",
      "post",
      "profile",
      "photos",
      "group",
      "cohort",
      "groups",
      "search",
      "notifications",
      "settings",
      "status",
      "admin",
    ].includes(kind),
    "Страница не найдена",
    404,
  );
  const out: Record<string, any> = {};
  if (kind === "cohort") {
    const code = cohortCode(
      z.string().min(1).max(30).parse(decodeURIComponent(key)),
    );
    const students = await db.all(
      `select ${person} from ${peopleFrom} where ${listed} and a.cohort=$2 order by a.id=$1 desc,a.name`,
      v.uid,
      code,
    );
    check(students.length, "Учебная группа недоступна", 404);
    const own = students.some((p) => p.id === v.uid);
    return {
      code,
      students,
      own,
      ...(own ? await posts(db, v, kind, code, offset) : {}),
    };
  }
  if (kind === "profile" || kind === "photos") {
    const p = await db.one(
      `select ${person},(select count(*)::int from follows where target=a.id) followers,(select count(*)::int from follows where uid=a.id) subscriptions from ${peopleFrom} where a.id=$2 and (not ${blocked("a.id")} or $3)`,
      v.uid,
      id.parse(key),
      v.staff,
    );
    check(p, "Профиль удалён или недоступен", 404);
    out.profile = p;
  }
  if (kind === "group") {
    const g = await db.one(groups + " where g.slug=$2", v.uid, key);
    check(g, "Сообщество недоступно", 404);
    out.group = g;
    out.members = await db.all(
      `select a.id,a.name,a.avatar,m.role from community_members m join profiles a on a.id=m.uid where m.gid=$1 and ($2 or m.role<>'member') order by m.role='owner' desc,m.role`,
      g.id,
      !!g.role || v.admin,
    );
    if (g.role && g.role !== "member")
      out.requests = await db.all(
        "select a.id,a.name,a.avatar from community_join_requests r join profiles a on a.id=r.uid where r.gid=$1",
        g.id,
      );
  }
  if (kind === "groups" && key === "communities")
    out.groups = await db.all(groups + " order by members desc,g.name", v.uid);
  else if (kind === "groups") out.cohorts = await directory(db, v.uid);
  if (kind === "search") {
    const q = z.string().max(100).parse(decodeURIComponent(key));
    out.cohorts = (await directory(db, v.uid)).filter((c) =>
      c.code.includes(cohortCode(q)),
    );
    out.history = await db.all(
      "select term from search_history where uid=$1 order by created desc limit 10",
      v.uid,
    );
    out.people = await db.all(
      `select ${person} from ${peopleFrom} where a.id<>$1 and not ${blocked("a.id")} and strpos(lower(a.name||' @'||a.nick),lower($2))>0 order by a.name limit 100`,
      v.uid,
      q,
    );
    out.groups = await db.all(
      groups +
        " where strpos(lower(g.name||' @'||g.slug),lower($2))>0 order by members desc limit 100",
      v.uid,
      q,
    );
    if (!q || tab === "people" || tab === "groups" || tab === "communities")
      return out;
  }
  if (kind === "notifications")
    out.notifications = await db.all(
      "select id,message,link,created,seen from notifications where uid=$1 order by created desc limit 150",
      v.uid,
    );
  if (kind === "settings")
    out.blocks = await db.all(
      "select a.name,a.id from profiles a join user_blocks b on b.target=a.id where b.uid=$1",
      v.uid,
    );
  if (
    [
      "profile",
      "photos",
      "group",
      "search",
      "post",
      "feed",
      "anon",
      "subscriptions",
      "saved",
    ].includes(kind)
  ) {
    Object.assign(
      out,
      await posts(
        db,
        v,
        kind,
        out.group?.id ?? decodeURIComponent(key),
        offset,
      ),
    );
    if (kind === "post")
      check(out.posts.length, "Публикация удалена или недоступна", 404);
  }
  return out;
}
