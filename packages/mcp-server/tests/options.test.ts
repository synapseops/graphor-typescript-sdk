import { parseCLIOptions } from '../src/options';

// Mock process.argv
const mockArgv = (args: string[]) => {
  const originalArgv = process.argv;
  process.argv = ['node', 'test.js', ...args];
  return () => {
    process.argv = originalArgv;
  };
};

describe('parseCLIOptions', () => {
  it.each([[[]], [['--transport=stdio']], [['--transport', 'stdio', '--debug']]])('%j is stdio', (args) => {
    const cleanup = mockArgv(args as string[]);
    expect(parseCLIOptions()).toEqual({ transport: 'stdio' });
    cleanup();
  });

  it('says where to go instead of the HTTP mode', () => {
    const cleanup = mockArgv(['--transport=http', '--port=2222']);
    expect(() => parseCLIOptions()).toThrow('https://mcp.graphor.workers.dev/mcp');
    cleanup();
  });

  it('refuses a transport that does not exist', () => {
    const cleanup = mockArgv(['--transport=sse']);
    expect(() => parseCLIOptions()).toThrow('Unknown transport: sse');
    cleanup();
  });
});
