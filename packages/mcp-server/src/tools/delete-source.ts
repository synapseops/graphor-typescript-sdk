import { McpTool, asTextContentResult, asErrorResult } from '../types';
import { Graphor } from 'graphor';

const tool: McpTool = {
  metadata: {
    resource: 'sources',
    operation: 'write',
    tags: ['delete'],
    httpMethod: 'delete',
    httpPath: '/sources/delete',
  },
  tool: {
    name: 'delete_source',
    annotations: {
      title: 'Delete a source',
      readOnlyHint: false,
      destructiveHint: true,
      openWorldHint: false,
    },
    description:
      "Delete a source from the project's knowledge graph. Stored files (the upload, its " +
      'converted copy and cached screenshots) are not removed. The operation is irreversible. ' +
      'Identify the source by file_id (preferred; from list_sources or get_build_status) or by ' +
      'file_name when the ID is not known.\n\n' +
      'The answer does not wait for the delete to finish: status "success" means the source is ' +
      'gone (or was not found); status "deleting" means it is still being deleted in the ' +
      'background. Follow it with list_sources (file_ids: [file_id]): it is listed with status ' +
      '"Deleting" until it is gone. Status "Delete failed" means the delete failed: call ' +
      'delete_source again, and contact support if it fails again.',
    inputSchema: {
      type: 'object',
      properties: {
        file_id: {
          type: 'string',
          description: 'Unique identifier of the source to delete (preferred).',
        },
        file_name: {
          type: 'string',
          description: 'File name of the source to delete. Use when the file_id is not known.',
        },
      },
    },
  },
  handler: async (client: Graphor, args: Record<string, unknown> = {}) => {
    const fileId = args['file_id'] as string | undefined;
    const fileName = args['file_name'] as string | undefined;
    if (!fileId && !fileName) {
      return asErrorResult('Provide file_id (preferred) or file_name.');
    }

    // Do not hold the call open while the server waits for the delete: an MCP
    // client's tool-call timeout may be shorter than that wait.
    const result = await client.sources.delete({
      ...(fileId != null && { file_id: fileId }),
      ...(fileName != null && { file_name: fileName }),
      wait: false,
    });
    return asTextContentResult(result);
  },
};

export default tool;
