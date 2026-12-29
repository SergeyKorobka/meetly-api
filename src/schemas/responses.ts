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
    id: z.string().meta({ description: "`m-01`…`m-20` у початкових мітапів, UUID у створених" }),
    title: z.string(),
    description: z.string(),
    category: z.string().meta({ description: "`id` категорії" }),
    format: z.enum(["online", "offline"]),
    city: z.string().nullable().meta({ description: "`null` для online" }),
    address: z.string().nullable().meta({ description: "`null` для online" }),
    link: z.string().nullable().meta({ description: "`null` для offline" }),
    date: z.string().meta({ description: "РРРР-ММ-ДД" }),
    time: z.string().meta({ description: "ГГ:ХХ" }),
    durationMin: z.number().int(),
    price: z.number().int().meta({ description: "Гривні, 0 — безкоштовно" }),
    capacity: z.number().int(),
    seatsLeft: z.number().int().meta({ description: "Враховує лише ваші реєстрації" }),
    speaker: z.strictObject({
      name: z.string(),
      role: z.string(),
      avatar: z.string().nullable().meta({ description: "Повна адреса зображення або `null`" }),
    }),
    coverImage: z.string().meta({ description: "Повна адреса зображення 1200×630" }),
    tags: z.array(z.string()),
    createdAt: timestamp,
    updatedAt: timestamp,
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

const registrationFields = {
  id: z.string(),
  meetupId: z.string(),
  name: z.string(),
  email: z.string(),
  tickets: z.number().int(),
  createdAt: timestamp,
};

export const registrationSchema = z.strictObject(registrationFields).meta({ id: "Registration" });

export const registrationResultSchema = z
  .strictObject({ registration: registrationSchema, seatsLeft: z.number().int() })
  .meta({ id: "RegistrationResult" });

export const userRegistrationSchema = z
  .strictObject({ ...registrationFields, meetup: meetupSchema })
  .meta({ id: "UserRegistration" });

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
      description: "Помилки за назвами полів. Вкладені поля через крапку: `speaker.name`",
    }),
  })
  .meta({ id: "ValidationError" });
