import type { McpTool } from '../types';

import askTool from './ask';
import extractTool from './extract';
import retrieveChunksTool from './retrieve-chunks';
import ingestFileTool, { remoteIngestFileTool } from './ingest-file';
import createUploadTool from './create-upload';
import finishUploadTool from './finish-upload';
import ingestUrlTool from './ingest-url';
import ingestGithubTool from './ingest-github';
import ingestYoutubeTool from './ingest-youtube';
import getBuildStatusTool from './get-build-status';
import listSourcesTool from './list-sources';
import deleteSourceTool from './delete-source';
import reprocessTool from './reprocess';
import getElementsTool from './get-elements';
import indexBuildTool from './index-build';
import getPageScreenshotTool from './get-page-screenshot';
import listFoldersTool from './list-folders';
import createFolderTool from './create-folder';
import moveSourcesTool from './move-sources';
import {
  listBrainsTool,
  listBrainFilesTool,
  readBrainFileTool,
  createBrainTool,
  buildBrainTool,
  editBrainTool,
  restoreBrainVersionTool,
  deleteBrainTool,
} from './brains';

export {
  askTool,
  extractTool,
  retrieveChunksTool,
  ingestFileTool,
  remoteIngestFileTool,
  createUploadTool,
  finishUploadTool,
  ingestUrlTool,
  ingestGithubTool,
  ingestYoutubeTool,
  getBuildStatusTool,
  listSourcesTool,
  deleteSourceTool,
  reprocessTool,
  getElementsTool,
  indexBuildTool,
  getPageScreenshotTool,
  listFoldersTool,
  createFolderTool,
  moveSourcesTool,
  listBrainsTool,
  listBrainFilesTool,
  readBrainFileTool,
  createBrainTool,
  buildBrainTool,
  editBrainTool,
  restoreBrainVersionTool,
  deleteBrainTool,
};

export const allTools: McpTool[] = [
  askTool,
  extractTool,
  retrieveChunksTool,
  ingestFileTool,
  ingestUrlTool,
  ingestGithubTool,
  ingestYoutubeTool,
  getBuildStatusTool,
  listSourcesTool,
  deleteSourceTool,
  reprocessTool,
  getElementsTool,
  indexBuildTool,
  getPageScreenshotTool,
  listFoldersTool,
  createFolderTool,
  moveSourcesTool,
  listBrainsTool,
  listBrainFilesTool,
  readBrainFileTool,
  createBrainTool,
  buildBrainTool,
  editBrainTool,
  restoreBrainVersionTool,
  deleteBrainTool,
];

/**
 * The tools of a server that cannot read the user's disk: `ingest_file` takes text only, and the
 * agent uploads other files itself, with a short-lived address.
 */
export const remoteUploadTools: McpTool[] = allTools.flatMap((mcpTool) =>
  mcpTool === ingestFileTool ? [remoteIngestFileTool, createUploadTool, finishUploadTool] : [mcpTool],
);
