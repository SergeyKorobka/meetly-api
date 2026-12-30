import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

// Timestamps (`createdAt`, `updatedAt`, `expiresAt`) are ISO 8601 strings in UTC.

export const owners = sqliteTable("owners", {
  id: text().primaryKey(),
  createdAt: text().notNull(),
});

export const apiTokens = sqliteTable("api_tokens", {
  id: text().primaryKey(),
  token: text().notNull().unique(),
  email: text().notNull().unique(),
  ownerId: text()
    .notNull()
    .references(() => owners.id),
  createdAt: text().notNull(),
});

export const users = sqliteTable("users", {
  id: text().primaryKey(),
  email: text().notNull().unique(),
  passwordHash: text().notNull(),
  ownerId: text()
    .notNull()
    .references(() => owners.id),
  createdAt: text().notNull(),
  updatedAt: text().notNull(),
});

export const sessions = sqliteTable("sessions", {
  id: text().primaryKey(),
  token: text().notNull().unique(),
  userId: text()
    .notNull()
    .references(() => users.id),
  expiresAt: text().notNull(),
  createdAt: text().notNull(),
});

export const categories = sqliteTable("categories", {
  id: text().primaryKey(),
  name: text().notNull(),
  position: integer().notNull(),
});

export const meetups = sqliteTable(
  "meetups",
  {
    id: text().primaryKey(),
    /** NULL: an initial meetup, visible to everyone and read-only. */
    ownerId: text().references(() => owners.id),
    title: text().notNull(),
    /** For search and uniqueness: SQLite folds the case of ASCII letters only, not Cyrillic. */
    titleLower: text().notNull(),
    description: text().notNull(),
    categoryId: text()
      .notNull()
      .references(() => categories.id),
    /** For an initial meetup this is the date before the shift, see `initialMeetupsShift`. */
    date: text().notNull(),
    city: text().notNull(),
    /** The image path under IMAGES_BASE_URL. */
    coverImage: text().notNull(),
  },
  (table) => [index("meetups_ownerId_idx").on(table.ownerId)],
);
