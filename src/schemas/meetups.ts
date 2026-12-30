import { z } from "zod";
import "zod-openapi";
import { todayInKyiv } from "../lib/dates.js";
import { jsonObjectError } from "./common.js";

const MESSAGES = {
  title: "Назва — від 5 до 100 символів",
  description: "Опис — від 20 до 1000 символів",
  category: "Оберіть категорію",
  city: "Місто — від 2 до 50 символів",
  date: "Дата у форматі РРРР-ММ-ДД",
  pastDate: "Дата не може бути в минулому",
} as const;

export const REPEATED_PARAMETER_MESSAGE = "Параметр запиту не може повторюватися";
export const PER_PAGE_MESSAGE = "Кількість на сторінці — ціле число від 1 до 24";
export const TITLE_MESSAGE = MESSAGES.title;
const PAGE_MESSAGE = "Сторінка — ціле число від 1";

const text = (min: number, max: number, message: string) =>
  z
    .string({ error: message })
    .trim()
    .min(min, { error: message })
    .max(max, { error: message })
    .meta({ description: `${min}–${max} символів без пробілів по краях` });

/** The category check needs the database, so the schema takes it as a function. */
export function createMeetupBodySchema(categoryExists: (id: string) => boolean) {
  return z.strictObject(
    {
      title: text(5, 100, MESSAGES.title),
      description: text(20, 1000, MESSAGES.description),
      category: z
        .string({ error: MESSAGES.category })
        .refine(categoryExists, { error: MESSAGES.category })
        .meta({ description: "`id` з `GET /categories`" }),
      date: z.iso
        .date({ error: MESSAGES.date, abort: true })
        .refine((date) => date >= todayInKyiv(), { error: MESSAGES.pastDate })
        .meta({
          description: "РРРР-ММ-ДД, не раніше сьогодні за Києвом",
          override: ({ jsonSchema }) => {
            delete jsonSchema.pattern;
          },
        }),
      city: text(2, 50, MESSAGES.city).meta({
        description: "2–50 символів без пробілів по краях. Для онлайн-мітапу — «Онлайн»",
      }),
    },
    { error: jsonObjectError },
  );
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
  page: wholeNumber(PAGE_MESSAGE, 1).meta({
    description: "Ціле число від 1. Порожнє значення: 1",
    override: wholeNumberDocs({ minimum: 1 }),
  }),
  perPage: wholeNumber(PER_PAGE_MESSAGE, 6, 24).meta({
    description: "Ціле число від 1 до 24. Порожнє значення: 6",
    override: wholeNumberDocs({ minimum: 1, maximum: 24 }),
  }),
});

export type ListQuery = z.output<typeof listQuery>;
