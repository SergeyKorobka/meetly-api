import { z } from "zod";
import { createDocument, type ZodOpenApiResponseObject } from "zod-openapi";
import { UNAUTHORIZED_MESSAGE } from "./middleware/owner.js";
import { RATE_LIMIT_MESSAGE } from "./middleware/rateLimits.js";
import { loginBodySchema, registerBodySchema } from "./schemas/auth.js";
import {
  createMeetupSchemas,
  listQuery,
  PER_PAGE_MESSAGE,
  TITLE_MESSAGE,
} from "./schemas/meetups.js";
import { registrationBodySchema, TICKETS_MESSAGE } from "./schemas/registrations.js";
import {
  categorySchema,
  errorSchema,
  healthSchema,
  meetupListSchema,
  meetupSchema,
  registrationResultSchema,
  tokenSchema,
  userRegistrationSchema,
  userSchema,
  validationErrorSchema,
} from "./schemas/responses.js";
import { createTokenBodySchema, emailSchema, OWN_EMAIL_MESSAGE } from "./schemas/tokens.js";

// The docs do not check a category id against the database.
const { fields: meetupFields, patchDocs } = createMeetupSchemas(() => true);

/**
 * A JSON media type. An example that does not fit its schema fails here, not in a student's UI.
 * `shape` replaces the schema in this check when the API rejects the example on purpose.
 */
function json(schema: z.ZodType, example: unknown, shape: z.ZodType = schema) {
  shape.parse(example);
  return { content: { "application/json": { schema, example } } };
}

const timestamps = {
  createdAt: "2027-01-15T09:30:00.000Z",
  updatedAt: "2027-01-15T09:30:00.000Z",
};
// A date far ahead: the example must pass the «not in the past» check for years.
const meetupBodyExample = {
  title: "Тестування React-застосунків з Vitest",
  description: "Напишемо перші тести для компонентів і розберемо, що саме варто перевіряти.",
  category: "frontend",
  format: "offline",
  city: "Львів",
  address: "вул. Наукова, 7",
  date: "2099-05-20",
  time: "19:00",
  durationMin: 90,
  price: 0,
  capacity: 50,
  speaker: { name: "Марія Литвин", role: "Frontend Engineer" },
  tags: ["react", "testing"],
};
const ownMeetupExample = {
  id: "b9f6c2d4-3f0a-4a7e-9d51-6a0c1f2e8b77",
  ...meetupBodyExample,
  link: null,
  seatsLeft: 50,
  speaker: { ...meetupBodyExample.speaker, avatar: null },
  coverImage: "https://images.example.com/covers/default.webp",
  ...timestamps,
  isOwn: true,
};
const listExample = {
  meetups: [ownMeetupExample],
  page: 1,
  perPage: 6,
  totalItems: 1,
  totalPages: 1,
};
const registrationExample = {
  id: "5d3a7c10-8e2b-4f6d-a1c9-2b7e4d9f0a33",
  meetupId: "m-10",
  name: "Олена",
  email: "olena@example.com",
  tickets: 2,
  createdAt: timestamps.createdAt,
};
const userExample = {
  id: "0a1b7c10-8e2b-4f6d-a1c9-2b7e4d9f0a33",
  email: "student@example.com",
  ...timestamps,
};
const credentialsExample = { email: "student@example.com", password: "my-secret-password" };
const tokenExample = { token: "q3Zp8nYtV1mKc7RwX0aLfB5uHs2JdE9gNiO4TyPvU6w" };

function error(description: string, message: string): ZodOpenApiResponseObject {
  return { description, ...json(errorSchema, { message }) };
}

function invalid(field: string, message: string): ZodOpenApiResponseObject {
  return {
    description: "Помилка валідації",
    ...json(validationErrorSchema, { message, errors: { [field]: [message] } }),
  };
}

const unauthorized = error("Немає дійсної куки `session` або токена", UNAUTHORIZED_MESSAGE);
const notFound = error("Мітапу немає, або його створив інший користувач", "Мітап не знайдено");
const readOnly = error("Початковий мітап змінити не можна", "Змінювати можна лише власні мітапи");
const titleTaken = error("Назва вже зайнята", "Мітап з такою назвою вже існує");
const tooMany = error("Перевищено ліміт запитів з однієї IP", RATE_LIMIT_MESSAGE);

const meetupId = z.object({
  // No `example`: Swagger UI copies it into the input, and Execute would send it.
  id: z.string().meta({ description: "`id` з `GET /meetups`, наприклад `m-01`" }),
});

const setCookie = z.object({
  "Set-Cookie": z.string().meta({
    description:
      "`session=<token>; Max-Age=2592000; Path=/; HttpOnly; SameSite=Lax` (у production також `Secure`)",
  }),
});

type Security = Record<string, string[]>[];
const required: Security = [{ bearerAuth: [] }, { cookieAuth: [] }];
// The empty object means that a request without credentials is fine too.
const optional: Security = [{}, ...required];
const cookieOnly: Security = [{ cookieAuth: [] }];

export const openApiDocument = createDocument({
  openapi: "3.1.0",
  info: {
    title: "Meetly API",
    version: "1.0.0",
    description:
      "Бекенд афіші IT-мітапів Meetly для блендед-занять 02–04 курсу React+Next. Дати — `РРРР-ММ-ДД`, ціни — у гривнях, кожна помилка — `{ message }`.\n\nАфішу видно всім. Щоб створювати мітапи на заняттях 02–03, отримайте токен: викличте `POST /tokens`, натисніть **Authorize** і вставте токен у `bearerAuth`. На занятті 04 замість токена працює кука `session`.\n\nСтворений мітап бачить лише його автор.",
  },
  tags: [
    { name: "Токен", description: "Заняття 02–03" },
    { name: "Категорії" },
    { name: "Мітапи" },
    { name: "Авторизація", description: "Акаунт і кука `session`, заняття 04" },
    { name: "Користувач", description: "Лише з кукою `session`, заняття 04" },
    { name: "Сервер" },
  ],
  components: {
    securitySchemes: {
      bearerAuth: { type: "http", scheme: "bearer", description: "Токен з `POST /tokens`." },
      cookieAuth: {
        type: "apiKey",
        in: "cookie",
        name: "session",
        description:
          "Її ставлять `POST /auth/register` і `POST /auth/login`. На цій сторінці браузер після входу надсилає її сам. Якщо є і кука, і токен, діє кука.",
      },
    },
  },
  paths: {
    "/health": {
      get: {
        tags: ["Сервер"],
        summary: "Перевірити, чи працює сервер",
        responses: { 200: { description: "Працює", ...json(healthSchema, { status: "ok" }) } },
      },
    },
    "/tokens": {
      post: {
        tags: ["Токен"],
        summary: "Отримати токен для занять 02–03",
        description:
          "Замініть email у прикладі на власний, надішліть запит і скопіюйте токен із відповіді. Його передають у заголовку `Authorization: Bearer <token>`.\n\nНовий email отримує новий токен, відомий — той самий, що й раніше. Щоб почати з чистих даних, візьміть інший email, наприклад `name+2@gmail.com`. Токен не повʼязаний з акаунтом, навіть якщо email однаковий.\n\nАдреси на `example.com`, `example.org` і `example.net` не приймаються: інакше всі, хто не змінив приклад, мали б спільні мітапи.\n\nЛіміт: 50 запитів на годину з однієї IP.",
        requestBody: {
          required: true,
          // The API rejects this example, so a student who does not edit it gets a clear message.
          ...json(
            createTokenBodySchema,
            { email: "student@example.com" },
            z.strictObject({ email: emailSchema }),
          ),
        },
        responses: {
          200: { description: "Відомий email: наявний токен", ...json(tokenSchema, tokenExample) },
          201: { description: "Новий email: новий токен", ...json(tokenSchema, tokenExample) },
          400: invalid("email", OWN_EMAIL_MESSAGE),
          429: tooMany,
        },
      },
    },
    "/categories": {
      get: {
        tags: ["Категорії"],
        summary: "Список категорій",
        responses: {
          200: {
            description: "Усі категорії в сталому порядку",
            ...json(z.array(categorySchema), [
              { id: "frontend", name: "Frontend" },
              { id: "backend", name: "Backend" },
            ]),
          },
        },
      },
    },
    "/meetups": {
      get: {
        tags: ["Мітапи"],
        summary: "Афіша: пошук, фільтри, сортування, сторінки",
        description:
          "Гість бачить 20 початкових мітапів, автор — ще й власні. Порожній параметр (`?category=`) означає, що його не задано. Повторений параметр — 400. Сторінка після останньої — 200 з `meetups: []`.",
        security: optional,
        requestParams: { query: listQuery },
        responses: {
          200: { description: "Сторінка афіші", ...json(meetupListSchema, listExample) },
          400: invalid("perPage", PER_PAGE_MESSAGE),
        },
      },
      post: {
        tags: ["Мітапи"],
        summary: "Створити мітап",
        description:
          "Обкладинка завжди стандартна (`covers/default.webp`), аватар спікера — `null`: завантаження зображень немає. Для `offline` потрібні `city` і `address`, для `online` — `link`. Назва не повторюється серед мітапів, які ви бачите.",
        security: required,
        requestBody: { required: true, ...json(meetupFields, meetupBodyExample) },
        responses: {
          201: { description: "Створений мітап", ...json(meetupSchema, ownMeetupExample) },
          400: invalid("title", TITLE_MESSAGE),
          401: unauthorized,
          409: error(
            "Назва вже зайнята або створено 100 мітапів, це ліміт",
            "Мітап з такою назвою вже існує",
          ),
        },
      },
    },
    "/meetups/{id}": {
      get: {
        tags: ["Мітапи"],
        summary: "Один мітап",
        security: optional,
        requestParams: { path: meetupId },
        responses: {
          200: { description: "Мітап", ...json(meetupSchema, ownMeetupExample) },
          404: notFound,
        },
      },
      patch: {
        tags: ["Мітапи"],
        summary: "Змінити власний мітап",
        description:
          "Передайте лише ті поля, які змінюються. Перевіряється мітап загалом, тож разом зі зміною `format` передайте й поля нового формату.",
        security: required,
        requestParams: { path: meetupId },
        requestBody: { required: true, ...json(patchDocs, { price: 200, capacity: 80 }) },
        responses: {
          200: {
            description: "Змінений мітап",
            ...json(meetupSchema, {
              ...ownMeetupExample,
              price: 200,
              capacity: 80,
              seatsLeft: 80,
              updatedAt: "2027-01-16T08:00:00.000Z",
            }),
          },
          400: invalid("capacity", "Місць не може бути менше, ніж уже зареєстровано"),
          401: unauthorized,
          403: readOnly,
          404: notFound,
          409: titleTaken,
        },
      },
      delete: {
        tags: ["Мітапи"],
        summary: "Видалити власний мітап",
        description: "Разом із мітапом видаляються реєстрації на нього.",
        security: required,
        requestParams: { path: meetupId },
        responses: {
          204: { description: "Видалено, тіла немає" },
          401: unauthorized,
          403: readOnly,
          404: notFound,
        },
      },
    },
    "/meetups/{id}/registrations": {
      post: {
        tags: ["Мітапи"],
        summary: "Зареєструватися на мітап",
        description:
          "Реєстрація з токеном або кукою зберігається і зменшує `seatsLeft` лише для вас. Гість отримує таку саму відповідь, але реєстрація не зберігається.",
        security: optional,
        requestParams: { path: meetupId },
        requestBody: {
          required: true,
          ...json(registrationBodySchema, {
            name: "Олена",
            email: "olena@example.com",
            tickets: 2,
          }),
        },
        responses: {
          201: {
            description: "Реєстрація і скільки місць лишилося",
            ...json(registrationResultSchema, { registration: registrationExample, seatsLeft: 3 }),
          },
          400: invalid("tickets", TICKETS_MESSAGE),
          404: notFound,
          409: error(
            "Мітап уже відбувся, місць немає або їх менше, ніж квитків у запиті",
            "Залишилось лише 5 місць",
          ),
        },
      },
    },
    "/auth/register": {
      post: {
        tags: ["Авторизація"],
        summary: "Створити акаунт і увійти",
        description:
          "Для навчання беріть вигаданий пароль. Мітапи, створені з токеном, до акаунта не переходять.\n\nЛіміт: 50 запитів на годину з однієї IP.",
        requestBody: { required: true, ...json(registerBodySchema, credentialsExample) },
        responses: {
          201: {
            description: "Користувач і кука `session`",
            headers: setCookie,
            ...json(userSchema, userExample),
          },
          400: invalid("password", "Пароль — від 8 до 64 символів"),
          409: error("Email зайнятий", "Цей email уже зареєстровано"),
          429: tooMany,
        },
      },
    },
    "/auth/login": {
      post: {
        tags: ["Авторизація"],
        summary: "Увійти",
        description: "Ліміт: 50 запитів за 15 хвилин з однієї IP.",
        requestBody: { required: true, ...json(loginBodySchema, credentialsExample) },
        responses: {
          200: {
            description: "Користувач і кука `session`",
            headers: setCookie,
            ...json(userSchema, userExample),
          },
          400: invalid("extra", "Невідоме поле: extra"),
          401: error("Неправильний або порожній email чи пароль", "Невірний email або пароль"),
          429: tooMany,
        },
      },
    },
    "/auth/logout": {
      post: {
        tags: ["Авторизація"],
        summary: "Вийти",
        description: "Закриває сесію, якщо вона є, і прибирає куку. Завжди 204.",
        responses: {
          204: {
            description: "Сесію закрито, тіла немає",
            headers: z.object({
              "Set-Cookie": z.string().meta({ description: "Прибирає куку `session`" }),
            }),
          },
        },
      },
    },
    "/users/me": {
      get: {
        tags: ["Користувач"],
        summary: "Поточний користувач",
        description: "Лише за кукою: з токеном відповідь 401.",
        security: cookieOnly,
        responses: {
          200: { description: "Користувач", ...json(userSchema, userExample) },
          401: unauthorized,
        },
      },
    },
    "/users/me/meetups": {
      get: {
        tags: ["Користувач"],
        summary: "Мої мітапи",
        description:
          "Лише мітапи, які створив користувач. Параметри ті самі, що й у `GET /meetups`.",
        security: cookieOnly,
        requestParams: { query: listQuery },
        responses: {
          200: { description: "Сторінка мітапів", ...json(meetupListSchema, listExample) },
          400: invalid("perPage", PER_PAGE_MESSAGE),
          401: unauthorized,
        },
      },
    },
    "/users/me/registrations": {
      get: {
        tags: ["Користувач"],
        summary: "Мої реєстрації",
        description: "Спершу найновіші.",
        security: cookieOnly,
        responses: {
          200: {
            description: "Реєстрації разом із мітапами",
            ...json(z.array(userRegistrationSchema), [
              {
                ...registrationExample,
                meetupId: ownMeetupExample.id,
                meetup: { ...ownMeetupExample, seatsLeft: 48 },
              },
            ]),
          },
          401: unauthorized,
        },
      },
    },
  },
});
