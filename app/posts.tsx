"use client";
import { useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import {
  ArrowLeft,
  ArrowRight,
  Bookmark,
  Check,
  ChevronLeft,
  ChevronRight,
  Ellipsis,
  Flag,
  Heart,
  ImagePlus,
  MessageCircle,
  PenLine,
  Pin,
  Send,
  Trash2,
  VenetianMask,
  X,
} from "lucide-react";
import {
  ago,
  api,
  Avatar,
  Button,
  Empty,
  IconBtn,
  Loading,
  Toggle,
  upload,
  url,
  useApp,
  type R,
} from "./ui";
import { warning, reasons } from "@/lib/options";
import { cohortRoute } from "@/lib/cohort";

export function Report({ kind, id }: { kind: string; id: string }) {
  const { run, mutate, close } = useApp();
  const [reason, set] = useState<string>(reasons[0]),
    [text, write] = useState("");
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        run(async () => {
          await mutate(
            "report",
            { kind, id, reason, text },
            "Жалоба отправлена",
          );
          close();
        });
      }}
    >
      <select
        aria-label="Причина жалобы"
        value={reason}
        onChange={(e) => set(e.target.value)}
      >
        {reasons.map((r) => (
          <option key={r}>{r}</option>
        ))}
      </select>
      <textarea
        placeholder="Дополнительные сведения"
        maxLength={600}
        value={text}
        onChange={(e) => write(e.target.value)}
      />
      <Button type="submit">Отправить жалобу</Button>
    </form>
  );
}
export function Editor({
  post,
  gid,
  study = false,
  anon = false,
  pick = false,
}: {
  post?: R;
  gid?: string;
  study?: boolean;
  anon?: boolean;
  pick?: boolean;
}) {
  const { info, run, close, mutate, toast, go, route } = useApp();
  const [body, set] = useState<string>(post?.body || ""),
    [images, update] = useState<string[]>(post?.images || []);
  const [group, select] = useState(
      post?.study_group || study ? "study" : post?.gid || gid || "",
    ),
    [hidden, hide] = useState(post ? !post.author : anon);
  const [progress, busy] = useState("");
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (pick) input.current?.click();
  }, [pick]);
  const choices = info.mine.filter(
    (g: R) => !g.staff_only || g.role !== "member",
  );
  const g = choices.find((g: R) => g.id === group);
  const mayHide = info.settings.allow_anon && (!g || g.anon);
  const code = group === "study" ? post?.study_group || info.me.cohort : null;
  function attach(files: File[]) {
    run(async () => {
      if (files.length + images.length > 10)
        throw Error("Можно прикрепить до 10 фотографий");
      try {
        for (const [i, file] of files.entries()) {
          busy("Загрузка " + (i + 1) + " из " + files.length);
          const { mid } = await upload(file);
          update((old) => [...old, mid]);
        }
      } finally {
        busy("");
      }
    });
  }
  function shift(i: number, d: number) {
    const a = [...images];
    a.splice(i + d, 0, ...a.splice(i, 1));
    update(a);
  }
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        run(async () => {
          busy("Публикуем…");
          try {
            const res = await mutate("publish", {
              pid: post?.id,
              body,
              images,
              anon: hidden,
              gid: code ? null : group || null,
              study_group: code,
            });
            close();
            toast(
              res.pending
                ? "Отправлено на проверку"
                : post
                  ? "Изменения сохранены"
                  : "Запись опубликована",
            );
            if (
              !post &&
              !res.pending &&
              route !== "feed" &&
              route !== "group/" + g?.slug &&
              !code
            )
              go("feed");
            if (!post && code && route !== cohortRoute(code))
              go(cohortRoute(code));
          } finally {
            busy("");
          }
        });
      }}
    >
      <div className="row">
        <Avatar p={hidden ? null : info.me} />
        <div className="min-w-0 flex-1">
          <strong>{hidden ? "Аноним" : info.me.name}</strong>
          {!post && (
            <select
              aria-label="Место публикации"
              className="plain"
              value={group}
              onChange={(e) => {
                select(e.target.value);
                if (
                  choices.find((g: R) => g.id === e.target.value)?.anon ===
                  false
                )
                  hide(false);
              }}
            >
              <option value="">Личная лента</option>
              <option value="study">Моя группа · {info.me.cohort}</option>
              {choices.map((g: R) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>
      {code && (
        <small>
          Запись увидят студенты, указавшие {code} в профиле. Группу каждый
          указывает сам.
          {hidden
            ? " В небольшой группе вас могут узнать по содержанию."
            : info.me.hide_cohort
              ? " Публикация от своего имени покажет вашу связь с группой."
              : ""}
        </small>
      )}
      <textarea
        aria-label="Текст записи"
        className="composeText"
        value={body}
        onChange={(e) => set(e.target.value)}
        placeholder="Что у тебя нового?"
        maxLength={5000}
        rows={4}
      />
      <div className="flex flex-wrap gap-2">
        {images.map((mid, i) => (
          <div key={mid} className="preview">
            <img alt={"Вложение " + (i + 1)} src={url(mid)} />
            <div>
              {i > 0 && (
                <IconBtn title="Левее" onClick={() => shift(i, -1)}>
                  <ArrowLeft />
                </IconBtn>
              )}
              <IconBtn
                title="Убрать фото"
                onClick={() => update(images.filter((x) => x !== mid))}
              >
                <X />
              </IconBtn>
              {i < images.length - 1 && (
                <IconBtn title="Правее" onClick={() => shift(i, 1)}>
                  <ArrowRight />
                </IconBtn>
              )}
            </div>
          </div>
        ))}
      </div>
      <input
        hidden
        ref={input}
        type="file"
        multiple
        accept="image/jpeg,image/png,image/webp"
        onChange={(e) => {
          attach(Array.from(e.target.files || []));
          e.target.value = "";
        }}
      />
      <div className="row justify-between">
        <Button
          variant="secondary"
          disabled={!!progress || images.length >= 10}
          onClick={() => input.current?.click()}
        >
          <ImagePlus size={19} />
          Добавить фото
        </Button>
        <small>{images.length} / 10 · до 10 МБ</small>
      </div>
      {!post && mayHide && (
        <Toggle label="Опубликовать анонимно" value={hidden} onChange={hide} />
      )}
      {hidden && (
        <p className="notice">
          {warning}. Проверьте, не выдают ли вас текст и фотографии.
        </p>
      )}
      {g?.approval && g.role === "member" && (
        <small>Публикацию сначала проверит руководство сообщества.</small>
      )}
      <Button
        disabled={!!progress || (!body.trim() && !images.length)}
        type="submit"
      >
        {progress || (post ? "Сохранить" : "Опубликовать")}
      </Button>
    </form>
  );
}
export function Composer() {
  const { info, open } = useApp();
  return (
    <div className="card composer row">
      <Avatar p={info.me} size={40} />
      <button
        className="grow text-left muted"
        onClick={() => open("Новая публикация", <Editor />)}
      >
        Что у тебя нового?
      </button>
      <IconBtn
        title="Прикрепить фото"
        onClick={() => open("Новая публикация", <Editor pick />)}
      >
        <ImagePlus size={22} />
      </IconBtn>
      {info.settings.allow_anon && (
        <IconBtn
          title="Опубликовать анонимно"
          onClick={() => open("Новая публикация", <Editor anon />)}
        >
          <VenetianMask size={24} />
        </IconBtn>
      )}
    </div>
  );
}
function Gallery({
  images,
  start = 0,
  full = false,
}: {
  images: string[];
  start?: number;
  full?: boolean;
}) {
  const [i, set] = useState(start);
  const { open } = useApp();
  const touch = useRef(0);
  useEffect(() => {
    if (!full) return;
    const fn = (e: KeyboardEvent) => {
      if (e.key === "ArrowLeft") set((a) => Math.max(0, a - 1));
      if (e.key === "ArrowRight")
        set((a) => Math.min(a + 1, images.length - 1));
    };
    window.addEventListener("keydown", fn);
    return () => window.removeEventListener("keydown", fn);
  }, [full, images.length]);
  const index = Math.min(i, images.length - 1);
  const img = (
    <img
      key={images[index]}
      loading={start ? "lazy" : "eager"}
      alt={"Фото " + (index + 1)}
      src={url(images[index])}
    />
  );
  return (
    <div
      className={"gallery " + (full ? "full" : "")}
      onTouchStart={(e) => (touch.current = e.touches[0].clientX)}
      onTouchEnd={(e) => {
        const d = e.changedTouches[0].clientX - touch.current;
        if (Math.abs(d) > 45)
          set(Math.max(0, Math.min(index - Math.sign(d), images.length - 1)));
      }}
    >
      {full ? (
        img
      ) : (
        <button
          className="photo"
          aria-label="Открыть фотографию"
          onClick={() =>
            open(
              "Фотографии",
              <Gallery images={images} start={index} full />,
              true,
            )
          }
        >
          {img}
        </button>
      )}
      {images.length > 1 && (
        <>
          <span className="counter">
            {index + 1} / {images.length}
          </span>
          {index > 0 && (
            <IconBtn
              title="Предыдущее фото"
              className="prev"
              onClick={() => set(index - 1)}
            >
              <ChevronLeft />
            </IconBtn>
          )}
          {index < images.length - 1 && (
            <IconBtn
              title="Следующее фото"
              className="next"
              onClick={() => set(index + 1)}
            >
              <ChevronRight />
            </IconBtn>
          )}
          <div className="dots">
            {images.map((m, j) => (
              <span key={m} className={j === index ? "current" : ""} />
            ))}
          </div>
        </>
      )}
    </div>
  );
}
function Comments({ p }: { p: R }) {
  const { info, refresh, go, run, open, toast } = useApp();
  const [list, set] = useState<R[]>(),
    [reply, to] = useState<R>(),
    [body, write] = useState("");
  const input = useRef<HTMLInputElement>(null);
  async function load() {
    set((await api("comments", { id: p.id })).list);
  }
  useEffect(() => {
    load().catch((e) => toast(e.message));
  }, [p.id, p.comments]);
  return (
    <div className="stack comments">
      {!list ? (
        <Loading />
      ) : !list.length ? (
        <Empty>Комментариев пока нет</Empty>
      ) : (
        list.map((c) => (
          <div key={c.id} className="row items-start">
            <button onClick={() => go("profile/" + c.author)}>
              <Avatar p={c} size={34} />
            </button>
            <div className="grow min-w-0">
              <b>{c.name}</b> <small>{ago(c.created)}</small>
              {c.parent && (
                <p className="muted text-xs">
                  В ответ на «
                  {list.find((x) => x.id === c.parent)?.body.slice(0, 60) ||
                    "…"}
                  »
                </p>
              )}
              <p className="prose">{c.body}</p>
              <div className="row mt-1 text-xs muted">
                {p.comments_on !== false && (
                  <button
                    onClick={() => {
                      to(c);
                      input.current?.focus();
                    }}
                  >
                    Ответить
                  </button>
                )}
                {(info.me.id === c.author || p.manages || info.staff) && (
                  <button
                    onClick={() =>
                      run(async () => {
                        await api("removeComment", { id: c.id });
                        await load();
                        await refresh();
                      })
                    }
                  >
                    Удалить
                  </button>
                )}
                {info.me.id !== c.author && (
                  <button
                    onClick={() =>
                      open(
                        "Жалоба на комментарий",
                        <Report kind="comment" id={c.id} />,
                      )
                    }
                  >
                    Пожаловаться
                  </button>
                )}
              </div>
            </div>
          </div>
        ))
      )}
      {reply && (
        <button className="row muted" onClick={() => to(undefined)}>
          Ответ для {reply.name}
          <X size={15} />
        </button>
      )}
      {p.comments_on === false ? (
        <small>Комментарии отключены</small>
      ) : (
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault();
            run(async () => {
              await api("comment", { id: p.id, parent: reply?.id, body });
              write("");
              to(undefined);
              await load();
              await refresh();
            });
          }}
        >
          <input
            aria-label="Комментарий"
            placeholder="Написать комментарий…"
            maxLength={1500}
            ref={input}
            value={body}
            onChange={(e) => write(e.target.value)}
          />
          <Button
            size="icon"
            aria-label="Отправить"
            type="submit"
            disabled={!body.trim()}
          >
            <Send size={18} />
          </Button>
        </form>
      )}
    </div>
  );
}
export function Post({ p }: { p: R }) {
  const { info, route, mutate, open, run, go, close, confirm, toast } =
    useApp();
  const [comments, show] = useState(route.startsWith("post/"));
  const author = p.author ? p : null;
  function menu() {
    open(
      "Публикация",
      <div className="stack menu">
        {p.mine && (!p.study_group || p.study_group === info.me.cohort) && (
          <button
            onClick={() => open("Изменить публикацию", <Editor post={p} />)}
          >
            <PenLine />
            Редактировать
          </button>
        )}
        {p.manages && !p.pending && (
          <button
            onClick={() =>
              run(async () => {
                await mutate("pin", { id: p.id });
                close();
              })
            }
          >
            <Pin />
            {p.pinned ? "Открепить" : "Закрепить"}
          </button>
        )}
        {!p.mine && (
          <button
            onClick={() =>
              open("Жалоба на публикацию", <Report kind="post" id={p.id} />)
            }
          >
            <Flag />
            Пожаловаться
          </button>
        )}
        {(p.mine || p.manages || info.staff) && (
          <button
            className="red"
            onClick={() =>
              confirm(
                "Удалить запись?",
                "Вместе с ней удалятся фотографии и комментарии.",
                async () => {
                  await mutate("removePost", { id: p.id });
                  if (route.startsWith("post/")) go("feed");
                },
              )
            }
          >
            <Trash2 />
            Удалить
          </button>
        )}
      </div>,
    );
  }
  return (
    <article className="card post">
      <div className="row posthead">
        <button disabled={!author} onClick={() => go("profile/" + p.author)}>
          <Avatar p={author} size={44} />
        </button>
        <div className="grow min-w-0">
          <div className="byline">
            <button
              disabled={!author}
              onClick={() => go("profile/" + p.author)}
            >
              {p.name || "Аноним"}
            </button>
            {(p.community || p.study_group) && (
              <>
                <ChevronRight size={15} />
                <button
                  className="accent truncate"
                  onClick={() =>
                    go(
                      p.study_group
                        ? cohortRoute(p.study_group)
                        : "group/" + p.slug,
                    )
                  }
                >
                  {p.study_group || p.community}
                </button>
              </>
            )}
          </div>
          <small title={new Date(p.created).toLocaleString("ru-RU")}>
            {ago(p.created)}
            {p.edited ? " · изменено" : ""}
            {p.pinned ? " · закреплено" : ""}
          </small>
        </div>
        <IconBtn title="Действия с записью" onClick={menu}>
          <Ellipsis />
        </IconBtn>
      </div>
      {p.body && <p className="prose caption">{p.body}</p>}
      {!!p.images.length && <Gallery images={p.images} />}
      {p.pending ? (
        <div className="row py-4">
          <small>На проверке</small>
          {p.manages && (
            <Button
              size="sm"
              onClick={() => run(() => mutate("approve", { id: p.id }))}
            >
              <Check />
              Одобрить
            </Button>
          )}
        </div>
      ) : (
        <div className="actions row">
          <motion.button
            whileTap={{ scale: 0.88 }}
            aria-pressed={p.liked}
            aria-label="Нравится"
            className={p.liked ? "liked" : ""}
            onClick={() =>
              run(() => mutate("like", { id: p.id, off: p.liked }))
            }
          >
            <Heart fill={p.liked ? "currentColor" : "none"} />
            {p.likes}
          </motion.button>
          <button
            aria-expanded={comments}
            aria-label="Комментарии"
            onClick={() => show(!comments)}
          >
            <MessageCircle />
            {p.comments}
          </button>
          <IconBtn
            title="Поделиться"
            onClick={() =>
              run(async () => {
                const link = location.origin + "/#post/" + p.id;
                if (navigator.share) await navigator.share({ url: link });
                else {
                  await navigator.clipboard.writeText(link);
                  toast("Ссылка скопирована");
                }
              })
            }
          >
            <Send />
          </IconBtn>
          <IconBtn
            title={p.saved ? "Убрать из закладок" : "Сохранить"}
            className={"ml-auto " + (p.saved ? "accent" : "")}
            onClick={() =>
              run(() =>
                mutate(
                  "save",
                  { id: p.id, off: p.saved },
                  p.saved ? "Убрано из закладок" : "Запись сохранена",
                ),
              )
            }
          >
            <Bookmark fill={p.saved ? "currentColor" : "none"} />
          </IconBtn>
        </div>
      )}
      {comments && !p.pending && <Comments p={p} />}
    </article>
  );
}
