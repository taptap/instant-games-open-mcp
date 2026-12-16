import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { streamDownloadToFile } from '../maker/preview/streamDownload.js';

let root: string;
let server: http.Server | undefined;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'maker-stream-dl-'));
});

afterEach(async () => {
  if (server) {
    await new Promise<void>((resolve) => server!.close(() => resolve()));
    server = undefined;
  }
  fs.rmSync(root, { recursive: true, force: true });
});

async function startServer(handler: http.RequestListener): Promise<string> {
  server = http.createServer(handler);
  await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  if (!addr || typeof addr === 'string') throw new Error('failed to bind');
  return `http://127.0.0.1:${addr.port}`;
}

test('slow steady stream succeeds even when total duration exceeds stallTimeoutMs', async () => {
  const chunks = [
    Buffer.from('aaaa'),
    Buffer.from('bbbb'),
    Buffer.from('cccc'),
    Buffer.from('dddd'),
  ];
  const full = Buffer.concat(chunks);
  const origin = await startServer((_req, res) => {
    res.writeHead(200, { 'Content-Length': String(full.length) });
    let idx = 0;
    const send = () => {
      if (idx >= chunks.length) {
        res.end();
        return;
      }
      res.write(chunks[idx++]!);
      setTimeout(send, 40);
    };
    send();
  });

  const dest = path.join(root, 'steady.bin');
  const progressEvents: number[] = [];
  const result = await streamDownloadToFile(origin + '/file', dest, {
    stallTimeoutMs: 120,
    maxDurationMs: 5000,
    onProgress: (p) => progressEvents.push(p.downloadedBytes),
  });

  expect(result.bytes).toBe(full.length);
  expect(result.sha256).toBe(createHash('sha256').update(full).digest('hex'));
  expect(fs.readFileSync(dest)).toEqual(full);
  expect(progressEvents[progressEvents.length - 1]).toBe(full.length);
});

test('aborts with stall timeout when no bytes arrive and retains part file when resumable', async () => {
  const origin = await startServer((_req, res) => {
    res.writeHead(200, { 'Content-Length': '1000' });
    res.write('partial-bytes');
    // Intentionally stall without ending response.
  });

  const dest = path.join(root, 'stalled.bin');
  const partPath = dest + '.part';
  await expect(
    streamDownloadToFile(origin + '/stall', dest, {
      resumable: true,
      partPath,
      stallTimeoutMs: 100,
      maxDurationMs: 5000,
    })
  ).rejects.toThrow(/Download stalled/);

  expect(fs.existsSync(dest)).toBe(false);
  expect(fs.existsSync(partPath)).toBe(true);
  expect(fs.readFileSync(partPath, 'utf8')).toBe('partial-bytes');
});

test('resumes partial download via HTTP 206 Range and verifies full SHA-256', async () => {
  const payload = Buffer.from('0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ');
  const seenRanges: string[] = [];
  const origin = await startServer((req, res) => {
    const range = req.headers.range;
    if (range) {
      seenRanges.push(range);
      const match = /^bytes=(\d+)-$/i.exec(range);
      const start = Number(match![1]);
      const slice = payload.subarray(start);
      res.writeHead(206, {
        'Content-Length': String(slice.length),
        'Content-Range': `bytes ${start}-${payload.length - 1}/${payload.length}`,
      });
      res.end(slice);
      return;
    }
    res.writeHead(200, { 'Content-Length': String(payload.length) });
    res.end(payload);
  });

  const dest = path.join(root, 'resumed.bin');
  const partPath = dest + '.part';
  fs.writeFileSync(partPath, payload.subarray(0, 20));

  const result = await streamDownloadToFile(origin + '/archive.zip', dest, {
    resumable: true,
    partPath,
  });

  expect(seenRanges).toEqual(['bytes=20-']);
  expect(result.resumed).toBe(true);
  expect(result.bytes).toBe(payload.length);
  expect(result.sha256).toBe(createHash('sha256').update(payload).digest('hex'));
  expect(fs.readFileSync(dest)).toEqual(payload);
  expect(fs.existsSync(partPath)).toBe(false);
});

test('falls back cleanly when server ignores Range (200 OK) or returns 416', async () => {
  const payload = Buffer.from('complete-file-content');
  let requests = 0;
  const origin = await startServer((req, res) => {
    requests += 1;
    if (req.url === '/ignore-range') {
      res.writeHead(200, { 'Content-Length': String(payload.length) });
      res.end(payload);
      return;
    }
    if (req.url === '/already-done' && req.headers.range) {
      res.writeHead(416, { 'Content-Range': `bytes */${payload.length}` });
      res.end();
      return;
    }
    if (req.url === '/oversized-part' && req.headers.range) {
      res.writeHead(416, { 'Content-Range': `bytes */${payload.length}` });
      res.end();
      return;
    }
    res.writeHead(200, { 'Content-Length': String(payload.length) });
    res.end(payload);
  });

  // 1) Server ignores Range and replies 200 OK -> overwrites cleanly
  const dest1 = path.join(root, 'f1.bin');
  fs.writeFileSync(dest1 + '.part', 'stale-prefix');
  const r1 = await streamDownloadToFile(origin + '/ignore-range', dest1, {
    resumable: true,
    partPath: dest1 + '.part',
  });
  expect(r1.resumed).toBe(false);
  expect(fs.readFileSync(dest1)).toEqual(payload);

  // 2) Server returns 416 matching exact size -> reuses completed part directly
  const dest2 = path.join(root, 'f2.bin');
  fs.writeFileSync(dest2 + '.part', payload);
  const r2 = await streamDownloadToFile(origin + '/already-done', dest2, {
    resumable: true,
    partPath: dest2 + '.part',
  });
  expect(r2.resumed).toBe(true);
  expect(r2.sha256).toBe(createHash('sha256').update(payload).digest('hex'));
  expect(fs.readFileSync(dest2)).toEqual(payload);

  // 3) Server returns 416 with smaller total than local part -> retries from byte 0
  requests = 0;
  const dest3 = path.join(root, 'f3.bin');
  fs.writeFileSync(dest3 + '.part', Buffer.concat([payload, Buffer.from('extra-junk')]));
  const r3 = await streamDownloadToFile(origin + '/oversized-part', dest3, {
    resumable: true,
    partPath: dest3 + '.part',
  });
  expect(requests).toBe(2);
  expect(r3.resumed).toBe(false);
  expect(fs.readFileSync(dest3)).toEqual(payload);
});
