/**
 * A job: a named list of parts, each with a mark, a quantity and its own
 * parameters. Every function returns a new job and leaves the one it was given
 * alone, so undo is a matter of keeping the old one.
 *
 * Reading never guesses and never loses anything: a part that cannot be
 * trusted stays in the job as it came, with `problem` saying why, and is left
 * out of cutting until it is replaced.
 *
 * @typedef {object} JobPart
 * @property {string} id
 * @property {string} mark     short unique mark, such as P1, used in file names
 * @property {string} name     '' to use the name of the shape
 * @property {number} qty
 * @property {string} note
 * @property {object} params   see core/params.js
 * @property {string} [problem] why the part cannot be used
 *
 * @typedef {object} Job
 * @property {string} id
 * @property {string} name
 * @property {string} customer
 * @property {string} note
 * @property {string} created   ISO time
 * @property {string} modified  ISO time
 * @property {number} rev       saves so far, kept by the store
 * @property {JobPart[]} parts
 *
 * @module core/job
 */

import { cleanParams } from './params.js';

export const JOB_FORMAT = 'fabrication-job';
export const BACKUP_FORMAT = 'fabrication-backup';
export const JOB_VERSION = 1;
export const MAX_QTY = 100000;

const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const newId = () => Array.from({ length: 4 }, () => Math.floor(Math.random() * 0x10000).toString(16).padStart(4, '0')).join('');
const text = (v, max = 200) => (typeof v === 'string' || typeof v === 'number' ? String(v).slice(0, max) : '');
const time = (v, now) => (typeof v === 'string' && Number.isFinite(Date.parse(v)) ? new Date(v).toISOString() : now);
const stamp = () => new Date().toISOString();
const touch = (job, change) => ({ ...job, ...change, modified: stamp() });

export function newJob(name = '') {
  const now = stamp();
  return { id: newId(), name, customer: '', note: '', created: now, modified: now, rev: 0, parts: [] };
}

/** First free mark: P1, P2, … */
export function nextMark(job) {
  const used = new Set(job.parts.map((p) => p.mark.toLowerCase()));
  let n = 1;
  while (used.has(`p${n}`)) n++;
  return `P${n}`;
}

/** Why a mark cannot be used, or ''. Marks end up in file names and on the metal. */
export function markProblem(job, mark, partId = '') {
  if (!/^[A-Za-z0-9][A-Za-z0-9_.-]{0,23}$/.test(mark)) return 'Use letters, numbers and dashes, without spaces';
  const twin = job.parts.some((p) => p.id !== partId && p.mark.toLowerCase() === mark.toLowerCase());
  return twin ? `${mark} is already used in this job` : '';
}

/** Why a quantity cannot be used, or ''. */
export const qtyProblem = (qty) => (Number.isInteger(qty) && qty >= 1 && qty <= MAX_QTY ? '' : 'Quantity must be a whole number, 1 or more');

/** Change the job's own details: name, customer or note. */
export function editJob(job, { name = job.name, customer = job.customer, note = job.note }) {
  return touch(job, { name, customer, note });
}

/**
 * @param {Job} job
 * @param {object} params
 * @param {{mark?:string, name?:string, qty?:number, note?:string, at?:number}} [o]
 */
export function addPart(job, params, o = {}) {
  const part = { id: newId(), mark: o.mark || nextMark(job), name: o.name || '', qty: o.qty ?? 1, note: o.note || '', params };
  refuse(markProblem(job, part.mark) || qtyProblem(part.qty));
  const parts = [...job.parts];
  parts.splice(o.at ?? parts.length, 0, part);
  return touch(job, { parts });
}

/** Change a part's mark, name, qty, note or params. New params clear an old problem. */
export function editPart(job, id, change) {
  if (change.mark !== undefined) refuse(markProblem(job, change.mark, id));
  if (change.qty !== undefined) refuse(qtyProblem(change.qty));
  return touch(job, {
    parts: job.parts.map((p) => {
      if (p.id !== id) return p;
      const { problem, ...rest } = p;
      const next = { ...rest, ...change, id };
      return problem && !change.params ? { ...next, problem } : next;
    }),
  });
}

export const removePart = (job, id) => touch(job, { parts: job.parts.filter((p) => p.id !== id) });

/** A copy placed right after the original, with the next free mark. */
export function copyPart(job, id) {
  const i = job.parts.findIndex((p) => p.id === id);
  if (i < 0) return job;
  const parts = [...job.parts];
  parts.splice(i + 1, 0, { ...parts[i], id: newId(), mark: nextMark(job) });
  return touch(job, { parts });
}

export function movePart(job, id, to) {
  const part = job.parts.find((p) => p.id === id);
  if (!part) return job;
  const parts = job.parts.filter((p) => p.id !== id);
  parts.splice(Math.max(0, Math.min(parts.length, to)), 0, part);
  return touch(job, { parts });
}

/** The same job as a new one, to start the next from. */
export function copyJob(job, name = `${job.name || 'Job'} copy`) {
  return { ...newJob(name), customer: job.customer, note: job.note, parts: job.parts.map((p) => ({ ...p, id: newId() })) };
}

function refuse(problem) { if (problem) throw new Error(problem); }

/* ----------------------------------------------------------- files, storage */

function readPart(raw, job) {
  const part = {
    id: /^[\w-]{4,40}$/.test(raw?.id) && !job.parts.some((p) => p.id === raw.id) ? raw.id : newId(),
    mark: text(raw?.mark, 24), name: text(raw?.name), qty: raw?.qty, note: text(raw?.note, 2000), params: raw?.params,
  };
  const wrong = [];
  try { part.params = cleanParams(part.params); } catch (err) { wrong.push(err.message); }
  if (qtyProblem(part.qty)) {
    wrong.push(`The quantity could not be read (${text(part.qty, 20) || 'missing'})`);
    part.qty = 1;
  }
  if (markProblem(job, part.mark)) {
    const from = part.mark;
    part.mark = nextMark(job);
    if (from) part.note = `${part.note ? `${part.note}\n` : ''}Mark was ${from}`;
  }
  if (wrong.length) part.problem = wrong.join('. ');
  return part;
}

/**
 * Read a job from anything this app has ever saved: a job, a one-part file from
 * the first versions, or bare parameters from an old link or browser.
 *
 * @param {any} raw parsed JSON
 * @returns {{job:Job, problems:string[]}} problems name the parts that need attention
 * @throws {Error} with a message for the user when it is not a job at all
 */
export function readJob(raw) {
  if (!isObject(raw)) throw new Error('This is not a saved job');
  if (raw.format !== JOB_FORMAT) {
    if (raw.format !== undefined) throw new Error('This is not a saved job');
    // One part per file, before jobs existed. If it is damaged there is nothing else to keep.
    const params = cleanParams(isObject(raw.params) ? raw.params : raw);
    return { job: addPart(newJob(), params), problems: [] };
  }
  if (!Number.isInteger(raw.version) || raw.version < 1) throw new Error('This job file is damaged');
  if (raw.version > JOB_VERSION) throw new Error('This job was saved by a newer version of the app. Update the app, then open it again');
  if (!Array.isArray(raw.parts)) throw new Error('This job file is damaged: its list of parts is missing');
  const now = stamp();
  const job = {
    id: /^[\w-]{4,40}$/.test(raw.id) ? raw.id : newId(),
    name: text(raw.name), customer: text(raw.customer), note: text(raw.note, 10000),
    created: time(raw.created, now), modified: time(raw.modified, now),
    rev: Number.isInteger(raw.rev) && raw.rev >= 0 ? raw.rev : 0, parts: [],
  };
  for (const p of raw.parts) job.parts.push(readPart(p, job));
  return { job, problems: job.parts.filter((p) => p.problem).map((p) => `${p.mark}: ${p.problem}`) };
}

/** The job as it is stored and written to a file. */
export const jobRecord = (job) => ({
  format: JOB_FORMAT, version: JOB_VERSION, ...job,
  parts: job.parts.map(({ problem, ...p }) => p), // eslint-disable-line no-unused-vars
});

export const jobFile = (job) => JSON.stringify(jobRecord(job), null, 1);

export const backupFile = (jobs, settings = {}) => JSON.stringify({
  format: BACKUP_FORMAT, version: JOB_VERSION, created: stamp(), settings, jobs: jobs.map(jobRecord),
}, null, 1);

/**
 * Read a file's text, whether it holds one job or a backup of all of them.
 * @returns {{kind:'job'|'backup', jobs:Job[], settings:object|null, problems:string[]}}
 * @throws {Error} with a message for the user
 */
export function readFile(content) {
  let raw;
  try { raw = JSON.parse(String(content).replace(/^\uFEFF/, '')); } catch { throw new Error('This file cannot be read. It is not a saved job, or it was cut short'); }
  if (raw?.format !== BACKUP_FORMAT) {
    const { job, problems } = readJob(raw);
    return { kind: 'job', jobs: [job], settings: null, problems };
  }
  if (raw.version > JOB_VERSION) throw new Error('This backup was made by a newer version of the app. Update the app, then open it again');
  if (!Array.isArray(raw.jobs)) throw new Error('This backup is damaged: its list of jobs is missing');
  const jobs = [], problems = [];
  raw.jobs.forEach((j, i) => {
    try {
      const r = readJob(j);
      jobs.push(r.job);
      problems.push(...r.problems.map((p) => `${r.job.name || `Job ${i + 1}`}, ${p}`));
    } catch (err) { problems.push(`Job ${i + 1} was left out. ${err.message}`); }
  });
  return { kind: 'backup', jobs, settings: isObject(raw.settings) ? raw.settings : null, problems };
}

/** File name for a job, safe on every system. */
export function jobFileName(job, ext = 'json') {
  const stem = (job.name || job.parts[0]?.mark || 'job').normalize('NFKD').replace(/[^\w.-]+/g, '-').replace(/^[-.]+|[-.]+$/g, '').slice(0, 60);
  return `${stem || 'job'}.${ext}`;
}
