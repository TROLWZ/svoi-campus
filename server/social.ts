import { z } from "zod";
import type { DB, Row } from "./db";
import { type Viewer, id, info, check, Problem } from "./auth";
import { allowed, blocked, claim, notify, publish, unrestricted } from "./feed";
import { person, peopleFrom } from "./read";
import { reasons } from "../lib/options";
import { community } from "./community";

export async function social(
  db: DB,
  v: Viewer,
  action: string,
  b: Row,
): Promise<Row> {
  const u = v.uid;
  if (action === "publish") return publish(db, v, b);
  if (action === "editProfile") {
    const p = info
      .extend({
        bio: z.string().trim().max(500),
        avatar: id.nullable(),
        cover: id.nullable(),
        private: z.boolean(),
        hide_cohort: z.boolean(),
      })
      .parse(b);
    const old = (await db.one(
      "select avatar,cover from profiles where id=$1 for update",
      u,
    ))!;
    await db.one(
      "update profiles set name=$2,nick=$3,cohort=$4,bio=$5,avatar=$6,cover=$7 where id=$1",
      u,
      p.name,
      p.nick,
      p.cohort,
      p.bio,
      await claim(db, v, p.avatar, old.avatar),
      await claim(db, v, p.cover, old.cover),
    );
    await db.one(
      "update user_settings set private=$2,hide_cohort=$3 where uid=$1",
      u,
      p.private,
      p.hide_cohort,
    );
    return {};
  }
  if (action === "readAll") {
    await db.one("update notifications set seen=true where uid=$1", u);
    return {};
  }
  if (action === "history") {
    if (!b.term) await db.one("delete from search_history where uid=$1", u);
    else {
      await db.one(
        "insert into search_history(uid,term) values($1,$2) on conflict(uid,term) do update set created=now()",
        u,
        z.string().trim().min(1).max(100).parse(b.term),
      );
      await db.one(
        "delete from search_history where uid=$1 and term in (select term from search_history where uid=$1 order by created desc offset 10)",
        u,
      );
    }
    return {};
  }
  if (action.startsWith("group.")) return community(db, v, action.slice(6), b);
  const target = id.parse(b.id);
  if (action === "block") {
    check(target !== u);
    if (b.off === true)
      await db.one(
        "delete from user_blocks where uid=$1 and target=$2",
        u,
        target,
      );
    else {
      await db.one(
        "insert into user_blocks values($1,$2) on conflict do nothing",
        u,
        target,
      );
      await db.one(
        "delete from follows where (uid=$1 and target=$2) or (uid=$2 and target=$1)",
        u,
        target,
      );
    }
    return {};
  }
  if (action === "follow" || action === "connections") {
    check(
      await db.one(
        `select 1 from profiles a where a.id=$2 and not ${blocked("a.id")}`,
        u,
        target,
      ),
    );
    if (action === "connections") {
      const sub = b.tab === "subscriptions";
      return {
        list: await db.all(
          `select ${person} from ${peopleFrom} join follows f on f.${sub ? "target" : "uid"}=a.id where f.${sub ? "uid" : "target"}=$2 and not ${blocked("a.id")}`,
          u,
          target,
        ),
      };
    }
    check(target !== u);
    if (b.off === true)
      await db.one("delete from follows where uid=$1 and target=$2", u, target);
    else if (
      await db.one(
        "insert into follows values($1,$2) on conflict do nothing returning uid",
        u,
        target,
      )
    ) {
      await notify(
        db,
        target,
        (await db.one("select name from profiles where id=$1", u))!.name +
          " теперь читает ваши публикации",
        "profile/" + u,
      );
    }
    return {};
  }
  if (action === "report") {
    const kind = z.enum(["profile", "post", "group", "comment"]).parse(b.kind);
    if (kind === "post") await allowed(db, v, target);
    if (kind === "comment")
      await allowed(
        db,
        v,
        (await db.one("select pid from comments where id=$1", target))?.pid,
      );
    if (kind === "profile" || kind === "group")
      check(
        await db.one(
          "select 1 from " +
            (kind === "profile" ? "profiles" : "communities") +
            " where id=$1",
          target,
        ),
      );
    const reason =
      z.enum(reasons).parse(b.reason) +
      (b.text ? " • " + z.string().max(600).parse(b.text) : "");
    check(
      await db.one(
        "insert into reports(uid,kind,target,reason) values($1,$2,$3,$4) on conflict do nothing returning id",
        u,
        kind,
        target,
        reason,
      ),
      "Вы уже отправили жалобу",
      409,
    );
    return {};
  }
  if (action === "removeComment") {
    const c = await db.one("select * from comments where id=$1", target);
    check(c, "Комментарий удалён", 404);
    const p = await allowed(db, v, c.pid);
    check(c.uid === u || p.manages || v.staff);
    await db.one("delete from comments where id=$1", target);
    if (c.uid !== u) {
      await notify(db, c.uid, "Ваш комментарий удалён модератором");
      await db.one(
        "insert into moderation_logs(actor,target,action) values($1,$2,'Удаление комментария')",
        u,
        target,
      );
    }
    return {};
  }
  const p = await allowed(db, v, target);
  if (action === "removePost" || action === "approve" || action === "pin") {
    if (action === "removePost") {
      check(p.mine || p.manages || v.staff);
      if (!p.mine) {
        const owner = (await db.one(
          "select uid from post_owners where pid=$1",
          target,
        ))!;
        await notify(db, owner.uid, "Ваша публикация удалена модератором");
        await db.one(
          "insert into moderation_logs(actor,target,action) values($1,$2,'Удаление публикации')",
          u,
          target,
        );
      }
      await db.one("delete from posts where id=$1", target);
    } else {
      check(p.manages || (v.admin && p.gid));
      if (action === "pin")
        await db.one(
          "update posts set pinned=not pinned where id=$1 and not pending",
          target,
        );
      else await db.one("update posts set pending=false where id=$1", target);
    }
    return {};
  }
  check(!p.pending);
  if (action === "comments") {
    return {
      list: await db.all(
        `select c.id,c.body,c.created,c.parent,a.name,a.avatar,a.id author from comments c join profiles a on c.uid=a.id where c.pid=$2 and not ${blocked("a.id")} order by c.created`,
        u,
        target,
      ),
    };
  }
  if (action === "save" || action === "like" || action === "comment") {
    if (action === "save") {
      if (b.off === true)
        await db.one(
          "delete from bookmarks where uid=$1 and pid=$2",
          u,
          target,
        );
      else
        await db.one(
          "insert into bookmarks values($1,$2) on conflict do nothing",
          target,
          u,
        );
      return {};
    }
    const owner = (await db.one(
      "select uid from post_owners where pid=$1",
      target,
    ))!.uid;
    let message = "";
    if (action === "like") {
      if (b.off === true)
        await db.one("delete from likes where uid=$1 and pid=$2", u, target);
      else if (
        await db.one(
          "insert into likes values($1,$2) on conflict do nothing returning pid",
          target,
          u,
        )
      )
        message = "Ваша публикация кому-то понравилась";
    } else {
      check(p.comments_on !== false, "Комментарии отключены");
      await unrestricted(db, v, "comment");
      const body = z.string().trim().min(1).max(1500).parse(b.body);
      const parent = b.parent ? id.parse(b.parent) : null;
      if (parent) {
        const c = await db.one(
          `select uid from comments c where id=$2 and pid=$3 and not ${blocked("c.uid")}`,
          u,
          parent,
          target,
        );
        check(c, "Комментарий недоступен", 404);
        if (c.uid !== u)
          await notify(
            db,
            c.uid,
            "Новый ответ на ваш комментарий",
            "post/" + target,
          );
      }
      await db.one(
        "insert into comments(pid,uid,body,parent) values($1,$2,$3,$4)",
        target,
        u,
        body,
        parent,
      );
      message = "Новый комментарий к вашей публикации";
    }
    if (owner !== u && message)
      await notify(db, owner, message, "post/" + target);
    return {};
  }
  throw new Problem("Неизвестная операция", 400);
}
