import { z } from "zod";
import { cloud, local, type Row } from "./db";
import { tx } from "./db";
import { check, viewer, secondFactor, id, throttle } from "./auth";
import { page, overview } from "./read";
import { media, upload } from "./feed";
import { accountStatus, moderation } from "./moderation";
import { social } from "./social";
export async function dispatch(
  token: string,
  action: string,
  b: Row,
  bytes?: Buffer,
) {
  if (
    [
      "factor",
      "upload",
      "report",
      "publish",
      "comment",
      "group.edit",
      "follow",
      "like",
      "group.join",
      "admin.reveal",
    ].includes(action)
  ) {
    const v = await tx((db) => viewer(db, token));
    await throttle(
      action + v.uid,
      action === "report"
        ? 5
        : action === "factor"
          ? 8
          : action === "upload"
            ? 40
            : action === "like"
              ? 90
              : 25,
      action === "report" ? 3600 : 60,
    );
  }
  return tx(async (db) => {
    const v = await viewer(db, token);
    if (action === "logout") {
      await db.one("delete from sessions where token=$1", v.ticket);
      return {};
    }
    if (action === "overview") return overview(db, v);
    if (action === "status" || action === "appeal")
      return accountStatus(db, v, action, b);
    if (action === "deleteAccount") {
      check(
        !v.demo && v.role === "student" && b.confirm === "УДАЛИТЬ",
        "Сначала необходимо снять служебную роль. Удаление демоаккаунта недоступно.",
      );
      await db.one(
        "delete from communities where id in (select gid from community_members where uid=$1 and role='owner')",
        v.uid,
      );
      await db.one(
        "delete from posts where id in (select pid from post_owners where uid=$1)",
        v.uid,
      );
      await db.one(
        "delete from challenges where email=(select email from accounts where id=$1)",
        v.uid,
      );
      await db.one("update media set uploader=null where uploader=$1", v.uid);
      await db.one("delete from accounts where id=$1", v.uid);
      if (!local)
        check(
          !(await cloud().auth.admin.deleteUser(v.uid)).error,
          "Ошибка удаления аккаунта",
          502,
        );
      return {};
    }
    check(!v.banned, "Аккаунт заблокирован");
    if (action === "factor")
      return secondFactor(
        db,
        v,
        z
          .string()
          .regex(/^\d{6}$/)
          .optional()
          .parse(b.code),
      );
    check(v.role === "student" || v.mfa, "Требуется второй фактор");
    if (action === "media") return media(db, v, id.parse(b.id));
    if (action === "upload" && bytes) return upload(db, v, bytes);
    if (action === "page")
      return page(
        db,
        v,
        z.string().max(1200).parse(b.route),
        z
          .number()
          .int()
          .min(0)
          .max(1000000)
          .parse(b.offset ?? 0),
      );
    if (action.startsWith("admin."))
      return moderation(db, v, action.slice(6), b);
    return social(db, v, action, b);
  });
}
