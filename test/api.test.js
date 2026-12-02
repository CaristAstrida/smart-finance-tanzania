import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const projectDir = path.resolve(import.meta.dirname, '..');

async function waitForServer(url, attempts = 40) {
  for (let i = 0; i < attempts; i++) {
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  throw new Error(`Server did not start: ${url}`);
}

test('health, registration, login, session, and transactions', async (t) => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'smart-finance-'));
  const dbFile = path.join(tempDir, 'test.db');
  const port = 3311 + Math.floor(Math.random() * 1000);
  const baseUrl = `http://127.0.0.1:${port}`;

  const server = spawn(process.execPath, ['server.js'], {
    cwd: projectDir,
    env: { ...process.env, PORT: String(port), DB_FILE: dbFile, NODE_ENV: 'test' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let serverOutput = '';
  server.stdout.on('data', chunk => { serverOutput += chunk; });
  server.stderr.on('data', chunk => { serverOutput += chunk; });

  t.after(() => {
    if (server.exitCode !== null || server.signalCode !== null) {
      fs.rmSync(tempDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
      return;
    }

    return new Promise(resolve => {
      server.once('exit', () => {
        for (let attempt = 0; attempt < 5; attempt++) {
          try {
            fs.rmSync(tempDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
            break;
          } catch {
            Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
          }
        }
        resolve();
      });
      server.kill('SIGTERM');
    });
  });

  await waitForServer(`${baseUrl}/api/health`);

  const health = await fetch(`${baseUrl}/api/health`);
  assert.equal(health.status, 200);
  assert.equal((await health.json()).ok, true);

  const email = `test-${Date.now()}@example.com`;
  const password = 'TestPassword!123';
  const register = await fetch(`${baseUrl}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fullName: 'Test User', email, phone: '+255700000000', password }),
  });
  assert.equal(register.status, 201, serverOutput);

  const jar = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  assert.equal(jar.status, 200, serverOutput);
  const cookie = jar.headers.get('set-cookie')?.split(';')[0];
  assert.ok(cookie);

  const me = await fetch(`${baseUrl}/api/auth/me`, { headers: { cookie } });
  assert.equal(me.status, 200);
  assert.equal((await me.json()).authenticated, true);

  const transaction = await fetch(`${baseUrl}/api/transactions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', cookie },
    body: JSON.stringify({ title: 'Test expense', account: 'M-Pesa', amount: 12500, type: 'expense' }),
  });
  assert.equal(transaction.status, 201, serverOutput);

  const transactions = await fetch(`${baseUrl}/api/transactions`, { headers: { cookie } });
  assert.equal(transactions.status, 200);
  const rows = await transactions.json();
  assert.equal(rows.length, 1);
  assert.equal(rows[0].title, 'Test expense');
});
