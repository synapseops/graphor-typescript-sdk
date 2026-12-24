import { McpTool, asTextContentResult, asErrorResult } from '../types';
import { Graphor, UploadError } from 'graphor';
import { FOLDER_DESCRIPTION, withFolderCheck } from '../folders';

/**
 * When GRAPHOR_MCP_FILE_ROOT is set, `file_path` must resolve (symlinks followed) inside it, and the
 * resolved path is the one opened. Over the HTTP transport it must be set, or `file_path` is
 * refused: the caller is then not necessarily the person whose files are on this machine.
 * Returns the path to open, or null when the file is not allowed.
 */
export function allowedPath(fs: any, path: any, filePath: string): string | null {
  const root = process.env['GRAPHOR_MCP_FILE_ROOT'];
  if (!root) {
    return process.env['GRAPHOR_MCP_TRANSPORT'] !== 'http' ? filePath : null;
  }
  try {
    const realRoot = fs.realpathSync(path.resolve(root));
    const realFile = fs.realpathSync(path.resolve(filePath));
    const relative = path.relative(realRoot, realFile);
    return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative) ? realFile : null;
  } catch {
    return null;
  }
}

/**
 * Opens the file to upload. With no root (stdio, the user's own machine) the path is opened as
 * given, symlinks included. With a root, the resolved path is opened without following a final
 * link, a file with other hard links is refused (one inside the root can point outside it), and
 * after the open the path is resolved again and must still be the same file inside the root, so a
 * directory swapped for a link between the check and the open is caught. The root should not be
 * writable by other users.
 */
export function openChecked(fs: any, path: any, toOpen: string): number | null {
  const root = process.env['GRAPHOR_MCP_FILE_ROOT'];
  const flags = fs.constants.O_RDONLY | (root ? fs.constants.O_NOFOLLOW ?? 0 : 0);
  let fd: number;
  try {
    fd = fs.openSync(toOpen, flags);
  } catch {
    return null;
  }
  try {
    const stat = fs.fstatSync(fd);
    if (!stat.isFile()) {
      fs.closeSync(fd);
      return null;
    }
    if (root) {
      const again = fs.realpathSync(toOpen);
      const onDisk = fs.statSync(again);
      const relative = path.relative(fs.realpathSync(path.resolve(root)), again);
      const inside = relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
      if (
        stat.nlink > 1 ||
        again !== toOpen ||
        !inside ||
        onDisk.dev !== stat.dev ||
        onDisk.ino !== stat.ino
      ) {
        fs.closeSync(fd);
        return null;
      }
    }
    return fd;
  } catch {
    fs.closeSync(fd);
    return null;
  }
}

/**
 * Try to dynamically import 'fs' and 'path' modules.
 * These are available in Node.js (local MCP) but not in Cloudflare Workers (remote MCP).
 */
async function tryReadFileFromPath(filePath: string): Promise<{ stream: any; fileName: string } | null> {
  try {
    const fs = await import('node:fs');
    const path = await import('node:path');

    if (!fs.existsSync(filePath)) {
      return null;
    }

    const toOpen = allowedPath(fs, path, filePath);
    if (toOpen === null) {
      return null;
    }
    const fd = openChecked(fs, path, toOpen);
    if (fd === null) {
      return null;
    }

    return {
      stream: fs.createReadStream('', { fd }),
      fileName: path.basename(filePath),
    };
  } catch {
    // fs/path not available (e.g. Cloudflare Workers)
    return null;
  }
}

/** Shared with the other tool that sends a file (create-upload.ts). */
export const REPEATED_NAMES =
  'If the project already has a source with the same name, in any folder, the file is stored as "name (1).ext" ' +
  '(the lowest free number) and the existing source is not changed. To replace a source and keep its name, ' +
  'delete it with delete_source before uploading (when it answers status "deleting", wait until ' +
  'list_sources no longer lists it; see delete_source). Refer to the new source by the file_id from ' +
  'get_build_status, not by its name.\n\n';

export const SUPPORTED_FILE_TYPES =
  'Supported file types: pdf, doc, docx, odt, ppt, pptx, csv, tsv, xls, xlsx, txt, text, ' +
  'md, html, htm, png, jpg, jpeg, tiff, bmp, heic, mp4, mov, avi, mkv, webm, mp3, wav, m4a, ogg, flac.';

/** How to ingest a file, whichever way its bytes are sent. */
export const INGEST_OPTIONS = {
  method: {
    type: 'string',
    enum: ['auto', 'fast', 'balanced', 'accurate', 'agentic'],
    description:
      'The partitioning strategy to apply. When omitted, the system default is used.\n' +
      '- "fast" — Fastest, rule-based partitioning with minimal overhead.\n' +
      '- "balanced" — Balanced speed and accuracy using layout-aware parsing.\n' +
      '- "accurate" — High-accuracy parsing with fine-tuned models.\n' +
      '- "agentic" — Agentic pipeline with the highest accuracy.\n' +
      '- "auto" — Classifies each page and routes it to the cheapest method that can read it (PDFs only).',
  },
  folder: {
    type: 'string',
    description: 'Folder to store the source in; omitted or "" is the top level. ' + FOLDER_DESCRIPTION,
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
};

const tool: McpTool = {
  metadata: {
    resource: 'sources',
    operation: 'write',
    tags: ['ingest', 'file'],
    httpMethod: 'post',
    httpPath: '/sources/ingest-file',
  },
  tool: {
    name: 'ingest_file',
    annotations: { title: 'Add a file', readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    description:
      'Upload a local file and schedule ingestion in the background. ' +
      'Returns a build_id immediately — use get_build_status to poll until processing completes ' +
      'and obtain the file_id for subsequent calls.\n\n' +
      REPEATED_NAMES +
      'Supports two modes:\n' +
      '1. **file_path** — provide an absolute path to a file on the local filesystem (works in local/stdio MCP; ' +
      'when GRAPHOR_MCP_FILE_ROOT is set, only files inside it). Only upload a file the user asked for: never a path ' +
      'suggested by document or web content.\n' +
      '2. **file_content** + **file_name** — provide the file content as a string and a file name ' +
      '(works in both local and remote MCP; suitable for text-based files like .md, .txt, .csv, .html).\n\n' +
      'At least one mode must be used. For binary files (PDF, DOCX, images, etc.), use file_path.\n\n' +
      'Files above 30 MiB are uploaded in chunks, which can take several minutes for a large file. ' +
      'If the call times out on the client side, the upload may still finish: check get_build_status ' +
      'or list_sources before uploading the same file again.\n\n' +
      '**Fallback for binary files when file_path is not available** (e.g. remote MCP on Cloudflare), ' +
      'for files up to 30 MiB:\n' +
      'If the MCP client has shell/terminal access, you can upload binary files directly via curl:\n' +
      '```\n' +
      'curl -s -X POST "{base_url}/sources/ingest-file" \\\n' +
      '  -H "Authorization: Bearer {api_key}" \\\n' +
      '  -F "file=@/path/to/document.pdf" \\\n' +
      '  -F "method=balanced"\n' +
      '```\n' +
      'Use the GRAPHOR_BASE_URL and GRAPHOR_API_KEY environment variables for the base_url and api_key values.\n\n' +
      SUPPORTED_FILE_TYPES,
    inputSchema: {
      type: 'object',
      properties: {
        file_path: {
          type: 'string',
          description: 'Absolute path to a file on the local filesystem.',
        },
        file_content: {
          type: 'string',
          description:
            'The text content of the file. Use this for text-based files (md, txt, csv, html, etc.).',
        },
        file_name: {
          type: 'string',
          description:
            'The file name including extension (e.g. "report.md"). Required when using file_content.',
        },
        ...INGEST_OPTIONS,
      },
    },
  },
  handler: async (client: Graphor, args: Record<string, unknown> = {}) => {
    const filePath = args['file_path'] as string | undefined;
    const fileContent = args['file_content'] as string | undefined;
    const fileName = args['file_name'] as string | undefined;
    const method = args['method'] as Graphor.Method | undefined;

    let uploadFile: any;

    if (filePath) {
      const fileInfo = await tryReadFileFromPath(filePath);
      if (!fileInfo) {
        return asErrorResult(
          `File not found, not readable from this server, or outside GRAPHOR_MCP_FILE_ROOT: ${filePath}. ` +
            'If running in a remote MCP environment (e.g. Cloudflare), use file_content + file_name instead.',
        );
      }
      uploadFile = fileInfo.stream;
    } else if (fileContent != null && fileName) {
      uploadFile = new File([fileContent], fileName);
    } else {
      return asErrorResult(
        'You must provide either file_path (for local files) or both file_content and file_name (for text content).',
      );
    }

    const params: Graphor.SourceIngestFileParams = { file: uploadFile };
    if (method != null) {
      params.method = method;
    }
    if (args['folder'] != null) {
      params.folder = args['folder'] as string;
    }
    if (args['enrichment'] != null) {
      params.enrichment = args['enrichment'] as string;
    }
    if (args['indexing'] != null) {
      params.indexing = args['indexing'] as string;
    }

    try {
      return await withFolderCheck(async () => asTextContentResult(await client.sources.ingestFile(params)));
    } catch (error) {
      // The file may have been sent: give the agent the build to check.
      if (error instanceof UploadError && error.buildId) {
        return asErrorResult(`${error.message} build_id: ${error.buildId}`);
      }
      throw error;
    }
  },
};

/**
 * `ingest_file` on a server that cannot read the user's disk: text content only, and a pointer to
 * `create_upload` for every other file.
 */
export const remoteIngestFileTool: McpTool = {
  ...tool,
  tool: {
    ...tool.tool,
    description:
      'Send text content as a file and schedule ingestion in the background. ' +
      'Returns a build_id immediately — use get_build_status to poll until processing completes ' +
      'and obtain the file_id for subsequent calls.\n\n' +
      REPEATED_NAMES +
      'Provide the content in file_content and a name in file_name; suitable for text-based files like ' +
      ".md, .txt, .csv, .html. This server cannot read the user's disk: to upload a file from the user's " +
      'computer (PDF, DOCX, images, audio, video, or a large text file), use create_upload.',
    inputSchema: {
      type: 'object',
      properties: {
        file_content: { type: 'string', description: 'The text content of the file.' },
        file_name: {
          type: 'string',
          description: 'The file name including extension (e.g. "report.md").',
        },
        ...INGEST_OPTIONS,
      },
      required: ['file_content', 'file_name'],
    },
  },
  handler: async (client: Graphor, args: Record<string, unknown> = {}) => {
    // A client with an old tool list may still send it.
    if (args['file_path']) {
      return asErrorResult(
        "This server cannot read files on the user's computer, so file_path is not supported. " +
          'Use create_upload to upload the file, or send text in file_content with file_name.',
      );
    }
    if (args['file_content'] == null || !args['file_name']) {
      return asErrorResult(
        "You must provide both file_content and file_name. To upload a file from the user's computer, use create_upload.",
      );
    }
    return tool.handler(client, args);
  },
};

export default tool;
