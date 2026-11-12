// Verifies the global error handling: async errors are caught (no process crash),
// client mistakes get proper 4xx codes, and server internals are never leaked.
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import 'express-async-errors';
import express from 'express';
import multer from 'multer';
import { errorHandler } from '../errorHandler.js';

let server, base;

beforeAll(async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const app = express();
  app.use(express.json());

  // Same filter shape as routes/upload.js
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 100 },
    fileFilter: (_req, file, cb) => {
      if (file.originalname.endsWith('.csv')) return cb(null, true);
      const err = new Error('Only CSV files are accepted.');
      err.status = 400;
      err.expose = true;
      cb(err);
    },
  });

  app.get('/async-boom', async () => { throw new Error('secret database detail: relation "users" does not exist'); });
  app.post('/json', (req, res) => res.json({ ok: true, body: req.body }));
  app.post('/upload', upload.single('file'), (_req, res) => res.json({ ok: true }));
  app.use(errorHandler);

  await new Promise((r) => { server = app.listen(0, r); });
  base = `http://127.0.0.1:${server.address().port}`;
});
afterAll(() => server.close());

describe('errorHandler', () => {
  it('turns a rejected async handler into a generic 500 and does not leak the message', async () => {
    const res = await fetch(`${base}/async-boom`);
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe('Something went wrong on the server. Please try again.');
    expect(JSON.stringify(body)).not.toMatch(/database|relation/i);
  });

  it('returns 400 (not 500) for malformed JSON', async () => {
    const res = await fetch(`${base}/json`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{bad json' });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/not valid JSON/i);
  });

  it('returns 400 with a friendly message for a non-CSV upload', async () => {
    const fd = new FormData();
    fd.append('file', new Blob(['hello']), 'notes.txt');
    const res = await fetch(`${base}/upload`, { method: 'POST', body: fd });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe('Only CSV files are accepted.');
  });

  it('returns 413 for an oversized upload', async () => {
    const fd = new FormData();
    fd.append('file', new Blob(['x'.repeat(5000)]), 'big.csv');
    const res = await fetch(`${base}/upload`, { method: 'POST', body: fd });
    expect(res.status).toBe(413);
    expect((await res.json()).error).toMatch(/too large/i);
  });

  it('still accepts a valid small CSV', async () => {
    const fd = new FormData();
    fd.append('file', new Blob(['a,b']), 'ok.csv');
    const res = await fetch(`${base}/upload`, { method: 'POST', body: fd });
    expect(res.status).toBe(200);
  });
});
