import { APIError, Graphor } from 'graphor';

export const CREATE_UPLOAD_PATH = '/sources/upload-sessions';
export const FINISH_UPLOAD_PATH = '/sources/upload-sessions/complete';

/** Limits, kept on an object so tests can lower them. */
export const uploadLimits = {
  /** MCP hosts give a call about 60 seconds to start answering. */
  callMs: 50_000,
  sleep: (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
};

/**
 * The client for the upload tools. An upload address and an `upload_id` are credentials, and at
 * debug level the client logs request options and parsed answers, which the server forwards to the
 * MCP client: these calls log nothing, whatever the level.
 */
export function silentClient(client: Graphor): Graphor {
  return client.withOptions({ logLevel: 'off' });
}

/** The API's own message in an error body, when it is plain text. */
export function detailOf(body: unknown): string | undefined {
  const detail = (body as { detail?: unknown } | null | undefined)?.detail;
  return typeof detail === 'string' && detail ? detail : undefined;
}

/** What went wrong in an API call, without quoting a body that is not the API's own message. */
export function describeFailure(error: unknown): string {
  if (error instanceof APIError && error.status !== undefined) {
    const detail = detailOf(error.error);
    return `The API answered ${error.status}${detail ? `: ${detail}` : ''}`;
  }
  return 'The API could not be reached or its answer could not be read';
}
