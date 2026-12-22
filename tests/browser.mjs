import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { chromium } from "playwright-core";
import next from "next";
import env from "@next/env";
process.env.NODE_ENV = "development";
env.loadEnvConfig(process.cwd(), true);
if (process.env.DATABASE_URL)
  throw Error("Тест предназначен только для локального режима");
process.env.SVOI_TEST = "1";
process.env.SVOI_DEMO = "1";
const hostname = "127.0.0.1",
  port = 3198,
  base = "http://" + hostname + ":" + port;
const app = next({ dev: true, webpack: true, hostname, port });
const handle = app.getRequestHandler();
const server = createServer((req, res) => handle(req, res));
const original = console.log;
let lastCode;
const errors = [];
let browser;
try {
  await app.prepare();
  assert.ok(!process.env.DATABASE_URL);
  console.log = (...args) => {
    if (typeof args[0] === "string" && args[0].includes("СВОИ. Код для"))
      lastCode = args[0].slice(-8);
    else if (!/ (GET|POST) /.test(String(args[0]))) original(...args);
  };
  await new Promise((ok, fail) =>
    server.once("error", fail).listen(port, hostname, ok),
  );
  browser = await chromium.launch({
    channel: process.env.CHROME_CHANNEL || "chrome",
  });
  const button = (p, name) => p.getByRole("button", { name, exact: true });
  async function register(n, width) {
    const page = await browser.newPage({
      viewport: { width, height: 844 },
      hasTouch: width < 500,
    });
    page.setDefaultTimeout(15000);
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(base, { timeout: 60000 });
    await page.locator("article").first().waitFor({ timeout: 40000 });
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth),
      width,
    );
    if (n === 1) {
      await button(page, "Следующее фото").first().click();
      await page.getByText("2 / 3").first().waitFor();
      await button(page, "Открыть фотографию").first().click();
      await page.keyboard.press("Escape");
    }
    await button(page, "Настройки").first().click();
    await button(page, "Выйти из аккаунта").click();
    await button(page, "Зарегистрироваться").click();
    await page
      .locator("[name=name]")
      .fill(n === 1 ? "Олег Первый" : "Вера Вторая");
    await page.locator("[name=nick]").fill("tester" + n);
    await page.locator("[name=cohort]").fill(n === 1 ? "тест 23" : "ТЕСТ-23");
    await page.locator("[name=email]").fill("student" + n + "@example.org");
    await page.locator("[name=password]").fill(randomBytes(18).toString("hex"));
    if (n === 1)
      await page.locator("[name=image]").setInputFiles("demo/faces2.webp");
    lastCode = null;
    await button(page, "Получить код").click();
    await page.locator("[name=code]").waitFor();
    assert.ok(lastCode, "Код регистрации не получен");
    await page.locator("[name=code]").fill(lastCode);
    await button(page, "Создать аккаунт").click();
    await page.locator("article").first().waitFor();
    return page;
  }
  const first = await register(1, 390);
  const second = await register(2, 1366);
  original("Две независимые регистрации через формы прошли");
  await button(first, "Создать пост").click();
  await first.getByPlaceholder("Что у тебя нового?").fill("Тест на мобильном");
  await first
    .locator("input[type=file]")
    .setInputFiles(["demo/more3.webp", "demo/more0.webp"]);
  await first.locator(".preview").nth(1).waitFor();
  await button(first, "Левее").click();
  await button(first, "Опубликовать").click();
  await first.getByText("Тест на мобильном", { exact: true }).waitFor();
  await second.reload();
  const card = second.locator("article").first();
  await card.getByText("Тест на мобильном").waitFor();
  await button(card, "Нравится").click();
  await card.locator("[aria-pressed=true]").waitFor();
  await button(card, "Комментарии").click();
  await card.getByPlaceholder("Написать комментарий…").fill("Проверено");
  await button(card, "Отправить").click();
  await card.getByText("Проверено").waitFor();
  await button(card, "Олег Первый").click();
  await button(second.locator("main"), "Подписаться").click();
  await button(second.locator("main"), "Отписаться").waitFor();
  await button(first, "Опубликовать анонимно").click();
  await first.getByPlaceholder("Что у тебя нового?").fill("Анонимная запись");
  await first.getByText(/Ваша личность будет скрыта/).waitFor();
  await button(first, "Опубликовать").click();
  await first.getByText("Анонимная запись", { exact: true }).waitFor();
  await second.goto(base + "#feed");
  await second.getByText("Анонимная запись", { exact: true }).waitFor();
  assert.equal(await card.getByText("Аноним", { exact: true }).count(), 1);
  await button(first, "Группы").click();
  const main = first.locator("main");
  await main.getByPlaceholder("Найти группу по шифру").fill("тест23");
  await main.getByText("ТЕСТ-23", { exact: true }).click();
  await main.getByText("Вера Вторая", { exact: true }).waitFor();
  await button(main, "Написать").click();
  await first
    .getByPlaceholder("Что у тебя нового?")
    .fill("Встречаемся в холле");
  await button(first, "Опубликовать").click();
  await main.getByText("Встречаемся в холле", { exact: true }).waitFor();
  await button(second, "Группы").click();
  await second.locator("main").getByText("ТЕСТ-23", { exact: true }).click();
  await second
    .locator("main")
    .getByText("Встречаемся в холле", { exact: true })
    .waitFor();
  assert.equal(
    await first.evaluate(() => document.documentElement.scrollWidth),
    390,
  );
  await button(first, "Группы").click();
  await button(main, "Сообщества").click();
  await button(first, "Создать").click();
  await first.locator("[name=name]").fill("Клуб тестирования");
  await first.locator("[name=slug]").fill("test_group");
  await first.getByRole("switch", { name: "Вступление по заявкам" }).click();
  await button(first.getByRole("dialog"), "Создать").click();
  await first.getByRole("heading", { name: "Клуб тестирования" }).waitFor();
  await button(second, "Поиск").click();
  const search = second.locator("main input[type=search]");
  await search.fill("Клуб тестирования");
  await search.press("Enter");
  await second
    .locator("main")
    .getByText("Клуб тестирования", { exact: true })
    .click();
  await button(second.locator("main"), "Подать заявку").click();
  await button(second.locator("main"), "Отменить заявку").waitFor();
  await first.reload();
  await button(first, "Принять").click();
  await first.getByText(/2 участника/).waitFor();
  await second.reload();
  await button(second.locator("main"), "Выйти").waitFor();
  await button(first, "Настройки").click();
  await button(first, "Светлое").click();
  assert.equal(await first.locator("html").getAttribute("data-theme"), "light");
  assert.ok(!errors.length, errors.join("\n"));
  const bad = await second.request.post(base + "/api", {
    headers: { origin: "https://example.invalid", "x-svoi": "1" },
    data: { action: "page", route: "feed" },
  });
  assert.equal(bad.status(), 403);
  original(
    "Мобильная публикация, две фотографии, реакции, подписка, комментарий, анонимность, учебная группа, поиск, закрытое сообщество, тема, CSRF — успешно",
  );
} catch (e) {
  console.error(e.message, errors);
  for (const page of browser?.contexts().flatMap((c) => c.pages()) || [])
    console.error((await page.locator("body").innerText()).slice(0, 1250));
  process.exitCode = 1;
} finally {
  console.log = original;
  await browser?.close();
  server.closeAllConnections();
  server.close();
  await app.close();
  process.exit(process.exitCode || 0);
}
