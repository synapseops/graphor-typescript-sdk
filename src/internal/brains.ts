/**
 * A question that names a Brain fails closed.
 *
 * The API echoes the Brain it used as `brain_id`. An answer without it comes
 * from a server that ignored the parameter, so it was not drawn from the Brain;
 * the SDK throws `BrainNotAppliedError` instead of returning it.
 */

import type { Graphor } from '../client';
import { BrainNotAppliedError, GraphorError } from '../core/error';
import { throwStreamedError } from './folders';
import type { APIResponseProps } from './parse';

/** An id without its case, hyphens and wrappers, which the API accepts in any form. */
function canonical(id: string): string {
  return id
    .trim()
    .toLowerCase()
    .replace(/^urn:uuid:/, '')
    .replace(/[{}-]/g, '');
}

/** Throws, without sending anything, when `brain_id` is given but is not an id. */
export function checkBrainID(body: { brain_id?: unknown } | null | undefined): void {
  const brainID = body?.brain_id;
  if (brainID != null && (typeof brainID !== 'string' || !brainID.trim())) {
    throw new GraphorError('`brain_id` must be the id of a Brain, as `brains.list()` returns it.');
  }
}

/**
 * Checks an answer to a question with a Brain: a late failure the server
 * streamed throws its status error; an answer without the same `brain_id` throws
 * `BrainNotAppliedError`.
 */
export function checkBrain<T>(client: Graphor, brainID: string): (data: T, props: APIResponseProps) => T {
  return (data: T, props: APIResponseProps) => {
    throwStreamedError(client, data, props);
    const echo = (data as any)?.brain_id;
    if (typeof echo !== 'string' || canonical(echo) !== canonical(brainID)) {
      const conversationId = (data as any)?.conversation_id;
      throw new BrainNotAppliedError(
        brainID,
        'The API did not use the Brain of `brain_id`: the answer does not carry it. ' +
          'The SDK refused the result, which was not drawn from that Brain.',
        typeof conversationId === 'string' ? { conversationId } : {},
      );
    }
    return data;
  };
}
