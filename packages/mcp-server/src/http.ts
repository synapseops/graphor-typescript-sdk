import { McpServer } from '@modelcontextprotocol/sdk/server/mcp';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import express from 'express';
import net from 'node:net';
import morgan from 'morgan';
import morganBody from 'morgan-body';
import { ClientOptions, initMcpServer, newMcpServer } from './server';
import { parseAuthHeaders } from './headers';

const newServer = async ({
  clientOptions,
  req,
  res,
}: {
  clientOptions: ClientOptions;
  req: express.Request;
  res: express.Response;
}): Promise<McpServer | null> => {
  const server = await newMcpServer();

  try {
    // Every HTTP request carries its own key (Authorization or x-graphor-api-key): never fall back
    // to the key in this process's environment.
    const authOptions = parseAuthHeaders(req, false);
    if (!authOptions.apiKey) {
      throw new Error('Missing API key: send it in the Authorization header (Bearer) or x-graphor-api-key.');
    }
    await initMcpServer({
      server: server,
      clientOptions: {
        ...clientOptions,
        ...authOptions,
      },
    });
  } catch (error) {
    res.status(401).json({
      jsonrpc: '2.0',
      error: {
        code: -32000,
        message: `Unauthorized: ${error instanceof Error ? error.message : error}`,
      },
    });
    return null;
  }

  return server;
};

const post =
  (options: { clientOptions: ClientOptions }) => async (req: express.Request, res: express.Response) => {
    const server = await newServer({ ...options, req, res });
    // If we return null, we already set the authorization error.
    if (server === null) return;
    const transport = new StreamableHTTPServerTransport();
    // Each request has a server of its own, so a cancellation sent in another request does not reach
    // it: the connection's end is what stops the work. Closing the server aborts its calls.
    res.on('close', () => void server.close().catch(() => {}));
    await server.connect(transport as any);
    await transport.handleRequest(req, res, req.body);
  };

const get = async (req: express.Request, res: express.Response) => {
  res.status(405).json({
    jsonrpc: '2.0',
    error: {
      code: -32000,
      message: 'Method not supported',
    },
  });
};

const del = async (req: express.Request, res: express.Response) => {
  res.status(405).json({
    jsonrpc: '2.0',
    error: {
      code: -32000,
      message: 'Method not supported',
    },
  });
};

/** The host part of a Host header, origin host or bind address, lowercased and without brackets. */
const hostnameOf = (value: string): string => {
  const trimmed = value.trim();
  // A bare IPv6 address (a bind address such as `::1`) is not valid inside a URL without brackets.
  const candidate = net.isIPv6(trimmed) ? `[${trimmed}]` : trimmed;
  try {
    return new URL(`http://${candidate}`).hostname.toLowerCase().replace(/^\[|\]$/g, '');
  } catch {
    return '';
  }
};

/** localhost, 127.0.0.0/8 and ::1 (RFC 8252 loopback). */
export const isLoopbackHost = (hostname: string): boolean => {
  if (hostname === 'localhost' || hostname === '::1') return true;
  return net.isIPv4(hostname) && hostname.startsWith('127.');
};

export const originGuard =
  ({ bindHost, allowedOrigins }: { bindHost: string; allowedOrigins: string[] }) =>
  (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const reject = () =>
      res.status(403).json({ jsonrpc: '2.0', error: { code: -32000, message: 'Forbidden' } });
    const bindIsLoopback = isLoopbackHost(hostnameOf(bindHost));
    const host = req.headers.host ?? '';
    if (bindIsLoopback && !isLoopbackHost(hostnameOf(host))) return reject();
    const origin = req.headers.origin;
    if (origin !== undefined) {
      let originHost = '';
      try {
        originHost = new URL(origin).hostname.toLowerCase();
      } catch {
        return reject();
      }
      const allowed = isLoopbackHost(originHost) || allowedOrigins.includes(origin.replace(/\/$/, ''));
      if (!allowed) return reject();
      // CORS for the allowed origins only, so a listed browser client can call the server.
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Expose-Headers', 'mcp-session-id');
      if (req.method === 'OPTIONS') {
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE');
        res.setHeader(
          'Access-Control-Allow-Headers',
          'Authorization, Content-Type, x-graphor-api-key, mcp-session-id, mcp-protocol-version, Last-Event-ID',
        );
        res.setHeader('Access-Control-Max-Age', '600');
        return res.status(204).end();
      }
    }
    return next();
  };

export const streamableHTTPApp = ({
  clientOptions = {},
  debug,
  bindHost = '127.0.0.1',
  allowedOrigins = (process.env['GRAPHOR_MCP_ALLOWED_ORIGINS'] ?? '')
    .split(',')
    .map((value) => value.trim().replace(/\/$/, ''))
    .filter(Boolean),
}: {
  clientOptions?: ClientOptions;
  debug: boolean;
  bindHost?: string;
  allowedOrigins?: string[];
}): express.Express => {
  // Over HTTP the caller is not necessarily the person whose files are on this machine, so
  // `ingest_file` reads local files only from GRAPHOR_MCP_FILE_ROOT (see tools/ingest-file.ts).
  process.env['GRAPHOR_MCP_TRANSPORT'] = 'http';
  const app = express();
  app.set('query parser', 'extended');
  app.use(originGuard({ bindHost, allowedOrigins }));
  app.use(express.json());

  if (debug) {
    // Headers are not logged: they carry the caller's API key.
    morganBody(app, {
      logAllReqHeader: false,
      logAllResHeader: false,
      logRequestBody: true,
      logResponseBody: true,
    });
  } else {
    app.use(morgan('combined'));
  }

  app.get('/health', async (req: express.Request, res: express.Response) => {
    res.status(200).send('OK');
  });
  app.get('/', get);
  app.post('/', post({ clientOptions }));
  app.delete('/', del);

  return app;
};

export const launchStreamableHTTPServer = async (params: {
  debug: boolean;
  port: number | string | undefined;
  host?: string | undefined;
  /** A Unix socket path; when set, `port` and `host` are ignored. */
  socket?: string | undefined;
}) => {
  const host = params.host ?? '127.0.0.1';
  if (!params.socket && !isLoopbackHost(hostnameOf(host))) {
    console.error(
      `Warning: serving on ${host}, which is reachable from other machines. Every request must carry ` +
        'its own API key; put the server behind your own authentication and TLS.',
    );
  }
  const app = streamableHTTPApp({ debug: params.debug, bindHost: params.socket ? '127.0.0.1' : host });
  // A numeric string is a port; Node would otherwise treat it as a port on every interface.
  const port =
    typeof params.port === 'string' && /^\d+$/.test(params.port) ? Number(params.port) : params.port;
  const server =
    params.socket ? app.listen(params.socket)
    : typeof port === 'string' ? app.listen(port)
    : app.listen(port ?? 3000, host);
  const address = server.address();

  if (typeof address === 'string') {
    console.error(`MCP Server running on streamable HTTP at ${address}`);
  } else if (address !== null) {
    console.error(`MCP Server running on streamable HTTP on port ${address.port}`);
  } else {
    console.error(`MCP Server running on streamable HTTP on port ${params.port}`);
  }
};
