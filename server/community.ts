import { z } from "zod";
import type { DB, Row } from "./db";
import { id, check, type Viewer } from "./auth";
import { claim, notify } from "./feed";

const fields = z.object({
  name: z.string().trim().min(2).max(60),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9_]{3,32}$/),
  description: z.string().trim().max(800),
  rules: z.string().trim().max(2000),
  closed: z.boolean(),
  staff_only: z.boolean(),
  anon: z.boolean(),
  comments_on: z.boolean(),
  approval: z.boolean(),
  avatar: id.nullable(),
  cover: id.nullable(),
});
export async function community(
  db: DB,
  v: Viewer,
  action: string,
  b: Row,
): Promise<Row> {
  const u = v.uid;
  const g = b.id
    ? await db.one(
        "select g.*,(select role from community_members where gid=g.id and uid=$2) role from communities g where g.id=$1 for update",
        id.parse(b.id),
        u,
      )
    : null;
  if (action === "edit") {
    check(!b.id || (g && (v.admin || ["owner", "admin"].includes(g.role))));
    const p = fields.parse(b);
    const args = [
      p.name,
      p.slug,
      p.description,
      p.rules,
      p.closed,
      p.staff_only,
      p.anon,
      p.comments_on,
      p.approval,
      await claim(db, v, p.avatar, g?.avatar),
      await claim(db, v, p.cover, g?.cover),
    ];
    if (!g) {
      const group = await db.one(
        "insert into communities(name,slug,description,rules,closed,staff_only,anon,comments_on,approval,avatar,cover) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) returning id",
        ...args,
      );
      await db.one(
        "insert into community_members values($1,$2,'owner')",
        group!.id,
        u,
      );
    } else {
      await db.one(
        "update communities set name=$1,slug=$2,description=$3,rules=$4,closed=$5,staff_only=$6,anon=$7,comments_on=$8,approval=$9,avatar=$10,cover=$11 where id=$12",
        ...args,
        g.id,
      );
      if (g.closed && !p.closed) {
        await db.one(
          "insert into community_members(gid,uid) select gid,uid from community_join_requests where gid=$1 on conflict do nothing",
          g.id,
        );
        await db.one("delete from community_join_requests where gid=$1", g.id);
      }
    }
    return { slug: p.slug };
  }
  check(g, "Сообщество не найдено", 404);
  if (action === "join") {
    check(g.role !== "owner", "Владелец не может выйти из сообщества");
    if (b.off === true) {
      await db.one(
        "delete from community_join_requests where gid=$1 and uid=$2",
        g.id,
        u,
      );
      await db.one(
        "delete from community_members where gid=$1 and uid=$2",
        g.id,
        u,
      );
    } else if (!g.role) {
      await db.one(
        "insert into " +
          (g.closed ? "community_join_requests" : "community_members") +
          "(gid,uid) values($1,$2) on conflict do nothing",
        g.id,
        u,
      );
    }
    return {};
  }
  if (action === "delete") {
    check(g.role === "owner" || v.admin);
    await db.one("delete from communities where id=$1", g.id);
    await db.one(
      "insert into moderation_logs(actor,target,action) values($1,$2,'Удаление сообщества')",
      u,
      g.id,
    );
    return {};
  }
  const target = id.parse(b.target);
  check(g.role && g.role !== "member");
  if (action === "decide") {
    check(
      await db.one(
        "delete from community_join_requests where gid=$1 and uid=$2 returning uid",
        g.id,
        target,
      ),
    );
    if (b.accept === true)
      await db.one(
        "insert into community_members(gid,uid) values($1,$2)",
        g.id,
        target,
      );
    await notify(
      db,
      target,
      "Заявка в «" +
        g.name +
        "» " +
        (b.accept === true ? "одобрена" : "отклонена"),
      "group/" + g.slug,
    );
  } else {
    const m = await db.one(
      "select role from community_members where gid=$1 and uid=$2",
      g.id,
      target,
    );
    check(
      m &&
        m.role !== "owner" &&
        target !== u &&
        (g.role === "owner" ||
          (g.role === "admin" && m.role !== "admin") ||
          (m.role === "member" && action === "kick")),
    );
    if (action === "kick")
      await db.one(
        "delete from community_members where gid=$1 and uid=$2",
        g.id,
        target,
      );
    else {
      const role = z.enum(["admin", "moderator", "member"]).parse(b.role);
      check(g.role === "owner" || (g.role === "admin" && role !== "admin"));
      await db.one(
        "update community_members set role=$3 where gid=$1 and uid=$2",
        g.id,
        target,
        role,
      );
    }
  }
  return {};
}
