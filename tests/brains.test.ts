import Graphor, {
  BrainNotAppliedError,
  ConflictError,
  GraphorError,
  InternalServerError,
  NotFoundError,
  RateLimitError,
} from 'graphor';

const BASE_URL = 'https://api.example.test/v1';
const ID = '11111111-1111-4111-8111-111111111111';
const V1 = '22222222-2222-4222-8222-222222222222';
const V2 = '33333333-3333-4333-8333-333333333333';

type Call = { method: string; url: URL; body: any };

function json(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

let calls: Call[];
let reply: () => Response;

function client(opts: Record<string, unknown> = {}): Graphor {
  const fetch = async (input: any, init?: any): Promise<Response> => {
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
    calls.push({ method: init?.method ?? 'GET', url: new URL(String(input)), body });
    return reply();
  };
  return new Graphor({ apiKey: 'test-key', baseURL: BASE_URL, fetch: fetch as any, ...opts });
}

beforeEach(() => {
  calls = [];
  reply = () => json(200, {});
});

const put = { op: 'put' as const, path: 'a.md', content: 'x' };

// Every method, with what it sends.
const METHODS: [string, (c: Graphor) => Promise<unknown>, string, string, unknown][] = [
  ['list', (c) => c.brains.list(), 'GET', '/brains', undefined],
  ['retrieve', (c) => c.brains.retrieve(ID), 'GET', `/brains/${ID}`, undefined],
  ['create', (c) => c.brains.create({ name: 'Main' }), 'POST', '/brains', { name: 'Main' }],
  [
    'update',
    (c) => c.brains.update(ID, { description: null, source_folders: null }),
    'PATCH',
    `/brains/${ID}`,
    { description: null, source_folders: null },
  ],
  ['delete', (c) => c.brains.delete(ID), 'DELETE', `/brains/${ID}`, undefined],
  ['build', (c) => c.brains.build(ID, { mode: 'update' }), 'POST', `/brains/${ID}/build`, { mode: 'update' }],
  ['cancelBuild', (c) => c.brains.cancelBuild(ID), 'POST', `/brains/${ID}/build/cancel`, undefined],
  ['files', (c) => c.brains.files(ID), 'GET', `/brains/${ID}/files`, undefined],
  ['read', (c) => c.brains.read(ID, { path: 'index.md' }), 'GET', `/brains/${ID}/file`, undefined],
  ['versions', (c) => c.brains.versions(ID), 'GET', `/brains/${ID}/versions`, undefined],
  [
    'edit',
    (c) => c.brains.edit(ID, { changes: [put] }),
    'POST',
    `/brains/${ID}/versions`,
    { changes: [put] },
  ],
  [
    'restore',
    (c) => c.brains.restore(V1, { brain_id: ID, expected_version_id: V2 }),
    'POST',
    `/brains/${ID}/versions/${V1}/restore`,
    { expected_version_id: V2 },
  ],
];

describe('brains: what is sent', () => {
  test.each(METHODS)('%s', async (_name, call, method, path, body) => {
    await call(client());
    expect(calls).toHaveLength(1);
    expect(calls[0]!.method.toUpperCase()).toBe(method);
    expect(calls[0]!.url.pathname).toBe(`/v1${path}`);
    expect(calls[0]!.body).toEqual(body);
  });

  test('the queries of files and read', async () => {
    await client().brains.files(ID, { path: 'topics', depth: 1, offset: 200, limit: 10, version_id: V1 });
    await client().brains.read(ID, { path: 'a b/ç&d.md', start_line: 3, start_char: 7, max_chars: 1000 });
    expect(Object.fromEntries(calls[0]!.url.searchParams)).toEqual({
      path: 'topics',
      depth: '1',
      offset: '200',
      limit: '10',
      version_id: V1,
    });
    expect(Object.fromEntries(calls[1]!.url.searchParams)).toEqual({
      path: 'a b/ç&d.md',
      start_line: '3',
      start_char: '7',
      max_chars: '1000',
    });
  });

  test('an id cannot leave its place in the path', async () => {
    await client().brains.retrieve('a/../../sources');
    expect(calls[0]!.url.pathname).toBe('/v1/brains/a%2F..%2F..%2Fsources');
  });

  test('the parts of a file can be asked for with what the last answer says', async () => {
    await client().brains.read(ID, { path: 'a.md', start_line: 2, start_char: null, version_id: V1 });
    expect(Object.fromEntries(calls[0]!.url.searchParams)).toEqual({
      path: 'a.md',
      start_line: '2',
      version_id: V1,
    });
    expect(() => client().brains.read(ID, { path: 'a.md', version_id: '' })).toThrow(GraphorError);
    expect(() => client().brains.files(ID, { version_id: '' })).toThrow(GraphorError);
    expect(calls).toHaveLength(1);
  });

  test('an empty id is refused before anything is sent', () => {
    const c = client();
    expect(() => c.brains.delete('')).toThrow(GraphorError);
    expect(() => c.brains.retrieve('')).toThrow(GraphorError);
    expect(() => c.brains.restore('', { brain_id: ID, expected_version_id: V2 })).toThrow(GraphorError);
    expect(() => c.brains.restore(V1, { brain_id: '', expected_version_id: V2 })).toThrow(GraphorError);
    expect(calls).toHaveLength(0);
  });

  test('delete resolves to nothing', async () => {
    reply = () => json(204, undefined);
    await expect(client().brains.delete(ID)).resolves.toBeNull();
  });
});

describe('brains: retries', () => {
  const reads = new Set(['list', 'retrieve', 'files', 'read', 'versions']);

  test.each(METHODS)('%s', async (name, call) => {
    reply = () => json(503, { detail: 'busy', code: 'service.unavailable' }, { 'retry-after-ms': '1' });
    await expect(call(client({ maxRetries: 2 }))).rejects.toThrow(InternalServerError);
    expect(calls).toHaveLength(reads.has(name) ? 3 : 1);
  });

  test('a write is never retried, whatever the call asks', async () => {
    reply = () => json(503, { detail: 'busy' }, { 'x-should-retry': 'true', 'retry-after-ms': '1' });
    await expect(client().brains.build(ID, { mode: 'update' }, { maxRetries: 5 })).rejects.toThrow();
    expect(calls).toHaveLength(1);
  });
});

test('a refused edit carries its facts', async () => {
  const conflicts = [{ path: 'a.md', reason: 'changed', existing_path: null, sha256: 'f'.repeat(64) }];
  reply = () => json(409, { detail: 'It changed.', code: 'brain.version_conflict', conflicts });
  const error = await client()
    .brains.edit(ID, { changes: [put] })
    .catch((e) => e);
  expect(error).toBeInstanceOf(ConflictError);
  expect(error.error).toMatchObject({ code: 'brain.version_conflict', conflicts });
});

test('an API without Brains answers a NotFoundError', async () => {
  reply = () => json(404, { detail: 'Not Found' });
  await expect(client().brains.list()).rejects.toThrow(NotFoundError);
});

describe('ask with a Brain', () => {
  const question = 'What does the contract say?';
  const answer = { answer: 'Fine.', conversation_id: 'conv-1', brain_id: ID, brain_version_id: V1 };

  test('the id is sent and the answer returned', async () => {
    reply = () => json(200, answer);
    const got = await client().sources.ask({ question, brain_id: ID });
    expect(calls[0]!.body).toEqual({ question, brain_id: ID });
    expect([got.answer, got.brain_id, got.brain_version_id]).toEqual(['Fine.', ID, V1]);
  });

  test.each([
    'ABCDEF11-1111-4111-8111-111111111111',
    'abcdef11111141118111111111111111',
    '{abcdef11-1111-4111-8111-111111111111}',
    'urn:uuid:abcdef11-1111-4111-8111-111111111111',
  ])('%s is the same id', async (id) => {
    reply = () => json(200, { ...answer, brain_id: 'abcdef11-1111-4111-8111-111111111111' });
    await expect(client().sources.ask({ question, brain_id: id })).resolves.toMatchObject({
      answer: 'Fine.',
    });
  });

  test('a late failure throws its own error', async () => {
    const late = (status_code: number, code: string, extra = {}) => ({
      detail: 'No.',
      code,
      status_code,
      retryable: false,
      ...extra,
    });
    reply = () => json(200, late(429, 'brain.turns_busy', { retry_after: 30 }));
    const busy = await client()
      .sources.ask({ question, brain_id: ID })
      .catch((e) => e);
    expect(busy).toBeInstanceOf(RateLimitError);
    expect(busy.headers.get('retry-after')).toBe('30');
    reply = () => json(200, late(503, 'chat.brain_load_failed'));
    await expect(client().sources.ask({ question, brain_id: ID }).withResponse()).rejects.toThrow(
      InternalServerError,
    );
  });

  test.each([{ brain_id: undefined }, { brain_id: null }, { brain_id: V2 }])(
    'an answer that does not say it used the Brain is refused: %j',
    async (echo) => {
      reply = () => json(200, { ...answer, ...echo });
      const error = await client({ maxRetries: 2 })
        .sources.ask({ question, brain_id: ID })
        .catch((e) => e);
      expect(error).toBeInstanceOf(BrainNotAppliedError);
      expect([error.brainId, error.conversationId]).toEqual([ID, 'conv-1']);
      expect(calls).toHaveLength(1);
    },
  );

  test.each(['', '  ', 7, [ID]])('%j is refused before anything is sent', async (brain_id) => {
    await expect(client().sources.ask({ question, brain_id: brain_id as any })).rejects.toThrow(GraphorError);
    expect(calls).toHaveLength(0);
  });

  test('without a Brain nothing is checked and nothing is sent', async () => {
    reply = () => json(200, { answer: 'Plain.' });
    for (const body of [{ question }, { question, brain_id: null }]) {
      await expect(client().sources.ask(body)).resolves.toMatchObject({ answer: 'Plain.' });
    }
    expect(calls[0]!.body).toEqual({ question });
  });
});
