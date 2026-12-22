"use client";
import { useState } from "react";
import {
  Bell,
  Check,
  ChevronRight,
  Clock3,
  Flag,
  GraduationCap,
  ArrowLeft,
  LockKeyhole,
  PenLine,
  Plus,
  Search,
  Settings2,
  UserRoundCheck,
  UserRoundPlus,
  X,
} from "lucide-react";
import {
  ago,
  api,
  Avatar,
  Button,
  Empty,
  FetchList,
  IconBtn,
  Picture,
  plural,
  Toggle,
  url,
  useApp,
  type R,
} from "./ui";
import { EditProfile } from "./account";
import { Editor, Report } from "./posts";
import { groupRoles } from "@/lib/options";
import { cohortCode, cohortRoute } from "@/lib/cohort";

export function GroupRow({ g, compact = false }: { g: R; compact?: boolean }) {
  const { go, run, mutate } = useApp();
  return (
    <div className="row listrow">
      <button
        className="row min-w-0 grow text-left"
        onClick={() => go("group/" + g.slug)}
      >
        <Avatar p={g} size={compact ? 42 : 46} />
        <div className="min-w-0">
          <strong className="truncate block">{g.name}</strong>
          <small>
            {plural(g.members, "участник", "участника", "участников")}
            {g.closed ? " · закрытая" : ""}
          </small>
        </div>
      </button>
      {g.role ? (
        <IconBtn
          title="Открыть сообщество"
          onClick={() => go("group/" + g.slug)}
        >
          <ChevronRight size={18} />
        </IconBtn>
      ) : (
        <IconBtn
          className="add"
          title={
            g.requested
              ? "Отменить заявку"
              : g.closed
                ? "Подать заявку"
                : "Вступить"
          }
          onClick={() =>
            run(() =>
              mutate(
                "group.join",
                { id: g.id, off: g.requested },
                g.requested
                  ? "Заявка отменена"
                  : g.closed
                    ? "Заявка отправлена"
                    : "Вы вступили в сообщество",
              ),
            )
          }
        >
          {g.requested ? <Clock3 size={17} /> : <Plus size={19} />}
        </IconBtn>
      )}
    </div>
  );
}
export function PersonRow({
  p,
  showNick = false,
}: {
  p: R;
  showNick?: boolean;
}) {
  const { go, run, mutate, info } = useApp();
  return (
    <div className="row listrow">
      <button
        onClick={() => go("profile/" + p.id)}
        className="row min-w-0 grow text-left"
      >
        <Avatar p={p} />
        <div className="min-w-0">
          <strong className="truncate block">{p.name}</strong>
          <small>{(!showNick && p.cohort) || "@" + p.nick}</small>
        </div>
      </button>
      {info.me.id !== p.id && (
        <IconBtn
          className="add person"
          title={p.following ? "Отписаться" : "Подписаться"}
          onClick={() =>
            run(() =>
              mutate(
                "follow",
                { id: p.id, off: p.following },
                p.following ? "Подписка отменена" : "Вы подписались",
              ),
            )
          }
        >
          {p.following ? (
            <UserRoundCheck size={18} />
          ) : (
            <UserRoundPlus size={18} />
          )}
        </IconBtn>
      )}
    </div>
  );
}
export function Profile() {
  const {
    data: { profile: p },
    info,
    run,
    open,
    go,
    mutate,
    route,
    confirm,
  } = useApp();
  const self = p.id === info.me.id;
  function connections(tab: string) {
    open(
      tab === "followers" ? "Подписчики" : "Подписки",
      <FetchList action="connections" b={{ id: p.id, tab }}>
        {(items) => items.map((a) => <PersonRow key={a.id} p={a} />)}
      </FetchList>,
    );
  }
  return (
    <>
      <section className="card">
        <div className="cover">
          {p.cover && <img src={url(p.cover)} alt="Обложка" />}
        </div>
        <div className="pad stack">
          <div className="row justify-between flex-wrap">
            <div className="-mt-12">
              <Avatar p={p} size={86} />
            </div>
            {self ? (
              <Button
                variant="secondary"
                onClick={() => open("Мой профиль", <EditProfile />)}
              >
                <PenLine size={17} />
                Изменить
              </Button>
            ) : (
              <div className="row flex-wrap">
                <Button
                  size="sm"
                  variant={p.following ? "secondary" : "default"}
                  onClick={() =>
                    run(() => mutate("follow", { id: p.id, off: p.following }))
                  }
                >
                  {p.following ? "Отписаться" : "Подписаться"}
                </Button>
                <IconBtn
                  title="Пожаловаться"
                  onClick={() =>
                    open(
                      "Жалоба на аккаунт",
                      <Report id={p.id} kind="profile" />,
                    )
                  }
                >
                  <Flag size={18} />
                </IconBtn>
                <IconBtn
                  title="Заблокировать"
                  onClick={() =>
                    confirm(
                      "Заблокировать пользователя?",
                      "Личные записи и профили станут недоступны друг другу. Общие сообщества останутся.",
                      async () => {
                        await api("block", { id: p.id });
                        go("feed");
                      },
                    )
                  }
                >
                  <LockKeyhole size={18} />
                </IconBtn>
              </div>
            )}
          </div>
          <div>
            <h1>{p.name}</h1>
            <p className="muted">
              @{p.nick}
              {p.cohort && (
                <>
                  {" "}
                  ·{" "}
                  <button
                    className="accent"
                    onClick={() => go(cohortRoute(p.cohort))}
                  >
                    {p.cohort}
                  </button>
                </>
              )}
            </p>
          </div>
          {p.bio && <p className="prose">{p.bio}</p>}
          <div className="row flex-wrap">
            <button onClick={() => connections("followers")}>
              {plural(p.followers, "подписчик", "подписчика", "подписчиков")}
            </button>
            <button onClick={() => connections("subscriptions")}>
              {plural(p.subscriptions, "подписка", "подписки", "подписок")}
            </button>
          </div>
        </div>
      </section>
      <div className="tabs self-start">
        <button
          className={route.startsWith("profile/") ? "active" : ""}
          onClick={() => go("profile/" + p.id)}
        >
          Записи
        </button>
        <button
          className={route.startsWith("photos/") ? "active" : ""}
          onClick={() => go("photos/" + p.id)}
        >
          Фото
        </button>
        {self && <button onClick={() => go("anon")}>Анонимные</button>}
      </div>
    </>
  );
}
export function GroupEditor({ group }: { group?: R }) {
  const { run, go, mutate, close, confirm } = useApp();
  const [g, set] = useState<R>(
    group || {
      avatar: null,
      cover: null,
      anon: true,
      closed: false,
      approval: false,
      staff_only: false,
      comments_on: true,
    },
  );
  const update = (k: string, v: unknown) => set((old) => ({ ...old, [k]: v }));
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        const values = Object.fromEntries(new FormData(e.currentTarget));
        run(async () => {
          const r = await api("group.edit", { ...g, ...values });
          close();
          go("group/" + r.slug);
        });
      }}
    >
      <label>
        Название
        <input
          name="name"
          required
          defaultValue={g.name}
          minLength={2}
          maxLength={60}
        />
      </label>
      <label>
        Адрес
        <input
          name="slug"
          required
          defaultValue={g.slug}
          placeholder="photo_club"
          pattern="[a-zA-Z0-9_]{3,32}"
          title="Латинские буквы, цифры и _"
        />
      </label>
      <label>
        Описание
        <textarea
          name="description"
          defaultValue={g.description}
          maxLength={800}
        />
      </label>
      <label>
        Правила
        <textarea name="rules" defaultValue={g.rules} maxLength={2000} />
      </label>
      {["avatar", "cover"].map((k, i) => (
        <Picture
          key={k}
          label={i ? "Обложка" : "Аватар"}
          value={g[k]}
          set={(v) => update(k, v)}
        />
      ))}
      {Object.entries({
        closed: "Вступление по заявкам",
        staff_only: "Публикуют только руководители",
        comments_on: "Комментарии",
        anon: "Анонимные записи",
        approval: "Проверять записи до публикации",
      }).map(([k, label]) => (
        <Toggle
          key={k}
          label={label}
          value={g[k]}
          onChange={(v) => update(k, v)}
        />
      ))}
      <Button type="submit">{group ? "Сохранить" : "Создать"}</Button>
      {(g.role === "owner" || (g.id && g.platformAdmin)) && (
        <button
          type="button"
          className="red"
          onClick={() =>
            confirm(
              "Удалить сообщество?",
              "Все публикации сообщества будут удалены.",
              async () => {
                await mutate("group.delete", { id: g.id });
                go("groups/communities");
              },
            )
          }
        >
          Удалить сообщество
        </button>
      )}
    </form>
  );
}
function CohortRow({ item }: { item: R }) {
  const { go } = useApp();
  return (
    <button
      className={"row cohort-row " + (item.mine ? "my-cohort" : "")}
      onClick={() => go(cohortRoute(item.code))}
    >
      <span className="cohort-icon">
        <GraduationCap size={24} />
      </span>
      <span className="grow min-w-0">
        <strong className="block">{item.code}</strong>
        <small>
          {plural(item.students, "студент", "студента", "студентов")}
        </small>
      </span>
      {item.mine && (
        <span className="accent text-xs font-semibold">Моя группа</span>
      )}
      <ChevronRight size={18} className="muted" />
    </button>
  );
}
export function Cohort() {
  const {
    data: { students, own, code },
    info,
    go,
    open,
  } = useApp();
  const [all, expand] = useState(false);
  return (
    <>
      <button className="row self-start muted" onClick={() => go("groups")}>
        <ArrowLeft size={17} />
        Учебные группы
      </button>
      <section className="card pad stack">
        <div className="heading flex-wrap">
          <div className="row">
            <span className="cohort-icon">
              <GraduationCap size={26} />
            </span>
            <div>
              <h1>{code}</h1>
              <small>
                {own ? "Моя группа · " : ""}
                {plural(students.length, "студент", "студента", "студентов")}
              </small>
            </div>
          </div>
          {own && (
            <Button onClick={() => open("Новая публикация", <Editor study />)}>
              <Plus size={18} />
              Написать
            </Button>
          )}
        </div>
        {own && info.me.hide_cohort && (
          <small>
            Вы скрыли свою группу. Другие студенты не видят вас в этом списке.
          </small>
        )}
        {students.slice(0, all ? undefined : 5).map((p: R) => (
          <PersonRow p={p} showNick key={p.id} />
        ))}
        {students.length > 5 && (
          <button className="accent" onClick={() => expand(!all)}>
            {all ? "Свернуть" : "Все студенты"}
          </button>
        )}
      </section>
      {own ? (
        <h2>Записи группы</h2>
      ) : (
        <p className="muted">Записи доступны студентам группы {code}.</p>
      )}
    </>
  );
}
export function Groups() {
  const {
    data: { groups, cohorts },
    open,
    go,
  } = useApp();
  const [mine, set] = useState(false);
  const [query, filter] = useState("");
  const list = groups?.filter((g: R) => !mine || g.role);
  const codes = cohorts?.filter((c: R) => c.code.includes(cohortCode(query)));
  return (
    <>
      <div className="heading">
        <h1>Группы</h1>
        {groups ? (
          <Button onClick={() => open("Новое сообщество", <GroupEditor />)}>
            <Plus size={18} />
            Создать
          </Button>
        ) : (
          <button
            className="row accent"
            onClick={() => open("Мой профиль", <EditProfile />)}
          >
            <PenLine size={16} />
            Изменить группу
          </button>
        )}
      </div>
      <div className="tabs self-start">
        <button
          className={cohorts ? "active" : ""}
          onClick={() => go("groups")}
        >
          Учебные группы
        </button>
        <button
          className={groups ? "active" : ""}
          onClick={() => go("groups/communities")}
        >
          Сообщества
        </button>
      </div>
      {cohorts ? (
        <section className="card pad stack">
          <div className="searchbox row">
            <Search size={19} />
            <input
              aria-label="Поиск учебной группы"
              type="search"
              placeholder="Найти группу по шифру"
              value={query}
              onChange={(e) => filter(e.target.value)}
            />
          </div>
          {codes.length ? (
            codes.map((c: R) => <CohortRow item={c} key={c.code} />)
          ) : (
            <Empty>
              Такой группы пока нет. Если это ваша группа, укажите её в профиле.
            </Empty>
          )}
        </section>
      ) : (
        <>
          <div className="tabs self-start">
            <button
              className={!mine ? "active" : ""}
              onClick={() => set(false)}
            >
              Все сообщества
            </button>
            <button className={mine ? "active" : ""} onClick={() => set(true)}>
              Мои
            </button>
          </div>
          <div className="card pad stack">
            {list.length ? (
              list.map((g: R) => <GroupRow g={g} key={g.id} />)
            ) : (
              <Empty>Здесь пока нет сообществ</Empty>
            )}
          </div>
        </>
      )}
    </>
  );
}
export function Group() {
  const {
    info,
    data: { group: g, members, requests },
    mutate,
    run,
    open,
    go,
  } = useApp();
  const [expand, set] = useState(false);
  const staff = g.role && g.role !== "member";
  const manage = ["owner", "admin"].includes(g.role);
  return (
    <section className="card">
      {g.cover && (
        <div className="cover">
          <img src={url(g.cover)} alt="Обложка" />
        </div>
      )}
      <div className="stack pad">
        <div className="row">
          <Avatar p={g} size={60} />
          <div className="grow min-w-0">
            <h1>{g.name}</h1>
            <small>
              {g.closed ? "Закрытое сообщество" : "Открытое сообщество"} · @
              {g.slug}
            </small>
          </div>
          {(manage || info.admin) && (
            <IconBtn
              title="Управление"
              onClick={() =>
                open(
                  "Управление сообществом",
                  <GroupEditor group={{ ...g, platformAdmin: info.admin }} />,
                )
              }
            >
              <Settings2 />
            </IconBtn>
          )}
          <IconBtn
            title="Пожаловаться"
            onClick={() =>
              open("Жалоба на сообщество", <Report id={g.id} kind="group" />)
            }
          >
            <Flag size={19} />
          </IconBtn>
        </div>
        {g.description && <p className="prose">{g.description}</p>}
        {g.rules && (
          <details>
            <summary>Правила сообщества</summary>
            <p className="prose">{g.rules}</p>
          </details>
        )}
        <div className="row flex-wrap">
          {g.role && (!g.staff_only || staff) && (
            <Button
              onClick={() => open("Новая публикация", <Editor gid={g.id} />)}
            >
              <Plus size={17} />
              Написать
            </Button>
          )}
          {g.role !== "owner" && (
            <Button
              variant={g.role || g.requested ? "secondary" : "default"}
              onClick={() =>
                run(() =>
                  mutate("group.join", {
                    id: g.id,
                    off: !!g.role || g.requested,
                  }),
                )
              }
            >
              {g.role
                ? "Выйти"
                : g.requested
                  ? "Отменить заявку"
                  : g.closed
                    ? "Подать заявку"
                    : "Вступить"}
            </Button>
          )}
          <button className="accent" onClick={() => set(!expand)}>
            {plural(g.members, "участник", "участника", "участников")} ·
            руководство
          </button>
        </div>
        {requests?.map((m: R) => (
          <div className="row" key={m.id}>
            <span className="grow">Заявка · {m.name}</span>
            {[true, false].map((accept) => (
              <IconBtn
                key={String(accept)}
                title={accept ? "Принять" : "Отклонить"}
                onClick={() =>
                  run(() =>
                    mutate("group.decide", { id: g.id, target: m.id, accept }),
                  )
                }
              >
                {accept ? <Check /> : <X />}
              </IconBtn>
            ))}
          </div>
        ))}
        {expand &&
          members.map((m: R) => {
            const can =
              staff &&
              m.id !== info.me.id &&
              m.role !== "owner" &&
              (g.role === "owner" ||
                (manage && m.role !== "admin") ||
                m.role === "member");
            return (
              <div className="row flex-wrap" key={m.id}>
                <button
                  className="row grow"
                  onClick={() => go("profile/" + m.id)}
                >
                  <Avatar p={m} size={32} />
                  {m.name}
                </button>
                {can && manage ? (
                  <select
                    className="fit"
                    aria-label="Роль в сообществе"
                    value={m.role}
                    onChange={(e) =>
                      run(() =>
                        mutate("group.role", {
                          id: g.id,
                          target: m.id,
                          role: e.target.value,
                        }),
                      )
                    }
                  >
                    {Object.entries(groupRoles)
                      .filter(
                        ([k]) =>
                          k !== "owner" &&
                          (g.role === "owner" || k !== "admin"),
                      )
                      .map(([k, t]) => (
                        <option key={k} value={k}>
                          {t}
                        </option>
                      ))}
                  </select>
                ) : (
                  <small>{(groupRoles as R)[m.role]}</small>
                )}
                {can && (
                  <IconBtn
                    title="Исключить"
                    onClick={() =>
                      run(() =>
                        mutate("group.kick", { id: g.id, target: m.id }),
                      )
                    }
                  >
                    <X size={17} />
                  </IconBtn>
                )}
              </div>
            );
          })}
      </div>
    </section>
  );
}
export function SearchBox({ focus = false }: { focus?: boolean }) {
  const { go, route, run } = useApp();
  const [q, set] = useState(
    focus ? decodeURIComponent(route.split("/")[1] || "") : "",
  );
  return (
    <form
      className="searchbox row"
      onSubmit={(e) => {
        e.preventDefault();
        run(async () => {
          if (q.trim()) await api("history", { term: q.trim() });
          go("search/" + encodeURIComponent(q.trim()));
        });
      }}
    >
      <Search size={20} />
      <input
        autoFocus={focus}
        type="search"
        maxLength={100}
        aria-label="Поиск"
        placeholder="Поиск"
        value={q}
        onChange={(e) => set(e.target.value)}
      />
      {!focus && <kbd>Ctrl K</kbd>}
      {focus && (
        <button aria-label="Искать">
          <ChevronRight />
        </button>
      )}
    </form>
  );
}
export function SearchPage() {
  const { data, go, route, mutate, run } = useApp(),
    [, term = "", tab = ""] = route.split("/");
  const people = tab === "people" || !tab,
    communities = tab === "communities" || !tab,
    groups = tab === "groups" || !tab;
  return (
    <>
      <h1>Поиск</h1>
      <SearchBox focus />
      {!term && data.history?.length > 0 && (
        <div className="card stack pad">
          <div className="row justify-between">
            <strong>Недавние запросы</strong>
            <button
              className="accent"
              onClick={() => run(() => mutate("history"))}
            >
              Очистить
            </button>
          </div>
          {data.history.map((h: R) => (
            <button
              key={h.term}
              className="row"
              onClick={() => go("search/" + encodeURIComponent(h.term))}
            >
              <Clock3 size={17} />
              {h.term}
            </button>
          ))}
        </div>
      )}
      <div className="tabs self-start search-tabs">
        {Object.entries({
          "": "Все",
          people: "Люди",
          groups: "Группы",
          communities: "Сообщества",
          posts: "Записи",
        }).map(([k, t]) => (
          <button
            key={k}
            className={k === tab ? "active" : ""}
            onClick={() => go("search/" + term + "/" + k)}
          >
            {t}
          </button>
        ))}
      </div>
      {groups && data.cohorts.length > 0 && (
        <div className="card stack pad">
          <h2>Учебные группы</h2>
          {data.cohorts.map((c: R) => (
            <CohortRow key={c.code} item={c} />
          ))}
        </div>
      )}
      {people && data.people.length > 0 && (
        <div className="card stack pad">
          <h2>Люди</h2>
          {data.people.map((p: R) => (
            <PersonRow key={p.id} p={p} />
          ))}
        </div>
      )}
      {communities && data.groups.length > 0 && (
        <div className="card stack pad">
          <h2>Сообщества</h2>
          {data.groups.map((g: R) => (
            <GroupRow key={g.id} g={g} />
          ))}
        </div>
      )}
      {(!people || !data.people.length) &&
        (!groups || !data.cohorts.length) &&
        (!communities || !data.groups.length) &&
        !data.posts?.length && (
          <Empty>
            {!term && tab === "posts"
              ? "Введите текст для поиска публикаций"
              : "Ничего не найдено"}
          </Empty>
        )}
    </>
  );
}
export function Notifications() {
  const { info, data, run, mutate, go } = useApp();
  return (
    <>
      <div className="heading">
        <h1>Уведомления</h1>
        {!!info.unread && (
          <button
            className="accent"
            onClick={() => run(() => mutate("readAll"))}
          >
            Прочитать все
          </button>
        )}
      </div>
      <div className="card pad stack">
        {data.notifications.length ? (
          data.notifications.map((n: R) => (
            <button
              disabled={!n.link}
              className="row text-left"
              key={n.id}
              onClick={() => go(n.link)}
            >
              <Bell size={19} className={n.seen ? "muted" : "accent"} />
              <div className="grow">
                {n.message}
                <small className="block">{ago(n.created)}</small>
              </div>
              {n.link && <ChevronRight size={16} />}
            </button>
          ))
        ) : (
          <Empty>Здесь появятся уведомления</Empty>
        )}
      </div>
    </>
  );
}
