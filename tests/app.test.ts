import request from "supertest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { loadConfig } from "../src/config.js";
import { meetups } from "../src/db/schema.js";
import { seedInitialData } from "../src/db/seed.js";
import { openApiDocument } from "../src/openapi.js";
import {
  categorySchema,
  meetupListSchema,
  meetupSchema,
  registrationResultSchema,
  userRegistrationSchema,
  userSchema,
} from "../src/schemas/responses.js";
import { accountOwner, createTestApp, createTestDb, offlineMeetup } from "./helpers.js";

const db = createTestDb();
const app = createTestApp({ db });

afterEach(() => {
  vi.restoreAllMocks();
});

describe("the app", () => {
  it("answers /health, and 404 for an unknown path", async () => {
    expect((await request(app).get("/health")).body).toEqual({ status: "ok" });
    const res = await request(app).get("/nope");
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ message: "Не знайдено" });
  });

  it("lists 6 categories without authorization", async () => {
    const res = await request(app).get("/categories");
    expect(res.body.map((c: { id: string }) => c.id)).toEqual([
      "frontend",
      "backend",
      "ai",
      "devops",
      "design",
      "career",
    ]);
    categorySchema.parse(res.body[0]);
  });

  it("serves every image of the seed and the default cover", async () => {
    const list = await request(app).get("/meetups?perPage=24");
    const paths = list.body.meetups.flatMap(
      (m: { coverImage: string; speaker: { avatar: string } }) => [m.coverImage, m.speaker.avatar],
    ) as string[];
    const files = [...paths.map((url) => url.replace("https://images.test/meetly", "/images"))];
    for (const path of [...files, "/images/covers/default.webp"]) {
      const res = await request(app).get(path);
      expect(res.status, path).toBe(200);
      expect(res.type).toBe("image/webp");
      expect(res.get("Cache-Control")).toContain("immutable");
    }
    expect((await request(app).get("/images/covers/nope.webp")).status).toBe(404);
  });

  it("allows other origins, but not with cookies", async () => {
    const preflight = await request(app)
      .options("/meetups")
      .set({ Origin: "http://localhost:5173", "Access-Control-Request-Method": "POST" });
    expect(preflight.status).toBe(204);
    expect(preflight.get("Access-Control-Allow-Headers")).toContain("Authorization");
    const res = await request(app).get("/nope").set("Origin", "http://localhost:5173");
    expect(res.get("Access-Control-Allow-Origin")).toBe("*");
    expect(res.get("Access-Control-Allow-Credentials")).toBeUndefined();
  });

  it("does not show the details of an unexpected error", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const broken = createTestApp({ db: null as never });
    const res = await request(broken).get("/categories");
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ message: "Внутрішня помилка сервера" });
    expect(log).toHaveBeenCalled();
  });

  it("limits sign-ins to 50 per 15 minutes", async () => {
    const limited = createTestApp({ db, rateLimits: true });
    const send = () => request(limited).post("/auth/login").send([]);
    for (let i = 0; i < 50; i += 1) {
      expect((await send()).status).toBe(400);
    }
    const res = await send();
    expect(res.status).toBe(429);
    expect(res.body).toEqual({ message: "Забагато спроб. Спробуйте пізніше" });
  });

  it("seeds again without duplicates and without touching other meetups", async () => {
    const headers = await accountOwner(app);
    await request(app).post("/meetups").set(headers).send(offlineMeetup);
    const before = db.select().from(meetups).all();
    seedInitialData(db);
    expect(db.select().from(meetups).all()).toEqual(before);
  });
});

describe("the docs", () => {
  it("describe exactly the routes of the API", () => {
    const routes = Object.entries(openApiDocument.paths ?? {}).flatMap(([path, item]) =>
      Object.keys(item).map((method) => `${method.toUpperCase()} ${path}`),
    );
    expect(routes.sort()).toEqual(
      [
        "GET /health",
        "POST /tokens",
        "GET /categories",
        "GET /meetups",
        "POST /meetups",
        "GET /meetups/{id}",
        "PATCH /meetups/{id}",
        "DELETE /meetups/{id}",
        "POST /meetups/{id}/registrations",
        "POST /auth/register",
        "POST /auth/login",
        "POST /auth/logout",
        "GET /users/me",
        "GET /users/me/meetups",
        "GET /users/me/registrations",
      ].sort(),
    );
  });

  it("are served at /docs and /openapi.json", async () => {
    expect((await request(app).get("/docs/")).text).toContain("swagger-ui");
    expect((await request(app).get("/openapi.json")).body.info.title).toBe("Meetly API");
    expect((await request(app).get("/docs/nope.txt")).status).toBe(404);
  });

  it("match the real responses", async () => {
    const headers = await accountOwner(app);
    const get = async (path: string) => (await request(app).get(path).set(headers)).body;
    const created = await request(app).post("/meetups").set(headers).send(offlineMeetup);
    meetupSchema.parse(created.body);
    meetupListSchema.parse(await get("/meetups?perPage=24"));
    userSchema.parse(await get("/users/me"));
    const registered = await request(app)
      .post("/meetups/m-01/registrations")
      .set(headers)
      .send({ name: "Ян", email: "a@b.co", tickets: 1 });
    registrationResultSchema.parse(registered.body);
    userRegistrationSchema.array().parse(await get("/users/me/registrations"));
  });
});

describe("the environment", () => {
  it("has defaults for development, with images from this server", () => {
    expect(loadConfig({ PORT: "4000" })).toMatchObject({
      NODE_ENV: "development",
      IMAGES_BASE_URL: "http://localhost:4000/images",
    });
    expect(loadConfig({ IMAGES_BASE_URL: "https://cdn.test/meetly/" }).IMAGES_BASE_URL).toBe(
      "https://cdn.test/meetly",
    );
  });

  it("needs an absolute database path and the image address in production", () => {
    expect(() => loadConfig({ NODE_ENV: "production", DATABASE_PATH: "./app.db" })).toThrow(
      /DATABASE_PATH[\s\S]*IMAGES_BASE_URL|IMAGES_BASE_URL[\s\S]*DATABASE_PATH/,
    );
  });
});
