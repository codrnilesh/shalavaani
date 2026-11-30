import fs from "node:fs";
import path from "node:path";
import { Pool, type QueryResult, type QueryResultRow } from "pg";

const DEFAULT_DATABASE_URL = "postgres://shalavaani:shalavaani@db:5432/shalavaani";

declare global {
  // eslint-disable-next-line no-var
  var __shalavaaniPool: Pool | undefined;
  // eslint-disable-next-line no-var
  var __shalavaaniSchemaPromise: Promise<void> | undefined;
}

export function getPool(): Pool {
  if (!global.__shalavaaniPool) {
    const connectionString = process.env.DATABASE_URL || DEFAULT_DATABASE_URL;
    const pool = new Pool({
      connectionString,
      max: 10,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 5000,
    });
    pool.on("error", (err) => {
      console.error("Unexpected PostgreSQL pool error:", err);
    });
    global.__shalavaaniPool = pool;
  }
  return global.__shalavaaniPool;
}

const SCHEMA_ADVISORY_LOCK_ID = 842901;

export async function ensureSchema(): Promise<void> {
  if (!global.__shalavaaniSchemaPromise) {
    global.__shalavaaniSchemaPromise = (async () => {
      const sqlPath = path.join(process.cwd(), "db", "init.sql");
      const sql = fs.readFileSync(sqlPath, "utf8");
      const client = await getPool().connect();
      try {
        await client.query("SELECT pg_advisory_lock($1)", [SCHEMA_ADVISORY_LOCK_ID]);
        await client.query(sql);
      } finally {
        await client.query("SELECT pg_advisory_unlock($1)", [SCHEMA_ADVISORY_LOCK_ID]).catch(() => {});
        client.release();
      }
    })().catch((err) => {
      global.__shalavaaniSchemaPromise = undefined;
      throw err;
    });
  }
  return global.__shalavaaniSchemaPromise;
}

export async function dbQuery<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params: unknown[] = []
): Promise<QueryResult<T>> {
  await ensureSchema();
  const pool = getPool();
  return pool.query<T>(text, params);
}
