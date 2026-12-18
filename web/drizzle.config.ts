import { defineConfig } from 'drizzle-kit';

/**
 * Drizzle Kit generates the SQLite migrations in `drizzle/` from the schema.
 * Regenerate after changing `src/db/schema.ts` with `pnpm db:generate`.
 */
export default defineConfig({
  dialect: 'sqlite',
  schema: './src/db/schema.ts',
  out: './drizzle',
});
