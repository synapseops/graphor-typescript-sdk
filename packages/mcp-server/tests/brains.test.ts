import Graphor from 'graphor';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { streamableHTTPApp } from '../src/http';
import { initMcpServer, newMcpServer } from '../src/server';
import { allTools, remoteUploadTools } from '../src/tools';
import type { ToolCallResult } from '../src/types';

const ID = '11111111-1111-4111-8111-111111111111';
const V1 = '22222222-2222-4222-8222-222222222222';
const V2 = '33333333-3333-4333-8333-333333333333';
const NAMES = [
  'list_brains',
  'list_brain_files',
  'read_brain_file',
  'create_brain',
  'build_brain',
  'edit_brain',
  'restore_brain_version',
  'delete_brain',
];

const tool = (name: string) => {
  const found = allTools.find((t) => t.tool.name === name);
  if (!found) throw new Error(`no tool ${name}`);
  return found;
};

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(status === 204 ? null : JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });

type Call = { method: string; path: string; query: Record<string, string>; body: any };

/** A client whose API gives these answers in turn, the last one again and again. */
function api(...answers: ((signal?: AbortSignal) => Response | Promise<Response>)[]) {
  const calls: Call[] = [];
  const client = new Graphor({
    apiKey: 'test-key',
    baseURL: 'https://api.example.test',
    maxRetries: 2,
    fetch: async (input: any, init: any) => {
      const url = new URL(String(input));
      calls.push({
        method: String(init.method).toUpperCase(),
        path: url.pathname,
        query: Object.fromEntries(url.searchParams),
        body: init.body ? JSON.parse(init.body) : undefined,
      });
      return answers[Math.min(calls.length, answers.length) - 1]!(init.signal);
    },
  });
  return { client, calls };
}

const text = (result: ToolCallResult) => (result.content[0] as { text: string }).text;

describe('the Brain tools', () => {
  test('both kinds of server list them', () => {
    for (const tools of [allTools, remoteUploadTools]) {
      expect(tools.map((t) => t.tool.name).filter((name) => NAMES.includes(name))).toEqual(NAMES);
    }
  });

  test('they say what changes data and what cannot be taken back', () => {
    const hints = Object.fromEntries(
      NAMES.map((name) => {
        const { readOnlyHint, destructiveHint } = tool(name).tool.annotations!;
        return [
          name,
          readOnlyHint ? 'reads'
          : destructiveHint ? 'destructive'
          : 'writes',
        ];
      }),
    );
    expect(hints).toEqual({
      list_brains: 'reads',
      list_brain_files: 'reads',
      read_brain_file: 'reads',
      create_brain: 'writes',
      build_brain: 'writes',
      edit_brain: 'destructive',
      restore_brain_version: 'destructive',
      delete_brain: 'destructive',
    });
  });

  test('their descriptions stay short: every conversation of a client carries them', () => {
    const total = NAMES.reduce((sum, name) => sum + tool(name).tool.description!.length, 0);
    expect(total).toBeLessThan(3000);
    const whole = NAMES.reduce((sum, name) => sum + JSON.stringify(tool(name).tool).length, 0);
    expect(whole).toBeLessThan(6500);
  });

  test.each([
    ['list_brains', {}, 'GET', '/brains', {}, undefined],
    [
      'list_brain_files',
      { brain_id: ID, path: 'topics' },
      'GET',
      `/brains/${ID}/files`,
      { path: 'topics', limit: '60' },
      undefined,
    ],
    [
      'read_brain_file',
      { brain_id: ID, path: 'index.md', start_line: 4 },
      'GET',
      `/brains/${ID}/file`,
      { path: 'index.md', start_line: '4', max_chars: '25000' },
      undefined,
    ],
    [
      'create_brain',
      { name: 'Main', source_folders: ['A'] },
      'POST',
      '/brains',
      {},
      { name: 'Main', source_folders: ['A'] },
    ],
    ['build_brain', { brain_id: ID, mode: 'update' }, 'POST', `/brains/${ID}/build`, {}, { mode: 'update' }],
    [
      'edit_brain',
      { brain_id: ID, changes: [{ op: 'put', path: 'a.md', content: 'x' }] },
      'POST',
      `/brains/${ID}/versions`,
      {},
      { changes: [{ op: 'put', path: 'a.md', content: 'x' }] },
    ],
    [
      'restore_brain_version',
      { brain_id: ID, version_id: V1, expected_version_id: V2 },
      'POST',
      `/brains/${ID}/versions/${V1}/restore`,
      {},
      { expected_version_id: V2 },
    ],
  ])('%s sends what it was given', async (name, args, method, path, query, body) => {
    const { client, calls } = api(() => json({ entries: [], brains: [], ok: true }));
    const result = await tool(name).handler(client, args);
    expect(result.isError).toBeUndefined();
    expect(calls).toEqual([{ method, path, query, body }]);
  });

  test.each([
    ['list_brain_files', {}],
    ['read_brain_file', { brain_id: ID }],
    ['create_brain', { name: ' ' }],
    ['create_brain', { name: 'A', source_folders: 'Contracts' }],
    ['build_brain', { brain_id: ID }],
    ['edit_brain', { brain_id: ID, changes: [] }],
    ['edit_brain', { brain_id: ID }],
    ['restore_brain_version', { brain_id: ID, version_id: V1 }],
    ['delete_brain', { brain_id: ID }],
  ])('%s refuses %j before any request', async (name, args) => {
    const { client, calls } = api(() => json({}));
    expect((await tool(name).handler(client, args)).isError).toBe(true);
    expect(calls).toEqual([]);
  });

  test('list_brain_files leaves out what an agent does not need to choose a file', async () => {
    const file = {
      type: 'file',
      path: 'a.md',
      title: 'A',
      description: 'About a.',
      concept_type: 'Topic',
      size: 10,
      sha256: 'f'.repeat(64),
    };
    const { client } = api(() =>
      json({
        version_id: V1,
        entries: [{ type: 'folder', path: 'x', title: null }, file],
        total: 2,
        next_offset: null,
      }),
    );
    expect(JSON.parse(text(await tool('list_brain_files').handler(client, { brain_id: ID })))).toEqual({
      version_id: V1,
      total: 2,
      next_offset: null,
      entries: [
        { type: 'folder', path: 'x' },
        { type: 'file', path: 'a.md', title: 'A', description: 'About a.' },
      ],
    });
  });

  test('delete_brain deletes only the Brain that was named', async () => {
    const brain = () => json({ id: ID, name: 'Contracts' });
    const wrong = api(brain);
    const refused = await tool('delete_brain').handler(wrong.client, { brain_id: ID, name: 'Invoices' });
    expect([refused.isError, text(refused)]).toEqual([true, expect.stringContaining('"Contracts"')]);
    expect(wrong.calls.map((c) => c.method)).toEqual(['GET']);
    const right = api(brain, () => json(null, 204));
    const done = await tool('delete_brain').handler(right.client, { brain_id: ID, name: 'Contracts ' });
    expect(JSON.parse(text(done))).toEqual({ deleted: true, brain_id: ID, name: 'Contracts' });
    expect(right.calls.map((c) => [c.method, c.path])).toEqual([
      ['GET', `/brains/${ID}`],
      ['DELETE', `/brains/${ID}`],
    ]);
  });
});

describe('what a refusal tells the model', () => {
  const edit = { brain_id: ID, changes: [{ op: 'delete', path: 'a.md', expected_sha256: '0'.repeat(64) }] };

  test('the text, the code and the facts, and the call is not repeated', async () => {
    const conflicts = [{ path: 'a.md', reason: 'changed', existing_path: null, sha256: 'f'.repeat(64) }];
    const { client, calls } = api(() =>
      json(
        { detail: 'A file changed.', code: 'brain.version_conflict', conflicts, current_version_id: V2 },
        409,
      ),
    );
    const result = await tool('edit_brain').handler(client, edit);
    expect(result.isError).toBe(true);
    expect(text(result)).toContain('409 (brain.version_conflict): A file changed.');
    // Not the present hash: with it the model could write over a text it has not read.
    expect(text(result)).not.toContain('f'.repeat(64));
    expect(text(result)).toContain('"path":"a.md","reason":"changed"');
    expect(text(result)).toContain('Read each file again');
    expect(calls).toHaveLength(1);
  });

  test('what is wrong with a parameter, without what was sent', async () => {
    const detail = [{ loc: ['body', 'changes', 0, 'expected_sha256'], msg: 'Field required', input: 'SENT' }];
    const { client } = api(() => json({ detail, code: 'request.invalid' }, 422));
    const said = text(await tool('edit_brain').handler(client, edit));
    expect(said).toContain('changes.0.expected_sha256: Field required');
    expect(said).not.toContain('SENT');
  });

  test('a lost answer to a write says to check before repeating it', async () => {
    const lost = () => api(() => Promise.reject(new TypeError('fetch failed')));
    const build = await tool('build_brain').handler(lost().client, { brain_id: ID, mode: 'update' });
    expect([build.isError, text(build)]).toEqual([true, expect.stringContaining('check with list_brains')]);
    const read = await tool('list_brains').handler(lost().client, {});
    expect(text(read)).not.toContain('may have been made');
  });

  test('when to try again', async () => {
    const { client } = api(() =>
      json({ detail: 'Too many.', code: 'brain.edits_limit' }, 429, { 'retry-after': '20' }),
    );
    expect(text(await tool('edit_brain').handler(client, edit))).toContain('Try again after 20 seconds.');
  });

  test.each([
    ['the API has no Brains', { detail: 'Not Found' }],
    ['Brains are off for the project', { detail: 'Off.', code: 'brain.api_off' }],
  ])('%s', async (_case, body) => {
    const { client } = api(() => json(body, 404));
    const result = await tool('list_brains').handler(client, {});
    expect([result.isError, text(result)]).toEqual([true, expect.stringContaining('not available')]);
  });

  test('another failure is not dressed up', async () => {
    const { client } = api(() => json({ detail: 'No such Brain.', code: 'brain.not_found' }, 404));
    expect(text(await tool('read_brain_file').handler(client, { brain_id: ID, path: 'a.md' }))).toContain(
      '404 (brain.not_found): No such Brain.',
    );
  });
});

test('list_brains reads each Brain that is being built, which closes a build that died', async () => {
  const brain = (status: string) => ({ id: ID, name: 'Main', build: { status } });
  const { client, calls } = api(
    () => json({ brains: [brain('running'), { ...brain('idle'), id: V1 }] }),
    () => json(brain('failed')),
  );
  const { brains } = JSON.parse(text(await tool('list_brains').handler(client, {})));
  expect(brains.map((b: any) => b.build.status)).toEqual(['failed', 'idle']);
  expect(calls.map((c) => c.path)).toEqual(['/brains', `/brains/${ID}`]);
});

describe('ask with a Brain', () => {
  test('an empty brain_id is none', async () => {
    const { client, calls } = api(() => json({ answer: 'Plain.' }));
    const result = await tool('ask').handler(client, { question: 'Q?', brain_id: ' ' });
    expect(result.isError).toBeUndefined();
    expect(calls[0]!.body).toEqual({ question: 'Q?' });
  });

  test('sends brain_id and returns the answer', async () => {
    const { client, calls } = api(() => json({ answer: 'Fine.', brain_id: ID, brain_version_id: V1 }));
    const result = await tool('ask').handler(client, { question: 'Q?', brain_id: ID });
    expect(JSON.parse(text(result)).answer).toBe('Fine.');
    expect(calls[0]!.body).toEqual({ question: 'Q?', brain_id: ID });
  });

  test('a late failure and an API that ignores the Brain are errors', async () => {
    const late = api(() =>
      json({ detail: 'Too many answers.', code: 'brain.turns_busy', status_code: 429, retry_after: 30 }),
    );
    const busy = await tool('ask').handler(late.client, { question: 'Q?', brain_id: ID });
    expect([busy.isError, text(busy)]).toEqual([true, expect.stringContaining('brain.turns_busy')]);
    const old = api(() => json({ answer: 'From everything.' }));
    const ignored = await tool('ask').handler(old.client, { question: 'Q?', brain_id: ID });
    expect(ignored.isError).toBe(true);
    expect(text(ignored)).not.toContain('From everything.');
  });

  test('stops at the API when the MCP client gives up', async () => {
    let aborted: () => void;
    const stopped = new Promise<void>((resolve) => (aborted = resolve));
    const { client: graphor, calls } = api(
      (signal) =>
        new Promise<Response>((_resolve, reject) => {
          signal!.addEventListener('abort', () => {
            aborted();
            reject(new DOMException('aborted', 'AbortError'));
          });
        }),
    );
    const server = await newMcpServer();
    await initMcpServer({ server, clientOptions: { apiKey: 'test-key', fetch: (graphor as any).fetch } });
    const [near, far] = InMemoryTransport.createLinkedPair();
    const mcp = new Client({ name: 'test', version: '1' });
    await Promise.all([server.connect(far), mcp.connect(near)]);
    const abandon = new AbortController();
    const call = mcp.callTool({ name: 'ask', arguments: { question: 'Q?', brain_id: ID } }, undefined, {
      signal: abandon.signal,
    });
    call.catch(() => {});
    while (calls.length === 0) await new Promise((resolve) => setTimeout(resolve, 5));
    abandon.abort();
    await expect(call).rejects.toThrow();
    await stopped;
    expect(calls).toHaveLength(1);
    await mcp.close();
  });
});

test('over HTTP, a client that hangs up stops the answer', async () => {
  let aborted = false;
  const upstream = http.createServer((req) => {
    req.resume();
    req.socket.on('close', () => (aborted = true));
  });
  const listen = (server: http.Server) =>
    new Promise<number>((resolve) =>
      server.listen(0, '127.0.0.1', () => resolve((server.address() as AddressInfo).port)),
    );
  let asked = false;
  upstream.on('request', () => (asked = true));
  const api = await listen(upstream);
  const app = http.createServer(
    streamableHTTPApp({
      clientOptions: { baseURL: `http://127.0.0.1:${api}` },
      bindHost: '127.0.0.1',
    } as any),
  );
  const port = await listen(app);
  const hangUp = new AbortController();
  const call = fetch(`http://127.0.0.1:${port}/`, {
    method: 'POST',
    signal: hangUp.signal,
    headers: {
      authorization: 'Bearer test-key',
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'ask', arguments: { question: 'Q?', brain_id: ID } },
    }),
  });
  call.catch(() => {});
  const until = async (done: () => boolean) => {
    for (let i = 0; i < 400 && !done(); i++) await new Promise((resolve) => setTimeout(resolve, 10));
    expect(done()).toBe(true);
  };
  await until(() => asked);
  expect(aborted).toBe(false);
  hangUp.abort();
  await until(() => aborted);
  for (const server of [app, upstream]) {
    server.closeAllConnections();
    server.close();
  }
});
