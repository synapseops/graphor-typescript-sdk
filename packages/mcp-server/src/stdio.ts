import type { Transport } from '@modelcontextprotocol/server';
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { initMcpServer, newMcpServer } from './server';

const makeServer = async () => {
  const server = await newMcpServer();
  await initMcpServer({ server });
  return server;
};

/** Serves the current protocol and the ones before it: the client's first message decides. */
export const launchStdioServer = async (transport?: Transport) => {
  // The first message makes the real one. This one shows a wrong setup, such as a missing key, at the start.
  await makeServer();
  const handle = serveStdio(makeServer, {
    ...(transport ? { transport } : {}),
    onerror: (error) => console.error(error.message),
  });
  console.error('MCP Server running on stdio');
  return handle;
};
