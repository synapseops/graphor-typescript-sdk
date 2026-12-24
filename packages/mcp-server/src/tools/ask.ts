import { HandlerContext, McpTool, asTextContentResult } from '../types';
import { Graphor } from 'graphor';
import { withBrainErrors } from '../brains';
import { FOLDERS_SCOPE_DESCRIPTION, foldersInputError, withFolderCheck } from '../folders';

const tool: McpTool = {
  metadata: {
    resource: 'sources',
    operation: 'write',
    tags: ['qa', 'chat'],
    httpMethod: 'post',
    httpPath: '/sources/ask-sources',
  },
  tool: {
    name: 'ask',
    annotations: {
      title: 'Ask a question',
      readOnlyHint: true,
      destructiveHint: false,
      openWorldHint: false,
    },
    description:
      "Ask a natural-language question grounded on the project's ingested sources. " +
      'Supports conversation memory via conversation_id, scoping to specific files or folders, ' +
      'and optional structured JSON output via output_schema.',
    inputSchema: {
      type: 'object',
      properties: {
        question: {
          type: 'string',
          description: 'The natural-language question to ask about the sources.',
        },
        conversation_id: {
          type: 'string',
          description: 'An existing conversation identifier to maintain context across multiple turns.',
        },
        reset: {
          type: 'boolean',
          description: 'When true, starts a new conversation discarding any previous history.',
        },
        file_ids: {
          type: 'array',
          items: { type: 'string' },
          description: 'Restrict the search scope to specific source file IDs.',
        },
        file_names: {
          type: 'array',
          items: { type: 'string' },
          description:
            'Restrict the search scope to specific source file names. Deprecated: names match exactly; prefer file_ids.',
        },
        folders: {
          type: 'array',
          items: { type: 'string' },
          description: FOLDERS_SCOPE_DESCRIPTION,
        },
        brain_id: {
          type: 'string',
          description:
            "Answer with this Brain (from list_brains), a map of the project's sources. It covers the whole " +
            'project: not together with file_ids, file_names, folders or output_schema.',
        },
        include_citation_markup: {
          type: 'boolean',
          description:
            'When true, the answer keeps the raw citation markup [N](file_id|pX|sY|eZ|fNAME) emitted by the agent ' +
            'instead of stripped [N] markers. Prefer the citations field for stable parsing. No effect when output_schema is set.',
        },
        output_schema: {
          type: 'object',
          description:
            'A JSON Schema for requesting structured output. When provided, the response includes structured_output.',
        },
        thinking_level: {
          type: 'string',
          enum: ['fast', 'balanced', 'accurate', 'max'],
          description:
            "Controls model and thinking budget: 'fast' (premium output speed), 'balanced', 'accurate', or 'max' (most thorough — exhaustive investigation).",
        },
      },
      required: ['question'],
    },
  },
  handler: async (client: Graphor, args: Record<string, unknown> = {}, { signal }: HandlerContext = {}) => {
    const invalid = foldersInputError(args);
    if (invalid) return invalid;
    // A model may fill an optional argument with an empty text.
    const brainId = typeof args['brain_id'] === 'string' ? args['brain_id'].trim() : undefined;
    const params: Graphor.SourceAskParams = {
      question: args['question'] as string,
      ...(args['conversation_id'] != null && { conversation_id: args['conversation_id'] as string }),
      ...(args['reset'] != null && { reset: args['reset'] as boolean }),
      ...(args['file_ids'] != null && { file_ids: args['file_ids'] as string[] }),
      ...(args['file_names'] != null && { file_names: args['file_names'] as string[] }),
      ...(args['folders'] != null && { folders: args['folders'] as string[] }),
      ...(brainId && { brain_id: brainId }),
      ...(args['output_schema'] != null && {
        output_schema: args['output_schema'] as Record<string, unknown>,
      }),
      ...(args['thinking_level'] != null && {
        thinking_level: args['thinking_level'] as 'fast' | 'balanced' | 'accurate' | 'max',
      }),
    };

    if (args['include_citation_markup'] != null) {
      params.include_citation_markup = args['include_citation_markup'] as boolean;
    }
    // The signal stops the answer when the caller gives up: an abandoned one would go on to its end.
    const ask = () =>
      withFolderCheck(async () => asTextContentResult(await client.sources.ask(params, { signal })));
    return brainId ? withBrainErrors(ask) : ask();
  },
};

export default tool;
