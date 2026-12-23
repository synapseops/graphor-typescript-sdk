// File generated from our OpenAPI spec by Stainless. See CONTRIBUTING.md for details.

import { APIResource } from '../core/resource';
import { APIPromise } from '../core/api-promise';
import { type Uploadable } from '../core/uploads';
import { RequestOptions } from '../internal/request-options';
import { multipartFormRequestOptions } from '../internal/uploads';
import { ingestFileProps, isSmallBlob, responseProps } from '../internal/large-upload';
import {
  checkFoldersType,
  checkListed,
  checkScoped,
  folderRequest,
  isTopLevelFolder,
  refused,
} from '../internal/folders';
import { checkBrain, checkBrainID } from '../internal/brains';
import { path } from '../internal/utils/path';

export class Sources extends APIResource {
  /**
   * List all sources in the project's knowledge graph.
   *
   * Returns every source node currently stored in the knowledge graph for the
   * authenticated project. Each item includes the file metadata (ID, name, size,
   * type, origin) along with its current processing status and a human-readable
   * status message.
   *
   * **Query parameters:**
   *
   * - **file_ids** (list, optional): If provided, only sources whose file_id is in
   *   this list are returned.
   * - **folder** (str, optional): Only the sources in this folder, a `/`-separated
   *   path, and (with `recursive`, the default) in the folders below it. A value
   *   made only of spaces and `/` (`""`, `"/"`) lists only the sources at the top
   *   level, whatever `recursive` says.
   * - **recursive** (bool, optional, default `true`): With `folder`, `false` lists
   *   only the sources directly in it. Without `folder`, `false` lists only the
   *   sources at the top level.
   *
   * Each source carries its `folder` (`""` at the top level). When `folder` or
   * `recursive` is given and a returned source has no `folder`, the API did not
   * apply the filter, and the call throws `FolderScopeNotAppliedError` instead of
   * returning what may be every source of the project. The check runs on `await`
   * and `.withResponse()`; `.asResponse()` returns the raw response unchecked.
   *
   * **Status messages returned per source:**
   *
   * - `"completed"` → _"Source processed successfully"_
   * - `"processing"` → _"Source is being processed"_
   * - `"failed"` → _"Source processing failed"_
   *
   * **Returns** a JSON array of `PublicSourceResponse` objects.
   *
   * **Error responses:**
   *
   * - `500` — Unexpected internal error while retrieving sources.
   *
   * @example
   * ```ts
   * const publicSources = await client.sources.list();
   * const inContracts = await client.sources.list({ folder: 'Contracts' });
   * const topLevel = await client.sources.list({ folder: '' });
   * ```
   */
  list(
    query: SourceListParams | null | undefined = {},
    options?: RequestOptions,
  ): APIPromise<SourceListResponse> {
    const { folder, recursive, ...rest } = query ?? {};
    const params: Record<string, unknown> = { ...rest };
    const filtered = folder != null || recursive != null;
    if (folder != null && isTopLevelFolder(String(folder))) {
      // The top level is sent as `recursive=false` with no folder.
      params['recursive'] = false;
    } else {
      if (folder != null) params['folder'] = folder;
      if (recursive != null) params['recursive'] = recursive;
    }
    const request = this._client.get<SourceListResponse>('/sources', { query: params, ...options });
    if (!filtered) return request;
    return request._thenUnwrap(checkListed<SourceListResponse>(folder != null ? 'folder' : 'recursive'));
  }

  /**
   * List every folder of the project: folders created empty, folders that hold
   * sources and folders uploads are on their way to, each with the folders above
   * it, sorted.
   *
   * A folder is a `/`-separated path, such as `Contracts/2026`; the top level is
   * not listed. At most 10,000 folders are returned; `truncated` is `true` when
   * the project has more.
   *
   * Throws `FolderScopeNotAppliedError` when the API does not offer folders.
   *
   * @example
   * ```ts
   * const { folders, truncated } = await client.sources.listFolders();
   * ```
   */
  listFolders(options?: RequestOptions): APIPromise<SourceListFoldersResponse> {
    const request = this._client.get<SourceListFoldersResponse>('/sources/folders', options);
    return folderRequest(this._client, request, 'get', '/sources/folders', options);
  }

  /**
   * Create a folder that stays listed while it is empty, with the folders above
   * it. A folder also comes into being when a source is uploaded or moved into it,
   * so this call is only needed for an empty folder.
   *
   * Safe to repeat: `created` is `false` when the folder already existed.
   *
   * **Errors:** `422` (an invalid path, or the top level), `409`
   * `folder.too_many` (the project has too many folders), `503` (temporarily
   * unavailable). Throws `FolderScopeNotAppliedError` when the API does not offer
   * folders.
   *
   * @example
   * ```ts
   * const { folder, created } = await client.sources.createFolder({
   *   folder: 'Contracts/2026',
   * });
   * ```
   */
  createFolder(
    body: SourceCreateFolderParams,
    options?: RequestOptions,
  ): APIPromise<SourceCreateFolderResponse> {
    const request = this._client.post<SourceCreateFolderResponse>('/sources/create-folder', {
      body,
      ...options,
    });
    return folderRequest(this._client, request, 'post', '/sources/create-folder', options);
  }

  /**
   * Rename a folder, or move it under another folder, with everything in it.
   *
   * Not safe to repeat blindly: after a `503`, a timeout or a lost answer the
   * change may have been saved, and a repeat would answer `404`
   * `folder.not_found`. So this method never retries on its own, whatever
   * `maxRetries` the client or the call sets; read `listFolders()` before
   * repeating it. Only a `NotFoundError` whose body has `code: "folder.not_found"`
   * may mean an earlier call worked.
   *
   * **Errors:** `422` (an invalid path, or the top level), `404`
   * `folder.not_found`, `400` `folder.into_itself` or `folder.path_too_long`,
   * `409` `folder.exists` (the new path is a folder; pass `merge: true` to merge
   * into it), `503` (temporarily unavailable; the change may have been saved).
   * Throws `FolderScopeNotAppliedError` when the API does not offer folders.
   *
   * @example
   * ```ts
   * const { moved } = await client.sources.renameFolder({
   *   folder: 'Contracts',
   *   new_folder: 'Legal/Contracts',
   * });
   * ```
   */
  renameFolder(
    body: SourceRenameFolderParams,
    options?: RequestOptions,
  ): APIPromise<SourceRenameFolderResponse> {
    const request = this._client.post<SourceRenameFolderResponse>('/sources/rename-folder', {
      body,
      ...options,
      maxRetries: 0,
    });
    return folderRequest(this._client, request, 'post', '/sources/rename-folder', options);
  }

  /**
   * Remove a folder and move its sources and subfolders into the folder above it
   * (the top level for a top-level folder).
   *
   * Not safe to repeat blindly, so this method never retries on its own, whatever
   * `maxRetries` the client or the call sets; read `listFolders()` before
   * repeating it. Only a `NotFoundError` whose body has `code: "folder.not_found"`
   * may mean an earlier call worked.
   *
   * **Errors:** `422` (an invalid path, or the top level), `404`
   * `folder.not_found`, `409` `folder.exists` (a subfolder would land on a folder
   * of the same name; pass `merge: true` to merge them), `503` (temporarily
   * unavailable; the change may have been saved). Throws
   * `FolderScopeNotAppliedError` when the API does not offer folders.
   *
   * @example
   * ```ts
   * const { parent, moved } = await client.sources.removeFolder({
   *   folder: 'Contracts/Drafts',
   * });
   * ```
   */
  removeFolder(
    body: SourceRemoveFolderParams,
    options?: RequestOptions,
  ): APIPromise<SourceRemoveFolderResponse> {
    const request = this._client.post<SourceRemoveFolderResponse>('/sources/remove-folder', {
      body,
      ...options,
      maxRetries: 0,
    });
    return folderRequest(this._client, request, 'post', '/sources/remove-folder', options);
  }

  /**
   * Delete an empty folder and the empty folders below it. Move or delete its
   * sources first.
   *
   * Not safe to repeat blindly, so this method never retries on its own, whatever
   * `maxRetries` the client or the call sets; read `listFolders()` before
   * repeating it. Only a `NotFoundError` whose body has `code: "folder.not_found"`
   * may mean an earlier call worked.
   *
   * **Errors:** `422` (an invalid path, or the top level), `404`
   * `folder.not_found`, `409` `folder.not_empty` (it holds a source, including one
   * still being deleted or whose delete failed) or `folder.uploads_pending`
   * (uploads into it are not stored yet), `503`
   * (temporarily unavailable; the change may have been saved). Throws
   * `FolderScopeNotAppliedError` when the API does not offer folders.
   *
   * @example
   * ```ts
   * const { deleted } = await client.sources.deleteFolder({ folder: 'Old' });
   * ```
   */
  deleteFolder(
    body: SourceDeleteFolderParams,
    options?: RequestOptions,
  ): APIPromise<SourceDeleteFolderResponse> {
    const request = this._client.post<SourceDeleteFolderResponse>('/sources/delete-folder', {
      body,
      ...options,
      maxRetries: 0,
    });
    return folderRequest(this._client, request, 'post', '/sources/delete-folder', options);
  }

  /**
   * Move up to 1,000 sources to a folder; `""` or `"/"` is the top level. A
   * folder that does not exist is created. Ids that match no source of the
   * project come back in `not_found`.
   *
   * Safe to repeat.
   *
   * **Errors:** `422` (an invalid path, or more than 1,000 ids), `409`
   * `folder.too_many` (the project has too many folders), `503` (temporarily
   * unavailable). Throws `FolderScopeNotAppliedError` when the API does not offer
   * folders.
   *
   * @example
   * ```ts
   * const { moved, not_found } = await client.sources.move({
   *   file_ids: ['a1b2c3d4-e5f6-7890-abcd-ef1234567890'],
   *   folder: 'Contracts/2026',
   * });
   * ```
   */
  move(body: SourceMoveParams, options?: RequestOptions): APIPromise<SourceMoveResponse> {
    const request = this._client.post<SourceMoveResponse>('/sources/move-sources', { body, ...options });
    return folderRequest(this._client, request, 'post', '/sources/move-sources', options);
  }

  /**
   * Delete a source from the project's knowledge graph.
   *
   * Removes the source node, its partitions/chunks and embeddings from the
   * knowledge graph. Stored files (the upload, its converted copy and cached
   * screenshots) are not removed. The operation is irreversible.
   *
   * **Parameters (JSON body):**
   *
   * - **file_id** (str, optional — preferred): The unique identifier of the source
   *   to delete.
   * - **file_name** (str, optional — deprecated): The display name of the source.
   *   Use `file_id` instead when possible. At least one of `file_id` or `file_name`
   *   must be provided.
   * - **wait** (bool, optional, default `true`): Wait up to about two minutes for
   *   the source to be gone. When the delete has not finished by then, or with
   *   `false`, the answer may be `202` with `status: "deleting"`.
   *
   * **Returns** a `SourceDeleteResponse` with the deletion status, file ID, file
   * name, project ID, and project name. `200` with `status: "success"` when the
   * source is gone (or was not found: `message` says so); `202` with
   * `status: "deleting"` when it is still being deleted (check `status`, not only
   * the HTTP code). A `202` comes when the wait ended first, when `wait` is `false`,
   * or at once when the delete is queued behind others. The delete then goes on in
   * the background: list the sources to follow it.
   *
   * **Error responses:**
   *
   * - `400` — Invalid input (e.g. neither identifier provided).
   * - `403` — Permission denied.
   * - `404` — Source not found.
   * - `409` `source.shared_build` — The source shares a version with another source
   *   and can't be deleted yet; it is not retried. Contact support.
   * - `500` with a code such as `source.delete_failed` — The delete ran and failed;
   *   it is not retried. Delete it again; if it fails again, contact support.
   * - `500` — Unexpected internal error.
   *
   * @example
   * ```ts
   * const source = await client.sources.delete({
   *   file_id: 'a1b2c3d4-e5f6-7890-abcd-ef1234567890',
   * });
   * if (source.status === 'deleting') {
   *   // still being deleted in the background: list the sources to follow it
   * }
   * ```
   */
  delete(body: SourceDeleteParams, options?: RequestOptions): APIPromise<SourceDeleteResponse> {
    return this._client.delete('/sources/delete', { body, ...options });
  }

  /**
   * Ask a natural-language question grounded on the project's ingested sources.
   *
   * This is the primary Q&A endpoint. It sends the question through native RAG
   * retrieval, which retrieves relevant chunks from the knowledge graph, grounds the
   * answer in the source documents, and returns a natural-language response.
   * Optionally, you can request a structured JSON output by supplying an
   * `output_schema`.
   *
   * Conversation memory is supported: pass a `conversation_id` to continue an
   * existing conversation, or set `reset` to `true` to start fresh.
   *
   * **Parameters (JSON body):**
   *
   * - **question** (str, required): The question to ask about the sources.
   * - **conversation_id** (str, optional): An existing conversation identifier to
   *   maintain context across multiple turns.
   * - **reset** (bool, optional, default `false`): When `true`, starts a new
   *   conversation discarding any previous history.
   * - **file_ids** (list[str], optional — preferred): Restrict the search scope to
   *   specific source file IDs.
   * - **file_names** (list[str], optional — deprecated): Restrict the search scope
   *   to specific source file names. Use `file_ids` when possible.
   * - **folders** (list[str], optional): Restrict the scope to every source at or
   *   below each folder, read when the request arrives, together with any
   *   `file_ids`. An empty list is no folder scope: when you build the list in
   *   code, check it is not empty. A folder that holds no source refuses the call
   *   (`400` `chat.folder_scope_empty`); the top level, an invalid path, or
   *   `folders` together with `file_names` answers `422`. A value that is not an
   *   array is refused with `GraphorError` before anything is sent.
   * - **brain_id** (str, optional): Answer with this Brain, a map of the project's
   *   sources (`brains.list()`). It covers the whole project, so it can't be sent
   *   with `file_ids`, `file_names`, `folders` or `output_schema` (`422`).
   * - **output_schema** (dict, optional): A JSON Schema for requesting structured
   *   output. When provided, the response includes a `structured_output` field
   *   validated against this schema and the `raw_json` produced by the model.
   * - **thinking_level** (str, optional, default `"accurate"`): Controls the
   *   model/thinking budget — one of `"fast"`, `"balanced"`, or `"accurate"`.
   *
   * **Returns** a `PublicAskSourcesResponse` containing:
   *
   * - `answer` — the natural-language answer (or a status message when
   *   `output_schema` is provided).
   * - `structured_output` — the validated structured object (when `output_schema` is
   *   provided).
   * - `raw_json` — the raw JSON text before validation (when `output_schema` is
   *   provided).
   * - `conversation_id` — the conversation identifier for follow-up questions.
   * - `folders` — the folders the scope was resolved from (`null` without
   *   `folders`).
   *
   * When `folders` is not empty and the answer carries no `folders`, the API did
   * not apply the scope: the call throws `FolderScopeNotAppliedError` instead of
   * returning an answer that may draw on every source. The turn was still recorded
   * in its conversation, so repeat the question with `reset: true` or without a
   * `conversation_id`. A failure after the answer has started streaming throws its
   * status error. The checks run on `await` and `.withResponse()`;
   * `.asResponse()` returns the raw response unchecked.
   *
   * With `brain_id`, the answer carries `brain_id` and `brain_version_id`. The same
   * checks run: an answer without that `brain_id` throws `BrainNotAppliedError`.
   *
   * **Error responses:**
   *
   * - `400` — `chat.folder_scope_empty`: a folder in `folders` holds no source.
   * - `409` — `chat.brain_unavailable`: the Brain is not in this project, was never
   *   built, or can't answer for this organization.
   * - `422` — Invalid input.
   * - `429` — `brain.turns_busy`: too many Brain answers at once; try again later.
   *   `brain.daily_limit`: the organization reached its daily Brain limit.
   * - `503` — Temporarily unavailable, or `chat.brain_load_failed`. A repeated
   *   question without a `conversation_id` starts another conversation.
   * - `500` — Unexpected internal error while asking sources.
   *
   * @example
   * ```ts
   * const response = await client.sources.ask({
   *   question: "What was the company's revenue in 2025?",
   * });
   * ```
   */
  ask(body: SourceAskParams, options?: RequestOptions): APIPromise<SourceAskResponse> {
    try {
      checkFoldersType(body);
      checkBrainID(body);
    } catch (error) {
      return refused(this._client, error);
    }
    let request = this._client.post<SourceAskResponse>('/sources/ask-sources', { body, ...options });
    if (hasFolders(body)) request = request._thenUnwrap(checkScoped<SourceAskResponse>(this._client));
    if (body.brain_id != null) {
      request = request._thenUnwrap(checkBrain<SourceAskResponse>(this._client, body.brain_id));
    }
    return request;
  }

  /**
   * Run a one-off structured data extraction against one or more sources.
   *
   * This endpoint uses native RAG retrieval to read the specified sources, apply the
   * user-provided instruction, and return structured JSON output conforming to the
   * supplied `output_schema`. Internally it builds a grounded prompt, queries the
   * model, and validates/corrects the raw JSON against the schema.
   *
   * **Parameters (JSON body):**
   *
   * - **file_ids** (list[str], optional — preferred): List of source file IDs to
   *   extract from.
   * - **file_names** (list[str], optional — deprecated): List of source file names
   *   to extract from. Use `file_ids` when possible.
   * - **folders** (list[str], optional): Restrict the scope to every source at or
   *   below each folder, read when the request arrives, together with any
   *   `file_ids`. An empty list is no folder scope: when you build the list in
   *   code, check it is not empty. A folder that holds no source refuses the call
   *   (`400` `chat.folder_scope_empty`); the top level, an invalid path, or
   *   `folders` together with `file_names` answers `422`. A value that is not an
   *   array is refused with `GraphorError` before anything is sent.
   *
   *   At least one of `file_ids`, `file_names` or `folders` must be provided and
   *   non-empty.
   * - **user_instruction** (str, required): A natural-language instruction that
   *   guides what information to extract from the documents.
   * - **output_schema** (dict, required): A JSON Schema object describing the
   *   desired structured output shape. The model will produce data conforming to
   *   this schema.
   * - **thinking_level** (str, optional, default `"accurate"`): Controls the
   *   model/thinking budget — one of `"fast"`, `"balanced"`, or `"accurate"`.
   *
   * **Returns** a `PublicRunExtractionResultResponse` containing:
   *
   * - `structured_output` — the validated structured object.
   * - `raw_json` — the raw JSON text produced by the model before validation.
   * - `folders` — the folders the scope was resolved from (`null` without
   *   `folders`).
   *
   * When `folders` is not empty and the answer carries no `folders`, the API did
   * not apply the scope, and the call throws `FolderScopeNotAppliedError`. A
   * failure after the answer has started streaming throws its status error. The
   * checks run on `await` and `.withResponse()`; `.asResponse()` returns the raw
   * response unchecked.
   *
   * **Error responses:**
   *
   * - `400` — `chat.folder_scope_empty`: a folder in `folders` holds no source.
   * - `422` — Invalid input.
   * - `503` — Temporarily unavailable.
   * - `500` — Unexpected internal error during extraction.
   *
   * @example
   * ```ts
   * const response = await client.sources.extract({
   *   output_schema: { properties: 'bar', type: 'bar' },
   *   user_instruction:
   *     'Extract all invoice line items including product name, quantity, unit price, and total.',
   * });
   * ```
   */
  extract(body: SourceExtractParams, options?: RequestOptions): APIPromise<SourceExtractResponse> {
    try {
      checkFoldersType(body);
    } catch (error) {
      return refused(this._client, error);
    }
    const request = this._client.post<SourceExtractResponse>('/sources/run-extraction', { body, ...options });
    return hasFolders(body) ? request._thenUnwrap(checkScoped<SourceExtractResponse>(this._client)) : request;
  }

  /**
   * Return the status and optional parsed elements for an async build identified by
   * `build_id`.
   *
   * Use this method to poll the result of an async ingestion or re-process
   * request. The `build_id` is returned by:
   *
   * - `ingestFile` (file upload, including large files)
   * - `ingestURL` (URL ingestion)
   * - `ingestGitHub` (GitHub ingestion)
   * - `ingestYoutube` (YouTube ingestion)
   * - `reprocess` (re-process)
   *
   * **Path parameter:**
   *
   * - **build_id** (str, required): The build identifier returned when the job was
   *   scheduled.
   *
   * **Query parameters:**
   *
   * - **suppress_elements** (bool, default `false`): When `true`, elements are
   *   omitted from the response. When `false` (default), the response includes the
   *   parsed elements (chunks/partitions) for the build if it completed
   *   successfully, with the same fields as `getElements`. If `page` and
   *   `page_size` are not passed, all elements are returned.
   * - **suppress_img_base64** (bool, default `false`): When `true`, `img_base64` is
   *   omitted from each element (useful to reduce payload size when images are not
   *   needed).
   * - **page** (int, optional): 1-based page number. Only used when
   *   `suppress_elements=false` and pagination is used (pass either `page` or
   *   `page_size` to enable pagination).
   * - **page_size** (int, optional): Number of elements per page (max 100). Only
   *   used when `suppress_elements=false` and pagination is used.
   *
   * **Response fields:**
   *
   * - **build_id**: The requested build identifier.
   * - **status**: The build's status when it has been recorded (e.g. Completed,
   *   Completed with errors, Processing, Processing failed). `not_found` until the
   *   build is recorded (build just scheduled, or invalid id).
   * - **success**: `true` when the build completed (status is "Completed" or
   *   "Completed with errors").
   * - **file_id**, **file_name**: Source identifiers; present when the build has
   *   been persisted (history exists).
   * - **error**: Error message when the build failed.
   * - **error_code**: A machine-readable code for the failure, when there is one.
   *   Match on it rather than on the text of `error`.
   * - **method**, **total_partitions**, **total_pages**: Build metadata when history
   *   exists.
   * - **created_at**, **updated_at**: ISO8601 timestamps when history exists.
   * - **document_annotation**: Document-level summary/annotation from the build
   *   history when available.
   * - **message**: Human-readable message (e.g. when status is `not_found`).
   * - **elements**: The parsed elements when `suppress_elements=false` and the
   *   build completed successfully.
   * - **total_elements**, **page**, **page_size**, **total_pages_elements**:
   *   Pagination metadata for `elements` when `suppress_elements=false`.
   *
   * A URL, GitHub or YouTube build can fail while its link is processed, with
   * `status` `Processing failed` and one of these `error_code` values:
   *
   * - `ingestion.invalid_link` — The link can't be fetched; `error` reads "This
   *   link can't be fetched. Check that it is a full, public web address, then
   *   delete the source and add it again." Re-processing fails the same way, so
   *   delete the source and ingest it again with a full, public link.
   * - `ingestion.provider_unavailable` — The page could not be fetched in time,
   *   for example when many web pages are added at once. Re-process the source in
   *   a few minutes.
   * - `ingestion.method_unavailable` — The selected partition method can't read
   *   this source. Re-process it with another method.
   * - `source.link_kind_changed` — The same new link was sent to two of
   *   `ingestURL`, `ingestGitHub` and `ingestYoutube` at the same time, and the
   *   other one created the source as its own kind. Use that source, or delete it
   *   and add the link again.
   *
   * A link sent again keeps its source's `file_id`, so several builds can report
   * the same `file_id`. The one requested last becomes the source's active
   * version; an earlier build that finishes after it ends `Completed` with
   * `searchable` `false`.
   *
   * See the error codes in the API docs:
   * https://docs.graphorlm.com/api-reference/sources/upload#get-build-status
   *
   * **Error responses:**
   *
   * - `500` — Unexpected internal error.
   *
   * @example
   * ```ts
   * const response = await client.sources.getBuildStatus(
   *   'build_id',
   * );
   * ```
   */
  getBuildStatus(
    buildID: string,
    query: SourceGetBuildStatusParams | null | undefined = {},
    options?: RequestOptions,
  ): APIPromise<SourceGetBuildStatusResponse> {
    return this._client.get(path`/sources/builds/${buildID}`, { query, ...options });
  }

  /**
   * Retrieve the parsed elements (chunks/partitions) of a source in the same format
   * as get_build_status.
   *
   * Returns elements with explicit fields: element_id, element_type, text, markdown,
   * html, img_base64 (optional), position, page_number, bounding_box, page_layout,
   * etc.
   *
   * **Query parameters:**
   *
   * - **file_id** (str, required): Unique identifier of the source.
   * - **page** (int, optional): 1-based page number. Use with page_size to enable
   *   pagination.
   * - **page_size** (int, optional): Number of elements per page (max 100).
   * - **suppress_img_base64** (bool, default false): When true, img_base64 is
   *   omitted from each element.
   * - **type** (str, optional): Filter by element type (e.g. NarrativeText, Title,
   *   Table).
   * - **page_numbers** (list, optional): Restrict to specific page numbers (repeat
   *   param for multiple).
   * - **element_ids** (list, optional): Restrict to specific partition element_ids
   *   (repeat param for multiple).
   * - **elementsToRemove** (list, optional): Element types to exclude (repeat param
   *   for multiple).
   *
   * **Returns** Paginated response with items as BuildStatusElement list (same shape
   * as GET /builds/{build_id} elements).
   *
   * @example
   * ```ts
   * const response = await client.sources.getElements({
   *   file_id: 'file_id',
   * });
   * ```
   */
  getElements(
    query: SourceGetElementsParams,
    options?: RequestOptions,
  ): APIPromise<SourceGetElementsResponse> {
    return this._client.get('/sources/get-elements', { query, ...options });
  }

  /**
   * Render a single page of a source file as a base64-encoded PNG screenshot.
   *
   * Use this endpoint to lazily fetch the visual preview of a citation returned by
   * `/ask-sources` without paying the payload cost of inlining base64 in the answer.
   * Supports PDFs, image files (`page_number` must be 1), and Office documents
   * (doc/docx/ppt/pptx/odt — rendered from the converted PDF).
   *
   * **Path parameters:**
   *
   * - **file_id** (str): UUID of the source file.
   * - **page_number** (int): 1-based page number.
   *
   * **Query parameters:**
   *
   * - **max_width** (int, optional, default `900`): Pixel width cap. Clamped to the
   *   300-1600 range.
   *
   * **Returns** a `PublicPageScreenshotResponse` containing:
   *
   * - `file_id`, `file_name`, `page_number` — identifying metadata.
   * - `mime_type` — always `"image/png"`.
   * - `width`, `height` — rendered image dimensions in pixels.
   * - `image_base64` — the base64-encoded PNG bytes.
   *
   * **Error responses:**
   *
   * - `404` — File not found, unsupported file type, or invalid page number.
   * - `500` — Unexpected internal error while rendering.
   *
   * @example
   * ```ts
   * const response = await client.sources.getPageScreenshot(0, {
   *   file_id: 'file_id',
   * });
   * ```
   */
  getPageScreenshot(
    pageNumber: number,
    params: SourceGetPageScreenshotParams,
    options?: RequestOptions,
  ): APIPromise<SourceGetPageScreenshotResponse> {
    const { file_id, ...query } = params;
    return this._client.get(path`/sources/${file_id}/pages/${pageNumber}/screenshot`, { query, ...options });
  }

  /**
   * Build the retrieval index for an existing build from its already-parsed
   * partitions — the way out of `indexing=none` without paying for a re-parse.
   *
   * Chunks, embeds and indexes the build's persisted partitions, makes it the file's
   * active build, and flips the persisted `indexing` level to `full`. After it
   * returns, `ask-sources`, `run-extraction` and `prebuilt-rag` see the source, and
   * build status reports `searchable: true`.
   *
   * **Parameters (JSON body):**
   *
   * - **file_id** (str, required): Unique identifier of the source file.
   * - **build_id** (str, optional): Build to index. Omitted → the file's active
   *   build. A non-active build becomes active (only the active build can serve
   *   retrieval).
   *
   * Synchronous: the response arrives when indexing finishes. For large documents
   * the connection is kept alive with whitespace heartbeats — JSON parsers ignore
   * them, no client change needed. A failure after the heartbeats started arrives
   * in the response body, with its `detail` and `code`, instead of as an error.
   *
   * The chosen build becomes the source's latest version. When a newer version of
   * the source is activated while this one is indexed, the answer is `409`
   * `source.activation_superseded` (not retried) and this build is not activated.
   *
   * **Returns** `PublicIndexBuildResponse` with `chunks_indexed`.
   *
   * @example
   * ```ts
   * const response = await client.sources.indexBuild({
   *   file_id: 'file_id',
   * });
   * ```
   */
  indexBuild(body: SourceIndexBuildParams, options?: RequestOptions): APIPromise<SourceIndexBuildResponse> {
    return this._client.post('/sources/index', { body, ...options });
  }

  /**
   * Upload a local file and schedule ingestion in the background.
   *
   * Validates the file's size and extension, stores it, then schedules the full
   * data-ingestion pipeline in the background. Returns with a `build_id` to poll
   * for status. Files above the direct upload limit (30 MiB) are sent in chunks
   * that resume after a network error, which can take a while for a large file;
   * `timeout` then applies to each request, not to the whole upload.
   *
   * **Parameters:**
   *
   * - **file** (`multipart/form-data`): The file to upload. Must include
   *   `Content-Length` and have a supported extension (pdf, doc, docx, csv, txt, md,
   *   etc.).
   * - **method** (`form`, optional): Partitioning strategy. One of: `fast`,
   *   `balanced`, `accurate`, `vlm`, `agentic`, `auto`. Default when omitted.
   * - **enrichment** (`form`, optional): `full` (default) or `none`. `none` skips
   *   LLM page/section/document annotation for faster, cheaper parsing.
   * - **indexing** (`form`, optional): `full` (default) or `none`. `none` skips
   *   chunking/embedding/indexing — the source is parsed but not searchable via
   *   ask/extract/retrieve. Check `GET /v2/sources/config` for availability.
   * - **folder** (`form`, optional): The folder to store the source in, a
   *   `/`-separated path such as `Contracts/2026`; `""`, `"/"` or omitted is the
   *   top level. A folder that does not exist is created. An invalid path answers
   *   `400`. Names stay unique in the project whatever the folder: a second
   *   `README.md` is stored as `README (1).md`.
   *
   * Above the direct upload limit, the upload session must echo the `folder`;
   * when it does not, or when the API does not offer upload sessions (and so does
   * not support folders), the call throws `FolderScopeNotAppliedError` before
   * sending the file. A direct upload is not checked: list the folder to confirm
   * where the source landed.
   *
   * **Returns** `AsyncIngestResponse` with `build_id`. Use it to check processing
   * status.
   *
   * @example
   * ```ts
   * const response = await client.sources.ingestFile({
   *   file: fs.createReadStream('path/to/file'),
   * });
   * ```
   */
  ingestFile(body: SourceIngestFileParams, options?: RequestOptions): APIPromise<SourceIngestFileResponse> {
    if (isSmallBlob(body.file)) {
      return this._client.post(
        '/sources/ingest-file',
        multipartFormRequestOptions({ body, ...options }, this._client),
      );
    }
    // Possibly above the direct upload limit: see `internal/large-upload`.
    const direct = async (directBody: SourceIngestFileParams) => {
      const startTime = Date.now();
      const response = await this._client
        .post(
          '/sources/ingest-file',
          multipartFormRequestOptions({ body: directBody, ...options }, this._client),
        )
        .asResponse();
      return responseProps(response, '/sources/ingest-file', options, startTime);
    };
    return new APIPromise<SourceIngestFileResponse>(
      this._client,
      ingestFileProps(this._client, body, options, direct),
    );
  }

  /**
   * Ingest a GitHub repository as a source into the project's knowledge graph.
   *
   * Schedules the ingestion in the background and returns immediately with a
   * `build_id`. Use the returned `build_id` to poll for processing status.
   *
   * **Parameters (JSON body):**
   *
   * - **url** (str, required): The GitHub repository URL to ingest (e.g.
   *   `https://github.com/owner/repo`).
   * - **folder** (str, optional): The folder to store the source in, a
   *   `/`-separated path such as `Contracts/2026`; `""` or `"/"` is the top level.
   *   A folder that does not exist is created. When omitted (or `null`), a new
   *   source goes to the top level, and a link that is already a source keeps that
   *   source's folder.
   *
   * **Returns** a response with `build_id`; poll `getBuildStatus` with it.
   *
   * Sending a link that is already a source refreshes that source: it keeps its
   * `file_id` (and its folder unless `folder` is given, which moves it there
   * first), and its previous version stays in use until the new one is ready.
   * When several builds of one source run, the one requested last becomes the
   * active version.
   *
   * The URL is an `http://` or `https://` URL whose host is exactly one of
   * `github.com`, `gist.github.com`, `gitlab.com`, `bitbucket.org`, `gitea.com` or
   * `codeberg.org`, or the same link without the scheme (`github.com/owner/repo`),
   * without a user name or password and without `.` or `..` path segments. Only
   * public repositories are supported.
   *
   * **Error responses:**
   *
   * - `422` `request.invalid` — The URL is not a repository link on a supported
   *   git host, or the folder is not valid. Nothing is stored; correct it before
   *   sending again.
   * - `409` `source.link_kind_changed` — The link is already a source of another
   *   kind. Nothing started; not retried: delete the source and add it again.
   * - `503` `service.unavailable` — The folder could not be recorded, or the
   *   source is being deleted, and nothing started; safe to retry after
   *   `Retry-After`.
   * - `500` — Unexpected internal error during GitHub source processing.
   *
   * A link that can't be fetched while it is processed fails the build with
   * `error_code` `ingestion.invalid_link` (see `getBuildStatus`).
   *
   * @example
   * ```ts
   * const response = await client.sources.ingestGitHub({
   *   url: 'https://github.com/langchain-ai/langchain',
   * });
   * ```
   */
  ingestGitHub(
    body: SourceIngestGitHubParams,
    options?: RequestOptions,
  ): APIPromise<SourceIngestGitHubResponse> {
    return this._client.post('/sources/ingest-github', { body, ...options });
  }

  /**
   * Ingest a web page (or a set of crawled pages) as a source into the project's
   * knowledge graph.
   *
   * Schedules the ingestion in the background and returns immediately with a
   * `build_id`. The source is fully available once background processing
   * completes.
   *
   * If the URL points directly to a downloadable file (detected via URL path
   * extension or HTTP Content-Type), the file is first downloaded and uploaded to
   * storage synchronously, then the partition/embedding pipeline runs in the
   * background.
   *
   * Web pages processed with the `fast` method share a rate-limited fetch
   * capacity: when many are added at once, a page waits for capacity (up to 30
   * minutes) before its build fails with `error_code`
   * `ingestion.provider_unavailable`; re-process it later.
   *
   * **Parameters (JSON body):**
   *
   * - **url** (str, required): The web page URL to ingest.
   * - **crawlUrls** (bool, optional, default `false`): When `true`, the system will
   *   also follow and ingest links found on the page. Ignored when the URL resolves
   *   to a file.
   * - **method** (str, optional): The partitioning strategy to use. One of: `fast`,
   *   `balanced`, `accurate`, `vlm`, `agentic`, `auto`. When omitted the system
   *   default is applied.
   * - **folder** (str, optional): The folder to store the source in, a
   *   `/`-separated path such as `Contracts/2026`; `""` or `"/"` is the top level.
   *   A folder that does not exist is created. When omitted (or `null`), a new
   *   source goes to the top level, and a link that is already a source keeps that
   *   source's folder.
   *
   * **Returns** a response with `build_id`. Poll `getBuildStatus` with it until
   * `success` is `true` or `status` is a failed status (e.g. `Processing
   * failed`); `status` is `not_found` until the build is recorded.
   *
   * Sending a web page link that is already a source refreshes that source: it
   * keeps its `file_id` (and its folder unless `folder` is given, which moves it
   * there first), and its previous version stays in use until the new one is
   * ready. When several builds of one source run, the one requested last becomes
   * the active version. A link to a file replaces the source, which gets a new
   * `file_id`.
   *
   * The URL must be an absolute `http://` or `https://` URL with a host, without
   * a user name or password, and without spaces, backslashes or control
   * characters inside it (spaces at both ends are removed). Its host must resolve
   * to public internet addresses. A file behind the URL is downloaded before the
   * method returns: the same types as `ingestFile`, at most 50 MB, within 2
   * minutes.
   *
   * **Error responses:**
   *
   * - `400` — Unsupported file type detected from a file URL.
   * - `400` `ingestion.invalid_link` — The link can't be fetched (its host is not
   *   public or does not resolve), or its file could not be downloaded or took too
   *   long to download. Not retried: use a public address, or download the file
   *   and use `ingestFile`.
   * - `413` `ingestion.file_too_large` — The file at the link is larger than 50 MB.
   *   Not retried: use `ingestFile`.
   * - `422` `request.invalid` — The URL is not a full `http` or `https` web
   *   address (with a host and no user name or password), or the folder is not
   *   valid. Nothing is stored; correct it before sending again.
   * - `409` `source.link_kind_changed` — The link is already a source of another
   *   kind (added with `ingestGitHub` or `ingestYoutube`), or a web page source
   *   whose link now serves a file. Nothing started; not retried: delete the
   *   source and add it again.
   * - `503` `service.unavailable` — The link could not be checked right now, too
   *   many link downloads are running, the folder could not be recorded, or the
   *   source is being deleted. Nothing is stored; safe to retry after
   *   `Retry-After`.
   * - `500` — Unexpected internal error during URL processing.
   *
   * A link that can't be fetched while it is processed fails the build with
   * `error_code` `ingestion.invalid_link` (see `getBuildStatus`).
   *
   * @example
   * ```ts
   * const response = await client.sources.ingestURL({
   *   url: 'https://example.com/blog/ai-trends-2025',
   * });
   * ```
   */
  ingestURL(body: SourceIngestURLParams, options?: RequestOptions): APIPromise<SourceIngestURLResponse> {
    return this._client.post('/sources/ingest-url', { body, ...options });
  }

  /**
   * Ingest a YouTube video as a source into the project's knowledge graph.
   *
   * Schedules the ingestion in the background and returns immediately with a
   * `build_id`. The endpoint will download the transcript/captions and process them
   * in the background. Use the returned `build_id` to poll for processing status.
   *
   * **Parameters (JSON body):**
   *
   * - **url** (str, required): The YouTube video URL to ingest (e.g.
   *   `https://www.youtube.com/watch?v=...`).
   * - **folder** (str, optional): The folder to store the source in, a
   *   `/`-separated path such as `Contracts/2026`; `""` or `"/"` is the top level.
   *   A folder that does not exist is created. When omitted (or `null`), a new
   *   source goes to the top level, and a link that is already a source keeps that
   *   source's folder.
   *
   * **Returns** a response with `build_id`; poll `getBuildStatus` with it.
   *
   * Sending a link that is already a source refreshes that source: it keeps its
   * `file_id` (and its folder unless `folder` is given, which moves it there
   * first), and its previous version stays in use until the new one is ready.
   * When several builds of one source run, the one requested last becomes the
   * active version.
   *
   * The URL is a link to one video on `youtube.com`, `www.youtube.com`,
   * `m.youtube.com`, `music.youtube.com`, `youtu.be`, `youtube-nocookie.com` or
   * `www.youtube-nocookie.com`, without a port, in one of the forms
   * `/watch?v=ID` (exactly one `v`), `/embed/ID`, `/shorts/ID`, `/live/ID`,
   * `/v/ID` or `youtu.be/ID`, where `ID` is the 11-character video id. A watch
   * link with a `list` parameter ingests that one video; a `/playlist` page or a
   * channel link is refused.
   *
   * **Error responses:**
   *
   * - `422` `request.invalid` — The URL is not a YouTube video link (a YouTube
   *   or youtu.be address with an 11-character video id), or the folder is not
   *   valid. Nothing is stored; correct it before sending again.
   * - `409` `source.link_kind_changed` — The link is already a source of another
   *   kind. Nothing started; not retried: delete the source and add it again.
   * - `503` `service.unavailable` — The folder could not be recorded, or the
   *   source is being deleted, and nothing started; safe to retry after
   *   `Retry-After`.
   * - `500` — Unexpected internal error during YouTube source processing.
   *
   * A link that can't be fetched while it is processed fails the build with
   * `error_code` `ingestion.invalid_link` (see `getBuildStatus`).
   *
   * @example
   * ```ts
   * const response = await client.sources.ingestYoutube({
   *   url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
   * });
   * ```
   */
  ingestYoutube(
    body: SourceIngestYoutubeParams,
    options?: RequestOptions,
  ): APIPromise<SourceIngestYoutubeResponse> {
    return this._client.post('/sources/ingest-youtube', { body, ...options });
  }

  /**
   * Re-process (re-parse) an existing source in the background.
   *
   * Schedules the data-ingestion pipeline (partitioning, chunking, embedding) for an
   * existing source and returns immediately with a `build_id`. Use it to poll for
   * status.
   *
   * **Parameters (JSON body):**
   *
   * - **file_id** (str, required): Unique identifier of the source to re-process.
   * - **method** (str, default `"fast"`): Partitioning strategy. One of: `fast`,
   *   `balanced`, `accurate`, `vlm`, `agentic`, `auto`.
   *
   * **Returns** `AsyncIngestResponse` with `build_id`.
   *
   * @example
   * ```ts
   * const response = await client.sources.reprocess({
   *   file_id: 'a1b2c3d4-e5f6-7890-abcd-ef1234567890',
   * });
   * ```
   */
  reprocess(body: SourceReprocessParams, options?: RequestOptions): APIPromise<SourceReprocessResponse> {
    return this._client.post('/sources/reprocess', { body, ...options });
  }

  /**
   * Retrieve relevant document chunks from the prebuilt RAG vector store.
   *
   * Performs a semantic similarity search over the project's native RAG index in the
   * knowledge graph. Returns the most relevant text chunks along with their source
   * metadata (file name, page number, relevance score). This is a pure retrieval
   * endpoint — it does **not** generate an answer; use `/ask-sources` for Q&A.
   *
   * **Parameters (JSON body):**
   *
   * - **query** (str, required): The natural-language search query used to find
   *   relevant chunks.
   * - **file_ids** (list[str], optional — preferred): Restrict retrieval to specific
   *   source file IDs.
   * - **file_names** (list[str], optional — deprecated): Restrict retrieval to
   *   specific source file names. Use `file_ids` when possible.
   * - **folders** (list[str], optional): Restrict the scope to every source at or
   *   below each folder, read when the request arrives, together with any
   *   `file_ids`. An empty list is no folder scope: when you build the list in
   *   code, check it is not empty. A folder that holds no source refuses the call
   *   (`400` `chat.folder_scope_empty`); the top level, an invalid path, or
   *   `folders` together with `file_names` answers `422`. A value that is not an
   *   array is refused with `GraphorError` before anything is sent.
   *
   * **Returns** a `PublicRetrieveResponse` containing:
   *
   * - `query` — the original search query.
   * - `chunks` — a list of `PublicRetrieveChunk` objects, each with `text`,
   *   `file_name`, `page_number`, `score`, and additional `metadata`.
   * - `total` — the total number of chunks returned.
   * - `folders` — the folders the scope was resolved from (`null` without
   *   `folders`).
   *
   * When `folders` is not empty and the answer carries no `folders`, the API did
   * not apply the scope, and the call throws `FolderScopeNotAppliedError`. The
   * check runs on `await` and `.withResponse()`; `.asResponse()` returns the raw
   * response unchecked.
   *
   * **Error responses:**
   *
   * - `400` — `chat.folder_scope_empty`: a folder in `folders` holds no source.
   * - `422` — Invalid input.
   * - `503` — Temporarily unavailable.
   * - `500` — Unexpected internal error during retrieval.
   *
   * @example
   * ```ts
   * const response = await client.sources.retrieveChunks({
   *   query: "What was the company's net income in 2025?",
   * });
   * ```
   */
  retrieveChunks(
    body: SourceRetrieveChunksParams,
    options?: RequestOptions,
  ): APIPromise<SourceRetrieveChunksResponse> {
    try {
      checkFoldersType(body);
    } catch (error) {
      return refused(this._client, error);
    }
    const request = this._client.post<SourceRetrieveChunksResponse>('/sources/prebuilt-rag', {
      body,
      ...options,
    });
    return hasFolders(body) ?
        request._thenUnwrap(checkScoped<SourceRetrieveChunksResponse>(this._client))
      : request;
  }
}

/** Whether a scope names at least one folder; an empty list is no folder scope. */
function hasFolders(body: { folders?: Array<string> | null }): boolean {
  return Array.isArray(body?.folders) && body.folders.length > 0;
}

/**
 * A single parsed element (chunk/partition) from a source, with explicit fields.
 */
export interface Element {
  /**
   * Bounding box (e.g. left, top, width, height) when available.
   */
  bounding_box?: { [key: string]: unknown } | null;

  /**
   * Unique identifier for the element.
   */
  element_id?: string | null;

  /**
   * Type of the element (Title, NarrativeText, Image, Table, etc.).
   */
  element_type?:
    | 'Title'
    | 'NarrativeText'
    | 'TextBlock'
    | 'ListItem'
    | 'Table'
    | 'TableRow'
    | 'Image'
    | 'Footer'
    | 'Formula'
    | 'CompositeElement'
    | 'FigureCaption'
    | 'PageBreak'
    | 'Address'
    | 'EmailAddress'
    | 'PageNumber'
    | 'CodeSnippet'
    | 'Header'
    | 'FormKeysValues'
    | 'Link'
    | 'UncategorizedText'
    | 'Abstract'
    | 'AsideText'
    | 'Reference'
    | 'ReferenceContent'
    | 'Chart'
    | 'Seal'
    | 'FormulaNumber'
    | null;

  /**
   * HTML representation of the content, when available.
   */
  html?: string | null;

  /**
   * Base64-encoded image data, when the element is an image.
   */
  img_base64?: string | null;

  /**
   * Markdown representation of the content, when available.
   */
  markdown?: string | null;

  /**
   * Additional metadata.
   */
  metadata?: { [key: string]: unknown };

  /**
   * Annotation/summary for the page containing this element.
   */
  page_annotation?: string | null;

  /**
   * Keywords extracted for the page.
   */
  page_keywords?: Array<string> | null;

  /**
   * Page dimensions (width, height) when available.
   */
  page_layout?: { [key: string]: unknown } | null;

  /**
   * Page number (1-based) where the element appears.
   */
  page_number?: number | null;

  /**
   * Topics extracted for the page.
   */
  page_topics?: Array<string> | null;

  /**
   * Order/position of the element within the document.
   */
  position?: number | null;

  /**
   * Plain text content of the element.
   */
  text?: string;
}

/**
 * The processing method:
 *
 * - fast: heuristic parsing for clean text documents; transcription for audio, video and YouTube. The fastest.
 * - balanced: OCR with a layout model; handles multi-column PDFs and mixed content.
 * - accurate: fine-tuned models for forms, dense tables and specialized document types.
 * - agentic: reads the page like a person; multi-page tables, diagrams and charts, with annotations for each image.
 * - auto: classifies each page and runs the cheapest method that reads it correctly (PDF only).
 */
export type Method = 'fast' | 'balanced' | 'accurate' | 'agentic' | 'auto';

export interface PublicSource {
  /**
   * Display name of the source file
   */
  file_name: string;

  /**
   * File size in bytes
   */
  file_size: number;

  /**
   * Origin of the file (e.g. local_file, url, github, youtube)
   */
  file_source: string;

  /**
   * File extension / type (e.g. pdf, docx, txt)
   */
  file_type: string;

  /**
   * Human-readable status message
   */
  message: string;

  /**
   * UUID of the project this source belongs to
   */
  project_id: string;

  /**
   * Display name of the project
   */
  project_name: string;

  /**
   * Current processing status of the source (e.g. completed, processing, failed,
   * new)
   */
  status: string;

  /**
   * Unique identifier for the source
   */
  file_id?: string | null;

  /**
   * The folder the source is in, a `/`-separated path; `""` is the top level. The
   * API always sends it; a source without it comes from a server that does not
   * know folders.
   */
  folder?: string;

  /**
   * Partitioning strategy used during ingestion. V1 API: basic, hi_res, hi_res_ft,
   * mai, graphorlm, auto. V2 API: fast, balanced, accurate, agentic, auto.
   */
  method?: string | null;

  /**
   * Whether this source has a retrieval index. False means it was ingested with
   * indexing=none: `ask`, `extract` and `retrieve` will return nothing for it, while
   * reading its elements, `grep` and page reads all still work. Null when unknown
   * (pre-existing sources).
   */
  searchable?: boolean | null;
}

export type SourceListResponse = Array<PublicSource>;

export interface SourceDeleteResponse {
  /**
   * Display name of the deleted file
   */
  file_name: string;

  /**
   * Human-readable result message
   */
  message: string;

  /**
   * UUID of the project
   */
  project_id: string;

  /**
   * Display name of the project
   */
  project_name: string;

  /**
   * Result status of the deletion: 'success' when the source is gone (or was not
   * found), 'deleting' when it is still being deleted
   */
  status: string;

  /**
   * Unique identifier of the deleted source
   */
  file_id?: string | null;
}

export interface SourceAskResponse {
  /**
   * The answer to the question. When output_schema is provided, this will be a short
   * status message and the structured data will be in structured_output (and the raw
   * JSON-text in raw_json). Inline citations appear as `[N]` markers; use the
   * `citations` field to resolve each marker to its source.
   */
  answer: string;

  /**
   * The Brain the answer used; `null` when the request named none.
   */
  brain_id?: string | null;

  /**
   * The version of that Brain.
   */
  brain_version_id?: string | null;

  /**
   * Structured citations extracted from the `[N]` markers in `answer`. When the
   * request includes `include_citation_images=true`, each entry carries a
   * base64-encoded PNG screenshot of the cited page in `image_base64`.
   */
  citations?: Array<SourceAskResponse.Citation> | null;

  /**
   * Conversation identifier used to maintain memory context
   */
  conversation_id?: string | null;

  /**
   * Wall-clock time in seconds for the request.
   */
  elapsed_s?: number | null;

  /**
   * The folders the scope was resolved from, normalized and de-duplicated; `null`
   * when the request named no folder.
   */
  folders?: Array<string> | null;

  /**
   * Optional raw JSON-text produced by the sources model before
   * validation/correction.
   */
  raw_json?: string | null;

  /**
   * Optional structured output (object) validated against the requested
   * output_schema.
   */
  structured_output?: { [key: string]: unknown } | null;

  /**
   * Token usage breakdown for this request.
   */
  usage?: SourceAskResponse.Usage | null;
}

export namespace SourceAskResponse {
  /**
   * A structured citation extracted from the inline `[N]` markers in the answer.
   *
   * Each citation corresponds to one `[N]` marker in the `answer` text. Use the
   * `index` field to map between the marker and the citation entry.
   */
  export interface Citation {
    /**
     * Optional element identifier within the page/section (e.g. a specific paragraph
     * or table).
     */
    element_id?: string | null;

    /**
     * The unique identifier of the source file the citation refers to.
     */
    file_id?: string | null;

    /**
     * Display name of the source file.
     */
    file_name?: string | null;

    /**
     * Base64-encoded PNG screenshot of the cited page. Only populated when the request
     * was made with `include_citation_images=true`. May be null if the underlying
     * source is not visualizable (e.g. plain text).
     */
    image_base64?: string | null;

    /**
     * The 1-based citation number that appears as `[N]` in the answer text.
     */
    index?: number | null;

    /**
     * 1-based page number where the cited content appears.
     */
    page_number?: number | null;

    /**
     * Optional section number within the page.
     */
    section_number?: number | null;

    /**
     * Short text excerpt around the cited content, useful for quick context.
     */
    text_preview?: string | null;
  }

  /**
   * Token usage breakdown for this request.
   */
  export interface Usage {
    cache_read_tokens?: number;

    cache_write_tokens?: number;

    om_tokens_in?: number;

    om_tokens_out?: number;

    tokens_in?: number;

    tokens_out?: number;
  }
}

export interface SourceExtractResponse {
  /**
   * List of file names used for extraction
   */
  file_names: Array<string>;

  /**
   * List of file IDs used for extraction
   */
  file_ids?: Array<string> | null;

  /**
   * The folders the scope was resolved from, normalized and de-duplicated; `null`
   * when the request named no folder.
   */
  folders?: Array<string> | null;

  /**
   * Raw JSON-text produced by the model before validation/correction.
   */
  raw_json?: string | null;

  /**
   * Structured output (object) matching the requested output_schema.
   */
  structured_output?: { [key: string]: unknown } | null;
}

/**
 * Status and optional result for an async build (ingestion/re-process) identified
 * by build_id.
 *
 * Returned by GET /v2/sources/builds/{build_id}. When the build has completed
 * successfully, includes file_id, file_name, and optionally paginated elements
 * (parsed chunks).
 */
export interface SourceGetBuildStatusResponse {
  /**
   * The build identifier returned when the ingestion was scheduled.
   */
  build_id: string;

  /**
   * Current build status. When a build history exists, this is a SourceNodeStatus
   * value (e.g. Completed, Completed with errors, Processing, Processing failed).
   * When no history exists yet: not_found.
   */
  status: string;

  /**
   * True if the build completed (status is Completed or Completed with errors).
   */
  success: boolean;

  /**
   * ISO8601 timestamp when the build (history) was created. Present when history
   * exists.
   */
  created_at?: string | null;

  /**
   * Document-level summary/annotation from the build history. Present when history
   * exists.
   */
  document_annotation?: string | null;

  /**
   * Paginated list of parsed elements (chunks) for this build. Only present when
   * suppress_elements=false and the build has completed (status Completed or
   * Completed with errors).
   */
  elements?: Array<Element> | null;

  /**
   * LLM enrichment level used for this build.
   */
  enrichment?: string | null;

  /**
   * Error message from the pipeline, if the build failed (e.g. processing_failed).
   */
  error?: string | null;

  /**
   * A machine-readable code for the failure, when there is one. For example
   * `ingestion.invalid_link`, `ingestion.provider_unavailable` or
   * `ingestion.method_unavailable`. Match on it rather than on the text of
   * `error`; see the error codes in the API docs.
   */
  error_code?: string | null;

  /**
   * Number of failed batches when status is 'Completed with errors'. Null otherwise.
   */
  failed_batches_count?: number | null;

  /**
   * Source file identifier. Present when the build has been persisted (history
   * exists).
   */
  file_id?: string | null;

  /**
   * Display name of the source file. Present when the build has been persisted.
   */
  file_name?: string | null;

  /**
   * True when the build has failed batch details available for retry.
   */
  has_failed_batches?: boolean;

  /**
   * Retrieval indexing level used for this build.
   */
  indexing?: string | null;

  /**
   * Human-readable message (e.g. when status is not_found or processing).
   */
  message?: string | null;

  /**
   * The processing method:
   *
   * - fast: heuristic parsing for clean text documents; transcription for audio, video and YouTube. The fastest.
   * - balanced: OCR with a layout model; handles multi-column PDFs and mixed content.
   * - accurate: fine-tuned models for forms, dense tables and specialized document types.
   * - agentic: reads the page like a person; multi-page tables, diagrams and charts, with annotations for each image.
   * - auto: classifies each page and runs the cheapest method that reads it correctly (PDF only).
   */
  method?: Method | null;

  /**
   * Current page of elements (1-based). Null when no pagination was requested (all
   * elements returned).
   */
  page?: number | null;

  /**
   * Number of elements per page. Null when no pagination was requested.
   */
  page_size?: number | null;

  /**
   * Whether this build's retrieval index is currently serving queries: the build
   * completed, was indexed (indexing=full), and is still the source's active build.
   * False for unindexed, failed, in-progress, or superseded builds: ask, extract and
   * retrieve do not use them (for a superseded build they use the source's newer
   * active build).
   */
  searchable?: boolean | null;

  /**
   * Total number of elements for this build. Present when suppress_elements=false.
   */
  total_elements?: number | null;

  /**
   * Total pages in the source for this build. Present when history exists.
   */
  total_pages?: number | null;

  /**
   * Total number of pages of elements. Null when no pagination was requested.
   */
  total_pages_elements?: number | null;

  /**
   * Total number of partitions created in this build. Present when history exists.
   */
  total_partitions?: number | null;

  /**
   * ISO8601 timestamp when the build (history) was last updated. Present when
   * history exists.
   */
  updated_at?: string | null;
}

export interface SourceGetElementsResponse {
  /**
   * List of items in the current page
   */
  items: Array<Element>;

  /**
   * Total number of items
   */
  total: number;

  /**
   * Current page
   */
  page?: number | null;

  /**
   * Items per page
   */
  page_size?: number | null;

  /**
   * Total number of pages
   */
  total_pages?: number | null;
}

/**
 * Base64-encoded PNG screenshot of a page from a source file.
 */
export interface SourceGetPageScreenshotResponse {
  /**
   * The unique identifier of the source file.
   */
  file_id: string;

  /**
   * Base64-encoded PNG image bytes.
   */
  image_base64: string;

  /**
   * 1-based page number that was rendered.
   */
  page_number: number;

  /**
   * Display name of the source file.
   */
  file_name?: string | null;

  /**
   * Pixel height of the rendered image.
   */
  height?: number | null;

  /**
   * MIME type of the encoded image (always image/png).
   */
  mime_type?: string;

  /**
   * Pixel width of the rendered image.
   */
  width?: number | null;
}

/**
 * Response for `POST /v2/sources/index`.
 */
export interface SourceIndexBuildResponse {
  /**
   * The build that was indexed.
   */
  build_id: string;

  /**
   * Number of chunks embedded and stored for the build.
   */
  chunks_indexed: number;

  /**
   * Unique identifier of the source file.
   */
  file_id: string;

  /**
   * Persisted indexing level after the operation (always 'full').
   */
  indexing?: string;

  /**
   * Whether the operation succeeded.
   */
  success?: boolean;
}

export interface SourceIngestFileResponse {
  /**
   * The ID of the build. This ID can be used to check the status of the request.
   */
  build_id: string;

  /**
   * If the request was not successful, this will contain an error message.
   */
  error?: string | null;

  /**
   * Whether the request was successfully scheduled.
   */
  success?: boolean;
}

export interface SourceIngestGitHubResponse {
  /**
   * The ID of the build. This ID can be used to check the status of the request.
   */
  build_id: string;

  /**
   * If the request was not successful, this will contain an error message.
   */
  error?: string | null;

  /**
   * Whether the request was successfully scheduled.
   */
  success?: boolean;
}

export interface SourceIngestURLResponse {
  /**
   * The ID of the build. This ID can be used to check the status of the request.
   */
  build_id: string;

  /**
   * If the request was not successful, this will contain an error message.
   */
  error?: string | null;

  /**
   * Whether the request was successfully scheduled.
   */
  success?: boolean;
}

export interface SourceIngestYoutubeResponse {
  /**
   * The ID of the build. This ID can be used to check the status of the request.
   */
  build_id: string;

  /**
   * If the request was not successful, this will contain an error message.
   */
  error?: string | null;

  /**
   * Whether the request was successfully scheduled.
   */
  success?: boolean;
}

export interface SourceReprocessResponse {
  /**
   * The ID of the build. This ID can be used to check the status of the request.
   */
  build_id: string;

  /**
   * If the request was not successful, this will contain an error message.
   */
  error?: string | null;

  /**
   * Whether the request was successfully scheduled.
   */
  success?: boolean;
}

export interface SourceRetrieveChunksResponse {
  /**
   * The original search query
   */
  query: string;

  /**
   * Total number of chunks retrieved
   */
  total: number;

  /**
   * List of retrieved chunks ordered by relevance
   */
  chunks?: Array<SourceRetrieveChunksResponse.Chunk>;

  /**
   * The folders the scope was resolved from, normalized and de-duplicated; `null`
   * when the request named no folder.
   */
  folders?: Array<string> | null;

  /**
   * Present only when the result needs explaining — e.g. every source in scope was
   * ingested with indexing=none, so an empty chunk list means 'nothing is indexed',
   * not 'nothing matched'.
   */
  message?: string | null;
}

export namespace SourceRetrieveChunksResponse {
  export interface Chunk {
    /**
     * The text content of the chunk
     */
    text: string;

    /**
     * The unique identifier of the source file
     */
    file_id?: string | null;

    /**
     * The source file name
     */
    file_name?: string | null;

    /**
     * Additional metadata for the chunk (e.g. element type, coordinates)
     */
    metadata?: { [key: string]: unknown } | null;

    /**
     * The page number where this chunk appears in the original document
     */
    page_number?: number | null;

    /**
     * Relevance score between 0 and 1 (higher is more relevant)
     */
    score?: number | null;
  }
}

/**
 * A folder of the project.
 */
export interface Folder {
  /**
   * The folder's path, `/`-separated
   */
  folder: string;
}

/**
 * Every folder of the project, with the folders above them, sorted.
 */
export interface SourceListFoldersResponse {
  /**
   * Folders created empty, folders that hold sources and folders uploads are on
   * their way to, with every folder above them
   */
  folders: Array<Folder>;

  /**
   * True when the project has more folders than this answer lists (at most 10,000)
   */
  truncated: boolean;
}

export interface SourceCreateFolderResponse {
  /**
   * The folder's normalized path
   */
  folder: string;

  /**
   * False when the folder already existed
   */
  created: boolean;
}

export interface SourceRenameFolderResponse {
  /**
   * The folder's former path
   */
  folder: string;

  /**
   * Its new path
   */
  new_folder: string;

  /**
   * Sources moved
   */
  moved: number;
}

export interface SourceRemoveFolderResponse {
  /**
   * The removed folder's path
   */
  folder: string;

  /**
   * Where its content went; `""` is the top level
   */
  parent: string;

  /**
   * Sources moved
   */
  moved: number;
}

export interface SourceDeleteFolderResponse {
  /**
   * The deleted folder's path
   */
  folder: string;

  /**
   * Folders removed: the folder and its empty subfolders
   */
  deleted: number;
}

export interface SourceMoveResponse {
  /**
   * The target folder; `""` is the top level
   */
  folder: string;

  /**
   * Sources moved
   */
  moved: number;

  /**
   * Ids that matched no source of the project
   */
  not_found: Array<string>;
}

export interface SourceListParams {
  /**
   * Optional list of file_id to filter by (only these sources are returned).
   */
  file_ids?: Array<string> | null;

  /**
   * Only the sources in this folder, a `/`-separated path, and (with `recursive`,
   * the default) in the folders below it. A value made only of spaces and `/`
   * (`""`, `"/"`) lists only the sources at the top level.
   */
  folder?: string;

  /**
   * With `folder`, `false` lists only the sources directly in it (default
   * `true`). Without `folder`, `false` lists only the sources at the top level.
   */
  recursive?: boolean;
}

export interface SourceCreateFolderParams {
  /**
   * The folder's path, `/`-separated (for example `Contracts/2026`); the folders
   * above it are created too. Not the top level.
   */
  folder: string;
}

export interface SourceRenameFolderParams {
  /**
   * The folder to rename
   */
  folder: string;

  /**
   * Its new path; it may sit under another folder
   */
  new_folder: string;

  /**
   * Merge into `new_folder` when it already exists, instead of answering `409`
   * `folder.exists` (default `false`)
   */
  merge?: boolean;
}

export interface SourceRemoveFolderParams {
  /**
   * The folder to remove
   */
  folder: string;

  /**
   * Merge a subfolder into a folder of the same name above it, instead of
   * answering `409` `folder.exists` (default `false`)
   */
  merge?: boolean;
}

export interface SourceDeleteFolderParams {
  /**
   * The folder to delete; it must hold no source
   */
  folder: string;
}

export interface SourceMoveParams {
  /**
   * The sources to move (1 to 1,000)
   */
  file_ids: Array<string>;

  /**
   * The target folder, `/`-separated; `""` or `"/"` is the top level. A folder
   * that does not exist is created.
   */
  folder: string;
}

export interface SourceDeleteParams {
  /**
   * Unique identifier for the source (preferred)
   */
  file_id?: string | null;

  /**
   * The name of the file to delete (deprecated, use file_id)
   */
  file_name?: string | null;

  /**
   * Wait for the source to be gone (up to about two minutes) before answering.
   * When the delete ends in time the answer is 200 with status 'success'. When it
   * has not finished by then, or with wait=false, the answer may be 202 with status
   * 'deleting' while the delete goes on in the background (list the sources to
   * follow it).
   */
  wait?: boolean;
}

export interface SourceAskParams {
  /**
   * The natural-language question to ask about the sources
   */
  question: string;

  /**
   * Answer with this Brain, by its id (`brains.list()`). Not together with
   * `file_ids`, `file_names`, `folders` or `output_schema`.
   */
  brain_id?: string | null;

  /**
   * Conversation identifier to maintain memory context across multiple turns
   */
  conversation_id?: string | null;

  /**
   * Optional list of file IDs to restrict search scope (preferred)
   */
  file_ids?: Array<string> | null;

  /**
   * Optional list of file display names to restrict search scope (deprecated, use
   * file_ids)
   */
  file_names?: Array<string> | null;

  /**
   * Optional list of folders (at most 1,000) to restrict the scope to: each covers
   * every source at or below it, together with any `file_ids`. An empty list is
   * no folder scope. Not together with `file_names`.
   */
  folders?: Array<string> | null;

  /**
   * When true, the response's `citations` entries are populated with a
   * base64-encoded PNG screenshot of each cited page in `image_base64`. Increases
   * payload size and latency — leave false (the default) when not needed and fetch
   * screenshots on demand via
   * `GET /sources/{file_id}/pages/{page_number}/screenshot`.
   */
  include_citation_images?: boolean | null;

  /**
   * When true, the `answer` field keeps the structured citation markup
   * `[N](file_id|pX|sY|eZ|fNAME)` emitted by the agent. When false (default), the
   * markup is stripped to plain `[N]` markers and the structured data is exposed via
   * `citations` instead. Note: the markup format is an implementation detail and may
   * change in future versions — prefer the `citations` field for stable parsing. Has
   * no effect when `output_schema` is set.
   */
  include_citation_markup?: boolean | null;

  /**
   * Optional JSON Schema for requesting structured output. When provided, the answer
   * field will contain a short status message and the structured data will be in
   * structured_output.
   */
  output_schema?: { [key: string]: unknown } | null;

  /**
   * When true, starts a new conversation discarding any previous history
   */
  reset?: boolean | null;

  /**
   * Controls model and thinking budget: 'fast' (premium output speed), 'balanced',
   * 'accurate', or 'max' (most thorough)
   */
  thinking_level?: 'fast' | 'balanced' | 'accurate' | 'max' | null;
}

export interface SourceExtractParams {
  /**
   * JSON Schema describing the desired structured output shape. The model will
   * produce data conforming to this schema.
   */
  output_schema: { [key: string]: unknown };

  /**
   * Natural-language instruction guiding what information to extract
   */
  user_instruction: string;

  /**
   * List of file IDs to extract from (preferred)
   */
  file_ids?: Array<string> | null;

  /**
   * List of file names to extract from (deprecated, use file_ids)
   */
  file_names?: Array<string> | null;

  /**
   * Optional list of folders (at most 1,000) to restrict the scope to: each covers
   * every source at or below it, together with any `file_ids`. An empty list is
   * no folder scope. Not together with `file_names`.
   */
  folders?: Array<string> | null;

  /**
   * Controls model and thinking budget: 'fast' (premium output speed), 'balanced',
   * 'accurate', or 'max' (most thorough)
   */
  thinking_level?: 'fast' | 'balanced' | 'accurate' | 'max' | null;
}

export interface SourceGetBuildStatusParams {
  page?: number | null;

  page_size?: number | null;

  suppress_elements?: boolean;

  suppress_img_base64?: boolean;
}

export interface SourceGetElementsParams {
  /**
   * Unique identifier of the source
   */
  file_id: string;

  /**
   * Restrict to specific element IDs (repeat param for multiple)
   */
  element_ids?: Array<string> | null;

  /**
   * Element types to exclude
   */
  elementsToRemove?: Array<string> | null;

  /**
   * 1-based page number (use with page_size)
   */
  page?: number | null;

  /**
   * Restrict to specific page numbers
   */
  page_numbers?: Array<number> | null;

  /**
   * Number of elements per page
   */
  page_size?: number | null;

  /**
   * When true, img_base64 is omitted from each element
   */
  suppress_img_base64?: boolean;

  /**
   * Filter by element type (e.g. NarrativeText, Title)
   */
  type?: string | null;
}

export interface SourceGetPageScreenshotParams {
  /**
   * Path param
   */
  file_id: string;

  /**
   * Query param: Pixel width cap for the rendered image (clamped to 300-1600).
   */
  max_width?: number;
}

export interface SourceIndexBuildParams {
  /**
   * Unique identifier of the source file.
   */
  file_id: string;

  /**
   * Build to index. Omitted → the file's active build. When given, that build
   * becomes the active one (only the active build can serve retrieval).
   */
  build_id?: string | null;
}

export interface SourceIngestFileParams {
  file: Uploadable;

  /**
   * Folder to store the source in, as a `/`-separated path (for example
   * `Contracts/2026`); `""`, `"/"` or omitted is the top level. A folder that does
   * not exist is created.
   */
  folder?: string;

  /**
   * LLM enrichment level: 'full' (default) or 'none' to skip page/section/document
   * annotation for faster parsing.
   */
  enrichment?: string | null;

  /**
   * Retrieval indexing level: 'full' (default) or 'none' to skip
   * chunking/embedding/indexing — the source is parsed but not searchable.
   */
  indexing?: string | null;

  /**
   * The processing method:
   *
   * - fast: heuristic parsing for clean text documents; transcription for audio, video and YouTube. The fastest.
   * - balanced: OCR with a layout model; handles multi-column PDFs and mixed content.
   * - accurate: fine-tuned models for forms, dense tables and specialized document types.
   * - agentic: reads the page like a person; multi-page tables, diagrams and charts, with annotations for each image.
   * - auto: classifies each page and runs the cheapest method that reads it correctly (PDF only).
   */
  method?: Method | null;
}

export interface SourceIngestGitHubParams {
  /**
   * The GitHub repository URL to ingest (e.g. https://github.com/owner/repo)
   */
  url: string;

  /**
   * Folder to store the source in, as a `/`-separated path (for example
   * `Contracts/2026`); `""` or `"/"` is the top level. A folder that does not
   * exist is created. When omitted or `null`, a new source goes to the top level.
   * Sending a web page, GitHub or YouTube link that is already a source refreshes
   * that source; it keeps its id and its folder unless `folder` is given. A link to
   * a file replaces the source and gets a new id.
   */
  folder?: string | null;

  /**
   * LLM enrichment level. `full` (default) runs page/section and document
   * annotation; `none` returns parsing results only and is faster, at the cost of
   * weaker retrieval context.
   */
  enrichment?: string | null;

  /**
   * Retrieval indexing level. `full` (default) chunks, embeds and indexes the
   * source; `none` skips it — the source will NOT be searchable via
   * ask/extract/retrieve, though its parsed elements remain readable. Reversible by
   * re-processing.
   */
  indexing?: string | null;
}

export interface SourceIngestURLParams {
  /**
   * The web page URL to ingest
   */
  url: string;

  /**
   * When true, also follows and ingests links found on the page
   */
  crawlUrls?: boolean;

  /**
   * Folder to store the source in, as a `/`-separated path (for example
   * `Contracts/2026`); `""` or `"/"` is the top level. A folder that does not
   * exist is created. When omitted or `null`, a new source goes to the top level.
   * Sending a web page, GitHub or YouTube link that is already a source refreshes
   * that source; it keeps its id and its folder unless `folder` is given. A link to
   * a file replaces the source and gets a new id.
   */
  folder?: string | null;

  /**
   * LLM enrichment level. `full` (default) runs page/section and document
   * annotation; `none` returns parsing results only and is faster, at the cost of
   * weaker retrieval context.
   */
  enrichment?: string | null;

  /**
   * Retrieval indexing level. `full` (default) chunks, embeds and indexes the
   * source; `none` skips it — the source will NOT be searchable via
   * ask/extract/retrieve, though its parsed elements remain readable. Reversible by
   * re-processing.
   */
  indexing?: string | null;

  /**
   * The processing method:
   *
   * - fast: heuristic parsing for clean text documents; transcription for audio, video and YouTube. The fastest.
   * - balanced: OCR with a layout model; handles multi-column PDFs and mixed content.
   * - accurate: fine-tuned models for forms, dense tables and specialized document types.
   * - agentic: reads the page like a person; multi-page tables, diagrams and charts, with annotations for each image.
   * - auto: classifies each page and runs the cheapest method that reads it correctly (PDF only).
   */
  method?: Method | null;
}

export interface SourceIngestYoutubeParams {
  /**
   * The YouTube video URL to ingest (e.g.
   * https://www.youtube.com/watch?v=dQw4w9WgXcQ)
   */
  url: string;

  /**
   * Folder to store the source in, as a `/`-separated path (for example
   * `Contracts/2026`); `""` or `"/"` is the top level. A folder that does not
   * exist is created. When omitted or `null`, a new source goes to the top level.
   * Sending a web page, GitHub or YouTube link that is already a source refreshes
   * that source; it keeps its id and its folder unless `folder` is given. A link to
   * a file replaces the source and gets a new id.
   */
  folder?: string | null;

  /**
   * LLM enrichment level. `full` (default) runs page/section and document
   * annotation; `none` returns parsing results only and is faster, at the cost of
   * weaker retrieval context.
   */
  enrichment?: string | null;

  /**
   * Retrieval indexing level. `full` (default) chunks, embeds and indexes the
   * source; `none` skips it — the source will NOT be searchable via
   * ask/extract/retrieve, though its parsed elements remain readable. Reversible by
   * re-processing.
   */
  indexing?: string | null;
}

export interface SourceReprocessParams {
  /**
   * Unique identifier of the source to re-process.
   */
  file_id: string;

  /**
   * LLM enrichment level. `full` (default) runs page/section and document
   * annotation; `none` returns parsing results only and is faster, at the cost of
   * weaker retrieval context.
   */
  enrichment?: string | null;

  /**
   * Retrieval indexing level. `full` (default) chunks, embeds and indexes the
   * source; `none` skips it — the source will NOT be searchable via
   * ask/extract/retrieve, though its parsed elements remain readable. Reversible by
   * re-processing.
   */
  indexing?: string | null;

  /**
   * Partitioning strategy. One of: fast, balanced, accurate, agentic, auto.
   */
  method?: Method;
}

export interface SourceRetrieveChunksParams {
  /**
   * The natural-language search query to find relevant chunks
   */
  query: string;

  /**
   * Optional list of file IDs to restrict retrieval scope (preferred)
   */
  file_ids?: Array<string> | null;

  /**
   * Optional list of file names to restrict retrieval scope (deprecated, use
   * file_ids)
   */
  file_names?: Array<string> | null;

  /**
   * Optional list of folders (at most 1,000) to restrict the scope to: each covers
   * every source at or below it, together with any `file_ids`. An empty list is
   * no folder scope. Not together with `file_names`.
   */
  folders?: Array<string> | null;
}

export declare namespace Sources {
  export {
    type Element as Element,
    type Folder as Folder,
    type Method as Method,
    type PublicSource as PublicSource,
    type SourceListResponse as SourceListResponse,
    type SourceDeleteResponse as SourceDeleteResponse,
    type SourceAskResponse as SourceAskResponse,
    type SourceExtractResponse as SourceExtractResponse,
    type SourceGetBuildStatusResponse as SourceGetBuildStatusResponse,
    type SourceGetElementsResponse as SourceGetElementsResponse,
    type SourceGetPageScreenshotResponse as SourceGetPageScreenshotResponse,
    type SourceIndexBuildResponse as SourceIndexBuildResponse,
    type SourceIngestFileResponse as SourceIngestFileResponse,
    type SourceIngestGitHubResponse as SourceIngestGitHubResponse,
    type SourceIngestURLResponse as SourceIngestURLResponse,
    type SourceIngestYoutubeResponse as SourceIngestYoutubeResponse,
    type SourceReprocessResponse as SourceReprocessResponse,
    type SourceRetrieveChunksResponse as SourceRetrieveChunksResponse,
    type SourceListFoldersResponse as SourceListFoldersResponse,
    type SourceCreateFolderResponse as SourceCreateFolderResponse,
    type SourceRenameFolderResponse as SourceRenameFolderResponse,
    type SourceRemoveFolderResponse as SourceRemoveFolderResponse,
    type SourceDeleteFolderResponse as SourceDeleteFolderResponse,
    type SourceMoveResponse as SourceMoveResponse,
    type SourceListParams as SourceListParams,
    type SourceDeleteParams as SourceDeleteParams,
    type SourceAskParams as SourceAskParams,
    type SourceExtractParams as SourceExtractParams,
    type SourceGetBuildStatusParams as SourceGetBuildStatusParams,
    type SourceGetElementsParams as SourceGetElementsParams,
    type SourceGetPageScreenshotParams as SourceGetPageScreenshotParams,
    type SourceIndexBuildParams as SourceIndexBuildParams,
    type SourceIngestFileParams as SourceIngestFileParams,
    type SourceIngestGitHubParams as SourceIngestGitHubParams,
    type SourceIngestURLParams as SourceIngestURLParams,
    type SourceIngestYoutubeParams as SourceIngestYoutubeParams,
    type SourceReprocessParams as SourceReprocessParams,
    type SourceRetrieveChunksParams as SourceRetrieveChunksParams,
    type SourceCreateFolderParams as SourceCreateFolderParams,
    type SourceRenameFolderParams as SourceRenameFolderParams,
    type SourceRemoveFolderParams as SourceRemoveFolderParams,
    type SourceDeleteFolderParams as SourceDeleteFolderParams,
    type SourceMoveParams as SourceMoveParams,
  };
}
