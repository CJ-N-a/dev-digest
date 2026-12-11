// SECURITY DEMO FIXTURE — intentionally vulnerable. DO NOT MERGE, DO NOT IMPORT.
// Exists only so the DevDigest Security Reviewer has something real to find.
// Not part of any package build (no tsconfig includes this folder).

import { exec } from 'node:child_process';
import { readFileSync } from 'node:fs';
import type { FastifyInstance } from 'fastify';

// 1. Hard-coded credential (fake value, but the pattern is the bug).
const ADMIN_API_TOKEN = 'sk_live_demo_0000000000000000000000000000';

export function registerDemoRoutes(app: FastifyInstance, db: { query: (sql: string) => Promise<unknown> }) {
  // 2. SQL injection: user input concatenated into the query.
  app.get('/demo/users', async (req) => {
    const { name } = req.query as { name: string };
    return db.query(`SELECT * FROM users WHERE name = '${name}'`);
  });

  // 3. Command injection: user input passed to a shell.
  app.post('/demo/ping', async (req) => {
    const { host } = req.body as { host: string };
    return new Promise((resolve) => exec(`ping -c 1 ${host}`, (_e, out) => resolve(out)));
  });

  // 4. Path traversal: arbitrary file read.
  app.get('/demo/file', async (req) => {
    const { path } = req.query as { path: string };
    return readFileSync(`./uploads/${path}`, 'utf8');
  });

  // 5. SSRF: server fetches any URL the caller supplies.
  app.get('/demo/proxy', async (req) => {
    const { url } = req.query as { url: string };
    const res = await fetch(url, { headers: { authorization: `Bearer ${ADMIN_API_TOKEN}` } });
    return res.text();
  });

  // 6. Missing auth + secret leak in response.
  app.get('/demo/debug', async () => ({ token: ADMIN_API_TOKEN, env: process.env }));
}
