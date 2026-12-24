import { McpTool, asTextContentResult } from '../types';
import { Graphor } from 'graphor';
import { FOLDER_DESCRIPTION } from '../folders';

const tool: McpTool = {
  metadata: {
    resource: 'sources',
    operation: 'write',
    tags: ['ingest', 'github'],
    httpMethod: 'post',
    httpPath: '/sources/ingest-github',
  },
  tool: {
    name: 'ingest_github',
    annotations: {
      title: 'Add a GitHub repository',
      readOnlyHint: false,
      destructiveHint: false,
      openWorldHint: true,
    },
    description:
      'Ingest a public GitHub repository as a source into the knowledge graph. ' +
      'Clones the repository, extracts text-based files, partitions, generates embeddings, ' +
      'and persists everything in the knowledge graph.\n\n' +
      'Returns a build_id immediately — use get_build_status to poll until processing completes ' +
      'and obtain the file_id for subsequent calls.\n\n' +
      'Sending a link that is already a source refreshes that source: it keeps its file_id, and its previous ' +
      'version stays in use until the new one is ready. A link that is already a source of another kind is ' +
      'refused with source.link_kind_changed: delete the source and ingest the link again (when delete_source ' +
      'answers status "deleting", wait until list_sources no longer lists it; see delete_source).',
    inputSchema: {
      type: 'object',
      properties: {
        url: {
          type: 'string',
          description: 'The GitHub repository URL to ingest (e.g. https://github.com/owner/repo).',
        },
        folder: {
          type: 'string',
          description:
            'Folder to store the source in. ' +
            FOLDER_DESCRIPTION +
            ' When omitted, a new source goes to the top level, and a link that is already a source keeps that ' +
            'source\'s folder; "" puts it at the top level.',
        },
        enrichment: {
          type: 'string',
          enum: ['full', 'none'],
          description:
            "LLM enrichment level. 'full' (default) annotates pages, sections and the document for better retrieval. " +
            "'none' skips LLM annotation for faster, cheaper parsing.",
        },
        indexing: {
          type: 'string',
          enum: ['full', 'none'],
          description:
            "Retrieval indexing level. 'full' (default) chunks, embeds and indexes the source. " +
            "'none' parses only — the source is NOT searchable (ask, extract and retrieve_chunks return nothing for it) " +
            'until indexed later via index_build. Rejected with 400 on deployments without indexing support.',
        },
      },
      required: ['url'],
    },
  },
  handler: async (client: Graphor, args: Record<string, unknown> = {}) => {
    const params: Graphor.SourceIngestGitHubParams = { url: args['url'] as string };
    if (args['folder'] != null) {
      // Passed as given: "" (the top level) and an omitted folder differ on a refresh.
      params.folder = args['folder'] as string;
    }
    if (args['enrichment'] != null) {
      params.enrichment = args['enrichment'] as string;
    }
    if (args['indexing'] != null) {
      params.indexing = args['indexing'] as string;
    }
    const result = await client.sources.ingestGitHub(params);
    return asTextContentResult(result);
  },
};

export default tool;
