import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MEETUP_SEED } from "../src/db/seedData.js";
import {
  accountOwner,
  createTestApp,
  createTestDb,
  IMAGES,
  newMeetup,
  tokenOwner,
} from "./helpers.js";

type Headers = Record<string, string>;
const app = createTestApp();
const get = (path: string, headers: Headers = {}) => request(app).get(path).set(headers);
const post = (path: string, body: object, headers: Headers = {}) =>
  request(app).post(path).set(headers).send(body);
const del = (path: string, headers: Headers = {}) => request(app).delete(path).set(headers);
const ids = (res: request.Response) => res.body.meetups.map((m: { id: string }) => m.id);

let owner: Headers;
beforeEach(async () => {
  owner = await tokenOwner(app);
});

describe("GET /meetups", () => {
  it("gives a guest the first 6 of 12 meetups by date", async () => {
    const res = await get("/meetups");
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ page: 1, perPage: 6, totalItems: 12, totalPages: 2 });
    expect(ids(res)).toEqual(["m-01", "m-02", "m-03", "m-04", "m-05", "m-06"]);
  });

  it("returns exactly the documented fields, with a full image URL", async () => {
    const [first] = (await get("/meetups")).body.meetups;
    expect(Object.keys(first).sort()).toEqual(
      ["id", "title", "description", "category", "date", "city", "coverImage", "isOwn"].sort(),
    );
    expect(first).toMatchObject({
      city: "Онлайн",
      coverImage: `${IMAGES}/covers/m-01.webp`,
      isOwn: false,
    });
  });

  it("has nothing after the last page", async () => {
    expect((await get("/meetups?page=2")).body.meetups).toHaveLength(6);
    const past = await get("/meetups?page=9");
    expect(past.status).toBe(200);
    expect(past.body).toMatchObject({ meetups: [], totalItems: 12 });
  });

  it.each([
    ["frontend", 4],
    ["backend", 3],
    ["ai", 3],
    ["devops", 2],
    ["design", 0],
    ["nope", 0],
  ])("filters by the category %s", async (category, total) => {
    const res = await get(`/meetups?category=${category}`);
    expect(res.body.totalItems).toBe(total);
    for (const meetup of res.body.meetups) {
      expect(meetup.category).toBe(category);
    }
  });

  it("searches in any case, also in Cyrillic, together with the category", async () => {
    expect((await get("/meetups?search=DOCKER")).body.totalItems).toBe(1);
    const res = await get(`/meetups?search=${encodeURIComponent("  БЕЗ БОЛЮ ")}`);
    expect(res.body.meetups[0].title).toBe("TypeScript без болю: типи, які допомагають");
    expect((await get("/meetups?search=docker&category=frontend")).body.totalItems).toBe(0);
  });

  it.each(["%", "_", "\\"])("treats %s in a search as text", async (char) => {
    expect((await get(`/meetups?search=${encodeURIComponent(char)}`)).body.totalItems).toBe(0);
  });

  it("puts own meetups in the order by date", async () => {
    const { id } = (await post("/meetups", newMeetup, owner)).body;
    expect(ids(await get("/meetups?perPage=24", owner)).at(-1)).toBe(id);
  });

  it("treats empty parameters as not set and ignores unknown ones", async () => {
    const res = await get("/meetups?category=&search=&page=&perPage=&x=1");
    expect(res.body).toMatchObject({ page: 1, perPage: 6, totalItems: 12 });
  });

  it.each([
    ["page=0", "page", "Сторінка — ціле число від 1"],
    ["page=1e3", "page", "Сторінка — ціле число від 1"],
    ["perPage=25", "perPage", "Кількість на сторінці — ціле число від 1 до 24"],
  ])("returns 400 for %s", async (query, field, message) => {
    const res = await get(`/meetups?${query}`);
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ message, errors: { [field]: [message] } });
  });

  it("returns 400 for a repeated parameter", async () => {
    const res = await get("/meetups?page=1&page=2");
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ message: "Параметр запиту не може повторюватися" });
  });

  it("treats an unknown token as a guest", async () => {
    const res = await get("/meetups", { Authorization: "Bearer undefined" });
    expect(res.status).toBe(200);
    expect(res.body.totalItems).toBe(12);
  });
});

describe("GET /meetups/:id", () => {
  it("returns the meetup or 404", async () => {
    expect((await get("/meetups/m-01")).body.id).toBe("m-01");
    for (const id of ["m-99", "%ZZ"]) {
      expect((await get(`/meetups/${id}`)).status).toBe(404);
    }
    expect((await get("/meetups/m-99")).body).toEqual({ message: "Мітап не знайдено" });
  });
});

describe("POST /meetups", () => {
  it("creates a meetup with the default cover", async () => {
    const res = await post("/meetups", newMeetup, owner);
    expect(res.status).toBe(201);
    expect(res.body).toEqual({
      id: expect.any(String),
      ...newMeetup,
      coverImage: `${IMAGES}/covers/default.webp`,
      isOwn: true,
    });
    expect((await get(`/meetups/${res.body.id}`, owner)).body).toEqual(res.body);
  });

  it("does not let a client set the image", async () => {
    const res = await post("/meetups", { ...newMeetup, coverImage: "x" }, owner);
    expect(res.status).toBe(400);
    expect(res.body).toEqual({
      message: "Невідоме поле: coverImage",
      errors: { coverImage: ["Невідоме поле: coverImage"] },
    });
  });

  it("is visible only to its author", async () => {
    const other = await tokenOwner(app);
    const { id } = (await post("/meetups", newMeetup, owner)).body;
    expect((await get("/meetups", owner)).body.totalItems).toBe(13);
    for (const headers of [other, {}]) {
      expect((await get("/meetups", headers)).body.totalItems).toBe(12);
      expect((await get(`/meetups/${id}`, headers)).status).toBe(404);
    }
    expect((await del(`/meetups/${id}`, other)).status).toBe(404);
  });

  it("returns 401 without an owner, before validation", async () => {
    const res = await post("/meetups", {});
    expect(res.status).toBe(401);
    expect(res.body).toEqual({ message: "Потрібна авторизація" });
  });

  it("returns 409 for a title the author can see, in any case", async () => {
    const title = "typescript БЕЗ болю: типи, які допомагають";
    const seed = await post("/meetups", { ...newMeetup, title }, owner);
    expect(seed.status).toBe(409);
    expect(seed.body).toEqual({ message: "Мітап з такою назвою вже існує" });
    await post("/meetups", newMeetup, owner);
    expect((await post("/meetups", newMeetup, owner)).status).toBe(409);
    expect((await post("/meetups", newMeetup, await tokenOwner(app))).status).toBe(201);
  });

  it.each([
    ["title", " 1234 ", "Назва — від 5 до 100 символів"],
    ["description", "коротко", "Опис — від 20 до 1000 символів"],
    ["category", "nope", "Оберіть категорію"],
    ["date", "2020-01-01", "Дата не може бути в минулому"],
    ["date", "2099-02-30", "Дата у форматі РРРР-ММ-ДД"],
    ["city", " К ", "Місто — від 2 до 50 символів"],
    ["city", null, "Місто — від 2 до 50 символів"],
  ])("returns 400 for %s = %j", async (field, value, message) => {
    const res = await post("/meetups", { ...newMeetup, [field]: value }, owner);
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ message, errors: { [field]: [message] } });
  });

  it("reports every invalid field", async () => {
    const res = await post("/meetups", { ...newMeetup, title: "", city: "" }, owner);
    expect(Object.keys(res.body.errors).sort()).toEqual(["city", "title"]);
  });

  it("returns 400 for broken JSON and a non-object", async () => {
    const broken = await request(app).post("/meetups").set(owner).type("json").send('{"title": ');
    expect(broken.status).toBe(400);
    expect(broken.body).toEqual({ message: "Некоректний JSON у тілі запиту" });
    expect((await post("/meetups", [], owner)).status).toBe(400);
  });

  it("allows 100 meetups, then 409", async () => {
    for (let i = 1; i <= 100; i += 1) {
      const res = await post("/meetups", { ...newMeetup, title: `Мітап номер ${i}` }, owner);
      expect(res.status).toBe(201);
    }
    const res = await post("/meetups", newMeetup, owner);
    expect(res.status).toBe(409);
    expect(res.body).toEqual({ message: "Можна створити не більше 100 мітапів" });
  });
});

describe("DELETE /meetups/:id", () => {
  it.each([
    ["a token", tokenOwner],
    ["an account", accountOwner],
  ])("deletes an own meetup with %s", async (_name, createOwner) => {
    const headers = await createOwner(app);
    const { id } = (await post("/meetups", newMeetup, headers)).body;
    expect((await del(`/meetups/${id}`, headers)).status).toBe(204);
    expect((await get(`/meetups/${id}`, headers)).status).toBe(404);
  });

  it("returns 403 for the initial meetups, 401 for a guest, 404 for a missing one", async () => {
    const res = await del("/meetups/m-01", owner);
    expect(res.status).toBe(403);
    expect(res.body).toEqual({ message: "Видаляти можна лише власні мітапи" });
    expect((await del("/meetups/m-01")).status).toBe(401);
    expect((await del("/meetups/m-99", owner)).status).toBe(404);
  });
});

describe("dates of the initial meetups", () => {
  afterEach(() => {
    vi.useRealTimers();
  });
  const at = (iso: string) => vi.useFakeTimers({ toFake: ["Date"], now: new Date(iso) });

  it("stay as in the seed while they are far enough ahead", async () => {
    at("2027-02-18T10:00:00Z");
    const res = await get("/meetups?perPage=24");
    expect(res.body.meetups.map((m: { date: string }) => m.date)).toEqual(
      MEETUP_SEED.map((m) => m.date),
    );
  });

  it.each(["2027-02-19T10:00:00Z", "2027-08-10T10:00:00Z", "2030-01-01T10:00:00Z"])(
    "move ahead by whole weeks on %s, in the same order",
    async (now) => {
      at(now);
      const fresh = createTestApp({ db: createTestDb() });
      const { meetups } = (await request(fresh).get("/meetups?perPage=24")).body as {
        meetups: { id: string; date: string }[];
      };
      expect(meetups.map((m) => m.id)).toEqual(MEETUP_SEED.map((m) => m.id));
      const days = (Date.parse(meetups[0]?.date as string) - Date.parse(now.slice(0, 10))) / 864e5;
      expect(days).toBeGreaterThanOrEqual(14);
      expect(days).toBeLessThan(21);
      const shifts = meetups.map(
        (m, i) => (Date.parse(m.date) - Date.parse(MEETUP_SEED[i]?.date as string)) / 864e5,
      );
      expect(new Set(shifts).size).toBe(1);
      expect((shifts[0] as number) % 7).toBe(0);
    },
  );

  it("does not move the meetups of owners", async () => {
    at("2027-01-10T10:00:00Z");
    const account = await accountOwner(app);
    const { id } = (await post("/meetups", { ...newMeetup, date: "2027-01-10" }, account)).body;
    at("2027-01-11T10:00:00Z");
    expect((await get(`/meetups/${id}`, account)).body.date).toBe("2027-01-10");
  });
});
