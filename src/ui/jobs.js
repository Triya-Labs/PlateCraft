/**
 * The job on the bench: the list the current part can belong to. Every change
 * is saved to the device at once, in order. Without storage it lives until the
 * page closes, and the Job screen says so.
 *
 * @module ui/jobs
 */

import { newJob, addPart, editPart, copyPart, removePart, editJob, copyJob } from '../core/job.js';
import { evaluateJob } from '../parts/evaluate.js';
import { openStore, protectStorage, JobChanged } from '../store/jobs.js';
import { saved, save, onPartChange, openPart } from './store.js';
import { toast } from './dom.js';

let store = null;
let job = newJob();
let queue = Promise.resolve();
let refused = false;

export const currentJob = () => job;
export const jobStore = () => store;
export const evaluated = () => evaluateJob(job);
/** The part of the job that is open on the part screen, if it is one of them. */
export const openEntry = () => job.parts.find((p) => p.id === saved.partId) || null;

/** Load the job that was open last time. Call once, before the first screen. */
export async function startJobs() {
  store = await openStore();
  try {
    const found = saved.jobId ? await store.get(saved.jobId) : null;
    if (found) job = found.job;
  } catch (err) { toast(err.message); }
  // The part kept with the settings is the newest copy, unless its entry has gone.
  const entry = openEntry();
  if (entry && !entry.problem) saved.params = structuredClone(entry.params);
  else saved.partId = '';
  onPartChange(() => {
    if (openEntry()) keep(editPart(job, saved.partId, { params: structuredClone(saved.params) }));
  });
}

/** Make `next` the current job and save it. */
function keep(next) {
  const first = !job.parts.length && next.parts.length > 0;
  job = next;
  saved.jobId = job.id;
  save();
  queue = queue.then(write).catch(() => {});
  if (first) protectStorage();
}

async function write() {
  if (!store || refused) return;
  const sending = job;
  try {
    const done = await store.save(sending);
    if (job.id === done.id) job = { ...job, rev: done.rev };
  } catch (err) {
    if (err instanceof JobChanged && job.id === sending.id) {
      // Another window has a newer one. Both are worth keeping.
      job = await store.save(copyJob(sending, `${sending.name || 'Job'} (this window)`));
      saved.jobId = job.id;
      saved.partId = '';
      save();
      toast('This job was changed in another window. Yours is now a copy.');
      document.dispatchEvent(new Event('jobchange'));
    } else if (!(err instanceof JobChanged)) {
      refused = true;
      toast('This device refused to save the job. Save it as a file from the Job screen.');
    }
  }
}

/** Everything is on the device once this settles. */
export const settled = () => queue;
export const isKept = () => !!store?.persistent && !refused;

/* ---------------------------------------------------------------- changes */

export function addCurrent() {
  keep(addPart(job, structuredClone(saved.params)));
  saved.partId = job.parts.at(-1).id;
  save();
  return job.parts.at(-1);
}

export const change = (id, what) => keep(editPart(job, id, what));
export const details = (what) => keep(editJob(job, what));
export const duplicate = (id) => keep(copyPart(job, id));

/** Remove a part and return a function that puts it back. */
export function remove(id) {
  const before = job, open = saved.partId;
  if (open === id) saved.partId = '';
  keep(removePart(job, id));
  return () => {
    if (job.id !== before.id) return;
    saved.partId = saved.partId || open;
    keep({ ...before, rev: job.rev });
  };
}

export function editEntry(id) {
  const entry = job.parts.find((p) => p.id === id);
  if (!entry || entry.problem) return false;
  openPart(entry.params, id);
  return true;
}

/* ------------------------------------------------------------- other jobs */

export async function switchTo(id) {
  await settled();
  const found = await store.get(id);
  if (!found) return;
  show(found.job);
  if (found.problems.length) toast(found.problems[0]);
}

/** The jobs worked on last, newest first, with the open one among them. */
export async function recentJobs(count = 3) {
  await settled();
  const all = await store.list().catch(() => []);
  return all.filter((j) => j.parts || j.name).sort((a, b) => String(b.modified).localeCompare(String(a.modified))).slice(0, count);
}

export async function startNew() { await settled(); show(newJob()); }

function show(next) {
  job = next;
  saved.jobId = job.id;
  saved.partId = '';
  save();
}

/** Delete another job for good. */
export const erase = (id) => store.remove(id);

/** Open a job file, a part file or a backup, and go to the first job in it. */
export async function bringIn(content) {
  await settled();
  const r = await store.bringIn(content);
  if (r.added.length) show((await store.get(r.added[0].id)).job);
  return r;
}
