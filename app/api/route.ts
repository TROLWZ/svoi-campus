import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  authenticate,
  sendCode,
  Problem,
  check,
  throttle,
} from "../../server/auth";
import { local, demo, required, tx } from "../../server/db";
import { dispatch } from "../../server/router";
const headers = {
  "Cache-Control": "private, no-store",
  "Cross-Origin-Resource-Policy": "same-origin",
};
const cookie = local ? "svoi" : "__Host-svoi";
function json(data: unknown, token?: string) {
  const res = NextResponse.json(data, { headers });
  if (token !== undefined)
    res.cookies.set(cookie, token || "out", {
      httpOnly: true,
      secure: !local,
      sameSite: "lax",
      path: "/",
      maxAge: 2592000,
    });
  return res;
}
async function body(req: NextRequest, max: number) {
  const chunks: Buffer[] = [];
  let size = 0;
  const reader = req.body?.getReader();
  check(reader, "Пустой запрос", 400);
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    check(size <= max, "Слишком большой файл или запрос", 413);
    chunks.push(Buffer.from(value));
  }
  return Buffer.concat(chunks);
}
async function request(req: NextRequest) {
  const host = req.headers.get("host") || "";
  if (local)
    check(
      /^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host),
      "Локальный запуск доступен только на этом компьютере",
    );
  const token = req.cookies.get(cookie)?.value || "";
  if (req.method === "GET") {
    check(/^[0-9a-f]{64}$/.test(token), "Войдите в аккаунт", 401);
    const file = await dispatch(token, "media", {
      id: req.nextUrl.searchParams.get("id"),
    });
    check(file instanceof Uint8Array);
    return new Response(file as BodyInit, {
      headers: { ...headers, "Content-Type": "image/webp" },
    });
  }
  const origin = local ? "http://" + host : required("APP_ORIGIN");
  check(
    req.headers.get("origin") === origin && req.headers.get("x-svoi") === "1",
    "Проверьте адрес приложения",
  );
  const ip = process.env.TRUSTED_IP_HEADER
    ? req.headers.get(process.env.TRUSTED_IP_HEADER) || "shared"
    : "shared";
  const file = req.headers.get("content-type") === "application/octet-stream";
  const raw = await body(req, file ? 10 * 1024 * 1024 : 50000);
  const b = file
    ? { action: "upload" }
    : z.record(z.string(), z.unknown()).parse(JSON.parse(raw.toString()));
  const action = z.string().max(40).parse(b.action);
  if (action === "boot") {
    const mode = await tx((db) => db.one("select registration from platform"));
    if (!token && demo)
      return json({ session: true }, await authenticate("demo", {}));
    return json({
      session: !!token && token !== "out",
      demo,
      mode: mode?.registration,
    });
  }
  if (["signup", "reset", "login", "code", "demo"].includes(action)) {
    await throttle("auth:" + action + ip, action === "code" ? 12 : 40, 600);
    if (action === "code") return json(await sendCode(b));
    return json({ ok: true }, await authenticate(action, b));
  }
  if (action === "logout" && (!token || token === "out")) return json({}, "");
  check(token && token !== "out", "Войдите в аккаунт", 401);
  check(/^[0-9a-f]{64}$/.test(token), "Войдите в аккаунт", 401);
  await throttle("api:" + token, 240, 60);
  return json(
    await dispatch(token, action, b, file ? raw : undefined),
    ["logout", "deleteAccount"].includes(action) ? "" : undefined,
  );
}
async function handle(req: NextRequest) {
  try {
    return await request(req);
  } catch (e: any) {
    if (e instanceof Problem) return jsonError(e.message, e.status);
    if (e instanceof z.ZodError || e instanceof SyntaxError)
      return jsonError("Проверьте поля формы и длину текста", 400);
    if (e.code === "23505")
      return jsonError(
        "Такая запись уже существует. Проверьте уникальность данных.",
        409,
      );
    if (e.code === "23503") return jsonError("Запись недоступна", 404);
    console.error("СВОИ.", e.code || e.name, local ? e.message : "");
    return jsonError("Ошибка сервера. Попробуйте ещё раз.", 500);
  }
}
function jsonError(error: string, status: number) {
  return NextResponse.json({ error }, { status, headers });
}
export { handle as POST, handle as GET };
