import { getSql } from "@/lib/db";

type Tape = {
  fetchedAt: number;
  btc?: { series?: unknown[] };
  bch?: { series?: unknown[] };
};

type D1 = {
  prepare(sql: string): {
    bind(...values: unknown[]): {
      first<T>(): Promise<T | null>;
      run(): Promise<unknown>;
    };
  };
};

function usable(data: Tape | null): data is Tape {
  return Boolean(data && data.btc?.series?.length && data.bch?.series?.length);
}

async function d1(): Promise<D1 | null> {
  try {
    const mod = (await import(/* @vite-ignore */ "cloudflare:workers")) as {
      env?: { DB?: D1 };
    };
    return mod.env?.DB ?? null;
  } catch {
    return null;
  }
}

function parse(raw: string | null | undefined): Tape | null {
  if (!raw) return null;
  try {
    const data = JSON.parse(raw) as Tape;
    return usable(data) ? data : null;
  } catch {
    return null;
  }
}

/** Latest tape. Cloudflare D1 when the Worker binding exists, otherwise Postgres. */
export async function readTape<T>(): Promise<T | null> {
  try {
    const db = await d1();
    if (db) {
      const row = await db
        .prepare("select payload from cycle_store where id = 1")
        .bind()
        .first<{ payload: string }>();
      return parse(row?.payload) as T | null;
    }
    const sql = await getSql();
    const rows = await sql.query<{ payload: string }>(
      "select payload from cycle_store where id = 1",
    );
    return parse(rows[0]?.payload) as T | null;
  } catch (err) {
    console.error("[cycle] store read failed", err);
    return null;
  }
}

export async function writeTape(data: Tape): Promise<void> {
  const payload = JSON.stringify(data);
  const db = await d1();
  if (db) {
    await db
      .prepare(
        `insert into cycle_store (id, fetched_at, payload) values (1, ?, ?)
         on conflict (id) do update
           set fetched_at = excluded.fetched_at, payload = excluded.payload`,
      )
      .bind(data.fetchedAt, payload)
      .run();
    return;
  }
  const sql = await getSql();
  await sql.query(
    `insert into cycle_store (id, fetched_at, payload)
     values (1, $1, $2)
     on conflict (id) do update
       set fetched_at = excluded.fetched_at, payload = excluded.payload`,
    [data.fetchedAt, payload],
  );
}
