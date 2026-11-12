import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";

const migrationNames = [
  "001_initial_schema.sql",
  "002_auth_sessions.sql",
  "003_balance_view.sql",
];
const migrationDirectory = path.join(process.cwd(), "prisma", "migrations", "0_init");
const baselinePath = path.join(migrationDirectory, "migration.sql");

await mkdir(migrationDirectory, { recursive: true });

const migrationSql = await Promise.all(
  migrationNames.map((name) =>
    readFile(path.join(process.cwd(), "server", "migrations", name), "utf8"),
  ),
);
const legacyMigrationRecords = migrationNames
  .map((name) => `('${name}')`)
  .join(", ");

const baseline = [
  "CREATE TABLE IF NOT EXISTS schema_migrations (filename TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW());",
  ...migrationSql,
  `INSERT INTO schema_migrations (filename) VALUES ${legacyMigrationRecords} ON CONFLICT (filename) DO NOTHING;`,
].join("\n\n");

await writeFile(baselinePath, baseline, "utf8");
console.log(`Created baseline migration (${(await stat(baselinePath)).size} bytes).`);
