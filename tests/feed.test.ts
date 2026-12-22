import test from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import { tx, close } from "../server/db";
import { viewer, digest } from "../server/auth";
import { seed } from "../server/seed";
import { publish, upload, posts, media } from "../server/feed";
process.env.SVOI_TEST = "1";
test("Лента и фото, очистка метаданных, анонимность", async () => {
  assert.ok(!process.env.DATABASE_URL);
  try {
    await tx(async (db) => {
      await seed(db);
      for (const i of [0, 1])
        await db.one(
          "insert into sessions(token,uid,expires) select $1,id,now()+interval '1 hour' from accounts where email=$2",
          digest(String(i)),
          "demo" + i + "@example.invalid",
        );
      const a = await viewer(db, "0"),
        b = await viewer(db, "1");
      const feed = await posts(db, a, "feed", "", 0);
      assert.equal(feed.posts[0].images.length, 3);
      assert.ok(feed.more);
      const file = await sharp({
        create: { width: 10, height: 10, channels: 3, background: "red" },
      })
        .withExif({ IFD0: { Artist: "SECRET" } })
        .jpeg()
        .toBuffer();
      const { mid } = await upload(db, a, file);
      await assert.rejects(media(db, b, mid));
      const { pid } = await publish(db, a, {
        body: "тест",
        images: [mid],
        anon: true,
      });
      const out = (await posts(db, b, "post", pid, 0)).posts[0];
      assert.equal(out.author, null);
      assert.equal(out.avatar, null);
      assert.equal(out.mine, false);
      assert.ok(!JSON.stringify(out).includes(a.uid));
      assert.ok(!(await sharp(await media(db, b, mid)).metadata()).exif);
      assert.equal(
        (await db.one(
          "select count(*)::int as n from pg_class where relnamespace='svoi'::regnamespace and relkind='r' and not relrowsecurity",
        ))!.n,
        0,
      );
      assert.equal(
        (
          await db.one(
            "select has_schema_privilege('public','svoi','usage') allowed",
          )
        )?.allowed,
        false,
      );
      assert.ok(!(await posts(db, b, "profile", a.uid, 0)).posts.length);
      assert.ok((await posts(db, a, "anon", "", 0)).posts[0].mine);
      await publish(db, b, { body: "Привет", images: [], anon: false });
    });
  } finally {
    await close();
  }
});
