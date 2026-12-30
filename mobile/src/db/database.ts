import { Platform } from "react-native";
import * as SQLite from "expo-sqlite";
import {
  isSqlJsFallbackNeeded,
  openSqlJsDatabase,
  type AppDatabase,
} from "./sqlJsDatabase";

const DB_NAME = "poultrytech_offline.db";

let db: AppDatabase | null = null;
let opening: Promise<AppDatabase> | null = null;

/** Prefer async open on web so the sqlite worker can finish booting. */
export async function openDb(): Promise<AppDatabase> {
  if (db) return db;
  if (!opening) {
    opening = (async () => {
      if (Platform.OS === "web" && isSqlJsFallbackNeeded()) {
        db = await openSqlJsDatabase();
        return db;
      }
      try {
        db = await SQLite.openDatabaseAsync(DB_NAME);
        return db;
      } catch (err) {
        // Last resort: sync open (works after WorkerChannel timeout patch).
        try {
          db = SQLite.openDatabaseSync(DB_NAME);
          return db;
        } catch {
          // iOS Safari / locked-down browsers: no SharedArrayBuffer for expo-sqlite.
          if (Platform.OS === "web") {
            db = await openSqlJsDatabase();
            return db;
          }
          throw err instanceof Error ? err : new Error(String(err));
        }
      }
    })().finally(() => {
      opening = null;
    });
  }
  return opening;
}

export function getDb(): AppDatabase {
  if (db) return db;
  if (Platform.OS === "web" && isSqlJsFallbackNeeded()) {
    throw new Error("Database not ready. Call initOfflineDb() first.");
  }
  db = SQLite.openDatabaseSync(DB_NAME);
  return db;
}

export async function migrateDb() {
  const database = await openDb();
  // WAL is unreliable in expo-sqlite's web worker and can yield empty sync
  // results ("Unexpected end of JSON input"). Use DELETE on web.
  const journalMode = Platform.OS === "web" ? "DELETE" : "WAL";
  await database.execAsync(`
    PRAGMA journal_mode = ${journalMode};
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS meta (
      key TEXT PRIMARY KEY NOT NULL,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS farms (
      id TEXT PRIMARY KEY NOT NULL,
      farm_name TEXT NOT NULL,
      grower_name TEXT NOT NULL,
      farm_number TEXT,
      phone_number TEXT,
      email TEXT,
      notes TEXT,
      number_of_houses INTEGER NOT NULL DEFAULT 0,
      number_of_generators INTEGER,
      growth_rate_lbs_per_day REAL,
      generator_service_date TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      deleted_at TEXT
    );

    CREATE TABLE IF NOT EXISTS houses (
      id TEXT PRIMARY KEY NOT NULL,
      farm_id TEXT NOT NULL,
      house_number INTEGER NOT NULL,
      square_footage REAL NOT NULL DEFAULT 29700,
      total_fan_cfm REAL,
      total_power_cfm REAL,
      number_of_fans INTEGER,
      logged_temp TEXT,
      logged_temp_at TEXT,
      deleted_at TEXT,
      FOREIGN KEY (farm_id) REFERENCES farms(id)
    );

    CREATE TABLE IF NOT EXISTS flocks (
      id TEXT PRIMARY KEY NOT NULL,
      farm_id TEXT NOT NULL,
      flock_number TEXT NOT NULL,
      placement_date TEXT NOT NULL,
      projected_catch_date TEXT,
      actual_catch_date TEXT,
      growth_rate_lbs_per_day REAL,
      flock_status TEXT NOT NULL DEFAULT 'ACTIVE',
      FOREIGN KEY (farm_id) REFERENCES farms(id)
    );

    CREATE TABLE IF NOT EXISTS house_flocks (
      id TEXT PRIMARY KEY NOT NULL,
      flock_id TEXT NOT NULL,
      house_id TEXT NOT NULL,
      placed_bird_count INTEGER NOT NULL,
      placement_date TEXT,
      catch_date TEXT,
      catch_time TEXT,
      FOREIGN KEY (flock_id) REFERENCES flocks(id),
      FOREIGN KEY (house_id) REFERENCES houses(id)
    );

    CREATE TABLE IF NOT EXISTS daily_mortality (
      id TEXT PRIMARY KEY NOT NULL,
      house_flock_id TEXT NOT NULL,
      mortality_date TEXT NOT NULL,
      bird_age_in_days INTEGER NOT NULL,
      daily_mortality_count INTEGER NOT NULL DEFAULT 0,
      cull_count INTEGER NOT NULL DEFAULT 0,
      total_daily_loss INTEGER NOT NULL DEFAULT 0,
      mortality_cause TEXT NOT NULL DEFAULT 'UNKNOWN',
      comments TEXT,
      is_draft INTEGER NOT NULL DEFAULT 0,
      UNIQUE(house_flock_id, mortality_date),
      FOREIGN KEY (house_flock_id) REFERENCES house_flocks(id)
    );

    CREATE TABLE IF NOT EXISTS farm_visits (
      id TEXT PRIMARY KEY NOT NULL,
      farm_id TEXT NOT NULL,
      flock_id TEXT,
      visit_date TEXT NOT NULL,
      visit_type TEXT NOT NULL DEFAULT 'ROUTINE_SERVICE',
      bird_age_in_days INTEGER,
      general_bird_condition TEXT,
      notes TEXT,
      follow_up_required INTEGER NOT NULL DEFAULT 0,
      follow_up_date TEXT,
      logged_at TEXT,
      FOREIGN KEY (farm_id) REFERENCES farms(id)
    );

    CREATE TABLE IF NOT EXISTS last_feed_orders (
      id TEXT PRIMARY KEY NOT NULL,
      farm_id TEXT NOT NULL,
      flock_id TEXT,
      order_date TEXT NOT NULL,
      order_time TEXT,
      notes TEXT,
      calculated_at TEXT,
      created_at TEXT,
      FOREIGN KEY (farm_id) REFERENCES farms(id)
    );

    CREATE TABLE IF NOT EXISTS lfo_house_inventory (
      id TEXT PRIMARY KEY NOT NULL,
      lfo_id TEXT NOT NULL,
      house_id TEXT NOT NULL,
      bin_a_pounds REAL NOT NULL DEFAULT 0,
      bin_b_pounds REAL NOT NULL DEFAULT 0,
      feed_up_at TEXT,
      consumption_rate REAL NOT NULL DEFAULT 0.45,
      head_count INTEGER,
      FOREIGN KEY (lfo_id) REFERENCES last_feed_orders(id),
      FOREIGN KEY (house_id) REFERENCES houses(id)
    );

    CREATE TABLE IF NOT EXISTS follow_up_completions (
      id TEXT PRIMARY KEY NOT NULL,
      farm_id TEXT NOT NULL,
      flock_id TEXT,
      scheduled_date TEXT NOT NULL,
      label TEXT NOT NULL,
      completed_at TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'COMPLETED',
      UNIQUE(farm_id, scheduled_date, label),
      FOREIGN KEY (farm_id) REFERENCES farms(id)
    );

    CREATE TABLE IF NOT EXISTS schedule_extras (
      id TEXT PRIMARY KEY NOT NULL,
      farm_id TEXT NOT NULL,
      flock_id TEXT,
      visit_date TEXT NOT NULL,
      label TEXT NOT NULL,
      replaces_date TEXT,
      FOREIGN KEY (farm_id) REFERENCES farms(id)
    );

    CREATE TABLE IF NOT EXISTS farm_issues (
      id TEXT PRIMARY KEY NOT NULL,
      farm_id TEXT NOT NULL,
      house_id TEXT,
      flock_id TEXT,
      date_reported TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'OTHER',
      priority TEXT NOT NULL DEFAULT 'MEDIUM',
      description TEXT NOT NULL,
      corrective_action TEXT,
      assigned_to TEXT,
      status TEXT NOT NULL DEFAULT 'OPEN',
      FOREIGN KEY (farm_id) REFERENCES farms(id)
    );

    CREATE TABLE IF NOT EXISTS litter_events (
      id TEXT PRIMARY KEY NOT NULL,
      farm_id TEXT NOT NULL,
      house_id TEXT,
      event_date TEXT NOT NULL,
      event_type TEXT NOT NULL DEFAULT 'FULL_LITTER_CLEANOUT',
      litter_depth REAL,
      contractor TEXT,
      cost REAL,
      notes TEXT,
      FOREIGN KEY (farm_id) REFERENCES farms(id)
    );

    CREATE TABLE IF NOT EXISTS generator_logs (
      id TEXT PRIMARY KEY NOT NULL,
      farm_id TEXT NOT NULL,
      log_date TEXT NOT NULL,
      gen1_hours REAL,
      gen2_hours REAL,
      gen3_hours REAL,
      gen4_hours REAL,
      notes TEXT,
      FOREIGN KEY (farm_id) REFERENCES farms(id)
    );

    CREATE TABLE IF NOT EXISTS service_forms (
      id TEXT PRIMARY KEY NOT NULL,
      farm_id TEXT NOT NULL,
      flock_id TEXT,
      form_kind TEXT NOT NULL,
      form_date TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      visit_id TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (farm_id) REFERENCES farms(id)
    );

    CREATE TABLE IF NOT EXISTS feed_deliveries (
      id TEXT PRIMARY KEY NOT NULL,
      flock_id TEXT,
      house_flock_id TEXT,
      delivery_date TEXT NOT NULL,
      feed_type TEXT,
      feed_mill TEXT,
      ticket_number TEXT,
      pounds_delivered REAL NOT NULL,
      notes TEXT,
      FOREIGN KEY (flock_id) REFERENCES flocks(id),
      FOREIGN KEY (house_flock_id) REFERENCES house_flocks(id)
    );

    CREATE INDEX IF NOT EXISTS idx_houses_farm ON houses(farm_id);
    CREATE INDEX IF NOT EXISTS idx_flocks_farm ON flocks(farm_id);
    CREATE INDEX IF NOT EXISTS idx_hf_flock ON house_flocks(flock_id);
    CREATE INDEX IF NOT EXISTS idx_mort_hf_date ON daily_mortality(house_flock_id, mortality_date);
    CREATE INDEX IF NOT EXISTS idx_fuc_farm ON follow_up_completions(farm_id);
    CREATE INDEX IF NOT EXISTS idx_issues_farm ON farm_issues(farm_id);
    CREATE INDEX IF NOT EXISTS idx_litter_farm ON litter_events(farm_id);
    CREATE INDEX IF NOT EXISTS idx_generator_farm ON generator_logs(farm_id);
    CREATE INDEX IF NOT EXISTS idx_feed_flock ON feed_deliveries(flock_id);
    CREATE INDEX IF NOT EXISTS idx_service_forms_farm ON service_forms(farm_id);

    CREATE TABLE IF NOT EXISTS service_form_drafts (
      farm_id TEXT NOT NULL,
      form_kind TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (farm_id, form_kind)
    );
  `);

  // Older installs may not have service_forms yet.
  const serviceForms = await database.getAllAsync<{ name: string }>(
    "SELECT name FROM sqlite_master WHERE type='table' AND name='service_forms'",
  );
  if (serviceForms.length === 0) {
    await database.execAsync(`
      CREATE TABLE IF NOT EXISTS service_forms (
        id TEXT PRIMARY KEY NOT NULL,
        farm_id TEXT NOT NULL,
        flock_id TEXT,
        form_kind TEXT NOT NULL,
        form_date TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        visit_id TEXT,
        created_at TEXT NOT NULL,
        FOREIGN KEY (farm_id) REFERENCES farms(id)
      );
      CREATE INDEX IF NOT EXISTS idx_service_forms_farm ON service_forms(farm_id);
    `);
  } else {
    const serviceFormCols = await database.getAllAsync<{ name: string }>(
      "PRAGMA table_info(service_forms)",
    );
    if (!serviceFormCols.some((c) => c.name === "visit_id")) {
      await database.execAsync("ALTER TABLE service_forms ADD COLUMN visit_id TEXT");
    }
  }

  await database.execAsync(`
    CREATE TABLE IF NOT EXISTS service_form_drafts (
      farm_id TEXT NOT NULL,
      form_kind TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (farm_id, form_kind)
    );
  `);

  // Existing installs created houses without deleted_at — add if missing
  const houseCols = await database.getAllAsync<{ name: string }>("PRAGMA table_info(houses)");
  if (!houseCols.some((c) => c.name === "deleted_at")) {
    await database.execAsync("ALTER TABLE houses ADD COLUMN deleted_at TEXT");
  }
  // Logged house temperature for service report prefill (°F as text)
  if (!houseCols.some((c) => c.name === "logged_temp")) {
    await database.execAsync("ALTER TABLE houses ADD COLUMN logged_temp TEXT");
  }
  if (!houseCols.some((c) => c.name === "logged_temp_at")) {
    await database.execAsync("ALTER TABLE houses ADD COLUMN logged_temp_at TEXT");
  }
  if (!houseCols.some((c) => c.name === "total_power_cfm")) {
    await database.execAsync("ALTER TABLE houses ADD COLUMN total_power_cfm REAL");
  }

  // Schedule dismissals: COMPLETED (crossed out until midnight) vs DISMISSED (gone now)
  const fucCols = await database.getAllAsync<{ name: string }>(
    "PRAGMA table_info(follow_up_completions)",
  );
  if (fucCols.length > 0 && !fucCols.some((c) => c.name === "status")) {
    await database.execAsync(
      "ALTER TABLE follow_up_completions ADD COLUMN status TEXT NOT NULL DEFAULT 'COMPLETED'",
    );
  }

  // Soft-delete farms (permanent remove from all lists)
  const farmCols = await database.getAllAsync<{ name: string }>("PRAGMA table_info(farms)");
  if (!farmCols.some((c) => c.name === "deleted_at")) {
    await database.execAsync("ALTER TABLE farms ADD COLUMN deleted_at TEXT");
  }
  if (!farmCols.some((c) => c.name === "email")) {
    await database.execAsync("ALTER TABLE farms ADD COLUMN email TEXT");
  }
  if (!farmCols.some((c) => c.name === "number_of_generators")) {
    await database.execAsync(
      "ALTER TABLE farms ADD COLUMN number_of_generators INTEGER",
    );
  }
  if (!farmCols.some((c) => c.name === "farm_number")) {
    await database.execAsync("ALTER TABLE farms ADD COLUMN farm_number TEXT");
  }
  if (!farmCols.some((c) => c.name === "growth_rate_lbs_per_day")) {
    await database.execAsync("ALTER TABLE farms ADD COLUMN growth_rate_lbs_per_day REAL");
  }
  if (!farmCols.some((c) => c.name === "generator_service_date")) {
    await database.execAsync("ALTER TABLE farms ADD COLUMN generator_service_date TEXT");
  }

  // Existing installs may lack newer flock columns
  const flockCols = await database.getAllAsync<{ name: string }>("PRAGMA table_info(flocks)");
  if (!flockCols.some((c) => c.name === "actual_catch_date")) {
    await database.execAsync("ALTER TABLE flocks ADD COLUMN actual_catch_date TEXT");
  }
  if (!flockCols.some((c) => c.name === "growth_rate_lbs_per_day")) {
    await database.execAsync("ALTER TABLE flocks ADD COLUMN growth_rate_lbs_per_day REAL");
  }

  // Per-house placement / catch dates (staggered within one flock)
  const hfCols = await database.getAllAsync<{ name: string }>("PRAGMA table_info(house_flocks)");
  if (!hfCols.some((c) => c.name === "placement_date")) {
    await database.execAsync("ALTER TABLE house_flocks ADD COLUMN placement_date TEXT");
  }
  if (!hfCols.some((c) => c.name === "catch_date")) {
    await database.execAsync("ALTER TABLE house_flocks ADD COLUMN catch_date TEXT");
  }
  if (!hfCols.some((c) => c.name === "catch_time")) {
    await database.execAsync("ALTER TABLE house_flocks ADD COLUMN catch_time TEXT");
  }

  const visitCols = await database.getAllAsync<{ name: string }>("PRAGMA table_info(farm_visits)");
  if (visitCols.length > 0 && !visitCols.some((c) => c.name === "logged_at")) {
    await database.execAsync("ALTER TABLE farm_visits ADD COLUMN logged_at TEXT");
  }
  if (visitCols.length > 0) {
    await database.execAsync(
      `UPDATE farm_visits
       SET logged_at = visit_date || 'T12:00:00.000Z'
       WHERE logged_at IS NULL OR TRIM(logged_at) = ''`,
    );
  }

  const lfoCols = await database.getAllAsync<{ name: string }>("PRAGMA table_info(last_feed_orders)");
  if (lfoCols.length > 0 && !lfoCols.some((c) => c.name === "calculated_at")) {
    await database.execAsync("ALTER TABLE last_feed_orders ADD COLUMN calculated_at TEXT");
  }
  if (lfoCols.length > 0 && !lfoCols.some((c) => c.name === "order_time")) {
    await database.execAsync("ALTER TABLE last_feed_orders ADD COLUMN order_time TEXT");
  }
  if (lfoCols.length > 0 && !lfoCols.some((c) => c.name === "created_at")) {
    await database.execAsync("ALTER TABLE last_feed_orders ADD COLUMN created_at TEXT");
    await database.execAsync(
      `UPDATE last_feed_orders
       SET created_at = COALESCE(calculated_at, order_date || 'T12:00:00.000Z')
       WHERE created_at IS NULL OR TRIM(created_at) = ''`,
    );
  }
  const lfoInvCols = await database.getAllAsync<{ name: string }>(
    "PRAGMA table_info(lfo_house_inventory)",
  );
  if (lfoInvCols.length > 0 && !lfoInvCols.some((c) => c.name === "head_count")) {
    await database.execAsync("ALTER TABLE lfo_house_inventory ADD COLUMN head_count INTEGER");
  }

  // Allow clearing a single generator reading without deleting the whole date row.
  const genLogCols = await database.getAllAsync<{ name: string; notnull: number }>(
    "PRAGMA table_info(generator_logs)",
  );
  if (
    genLogCols.length > 0 &&
    genLogCols.some(
      (c) =>
        (c.name === "gen1_hours" ||
          c.name === "gen2_hours" ||
          c.name === "gen3_hours" ||
          c.name === "gen4_hours") &&
        c.notnull === 1,
    )
  ) {
    await database.execAsync("BEGIN");
    try {
      await database.execAsync(`
        CREATE TABLE generator_logs_nullable (
          id TEXT PRIMARY KEY NOT NULL,
          farm_id TEXT NOT NULL,
          log_date TEXT NOT NULL,
          gen1_hours REAL,
          gen2_hours REAL,
          gen3_hours REAL,
          gen4_hours REAL,
          notes TEXT,
          FOREIGN KEY (farm_id) REFERENCES farms(id)
        );
        INSERT INTO generator_logs_nullable
          (id, farm_id, log_date, gen1_hours, gen2_hours, gen3_hours, gen4_hours, notes)
        SELECT id, farm_id, log_date, gen1_hours, gen2_hours, gen3_hours, gen4_hours, notes
        FROM generator_logs;
        DROP TABLE generator_logs;
        ALTER TABLE generator_logs_nullable RENAME TO generator_logs;
        CREATE INDEX IF NOT EXISTS idx_generator_farm ON generator_logs(farm_id);
      `);
      await database.execAsync("COMMIT");
    } catch (e) {
      await database.execAsync("ROLLBACK");
      throw e;
    }
  }

  // Recover if a prior migration left an orphan nullable table.
  const orphan = await database.getAllAsync<{ name: string }>(
    "SELECT name FROM sqlite_master WHERE type='table' AND name='generator_logs_nullable'",
  );
  if (orphan.length > 0) {
    const main = await database.getAllAsync<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type='table' AND name='generator_logs'",
    );
    if (main.length === 0) {
      await database.execAsync(`
        ALTER TABLE generator_logs_nullable RENAME TO generator_logs;
        CREATE INDEX IF NOT EXISTS idx_generator_farm ON generator_logs(farm_id);
      `);
    } else {
      await database.execAsync("DROP TABLE generator_logs_nullable");
    }
  }

  // Strip leftover seed labels that looked like unfinished demo copy in the UI.
  await database.execAsync(`
    UPDATE farms SET notes = NULL
    WHERE notes IN (
      'Offline demo farm',
      'Demo farm with 3 active flocks / place / catch dates'
    );
    UPDATE farms SET farm_name = 'Triple Place'
    WHERE farm_name = 'Triple Place Demo';
    UPDATE farm_visits SET notes = NULL
    WHERE notes = 'Offline demo visit'
       OR notes LIKE 'Offline demo visit for %';
    UPDATE users SET name = 'Alex Silvia'
    WHERE email = 'tech@poultry.local' AND name = 'Alex Technician';
  `);
}

export function getMeta(key: string): string | null {
  const row = getDb().getFirstSync<{ value: string }>(
    "SELECT value FROM meta WHERE key = ?",
    [key],
  );
  return row?.value ?? null;
}

export function setMeta(key: string, value: string) {
  getDb().runSync(
    "INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    [key, value],
  );
}
