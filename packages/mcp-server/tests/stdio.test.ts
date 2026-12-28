import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { launchStdioServer } from '../src/stdio';
import defaultServer from './fixtures/default-server.json';

const saved = { ...process.env };
let errors: jest.SpyInstance;
beforeEach(() => {
  errors = jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  process.env = { ...saved };
  errors.mockRestore();
});

test('without an API key it stops at the start and says so', async () => {
  delete process.env['GRAPHOR_API_KEY'];
  await expect(launchStdioServer(InMemoryTransport.createLinkedPair()[0])).rejects.toThrow('GRAPHOR_API_KEY');
});

test.each([
  ['legacy', '2025-11-25'],
  ['auto', '2026-07-28'],
] as const)('a client in %s mode speaks %s and gets the stored list', async (mode, version) => {
  process.env['GRAPHOR_API_KEY'] = 'test-key';
  const [near, far] = InMemoryTransport.createLinkedPair();
  const server = await launchStdioServer(far);
  const client = new Client({ name: 'test', version: '1' }, { versionNegotiation: { mode } });
  await client.connect(near);
  expect(client.getNegotiatedProtocolVersion()).toBe(version);
  expect((await client.listTools()).tools).toEqual(defaultServer.tools);
  expect(client.getInstructions()).toBe(defaultServer.instructions);
  await client.close();
  await server.close();
});
