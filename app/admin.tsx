"use client";
import { useEffect, useState } from "react";
import {
  api,
  Avatar,
  Button,
  Empty,
  fmt,
  Loading,
  Reason,
  Toggle,
  type R,
  useApp,
} from "./ui";
import { punishments, roles } from "@/lib/options";
import { sanctionText } from "./account";
const tabs: R = {
  overview: "Обзор",
  users: "Пользователи",
  posts: "Публикации",
  comments: "Комментарии",
  groups: "Сообщества",
  reports: "Жалобы",
  warnings: "Предупреждения",
  bans: "Блокировки",
  appeals: "Апелляции",
  invites: "Приглашения",
  log: "Журнал действий",
  settings: "Настройки",
};
function Person({
  user,
  items,
  pid,
  cid,
  done,
}: {
  user: R;
  items: R[];
  pid?: string;
  cid?: string;
  done: () => void;
}) {
  const { info, go, close, run, toast } = useApp();
  const [kind, select] = useState("warning"),
    [hours, set] = useState("24"),
    [role, change] = useState(user.role),
    [reveal, allow] = useState(user.reveal);
  const can =
    info.me.id !== user.id &&
    user.role !== "admin" &&
    (info.admin || user.role === "student");
  return (
    <>
      <button
        className="row text-left"
        onClick={() => go("profile/" + user.id)}
      >
        <Avatar p={user} />
        <div>
          <h2>{user.name}</h2>
          <small>
            @{user.nick} · {user.cohort} · {(roles as R)[user.role]}
          </small>
        </div>
      </button>
      {can && info.admin && (
        <details>
          <summary>Системные права</summary>
          <div className="stack mt-3">
            <select
              aria-label="Роль"
              value={role}
              onChange={(e) => change(e.target.value)}
            >
              <option value="student">Студент</option>
              <option value="moderator">Модератор</option>
            </select>
            {role === "moderator" && (
              <Toggle
                label="Разрешить раскрытие автора"
                value={reveal}
                onChange={allow}
              />
            )}
            <Button
              onClick={() =>
                run(async () => {
                  await api("admin.role", { id: user.id, role, reveal });
                  close();
                  done();
                  toast("Права обновлены");
                })
              }
            >
              Сохранить права
            </Button>
          </div>
        </details>
      )}
      {can && (
        <>
          <select
            aria-label="Мера"
            value={kind}
            onChange={(e) => select(e.target.value)}
          >
            {Object.entries(punishments)
              .filter(([k]) => info.admin || k !== "permanent")
              .map(([k, t]) => (
                <option key={k} value={k}>
                  {t}
                </option>
              ))}
          </select>
          {!["warning", "verbal", "permanent"].includes(kind) && (
            <label>
              Срок в часах
              <input
                type="number"
                min=".01"
                max="8760"
                step="any"
                list="terms"
                value={hours}
                onChange={(e) => set(e.target.value)}
              />
              <datalist id="terms">
                {[1, 24, 72, 168, 720].map((h, i) => (
                  <option key={h} value={h}>
                    {["1 час", "24 часа", "3 дня", "7 дней", "30 дней"][i]}
                  </option>
                ))}
              </datalist>
            </label>
          )}
          <Reason
            label="Применить меру"
            submit={async (reason) => {
              await api("admin.sanction", {
                id: user.id,
                kind,
                hours: Number(hours),
                pid,
                cid,
                reason,
              });
              close();
              done();
              toast("Мера применена");
            }}
          />
        </>
      )}
      <strong>История нарушений</strong>
      {!items.length && <small>Нарушений нет</small>}
      {items.map((i) => (
        <div key={i.id} className="box">
          <p>{sanctionText(i)}</p>
          {i.reason}
          <small className="block">
            {fmt(i.created)} · {i.moderator}
          </small>
        </div>
      ))}
    </>
  );
}
function Controls({ value }: { value: R }) {
  const { run, mutate } = useApp();
  const [registration, set] = useState(value.registration),
    [allow_anon, toggle] = useState(value.allow_anon);
  return (
    <>
      <label>
        Регистрация
        <select value={registration} onChange={(e) => set(e.target.value)}>
          <option value="invite">По приглашениям</option>
          <option value="open">Открыта</option>
          <option value="closed">Приостановлена</option>
        </select>
      </label>
      <Toggle value={allow_anon} label="Анонимные записи" onChange={toggle} />
      <Button
        onClick={() =>
          run(() =>
            mutate(
              "admin.settings",
              { registration, allow_anon },
              "Настройки сохранены",
            ),
          )
        }
      >
        Применить
      </Button>
    </>
  );
}
export function Admin() {
  const { info, route, go, run, confirm, open, close, toast } = useApp();
  const tab = route.split("/")[1] || "overview";
  const [items, set] = useState<R[]>(),
    [more, loadMore] = useState(false),
    [query, write] = useState(""),
    [error, fail] = useState("");
  const [offset, skip] = useState(0);
  async function load(n = offset) {
    try {
      const r = await api("admin.list", { tab, offset: n, q: query });
      set(r.items);
      loadMore(r.more);
      skip(n);
      fail("");
    } catch (e: any) {
      fail(e.message);
    }
  }
  useEffect(() => {
    if (info.staff) void load();
  }, [tab]);
  if (!info.staff) return <Empty>Нет прав доступа</Empty>;
  async function act(action: string, b: R) {
    await api(action, b);
    close();
    await load();
    toast("Готово");
  }
  async function person(
    id: string,
    pid?: string,
    cid?: string,
    reason?: string,
  ) {
    const a = await api(reason ? "admin.reveal" : "admin.inspect", {
      id,
      reason,
    });
    open(
      "Карточка пользователя",
      <Person
        user={a.user}
        items={a.items}
        pid={pid}
        cid={cid}
        done={() => void load()}
      />,
    );
  }
  function reason(title: string, action: string, b: R) {
    open(
      title,
      <Reason submit={(why) => act(action, { ...b, reason: why })} />,
    );
  }
  return (
    <>
      <h1>Модерация</h1>
      <div className="flex flex-wrap gap-2">
        {Object.entries(tabs)
          .slice(0, info.admin ? 12 : 8)
          .map(([k, t]) => (
            <Button
              variant={k === tab ? "default" : "secondary"}
              size="sm"
              key={k}
              onClick={() => go("admin/" + k)}
            >
              {t}
            </Button>
          ))}
      </div>
      <h2>{tabs[tab]}</h2>
      {!["overview", "settings"].includes(tab) && (
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault();
            void load(0);
          }}
        >
          <input
            placeholder="Имя, текст или идентификатор"
            aria-label="Поиск по разделу"
            value={query}
            onChange={(e) => write(e.target.value)}
          />
          <Button type="submit">Найти</Button>
        </form>
      )}
      {tab === "invites" && (
        <Button
          onClick={() =>
            run(async () => {
              const r = await api("admin.invite");
              open(
                "Код на 7 дней",
                <>
                  <code>{r.code}</code>
                  <p>
                    Скопируйте одноразовый код сейчас. Позже будут видны только
                    последние четыре символа.
                  </p>
                </>,
              );
              await load();
            })
          }
        >
          Создать код
        </Button>
      )}
      {error ? (
        <Empty>{error}</Empty>
      ) : !items ? (
        <Loading />
      ) : !items.length ? (
        <Empty>Записей нет</Empty>
      ) : (
        items.map((r, i) => {
          const id = r.id;
          return (
            <section className="card pad stack" key={id || i}>
              {tab === "overview" &&
                Object.entries(r).map(([k, n]) => (
                  <button
                    className="row justify-between"
                    key={k}
                    onClick={() => go("admin/" + k)}
                  >
                    {tabs[k]}
                    <b>{String(n)}</b>
                  </button>
                ))}
              {tab === "settings" && <Controls value={r} />}
              {tab === "users" && (
                <button
                  className="row text-left"
                  onClick={() => run(() => person(id))}
                >
                  <Avatar p={r} />
                  <div>
                    {r.name} · @{r.nick}
                    <small className="block">
                      {r.cohort} · {(roles as R)[r.role]}
                    </small>
                  </div>
                </button>
              )}
              {tab === "groups" && (
                <button className="row" onClick={() => go("group/" + r.slug)}>
                  <Avatar p={r} />
                  {r.name} · @{r.slug}
                </button>
              )}
              {["comments", "posts"].includes(tab) && (
                <>
                  <strong>{r.name || "Аноним"}</strong>
                  <p className="prose">{r.body || "Фотография"}</p>
                  <div className="row flex-wrap">
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => go("post/" + (r.pid || id))}
                    >
                      Открыть
                    </Button>
                    {r.author ? (
                      <Button
                        size="sm"
                        onClick={() =>
                          run(() =>
                            person(
                              r.author,
                              r.pid ? undefined : id,
                              r.pid ? id : undefined,
                            ),
                          )
                        }
                      >
                        Автор и меры
                      </Button>
                    ) : (
                      info.reveal && (
                        <Button
                          size="sm"
                          onClick={() =>
                            open(
                              "Установить автора",
                              <>
                                <p>
                                  Причина и ваш аккаунт будут записаны в журнал.
                                </p>
                                <Reason
                                  submit={(why) =>
                                    person(id, id, undefined, why)
                                  }
                                />
                              </>,
                            )
                          }
                        >
                          Установить автора
                        </Button>
                      )
                    )}
                    <Button
                      size="sm"
                      variant="destructive"
                      onClick={() =>
                        confirm(
                          "Удалить материал?",
                          "Это действие необратимо.",
                          () =>
                            act(r.pid ? "removeComment" : "removePost", { id }),
                        )
                      }
                    >
                      Удалить
                    </Button>
                  </div>
                </>
              )}
              {tab === "reports" && (
                <>
                  <strong>
                    {r.status} ·{" "}
                    {
                      (
                        {
                          profile: "Профиль",
                          post: "Публикация",
                          comment: "Комментарий",
                          group: "Сообщество",
                        } as R
                      )[r.kind]
                    }
                  </strong>
                  <p>{r.reason}</p>
                  <button
                    className="accent text-left"
                    onClick={() =>
                      go(
                        r.kind === "profile"
                          ? "profile/" + r.target
                          : r.kind === "group"
                            ? "group/" + r.slug
                            : "post/" + (r.pid || r.target),
                      )
                    }
                  >
                    Открыть материал
                  </button>
                  <small>{r.target}</small>
                  {["Новая", "На рассмотрении"].includes(r.status) && (
                    <div className="row flex-wrap">
                      {["На рассмотрении", "Решена", "Отклонена"]
                        .filter((s) => s !== r.status)
                        .map((status) => (
                          <Button
                            key={status}
                            size="sm"
                            variant="secondary"
                            onClick={() =>
                              run(() => act("admin.report", { id, status }))
                            }
                          >
                            {status}
                          </Button>
                        ))}
                    </div>
                  )}
                </>
              )}
              {["warnings", "bans", "appeals"].includes(tab) && (
                <>
                  <button
                    className="text-left"
                    onClick={() => run(() => person(r.uid))}
                  >
                    <b>{r.name}</b> · {sanctionText(r)}
                  </button>
                  <p>{r.reason}</p>
                  <small>Модератор · {r.moderator || "аккаунт удалён"}</small>
                  {tab === "appeals" ? (
                    <>
                      <b>Апелляция</b>
                      <p>{r.body}</p>
                      {r.result ? (
                        <p>{r.result}</p>
                      ) : (
                        <div className="row">
                          {[true, false].map((accept) => (
                            <Button
                              key={String(accept)}
                              onClick={() =>
                                reason("Ответ на апелляцию", "admin.resolve", {
                                  id,
                                  accept,
                                })
                              }
                            >
                              {accept ? "Принять" : "Отклонить"}
                            </Button>
                          ))}
                        </div>
                      )}
                    </>
                  ) : (
                    !r.revoked &&
                    (!r.ends || Date.parse(r.ends) > Date.now()) &&
                    (info.admin || r.kind !== "permanent") && (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() =>
                          reason("Отменить меру", "admin.revoke", { id })
                        }
                      >
                        Отменить
                      </Button>
                    )
                  )}
                </>
              )}
              {tab === "invites" && (
                <p>
                  {r.label} ·{" "}
                  {r.used
                    ? "Использован"
                    : Date.parse(r.expires) < Date.now()
                      ? "Истёк"
                      : "до " + fmt(r.expires)}
                </p>
              )}
              {tab === "log" && (
                <>
                  <b>{r.action}</b>
                  {r.name || "Системная операция"}
                  <p>{r.detail}</p>
                  <small>{r.target}</small>
                </>
              )}
              {r.created && <small>{fmt(r.created)}</small>}
            </section>
          );
        })
      )}
      <div className="row">
        {offset > 0 && <Button onClick={() => load(offset - 30)}>Назад</Button>}
        {more && <Button onClick={() => load(offset + 30)}>Далее</Button>}
      </div>
    </>
  );
}
