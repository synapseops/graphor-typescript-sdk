import { APIError, Graphor } from 'graphor';
import { McpTool, ToolCallResult, asErrorResult, asTextContentResult } from '../types';
import {
  FINISH_UPLOAD_PATH,
  describeFailure,
  detailOf,
  silentClient,
  uploadLimits,
} from '../upload-sessions';

/** Failures with no reason given by the API to wait, before the call gives up. */
const MAX_FAILURES = 3;

type Outcome =
  | { kind: 'started'; buildId: string }
  | { kind: 'failed'; status: number; detail: string | undefined }
  /** `waiting`: another request is finishing this upload; otherwise the API failed or was busy. */
  | { kind: 'retry'; waiting: boolean; retryAfterMs: number | undefined; reason: string };

const seconds = (value: unknown): number | undefined => {
  const number = value == null || value === '' ? NaN : Number(value);
  return Number.isFinite(number) && number > 0 ? number * 1000 : undefined;
};

function failure(
  status: number,
  detail: string | undefined,
  retryable: boolean,
  retryAfterMs: number | undefined,
): Outcome {
  if (!retryable) return { kind: 'failed', status, detail };
  return {
    kind: 'retry',
    waiting: status === 409,
    retryAfterMs,
    reason: `The API answered ${status}${detail ? `: ${detail}` : ''}`,
  };
}

const retryableStatus = (status: number) =>
  status === 408 || status === 409 || status === 429 || status >= 500;

async function attempt(client: Graphor, uploadId: string, signal: AbortSignal): Promise<Outcome> {
  let text: string;
  try {
    const response = await client
      .post(FINISH_UPLOAD_PATH, { body: { upload_id: uploadId }, maxRetries: 0, signal })
      .asResponse();
    text = await response.text();
  } catch (error) {
    if (error instanceof APIError && error.status !== undefined) {
      const shouldRetry = error.headers?.get('x-should-retry');
      return failure(
        error.status,
        detailOf(error.error),
        shouldRetry != null ? shouldRetry === 'true' : retryableStatus(error.status),
        seconds(error.headers?.get('retry-after')),
      );
    }
    return { kind: 'retry', waiting: false, retryAfterMs: undefined, reason: describeFailure(error) };
  }

  let body: any;
  try {
    body = JSON.parse(text);
  } catch {
    body = undefined;
  }
  if (typeof body?.build_id === 'string' && body.build_id) {
    return { kind: 'started', buildId: body.build_id };
  }
  // A failure after the answer began arrives in the body of a 200, with its real status.
  if (body && typeof body === 'object' && 'status_code' in body) {
    const status = Number(body.status_code) >= 400 ? Number(body.status_code) : 500;
    return failure(status, detailOf(body), Boolean(body.retryable), seconds(body.retry_after));
  }
  return {
    kind: 'retry',
    waiting: false,
    retryAfterMs: undefined,
    reason: 'The API answered without a build_id',
  };
}

const stillStarting = (): ToolCallResult =>
  asTextContentResult({
    status: 'starting',
    next:
      'The API has not confirmed the start yet: it may still be preparing the file. Call finish_upload again with ' +
      'the same upload_id; do not upload again. If this answer comes back eight times, tell the user.',
  });

const notConfirmed = (reason: string): ToolCallResult =>
  asTextContentResult({
    status: 'not_confirmed',
    next:
      `${reason}. The start of the ingestion is not confirmed. Wait a minute, then call finish_upload again with the same ` +
      'upload_id; do not upload again. If this answer comes back three times, tell the user.',
  });

function permanentFailure(status: number, detail: string | undefined): ToolCallResult {
  const answered = `The API answered ${status}${detail ? `: ${detail}` : ''}. `;
  switch (status) {
    case 400:
      return asErrorResult(
        answered +
          'Most likely the upload_id was not copied exactly: copy it again from the create_upload result and call ' +
          'finish_upload again. Only if the message is about the uploaded bytes or a header, call create_upload again.',
      );
    case 401:
      return asErrorResult(
        answered + 'The API key was revoked or is not valid: ask the user to reconnect this MCP server.',
      );
    case 404:
      return asErrorResult(
        answered +
          'This upload belongs to another project than the one this server is connected to, or that project was ' +
          'deleted. Call create_upload again; if that fails too, tell the user.',
      );
    case 409:
      return asErrorResult(
        answered +
          'Nothing is stored for this upload. Run the command from create_upload first, wait until it prints 200, ' +
          'then call finish_upload again. If it already printed 200, the API probably refused the file after an ' +
          'earlier call (damaged, password-protected or impossible to convert) and removed it: upload it once more ' +
          'at most, and if this answer comes back, stop and tell the user.',
      );
    case 410:
      return asErrorResult(answered + 'The upload expired: start again with create_upload.');
    case 422:
      return asErrorResult(
        answered +
          'The file is damaged or password-protected, or cannot be converted. Uploading it again will not help: ' +
          'tell the user.',
      );
    default:
      return asErrorResult(answered + 'The ingestion was not started: tell the user.');
  }
}

const tool: McpTool = {
  metadata: {
    resource: 'sources',
    operation: 'write',
    tags: ['ingest', 'file', 'upload'],
    httpMethod: 'post',
    httpPath: FINISH_UPLOAD_PATH,
  },
  tool: {
    name: 'finish_upload',
    annotations: {
      title: 'Start ingesting an uploaded file',
      readOnlyHint: false,
      destructiveHint: false,
      openWorldHint: false,
    },
    description:
      "Start the ingestion of a file sent with create_upload's command. Safe to repeat with the same upload_id: " +
      'it never ingests twice. Returns a build_id; poll get_build_status. ' +
      'An answer with a status and no build_id means the start is not confirmed yet: do what its `next` says.',
    inputSchema: {
      type: 'object',
      properties: {
        upload_id: {
          type: 'string',
          description: 'The upload_id returned by create_upload, copied exactly.',
        },
      },
      required: ['upload_id'],
    },
  },
  handler: async (client: Graphor, args: Record<string, unknown> = {}) => {
    const uploadId = typeof args['upload_id'] === 'string' ? args['upload_id'].trim() : '';
    if (!uploadId) {
      return asErrorResult('upload_id is required: the one create_upload returned.');
    }

    const silent = silentClient(client);
    const deadline = Date.now() + uploadLimits.callMs;
    // One timer for the whole call, the reading of a slow answer included. The API goes on with the
    // work after this call leaves, and a repeat finds the build it started.
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeUp = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), uploadLimits.callMs);
    });
    try {
      let failures = 0;
      for (;;) {
        const outcome = await Promise.race([attempt(silent, uploadId, controller.signal), timeUp]);
        if (outcome === null) return stillStarting();
        if (outcome.kind === 'started') return asTextContentResult({ build_id: outcome.buildId });
        if (outcome.kind === 'failed') return permanentFailure(outcome.status, outcome.detail);

        if (!outcome.waiting) failures += 1;
        const delay = outcome.retryAfterMs ?? 2000 * 2 ** failures;
        if (failures >= MAX_FAILURES || Date.now() + delay >= deadline) {
          return outcome.waiting ? stillStarting() : notConfirmed(outcome.reason);
        }
        await uploadLimits.sleep(delay);
      }
    } finally {
      clearTimeout(timer);
      controller.abort();
    }
  },
};

export default tool;
