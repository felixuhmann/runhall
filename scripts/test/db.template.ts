import { migrateTemplate } from "../fresh-database.mts";

export default async function setup() {
  await migrateTemplate();
}
