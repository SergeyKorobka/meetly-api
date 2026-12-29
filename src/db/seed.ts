import type { Db } from "./client.js";
import { categories, meetups } from "./schema.js";
import { CATEGORY_SEED, MEETUP_SEED } from "./seedData.js";

/** The categories and the 20 initial meetups. Safe to run again: existing rows are updated. */
export function seedInitialData(db: Db): void {
  db.transaction((tx) => {
    for (const [position, { id, name }] of CATEGORY_SEED.entries()) {
      const values = { name, position };
      tx.insert(categories)
        .values({ id, ...values })
        .onConflictDoUpdate({ target: categories.id, set: values })
        .run();
    }
    for (const { id, category, speaker, ...meetup } of MEETUP_SEED) {
      const values = {
        ...meetup,
        ownerId: null,
        titleLower: meetup.title.toLowerCase(),
        categoryId: category,
        speakerName: speaker.name,
        speakerRole: speaker.role,
        speakerAvatar: speaker.avatar,
        updatedAt: meetup.createdAt,
      };
      tx.insert(meetups)
        .values({ id, ...values })
        .onConflictDoUpdate({ target: meetups.id, set: values })
        .run();
    }
  });
}
