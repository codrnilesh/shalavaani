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
    global.__shalavaaniPool = new Pool({
      connectionString,
      max: 10,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 5000,
    });
  }
  return global.__shalavaaniPool;
}

export async function ensureSchema(): Promise<void> {
  if (!global.__shalavaaniSchemaPromise) {
    global.__shalavaaniSchemaPromise = (async () => {
      const sqlPath = path.join(process.cwd(), "db", "init.sql");
      const sql = fs.readFileSync(sqlPath, "utf8");
      const pool = getPool();
      await pool.query(sql);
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
