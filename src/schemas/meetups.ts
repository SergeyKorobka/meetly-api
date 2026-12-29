import { z } from "zod";
import "zod-openapi";
import { todayInKyiv } from "../lib/dates.js";
import { jsonObjectError } from "./common.js";

const MESSAGES = {
  title: "Назва — від 5 до 100 символів",
  description: "Опис — від 20 до 1000 символів",
  category: "Оберіть категорію",
  format: "Оберіть формат",
  city: "Вкажіть місто",
  address: "Вкажіть адресу",
  link: "Вкажіть посилання на трансляцію",
  date: "Дата у форматі РРРР-ММ-ДД",
  pastDate: "Дата не може бути в минулому",
  time: "Час у форматі ГГ:ХХ",
  durationMin: "Тривалість — від 30 до 480 хвилин",
  price: "Ціна — ціле число від 0 до 10000",
  capacity: "Кількість місць — від 1 до 1000",
  speakerName: "Вкажіть імʼя спікера",
  speakerRole: "Вкажіть роль спікера",
  tags: "До 5 тегів",
} as const;

export const REPEATED_PARAMETER_MESSAGE = "Параметр запиту не може повторюватися";
export const PER_PAGE_MESSAGE = "Кількість на сторінці — ціле число від 1 до 24";
export const TITLE_MESSAGE = MESSAGES.title;
const PAGE_MESSAGE = "Сторінка — ціле число від 1";
const SORT_MESSAGE = "Сортування: date, -date, price або -price";
const FORMAT_QUERY_MESSAGE = "Формат: online або offline";

const text = (min: number, max: number, message: string) =>
  z
    .string({ error: message })
    .trim()
    .min(min, { error: message })
    .max(max, { error: message })
    .meta({ description: `${min}–${max} символів без пробілів по краях` });

const whole = (min: number, max: number, message: string) =>
  z
    .number({ error: message })
    .int({ error: message })
    .min(min, { error: message })
    .max(max, { error: message });

/** The rule depends on `format`, so the length is checked in `checkPlace`. */
const place = (message: string, description: string) =>
  z
    .string({ error: message })
    .trim()
    .nullable()
    .default(null)
    .meta({
      description,
      // The default is internal: in the docs the field is just optional.
      override: ({ jsonSchema }) => {
        delete jsonSchema.default;
      },
    });

const within = (value: string | null, min: number, max: number) =>
  value !== null && value.length >= min && value.length <= max;

const httpsUrl = z.url({ protocol: /^https$/ }).max(500);

/** The category check needs the database, so the schemas take it as a function. */
export function createMeetupSchemas(categoryExists: (id: string) => boolean) {
  const fields = z.strictObject(
    {
      title: text(5, 100, MESSAGES.title),
      description: text(20, 1000, MESSAGES.description),
      category: z
        .string({ error: MESSAGES.category })
        .refine(categoryExists, { error: MESSAGES.category })
        .meta({ description: "`id` з `GET /categories`" }),
      format: z.enum(["online", "offline"], { error: MESSAGES.format }),
      city: place(MESSAGES.city, "Лише для offline, 2–50 символів"),
      address: place(MESSAGES.address, "Лише для offline, 5–120 символів"),
      link: place(MESSAGES.link, "Лише для online, адреса з `https://`"),
      date: z.iso
        .date({ error: MESSAGES.date, abort: true })
        .refine((date) => date >= todayInKyiv(), { error: MESSAGES.pastDate })
        .meta({
          description: "РРРР-ММ-ДД, не раніше сьогодні за Києвом",
          override: ({ jsonSchema }) => {
            delete jsonSchema.pattern;
          },
        }),
      time: z
        .string({ error: MESSAGES.time })
        .regex(/^([01]\d|2[0-3]):[0-5]\d$/, { error: MESSAGES.time }),
      durationMin: whole(30, 480, MESSAGES.durationMin),
      price: whole(0, 10000, MESSAGES.price).meta({
        description: "Ціна в гривнях, 0 — безкоштовно",
      }),
      capacity: whole(1, 1000, MESSAGES.capacity),
      speaker: z.strictObject(
        {
          name: text(2, 60, MESSAGES.speakerName),
          role: text(2, 60, MESSAGES.speakerRole),
        },
        { error: (issue) => (issue.code === "invalid_type" ? MESSAGES.speakerName : undefined) },
      ),
      tags: z
        .array(
          z
            .string({ error: MESSAGES.tags })
            .trim()
            .min(2, { error: MESSAGES.tags })
            .max(20, { error: MESSAGES.tags }),
          { error: MESSAGES.tags },
        )
        .max(5, { error: MESSAGES.tags })
        .default([])
        .meta({
          description: "До 5 тегів по 2–20 символів",
          override: ({ jsonSchema }) => {
            delete jsonSchema.default;
          },
        }),
    },
    { error: jsonObjectError },
  );

  /** The whole meetup. The fields of the other format are always stored as null. */
  const body = fields
    .superRefine((meetup, ctx) => {
      const add = (field: "city" | "address" | "link") =>
        ctx.addIssue({ code: "custom", path: [field], message: MESSAGES[field] });
      if (meetup.format === "online") {
        if (!httpsUrl.safeParse(meetup.link).success) add("link");
        return;
      }
      if (!within(meetup.city, 2, 50)) add("city");
      if (!within(meetup.address, 5, 120)) add("address");
    })
    .transform((meetup) =>
      meetup.format === "online"
        ? { ...meetup, city: null, address: null }
        : { ...meetup, link: null },
    );

  /** Only for the docs: PATCH checks the changed meetup as a whole with `body`. */
  const patchDocs = fields.extend({ speaker: fields.shape.speaker.partial() }).partial();

  return { body, fields, patchDocs };
}

/** An empty query value (`?category=`) means «not set». */
const emptyToUnset = (value: string) => value || undefined;

/** A whole number in the query. Rejects what `Number()` allows: "1e3", "0x10", " 5". */
const wholeNumber = (message: string, fallback: number, max = Number.MAX_SAFE_INTEGER) =>
  z
    .string({ error: message })
    .regex(/^\d*$/, { error: message })
    .transform((value) => (value === "" ? undefined : Number(value)))
    .pipe(
      z
        .number()
        .int({ error: message })
        .min(1, { error: message })
        .max(max, { error: message })
        .default(fallback),
    )
    .default(fallback);

/** In the docs a number is a number. No `default`: Swagger UI would copy it into the input. */
function wholeNumberDocs(limits: { minimum: number; maximum?: number }) {
  return ({ jsonSchema }: { jsonSchema: Record<string, unknown> }) => {
    delete jsonSchema.pattern;
    Object.assign(jsonSchema, { type: "integer" }, limits);
  };
}

export const listQuery = z.object({
  search: z
    .string()
    .trim()
    .transform(emptyToUnset)
    .optional()
    .meta({ description: "Частина назви, без урахування регістру. Порожнє значення: без пошуку" }),
  category: z.string().transform(emptyToUnset).optional().meta({
    description: "`id` категорії. Порожнє значення: усі категорії. Невідома: порожній список",
  }),
  format: z
    .enum(["", "online", "offline"], { error: FORMAT_QUERY_MESSAGE })
    .transform((value) => value || undefined)
    .optional()
    .meta({
      description: "Формат мітапу. Порожнє значення: усі формати",
      override: ({ jsonSchema }) => {
        jsonSchema.enum = ["online", "offline"];
      },
    }),
  page: wholeNumber(PAGE_MESSAGE, 1).meta({
    description: "Ціле число від 1. Порожнє значення: 1",
    override: wholeNumberDocs({ minimum: 1 }),
  }),
  perPage: wholeNumber(PER_PAGE_MESSAGE, 6, 24).meta({
    description: "Ціле число від 1 до 24. Порожнє значення: 6",
    override: wholeNumberDocs({ minimum: 1, maximum: 24 }),
  }),
  sort: z
    .enum(["", "date", "-date", "price", "-price"], { error: SORT_MESSAGE })
    .transform((value) => value || "date")
    .default("date")
    .meta({
      description:
        "`date` і `price` — за зростанням, `-date` і `-price` — за спаданням. Однакові значення впорядковано за `id`. Порожнє значення: `date`",
      override: ({ jsonSchema }) => {
        jsonSchema.enum = ["date", "-date", "price", "-price"];
      },
    }),
});

export type ListQuery = z.output<typeof listQuery>;
