import { z } from "zod";

/** Response bodies. Strict, so the tests prove that a real response has no other fields. */

const timestamp = z.string().meta({
  description: "ISO 8601, UTC",
  example: "2027-01-15T09:30:00.000Z",
});

export const categorySchema = z
  .strictObject({ id: z.string(), name: z.string() })
  .meta({ id: "Category" });

export const meetupSchema = z
  .strictObject({
    id: z.string().meta({ description: "`m-01`…`m-12` у початкових мітапів, UUID у створених" }),
    title: z.string(),
    description: z.string(),
    category: z.string().meta({ description: "`id` категорії" }),
    date: z.string().meta({ description: "РРРР-ММ-ДД" }),
    city: z.string().meta({ description: "Місто або «Онлайн»" }),
    coverImage: z.string().meta({ description: "Повна адреса зображення 1200×630" }),
    isOwn: z.boolean().meta({ description: "Мітап створили ви" }),
  })
  .meta({ id: "Meetup" });

export const meetupListSchema = z
  .strictObject({
    meetups: z.array(meetupSchema),
    page: z.number().int(),
    perPage: z.number().int(),
    totalItems: z.number().int(),
    totalPages: z.number().int().meta({ description: "0, якщо мітапів немає" }),
  })
  .meta({ id: "MeetupList" });

export const userSchema = z
  .strictObject({
    id: z.string(),
    email: z.string(),
    createdAt: timestamp,
    updatedAt: timestamp,
  })
  .meta({ id: "User" });

export const tokenSchema = z
  .strictObject({ token: z.string().meta({ description: "Токен для заголовка Authorization" }) })
  .meta({ id: "Token" });

export const healthSchema = z.strictObject({ status: z.literal("ok") }).meta({ id: "Health" });

export const errorSchema = z.strictObject({ message: z.string() }).meta({ id: "Error" });

export const validationErrorSchema = z
  .strictObject({
    message: z.string().meta({ description: "Текст першої помилки" }),
    errors: z.record(z.string(), z.array(z.string())).meta({
      description: "Помилки за назвами полів",
    }),
  })
  .meta({ id: "ValidationError" });
