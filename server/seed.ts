import type { DB } from "./db";
import { readFile } from "node:fs/promises";
import path from "node:path";
export async function createProfile(
  db: DB,
  id: string,
  name: string,
  nick: string,
  cohort: string,
  avatar: string | null = null,
) {
  await db.one(
    "insert into profiles(id,name,nick,cohort,avatar) values($1,$2,$3,$4,$5)",
    id,
    name,
    nick,
    cohort,
    avatar,
  );
  await db.one("insert into user_roles(uid) values($1)", id);
  await db.one("insert into user_settings(uid) values($1)", id);
}
export async function seed(db: DB) {
  if (await db.one("select 1 from accounts limit 1")) return;
  await db.one("update platform set registration='open'");
  const names = [
    "Максим Орлов",
    "Алина Волкова",
    "Даня Соколов",
    "Соня Лебедева",
    "Вика Романова",
    "Марк Власов",
    "Даша Белова",
    "Никита Ким",
    "Лёша Котов",
    "Катя Смирнова",
    "Артём Горин",
    "Аня Зимина",
    "Юля Фомина",
    "Иван Фролов",
    "Ева Рудина",
    "Миша Ветров",
  ];
  const nicks = [
    "max.orlov",
    "alina.v",
    "sokol",
    "sonya",
    "vika",
    "mark",
    "dasha",
    "nikita",
    "alex",
    "kate",
    "art",
    "anya",
    "yulia",
    "ivan",
    "eva",
    "misha",
  ];
  const users: string[] = [],
    groups: string[] = [];
  async function photo(file: string) {
    const data = await readFile(path.resolve("demo", file + ".webp"));
    return (await db.one(
      "insert into media(local_bytes,claimed) values($1,true) returning id",
      data,
    ))!.id;
  }
  for (let i = 0; i < names.length; i++) {
    const id = (await db.one(
      "insert into accounts(email,demo) values($1,true) returning id",
      "demo" + i + "@example.invalid",
    ))!.id;
    users.push(id);
    await createProfile(
      db,
      id,
      names[i],
      nicks[i].replace(".", "_"),
      ["ИС-23", "ДЗ-22", "ИСП-21", "ТМ-24", "РЭ-23"][i % 5],
      await photo("faces" + i),
    );
  }
  for (const [name, slug, desc] of [
    ["Подслушано", "inside", "Рассказываем, что происходит между парами."],
    [
      "Фотоклуб",
      "photo",
      "Встречаемся по пятницам, делимся снимками и любим плёнку.",
    ],
    ["Муз. комната", "music", "Новые треки, репетиции и квартирники."],
    ["Студсовет", "events", "Встречи, поездки и события техникума."],
    ["Скейт-парк", "skate", "Катаемся вместе после пар."],
  ]) {
    const k = groups.length;
    const gid = (await db.one(
      "insert into communities(name,slug,description,closed) values($1,$2,$3,$4) returning id",
      name,
      slug,
      desc,
      k === 4,
    ))!.id;
    groups.push(gid);
    for (let j = 1; j <= 15 - k * 2; j++)
      await db.one(
        "insert into community_members values($1,$2,$3)",
        gid,
        users[j],
        j === 1 ? "owner" : "member",
      );
  }
  for (const i of [1, 8, 11])
    await db.one("insert into follows values($1,$2)", users[0], users[i]);
  for (const i of [2, 3, 6]) {
    await db.one("insert into follows values($1,$2)", users[i], users[0]);
    await db.one(
      "insert into notifications(uid,message,link) values($1,$2,$3)",
      users[0],
      names[i] + " теперь читает ваши публикации",
      "profile/" + users[i],
    );
  }
  async function post(
    i: number,
    age: number,
    body: string,
    photos: string[] = [],
    gid?: number,
    anon = false,
  ) {
    const pid = (await db.one(
      "insert into posts(byline,gid,body,created) values($1,$2,$3,now()-$4*interval '1 minute') returning id",
      anon ? null : users[i],
      gid == null ? null : groups[gid],
      body,
      age,
    ))!.id;
    await db.one("insert into post_owners values($1,$2)", pid, users[i]);
    for (const [idx, p] of photos.entries())
      await db.one(
        "insert into post_images values($1,$2,$3)",
        pid,
        await photo(p),
        idx,
      );
    for (let j = 0; j < (age === 12 ? 14 : 7); j++)
      await db.one("insert into likes values($1,$2)", pid, users[(j + 1) % 16]);
    return pid;
  }
  const pid = await post(
    1,
    12,
    "Вот бы каждый день после пар заканчивался так 🧡",
    ["campus0", "more0", "more1"],
  );
  for (const [i, t] of [
    "Как же красиво!",
    "В следующий раз я с вами",
    "Надо повторить в пятницу",
    "Хочу эти кадры на плёнку",
    "Скинь ещё фотки 🙌",
    "Вечер, который будем вспоминать весь год",
  ].entries())
    await db.one(
      "insert into comments(pid,uid,body,created) values($1,$2,$3,now()-$4*interval '1 minute')",
      pid,
      users[i + 3],
      t,
      10 - i,
    );
  await post(
    7,
    38,
    "Кто сегодня оставил скетчбук в 305-й? Он у вахтёра. На обложке кот в наушниках 🐈‍⬛",
    [],
    0,
    true,
  );
  await post(8, 80, "Немного шума со вчерашнего концерта 🎸", ["more2"], 2);
  await post(
    9,
    124,
    "Поймала в полёте. Снимала на старый объектив, как вам?",
    ["more3"],
    1,
  );
  await post(
    13,
    225,
    "В субботу идём в парк снимать на плёнку. Есть ещё одно место, кто с нами?",
    [],
    1,
  );
  await post(4, 240, "Ищу басиста в группу! Репетируем по средам.", [], 2);
  await post(
    3,
    260,
    "Кто забрал последний сырник, признавайтесь 😅",
    [],
    0,
    true,
  );
}
