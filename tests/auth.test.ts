import bcrypt from "bcrypt";
import { eq } from "drizzle-orm";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { sessions, users } from "../src/db/schema.js";
import { DUMMY_PASSWORD_HASH, SALT_ROUNDS } from "../src/routes/auth.js";
import {
  accountOwner,
  cookieOf,
  createTestApp,
  createTestDb,
  nextEmail,
  offlineMeetup,
  PASSWORD,
  tokenOwner,
} from "./helpers.js";

const db = createTestDb();
const app = createTestApp({ db });
const register = (body: object) => request(app).post("/auth/register").send(body);
const login = (body: object) => request(app).post("/auth/login").send(body);
const me = (headers: Record<string, string>) => request(app).get("/users/me").set(headers);

describe("POST /tokens", () => {
  const send = (email: unknown) => request(app).post("/tokens").send({ email });

  it("creates a token, then returns the same one in any case of the email", async () => {
    const first = await send("Student@Test.dev");
    expect(first.status).toBe(201);
    const second = await send(" student@test.DEV ");
    expect(second.status).toBe(200);
    expect(second.body).toEqual(first.body);
  });

  it.each(["student@example.com", "a@mail.example.org"])("rejects %s", async (email) => {
    const res = await send(email);
    expect(res.status).toBe(400);
    expect(res.body.message).toBe("Вкажіть власний email");
  });

  it("returns 400 for an invalid or missing email", async () => {
    expect((await send("nope")).body.message).toBe("Вкажіть коректний email");
    expect((await request(app).post("/tokens")).status).toBe(400);
  });
});

describe("POST /auth/register", () => {
  it("returns 201, the user without secrets, and the session cookie", async () => {
    const email = nextEmail();
    const res = await register({ email, password: PASSWORD });
    expect(res.status).toBe(201);
    expect(Object.keys(res.body)).toEqual(["id", "email", "createdAt", "updatedAt"]);
    const cookie = res.get("Set-Cookie")?.[0] as string;
    expect(cookie).toMatch(/^session=[\w-]{43};/);
    for (const part of ["Max-Age=2592000", "Path=/", "HttpOnly", "SameSite=Lax"]) {
      expect(cookie).toContain(part);
    }
    expect(cookie).not.toContain("Secure");
    const user = db.select().from(users).where(eq(users.email, email)).get();
    expect(await bcrypt.compare(PASSWORD, user?.passwordHash as string)).toBe(true);
    const token = cookieOf(res).slice("session=".length);
    expect(db.select().from(sessions).where(eq(sessions.token, token)).get()).toBeUndefined();
  });

  it("sets Secure in production", async () => {
    const res = await request(createTestApp({ db, secureCookies: true }))
      .post("/auth/register")
      .send({ email: nextEmail(), password: PASSWORD });
    expect(res.get("Set-Cookie")?.[0]).toContain("Secure");
  });

  it("returns 409 for a taken email, also for two requests at once", async () => {
    const email = nextEmail();
    const results = await Promise.all([
      register({ email, password: PASSWORD }),
      register({ email: email.toUpperCase(), password: PASSWORD }),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect((await register({ email, password: PASSWORD })).body).toEqual({
      message: "Цей email уже зареєстровано",
    });
  });

  it.each([
    ["email", { email: "nope", password: PASSWORD }, "Вкажіть коректний email"],
    ["password", { email: "a@b.co", password: "12345" }, "Пароль — від 8 до 64 символів"],
    ["password", { email: "a@b.co", password: "я".repeat(37) }, "Пароль — від 8 до 64 символів"],
    ["name", { email: "a@b.co", password: PASSWORD, name: "x" }, "Невідоме поле: name"],
  ])("returns 400 for %s", async (field, body, message) => {
    const res = await register(body);
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ message, errors: { [field]: [message] } });
  });
});

describe("POST /auth/login and /auth/logout", () => {
  it("signs in with the same data as after the registration", async () => {
    const email = nextEmail();
    const cookie = await accountOwner(app, email);
    await request(app).post("/meetups").set(cookie).send(offlineMeetup);
    const res = await login({ email, password: PASSWORD });
    expect(res.status).toBe(200);
    const mine = await request(app)
      .get("/users/me/meetups")
      .set({ Cookie: cookieOf(res) });
    expect(mine.body.totalItems).toBe(1);
  });

  it("returns the same 401 for a wrong password, an unknown email, and empty fields", async () => {
    const email = nextEmail();
    await register({ email, password: PASSWORD });
    for (const body of [
      { email, password: "wrong-password" },
      { email: "nobody@test.dev", password: PASSWORD },
      {},
    ]) {
      const res = await login(body);
      expect(res.status).toBe(401);
      expect(res.body).toEqual({ message: "Невірний email або пароль" });
    }
    expect(bcrypt.getRounds(DUMMY_PASSWORD_HASH)).toBe(SALT_ROUNDS);
  });

  it("closes the session on logout, and always returns 204", async () => {
    const headers = await accountOwner(app);
    const res = await request(app).post("/auth/logout").set(headers);
    expect(res.status).toBe(204);
    expect(res.get("Set-Cookie")?.[0]).toMatch(/^session=;/);
    expect((await me(headers)).status).toBe(401);
    expect((await request(app).post("/auth/logout")).status).toBe(204);
  });
});

describe("/users/me", () => {
  it.each(["/users/me", "/users/me/meetups", "/users/me/registrations"])(
    "%s needs the cookie: a guest and a token get 401",
    async (path) => {
      const token = await tokenOwner(app);
      for (const headers of [{}, token, { Cookie: "session=nope" }]) {
        const res = await request(app).get(path).set(headers);
        expect(res.status).toBe(401);
        expect(res.body).toEqual({ message: "Потрібна авторизація" });
      }
    },
  );

  it("ignores an expired session", async () => {
    const headers = await accountOwner(app);
    db.update(sessions).set({ expiresAt: "2020-01-01T00:00:00.000Z" }).run();
    expect((await me(headers)).status).toBe(401);
  });

  it("lists only own meetups, with filters, and registrations with the meetup", async () => {
    const headers = await accountOwner(app);
    expect((await request(app).get("/users/me/meetups").set(headers)).body).toEqual({
      meetups: [],
      page: 1,
      perPage: 6,
      totalItems: 0,
      totalPages: 0,
    });
    await request(app).post("/meetups").set(headers).send(offlineMeetup);
    const list = (query: string) => request(app).get(`/users/me/meetups${query}`).set(headers);
    expect((await list("")).body.totalItems).toBe(1);
    expect((await list("?format=online")).body.totalItems).toBe(0);
    expect((await list("?page=x")).status).toBe(400);

    await request(app)
      .post("/meetups/m-01/registrations")
      .set(headers)
      .send({ name: "Ян", email: "a@b.co", tickets: 2 });
    const res = await request(app).get("/users/me/registrations").set(headers);
    expect(res.body).toHaveLength(1);
    expect(res.body[0]).toMatchObject({
      meetupId: "m-01",
      tickets: 2,
      meetup: { id: "m-01", seatsLeft: 122 },
    });
    expect(res.body[0]).not.toHaveProperty("ownerId");
  });

  it("keeps a token and an account with one email apart; the cookie wins", async () => {
    const email = nextEmail();
    const token = await tokenOwner(app, email);
    await request(app).post("/meetups").set(token).send(offlineMeetup);
    const account = await accountOwner(app, email);
    const both = await request(app)
      .get("/meetups")
      .set({ ...token, ...account });
    expect(both.body.totalItems).toBe(20);
  });
});
