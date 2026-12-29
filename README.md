# Meetly API

Бекенд афіші IT-мітапів **Meetly** — проєкту блендед-занять курсу React+Next. З ним працюють застосунки занять 02–04 (заняття 01 працює без сервера).

Побудований за зразком бекенда домашніх завдань курсу: Express 5, TypeScript, SQLite (`better-sqlite3`, Drizzle ORM), Zod, OpenAPI 3.1 і Swagger UI з тих самих схем Zod.

Повний опис маршрутів, правил і помилок — у [`docs/spec.md`](docs/spec.md) і у Swagger на `/docs`.

## Запуск

Потрібен Node.js 24.

```bash
npm install
cp .env.example .env
npm run dev
```

- API: http://localhost:3001
- Swagger: http://localhost:3001/docs

Під час запуску сервер сам створює базу, застосовує міграції й додає початкові дані: 6 категорій і 20 мітапів. Дані зберігаються між запусками. Щоб почати з нуля, зупиніть сервер, видаліть папку `data/` і запустіть його знову.

### Підключення застосунків занять до локального сервера

У шаблонах і завданнях вказано майбутню адресу `https://meetly-api.goit.study`. Для локальної перевірки змініть її у файлі змінних оточення застосунку:

| Заняття | Файл | Значення |
| --- | --- | --- |
| 02 | `.env` | `VITE_API_URL=http://localhost:3001` |
| 03 | `.env.local` | `API_URL=http://localhost:3001` |
| 04 | `.env.local` | `API_URL=http://localhost:3001` і `IMAGES_URL=http://localhost:3001/images` |

Для занять 02–03 потрібен ще токен: `POST /tokens` у Swagger. Його вписують у `VITE_API_TOKEN` або `API_TOKEN`.

На занятті 04 `next/image` за замовчуванням не завантажує зображення з локальних адрес. Тимчасово, лише для локальної перевірки, додайте в `next.config.ts` застосунку `images.dangerouslyAllowLocalIP: true`.

## Змінні оточення

Сервер читає справжні змінні оточення і файл `.env`, якщо він є. Справжня змінна має перевагу.

| Змінна | За замовчуванням | Що означає |
| --- | --- | --- |
| `PORT` | `3001` | Порт |
| `HOST` | `127.0.0.1` | Адреса, на якій слухає сервер |
| `NODE_ENV` | `development` | `development`, `production` або `test`. У `production` кука сесії отримує `Secure` |
| `DATABASE_PATH` | `./data/app.db` | Файл SQLite. У `production` обовʼязковий абсолютний шлях |
| `IMAGES_BASE_URL` | `http://localhost:<PORT>/images` | Базова адреса зображень. У `production` обовʼязкова |

Якщо значення некоректне, сервер не запуститься і назве змінну.

## Зображення

Зараз зображення лежать у `public/images`, сервер віддає їх за адресою `/images/...`:

```txt
public/images/covers/m-01.webp … m-20.webp   обкладинки початкових мітапів, 1200×630
public/images/covers/default.webp            обкладинка всіх створених мітапів
public/images/avatars/*.webp                 аватари спікерів, 512×512
```

Завантаження файлів немає: кожен новий мітап отримує `covers/default.webp`, тому місце на сервері не витрачається.

**Перенесення на окремий сервер:**

1. Скопіюйте вміст `public/images` на новий сервер, зберігши папки `covers` і `avatars`.
2. Вкажіть його адресу в `IMAGES_BASE_URL` і перезапустіть API. База зберігає лише шляхи, тож мігрувати дані не потрібно.
3. Замініть `IMAGES_URL` у `.env.example` шаблону й рішення заняття 04 та в завданні заняття 04 у Notion.
4. Після цього папку `public/images` і рядок з `express.static` у `src/app.ts` можна видалити.

## Скрипти

| Скрипт | Що робить |
| --- | --- |
| `npm run dev` | Запускає сервер із коду й перезапускає після змін |
| `npm test` | Запускає тести на базі в памʼяті |
| `npm run lint` | ESLint |
| `npm run format` | Prettier |
| `npm run build` | Збирає проєкт у `dist/` і копіює туди міграції |
| `npm start` | Запускає `dist/server.js` |
| `npm run db:generate` | Створює міграцію після змін у `src/db/schema.ts` |
| `npm run db:migrate` | Застосовує міграції (сервер робить це й сам) |
| `npm run db:seed` | Додає початкові дані (сервер робить це й сам) |

## Структура

```txt
src/
  app.ts          createApp(): middleware і маршрути
  server.ts       читає змінні оточення і запускає сервер
  config.ts       перевірка змінних оточення
  openapi.ts      документ OpenAPI для Swagger
  db/             схема, міграції, початкові дані (seedData.ts)
  routes/         маршрути: tokens, categories, meetups, auth, users
  schemas/        схеми Zod для запитів і відповідей
  middleware/     власник запиту, CORS, помилки, ліміти запитів
  lib/            дати, сесії, токени, запити мітапів
public/images/    зображення
tests/            тести
```

## Деплой

Деплой ще не налаштовано: це буде зроблено під час перенесення репозиторію. Для нього знадобляться:

- `NODE_ENV=production`, абсолютний `DATABASE_PATH` поза папкою релізу й `IMAGES_BASE_URL`;
- HTTPS, бо кука сесії має атрибут `Secure`;
- один проксі перед сервером, який передає `X-Forwarded-For`: за цією адресою рахуються ліміти запитів;
- папка `public/` поруч із `dist/`, поки зображення віддає сам API.

Якщо адреса відрізнятиметься від `https://meetly-api.goit.study`, замініть її у файлах `.env.example` і `README.md` шаблонів (`react-next-blended-starter-02`…`-04`) та рішень (`react-next-blended-solutions`, гілки `lesson-02`…`lesson-04`), а також на сторінках занять у Notion.
