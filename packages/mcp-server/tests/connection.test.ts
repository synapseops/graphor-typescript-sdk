import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import Graphor from 'graphor';
import { ServerOptions, initMcpServer, newMcpServer, selectTools } from '../src/server';

const PROJECTS = [
  { id: 'p1', name: 'Contracts' },
  { id: 'p2', name: 'Invoices' },
];
const GRANT = { kind: 'connection', access: 'write', all_projects: false, projects: PROJECTS };

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const refused = (code: string, status: number) => json({ detail: 'no', code }, status);

type Call = {
  path: string;
  project: string | null;
  custom: string | null;
  client: string | null;
  body: any;
  signal: AbortSignal | undefined;
};

/** A server of this package before an API that answers with `answer`, and a client connected to it. */
async function connect(
  options: ServerOptions,
  answer: (path: string) => Response = () => json({ ok: true }),
  onConnectionEnded?: () => void,
) {
  const calls: Call[] = [];
  const fetch = async (url: any, init: any) => {
    const path = String(url).replace('https://api.example.test', '');
    calls.push({
      path,
      project: new Headers(init.headers).get('x-graphor-project'),
      custom: new Headers(init.headers).get('x-custom'),
      client: new Headers(init.headers).get('x-graphor-client'),
      signal: init.signal,
      body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined,
    });
    return path === '/connection' ? json(GRANT) : answer(path);
  };
  const server = await newMcpServer(options);
  await initMcpServer({
    server,
    clientOptions: {
      apiKey: 'credential',
      baseURL: 'https://api.example.test',
      maxRetries: 0,
      fetch: fetch as any,
      defaultHeaders: { 'X-Custom': 'kept' },
    },
    onConnectionEnded,
    ...options,
  });
  const [serverSide, clientSide] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'test', version: '1.0.0' });
  await Promise.all([server.connect(serverSide), client.connect(clientSide)]);
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const result = (await client.callTool({ name, arguments: args })) as {
      isError?: boolean;
      content: { text: string }[];
    };
    return { error: !!result.isError, texts: result.content.map((block) => block.text) };
  };
  return { client, calls, call };
}

const READ_TOOLS = [
  'ask',
  'extract',
  'get_build_status',
  'get_elements',
  'get_page_screenshot',
  'list_brain_files',
  'list_brains',
  'list_folders',
  'list_sources',
  'read_brain_file',
  'retrieve_chunks',
];
const names = (options: ServerOptions) =>
  selectTools(options)
    .map(({ tool }) => tool.name)
    .sort();

describe('several projects', () => {
  test('list_projects is added, and every other tool requires project_id', () => {
    const tools = selectTools({ remoteUploads: true, projects: 'several' });
    expect(tools).toHaveLength(selectTools({ remoteUploads: true }).length + 1);
    expect(tools[0]!.tool.name).toBe('list_projects');
    for (const { tool } of tools.slice(1)) {
      expect(tool.inputSchema.properties).toHaveProperty('project_id');
      expect(tool.inputSchema.required).toContain('project_id');
    }
  });

  test('what a tool required before, it still requires', () => {
    const plain = Object.fromEntries(
      selectTools({}).map(({ tool }) => [tool.name, tool.inputSchema.required ?? []]),
    );
    expect(plain['delete_source']!.length + plain['ask']!.length).toBeGreaterThan(0);
    for (const { tool } of selectTools({ projects: 'several' }).slice(1)) {
      expect(tool.inputSchema.required).toEqual(['project_id', ...plain[tool.name]!]);
    }
  });

  test('the tools themselves are not changed', () => {
    const before = JSON.stringify(selectTools({ remoteUploads: true }));
    selectTools({ remoteUploads: true, projects: 'several' });
    expect(JSON.stringify(selectTools({ remoteUploads: true }))).toBe(before);
  });

  test('a call goes to its project, keeps the other headers, and the answer names the project', async () => {
    const { call, calls } = await connect({ projects: 'several' });
    const { error, texts } = await call('list_sources', { project_id: ' p2 ' });
    expect(error).toBe(false);
    expect(calls.map(({ project }) => project)).toEqual(['p2']);
    expect(calls[0]!.custom).toBe('kept');
    expect(calls[0]!.client).toMatch(/^graphor-mcp\//);
    expect(texts.at(-1)).toMatch(/^project_id: p2\./);
  });

  test('project_id is not sent to the API as a parameter', async () => {
    const { call, calls } = await connect({ projects: 'several' }, () => json({ answer: 'a' }));
    await call('ask', { project_id: 'p1', question: 'q' });
    expect(calls[0]!.body).toMatchObject({ question: 'q' });
    expect(calls[0]!.body).not.toHaveProperty('project_id');
  });

  test.each([
    [{}],
    [{ project_id: '' }],
    [{ project_id: '  ' }],
    [{ project_id: 7 }],
    [{ project_id: null }],
    [{ project_id: 'p1\r\nX-Other: 1' }],
    [{ project_id: 'p\u00e9' }],
  ])('a call with no project answers with the projects and does nothing else (%j)', async (args) => {
    const { call, calls } = await connect({ projects: 'several' });
    const { error, texts } = await call('delete_source', { file_id: 'f', ...args });
    expect(error).toBe(true);
    expect(texts[0]).toContain('Contracts');
    expect(texts[0]).toContain('p2');
    expect(calls.map(({ path }) => path)).toEqual(['/connection']);
  });

  test('two calls at once never share a project', async () => {
    const { call, calls } = await connect({ projects: 'several' }, () =>
      json({ ok: true, folders: [], brains: [], sources: [] }),
    );
    await Promise.all([
      call('list_sources', { project_id: 'p1' }),
      call('list_folders', { project_id: 'p2' }).catch(() => undefined),
      call('list_brains', { project_id: 'p1' }),
    ]);
    const byPath = Object.fromEntries(calls.map(({ path, project }) => [path.split('?')[0], project]));
    expect(byPath).toMatchObject({ '/sources': 'p1', '/sources/folders': 'p2', '/brains': 'p1' });
  });

  test('the log level does not lose the project', async () => {
    const { client, call, calls } = await connect({ projects: 'several' });
    await client.setLoggingLevel('error');
    await call('list_sources', { project_id: 'p1' });
    expect(calls[0]!.project).toBe('p1');
  });

  test('list_projects needs no project and shows ids and names only', async () => {
    const { call, calls } = await connect({ projects: 'several' });
    const { texts } = await call('list_projects');
    expect(JSON.parse(texts[0]!)).toEqual({ access: 'write', projects: PROJECTS });
    expect(texts).toHaveLength(1);
    expect(calls[0]!.project).toBeNull();
  });

  test('the instructions say it only then', async () => {
    expect((await connect({ projects: 'several' })).client.getInstructions()).toContain('list_projects');
    expect((await connect({})).client.getInstructions()).not.toContain('list_projects');
    expect((await connect({ access: 'read' })).client.getInstructions()).not.toContain('list_projects');
  });
});

describe('read only', () => {
  test('lists exactly the tools that change nothing', () => {
    expect(names({ access: 'read', remoteUploads: true })).toEqual(READ_TOOLS);
    expect(names({ access: 'read' })).toEqual(READ_TOOLS);
    expect(names({ access: 'read', projects: 'several' })).toEqual([...READ_TOOLS, 'list_projects'].sort());
    expect(names({ access: 'write' })).toEqual(names({}));
  });

  test.each([[undefined], ['several' as const]])(
    'the instructions name no tool that is not listed (projects %s)',
    async (projects) => {
      const { client } = await connect({ access: 'read', remoteUploads: true, projects });
      const instructions = client.getInstructions()!;
      const absent = names({ remoteUploads: true }).filter((name) => !READ_TOOLS.includes(name));
      expect(absent.length).toBeGreaterThan(10);
      expect(absent.filter((name) => instructions.includes(name))).toEqual([]);
    },
  );

  test('a tool that is not listed cannot be called', async () => {
    const { client, calls } = await connect({ access: 'read' });
    await expect(client.callTool({ name: 'delete_source', arguments: { file_id: 'f' } })).rejects.toThrow(
      'Unknown tool',
    );
    expect(calls).toEqual([]);
  });
});

describe('a refused connection', () => {
  const TOOLS: [string, Record<string, unknown>][] = [
    ['ask', { question: 'q' }],
    ['list_brains', {}],
    ['create_brain', { name: 'b' }],
    ['create_upload', { file_name: 'a.pdf', file_size: 5 }],
    ['finish_upload', { upload_id: 'u.u' }],
    ['list_sources', {}],
    ['delete_source', { file_id: 'f' }],
  ];

  test.each(TOOLS)('that was ended says so, whatever the tool: %s', async (name, args) => {
    const ended = jest.fn();
    const { call, calls } = await connect(
      { remoteUploads: true },
      () => refused('connection.revoked', 401),
      ended,
    );
    const first = await call(name, args);
    expect(first).toEqual({ error: true, texts: ['This connection was ended in Graphor. Connect again.'] });
    expect(ended).toHaveBeenCalledTimes(1);
    // It never works again, so nothing more is asked.
    const made = calls.length;
    expect((await call('list_sources')).texts).toEqual(first.texts);
    expect(calls).toHaveLength(made);
    expect(ended).toHaveBeenCalledTimes(1);
  });

  test('calls at the same time say it once', async () => {
    const ended = jest.fn();
    const { call } = await connect({}, () => refused('connection.revoked', 401), ended);
    await Promise.all(['list_sources', 'list_brains', 'list_folders'].map((name) => call(name)));
    expect(ended).toHaveBeenCalledTimes(1);
  });

  test('an unknown connection is an ended one', async () => {
    const ended = jest.fn();
    const { call } = await connect({}, () => refused('connection.unknown', 401), ended);
    expect((await call('ask', { question: 'q' })).texts[0]).toContain('Connect again');
    expect(ended).toHaveBeenCalledTimes(1);
  });

  test.each([
    ['another 401', () => json({ detail: 'Invalid token' }, 401)],
    ['a 401 without a body', () => new Response(null, { status: 401 })],
    ['a 401 that is not JSON', () => new Response('<html>', { status: 401 })],
    ['the code under another status', () => refused('connection.revoked', 403)],
    ['a server error', () => refused('connection.revoked', 503)],
  ])('is not taken for ended after %s', async (_, answer) => {
    const ended = jest.fn();
    const { call, calls } = await connect({}, answer, ended);
    await call('list_sources').catch(() => undefined);
    await call('list_sources').catch(() => undefined);
    expect(ended).not.toHaveBeenCalled();
    expect(calls).toHaveLength(2);
  });

  test('a lost network is not an end', async () => {
    const ended = jest.fn();
    const { call } = await connect(
      {},
      () => {
        throw new TypeError('network');
      },
      ended,
    );
    await call('list_brains').catch(() => undefined);
    expect(ended).not.toHaveBeenCalled();
  });

  test.each([
    ['connection.project_not_granted', 'list_projects'],
    ['connection.project_required', 'list_projects'],
    ['connection.project_gone', 'Connect again'],
    ['connection.read_only', 'can only read'],
  ])('%s says what to do and ends nothing', async (code, text) => {
    const status = code === 'connection.project_required' ? 400 : 403;
    const ended = jest.fn();
    const { call, calls } = await connect({ projects: 'several' }, () => refused(code, status), ended);
    for (const name of ['list_sources', 'list_brains']) {
      const { error, texts } = await call(name, { project_id: 'p9' });
      expect(error).toBe(true);
      expect(texts).toHaveLength(1);
      expect(texts[0]).toContain(text);
    }
    expect(ended).not.toHaveBeenCalled();
    expect(calls).toHaveLength(2);
  });

  test('a refusal of one call does not reach another at the same time', async () => {
    const { call } = await connect({ projects: 'several' }, (path) =>
      path.startsWith('/brains') ? refused('connection.project_not_granted', 403) : json({ sources: [] }),
    );
    const [brains, sources] = await Promise.all([
      call('list_brains', { project_id: 'p9' }),
      call('list_sources', { project_id: 'p1' }),
    ]);
    expect(brains.error).toBe(true);
    expect(sources.error).toBe(false);
  });
});

describe('a server with none of these options', () => {
  test('sends what it is given, and reads nothing into the answers', async () => {
    const { client, call, calls } = await connect({}, () => refused('connection.revoked', 401));
    expect((await client.listTools()).tools.some(({ name }) => name === 'list_projects')).toBe(false);
    for (let i = 0; i < 2; i++) {
      await call('ask', { question: 'q', project_id: 'p1' }).catch(() => undefined);
    }
    expect(calls).toHaveLength(2);
    expect(calls[0]!.project).toBeNull();
  });

  test('uses one client for every call', async () => {
    const made = jest.spyOn(Graphor.prototype, 'withOptions');
    const { call } = await connect({});
    await call('list_sources');
    await call('list_sources');
    expect(made).not.toHaveBeenCalled();
    made.mockRestore();
  });
});
