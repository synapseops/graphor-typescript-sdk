import { execFile, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import Graphor from 'graphor';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { LoggingMessageNotificationSchema } from '@modelcontextprotocol/sdk/types.js';
import { ServerOptions, initMcpServer, newMcpServer, selectTools } from '../src/server';
import { uploadCommand } from '../src/tools/create-upload';
import { uploadLimits } from '../src/upload-sessions';
import type { ToolCallResult } from '../src/types';
// What a server without the option listed before the option existed. After a deliberate change to a
// tool or to the instructions, update this file with the new text.
import defaultServer from './fixtures/default-server.json';

const ADDRESS =
  'https://uploads.storage.example/pending/p1/f1.pdf?X-Goog-Algorithm=GOOG4-RSA-SHA256' +
  '&X-Goog-Credential=signer%40example.test%2F20260101%2Fauto%2Fstorage%2Fgoog4_request' +
  '&X-Goog-Expires=1200&X-Goog-SignedHeaders=content-type%3Bhost&X-Goog-Signature=0a1b2c3d';
const UPLOAD_ID = 'made.up-upload_id';
const HEADERS = {
  'Content-Type': 'application/pdf',
  'x-goog-if-generation-match': '0',
  'x-goog-content-length-range': '5,5',
};

const inMinutes = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString();

const session = (overrides: Record<string, unknown> = {}) => ({
  upload_id: UPLOAD_ID,
  build_id: 'b1',
  upload_url: ADDRESS,
  upload_headers: HEADERS,
  chunk_size: 8388608,
  expires_at: inMinutes(20),
  folder: '',
  ...overrides,
});

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });

type Answer = (signal: AbortSignal | undefined) => Response | Promise<Response>;

/** A client whose API gives these answers in turn, the last one again and again. */
function apiClient(...answers: Answer[]) {
  const calls: { url: string; body: any }[] = [];
  const client = new Graphor({
    apiKey: 'test-key',
    baseURL: 'https://api.example.test',
    fetch: async (url: any, init: any) => {
      calls.push({ url: String(url), body: JSON.parse(init.body) });
      return answers[Math.min(calls.length, answers.length) - 1]!(init.signal);
    },
  });
  return { client, calls };
}

const remoteTool = (name: string) => {
  const found = selectTools({ remoteUploads: true }).find((t) => t.tool.name === name);
  if (!found) throw new Error(`no tool ${name}`);
  return found;
};

const textOf = (result: ToolCallResult) => (result.content[0] as { text: string }).text;

async function createUpload(answer: Answer, args: Record<string, unknown> = {}) {
  const { client, calls } = apiClient(answer);
  const result = await remoteTool('create_upload').handler(client, {
    file_name: 'a.pdf',
    file_size: 5,
    ...args,
  });
  return { result, calls, text: textOf(result) };
}

async function finishUpload(...answers: Answer[]) {
  const { client, calls } = apiClient(...answers);
  const result = await remoteTool('finish_upload').handler(client, { upload_id: UPLOAD_ID });
  return { result, calls, text: textOf(result) };
}

async function connect(
  options?: ServerOptions,
  clientOptions: ConstructorParameters<typeof Graphor>[0] = { apiKey: 'test-key' },
) {
  const server = await newMcpServer(options);
  await initMcpServer({ server, clientOptions, ...options });
  const [serverSide, clientSide] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'test', version: '1.0.0' });
  await Promise.all([server.connect(serverSide), client.connect(clientSide)]);
  return client;
}

const instructionsOf = (client: Client) => client.getInstructions()!;

describe('without remoteUploads', () => {
  test.each([['no options', undefined] as const, ['the option off', { remoteUploads: false }] as const])(
    'tools and instructions do not change (%s)',
    async (_, options) => {
      const client = await connect(options);
      // As text: a changed order of keys is a change too.
      expect(JSON.stringify((await client.listTools()).tools)).toBe(JSON.stringify(defaultServer.tools));
      expect(instructionsOf(client)).toBe(defaultServer.instructions);
      await client.close();
    },
  );
});

test.each([[false], [true]])(
  'every tool has a title and says what it changes (remoteUploads %s)',
  async (remoteUploads) => {
    const client = await connect({ remoteUploads });
    const { tools } = await client.listTools();
    expect(tools.length).toBeGreaterThan(20);
    const titles = tools.map((t) => t.annotations?.title);
    expect(new Set(titles).size).toBe(tools.length);
    for (const { name, annotations } of tools) {
      expect({ name, title: annotations?.title }).toEqual({
        name,
        title: expect.stringMatching(/^[A-Z].{3,40}$/),
      });
      for (const hint of ['readOnlyHint', 'destructiveHint', 'openWorldHint'] as const) {
        expect({ name, hint, value: annotations?.[hint] }).toEqual({
          name,
          hint,
          value: expect.any(Boolean),
        });
      }
      if (annotations?.readOnlyHint)
        expect({ name, destructive: annotations.destructiveHint }).toEqual({ name, destructive: false });
    }
    await client.close();
  },
);

test('the instructions are the same at every start and begin with where to start', async () => {
  const [one, two] = [await connect({}), await connect({})];
  expect(one.getInstructions()).toBe(two.getInstructions());
  const start = one.getInstructions()!.slice(0, 512);
  for (const tool of ['ask', 'extract', 'retrieve_chunks', 'list_sources'])
    expect(start).toContain('`' + tool + '`');
  await Promise.all([one.close(), two.close()]);
});

test.each([
  [false, 'local'],
  [true, 'remote'],
])('the API is told who is calling (remoteUploads %s)', async (remoteUploads, where) => {
  const seen: string[] = [];
  const client = await connect(
    { remoteUploads },
    {
      apiKey: 'test-key',
      fetch: async (_url: any, init: any) => {
        seen.push(new Headers(init.headers).get('x-graphor-client') ?? 'none');
        return json([]);
      },
    },
  );
  await client.callTool({ name: 'list_sources', arguments: {} });
  expect(seen).toEqual([
    expect.stringMatching(new RegExp(`^graphor-mcp/\\d+\\.\\d+\\.\\d+ \\(${where}\\)$`)),
  ]);
  expect(seen[0]).toContain(client.getServerVersion()!.version);
  await client.close();
});

describe('with remoteUploads', () => {
  test('lists the two upload tools next to ingest_file and keeps the others', async () => {
    const client = await connect({ remoteUploads: true });
    const { tools } = await client.listTools();
    const names = tools.map((t) => t.name);
    expect(names.filter((name) => !['create_upload', 'finish_upload'].includes(name))).toEqual(
      defaultServer.tools.map((t) => t.name),
    );
    const at = names.indexOf('ingest_file');
    expect(names.slice(at, at + 3)).toEqual(['ingest_file', 'create_upload', 'finish_upload']);

    const create = tools[at + 1]!;
    expect(Object.keys(create.inputSchema.properties!)).toEqual([
      'file_name',
      'file_size',
      'method',
      'folder',
      'enrichment',
      'indexing',
    ]);
    expect(create.inputSchema.required).toEqual(['file_name', 'file_size']);
    const finish = tools[at + 2]!;
    expect(Object.keys(finish.inputSchema.properties!)).toEqual(['upload_id']);
    for (const { annotations } of [create, finish]) {
      expect(annotations).toMatchObject({
        title: expect.any(String),
        readOnlyHint: false,
        destructiveHint: false,
        openWorldHint: false,
      });
    }
    await client.close();
  });

  test('no text names an API key, file_path or a path in double quotes', async () => {
    const client = await connect({ remoteUploads: true });
    const { tools } = await client.listTools();
    const everything = JSON.stringify(tools) + instructionsOf(client);
    expect(everything).not.toMatch(/API_KEY|api_key|Bearer|file_path/);
    expect(everything).not.toMatch(/\\?"FILE_PATH/);
    await client.close();
  });

  test('the instructions name create_upload early: some clients cut them at 4096 characters', async () => {
    const client = await connect({ remoteUploads: true });
    const start = client.getInstructions()!.slice(0, 4096);
    expect(start).toContain('call `create_upload`');
    expect(start).toContain('then call `finish_upload`');
    await client.close();
  });

  test('ingest_file takes text only, and names create_upload when file_path is sent', async () => {
    const ingest = remoteTool('ingest_file');
    expect(Object.keys(ingest.tool.inputSchema.properties!)).not.toContain('file_path');
    const { client, calls } = apiClient(() => json({}));
    for (const args of [{ file_path: '/tmp/a.pdf' }, { file_name: 'a.md' }, {}]) {
      const result = await ingest.handler(client, args);
      expect(result.isError).toBe(true);
      expect(textOf(result)).toContain('create_upload');
    }
    expect(calls).toEqual([]);
  });

  test('ingest_file still sends text', async () => {
    const sent: any[] = [];
    const client = {
      sources: {
        ingestFile: async (params: any) => {
          sent.push(params);
          return { build_id: 'b1' };
        },
      },
    } as unknown as Graphor;
    const result = await remoteTool('ingest_file').handler(client, {
      file_content: 'hello',
      file_name: 'a.md',
      folder: 'Notes',
    });
    expect(JSON.parse(textOf(result))).toEqual({ build_id: 'b1' });
    expect(sent[0].file.name).toBe('a.md');
    expect(sent[0].folder).toBe('Notes');
  });
});

describe('create_upload', () => {
  test('asks for a short-lived address and returns the command, with no build_id', async () => {
    const answer = session();
    const { result, calls } = await createUpload(() => json(answer, 201), {
      method: 'fast',
      folder: 'Contracts',
      enrichment: 'none',
      indexing: 'full',
    });
    expect(calls).toEqual([
      {
        url: 'https://api.example.test/sources/upload-sessions',
        body: {
          file_name: 'a.pdf',
          file_size: 5,
          upload_mode: 'single',
          method: 'fast',
          folder: 'Contracts',
          enrichment: 'none',
          indexing: 'full',
        },
      },
    ]);
    expect(result.isError).toBeUndefined();
    const body = JSON.parse(textOf(result));
    expect(Object.keys(body)).toEqual(['upload_id', 'expires_at', 'command', 'next']);
    expect(body.upload_id).toBe(UPLOAD_ID);
    expect(body.expires_at).toBe(answer.expires_at);
    expect(body.command).toBe(
      "curl -sS -g --max-time 1800 -o /dev/null -w '%{http_code} exit=%{exitcode} (200: call finish_upload now)' " +
        "-T 'FILE_PATH' -H 'Content-Type: application/pdf' -H 'x-goog-if-generation-match: 0' " +
        `-H 'x-goog-content-length-range: 5,5' '${ADDRESS}'`,
    );
  });

  test('the command and the rules read the same in raw JSON, however often it is escaped', async () => {
    const { result, text } = await createUpload(() => json(session()));
    const { command, next } = JSON.parse(text);
    expect(JSON.stringify(JSON.stringify(result))).toContain(command);
    for (const line of next.split('\n')) expect(JSON.stringify(JSON.stringify(result))).toContain(line);
    expect(command + next).not.toMatch(/["\\]/);
  });

  test('next gives the same quoting rule as the description, and what each status asks for', async () => {
    const { next } = JSON.parse((await createUpload(() => json(session()))).text);
    expect(apostropheRule(next)).toBe(APOSTROPHE);
    expect(next).toContain('Never use double quotes');
    expect(next).toMatch(/^- 200: call finish_upload/m);
    expect(next).toMatch(/^- 412: .*Do not finish this one; call create_upload again\.$/m);
    expect(next).toMatch(/^- 40[03]: .*call create_upload again\.$/m);
  });

  test('gives up on an API that never answers, after one request', async () => {
    const { callMs } = uploadLimits;
    uploadLimits.callMs = 50;
    let cutOff = false;
    try {
      const { result, calls } = await createUpload(
        (signal) =>
          new Promise((_, reject) => {
            const late = setTimeout(() => reject(new Error('too late')), 1000);
            signal?.addEventListener('abort', () => {
              clearTimeout(late);
              cutOff = true;
              reject(new Error('aborted'));
            });
          }),
      );
      expect(result.isError).toBe(true);
      expect(cutOff).toBe(true);
      expect(calls).toHaveLength(1);
    } finally {
      uploadLimits.callMs = callMs;
    }
  });

  test.each([
    ['no upload_headers', { upload_headers: null }],
    ['empty upload_headers', { upload_headers: {} }],
    ['an address that lives for days', { expires_at: inMinutes(7 * 24 * 60) }],
    ['an address that lives a little too long', { expires_at: inMinutes(31) }],
    ['an address that has already expired', { expires_at: inMinutes(-60) }],
    ['no expiry', { expires_at: undefined }],
    ['an unreadable expiry', { expires_at: 'soon' }],
    ['no upload_id', { upload_id: undefined }],
    ['an address that is not https', { upload_url: ADDRESS.replace('https:', 'http:') }],
    ['an address that ends the quoting', { upload_url: `${ADDRESS}'$(id)'` }],
    ['an address with a line break', { upload_url: `${ADDRESS}\nid` }],
    ['a header value that ends the quoting', { upload_headers: { 'Content-Type': "a'; id; '" } }],
    ['a header value with a line break', { upload_headers: { 'Content-Type': 'a\nid' } }],
    ['a header that curl reads from a file', { upload_headers: { '@/etc/hosts': 'a' } }],
  ])('refuses an answer with %s and shows nothing of it', async (_, overrides) => {
    const { result, text } = await createUpload(() => json(session(overrides)));
    expect(result.isError).toBe(true);
    expect(text).not.toContain('storage.example');
    expect(text).not.toContain(UPLOAD_ID);
    expect(text).not.toContain('curl');
  });

  test.each([
    'a\nb.pdf',
    'a\rb.pdf',
    'a\x00.pdf',
    'a\x1b[31m.pdf',
    'a\x7f.pdf',
    'a\u0085.pdf',
    'a\u2028b.pdf',
    '/etc/a.pdf',
    'a\\b.pdf',
    '',
    undefined,
  ])('refuses the file name %j without a call', async (file_name) => {
    const { result, calls } = await createUpload(() => json(session()), { file_name });
    expect(result.isError).toBe(true);
    expect(calls).toEqual([]);
  });

  test.each([0, -1, 1.5, NaN, '5', undefined])('refuses the size %p without a call', async (file_size) => {
    const { result, calls } = await createUpload(() => json(session()), { file_size });
    expect(result.isError).toBe(true);
    expect(calls).toEqual([]);
  });

  test("returns the API's refusal as an error result", async () => {
    const { result, text } = await createUpload(() =>
      json({ detail: "File type 'exe' is not supported." }, 400),
    );
    expect(result.isError).toBe(true);
    expect(text).toContain("400: File type 'exe' is not supported.");
  });

  test.each<[string, Answer]>([
    ['a failed connection', () => Promise.reject(new Error(`refused ${ADDRESS}`))],
    [
      'an answer that is not JSON',
      () => new Response(`{ ${ADDRESS}`, { headers: { 'content-type': 'application/json' } }),
    ],
    ['an empty answer', () => new Response(null, { status: 204 })],
  ])('%s is an error result with no address', async (_, answer) => {
    const { result, text } = await createUpload(answer);
    expect(result.isError).toBe(true);
    expect(text).not.toContain('storage.example');
  });
});

/** What an agent writes for an apostrophe, built from the words the tool gives it. */
const apostropheRule = (text: string) => {
  const words = /write each ' in the path as these four characters: (.+?)\./.exec(text)?.[1];
  return words
    ?.split(' then ')
    .map((word) => (word === 'a backslash' ? '\\' : word))
    .join('');
};
const APOSTROPHE = apostropheRule(remoteTool('create_upload').tool.description!)!;

const pasted = (command: string, file: string) =>
  command.replace('FILE_PATH', () => file.replace(/'/g, () => APOSTROPHE));

const shells = ['bash', 'zsh', 'sh'].filter((shell) => spawnSync(shell, ['-c', 'exit 0']).status === 0);

describe('the command in a real shell', () => {
  let dir: string;
  let server: http.Server;
  let origin: string;
  let status: number;
  let received: { method: string; url: string; headers: http.IncomingHttpHeaders; body: string }[];

  beforeAll(async () => {
    dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'graphor-mcp-')));
    server = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (chunk) => chunks.push(chunk));
      req.on('end', () => {
        received.push({
          method: req.method!,
          url: req.url!,
          headers: req.headers,
          body: Buffer.concat(chunks).toString(),
        });
        res.writeHead(status).end(`error body with ${req.url}`);
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  });

  beforeEach(() => {
    status = 200;
    received = [];
  });

  afterAll(async () => {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const run = (shell: string, command: string) =>
    new Promise<{ code: number; stdout: string; stderr: string }>((resolve) => {
      execFile(shell, ['-c', command], { cwd: dir }, (error, stdout, stderr) =>
        resolve({ code: error ? Number(error.code) : 0, stdout, stderr }),
      );
    });

  /** The tool's own command, sent to the local server instead of the made-up https address. */
  const localCommand = async () => {
    const { text } = await createUpload(() => json(session()));
    return (JSON.parse(text).command as string).replace('https://uploads.storage.example', origin);
  };

  const names = [
    'plain.pdf',
    'with some  spaces.pdf',
    "it's Bob's.pdf",
    "'.pdf",
    "'; touch ran; '.pdf",
    '$(touch ran).pdf',
    '`touch ran`.pdf',
    '; touch ran; x.pdf',
    'a & touch ran & b.pdf',
    'a | touch ran.pdf',
    '100%{http_code} %s %41.pdf',
    '-rf.pdf',
    '--output ran.pdf',
    '[1-3]{a,b}.pdf',
    '"quoted" $HOME ~ * ? ! # < >.pdf',
    'back\\slash\\n.pdf',
    '@at.pdf',
    'relatório ação 文件.pdf',
  ];

  test.each(shells.flatMap((shell) => names.map((name) => [shell, name] as const)))(
    '%s sends exactly the file named %j and runs nothing',
    async (shell, name) => {
      const file = path.join(dir, name);
      fs.writeFileSync(file, 'hello');
      const before = fs.readdirSync(dir).sort();

      const size = await run(shell, pasted("wc -c < 'FILE_PATH'", file));
      expect(Number(size.stdout)).toBe(5);

      const result = await run(shell, pasted(await localCommand(), file));
      expect(result).toEqual({
        code: 0,
        stdout: '200 exit=0 (200: call finish_upload now)',
        stderr: '',
      });
      expect(received).toHaveLength(1);
      expect(received[0]).toMatchObject({
        method: 'PUT',
        url: ADDRESS.slice('https://uploads.storage.example'.length),
        body: 'hello',
        headers: {
          'content-type': 'application/pdf',
          'content-length': '5',
          'x-goog-if-generation-match': '0',
          'x-goog-content-length-range': '5,5',
        },
      });
      expect(fs.readdirSync(dir).sort()).toEqual(before);
    },
  );

  test('a refusal prints its status and none of the error body', async () => {
    fs.writeFileSync(path.join(dir, 'a.pdf'), 'hello');
    status = 412;
    const result = await run('bash', pasted(await localCommand(), path.join(dir, 'a.pdf')));
    expect(result.stdout).toBe('412 exit=0 (200: call finish_upload now)');
  });

  test('a file that cannot be opened prints exit=26 and sends nothing', async () => {
    const result = await run('bash', pasted(await localCommand(), path.join(dir, 'missing.pdf')));
    expect(result.code).toBe(26);
    expect(result.stdout).toContain('exit=26');
    expect(received).toEqual([]);
  });

  test('uploadCommand refuses headers it cannot quote', () => {
    expect(uploadCommand(ADDRESS, HEADERS)).toContain(`'${ADDRESS}'`);
    expect(uploadCommand(ADDRESS, { 'x-size': 5 })).toBeNull();
  });
});

describe('finish_upload', () => {
  const slept: number[] = [];
  const original = { ...uploadLimits };

  beforeEach(() => {
    slept.length = 0;
    uploadLimits.sleep = async (ms) => {
      slept.push(ms);
    };
  });

  afterEach(() => {
    Object.assign(uploadLimits, original);
  });

  const envelope = (status_code: number, retryable: boolean, extra: Record<string, unknown> = {}) =>
    json({ detail: 'why', status_code, retryable, retry_after: null, busy: false, ...extra });

  test('answers the build_id', async () => {
    const { result, calls } = await finishUpload(() => json({ build_id: 'b1', success: true, error: null }));
    expect(JSON.parse(textOf(result))).toEqual({ build_id: 'b1' });
    expect(calls).toEqual([
      {
        url: 'https://api.example.test/sources/upload-sessions/complete',
        body: { upload_id: UPLOAD_ID },
      },
    ]);
  });

  test('reads a build_id that arrives after the heartbeat', async () => {
    const { text } = await finishUpload(() => new Response('\n\n\n{"build_id": "b1"}'));
    expect(JSON.parse(text)).toEqual({ build_id: 'b1' });
  });

  test('needs an upload_id', async () => {
    const { client, calls } = apiClient(() => json({}));
    const result = await remoteTool('finish_upload').handler(client, { upload_id: ' ' });
    expect(result.isError).toBe(true);
    expect(calls).toEqual([]);
  });

  const noRetry = { 'x-should-retry': 'false' };
  const permanent: [number, string][] = [
    [400, 'copied exactly'],
    [401, 'reconnect this MCP server'],
    [404, 'another project'],
    [409, 'Run the command from create_upload first'],
    [410, 'start again with create_upload'],
    [422, 'will not help'],
    [501, 'tell the user'],
  ];

  test.each(permanent)('%i is a permanent error that says "%s"', async (status, expected) => {
    for (const answer of [() => json({ detail: 'why' }, status, noRetry), () => envelope(status, false)]) {
      const { result, calls, text } = await finishUpload(answer);
      expect(result.isError).toBe(true);
      expect(text).toContain(`${status}: why`);
      expect(text).toContain(expected);
      expect(text).not.toContain(UPLOAD_ID);
      expect(calls).toHaveLength(1);
    }
  });

  test('waits while another request finishes the upload', async () => {
    const busy = () => json({ detail: 'busy' }, 409, { 'x-should-retry': 'true', 'retry-after': '20' });
    const { result, calls } = await finishUpload(busy, busy, () => json({ build_id: 'b1' }));
    expect(JSON.parse(textOf(result))).toEqual({ build_id: 'b1' });
    expect(calls).toHaveLength(3);
    expect(slept).toEqual([20_000, 20_000]);
  });

  test('the waits of one call add up to less than its limit', async () => {
    let now = Date.now();
    const clock = jest.spyOn(Date, 'now').mockImplementation(() => now);
    uploadLimits.sleep = async (ms) => {
      slept.push(ms);
      now += ms;
      if (slept.length > 5) throw new Error('still waiting'); // fails here instead of never ending
    };
    try {
      const { text } = await finishUpload(() =>
        json({ detail: 'busy' }, 409, { 'x-should-retry': 'true', 'retry-after': '20' }),
      );
      expect(JSON.parse(text).status).toBe('starting');
      expect(slept).toEqual([20_000, 20_000]);
    } finally {
      clock.mockRestore();
    }
  });

  test('waits as long as the failure in the body of a 200 says', async () => {
    await finishUpload(
      () => envelope(503, true, { retry_after: 7 }),
      () => json({ build_id: 'b1' }),
    );
    expect(slept).toEqual([7_000]);
  });

  test('a 409 after an accepted upload asks for one more upload at most', async () => {
    const { text } = await finishUpload(() => json({ detail: 'why' }, 409, noRetry));
    expect(text).toContain('upload it once more at most');
    expect(text).toContain('tell the user');
  });

  test('a wait longer than what is left answers "starting" at once', async () => {
    const { result, text } = await finishUpload(() =>
      json({ detail: 'busy' }, 409, { 'x-should-retry': 'true', 'retry-after': '60' }),
    );
    expect(result.isError).toBeUndefined();
    expect(JSON.parse(text).status).toBe('starting');
    expect(slept).toEqual([]);
  });

  test.each<[string, Answer]>([
    ['a failure in the body of a 200', () => envelope(503, true, { retry_after: 1 })],
    ['a 503', () => json({ detail: 'why' }, 503)],
    ['a 200 with no build_id', () => json({ success: true })],
    ['a cut answer', () => new Response('\n\n')],
    ['a failed connection', () => Promise.reject(new Error('refused'))],
  ])('%s is tried again, and is never a started build', async (_, answer) => {
    const recovered = await finishUpload(answer, () => json({ build_id: 'b1' }));
    expect(JSON.parse(recovered.text)).toEqual({ build_id: 'b1' });

    const { result, calls, text } = await finishUpload(answer);
    expect(calls).toHaveLength(3);
    expect(result.isError).toBeUndefined();
    const body = JSON.parse(text);
    expect(body.status).toBe('not_confirmed');
    expect(body.build_id).toBeUndefined();
    expect(body.next).toContain('do not upload again');
  });

  test.each<[string, Answer]>([
    [
      'never answers',
      (signal) =>
        new Promise((_, reject) => signal?.addEventListener('abort', () => reject(new Error('aborted')))),
    ],
    [
      'only sends the heartbeat',
      () => new Response(new ReadableStream({ start: (c) => c.enqueue(new TextEncoder().encode('\n')) })),
    ],
  ])('stops waiting for an API that %s', async (_, answer) => {
    uploadLimits.callMs = 50;
    const { result, calls, text } = await finishUpload(answer);
    expect(result.isError).toBeUndefined();
    expect(JSON.parse(text)).toEqual({
      status: 'starting',
      next: expect.stringContaining('same upload_id; do not upload again'),
    });
    expect(calls).toHaveLength(1);
  });

  test('a call lasts at most 50 seconds', () => {
    expect(original.callMs).toBe(50_000);
  });
});

test('debug logs hold neither the address nor the upload_id', async () => {
  const client = await connect(
    { remoteUploads: true },
    {
      apiKey: 'test-key',
      baseURL: 'https://api.example.test',
      fetch: async (url: any) =>
        String(url).endsWith('/complete') ? json({ build_id: 'b1' })
        : String(url).endsWith('/upload-sessions') ? json(session(), 201)
        : json({ folders: [] }),
    },
  );
  const logs: string[] = [];
  client.setNotificationHandler(LoggingMessageNotificationSchema, (message) => {
    logs.push(JSON.stringify(message));
  });
  await client.setLoggingLevel('debug');

  const created = await client.callTool({
    name: 'create_upload',
    arguments: { file_name: 'a.pdf', file_size: 5 },
  });
  expect(JSON.stringify(created)).toContain(ADDRESS);
  await client.callTool({ name: 'finish_upload', arguments: { upload_id: UPLOAD_ID } });
  expect(logs).toEqual([]);

  // The level does apply to the other tools, so the silence above is the tools' own.
  await client.callTool({ name: 'list_folders', arguments: {} });
  expect(logs.length).toBeGreaterThan(0);
  expect(logs.join()).not.toMatch(/storage\.example|made\.up/);
  await client.close();
});
