import Graphor from 'graphor';
import { allTools } from '../src/tools';

const tool = (name: string) => {
  const found = allTools.find((t) => t.tool.name === name);
  if (!found) throw new Error(`no tool ${name}`);
  return found;
};

function recordingClient(result: unknown) {
  const calls: unknown[] = [];
  const sources = {
    delete: async (params?: unknown) => {
      calls.push(params);
      return result;
    },
  };
  return { client: { sources } as unknown as Graphor, calls };
}

const deleting = {
  status: 'deleting',
  message: 'Source is being deleted; list the sources to follow it',
  file_id: 'f1',
  file_name: 'a.pdf',
  project_id: 'p',
  project_name: 'P',
};

describe('delete_source', () => {
  test('does not wait for the delete to finish', async () => {
    const { client, calls } = recordingClient(deleting);
    await tool('delete_source').handler(client, { file_id: 'f1' });
    expect(calls).toEqual([{ file_id: 'f1', wait: false }]);
  });

  test('passes file_name when there is no file_id', async () => {
    const { client, calls } = recordingClient(deleting);
    await tool('delete_source').handler(client, { file_name: 'a.pdf' });
    expect(calls).toEqual([{ file_name: 'a.pdf', wait: false }]);
  });

  test('returns a "deleting" answer as it is', async () => {
    const { client } = recordingClient(deleting);
    const result = await tool('delete_source').handler(client, { file_id: 'f1' });
    expect(JSON.parse((result.content[0] as { text: string }).text)).toEqual(deleting);
  });

  test('without an identifier, nothing is sent', async () => {
    const { client, calls } = recordingClient(deleting);
    const result = await tool('delete_source').handler(client, {});
    expect(result.isError).toBe(true);
    expect(calls).toEqual([]);
  });

  test('its description says how to follow a delete still in progress', () => {
    const description = tool('delete_source').tool.description ?? '';
    expect(description).toContain('"deleting"');
    expect(description).toContain('list_sources');
    expect(description).toContain('"Delete failed"');
    expect(description).not.toContain('all associated data');
  });

  test('takes no wait input', () => {
    expect(Object.keys(tool('delete_source').tool.inputSchema.properties ?? {})).toEqual([
      'file_id',
      'file_name',
    ]);
  });
});
