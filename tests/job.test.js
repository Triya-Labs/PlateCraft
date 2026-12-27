import test from 'node:test';
import assert from 'node:assert/strict';

import {
  newJob, addPart, editPart, editJob, removePart, copyPart, movePart, copyJob, nextMark, markProblem, qtyProblem,
  readJob, readFile, jobFile, jobRecord, backupFile, jobFileName, JOB_FORMAT, JOB_VERSION,
} from '../src/core/job.js';
import { cleanParams } from '../src/core/params.js';
import { ALL_PRESETS, presetParams } from '../src/core/presets.js';
import { evaluateJob, evaluatePart } from '../src/parts/evaluate.js';

const params = (id) => cleanParams(presetParams(id));
const big = () => {
  let job = newJob('Plant room, level 2');
  for (let i = 0; i < 50; i++) job = addPart(job, params(ALL_PRESETS[i % ALL_PRESETS.length].id), { qty: (i % 7) + 1, name: i % 5 ? '' : `Größe "${i}" ×` });
  return editJob(job, { customer: 'ACME & Söhne', note: 'Line 1\nLine 2' });
};

test('a 50-part job saves, reopens and exports with no loss', () => {
  const job = big();
  const { job: back, problems } = readJob(JSON.parse(jobFile(job)));
  assert.deepEqual(problems, []);
  assert.deepEqual(back, job);
  const a = evaluateJob(job), b = evaluateJob(back);
  assert.ok(a.ok);
  assert.equal(a.parts.length, 50);
  assert.deepEqual(b.totals, a.totals);
  assert.deepEqual(b.flats, a.flats);
  assert.equal(new Set(a.flats.map((f) => f.tag)).size, a.flats.length, 'every blank has its own tag');
});

test('job totals are the parts times their quantities', () => {
  let job = addPart(newJob(), params('miter-90-5'), { qty: 3 });
  job = addPart(job, params('rr-straight'), { qty: 2 });
  const r = evaluateJob(job);
  const w = (id) => evaluatePart(presetParams(id)).totals.weight;
  assert.ok(Math.abs(r.totals.weight - (3 * w('miter-90-5') + 2 * w('rr-straight'))) < 1e-9);
  assert.equal(r.totals.pieces, 3 * 5 + 2);
  assert.deepEqual(r.flats.map((f) => [f.tag, f.part, f.qty]), [['P1-A', 'P1', 6], ['P1-B', 'P1', 9], ['P2', 'P2', 2]]);
});

test('edits return a new job and leave the old one alone', () => {
  const a = addPart(addPart(newJob('x'), params('rr-straight')), params('square-round'));
  const before = JSON.stringify(a);
  const [p1, p2] = a.parts.map((p) => p.id);
  assert.equal(editPart(a, p1, { qty: 4 }).parts[0].qty, 4);
  assert.deepEqual(removePart(a, p1).parts.map((p) => p.mark), ['P2']);
  assert.deepEqual(copyPart(a, p1).parts.map((p) => p.mark), ['P1', 'P3', 'P2']);
  assert.deepEqual(movePart(a, p2, 0).parts.map((p) => p.mark), ['P2', 'P1']);
  const copy = copyJob(a);
  assert.notEqual(copy.id, a.id);
  assert.equal(copy.name, 'x copy');
  assert.equal(JSON.stringify(a), before);
  assert.equal(nextMark(removePart(a, p1)), 'P1');
});

test('marks stay unique and safe for file names, quantities whole', () => {
  const job = addPart(newJob(), params('rr-straight'), { mark: 'AHU-1' });
  assert.match(markProblem(job, 'ahu-1'), /already used/);
  assert.equal(markProblem(job, 'AHU-1', job.parts[0].id), '');
  for (const m of ['', 'a b', '../x', 'x/y', '-a', 'é']) assert.ok(markProblem(job, m), m);
  for (const q of [0, -1, 1.5, NaN, '2', undefined, 1e9]) assert.ok(qtyProblem(q), String(q));
  assert.throws(() => addPart(job, params('rr-straight'), { qty: 0 }), /whole number/);
  assert.throws(() => editPart(job, job.parts[0].id, { mark: 'a b' }), /letters/);
});

test('a damaged part stays in its job, is named, and is never cut', () => {
  const raw = JSON.parse(jobFile(addPart(addPart(addPart(newJob('j'), params('rr-straight')), params('miter-90-5')), params('square-round'))));
  delete raw.parts[0].params.height;
  raw.parts[1].qty = 'two';
  const { job, problems } = readJob(raw);
  assert.equal(problems.length, 2);
  assert.match(problems[0], /^P1: .*height/);
  assert.match(problems[1], /^P2: The quantity could not be read \(two\)/);
  const r = evaluateJob(job);
  assert.equal(r.ok, false);
  assert.deepEqual([...new Set(r.flats.map((f) => f.part))], ['P3']);
  // Saving again keeps what was there, and new sizes clear the problem.
  assert.deepEqual(jobRecord(job).parts[0].params, raw.parts[0].params);
  const fixed = editPart(job, job.parts[0].id, { params: params('rr-straight') });
  assert.equal(fixed.parts[0].problem, undefined);
  assert.ok(editPart(job, job.parts[0].id, { name: 'n' }).parts[0].problem);
});

test('clashing marks and ids from outside are sorted out, not dropped', () => {
  const raw = JSON.parse(jobFile(addPart(addPart(newJob('j'), params('rr-straight')), params('square-round'))));
  raw.parts[1].mark = 'P1';
  raw.parts[1].id = raw.parts[0].id;
  const { job } = readJob(raw);
  assert.deepEqual(job.parts.map((p) => p.mark), ['P1', 'P2']);
  assert.notEqual(job.parts[0].id, job.parts[1].id);
  assert.match(job.parts[1].note, /Mark was P1/);
});

test('files that are not jobs, are cut short, or are too new say so', () => {
  assert.throws(() => readFile('{"format":'), /cannot be read/);
  assert.throws(() => readFile('[]'), /not a saved job/);
  assert.throws(() => readFile('{"format":"other"}'), /not a saved job/);
  assert.throws(() => readFile('{"name":"package"}'), /cannot be opened/);
  assert.throws(() => readFile(JSON.stringify({ format: JOB_FORMAT, version: JOB_VERSION + 1, parts: [] })), /newer version/);
  assert.throws(() => readFile(JSON.stringify({ format: JOB_FORMAT, version: 1 })), /damaged/);
});

test('a backup restores every job and names the ones it cannot', () => {
  const jobs = [big(), addPart(newJob('Two'), params('miter-45-3'))];
  const settings = { units: { length: 'ft' } };
  const r = readFile(`\uFEFF${backupFile(jobs, settings)}`);
  assert.equal(r.kind, 'backup');
  assert.deepEqual(r.jobs, jobs);
  assert.deepEqual(r.settings, settings);
  const raw = JSON.parse(backupFile(jobs));
  raw.jobs[0].version = 99;
  const partial = readFile(JSON.stringify(raw));
  assert.equal(partial.jobs.length, 1);
  assert.match(partial.problems[0], /^Job 1 was left out/);
});

/* Frozen examples of what earlier versions wrote. They must always open. */
const V1_1 = {
  base: { kind: 'rect', x: 1200, y: 1000, radius: [0, 0, 0, 0] }, top: { kind: 'circle', d: 800 },
  topRotation: 0, height: 600, offsetX: 0, offsetY: -100, tiltAngle: 0, tiltAzimuth: 0,
  divisions: 16, pieces: 2, seamStation: 0, diagonal: 'auto', thickness: 0.8, density: 7850, allowance: 0,
};
const V1_1_MITER = {
  ...V1_1, mode: 'miter',
  miter: {
    section: 'circle', sizeRef: 'od', d: 610, w: 800, h: 500, r: 0, rectSplit: 'wrap', radius: 915, angle: 90,
    pieces: 5, tangent: 0, divisions: 16, seam: 'side', surface: 'neutral',
  },
};

test('files and links from the first versions open as a one-part job', () => {
  for (const [saved, kind] of [[V1_1, 'transition'], [V1_1_MITER, 'miter']]) {
    for (const file of [saved, { app: 'OET Duct Transitions', version: 2, params: saved, report: {} }]) {
      const { jobs: [job], problems } = readFile(JSON.stringify(file));
      assert.deepEqual(problems, []);
      assert.equal(job.parts.length, 1);
      const { params: p } = job.parts[0];
      assert.equal(p.mode, kind);
      assert.equal(p.offsetY, -100);
      assert.ok(evaluateJob(job).ok);
    }
  }
});

test('job file names are safe everywhere', () => {
  assert.equal(jobFileName({ ...newJob('Plant: room/2 "é"'), parts: [] }), 'Plant-room-2-e.json');
  assert.equal(jobFileName(newJob('???')), 'job.json');
  assert.equal(jobFileName(newJob('..\\..')), 'job.json');
});
