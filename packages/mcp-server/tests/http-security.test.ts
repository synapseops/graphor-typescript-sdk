import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isLoopbackHost, originGuard } from '../src/http';
import { parseAuthHeaders } from '../src/headers';
import { allowedPath, openChecked } from '../src/tools/ingest-file';
import { parseCLIOptions } from '../src/options';

const run = (
  bindHost: string,
  headers: Record<string, string>,
  allowedOrigins: string[] = [],
  method = 'POST',
) => {
  let status = 0;
  let passed = false;
  const set: Record<string, string> = {};
  const res: any = {
    status(code: number) {
      status = code;
      return res;
    },
    json() {
      return res;
    },
    end() {
      return res;
    },
    setHeader(name: string, value: string) {
      set[name.toLowerCase()] = value;
    },
  };
  originGuard({ bindHost, allowedOrigins })({ headers, method } as any, res, () => {
    passed = true;
  });
  return { status, passed, set };
};

describe('originGuard', () => {
  it('accepts loopback hosts and no origin', () => {
    expect(run('127.0.0.1', { host: 'localhost:3000' }).passed).toBe(true);
    expect(run('127.0.0.1', { host: '127.0.0.1:3000' }).passed).toBe(true);
  });

  it('refuses a non-loopback host when bound to loopback (DNS rebinding)', () => {
    expect(run('127.0.0.1', { host: 'attacker.example:3000' })).toMatchObject({ status: 403, passed: false });
  });

  it('refuses a cross-site origin unless listed', () => {
    expect(run('127.0.0.1', { host: 'localhost:3000', origin: 'https://evil.example' }).status).toBe(403);
    expect(
      run('127.0.0.1', { host: 'localhost:3000', origin: 'https://app.example' }, ['https://app.example'])
        .passed,
    ).toBe(true);
    expect(run('127.0.0.1', { host: 'localhost:3000', origin: 'http://localhost:5173' }).passed).toBe(true);
  });

  it('allows other hosts only when bound to a non-loopback address on purpose', () => {
    expect(run('0.0.0.0', { host: 'mcp.internal:3000' }).passed).toBe(true);
  });

  it('keeps the host check for IPv6 and other 127/8 loopback binds', () => {
    expect(run('::1', { host: 'attacker.example:3000' }).status).toBe(403);
    expect(run('::1', { host: '[::1]:3000' }).passed).toBe(true);
    expect(run('127.0.0.2', { host: 'attacker.example:3000' }).status).toBe(403);
    expect(isLoopbackHost('127.10.0.1')).toBe(true);
    expect(isLoopbackHost('127.0.0.1.nip.io')).toBe(false);
  });

  it('answers CORS only for allowed origins', () => {
    const allowed = run(
      '127.0.0.1',
      { host: 'localhost:3000', origin: 'https://app.example' },
      ['https://app.example'],
      'OPTIONS',
    );
    expect(allowed.status).toBe(204);
    expect(allowed.set['access-control-allow-origin']).toBe('https://app.example');
    expect(allowed.set['access-control-allow-headers']).toContain('Authorization');
    const refused = run(
      '127.0.0.1',
      { host: 'localhost:3000', origin: 'https://evil.example' },
      [],
      'OPTIONS',
    );
    expect(refused.status).toBe(403);
    expect(refused.set['access-control-allow-origin']).toBeUndefined();
  });
});

describe('HTTP requests without a key', () => {
  it('mark the process as serving HTTP, so ingest_file needs a root', async () => {
    delete process.env['GRAPHOR_MCP_TRANSPORT'];
    const { streamableHTTPApp } = await import('../src/http');
    streamableHTTPApp({ debug: false });
    expect(process.env['GRAPHOR_MCP_TRANSPORT']).toBe('http');
    delete process.env['GRAPHOR_MCP_TRANSPORT'];
  });

  it('are refused with 401 and never use the environment key', async () => {
    process.env['GRAPHOR_API_KEY'] = 'env-key-must-not-be-used';
    const { streamableHTTPApp } = await import('../src/http');
    const app = streamableHTTPApp({ debug: false });
    const server = await new Promise<import('node:http').Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    try {
      const port = (server.address() as any).port;
      const response = await fetch(`http://127.0.0.1:${port}/`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
      });
      expect(response.status).toBe(401);
      const withHeaderKey = parseAuthHeaders({ headers: { 'x-graphor-api-key': 'k' } } as any, false);
      expect(withHeaderKey).toEqual({ apiKey: 'k' });
    } finally {
      server.close();
      delete process.env['GRAPHOR_API_KEY'];
    }
  });
});

describe('allowedPath', () => {
  const saved = { ...process.env };
  afterEach(() => {
    process.env = { ...saved };
  });

  it('allows any path in stdio mode without a root', () => {
    delete process.env['GRAPHOR_MCP_FILE_ROOT'];
    delete process.env['GRAPHOR_MCP_TRANSPORT'];
    expect(allowedPath(fs, path, __filename)).not.toBeNull();
  });

  it('refuses every path over HTTP without a root', () => {
    delete process.env['GRAPHOR_MCP_FILE_ROOT'];
    process.env['GRAPHOR_MCP_TRANSPORT'] = 'http';
    expect(allowedPath(fs, path, __filename)).toBeNull();
  });

  it('allows only files inside the root, following symlinks', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-root-'));
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-out-'));
    const inside = path.join(root, 'a.txt');
    const secret = path.join(outside, 'secret.txt');
    fs.writeFileSync(inside, 'x');
    fs.writeFileSync(secret, 'y');
    fs.symlinkSync(secret, path.join(root, 'link.txt'));
    process.env['GRAPHOR_MCP_FILE_ROOT'] = root;
    process.env['GRAPHOR_MCP_TRANSPORT'] = 'http';
    expect(allowedPath(fs, path, inside)).not.toBeNull();
    expect(allowedPath(fs, path, secret)).toBeNull();
    expect(allowedPath(fs, path, path.join(root, 'link.txt'))).toBeNull();
    expect(allowedPath(fs, path, path.join(root, '..', path.basename(outside), 'secret.txt'))).toBeNull();
  });

  it('returns the resolved path, so the opened file is the checked one', () => {
    const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-root-')));
    const inside = path.join(root, 'b.txt');
    fs.writeFileSync(inside, 'x');
    fs.symlinkSync(inside, path.join(root, 'alias.txt'));
    process.env['GRAPHOR_MCP_FILE_ROOT'] = root;
    expect(allowedPath(fs, path, path.join(root, 'alias.txt'))).toBe(inside);
  });
});

describe('ingest_file open', () => {
  const env = { ...process.env };
  afterEach(() => {
    process.env = { ...env };
  });

  it('opens a symlinked path in stdio mode with no root', () => {
    delete process.env['GRAPHOR_MCP_FILE_ROOT'];
    delete process.env['GRAPHOR_MCP_TRANSPORT'];
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-stdio-'));
    const target = path.join(dir, 'real.txt');
    fs.writeFileSync(target, 'x');
    fs.symlinkSync(target, path.join(dir, 'link.txt'));
    const toOpen = allowedPath(fs, path, path.join(dir, 'link.txt'));
    expect(toOpen).not.toBeNull();
    const fd = openChecked(fs, path, toOpen!);
    expect(fd).not.toBeNull();
    fs.closeSync(fd!);
  });

  it('opens a file inside the root and refuses one with another hard link', () => {
    const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-root-')));
    process.env['GRAPHOR_MCP_FILE_ROOT'] = root;
    const inside = path.join(root, 'c.txt');
    fs.writeFileSync(inside, 'x');
    const fd = openChecked(fs, path, allowedPath(fs, path, inside)!);
    expect(fd).not.toBeNull();
    fs.closeSync(fd!);
    fs.linkSync(inside, path.join(root, 'c2.txt'));
    expect(openChecked(fs, path, inside)).toBeNull();
  });

  it('refuses a file whose directory was swapped for a link after the check', () => {
    const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-root-')));
    const outside = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-out-')));
    process.env['GRAPHOR_MCP_FILE_ROOT'] = root;
    fs.mkdirSync(path.join(root, 'a'));
    fs.writeFileSync(path.join(root, 'a', 'f.txt'), 'x');
    fs.writeFileSync(path.join(outside, 'f.txt'), 'secret');
    const checked = allowedPath(fs, path, path.join(root, 'a', 'f.txt'));
    expect(checked).toBe(path.join(root, 'a', 'f.txt'));
    fs.rmSync(path.join(root, 'a'), { recursive: true });
    fs.symlinkSync(outside, path.join(root, 'a'));
    expect(openChecked(fs, path, checked!)).toBeNull();
  });
});

describe('CLI defaults', () => {
  it('binds the HTTP transport to the loopback address by default', () => {
    const argv = process.argv;
    process.argv = ['node', 'graphor-mcp', '--transport', 'http'];
    try {
      expect(parseCLIOptions().host).toBe('127.0.0.1');
    } finally {
      process.argv = argv;
    }
  });
});
