import sharp from "sharp";
import { z } from "zod";
import { cloud, local, type Row, type DB } from "./db";
import { check, id, Problem, type Viewer } from "./auth";

export const blocked = (target: string) =>
  `exists(select from user_blocks where (uid=$1 and target=${target}) or (target=$1 and uid=${target}))`;
export const inGroup =
  "exists(select from community_members where gid=g.id and uid=$1)";
export const manages =
  "exists(select from community_members where gid=g.id and uid=$1 and role<>'member')";
const mine = "exists(select from post_owners where pid=p.id and uid=$1)";
// Personal blocks and privacy only refer to the displayed byline. No author-based
// filtering, including subscriptions, for anonymous entries.
const visible = `(
 (${mine}) or
 ((not p.pending or ${manages}) and (g.closed is not true or ${inGroup})
 and (p.study_group is null or p.study_group=(select cohort from profiles where id=$1))
 and not ${blocked("p.byline")} and
 (p.gid is not null or p.study_group is not null or not exists(select from user_settings where uid=p.byline and private)))
)`;
export async function allowed(db: DB, v: Viewer, pid: string) {
  const row = await db.one(
    `select p.*,g.comments_on,${mine} mine,${manages} manages from posts p left join communities g on g.id=p.gid where p.id=$2 and (${visible} or $3)`,
    v.uid,
    pid,
    v.staff,
  );
  check(row, "Публикация недоступна", 404);
  return row;
}
export async function posts(
  db: DB,
  v: Viewer,
  kind: string,
  key: string,
  offset: number,
) {
  let condition = "not p.pending",
    args: unknown[] = [v.uid];
  if (kind === "subscriptions")
    condition += ` and (exists(select from follows where uid=$1 and target=p.byline) or ${inGroup})`;
  if (kind === "saved")
    condition += " and exists(select from bookmarks where pid=p.id and uid=$1)";
  if (kind === "anon") condition = mine + " and p.byline is null";
  if (kind === "cohort") {
    condition += " and p.study_group=$2";
    args.push(key);
  }
  if (kind === "search") {
    condition += " and strpos(lower(p.body),lower($2))>0";
    args.push(key);
  }
  if (["group", "profile", "photos", "post"].includes(kind)) {
    condition =
      kind === "group"
        ? "p.gid=$2"
        : kind === "post"
          ? "p.id=$2"
          : "p.byline=$2 and not p.pending and p.study_group is null" +
            (kind === "photos"
              ? " and exists(select from post_images where pid=p.id)"
              : "");
    args.push(id.parse(key));
  }
  const list = await db.all(
    `select p.id,p.body,p.created,p.pending,p.edited,p.pinned,p.gid,p.study_group,g.name community,g.slug,g.comments_on,
 a.id author,a.name,a.avatar,${mine} mine,${manages} manages,
 (select count(*)::int from likes where pid=p.id) likes,exists(select from likes where uid=$1 and pid=p.id) liked,
 exists(select from bookmarks where pid=p.id and uid=$1) saved,
 (select count(*)::int from comments c where c.pid=p.id and not ${blocked("c.uid")}) comments,
 array(select mid from post_images where pid=p.id order by pos) images
 from posts p left join profiles a on a.id=p.byline left join communities g on g.id=p.gid
 where ${condition} and (${visible} ${kind === "post" && v.staff ? "or true" : ""})
 order by ${kind === "group" ? "p.pinned desc," : ""} p.created desc,p.id desc limit 7 offset ${offset}`,
    ...args,
  );
  return { posts: list.slice(0, 6), more: list.length > 6 };
}
export const bucket = "svoi-media";
export async function upload(db: DB, v: Viewer, bytes: Buffer) {
  check(
    bytes.length > 0 && bytes.length <= 10 * 1024 * 1024,
    "Максимум 10 МБ на файл",
    413,
  );
  let data: Buffer;
  try {
    const type = bytes.subarray(0, 12);
    const jpeg = type[0] === 255 && type[1] === 216 && type[2] === 255;
    const png = type.subarray(0, 8).toString("hex") === "89504e470d0a1a0a";
    const webp =
      type.toString("ascii", 0, 4) === "RIFF" &&
      type.toString("ascii", 8, 12) === "WEBP";
    if (!jpeg && !png && !webp) throw Error();
    const img = sharp(bytes, { limitInputPixels: 32000000, failOn: "error" }),
      meta = await img.metadata();
    if (
      !["jpeg", "png", "webp"].includes(meta.format) ||
      Number(meta.pages) > 1
    )
      throw Error();
    data = await img
      .rotate()
      .resize(2048, 2048, { fit: "inside", withoutEnlargement: true })
      .webp({ quality: 86 })
      .toBuffer();
  } catch {
    throw new ErrorImage();
  }
  const mid = (await db.one(
    "insert into media(uploader,local_bytes) values($1,$2) returning id",
    v.uid,
    local ? data : null,
  ))!.id;
  if (!local) {
    const r = await cloud()
      .storage.from(bucket)
      .upload(mid + ".webp", data, { contentType: "image/webp" });
    check(!r.error, "Не удалось загрузить фото", 502);
  }
  return { mid };
}
class ErrorImage extends Problem {
  constructor() {
    super("Нужен корректный JPEG, PNG или WebP до 32 Мп");
  }
}
export async function media(db: DB, v: Viewer, mid: string) {
  const file = await db.one(
    `select local_bytes from media m where m.id=$2 and (
 (not m.claimed and m.uploader=$1) or
 exists(select from profiles a where (a.avatar=m.id or a.cover=m.id) and (not ${blocked("a.id")} or $3)) or
 exists(select from communities where avatar=m.id or cover=m.id) or
 exists(select from post_images i join posts p on p.id=i.pid left join communities g on g.id=p.gid where i.mid=m.id and (${visible} or $3)))`,
    v.uid,
    mid,
    v.staff,
  );
  check(file, "Фото недоступно", 404);
  if (local) return new Uint8Array(file.local_bytes);
  const r = await cloud()
    .storage.from(bucket)
    .download(mid + ".webp");
  check(r.data, "Фото недоступно", 404);
  return new Uint8Array(await r.data.arrayBuffer());
}
export async function claim(
  db: DB,
  v: Viewer,
  mid?: string | null,
  old?: string | null,
) {
  if (!mid || mid === old) return mid || null;
  check(
    await db.one(
      "update media set claimed=true,uploader=null where uploader=$1 and id=$2 and not claimed returning id",
      v.uid,
      id.parse(mid),
    ),
    "Вложение недоступно",
  );
  return mid;
}
export async function notify(
  db: DB,
  uid: string,
  message: string,
  link?: string,
) {
  await db.one(
    "insert into notifications(uid,message,link) values($1,$2,$3)",
    uid,
    message,
    link ?? null,
  );
}
export async function unrestricted(db: DB, v: Viewer, kind: string) {
  const s = await db.one(
    "select reason from active_sanctions where uid=$1 and kind=$2",
    v.uid,
    kind,
  );
  check(!s, "Действует ограничение. " + s?.reason);
}
export async function publish(db: DB, v: Viewer, b: Row) {
  const { body, images, gid, anon, study_group } = z
    .object({
      body: z.string().trim().max(5000),
      images: z.array(id).max(10),
      gid: id.nullish(),
      study_group: z.string().min(1).max(30).nullish(),
      anon: z.boolean(),
    })
    .parse(b);
  check(body || images.length, "Добавьте текст или фото", 400);
  await unrestricted(db, v, "post");
  if (anon) {
    await unrestricted(db, v, "anonymous");
    check(
      (await db.one("select allow_anon from platform"))?.allow_anon,
      "Анонимные записи отключены",
    );
  }
  let pending = false;
  if (study_group) {
    check(
      !gid &&
        (await db.one(
          "select id from profiles where id=$1 and cohort=$2 for share",
          v.uid,
          study_group,
        )),
      "Публиковать можно только в своей учебной группе",
    );
  }
  if (gid) {
    const g = await db.one(
      "select g.*,m.role from communities g join community_members m on m.gid=g.id where g.id=$1 and m.uid=$2 for share",
      gid,
      v.uid,
    );
    check(
      g && (!g.staff_only || g.role !== "member") && (!anon || g.anon),
      "Публикация в этом сообществе запрещена",
    );
    pending = g.approval && g.role === "member";
  }
  let pid: string;
  const old = new Set<string>();
  if (b.pid) {
    const p = await allowed(db, v, id.parse(b.pid));
    check(
      p.mine &&
        p.gid === (gid || null) &&
        p.study_group === (study_group ?? null) &&
        anon === !p.byline,
    );
    pid = p.id;
    await db.one(
      "update posts set body=$2,edited=true,pending=$3,pinned=false where id=$1",
      pid,
      body,
      pending,
    );
    for (const row of await db.all(
      "delete from post_images where pid=$1 returning mid",
      pid,
    ))
      old.add(row.mid);
  } else {
    pid = (await db.one(
      "insert into posts(byline,gid,body,pending,study_group) values($1,$2,$3,$4,$5) returning id",
      anon ? null : v.uid,
      gid ?? null,
      body,
      pending,
      study_group ?? null,
    ))!.id;
    await db.one("insert into post_owners values($1,$2)", pid, v.uid);
  }
  for (const [i, mid] of images.entries()) {
    if (!old.has(mid)) await claim(db, v, mid);
    await db.one("insert into post_images values($1,$2,$3)", pid, mid, i);
  }
  return { pid, pending };
}
