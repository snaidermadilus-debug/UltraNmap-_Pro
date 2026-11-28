import fs from 'fs/promises';
import path from 'path';
import { getDataDir, resolveOutputPath } from '../scanner/utils.js';
import type { DbSchema, LogEntry } from '../types/scan.js';

const MAX_HISTORY = 50;
const MAX_LOGS = 200;

let mutexChain: Promise<void> = Promise.resolve();
let initPromise: Promise<void> | null = null;
let initDbPath: string | null = null;

function getDbPaths() {
  const dataDir = getDataDir();
  return {
    dataDir,
    dbPath: path.resolve(dataDir, 'db.json')
  };
}

export async function ensureDbFile(): Promise<void> {
  const { dataDir, dbPath } = getDbPaths();

  if (initPromise && initDbPath === dbPath) {
    return initPromise;
  }

  initDbPath = dbPath;
  initPromise = (async () => {
    try {
      await fs.mkdir(dataDir, { recursive: true });
    } catch {
      // Directory already exists
    }

    try {
      const initial = JSON.stringify({ jobs: [], logs: [] }, null, 2);
      await fs.writeFile(dbPath, initial, { encoding: 'utf-8', flag: 'wx' });
    } catch (e: any) {
      if (e?.code !== 'EEXIST') {
        throw e;
      }
    }
  })().finally(() => {
    initPromise = null;
  });

  return initPromise;
}

export async function readDb(): Promise<DbSchema> {
  await ensureDbFile();
  const { dataDir, dbPath } = getDbPaths();
  let attempts = 0;
  while (true) {
    try {
      const data = await fs.readFile(dbPath, 'utf-8');
      const parsed = JSON.parse(data);
      return {
        jobs: Array.isArray(parsed?.jobs) ? parsed.jobs : [],
        logs: Array.isArray(parsed?.logs) ? parsed.logs : []
      };
    } catch (e: any) {
      if (e && e.code === 'ENOENT') {
        return { jobs: [], logs: [] };
      }
      if (e instanceof SyntaxError) {
        try {
          const stats = await fs.stat(dbPath);
          if (stats.isFile()) {
            const timestamp = Date.now();
            const corruptPath = path.resolve(dataDir, `db.corrupt-${timestamp}.json`);
            await fs.rename(dbPath, corruptPath);
            console.error(`[DB CORRUPT ERROR] Arquivo db.json corrompido detectado! Renomeado para db.corrupt-${timestamp}.json.`);
          }
        } catch {
          // File does not exist yet or stat failed
        }
        return { jobs: [], logs: [] };
      }

      attempts++;
      if (attempts < 3) {
        await new Promise((resolve) => setTimeout(resolve, 50));
        continue;
      }

      throw e;
    }
  }
}

function trimJobs(jobs: DbSchema['jobs']): DbSchema['jobs'] {
  if (!Array.isArray(jobs) || jobs.length <= MAX_HISTORY) return jobs || [];

  let excess = jobs.length - MAX_HISTORY;
  const pruned: DbSchema['jobs'] = [];

  for (let i = 0; i < jobs.length; i++) {
    const j = jobs[i];
    const isFinished = j.status === 'completed' || j.status === 'failed' || j.status === 'cancelled';
    if (excess > 0 && isFinished) {
      excess--;
    } else {
      pruned.push(j);
    }
  }

  return pruned;
}

export async function updateDb(updateFn: (db: DbSchema) => void | Promise<void>): Promise<DbSchema> {
  const next = mutexChain.then(async () => {
    const { dbPath } = getDbPaths();
    const db = await readDb();
    const idsBefore: string[] = Array.isArray(db.jobs) ? db.jobs.map((j) => j?.id).filter(Boolean) : [];
    await updateFn(db);

    if (Array.isArray(db.jobs)) {
      db.jobs = trimJobs(db.jobs);
    } else {
      db.jobs = [];
    }

    if (Array.isArray(db.logs)) {
      if (db.logs.length > MAX_LOGS) {
        db.logs = db.logs.slice(db.logs.length - MAX_LOGS);
      }
    } else {
      db.logs = [];
    }

    const jsonStr = JSON.stringify(db, null, 2);
    const tmpDbPath = `${dbPath}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 7)}.tmp`;
    try {
      await fs.writeFile(tmpDbPath, jsonStr, 'utf-8');
      await fs.rename(tmpDbPath, dbPath);
    } catch (writeErr) {
      await fs.unlink(tmpDbPath).catch(() => {});
      throw writeErr;
    }

    // Jobs removed by deletion, history clearing or trimming must not leave their XML output behind
    const idsAfter = new Set(db.jobs.map((j) => j?.id));
    for (const removedId of idsBefore.filter((id) => !idsAfter.has(id))) {
      const outputPath = resolveOutputPath(removedId);
      if (outputPath) {
        await fs.unlink(outputPath).catch(() => {});
      }
    }
    return db;
  }).catch((err) => {
    console.error('[DB UPDATE ERROR]', err);
    throw err;
  });

  mutexChain = next.then(() => undefined, () => undefined);
  return next;
}

export async function writeDb(data: Partial<DbSchema>): Promise<DbSchema> {
  return updateDb((db) => {
    db.jobs = Array.isArray(data.jobs) ? data.jobs : [];
    db.logs = Array.isArray(data.logs) ? data.logs : [];
  });
}

export async function appendLog(level: LogEntry['level'], message: string): Promise<void> {
  try {
    await updateDb((db) => {
      db.logs.push({
        time: new Date().toISOString(),
        level,
        message
      });
    });
  } catch (e) {
    console.error('[APPEND LOG ERROR]', e);
  }
}
