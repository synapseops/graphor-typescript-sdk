import { APIError, BrainNotAppliedError } from 'graphor';
import { ToolCallResult, asErrorResult } from './types';

/** Shared wording for the tools' descriptions. */
export const BRAIN_ID_PROPERTY = {
  type: 'string',
  description: "The Brain's id, from list_brains.",
} as const;

const READ_AGAIN =
  'Read each file again and redo your change on its present text; never repeat the same content over it.';

/** The API's message; for an invalid parameter, where it is and what is wrong, never what was sent. */
function messageOf(detail: unknown): string {
  if (typeof detail === 'string' && detail) return detail;
  if (!Array.isArray(detail)) return 'The request was refused.';
  return detail
    .map((item) => {
      const { loc, msg } = (item ?? {}) as { loc?: unknown; msg?: unknown };
      const where = Array.isArray(loc) ? loc.filter((part) => part !== 'body').join('.') : '';
      return [where, String(msg ?? 'invalid')].filter(Boolean).join(': ');
    })
    .join('; ');
}

/** What an error body may tell the model besides its text: ids, paths and codes of its own request. */
const FACTS = ['conflicts', 'errors', 'reasons', 'folders', 'current_version_id', 'limit'] as const;

const NOT_AVAILABLE =
  'Brains are not available to this project here. Do not try the Brain tools again: ' +
  'use ask, retrieve_chunks and get_elements.';

/** What the model is told of a failure; it never repeats a write on its own. */
export function describeBrainFailure(error: unknown, { writes = false } = {}): string | undefined {
  if (error instanceof BrainNotAppliedError) {
    return (
      'The API answered without the Brain, so the answer is not shown. Ask again without brain_id' +
      (error.conversationId ? ', and without this conversation_id, which recorded the refused answer.' : '.')
    );
  }
  if (!(error instanceof APIError)) return undefined;
  if (error.status === undefined) {
    return writes ?
        'The API could not be reached or its answer was lost. The change may have been made: ' +
          'check with list_brains before you repeat it.'
      : 'The API could not be reached. Try again.';
  }
  const body = (error.error ?? {}) as Record<string, unknown>;
  const code = typeof body['code'] === 'string' ? body['code'] : undefined;
  if (error.status === 404 && (code === undefined || code === 'brain.api_off')) return NOT_AVAILABLE;
  const facts = Object.fromEntries(
    FACTS.filter((name) => body[name] != null).map((name) => [name, body[name]]),
  );
  const conflicts = facts['conflicts'];
  if (Array.isArray(conflicts)) {
    // The present hash would let the model write over a text it has not read.
    facts['conflicts'] = conflicts.map(({ sha256: _present, ...conflict }) => conflict);
  }
  const retryAfter = error.headers?.get('retry-after');
  return [
    `The API answered ${error.status}${code ? ` (${code})` : ''}: ${messageOf(body['detail'])}`,
    ...(Object.keys(facts).length ? [JSON.stringify(facts)] : []),
    ...(Array.isArray(conflicts) && conflicts.length ? [READ_AGAIN] : []),
    ...(retryAfter ? [`Try again after ${retryAfter} seconds.`] : []),
  ].join('\n');
}

/** Runs a call to a Brain and gives a refusal to the model as an error result. */
export async function withBrainErrors(
  call: () => Promise<ToolCallResult>,
  options: { writes?: boolean } = {},
): Promise<ToolCallResult> {
  try {
    return await call();
  } catch (error) {
    const message = describeBrainFailure(error, options);
    if (message === undefined) throw error;
    return asErrorResult(message);
  }
}

/** The names of the required text arguments that are missing, as an error result. */
export function missingText(args: Record<string, unknown>, ...names: string[]): ToolCallResult | undefined {
  const missing = names.filter((name) => typeof args[name] !== 'string' || !(args[name] as string).trim());
  return missing.length ? asErrorResult(`Required: ${missing.join(', ')}.`) : undefined;
}

/** The named arguments that were given. */
export function given(args: Record<string, unknown>, ...names: string[]): Record<string, unknown> {
  return Object.fromEntries(names.filter((name) => args[name] != null).map((name) => [name, args[name]]));
}
