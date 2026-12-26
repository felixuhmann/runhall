import { migrateTemplate } from "./fresh-database.mjs";

export default async function setup() {
  await migrateTemplate();
}
