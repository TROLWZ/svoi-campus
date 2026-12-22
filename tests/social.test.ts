import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { digest } from "../server/auth";
import { createProfile } from "../server/seed";
import { tx, close, type Row } from "../server/db";
import { dispatch } from "../server/router";
process.env.SVOI_TEST = "1";
const api = async (t: string, action: string, b: Row = {}) =>
  (await dispatch(t, action, b)) as Row;
const student = (action: string, b: Row = {}) => api("a", action, b);
const other = (action: string, b: Row = {}) => api("b", action, b);
const mod = (action: string, b: Row = {}) => api("m", action, b);
const admin = (action: string, b: Row = {}) => api("z", action, b);
const group = {
  name: "Читатели",
  slug: "books",
  description: "Клуб",
  rules: "Дружба",
  avatar: null,
  cover: null,
  closed: true,
  anon: true,
  comments_on: true,
  staff_only: false,
  approval: true,
};
test("Разные сессии, группы, анонимность, права и модерация", async (t) => {
  assert.ok(!process.env.DATABASE_URL);
  try {
    const [a, b, m] = await tx(async (db) => {
      const ids = [];
      for (const key of ["a", "b", "m", "z"]) {
        const { id } = (await db.one(
          "insert into accounts(email) values($1) returning id",
          key + "@example.com",
        ))!;
        await createProfile(db, id, "Студент " + key, "user_" + key, "Группа");
        const role =
          key === "m" ? "moderator" : key === "z" ? "admin" : "student";
        await db.one("update user_roles set role=$1 where uid=$2", role, id);
        await db.one(
          "insert into sessions(token,uid,expires,mfa) values($1,$2,now()+interval '1 day',$3)",
          digest(key),
          id,
          role !== "student",
        );
        ids.push(id);
      }
      return ids;
    });
    await t.test(
      "Учебные группы, приватность, смена группы и доступ к фотографиям",
      async () => {
        const move = async (
          key: string,
          cohort: string,
          hide_cohort = false,
        ) => {
          const { me } = await api(key, "overview");
          await api(key, "editProfile", { ...me, cohort, hide_cohort });
        };
        await move("a", "ис 23");
        await move("b", "ИС-23");
        const route = "cohort/" + encodeURIComponent("ИС-23");
        const catalog = (await student("page", { route: "groups" })).cohorts;
        assert.deepEqual(catalog[0], {
          code: "ИС-23",
          students: 2,
          mine: true,
        });
        assert.equal(
          (await student("page", { route: "search/ис23/groups" })).cohorts
            .length,
          1,
        );
        assert.equal((await student("overview")).classmates[0].id, b);
        const { mid } = (await dispatch(
          "a",
          "upload",
          {},
          await readFile("demo/faces1.webp"),
        )) as Row;
        const post = {
          body: "Для учебной группы",
          anon: true,
          images: [mid],
          study_group: "ИС-23",
        };
        const { pid } = await student("publish", post);
        const wall = (await other("page", { route })).posts;
        assert.equal(wall[0].author, null);
        assert.equal(wall[0].id, pid);
        assert.ok(!JSON.stringify(wall).includes(a));
        await move("a", "ИС–23", true);
        assert.equal((await other("page", { route })).students.length, 1);
        assert.equal((await other("overview")).classmates.length, 0);
        assert.equal(
          (await other("page", { route: "groups" })).cohorts[0].students,
          1,
        );
        await move("a", "ИС-23");
        await move("b", "ПР-22");
        assert.equal((await other("page", { route })).posts, undefined);
        await assert.rejects(other("publish", { ...post, images: [] }));
        await assert.rejects(other("page", { route: "post/" + pid }));
        await assert.rejects(other("media", { id: mid }));
        await assert.rejects(other("comment", { id: pid, body: "Проверка" }));
        assert.equal(
          (await other("page", { route: "search/учебной/posts" })).posts.length,
          0,
        );
        assert.equal((await other("page", { route: "feed" })).posts.length, 0);
        await student("removePost", { id: pid });
      },
    );
    const { pid } = await student("publish", {
      body: "Запись",
      anon: false,
      images: [],
    });
    await t.test(
      "Подписки, реакции, ответы, закладки и редактирование",
      async () => {
        await other("follow", { id: a });
        assert.equal(
          (await other("page", { route: "subscriptions" })).posts[0].id,
          pid,
        );
        await other("save", { id: pid });
        await other("like", { id: pid });
        assert.equal(
          (await other("page", { route: "saved" })).posts[0].likes,
          1,
        );
        await other("comment", { id: pid, body: "Привет" });
        const c = (await student("comments", { id: pid })).list[0];
        await student("comment", { id: pid, body: "Ответ", parent: c.id });
        assert.equal(
          (await other("comments", { id: pid })).list[1].parent,
          c.id,
        );
        await student("publish", {
          pid,
          body: "Правка",
          anon: false,
          images: [],
        });
        await assert.rejects(
          other("publish", { pid, body: "Чужое", anon: false, images: [] }),
        );
        await other("like", { id: pid, off: true });
        assert.equal(
          (await other("page", { route: "post/" + pid })).posts[0].likes,
          0,
        );
      },
    );
    const file = await readFile("demo/faces0.webp");
    const { mid } = (await dispatch("a", "upload", {}, file)) as Row;
    await assert.rejects(dispatch("a", "upload", {}, Buffer.from("<html>")));
    await assert.rejects(
      other("publish", { images: [mid], anon: false, body: "Чужое фото" }),
    );
    const secret = await student("publish", {
      body: "Секретик",
      images: [mid],
      anon: true,
    });
    await t.test(
      "Автор отсутствует в API поста, поиска, подписок, профиля, фото и уведомлений",
      async () => {
        for (const route of ["post/" + secret.pid, "search/Секретик/posts"]) {
          const page = await other("page", { route });
          const p = page.posts[0];
          assert.equal(p.author, null);
          assert.ok(!JSON.stringify(p).includes(a));
          assert.ok(!JSON.stringify(p).includes("user_a"));
        }
        for (const route of ["subscriptions", "profile/" + a, "photos/" + a])
          assert.ok(
            !(await other("page", { route })).posts.some(
              (p: Row) => p.id === secret.pid,
            ),
          );
        assert.equal(
          (await student("page", { route: "anon" })).posts[0].id,
          secret.pid,
        );
        await other("comment", { id: secret.pid, body: "Вопрос" });
        assert.ok(
          !JSON.stringify(
            (await other("page", { route: "notifications" })).notifications,
          ).includes(secret.pid),
        );
        assert.equal(
          (await tx((db) =>
            db.one("select uploader from media where id=$1", mid),
          ))!.uploader,
          null,
        );
        await other("block", { id: a });
        assert.ok(
          (await other("page", { route: "post/" + secret.pid })).posts.length,
        );
        await other("block", { id: a, off: true });
      },
    );
    await t.test(
      "Заявки и премодерация в закрытой группе, доступ к медиа",
      async () => {
        await other("group.edit", group);
        const g = (await other("page", { route: "group/books" })).group;
        await student("group.join", { id: g.id });
        assert.equal(
          (await other("page", { route: "group/books" })).requests[0].id,
          a,
        );
        const { mid } = (await dispatch("a", "upload", {}, file)) as Row;
        const b = { gid: g.id, images: [mid], body: "Книга", anon: true };
        await assert.rejects(student("publish", b));
        await other("group.decide", { id: g.id, target: a, accept: true });
        const { pid, pending } = await student("publish", b);
        assert.ok(pending);
        await assert.rejects(
          other("admin.reveal", { id: pid, reason: "Заявка" }),
        );
        await other("approve", { id: pid });
        await other("pin", { id: pid });
        assert.ok(
          (await student("page", { route: "group/books" })).posts[0].pinned,
        );
        await student("group.join", { id: g.id, off: true });
        const third = await tx(async (db) => {
          const { id } = (await db.one(
            "insert into accounts(email) values('more@example.com') returning id",
          ))!;
          await createProfile(db, id, "Участник В", "more", "ИС");
          await db.one(
            "insert into sessions(token,uid,expires) values($1,$2,now()+interval '1 day')",
            digest("c"),
            id,
          );
          return "c";
        });
        await assert.rejects(api(third, "page", { route: "post/" + pid }));
        await assert.rejects(api(third, "media", { id: mid }));
      },
    );
    await t.test(
      "Установление автора требует системного разрешения и причины",
      async () => {
        const args = { id: secret.pid, reason: "Разбор жалобы" };
        await assert.rejects(student("admin.role", { id: a, role: "admin" }));
        await assert.rejects(other("admin.reveal", args));
        await assert.rejects(mod("admin.reveal", args));
        await assert.rejects(mod("admin.list", { tab: "log" }));
        await assert.rejects(
          tx((db) =>
            db.one(
              "select reveal_author($1,$2,'test')",
              digest("b"),
              secret.pid,
            ),
          ),
        );
        await tx((db) =>
          db.one("update user_roles set reveal=true where uid=$1", m),
        );
        await assert.rejects(
          mod("admin.reveal", { id: secret.pid, reason: "" }),
        );
        assert.equal((await mod("admin.reveal", args)).user.id, a);
        assert.equal(
          (await admin("admin.list", { tab: "log" })).items.filter(
            (r: Row) => r.target === secret.pid && r.actor === m,
          ).length,
          1,
        );
      },
    );
    await t.test(
      "Жалоба, защита от дублей, предупреждение и рассмотрение апелляции",
      async () => {
        const report = { kind: "post", id: pid, reason: "Спам" };
        await other("report", report);
        await assert.rejects(other("report", report));
        const r = (await mod("admin.list", { tab: "reports" })).items[0];
        assert.equal(r.uid, undefined);
        await mod("admin.report", { id: r.id, status: "Решена" });
        await mod("admin.sanction", {
          id: a,
          pid: secret.pid,
          kind: "warning",
          reason: "Нарушение правил",
        });
        const s = (await student("status")).items[0];
        await tx((db) =>
          db.one("update user_roles set reveal=false where uid=$1", m),
        );
        assert.ok(
          !JSON.stringify(
            await mod("admin.list", { tab: "warnings" }),
          ).includes(secret.pid),
        );
        assert.ok(
          !JSON.stringify(await mod("admin.inspect", { id: a })).includes(
            secret.pid,
          ),
        );
        await student("appeal", { id: s.id, body: "Проверьте ещё раз" });
        await admin("admin.resolve", {
          id: s.id,
          reason: "Мера отменена",
          accept: true,
        });
        assert.ok((await student("status")).items[0].revoked);
      },
    );
    await t.test(
      "Временная блокировка, отказ API, истечение, бессрочная блокировка",
      async () => {
        const ban = { id: a, kind: "ban", reason: "Проверка", hours: 1 };
        await mod("admin.sanction", ban);
        for (const op of ["like", "comment", "page", "follow", "publish"])
          await assert.rejects(
            student(op, {
              id: pid,
              route: "feed",
              body: "Пост",
              anon: false,
              images: [],
            }),
            /заблокирован/,
          );
        await assert.rejects(student("media", { id: mid }), /заблокирован/);
        await tx((db) =>
          db.one(
            "update sanctions set created=now()-interval '2 hours',ends=now()-interval '1 hour' where kind='ban'",
          ),
        );
        await student("page", { route: "feed" });
        ban.kind = "permanent";
        await assert.rejects(mod("admin.sanction", ban));
        await admin("admin.sanction", ban);
        assert.ok((await student("overview")).banned);
      },
    );
    await t.test("Разделы панели и отзыв прав", async () => {
      for (const tab of [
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
        await admin("admin.list", { tab });
      await admin("admin.role", { id: m, role: "student" });
      await assert.rejects(mod("admin.list", { tab: "users" }));
    });
    await t.test("Удаление аккаунта и его анонимных записей", async () => {
      await student("deleteAccount", { confirm: "УДАЛИТЬ" });
      await assert.rejects(student("overview"));
      await assert.rejects(other("page", { route: "post/" + secret.pid }));
      await assert.rejects(other("media", { id: mid }));
    });
  } finally {
    await close();
  }
});
