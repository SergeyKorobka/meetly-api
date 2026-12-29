import type { Express } from "express";
import request from "supertest";
import { afterAll } from "vitest";
import { createApp, type AppDeps } from "../src/app.js";
import { openDatabase } from "../src/db/client.js";
import { runMigrations } from "../src/db/migrate.js";
import { seedInitialData } from "../src/db/seed.js";

export const IMAGES = "https://images.test/meetly";
export const PASSWORD = "password123";

/** A migrated, seeded in-memory database, closed after the test file. */
export function createTestDb() {
  const handle = openDatabase(":memory:");
  runMigrations(handle.db);
  seedInitialData(handle.db);
  afterAll(() => handle.close());
  return handle.db;
}

/** The app with rate limits off, because the tests send many requests from one IP. */
export function createTestApp(deps: Partial<AppDeps> = {}) {
  return createApp({
    db: deps.db ?? createTestDb(),
    imagesBaseUrl: IMAGES,
    rateLimits: false,
    ...deps,
  });
}

let count = 0;
export const nextEmail = () => `user-${(count += 1)}@test.dev`;

type Headers = Record<string, string>;

/** The headers of a new token owner (lessons 02–03). */
export async function tokenOwner(app: Express, email = nextEmail()): Promise<Headers> {
  const res = await request(app).post("/tokens").send({ email });
  return { Authorization: `Bearer ${res.body.token as string}` };
}

/** The headers of a new account (lesson 04). */
export async function accountOwner(app: Express, email = nextEmail()): Promise<Headers> {
  const res = await request(app).post("/auth/register").send({ email, password: PASSWORD });
  return { Cookie: cookieOf(res) };
}

export const cookieOf = (res: request.Response) =>
  (res.get("Set-Cookie")?.[0] as string).split(";")[0] as string;

export const offlineMeetup = {
  title: "Тестування з Vitest",
  description: "Напишемо перші тести для компонентів разом.",
  category: "frontend",
  format: "offline",
  city: "Львів",
  address: "вул. Наукова, 7",
  link: null,
  date: "2099-05-20",
  time: "19:00",
  durationMin: 90,
  price: 0,
  capacity: 50,
  speaker: { name: "Марія Литвин", role: "Frontend Engineer" },
  tags: ["react"],
};

export const onlineMeetup = {
  ...offlineMeetup,
  title: "Онлайн про Vitest",
  format: "online",
  city: null,
  address: null,
  link: "https://meet.example.com/x",
};
