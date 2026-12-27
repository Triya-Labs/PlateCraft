/**
 * Jobs and settings kept in this browser, in IndexedDB. Nothing leaves the
 * device. If the browser refuses storage (some private windows do), jobs live
 * in memory and `persistent` is false, so the screens can say so.
 *
 * @module store/jobs
 */

import { readJob, jobRecord, backupFile, readFile, copyJob } from '../core/job.js';

const DB = 'fabrication';
const OLD_KEY = 'oet.duct.job'; // the one part remembered before jobs existed

const done = (req) => new Promise((ok, no) => {
  req.onsuccess = () => ok(req.result);
  req.onerror = () => no(req.error);
});

function openDb() {
  const req = indexedDB.open(DB, 1);
  req.onupgradeneeded = () => {
    req.result.createObjectStore('jobs', { keyPath: 'id' });
    req.result.createObjectStore('settings');
  };
  return done(req);
}

/** Runs `work(store)` in one transaction and settles once it is safely written. */
async function inside(db, name, mode, work) {
  const tx = db.transaction(name, mode);
  const finished = new Promise((ok, no) => {
    tx.oncomplete = ok;
    tx.onabort = () => no(tx.error || new Error('Not saved'));
  });
  finished.catch(() => {});
  let out;
  try { out = await work(tx.objectStore(name)); } catch (err) {
    try { tx.abort(); } catch { /* already over */ }
    throw err;
  }
  await finished;
  return out;
}

/** The same calls as an object store, on a Map. */
const memoryStore = (map) => ({
  get: async (k) => map.get(k), getAll: async () => [...map.values()],
  put: async (v, k) => { map.set(k ?? v.id, v); }, delete: async (k) => { map.delete(k); },
});

/** Someone else saved this job since it was opened. */
export class JobChanged extends Error {
  constructor() { super('This job was changed in another window. Reload it, or save yours as a copy'); this.name = 'JobChanged'; }
}

/** Open the store. Call once; the result is shared by the screens. */
export async function openStore() {
  let db = null;
  try { db = await openDb(); } catch { /* storage refused */ }
  const maps = { jobs: new Map(), settings: new Map() };
  const run = (name, mode, work) => {
    if (!db) return work(memoryStore(maps[name]));
    return inside(db, name, mode, (s) => work({
      get: (k) => done(s.get(k)), getAll: () => done(s.getAll()),
      put: (v, k) => done(k === undefined ? s.put(v) : s.put(v, k)), delete: (k) => done(s.delete(k)),
    }));
  };
  if (db) db.onversionchange = () => db.close(); // let a newer version of the app upgrade it

  const store = {
    persistent: !!db,

    /** Every job, newest first: `{ id, name, customer, modified, parts }` with the number of parts. */
    async list() {
      const all = await run('jobs', 'readonly', (s) => s.getAll());
      return all.map((j) => ({ id: j.id, name: j.name, customer: j.customer, modified: j.modified, parts: j.parts?.length ?? 0 }))
        .sort((a, b) => (a.modified < b.modified ? 1 : -1));
    },

    /** @returns {Promise<{job:object, problems:string[]}|null>} */
    async get(id) {
      const raw = await run('jobs', 'readonly', (s) => s.get(id));
      return raw ? readJob(raw) : null;
    },

    /**
     * Save a job and return it with its new revision; go on editing that one.
     * @throws {JobChanged} when another window saved it in between
     */
    save(job) {
      return run('jobs', 'readwrite', async (s) => {
        const now = await s.get(job.id);
        if (now && now.rev !== job.rev) throw new JobChanged();
        const next = { ...job, rev: job.rev + 1 };
        await s.put(jobRecord(next));
        return next;
      });
    },

    remove: (id) => run('jobs', 'readwrite', (s) => s.delete(id)),

    async setting(key, fallback) {
      const v = await run('settings', 'readonly', (s) => s.get(key));
      return v === undefined ? fallback : v;
    },
    setSetting: (key, value) => run('settings', 'readwrite', (s) => s.put(value, key)),

    /** Everything as the text of one backup file. Jobs are copied as stored, even damaged ones. */
    async backup(settingKeys = ['units', 'shop', 'offcuts']) {
      const raw = await run('jobs', 'readonly', (s) => s.getAll());
      const settings = {};
      for (const k of settingKeys) {
        const v = await store.setting(k);
        if (v !== undefined) settings[k] = v;
      }
      return backupFile(raw, settings);
    },

    /**
     * Bring in a job file or a backup. Nothing here is overwritten: a job that
     * exists with other contents comes in as a copy.
     * @returns {Promise<{added:object[], same:number, copied:number, settings:object|null, problems:string[]}>}
     */
    async bringIn(content) {
      const { jobs, settings, problems } = readFile(content);
      const out = { added: [], same: 0, copied: 0, settings, problems };
      const bare = ({ rev, modified, ...j }) => JSON.stringify(jobRecord(j)); // eslint-disable-line no-unused-vars
      for (const job of jobs) {
        const here = await store.get(job.id).catch(() => null);
        if (here && bare(here.job) === bare(job)) { out.same++; continue; }
        if (here) out.copied++;
        out.added.push(await store.save(here ? copyJob(job, `${job.name || 'Job'} (from file)`) : { ...job, rev: 0 }));
      }
      return out;
    },

    /**
     * Turn the part remembered by the first versions into a job, once. The old
     * record is left where it is.
     */
    async bringInOldPart(name = 'My last part') {
      if (await store.setting('oldPartDone', false)) return null;
      let job = null;
      try {
        const raw = localStorage.getItem(OLD_KEY);
        if (raw) job = await store.save({ ...readJob(JSON.parse(raw)).job, name });
      } catch { /* damaged or refused: nothing worth keeping */ }
      await store.setSetting('oldPartDone', true);
      return job;
    },
  };
  return store;
}

/** Ask the browser not to clear jobs when space runs low. @returns {Promise<boolean>} whether they are protected */
export async function protectStorage() {
  try {
    if (await navigator.storage.persisted()) return true;
    return await navigator.storage.persist();
  } catch { return false; }
}
