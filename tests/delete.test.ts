import Graphor from 'graphor';

const BASE_URL = 'https://api.example.test/v1';

type Call = { method: string; url: URL; body: any };

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

const deleted = {
  status: 'success',
  message: 'Source deleted successfully',
  file_id: 'f1',
  file_name: 'a.pdf',
  project_id: 'p',
  project_name: 'P',
};
const deleting = {
  ...deleted,
  status: 'deleting',
  message: 'Source is being deleted; list the sources to follow it',
};

function fakeApi(status: number, body: unknown) {
  const calls: Call[] = [];
  const fetch = async (input: any, init?: any): Promise<Response> => {
    calls.push({
      method: init?.method ?? 'GET',
      url: new URL(String(input)),
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
    });
    return json(status, body);
  };
  const client = new Graphor({ apiKey: 'test-key', baseURL: BASE_URL, fetch: fetch as any });
  return { client, calls };
}

describe('delete', () => {
  test('wait is not sent unless given', async () => {
    const { client, calls } = fakeApi(200, deleted);
    const result = await client.sources.delete({ file_id: 'f1' });
    expect(calls[0]!.method).toBe('DELETE');
    expect(calls[0]!.url.pathname).toBe('/v1/sources/delete');
    expect(calls[0]!.body).toEqual({ file_id: 'f1' });
    expect(result.status).toBe('success');
  });

  test.each([true, false])('wait: %s is sent', async (wait) => {
    const { client, calls } = fakeApi(200, deleted);
    await client.sources.delete({ file_id: 'f1', wait });
    expect(calls[0]!.body).toEqual({ file_id: 'f1', wait });
  });

  test('a 202 resolves with status "deleting"', async () => {
    const { client } = fakeApi(202, deleting);
    const { data, response } = await client.sources.delete({ file_id: 'f1', wait: false }).withResponse();
    expect(response.status).toBe(202);
    expect(data.status).toBe('deleting');
    expect(data.file_id).toBe('f1');
  });
});
