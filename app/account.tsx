"use client";
import { useState, type FormEvent } from "react";
import {
  ArrowLeft,
  Check,
  LockKeyhole,
  LogOut,
  ShieldCheck,
} from "lucide-react";
import {
  api,
  Button,
  Logo,
  Picture,
  Toggle,
  useApp,
  type R,
  Reason,
  fmt,
  Empty,
} from "./ui";
import { punishments } from "@/lib/options";
import { useEffect } from "react";

function Details({ value = {} }: { value?: R }) {
  const { info } = useApp();
  return (
    <>
      <label>
        Имя и фамилия
        <input
          required
          name="name"
          autoComplete="name"
          defaultValue={value.name}
          placeholder="Иван Петров"
          minLength={3}
          maxLength={70}
          pattern=".* .+"
        />
      </label>
      <div className="grid grid-cols-2 gap-3">
        <label>
          Никнейм
          <input
            required
            name="nick"
            defaultValue={value.nick}
            placeholder="ivan_p"
            pattern="[a-zA-Z0-9_]{3,24}"
            title="От 3 до 24 латинских букв, цифр или знаков _"
          />
        </label>
        <label>
          Учебная группа
          <input
            required
            name="cohort"
            list="cohort-options"
            defaultValue={value.cohort}
            placeholder="ИС-23"
            maxLength={30}
          />
        </label>
      </div>
      <datalist id="cohort-options">
        {info?.cohorts?.map((c: R) => (
          <option key={c.code} value={c.code} />
        ))}
      </datalist>
      <small>
        Укажите шифр своей группы, например ИС-23. По нему вы найдёте
        одногруппников.
      </small>
    </>
  );
}
export function SignIn({ boot }: { boot: R }) {
  const { run, toast } = useApp();
  const [mode, set] = useState("login"),
    [sent, send] = useState(""),
    [busy, wait] = useState(false);
  const signup = mode === "signup",
    login = mode === "login";
  function change(s: string) {
    set(s);
    send("");
  }
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    run(async () => {
      wait(true);
      try {
        const b = Object.fromEntries(form.entries());
        if (!login && !sent) {
          const { local } = await api("code", {
            email: b.email,
            purpose: mode,
          });
          send(
            local
              ? "Код выведен в терминале локального сервера"
              : "Проверьте почту. Код действует 10 минут.",
          );
          return;
        }
        await api(mode, b);
        const f = form.get("image") as File;
        if (signup && f?.size) {
          try {
            const photo = await api("upload", {}, f);
            await api("editProfile", {
              name: b.name,
              nick: b.nick,
              cohort: b.cohort,
              avatar: photo.mid,
              cover: null,
              bio: "",
              private: false,
              hide_cohort: false,
            });
          } catch {
            toast("Аккаунт создан. Загрузите аватар в профиле.");
            await new Promise((r) => setTimeout(r, 2200));
          }
        }
        location.replace("/");
        location.reload();
      } finally {
        wait(false);
      }
    });
  }
  return (
    <div className="auth">
      <section className="card stack">
        <Logo />
        <p className="muted">Твоё место. Твои люди.</p>
        <h1>
          {login ? "Вход" : signup ? "Регистрация" : "Восстановление пароля"}
        </h1>
        <form key={mode} className="stack" onSubmit={submit}>
          {signup && (
            <>
              <Details />
              <label>
                Аватар · по желанию
                <input
                  name="image"
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                />
              </label>
              {boot.mode === "invite" && (
                <label>
                  Приглашение
                  <input name="invite" required />
                </label>
              )}
            </>
          )}
          <label>
            Электронная почта
            <input
              type="email"
              name="email"
              autoComplete="email"
              required
              readOnly={!!sent}
            />
          </label>
          <label>
            {mode === "reset" ? "Новый пароль" : "Пароль"}
            <input
              name="password"
              autoComplete={login ? "current-password" : "new-password"}
              type="password"
              minLength={10}
              maxLength={100}
              placeholder="Не менее 10 символов"
              required
            />
          </label>
          {sent && (
            <>
              <p className="notice">{sent}</p>
              <label>
                Код подтверждения
                <input
                  name="code"
                  required
                  autoComplete="one-time-code"
                  inputMode="numeric"
                  pattern="[0-9]{8}"
                />
              </label>
              <button type="button" className="accent" onClick={() => send("")}>
                Запросить новый код
              </button>
            </>
          )}
          <Button disabled={busy} type="submit">
            {busy
              ? "Подождите…"
              : login
                ? "Войти"
                : !sent
                  ? "Получить код"
                  : signup
                    ? "Создать аккаунт"
                    : "Сменить пароль"}
          </Button>
        </form>
        {login ? (
          <>
            <button className="accent" onClick={() => change("reset")}>
              Забыли пароль?
            </button>
            {boot.mode !== "closed" && (
              <Button variant="secondary" onClick={() => change("signup")}>
                Зарегистрироваться
              </Button>
            )}
            {boot.demo && (
              <button
                className="muted"
                onClick={() =>
                  run(async () => {
                    await api("demo");
                    location.reload();
                  })
                }
              >
                Открыть демо
              </button>
            )}
          </>
        ) : (
          <button className="row" onClick={() => change("login")}>
            <ArrowLeft size={16} />
            Ко входу
          </button>
        )}
        <LegalLinks />
      </section>
    </div>
  );
}
export async function logout() {
  await api("logout");
  location.hash = "";
  location.reload();
}
export function Guard() {
  const { info, run } = useApp(),
    [config, set] = useState<R>(),
    [code, write] = useState("");
  return (
    <div className="auth">
      <section className="card stack">
        <Logo />
        {info.banned ? (
          <>
            <h1>Аккаунт заблокирован</h1>
            <Status />
            <DeleteAccount />
          </>
        ) : (
          <>
            <h1>Двухфакторная защита</h1>
            {info.setup && !config ? (
              <Button onClick={() => run(async () => set(await api("factor")))}>
                Подключить аутентификатор
              </Button>
            ) : (
              <>
                {config && (
                  <>
                    <p>
                      Добавьте этот ключ в приложение для одноразовых кодов.
                    </p>
                    <img
                      width={210}
                      alt="QR-код аутентификатора"
                      src={config.qr}
                    />
                    <code className="break-all">{config.secret}</code>
                  </>
                )}
                <form
                  className="stack"
                  onSubmit={(e) => {
                    e.preventDefault();
                    run(async () => {
                      await api("factor", { code });
                      location.reload();
                    });
                  }}
                >
                  <input
                    aria-label="Код из приложения"
                    pattern="[0-9]{6}"
                    inputMode="numeric"
                    required
                    placeholder="Код из приложения"
                    value={code}
                    onChange={(e) => write(e.target.value)}
                  />
                  <Button type="submit">Подтвердить</Button>
                </form>
              </>
            )}
          </>
        )}
        <Button variant="ghost" onClick={() => run(logout)}>
          Выйти
        </Button>
      </section>
    </div>
  );
}
export function EditProfile() {
  const {
    info: { me },
    run,
    close,
    mutate,
  } = useApp();
  const [p, set] = useState<R>(me);
  const update = (k: string, v: unknown) => set((old) => ({ ...old, [k]: v }));
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        const fields = Object.fromEntries(new FormData(e.currentTarget));
        run(async () => {
          await mutate(
            "editProfile",
            { ...p, ...fields },
            "Изменения сохранены",
          );
          close();
        });
      }}
    >
      <Details value={me} />
      <label>
        О себе
        <textarea name="bio" defaultValue={me.bio} maxLength={500} />
      </label>
      {["avatar", "cover"].map((k, i) => (
        <Picture
          key={k}
          label={i ? "Обложка" : "Аватар"}
          value={p[k]}
          set={(v) => update(k, v)}
        />
      ))}
      <Toggle
        label="Скрыть группу в профиле и меня в списке студентов"
        value={p.hide_cohort}
        onChange={(v) => update("hide_cohort", v)}
      />
      <Toggle
        label="Личные записи видны только мне"
        value={p.private}
        onChange={(v) => update("private", v)}
      />
      <small>
        Записи в группах, сообществах и анонимные записи остаются в своих
        лентах.
      </small>
      <Button type="submit">Сохранить</Button>
    </form>
  );
}
export function sanctionText(s: R) {
  return (
    (punishments as R)[s.kind] +
    (s.revoked
      ? " · отменено"
      : s.ends
        ? Date.parse(s.ends) <= Date.now()
          ? " · истекло"
          : " · до " + fmt(s.ends)
        : "")
  );
}
export function Status() {
  const { open, close, toast } = useApp();
  const [items, set] = useState<R[]>();
  async function load() {
    set((await api("status")).items);
  }
  useEffect(() => {
    load().catch((e) => toast(e.message));
  }, []);
  return (
    <div className="stack">
      {items?.length === 0 && <Empty>Предупреждений и ограничений нет</Empty>}
      {items?.map((s) => (
        <div key={s.id} className="box stack">
          <strong>{sanctionText(s)}</strong>
          <small>{fmt(s.created)}</small>
          <p>{s.reason}</p>
          {s.body ? (
            <p className="notice">
              {s.result
                ? "Ответ на апелляцию • " + s.result
                : "Апелляция на рассмотрении"}
            </p>
          ) : (
            !s.revoked && (
              <Button
                variant="secondary"
                onClick={() =>
                  open(
                    "Апелляция",
                    <Reason
                      label="Отправить"
                      placeholder="Почему вы не согласны?"
                      submit={async (body) => {
                        await api("appeal", { id: s.id, body });
                        await load();
                        close();
                      }}
                    />,
                  )
                }
              >
                Подать апелляцию
              </Button>
            )
          )}
        </div>
      ))}
    </div>
  );
}
function DeleteAccount() {
  const { info, open } = useApp();
  if (info.demo || info.role !== "student") return null;
  return (
    <button
      className="red text-left"
      onClick={() =>
        open(
          "Удалить аккаунт?",
          <>
            <p>
              Исчезнут все ваши записи, комментарии и созданные вами сообщества
              с их содержимым. Введите УДАЛИТЬ для подтверждения.
            </p>
            <Reason
              placeholder="УДАЛИТЬ"
              label="Удалить навсегда"
              submit={async (confirm) => {
                await api("deleteAccount", { confirm });
                location.hash = "";
                location.reload();
              }}
            />
          </>,
        )
      }
    >
      Удалить аккаунт
    </button>
  );
}
export function LegalLinks() {
  const { open } = useApp();
  return (
    <div className="legal">
      <button
        onClick={() =>
          open(
            "Правила сообщества",
            <>
              <p>
                Публикуйте свои работы или материалы с разрешения авторов.
                Спросите согласие людей на фото. Не публикуйте личные данные,
                чужие переписки или интимные материалы.
              </p>
              <p>
                Запрещены травля, угрозы, унижение, спам и выдача себя за
                другого человека. Эти правила действуют и для анонимных записей.
              </p>
              <p>
                При нарушениях отправьте жалобу через меню записи. Решения
                модератора можно обжаловать в настройках аккаунта.
              </p>
            </>,
          )
        }
      >
        Правила
      </button>
      <span>·</span>
      <button
        onClick={() =>
          open(
            "Конфиденциальность",
            <>
              <p>
                Сеть доступна зарегистрированным участникам. Им видны ваше имя,
                никнейм, профиль и публикации в доступных им лентах. Группу и
                личные записи можно скрыть в профиле.
              </p>
              <p>
                Почта нужна для входа и восстановления. В рабочей версии адрес
                передаётся Supabase и почтовому сервису Resend. Для сессии
                используется защищённый cookie. Фотографии хранятся без исходных
                метаданных.
              </p>
              <p>
                Анонимные записи не содержат публичной ссылки на аккаунт. Текст,
                фото и ваши комментарии могут выдать вас. Уполномоченные
                сотрудники могут установить автора с записью причины в журнале.
              </p>
              <p>
                Удалить профиль и публикации можно в настройках. Журналы
                модерации и текст жалоб могут сохраняться до года. Вопросы можно
                направить администрации техникума.
              </p>
            </>,
          )
        }
      >
        Конфиденциальность
      </button>
    </div>
  );
}
export function Settings() {
  const { info, open, go, run, mutate, data } = useApp();
  const [theme, set] = useState(localStorage.getItem("theme") || "dark");
  return (
    <div className="stack">
      <h1>Настройки</h1>
      <section className="card pad stack">
        <Button
          variant="secondary"
          onClick={() => open("Мой профиль", <EditProfile />)}
        >
          Профиль и приватность
        </Button>
        <strong>Оформление</strong>
        <div className="row flex-wrap">
          {["dark", "light", "system"].map((t, i) => (
            <Button
              size="sm"
              key={t}
              variant={theme === t ? "default" : "secondary"}
              onClick={() => {
                localStorage.setItem("theme", t);
                document.documentElement.dataset.theme = t;
                set(t);
              }}
            >
              {theme === t && <Check size={16} />}
              {["Тёмное", "Светлое", "Системное"][i]}
            </Button>
          ))}
        </div>
        <button className="row" onClick={() => go("anon")}>
          <LockKeyhole />
          Мои анонимные записи
        </button>
        <button className="row" onClick={() => go("status")}>
          <ShieldCheck />
          Ограничения и апелляции
        </button>
        {data.blocks?.map((b: R) => (
          <div key={b.id} className="row justify-between">
            {b.name}
            <Button
              variant="secondary"
              size="sm"
              onClick={() =>
                run(() => mutate("block", { id: b.id, off: true }))
              }
            >
              Разблокировать
            </Button>
          </div>
        ))}
        <LegalLinks />
        {info.demo && (
          <p className="notice">
            Локальная демонстрация. Выйдите, чтобы создать свой аккаунт. Не
            используйте здесь настоящие персональные данные.
          </p>
        )}
        <button className="row" onClick={() => run(logout)}>
          <LogOut />
          Выйти из аккаунта
        </button>
        <DeleteAccount />
      </section>
    </div>
  );
}
