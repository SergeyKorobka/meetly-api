import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MEETUP_SEED } from "../src/db/seedData.js";
import {
  accountOwner,
  createTestApp,
  createTestDb,
  IMAGES,
  offlineMeetup,
  onlineMeetup,
  tokenOwner,
} from "./helpers.js";

type Headers = Record<string, string>;
const app = createTestApp();
const get = (path: string, headers: Headers = {}) => request(app).get(path).set(headers);
const post = (path: string, body: object, headers: Headers = {}) =>
  request(app).post(path).set(headers).send(body);
const patch = (path: string, body: object, headers: Headers = {}) =>
  request(app).patch(path).set(headers).send(body);
const del = (path: string, headers: Headers = {}) => request(app).delete(path).set(headers);
const ids = (res: request.Response) => res.body.meetups.map((m: { id: string }) => m.id);

let owner: Headers;
beforeEach(async () => {
  owner = await tokenOwner(app);
});

describe("GET /meetups", () => {
  it("gives a guest the first 6 of 20 meetups by date", async () => {
    const res = await get("/meetups");
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ page: 1, perPage: 6, totalItems: 20, totalPages: 4 });
    expect(ids(res)).toEqual(["m-01", "m-02", "m-03", "m-04", "m-05", "m-06"]);
  });

  it("returns images as full URLs and isOwn false", async () => {
    const [first] = (await get("/meetups")).body.meetups;
    expect(first).toMatchObject({
      coverImage: `${IMAGES}/covers/m-01.webp`,
      speaker: { avatar: `${IMAGES}/avatars/olena-koval.webp` },
      seatsLeft: 124,
      isOwn: false,
    });
    expect(first).not.toHaveProperty("ownerId");
  });

  it("has 2 meetups on the last page and none after it", async () => {
    expect((await get("/meetups?page=4")).body.meetups).toHaveLength(2);
    const past = await get("/meetups?page=9");
    expect(past.status).toBe(200);
    expect(past.body).toMatchObject({ meetups: [], totalItems: 20 });
  });

  it("filters by category and format together", async () => {
    expect((await get("/meetups?category=frontend")).body.totalItems).toBe(4);
    const both = await get("/meetups?category=frontend&format=online&perPage=24");
    for (const meetup of both.body.meetups) {
      expect(meetup).toMatchObject({ category: "frontend", format: "online" });
    }
    expect((await get("/meetups?category=nope")).body).toMatchObject({
      totalItems: 0,
      totalPages: 0,
    });
  });

  it("searches in any case, also in Cyrillic", async () => {
    expect((await get("/meetups?search=KUBERNETES")).body.totalItems).toBe(1);
    const res = await get(`/meetups?search=${encodeURIComponent("  БЕЗ БОЛЮ ")}`);
    expect(res.body.meetups[0].title).toBe("TypeScript без болю: типи, які допомагають");
  });

  it.each(["%", "_", "\\"])("treats %s in a search as text", async (char) => {
    expect((await get(`/meetups?search=${encodeURIComponent(char)}`)).body.totalItems).toBe(0);
  });

  it("sorts by price both ways, ties by id", async () => {
    const prices = async (sort: string) =>
      (await get(`/meetups?perPage=24&sort=${sort}`)).body.meetups.map(
        (m: { price: number }) => m.price,
      ) as number[];
    const up = await prices("price");
    expect(up).toEqual([...up].sort((a, b) => a - b));
    expect(await prices("-price")).toEqual([...up].reverse());
    expect(ids(await get("/meetups?sort=-date&perPage=1"))).toEqual(["m-20"]);
  });

  it("treats empty parameters as not set and ignores unknown ones", async () => {
    const res = await get("/meetups?category=&search=&page=&perPage=&sort=&format=&x=1");
    expect(res.body).toMatchObject({ page: 1, perPage: 6, totalItems: 20 });
  });

  it.each([
    ["page=0", "page", "Сторінка — ціле число від 1"],
    ["page=1e3", "page", "Сторінка — ціле число від 1"],
    ["perPage=25", "perPage", "Кількість на сторінці — ціле число від 1 до 24"],
    ["sort=title", "sort", "Сортування: date, -date, price або -price"],
    ["format=hybrid", "format", "Формат: online або offline"],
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
    expect(res.body.totalItems).toBe(20);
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
  it("creates a meetup with the default cover and no avatar", async () => {
    const res = await post("/meetups", offlineMeetup, owner);
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      ...offlineMeetup,
      coverImage: `${IMAGES}/covers/default.webp`,
      speaker: { ...offlineMeetup.speaker, avatar: null },
      seatsLeft: 50,
      isOwn: true,
    });
    expect((await get(`/meetups/${res.body.id}`, owner)).body).toEqual(res.body);
  });

  it("does not let a client set images", async () => {
    const cover = await post("/meetups", { ...offlineMeetup, coverImage: "x" }, owner);
    expect(cover.status).toBe(400);
    expect(cover.body.message).toBe("Невідоме поле: coverImage");
    const speaker = { ...offlineMeetup.speaker, avatar: "x" };
    const avatar = await post("/meetups", { ...offlineMeetup, speaker }, owner);
    expect(avatar.body.errors).toEqual({ "speaker.avatar": ["Невідоме поле: avatar"] });
  });

  it("is visible only to its author", async () => {
    const other = await tokenOwner(app);
    const { id } = (await post("/meetups", offlineMeetup, owner)).body;
    expect((await get("/meetups", owner)).body.totalItems).toBe(21);
    expect((await get("/meetups", other)).body.totalItems).toBe(20);
    expect((await get("/meetups")).body.totalItems).toBe(20);
    for (const headers of [other, {}]) {
      expect((await get(`/meetups/${id}`, headers)).status).toBe(404);
      expect(
        (
          await post(
            `/meetups/${id}/registrations`,
            { name: "Ян", email: "a@b.co", tickets: 1 },
            headers,
          )
        ).status,
      ).toBe(404);
    }
    expect((await patch(`/meetups/${id}`, { price: 1 }, other)).status).toBe(404);
    expect((await del(`/meetups/${id}`, other)).status).toBe(404);
  });

  it("drops the fields of the other format and allows to omit them", async () => {
    const online = await post(
      "/meetups",
      { ...onlineMeetup, city: "Київ", address: "вул. Хрещатик, 1" },
      owner,
    );
    expect(online.body).toMatchObject({ city: null, address: null, link: onlineMeetup.link });
    const offline = await post(
      "/meetups",
      { ...offlineMeetup, link: undefined, tags: undefined },
      owner,
    );
    expect(offline.status).toBe(201);
    expect(offline.body).toMatchObject({ link: null, tags: [] });
  });

  it("returns 401 without an owner, before validation", async () => {
    const res = await post("/meetups", {});
    expect(res.status).toBe(401);
    expect(res.body).toEqual({ message: "Потрібна авторизація" });
  });

  it("returns 409 for a title the author can see, in any case", async () => {
    const message = "Мітап з такою назвою вже існує";
    const seed = await post(
      "/meetups",
      { ...offlineMeetup, title: "typescript БЕЗ болю: типи, які допомагають" },
      owner,
    );
    expect(seed.status).toBe(409);
    expect(seed.body).toEqual({ message });
    await post("/meetups", offlineMeetup, owner);
    expect((await post("/meetups", offlineMeetup, owner)).status).toBe(409);
    expect((await post("/meetups", offlineMeetup, await tokenOwner(app))).status).toBe(201);
  });

  it.each([
    ["title", " 1234 ", "Назва — від 5 до 100 символів"],
    ["description", "коротко", "Опис — від 20 до 1000 символів"],
    ["category", "nope", "Оберіть категорію"],
    ["format", "hybrid", "Оберіть формат"],
    ["city", "", "Вкажіть місто"],
    ["address", null, "Вкажіть адресу"],
    ["date", "2020-01-01", "Дата не може бути в минулому"],
    ["date", "2099-02-30", "Дата у форматі РРРР-ММ-ДД"],
    ["time", "24:00", "Час у форматі ГГ:ХХ"],
    ["durationMin", 29, "Тривалість — від 30 до 480 хвилин"],
    ["price", "100", "Ціна — ціле число від 0 до 10000"],
    ["price", 0.5, "Ціна — ціле число від 0 до 10000"],
    ["capacity", 1001, "Кількість місць — від 1 до 1000"],
    ["tags", ["a"], "До 5 тегів"],
    ["tags", ["aa", "bb", "cc", "dd", "ee", "ff"], "До 5 тегів"],
  ])("returns 400 for %s = %j", async (field, value, message) => {
    const res = await post("/meetups", { ...offlineMeetup, [field]: value }, owner);
    expect(res.status).toBe(400);
    expect(res.body.message).toBe(message);
    expect(Object.keys(res.body.errors)[0]?.split(".")[0]).toBe(field);
  });

  it.each([null, "", "http://meet.example.com", "meet"])(
    "returns 400 for an online meetup with the link %j",
    async (link) => {
      const res = await post("/meetups", { ...onlineMeetup, link }, owner);
      expect(res.status).toBe(400);
      expect(res.body.errors).toEqual({ link: ["Вкажіть посилання на трансляцію"] });
    },
  );

  it("names nested fields with a dot, and reports every field", async () => {
    const res = await post(
      "/meetups",
      { ...offlineMeetup, price: -1, speaker: { name: "", role: "Dev" } },
      owner,
    );
    expect(Object.keys(res.body.errors).sort()).toEqual(["price", "speaker.name"]);
  });

  it("returns 400 for broken JSON, a non-object, and a missing speaker", async () => {
    const broken = await request(app).post("/meetups").set(owner).type("json").send('{"title": ');
    expect(broken.status).toBe(400);
    expect(broken.body).toEqual({ message: "Некоректний JSON у тілі запиту" });
    expect((await post("/meetups", [], owner)).status).toBe(400);
    const noSpeaker = await post("/meetups", { ...offlineMeetup, speaker: undefined }, owner);
    expect(noSpeaker.body.message).toBe("Вкажіть імʼя спікера");
  });

  it("allows 100 meetups, then 409", async () => {
    for (let i = 1; i <= 100; i += 1) {
      const res = await post("/meetups", { ...offlineMeetup, title: `Мітап номер ${i}` }, owner);
      expect(res.status).toBe(201);
    }
    const res = await post("/meetups", offlineMeetup, owner);
    expect(res.status).toBe(409);
    expect(res.body).toEqual({ message: "Можна створити не більше 100 мітапів" });
  });
});

describe("PATCH and DELETE /meetups/:id", () => {
  it("changes only the given fields", async () => {
    const { body } = await post("/meetups", offlineMeetup, owner);
    const res = await patch(
      `/meetups/${body.id}`,
      { title: "Нова назва", speaker: { role: "QA" } },
      owner,
    );
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      ...body,
      title: "Нова назва",
      speaker: { ...body.speaker, role: "QA" },
      updatedAt: expect.any(String),
    });
    expect((await get("/meetups?search=нова", owner)).body.totalItems).toBe(1);
  });

  it("accepts the whole form with an unchanged title", async () => {
    const { body } = await post("/meetups", offlineMeetup, owner);
    expect((await patch(`/meetups/${body.id}`, offlineMeetup, owner)).status).toBe(200);
  });

  it("checks the result as a whole when the format changes", async () => {
    const { id } = (await post("/meetups", offlineMeetup, owner)).body;
    const bad = await patch(`/meetups/${id}`, { format: "online" }, owner);
    expect(bad.body.message).toBe("Вкажіть посилання на трансляцію");
    const good = await patch(
      `/meetups/${id}`,
      { format: "online", link: "https://a.example.com" },
      owner,
    );
    expect(good.body).toMatchObject({ format: "online", city: null, address: null });
  });

  it("does not allow fewer places than already registered", async () => {
    const { id } = (await post("/meetups", offlineMeetup, owner)).body;
    await post(`/meetups/${id}/registrations`, { name: "Ян", email: "a@b.co", tickets: 5 }, owner);
    const res = await patch(`/meetups/${id}`, { capacity: 4 }, owner);
    expect(res.status).toBe(400);
    expect(res.body.message).toBe("Місць не може бути менше, ніж уже зареєстровано");
    expect((await patch(`/meetups/${id}`, { capacity: 5 }, owner)).body.seatsLeft).toBe(0);
  });

  it("returns 400 for an empty patch, an array, and an unknown field", async () => {
    const { id } = (await post("/meetups", offlineMeetup, owner)).body;
    expect((await patch(`/meetups/${id}`, {}, owner)).body.message).toBe(
      "Передайте хоча б одне поле",
    );
    expect((await patch(`/meetups/${id}`, [1], owner)).status).toBe(400);
    expect((await patch(`/meetups/${id}`, { seatsLeft: 1 }, owner)).body.message).toBe(
      "Невідоме поле: seatsLeft",
    );
  });

  it("returns 409 for a taken title", async () => {
    const { id } = (await post("/meetups", offlineMeetup, owner)).body;
    const title = "TypeScript без болю: типи, які допомагають";
    expect((await patch(`/meetups/${id}`, { title }, owner)).status).toBe(409);
  });

  it("returns 403 for the initial meetups, 401 for a guest, 404 for a missing one", async () => {
    const message = "Змінювати можна лише власні мітапи";
    expect((await patch("/meetups/m-01", { price: 1 }, owner)).body).toEqual({ message });
    const res = await del("/meetups/m-01", owner);
    expect(res.status).toBe(403);
    expect((await del("/meetups/m-01")).status).toBe(401);
    expect((await patch("/meetups/m-01", { price: 1 })).status).toBe(401);
    expect((await del("/meetups/m-99", owner)).status).toBe(404);
    expect((await patch("/meetups/m-99", { price: 1 }, owner)).status).toBe(404);
  });

  it("deletes the meetup with its registrations", async () => {
    const account = await accountOwner(app);
    const { id } = (await post("/meetups", offlineMeetup, account)).body;
    await post(
      `/meetups/${id}/registrations`,
      { name: "Ян", email: "a@b.co", tickets: 1 },
      account,
    );
    expect((await get("/users/me/registrations", account)).body).toHaveLength(1);
    const res = await del(`/meetups/${id}`, account);
    expect(res.status).toBe(204);
    expect((await get(`/meetups/${id}`, account)).status).toBe(404);
    expect((await get("/users/me/registrations", account)).body).toEqual([]);
  });
});

describe("POST /meetups/:id/registrations", () => {
  const body = { name: "Олена", email: "Olena@Test.dev", tickets: 2 };

  it("takes seats only for the one who registered", async () => {
    const res = await post("/meetups/m-10/registrations", body, owner);
    expect(res.status).toBe(201);
    expect(res.body).toEqual({
      registration: {
        id: expect.any(String),
        meetupId: "m-10",
        name: "Олена",
        email: "olena@test.dev",
        tickets: 2,
        createdAt: expect.any(String),
      },
      seatsLeft: 3,
    });
    expect((await get("/meetups/m-10", owner)).body.seatsLeft).toBe(3);
    expect((await get("/meetups/m-10")).body.seatsLeft).toBe(5);
    const tooMany = await post("/meetups/m-10/registrations", { ...body, tickets: 4 }, owner);
    expect(tooMany.status).toBe(409);
    expect(tooMany.body).toEqual({ message: "Залишилось лише 3 місць" });
  });

  it("answers a guest, but stores nothing", async () => {
    expect((await post("/meetups/m-10/registrations", body)).body.seatsLeft).toBe(3);
    expect((await get("/meetups/m-10")).body.seatsLeft).toBe(5);
  });

  it("returns 409 when sold out, 404 for a missing meetup", async () => {
    const soldOut = await post("/meetups/m-03/registrations", body);
    expect(soldOut.status).toBe(409);
    expect(soldOut.body).toEqual({ message: "Місць немає" });
    expect((await post("/meetups/m-99/registrations", body)).status).toBe(404);
  });

  it.each([
    ["name", "Я", "Імʼя — від 2 до 50 символів"],
    ["email", "nope", "Вкажіть коректний email"],
    ["tickets", 6, "Від 1 до 5 квитків"],
    ["tickets", "2", "Від 1 до 5 квитків"],
  ])("returns 400 for %s = %j", async (field, value, message) => {
    const res = await post("/meetups/m-10/registrations", { ...body, [field]: value });
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ message, errors: { [field]: [message] } });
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
      const db = createTestDb();
      const fresh = createTestApp({ db });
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
      const reg = await request(fresh)
        .post("/meetups/m-01/registrations")
        .send({ name: "Ян", email: "a@b.co", tickets: 1 });
      expect(reg.status).toBe(201);
    },
  );

  it("does not move the meetups of owners: a past one gives 409", async () => {
    at("2027-01-10T10:00:00Z");
    const account = await accountOwner(app);
    const { id } = (await post("/meetups", { ...offlineMeetup, date: "2027-01-10" }, account)).body;
    at("2027-01-11T10:00:00Z");
    expect((await get(`/meetups/${id}`, account)).body.date).toBe("2027-01-10");
    const res = await post(
      `/meetups/${id}/registrations`,
      { name: "Ян", email: "a@b.co", tickets: 1 },
      account,
    );
    expect(res.status).toBe(409);
    expect(res.body).toEqual({ message: "Цей мітап уже відбувся" });
  });
});
