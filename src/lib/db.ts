import { Pool } from "pg";
import { attachDatabasePool } from "@vercel/functions";
import fs from "fs";
import path from "path";
import { createHash } from "crypto";

declare global {
  // eslint-disable-next-line no-var
  var __inviteazPool: Pool | undefined;
  // eslint-disable-next-line no-var
  var __inviteazSchemaReady: Promise<void> | undefined;
}

function createPool(): Pool {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error(
      "DATABASE_URL is not set. Add a Postgres connection string to your environment (see .env.example)."
    );
  }
  const pool = new Pool({
    connectionString,
    // Most managed Postgres providers (Neon, Supabase, Render, etc.) require
    // SSL. sslmode is usually already in the connection string, but this is
    // a safe default for providers that don't set it themselves.
    ssl: connectionString.includes("sslmode=disable") ? false : { rejectUnauthorized: false },
    // Without these, nothing here can ever time out — a wedged connection attempt, a stuck lock
    // (see ensureSchema's advisory lock below), or a runaway query all just hang forever, and on
    // Vercel that means every request blocks until the platform force-kills it at the function's
    // max duration, taking the whole site down with it. These bound every wait to single-digit
    // seconds instead, so the worst case is one fast failure (retried on the next request) rather
    // than a multi-minute outage. Comfortably above any legitimate query this app runs.
    connectionTimeoutMillis: 10_000,
    statement_timeout: 20_000,
    lock_timeout: 10_000,
    idle_in_transaction_session_timeout: 20_000,
    // statement_timeout/lock_timeout are enforced by Postgres itself, so they only help once a
    // query actually reaches the server. A pooled connection can also go silently dead — no clean
    // close, just a black hole (a network blip, Neon's proxy dropping it during maintenance) —
    // and a query sent over it then waits forever for a reply the server never even received,
    // which none of the settings above can catch. query_timeout is enforced client-side instead:
    // the pg library itself gives up after this long regardless of what the server does or
    // doesn't do. keepAlive makes that scenario rarer in the first place by having the OS
    // periodically probe idle connections, so a dead one is more likely to be caught and closed
    // before it's ever handed back out of the pool.
    query_timeout: 20_000,
    keepAlive: true,
    keepAliveInitialDelayMillis: 10_000,
    // The root cause of those silently dead connections (incident #5 in CLAUDE.md): Vercel
    // suspends a function instance between requests, and while it's suspended Neon's proxy drops
    // its idle connections. The pool's own idle-reaping timer can't fire while suspended, so on
    // the next request the pool happily hands out a connection that's already gone. Keeping this
    // short, combined with attachDatabasePool below, closes every idle connection cleanly *before*
    // the instance is allowed to suspend — nothing stale survives into the next request.
    idleTimeoutMillis: 5_000,
  });
  // Uses waitUntil to keep the instance alive until idleTimeoutMillis has passed and the pool's
  // idle clients are actually closed. A no-op outside Vercel (local dev, builds).
  attachDatabasePool(pool);
  return pool;
}

export function getPool(): Pool {
  if (!global.__inviteazPool) {
    global.__inviteazPool = createPool();
  }
  return global.__inviteazPool;
}

// Arbitrary fixed key for the schema-migration advisory lock — just needs to be unique to this
// purpose within the database; nothing else in the app takes advisory locks.
const SCHEMA_MIGRATION_LOCK_KEY = 727001727001;

/** Runs schema.sql (idempotent — CREATE TABLE/INDEX IF NOT EXISTS) once per process — but on
 * serverless, "once per process" doesn't mean "once overall": a deploy or a traffic burst spins
 * up many independent processes at once, each racing to run this same multi-statement DDL script
 * (one implicit transaction) against the same database. Two such transactions touching
 * overlapping tables in different orders can deadlock Postgres outright — this happened in
 * production. A session-held advisory lock serializes them: only one instance actually applies
 * the schema at a time, everyone else just waits (briefly, since a no-op re-run is fast) and then
 * finds it already done — no concurrent DDL, no deadlock.
 *
 * That wait is bounded by the pool's lock_timeout (see createPool) — if the lock holder ever dies
 * without releasing it (another production incident: a function killed mid-hold left the lock
 * orphaned, and every other instance's pg_advisory_lock call blocked forever with nothing to time
 * it out, hanging the entire site until Vercel force-killed each request at its max duration), this
 * throws instead of hanging, the promise below rejects, and the next call just retries. */
function ensureSchema(): Promise<void> {
  if (!global.__inviteazSchemaReady) {
    global.__inviteazSchemaReady = (async () => {
      const schemaPath = path.join(process.cwd(), "src", "lib", "schema.sql");
      const schema = fs.readFileSync(schemaPath, "utf-8");
      const hash = createHash("sha256").update(schema).digest("hex").slice(0, 32);

      // Fast path (every cold start once this deploy's schema has been applied): one tiny read.
      // Re-running the whole script is NOT harmless even when it changes nothing — every
      // `ALTER TABLE … ADD COLUMN IF NOT EXISTS` takes an ACCESS EXCLUSIVE lock on its table first,
      // so a fresh instance had to wait for every in-flight read of events/invitees/… and blocked
      // all of them meanwhile. One open transaction reading invitees was enough to make cold
      // requests fail ("lock timeout" / "Query read timeout"), which hit production on 2026-12-03.
      if (await schemaApplied(getPool(), hash)) return;

      const client = await getPool().connect();
      let failure: Error | undefined;
      try {
        await client.query("SELECT pg_advisory_lock($1)", [SCHEMA_MIGRATION_LOCK_KEY]);
        try {
          // Another instance may have applied it while we waited for the lock.
          if (!(await schemaApplied(client, hash))) {
            console.info(`[db] applying schema ${hash}`);
            // The full script gets a longer budget than an ordinary query; each lock wait inside it
            // is still capped by lock_timeout, so a stuck lock fails fast rather than hanging.
            await client.query("SET statement_timeout = 60000");
            try {
              await client.query({ text: schema, query_timeout: 60_000 } as any);
              await client.query("INSERT INTO schema_versions (hash) VALUES ($1) ON CONFLICT DO NOTHING", [hash]);
            } finally {
              await client.query("RESET statement_timeout");
            }
          }
        } finally {
          await client.query("SELECT pg_advisory_unlock($1)", [SCHEMA_MIGRATION_LOCK_KEY]);
        }
      } catch (err) {
        failure = err as Error;
        throw err;
      } finally {
        // Passing the error destroys the client instead of returning it to the pool — a connection
        // that just failed (possibly dead, possibly still holding the advisory lock) must never be
        // handed to the next query.
        client.release(failure);
      }
    })();
    // Never leave this process permanently broken from one failed attempt (e.g. a transient
    // deadlock elsewhere, or a real schema bug) — let the next call retry from scratch instead of
    // reusing a rejected promise forever. Callers already awaiting this particular attempt still
    // see it reject normally; this only affects what happens on the *next* call.
    global.__inviteazSchemaReady.catch(() => { global.__inviteazSchemaReady = undefined; });
  }
  return global.__inviteazSchemaReady;
}

/** Has this exact schema.sql (by hash) already been applied? Hashes are kept as a set, not one
 * "current version", so during a deploy the old and new instances each find their own and neither
 * re-applies. False when the table doesn't exist yet (a database from before this check). */
async function schemaApplied(db: { query: Pool["query"] }, hash: string): Promise<boolean> {
  try {
    const r = await db.query("SELECT 1 FROM schema_versions WHERE hash = $1", [hash]);
    return (r.rowCount ?? 0) > 0;
  } catch (err) {
    if ((err as { code?: string })?.code === "42P01") return false; // undefined_table
    throw err;
  }
}

// Errors that mean "this connection was dead or died under us", not "the query was wrong". When
// one hits a read-only statement it's always safe to just try again: pg-pool has already destroyed
// the failed client (pool.query releases with the error), so the retry gets a fresh connection.
const CONNECTION_FAILURE = /Query read timeout|Connection terminated|ECONNRESET|EPIPE|ETIMEDOUT|socket hang up|Client has encountered a connection error/i;
const READ_ONLY = /^\s*(SELECT|WITH)\b/i;

/** ensureSchema, retried once if the attempt died on a dead connection rather than a real error. */
async function schemaReady(): Promise<void> {
  try {
    await ensureSchema();
  } catch (err) {
    if (!CONNECTION_FAILURE.test(String((err as Error)?.message))) throw err;
    console.warn("[db] retrying schema check on a fresh connection after:", (err as Error).message);
    await ensureSchema();
  }
}

async function runQuery(pgText: string, params: any[]) {
  try {
    return await getPool().query(pgText, params);
  } catch (err) {
    // Writes are never retried: a timed-out write may still have been applied server-side.
    if (!READ_ONLY.test(pgText) || !CONNECTION_FAILURE.test(String((err as Error)?.message))) throw err;
    console.warn("[db] retrying read on a fresh connection after:", (err as Error).message);
    return await getPool().query(pgText, params);
  }
}

/** Run a query, converting `?` placeholders (kept from the original SQLite
 * query text throughout the model files) into Postgres's `$1, $2...` style,
 * and returns the row array — matching the shape callers already expect.
 */
export async function query<T = any>(text: string, params: any[] = []): Promise<T[]> {
  await schemaReady();
  let i = 0;
  const pgText = text.replace(/\?/g, () => `$${++i}`);
  const result = await runQuery(pgText, params);
  return result.rows as T[];
}

export async function queryOne<T = any>(text: string, params: any[] = []): Promise<T | undefined> {
  const rows = await query<T>(text, params);
  return rows[0];
}

export async function exec(text: string, params: any[] = []): Promise<number> {
  await schemaReady();
  let i = 0;
  const pgText = text.replace(/\?/g, () => `$${++i}`);
  const result = await runQuery(pgText, params);
  return result.rowCount ?? 0;
}

export interface Tx {
  query<T = any>(text: string, params?: any[]): Promise<T[]>;
  exec(text: string, params?: any[]): Promise<number>;
}

/** Runs `fn` inside one BEGIN/COMMIT on a single pooled connection (same `?` placeholders as
 * query/exec). Anything `fn` throws rolls the whole thing back and is rethrown. Never retried — a
 * transaction is a write. Used where a check and its write must not interleave with another request
 * (e.g. seating capacity: `SELECT … FOR UPDATE` the table, count, then assign). */
export async function transaction<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  await schemaReady();
  const client = await getPool().connect();
  const toPg = (text: string) => { let i = 0; return text.replace(/\?/g, () => `$${++i}`); };
  let dead: Error | undefined;
  try {
    await client.query("BEGIN");
    const tx: Tx = {
      query: async (text, params = []) => (await client.query(toPg(text), params)).rows,
      exec: async (text, params = []) => (await client.query(toPg(text), params)).rowCount ?? 0,
    };
    const result = await fn(tx);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    if (CONNECTION_FAILURE.test(String((err as Error)?.message))) dead = err as Error;
    else await client.query("ROLLBACK").catch((e) => { dead = e; });
    throw err;
  } finally {
    // A dead connection is destroyed rather than handed to the next query (see ensureSchema).
    client.release(dead);
  }
}
