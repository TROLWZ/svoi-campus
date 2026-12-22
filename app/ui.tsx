"use client";
import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import {
  X,
  VenetianMask,
  Camera,
  AudioLines,
  Ghost,
  Orbit,
  UsersRound,
  ImagePlus,
  LoaderCircle,
} from "lucide-react";
import * as Switch from "@radix-ui/react-switch";
import * as Dialog from "@radix-ui/react-dialog";
import { Button } from "@/components/ui/button";
export { Button };
export type R = Record<string, any>;
export async function api(
  action: string,
  params: R = {},
  file?: File,
): Promise<R> {
  let response;
  try {
    response = await fetch("/api", {
      method: "POST",
      headers: {
        "X-Svoi": "1",
        "Content-Type": file ? "application/octet-stream" : "application/json",
      },
      body: file || JSON.stringify({ ...params, action }),
    });
  } catch {
    throw Error("Нет связи с сервером. Проверьте подключение.");
  }
  const data = await response
    .json()
    .catch(() => ({ error: "Не удалось получить ответ сервера" }));
  if (!response.ok) throw Error(data.error || "Ошибка сервера");
  return data;
}
export const url = (id: string) => "/api?id=" + id;
export const fmt = (s: string) =>
  new Date(s).toLocaleString("ru-RU", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
export function ago(s: string) {
  const min = Math.max(0, Math.floor((Date.now() - Date.parse(s)) / 60000));
  return min < 1
    ? "Только что"
    : min < 60
      ? min + " мин назад"
      : min < 1440
        ? Math.floor(min / 60) + " ч назад"
        : fmt(s);
}
export const plural = (n: number, one: string, few: string, many: string) =>
  n +
  " " +
  (n % 100 >= 11 && n % 100 <= 14
    ? many
    : n % 10 === 1
      ? one
      : n % 10 >= 2 && n % 10 <= 4
        ? few
        : many);
export const AppContext = createContext<{
  info: R;
  route: string;
  data: R;
  open: (title: string, node: ReactNode, wide?: boolean) => void;
  close: () => void;
  go: (route: string) => void;
  refresh: () => Promise<void>;
  toast: (s: string) => void;
  run: (cb: () => Promise<unknown>) => void;
  mutate: (action: string, b?: R, msg?: string) => Promise<R>;
  confirm: (title: string, body: string, cb: () => Promise<unknown>) => void;
}>(null!);
export const useApp = () => useContext(AppContext);
export function Logo() {
  return (
    <span className="logo">
      СВОИ<span>.</span>
    </span>
  );
}
export function Avatar({ p, size = 42 }: { p?: R | null; size?: number }) {
  const Icon =
    ({ inside: Ghost, photo: Camera, music: AudioLines, events: Orbit } as R)[
      p?.slug
    ] || UsersRound;
  return (
    <span
      aria-hidden
      className={"avatar " + (!p ? "masked" : p.slug ? "club " + p.slug : "")}
      style={{ width: size, height: size, fontSize: size * 0.38 }}
    >
      {p?.avatar ? (
        <img src={url(p.avatar)} alt="" />
      ) : !p ? (
        <VenetianMask size={size * 0.63} />
      ) : p.slug ? (
        <Icon size={size * 0.55} />
      ) : (
        p.name?.charAt(0)
      )}
    </span>
  );
}
export function IconBtn({
  title,
  children,
  onClick,
  className = "",
  disabled = false,
}: {
  title: string;
  children: ReactNode;
  onClick: () => void;
  className?: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      title={title}
      aria-label={title}
      className={"iconbtn " + className}
      onClick={onClick}
    >
      {children}
    </button>
  );
}
export function Toggle({
  label,
  value,
  onChange,
}: {
  label: string;
  value: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className="row justify-between">
      {label}
      <Switch.Root
        className="switch"
        checked={value}
        onCheckedChange={onChange}
      >
        <Switch.Thumb />
      </Switch.Root>
    </label>
  );
}
export function Modal({
  modal,
}: {
  modal: { title: string; node: ReactNode; wide?: boolean };
}) {
  const { close } = useApp();
  return (
    <Dialog.Root
      open
      onOpenChange={(v) => {
        if (!v) close();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="overlay" />
        <Dialog.Content
          className={"modal stack " + (modal.wide ? "wide" : "")}
          aria-describedby={undefined}
        >
          <div className="row justify-between">
            <Dialog.Title>{modal.title}</Dialog.Title>
            <Dialog.Close asChild>
              <button aria-label="Закрыть" className="iconbtn">
                <X />
              </button>
            </Dialog.Close>
          </div>
          {modal.node}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty">{children}</div>;
}
export function Loading() {
  return (
    <div role="status" aria-label="Загрузка" className="stack">
      <div className="skeleton h-18" />
      <div className="skeleton h-96" />
    </div>
  );
}
export function Picture({
  label,
  value,
  set,
}: {
  label: string;
  value?: string;
  set: (id: string | null) => void;
}) {
  const { run } = useApp();
  const [busy, wait] = useState(false);
  return (
    <div className="row">
      {value && (
        <img
          className="size-12 rounded-lg object-cover"
          alt={label}
          src={url(value)}
        />
      )}
      <label className="btn secondary normal row cursor-pointer relative">
        {busy ? (
          <LoaderCircle className="animate-spin" />
        ) : (
          <ImagePlus size={18} />
        )}
        {label}
        <input
          aria-label={label}
          disabled={busy}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="absolute inset-0 w-full opacity-0 cursor-pointer"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f)
              run(async () => {
                wait(true);
                try {
                  set((await upload(f)).mid);
                } finally {
                  wait(false);
                }
              });
          }}
        />
      </label>
      {value && (
        <IconBtn title="Убрать" onClick={() => set(null)}>
          <X />
        </IconBtn>
      )}
    </div>
  );
}
export async function upload(f: File) {
  if (
    f.size > 10485760 ||
    !["image/jpeg", "image/png", "image/webp"].includes(f.type)
  )
    throw Error("Выберите JPEG, PNG или WebP до 10 МБ");
  return api("upload", {}, f);
}
export function FetchList({
  action,
  b,
  children,
}: {
  action: string;
  b: R;
  children: (items: R[]) => ReactNode;
}) {
  const { info } = useApp();
  const [items, set] = useState<R[]>();
  const [error, setError] = useState("");
  useEffect(() => {
    api(action, b)
      .then((r) => set(r.list))
      .catch((e) => setError(e.message));
  }, [info]);
  return items ? (
    items.length ? (
      children(items)
    ) : (
      <Empty>Пока никого нет</Empty>
    )
  ) : (
    error || <Loading />
  );
}
export function Reason({
  submit,
  label = "Подтвердить",
  placeholder = "Укажите причину",
}: {
  submit: (s: string) => Promise<unknown>;
  label?: string;
  placeholder?: string;
}) {
  const { run } = useApp();
  const [text, set] = useState("");
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => submit(text));
      }}
    >
      <textarea
        aria-label={placeholder}
        placeholder={placeholder}
        value={text}
        onChange={(e) => set(e.target.value)}
        minLength={3}
        maxLength={700}
        required
      />
      <Button type="submit">{label}</Button>
    </form>
  );
}
