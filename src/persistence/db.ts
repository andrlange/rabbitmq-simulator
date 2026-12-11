/**
 * Local persistence in IndexedDB (Dexie). Some browsers restrict IndexedDB
 * under file:// or in private windows: then everything stays in memory and the
 * UI tells the user to export scenarios.
 */
import { Dexie, type EntityTable } from "dexie";
import { type Scenario, parseScenario } from "../engine/scenario";

export interface StoredScenario {
  id: string;
  name: string;
  updatedAt: number;
  data: unknown;
}

interface SessionRow {
  key: string;
  data: unknown;
}

class Db extends Dexie {
  scenarios!: EntityTable<StoredScenario, "id">;
  session!: EntityTable<SessionRow, "key">;

  constructor() {
    super("rmqsim");
    this.version(1).stores({ scenarios: "id, updatedAt", session: "key" });
  }
}

let db: Db | null = null;
const memory = { scenarios: new Map<string, StoredScenario>(), current: null as unknown };

export type StorageMode = "indexeddb" | "memory";

/** Opens the database; resolves to "memory" if IndexedDB is unavailable. */
export async function openStorage(): Promise<StorageMode> {
  try {
    if (typeof indexedDB === "undefined") return "memory";
    const d = new Db();
    await d.open();
    db = d;
    return "indexeddb";
  } catch {
    db = null;
    return "memory";
  }
}

export async function saveCurrent(s: Scenario): Promise<void> {
  if (db) await db.session.put({ key: "current", data: s });
  else memory.current = s;
}

export async function loadCurrent(): Promise<Scenario | null> {
  const data = db ? (await db.session.get("current"))?.data : memory.current;
  if (data === undefined || data === null) return null;
  const r = parseScenario(data);
  return r.ok ? r.scenario : null;
}

export async function listScenarios(): Promise<StoredScenario[]> {
  const all = db ? await db.scenarios.toArray() : [...memory.scenarios.values()];
  return all.toSorted((a, b) => b.updatedAt - a.updatedAt);
}

export async function storeScenario(id: string, name: string, s: Scenario, now: number): Promise<void> {
  const row: StoredScenario = { id, name, updatedAt: now, data: s };
  if (db) await db.scenarios.put(row);
  else memory.scenarios.set(id, row);
}

export async function deleteScenario(id: string): Promise<void> {
  if (db) await db.scenarios.delete(id);
  else memory.scenarios.delete(id);
}
