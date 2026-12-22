"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  Bell,
  Bookmark,
  ChevronRight,
  Ellipsis,
  House,
  Plus,
  Search,
  Settings,
  ShieldCheck,
  UserRound,
  UsersRound,
} from "lucide-react";
import { MotionConfig } from "framer-motion";
import { cohortRoute } from "@/lib/cohort";
import {
  api,
  AppContext,
  Avatar,
  Button,
  Empty,
  IconBtn,
  Loading,
  Logo,
  Modal,
  useApp,
  type R,
} from "./ui";
import {
  Guard,
  LegalLinks,
  Settings as Preferences,
  SignIn,
  Status,
} from "./account";
import {
  Cohort,
  Group,
  GroupRow,
  Groups,
  Notifications,
  PersonRow,
  Profile,
  SearchBox,
  SearchPage,
} from "./social";
import { Composer, Editor, Post } from "./posts";
import { Admin } from "./admin";

function Navigation() {
  const { info, go, open, route } = useApp();
  const kind = route.split("/")[0],
    me = info.me;
  const links = [
    { name: "Лента", Icon: House, to: "feed" },
    { name: "Поиск", Icon: Search, to: "search" },
    { name: "Группы", Icon: UsersRound, to: "groups" },
    { name: "Уведомления", Icon: Bell, to: "notifications" },
    { name: "Закладки", Icon: Bookmark, to: "saved" },
    { name: "Профиль", Icon: UserRound, to: "profile/" + me.id },
    ...(info.staff
      ? [{ name: "Модерация", Icon: ShieldCheck, to: "admin" }]
      : []),
    { name: "Настройки", Icon: Settings, to: "settings" },
  ];
  const bell = !!info.unread && (
    <span className="badge">{info.unread > 99 ? "99+" : info.unread}</span>
  );
  function link({ name, Icon, to }: (typeof links)[number]) {
    const current = to.split("/")[0];
    const active =
      kind === current ||
      (current === "feed" && kind === "subscriptions") ||
      (current === "groups" && (kind === "group" || kind === "cohort")) ||
      (current === "profile" && kind === "photos");
    return (
      <button
        aria-label={name}
        title={name}
        aria-current={active ? "page" : undefined}
        key={to}
        className={active ? "active" : ""}
        onClick={() => go(to)}
      >
        <Icon />
        <span className="navname">{name}</span>
        {to === "notifications" && bell}
      </button>
    );
  }
  const create = () => open("Новая публикация", <Editor />);
  return (
    <>
      <aside className="left">
        <div className="rail">
          <button className="brand" onClick={() => go("feed")}>
            <Logo />
          </button>
          <nav>{links.map(link)}</nav>
          <Button className="create" aria-label="Создать пост" onClick={create}>
            <Plus size={22} />
            <span>Создать пост</span>
          </Button>
          <button
            className="self row text-left"
            aria-label="Мой аккаунт"
            onClick={() => go("settings")}
          >
            <Avatar p={me} size={40} />
            <div className="min-w-0 grow">
              <strong className="block truncate">{me.name}</strong>
              <small>@{me.nick}</small>
            </div>
            <Ellipsis size={19} />
          </button>
        </div>
      </aside>
      <header className="mobile">
        <button onClick={() => go("feed")}>
          <Logo />
        </button>
        <div className="row">
          {info.staff && (
            <IconBtn title="Модерация" onClick={() => go("admin")}>
              <ShieldCheck />
            </IconBtn>
          )}
          <IconBtn title="Закладки" onClick={() => go("saved")}>
            <Bookmark />
          </IconBtn>
          <IconBtn
            title="Уведомления"
            className="relative"
            onClick={() => go("notifications")}
          >
            <Bell />
            {bell}
          </IconBtn>
          <IconBtn title="Настройки" onClick={() => go("settings")}>
            <Settings />
          </IconBtn>
        </div>
      </header>
      <nav className="bottom mobile">
        {links.slice(0, 2).map(link)}
        <button className="new" onClick={create} aria-label="Создать пост">
          <Plus />
        </button>
        {link(links[2])}
        {link(links[5])}
      </nav>
    </>
  );
}
function Right() {
  const { info, go } = useApp();
  return (
    <aside className="right">
      <div className="stack">
        <SearchBox />
        <section className="card sidebox">
          <div className="row justify-between">
            <h2>Моя группа</h2>
            <button
              className="more"
              onClick={() => go(cohortRoute(info.me.cohort))}
            >
              {info.me.cohort}
              <ChevronRight size={15} />
            </button>
          </div>
          {info.classmates?.map((p: R) => (
            <PersonRow key={p.id} p={p} showNick />
          ))}
          {!info.classmates?.length && (
            <small>
              Пока никто из одногруппников не указал эту группу открыто.
            </small>
          )}
          <button className="more" onClick={() => go("groups")}>
            Все учебные группы <ChevronRight size={15} />
          </button>
        </section>
        {info.suggested?.length > 0 && (
          <section className="card sidebox">
            <div className="row justify-between">
              <h2>Сообщества</h2>
              <button className="more" onClick={() => go("groups/communities")}>
                Все <ChevronRight size={15} />
              </button>
            </div>
            {info.suggested.map((g: R) => (
              <GroupRow compact g={g} key={g.id} />
            ))}
          </section>
        )}
        <div className="sidefoot">
          <LegalLinks />
          <p>СВОИ. · Твоё место. Твои люди.</p>
        </div>
      </div>
    </aside>
  );
}
function Content({ more }: { more: () => void }) {
  const { data, go, route } = useApp();
  const key = route.split("/")[0];
  const titles: R = {
    saved: "Закладки",
    anon: "Мои анонимные записи",
    post: "Публикация",
    status: "Ограничения и апелляции",
  };
  return (
    <>
      {titles[key] && <h1>{titles[key]}</h1>}
      {["feed", "subscriptions"].includes(key) && (
        <>
          <div className="heading">
            <h1>Лента</h1>
            <div className="tabs">
              <button
                className={key === "feed" ? "active" : ""}
                onClick={() => go("feed")}
              >
                Для всех
              </button>
              <button
                className={key === "subscriptions" ? "active" : ""}
                onClick={() => go("subscriptions")}
              >
                Подписки
              </button>
            </div>
          </div>
          <Composer />
        </>
      )}
      {(key === "profile" || key === "photos") && <Profile />}
      {key === "settings" && <Preferences />}
      {key === "groups" && <Groups />}
      {key === "cohort" && <Cohort />}
      {key === "group" && <Group />}
      {key === "search" && <SearchPage />}
      {key === "notifications" && <Notifications />}
      {key === "status" && <Status />}
      {key === "admin" && <Admin />}
      {data.posts?.map((p: R) => (
        <Post key={p.id} p={p} />
      ))}
      {data.posts?.length === 0 && key !== "search" && (
        <Empty>
          {key === "subscriptions"
            ? "Здесь появятся записи ваших подписок. Найдите друзей или вступите в сообщество."
            : key === "saved"
              ? "Сохраняйте интересные записи в закладки"
              : data.group?.closed && !data.group?.role
                ? "Вступите в сообщество, чтобы увидеть записи"
                : "Пока нет публикаций"}
        </Empty>
      )}
      {data.more && (
        <Button variant="secondary" onClick={more}>
          Показать ещё
        </Button>
      )}
    </>
  );
}
type Pop = { title: string; node: ReactNode; wide?: boolean };
export default function App() {
  const [boot, setBoot] = useState<R>(),
    [info, setInfo] = useState<R>(),
    [data, setData] = useState<R>(),
    [error, fail] = useState(""),
    [route, setRoute] = useState("feed");
  const [modal, pop] = useState<Pop>(),
    [msg, message] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const generation = useRef(0),
    working = useRef(false),
    started = useRef(false),
    count = useRef(0);
  function toast(s: string) {
    message(s);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => message(""), 3800);
  }
  function run(cb: () => Promise<unknown>) {
    if (working.current) {
      toast("Дождитесь завершения операции");
      return;
    }
    working.current = true;
    cb()
      .catch((e) => {
        if (e.name !== "AbortError") toast(e.message);
      })
      .finally(() => {
        working.current = false;
      });
  }
  function open(title: string, node: ReactNode, wide = false) {
    pop({ title, node, wide });
  }
  function close() {
    pop(undefined);
  }
  function confirm(title: string, body: string, cb: () => Promise<unknown>) {
    open(
      title,
      <>
        <p>{body}</p>
        <Button
          variant="destructive"
          onClick={() =>
            run(async () => {
              await cb();
              close();
            })
          }
        >
          Подтвердить
        </Button>
      </>,
    );
  }
  async function refresh(next = false, append = false) {
    const current = location.hash.slice(1) || "feed";
    const version = ++generation.current;
    if (next) {
      close();
      setData(undefined);
      setRoute(current);
      window.scrollTo(0, 0);
      count.current = 0;
    }
    fail("");
    try {
      const i = await api("overview");
      if (version !== generation.current) return;
      setInfo(i);
      if (i.banned || (i.role !== "student" && !i.staff)) {
        close();
        return;
      }
      const chunks = append
        ? [count.current]
        : Array.from(
            { length: Math.max(1, Math.ceil(count.current / 6)) },
            (_, j) => j * 6,
          );
      const pages = await Promise.all(
        chunks.map((offset) => api("page", { route: current, offset })),
      );
      if (version !== generation.current) return;
      const d = pages[0];
      if (d.posts) {
        const items = [
          ...(append ? data?.posts || [] : []),
          ...pages.flatMap((p) => p.posts),
        ];
        d.posts = [...new Map(items.map((p) => [p.id, p])).values()];
        count.current = d.posts.length;
        d.more = pages.at(-1)?.more;
      }
      setData(d);
    } catch (e: any) {
      if (version !== generation.current) return;
      if (e.message === "Войдите в аккаунт") {
        setInfo(undefined);
        setBoot({ ...(await api("boot")), session: false });
        close();
      } else fail(e.message);
    }
  }
  async function mutate(action: string, b: R = {}, msg?: string) {
    const r = await api(action, b);
    await refresh();
    if (msg) toast(msg);
    return r;
  }
  function go(path: string) {
    close();
    if (location.hash === "#" + path) void refresh(true);
    else location.hash = path;
  }
  useEffect(() => {
    document.documentElement.dataset.theme =
      localStorage.getItem("theme") || "dark";
    if (!started.current) {
      started.current = true;
      api("boot")
        .then((r) => {
          setBoot(r);
          if (r.session) return refresh(true);
        })
        .catch((e) => fail(e.message));
      if ("serviceWorker" in navigator && process.env.NODE_ENV === "production")
        navigator.serviceWorker
          .register("/sw.js")
          .catch(() => toast("Не удалось включить автономный режим"));
    }
    const change = () => void refresh(true);
    const key = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        go("search");
      }
    };
    window.addEventListener("hashchange", change);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("hashchange", change);
      window.removeEventListener("keydown", key);
    };
  }, []);
  useEffect(() => {
    if (!info) return;
    const h = setInterval(async () => {
      if (document.visibilityState === "visible")
        try {
          const i = await api("overview");
          if (
            info.banned !== i.banned ||
            i.role !== info.role ||
            i.me.id !== info.me.id ||
            i.staff !== info.staff
          )
            location.reload();
          else setInfo(i);
        } catch (e) {
          if (e instanceof Error && e.message === "Войдите в аккаунт")
            location.reload();
        }
    }, 45000);
    return () => clearInterval(h);
  }, [info]);
  const problem = (
    <div className="card pad stack">
      <p role="alert">{error}</p>
      <Button onClick={() => (info ? refresh(true) : location.reload())}>
        Повторить
      </Button>
      {info && <button onClick={() => go("feed")}>Вернуться в ленту</button>}
    </div>
  );
  return (
    <MotionConfig reducedMotion="user">
      <AppContext.Provider
        value={{
          info: info || {},
          data: data || {},
          open,
          close,
          run,
          go,
          route,
          mutate,
          refresh,
          toast,
          confirm,
        }}
      >
        {!info ? (
          error ? (
            <div className="auth">{problem}</div>
          ) : boot && !boot.session ? (
            <SignIn boot={boot} />
          ) : (
            <div className="initial">
              <Logo />
              <Loading />
            </div>
          )
        ) : info.banned || (info.role !== "student" && !info.staff) ? (
          <Guard />
        ) : (
          <div className="layout">
            <Navigation />
            <main className="stack">
              {error ? (
                problem
              ) : !data ? (
                <Loading />
              ) : (
                <Content
                  key={route}
                  more={() => run(() => refresh(false, true))}
                />
              )}
            </main>
            <Right />
          </div>
        )}
        {modal && <Modal key={modal.title} modal={modal} />}
        {msg && (
          <div role="status" className="toast">
            {msg}
          </div>
        )}
      </AppContext.Provider>
    </MotionConfig>
  );
}
