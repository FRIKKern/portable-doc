// SPDX-License-Identifier: Apache-2.0
// lint's video-captions: a video with no captions track, and a local .vtt or .srt captions file in the doc's folder
// that is missing, empty or does not parse; meta.silent true exempts a video; off until lint.videoCaptions, which
// the strict profile sets; a file outside the folder is never read; MCP gives the CLI's track rows.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { callTool } from '../mcp/tools.js';
import { LINT_FIXABLE } from './check-sarif.js';
import { main } from './index.js';
import { lint } from './lint-core.js';
import { localCaptionsText } from './lint-image-file.js';

const ON = { lint: { videoCaptions: true } };
const VTT = 'WEBVTT\n\n00:00:01.000 --> 00:00:03.000\nBoats leave the harbour at high water.\n';
const SRT = '1\n00:00:01,000 --> 00:00:03,000\nBoats leave the harbour at high water.\n';
const video = (captions, more = {}) => ({ type: 'video', src: 'tour.mp4', ...(captions ? { captions: captions.map((src) => ({ lang: 'en', src })) } : {}), ...more });
const ours = (problems) => problems.filter((p) => p.rule === 'video-captions');
const row = ({ rule, path, message }) => ({ rule, path, message });

/** Runs the CLI with `args` in a temp git root holding `files` (name to text) under site/, and `outside` beside site/. */
async function run(args, files, { config, outside = {} } = {}) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'video-captions-')));
  fs.mkdirSync(path.join(root, '.git'));
  fs.mkdirSync(path.join(root, 'site'));
  for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(root, 'site', name), text);
  for (const [name, text] of Object.entries(outside)) fs.writeFileSync(path.join(root, name), text);
  if (config) fs.writeFileSync(path.join(root, 'portable-doc.json'), JSON.stringify(config));
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: true };
  const back = process.cwd();
  process.chdir(root);
  try {
    r.status = await main(args, io);
  } finally {
    process.chdir(back);
    fs.rmSync(root, { recursive: true });
  }
  return r;
}

/** The CLI's `lint --json` video-captions problems for `blocks` in site/doc.json, with captions `files` beside it. */
async function cli(blocks, files = {}, options = {}) {
  const r = await run(['lint', 'site/doc.json', '--json'], { 'doc.json': JSON.stringify({ blocks }), ...files }, { config: ON, ...options });
  assert.ok(r.status < 2, r.stderr);
  return ours(JSON.parse(r.stdout));
}

const mcp = async (blocks, config, more = {}) => ours((await callTool({}, 'lint', { doc: { blocks }, ...(config ? { config } : {}), ...more })).structuredContent.problems);

test('a video without captions is named; one with a valid local .vtt or .srt is not; not fixable', async () => {
  const problems = await cli([video(), video(['talk.vtt']), video(['talk.srt'])], { 'talk.vtt': VTT, 'talk.srt': SRT });
  assert.deepEqual(problems.map((p) => [p.path, p.message.split(',')[0]]), [['/blocks/0', 'the video tour.mp4 has no captions track']]);
  assert.ok(!LINT_FIXABLE.has('video-captions'));
});

test('a missing, empty or malformed captions file is named; a web track is not read', async () => {
  const blocks = [video(['gone.vtt']), video(['empty.vtt']), video(['notes.vtt']), video(['cues.srt']), video(['https://example.com/talk.vtt'])];
  const files = { 'empty.vtt': ' \n', 'notes.vtt': 'Boats leave at high water.\n', 'cues.srt': 'WEBVTT\n\nno timing here\n' };
  const problems = await cli(blocks, files);
  assert.deepEqual(problems.map((p) => [p.path, p.message.split(',')[0]]), [
    ['/blocks/0', "the captions file gone.vtt of the video tour.mp4 is not found in the doc's folder"],
    ['/blocks/1', 'the captions file empty.vtt of the video tour.mp4 is empty'],
    ['/blocks/2', 'the captions file notes.vtt of the video tour.mp4 does not read as WebVTT: its first line is not WEBVTT'],
    ['/blocks/3', 'the captions file cues.srt of the video tour.mp4 does not read as SubRip: it does not open with a numbered cue and its --> timing'],
  ]);
  const noCues = await cli([video(['bare.vtt'])], { 'bare.vtt': 'WEBVTT\n\nNOTE written later\n' });
  assert.deepEqual(noCues.map((p) => p.message.split(',')[0]), ['the captions file bare.vtt of the video tour.mp4 does not read as WebVTT: it holds no cue with a --> timing and words']);
});

test('a ../outside.vtt is not read: an empty one beside the folder is not named', async () => {
  assert.deepEqual(await cli([video(['../outside.vtt'])], {}, { outside: { 'outside.vtt': '' } }), []);
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'video-captions-read-')));
  try {
    fs.mkdirSync(path.join(dir, 'site'));
    fs.writeFileSync(path.join(dir, 'outside.vtt'), VTT);
    fs.writeFileSync(path.join(dir, 'site', 'talk.vtt'), VTT);
    const read = localCaptionsText(path.join(dir, 'site', 'doc.json'));
    assert.equal(read('../outside.vtt'), undefined);
    assert.equal(read('talk.vtt'), VTT);
    assert.equal(read('gone.vtt'), null);
    assert.equal(read('https://example.com/talk.vtt'), undefined);
    assert.equal(localCaptionsText('-')('talk.vtt'), undefined);
  } finally {
    fs.rmSync(dir, { recursive: true });
  }
});

test('meta.silent true exempts a video, its tracks too', async () => {
  assert.deepEqual(await cli([video(null, { meta: { silent: true } }), video(['gone.vtt'], { meta: { silent: true } })]), []);
  assert.equal((await cli([video(null, { meta: { silent: false } })])).length, 1);
});

test('off by default and with lint.videoCaptions false; the strict profile turns it on; lint.severity off silences it', async () => {
  const blocks = [video()];
  assert.deepEqual(await cli(blocks, {}, { config: null }), []);
  assert.deepEqual(await cli(blocks, {}, { config: { lint: { videoCaptions: false } } }), []);
  assert.deepEqual(await cli(blocks, {}, { config: { lint: { videoCaptions: true, severity: { 'video-captions': 'off' } } } }), []);
  assert.deepEqual(ours(lint(blocks)), []);
  assert.deepEqual((await cli(blocks, {}, { config: { extends: 'strict' } })).map((p) => p.path), ['/blocks/0']);
  assert.deepEqual((await mcp(blocks, null, { profile: 'strict' })).map((p) => p.path), ['/blocks/0']);
});

test('MCP lint gives the CLI\'s rows for tracks and reads no file; a bad lint.videoCaptions is named', async () => {
  const blocks = [video(), video([''])];
  const fromCli = await cli(blocks);
  assert.deepEqual(fromCli.map((p) => p.path), ['/blocks/0', '/blocks/1']);
  assert.deepEqual((await mcp(blocks, ON)).map(row), fromCli.map(row));
  assert.deepEqual(await mcp([video(['gone.vtt'])], ON), []);
  const e = await callTool({}, 'lint', { doc: { blocks: [] }, config: { lint: { videoCaptions: 'yes' } } }).then(() => null, (err) => err);
  assert.match(e?.message ?? '', /"lint\.videoCaptions" must be true or false/);
});

test('images --unused does not list a captions file a video names', async () => {
  const r = await run(['images', 'site', '--unused'], { 'doc.json': JSON.stringify({ blocks: [video(['talk.vtt'])] }), 'talk.vtt': VTT, 'old.png': 'x' });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /old\.png/);
  assert.doesNotMatch(r.stdout, /talk\.vtt/);
});
