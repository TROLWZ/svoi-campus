import env from "@next/env";
import check from "node:assert/strict";
import { existsSync } from "node:fs";
env.loadEnvConfig(process.cwd(), true);
const { tx, migrate, local, cloud, close } = await import("../server/db");
const { invite } = await import("../server/auth");
const { bucket } = await import("../server/feed");

const [action, email] = process.argv.slice(2);
if (local && existsSync(".next/dev/lock"))
  throw Error(
    "Остановите локальный Next.js перед запуском CLI, чтобы к PGlite обращался только один процесс.",
  );
try {
  await tx(async (db) => {
    if (action === "migrate") {
      await migrate(db);
      if (!local) {
        const storage = cloud().storage;
        const { data, error } = await storage.getBucket(bucket);
        if (
          error &&
          String(error.status) !== "404" &&
          !error.message.includes("not found")
        )
          throw error;
        if (data) check(!data.public, "Бакет должен быть закрытым");
        else {
          const r = await storage.createBucket(bucket, {
            public: false,
            fileSizeLimit: 10485760,
            allowedMimeTypes: ["image/webp"],
          });
          if (r.error) throw r.error;
        }
      }
      console.log(
        "База готова • " + (local ? "локальный PostgreSQL" : "Supabase"),
      );
    } else if (action === "admin") {
      check(email, "Укажите почту подтверждённого аккаунта");
      const user = await db.one(
        "select id from accounts where email=$1 and not demo for update",
        email.trim().toLowerCase(),
      );
      check(user, "Зарегистрированный подтверждённый аккаунт не найден");
      await db.one("lock table user_roles in exclusive mode");
      check(
        !(await db.one("select 1 from user_roles where role='admin'")),
        "Первый администратор уже создан",
      );
      await db.one(
        "update user_roles set role='admin',reveal=false where uid=$1",
        user.id,
      );
      await db.one("delete from sessions where uid=$1", user.id);
      await db.one(
        "insert into moderation_logs(action,target) values('Первый администратор назначен через CLI',$1)",
        user.id,
      );
      console.log("Войдите заново и подключите второй фактор.");
    } else if (action === "invite") {
      console.log(
        "Одноразовое приглашение на 7 дней • " + (await invite(db, null)),
      );
    } else if (action === "cleanup") {
      await db.exec(`
 delete from limits where expires<now();
 delete from sessions where expires<now();
 delete from challenges where expires<now();
 delete from invite_codes where expires<now()-interval '30 days';
 delete from notifications where created<now()-interval '90 days';
 delete from search_history where created<now()-interval '30 days';
 delete from reports where created<now()-interval '365 days' and status in ('Решена','Отклонена');
 delete from anonymous_access_logs where created<now()-interval '365 days';
 delete from moderation_logs where created<now()-interval '365 days';`);
      const files =
        await db.all(`select id from media m where (claimed or created<now()-interval '1 day')
 and not exists(select from post_images where mid=m.id)
 and not exists(select from profiles where avatar=m.id or cover=m.id)
 and not exists(select from communities where avatar=m.id or cover=m.id)
 limit 500 for update skip locked`);
      if (files.length && !local) {
        const r = await cloud()
          .storage.from(bucket)
          .remove(files.map((f) => f.id + ".webp"));
        if (r.error) throw r.error;
      }
      for (const f of files)
        await db.one("delete from media where id=$1", f.id);
      console.log("Очистка завершена. Удалено файлов • " + files.length);
    } else throw Error("Команда не найдена");
  });
} finally {
  await close();
}
