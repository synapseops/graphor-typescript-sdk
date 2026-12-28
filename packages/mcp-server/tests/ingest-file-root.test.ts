import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { allowedPath, openChecked } from '../src/tools/ingest-file';

describe('allowedPath', () => {
  const saved = { ...process.env };
  afterEach(() => {
    process.env = { ...saved };
  });

  it('allows any path without a root', () => {
    delete process.env['GRAPHOR_MCP_FILE_ROOT'];
    expect(allowedPath(fs, path, __filename)).not.toBeNull();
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

  it('opens a symlinked path with no root', () => {
    delete process.env['GRAPHOR_MCP_FILE_ROOT'];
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
