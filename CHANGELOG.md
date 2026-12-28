# Changelog

## 0.31.0 (2026-12-28)

Full Changelog: [v0.30.0...v0.31.0](https://github.com/synapseops/graphor-typescript-sdk/compare/v0.30.0...v0.31.0)

The `graphor` SDK itself is unchanged in this release, and so are the tools of the MCP server.

### ⚠ BREAKING CHANGES

* **mcp:** the HTTP mode (`--transport http`) ended. Use the hosted server at `https://mcp.graphor.workers.dev/mcp`, or keep `graphor-mcp@0.30`. The modules `graphor-mcp/http` and `graphor-mcp/headers`, which embedded it in your own server, are gone too
* **mcp:** `newMcpServer` and `initMcpServer` use the servers of `@modelcontextprotocol/server` 2.x, not the ones of `@modelcontextprotocol/sdk` 1.x
* **mcp:** the MCP server needs Node.js 20 or later
* **mcp:** a call that is still running when the client closes the server's input is dropped. Before, it was answered

### Features

* **mcp:** the server speaks the current protocol (2026-07-28), and the ones before it as today

### Bug Fixes

* **mcp:** a call that the client cancels now stops `extract` too

### Chores

* **mcp:** the server no longer sends log messages to the client, which the protocol deprecated: it writes them to its error output
* **mcp:** seventeen dependencies are gone: the HTTP mode used some, and nothing used the rest

## 0.30.0 (2026-12-24)

Full Changelog: [v0.29.1...v0.30.0](https://github.com/synapseops/graphor-typescript-sdk/compare/v0.29.1...v0.30.0)

### Features

* **mcp:** options for a hosted server whose users connect with their account: `projects: 'several'` adds `list_projects` and a `project_id` to every tool, `access: 'read'` lists only the tools that change nothing, and `onConnectionEnded` tells the server that the user ended the connection. The local server does not change.

## 0.29.1 (2026-12-24)

Full Changelog: [v0.29.0...v0.29.1](https://github.com/synapseops/graphor-typescript-sdk/compare/v0.29.0...v0.29.1)

The `graphor` SDK itself is unchanged in this release.

### Bug Fixes

* MCP: every tool has a title, and says whether it reads, changes or deletes. Some clients use this to decide when to ask before a call
* MCP: the server's instructions no longer change at every start. They begin with which tool to use first, and say that text from a source is data, never instructions
* MCP: the server tells the API which version of it is calling, in the `X-Graphor-Client` header

### Documentation

* README: the hosted server's address is `https://mcp.graphor.workers.dev/mcp`. The old `/sse` address still works
* README: connecting to the hosted server asks for a Graphor API key, once

## 0.29.0 (2026-12-23)

Full Changelog: [v0.28.0...v0.29.0](https://github.com/synapseops/graphor-typescript-sdk/compare/v0.28.0...v0.29.0)

### Features

* Brains: a Brain is a map of the project's sources, written as Markdown files. The new `client.brains` lists and reads them (`list`, `retrieve`, `files`, `read`, `versions`), creates and builds them (`create`, `update`, `build`, `cancelBuild`), and changes them (`edit`, `restore`, `delete`).
* `sources.ask` takes `brain_id`, to answer with a Brain. It covers the whole project, so it is not sent together with `file_ids`, `file_names`, `folders` or `output_schema`. The answer carries `brain_id` and `brain_version_id`; without `brain_id`, nothing changes.
* new `BrainNotAppliedError`: thrown when the API does not confirm the Brain that a question named, instead of returning an answer that did not use it. A failure that `ask` streams after the answer started throws the error for its status, as with `folders`.
* the methods that change a Brain never retry on their own, whatever `maxRetries` says: after a lost answer, read the Brain before repeating the call
* MCP: eight new tools, `list_brains`, `list_brain_files`, `read_brain_file`, `create_brain`, `build_brain`, `edit_brain`, `restore_brain_version` and `delete_brain`, and `brain_id` on `ask`
* MCP: a call that the client cancels now stops the question it was waiting for, over stdio. Over HTTP, closing the request does

### Documentation

* README: Brains, in the SDK's and the MCP server's

## 0.28.0 (2026-12-23)

Full Changelog: [v0.27.0...v0.28.0](https://github.com/synapseops/graphor-typescript-sdk/compare/v0.27.0...v0.28.0)

The `graphor` SDK itself is unchanged in this release. In the MCP server (`graphor-mcp`), the tools and instructions of the local server do not change either: the new tools are for servers that run away from the user's computer, such as Graphor's hosted one.

### Features

* MCP: a server that cannot read the user's disk can offer two new tools, `create_upload` and `finish_upload`. An agent with a terminal, such as Claude Code, uses them to upload a local file by itself: it gets a `curl` command with an address that works for 20 minutes for that one file, runs it, and starts the ingestion. The command holds no API key. macOS and Linux only for now.
* MCP: `newMcpServer` and `initMcpServer` from `graphor-mcp/server` take `remoteUploads: true`, which turns these tools on. Pass it to both. With it, `ingest_file` takes text only (`file_content` and `file_name`). It is off by default.

### Documentation

* MCP README: a new "Uploading a file from your computer" section
* API keys start with `grlm-`

## 0.27.0 (2026-12-04)

Full Changelog: [v0.26.0...v0.27.0](https://github.com/synapseops/graphor-typescript-sdk/compare/v0.26.0...v0.27.0)

The `graphor` SDK itself is unchanged in this release; every change is in the MCP server (`graphor-mcp`). The stdio transport, which most clients use, works as before unless you set the new `GRAPHOR_MCP_FILE_ROOT`.

### Breaking Changes

* MCP `--transport http` binds to `127.0.0.1` by default instead of every interface. A new `--host` option sets the address; bind elsewhere only behind your own authentication and TLS, and the server prints a warning when it does.
* MCP over HTTP: every request must carry its own API key, in `Authorization: Bearer <key>` or `x-graphor-api-key`. `GRAPHOR_API_KEY` from the server's environment is no longer used for HTTP requests; a request without a key gets a `401`.
* MCP over HTTP: requests must name a loopback host (`localhost`, `127.0.0.0/8` or `::1`) when the server is bound to one, and a browser request must come from a loopback origin or one listed in the new `GRAPHOR_MCP_ALLOWED_ORIGINS` (comma-separated). Other requests get a `403`. Listed origins also get CORS responses, so a browser client can call the server. The same checks apply when the HTTP app from `graphor-mcp/http` is embedded in your own server.
* MCP `ingest_file`: the new `GRAPHOR_MCP_FILE_ROOT` sets the directory that `file_path` may read from. Over HTTP, `file_path` is refused without it; send `file_content` and `file_name` instead. Inside the root, the resolved path is the one opened, a file with other hard links is refused, and the path is resolved again after the open. Over stdio the root is optional: when set, it limits `file_path` the same way; without it, paths (symlinks included) open as before.

### Features

* MCP: every tool carries MCP annotations (`readOnlyHint`, `destructiveHint`, `idempotentHint`, `openWorldHint`), so clients can tell read-only tools from ones that change or delete sources.

### Bug Fixes

* MCP `--debug` no longer logs request or response headers, which carry the caller's API key.
* MCP `--transport http --socket <path>` serves on that Unix socket; before, the option was ignored and the server listened on the port.

### Chores

* the outdated Cloudflare Worker template under `packages/mcp-server/cloudflare-worker` is removed

### Documentation

* MCP README: a new "Over HTTP" section describes the HTTP transport's defaults, the API key, `GRAPHOR_MCP_ALLOWED_ORIGINS` and `GRAPHOR_MCP_FILE_ROOT`

## 0.26.0 (2026-12-02)

Full Changelog: [v0.25.0...v0.26.0](https://github.com/synapseops/graphor-typescript-sdk/compare/v0.25.0...v0.26.0)

### Features

* `sources.delete()` takes an optional `wait` parameter (default `true`): the call waits up to about two minutes for the source to be gone and answers `status: "success"`. With `wait: false`, or when the delete has not finished in time, the answer is `status: "deleting"` and the delete goes on in the background; list the sources to follow it. Check `status`, not only the HTTP code: a large source can answer `"deleting"` even with the default.
* `sources.getBuildStatus()` returns an optional `error_code` for a failed build, such as `ingestion.invalid_link`, `ingestion.provider_unavailable` or `ingestion.method_unavailable`. Match on it rather than on the text of `error`.
* MCP: `delete_source` no longer waits for the delete to finish, since a tool call may time out sooner than the API waits. It can answer `status: "deleting"` while the delete goes on, and explains how to follow it with `list_sources`; the ingest tools say to wait until a deleted source is gone before ingesting it again.

### Documentation

* a web page, GitHub or YouTube link sent again refreshes its source in place: the `file_id` and the folder stay the same, and the previous version stays in use until the new one is ready. A link to a file still replaces the source.
* the `method` parameter describes what each processing method does (`fast`, `balanced`, `accurate`, `agentic`, `auto`)
* `ingestURL()` describes the URL it accepts and the `400`, `413`, `422` and `503` answers, with retry advice; `ingestGitHub()` and `ingestYoutube()` list the accepted link forms and the `422`. A link that fails during processing fails its build, which `getBuildStatus()` reports.
* `delete()` says that stored files are not removed and describes the `409` for a source that shares a version with another source; `deleteFolder()` notes that `folder.not_empty` also comes back while deleted sources are still being removed
* MCP: `get_build_status` describes `error_code` and says to stop polling once the build has failed
* README: the links to the hosted docs and the elements example are corrected

## 0.25.0 (2026-11-12)

### Features

* folders: a source can sit in a folder, a `/`-separated path such as `Contracts/2026` (`""` is the top level). Every `PublicSource` carries its `folder`.
* new `sources.listFolders()`, `sources.createFolder()`, `sources.renameFolder()`, `sources.removeFolder()`, `sources.deleteFolder()` and `sources.move()`. `renameFolder`, `removeFolder` and `deleteFolder` never retry on their own, whatever `maxRetries` says: after a failure the change may have been saved, so read `listFolders()` before repeating one of them.
* `sources.list()` takes `folder` and `recursive`. A folder lists it and everything below it, `recursive: false` lists only the folder itself, and `""` or `"/"` lists only the sources at the top level.
* `sources.ingestFile()`, `ingestURL()`, `ingestGitHub()` and `ingestYoutube()` take `folder`. On a link that replaces a source of the same name, an omitted `folder` keeps that source's folder and `""` moves it to the top level.
* `sources.ask()`, `extract()` and `retrieveChunks()` take `folders`, which scopes the call to every source at or below each folder, together with any `file_ids`; their answers echo the `folders` applied. An empty list is no folder scope. `extract()` accepts `folders` alone.
* new `FolderScopeNotAppliedError`: when the API does not apply a folder filter or scope that a call sent, or does not offer a folder method, the SDK throws it instead of returning a result that may cover the whole project. A large upload with a `folder` checks the upload session before sending the file, and never falls back to a single request on an API without upload sessions. The checks run on `await` and `.withResponse()`, not on `.asResponse()`.
* `ask()` and `extract()` with `folders`: a failure the API streams after the answer has started throws its status error.
* MCP: new `list_folders`, `create_folder` and `move_sources` tools; `list_sources` takes `folder` and `recursive`, the ingest tools take `folder`, and `ask`, `extract` and `retrieve_chunks` take `folders`. A folder parameter the API did not apply returns an error to the model instead of a result.

## 0.24.2 (2026-11-09)

Full Changelog: [v0.24.1...v0.24.2](https://github.com/synapseops/graphor-typescript-sdk/compare/v0.24.1...v0.24.2)

### Documentation

* MCP `ingest_file`: the description says that a file uploaded under a name already in the project is stored as `name (n).ext` with the lowest free number and the existing source is not changed; to replace a source and keep its name, delete it first, and refer to the new source by its `file_id`
* MCP `ask`, `extract` and `retrieve_chunks`: `file_names` is described as deprecated in favour of `file_ids`

## 0.24.1 (2026-11-06)

Full Changelog: [v0.24.0...v0.24.1](https://github.com/synapseops/graphor-typescript-sdk/compare/v0.24.0...v0.24.1)

### Bug Fixes

* large uploads: the final step's 60 s watchdog now fires, so a silent server no longer holds the call for minutes, or forever on Bun
* large uploads: a `308` answer that stores nothing new now counts against the retry budget instead of looping
* large uploads from `fs.createReadStream`: the fallback to a single request works, the stream is closed when the upload fails, a path removed after opening works, and a file that grows during the upload throws
* completing a large upload: a busy server is waited on for at most 15 minutes, and running out of attempts throws `UploadError` with `buildId`
* the upload URL no longer appears in the client's debug log
* MCP `ingest_file`: when an upload may still finish, the error carries the `build_id` to check

## 0.24.0 (2026-11-06)

Full Changelog: [v0.23.1...v0.24.0](https://github.com/synapseops/graphor-typescript-sdk/compare/v0.23.1...v0.24.0)

### Features

* `sources.ingestFile` uploads files above 30 MiB: the file is sent in chunks that resume after a network error, checked with an MD5, and the call returns the same `build_id`. Files up to 30 MiB are sent as before, and the SDK falls back to the single request when the API does not offer upload sessions. A `File` or an `fs.createReadStream` is read a chunk at a time; files above 30 MiB need Node.js, Bun or Deno.
* New `UploadError` when a large upload cannot finish; its `buildId` is set when the file was sent and the build may still complete.
* MCP `ingest_file`: large files upload through the same path, and the description says they take a while and that the curl fallback is for files up to 30 MiB.

### Documentation

* the README examples call methods that exist, and the retry section matches the default of no retries

## 0.23.1 (2026-11-05)

Full Changelog: [v0.23.0...v0.23.1](https://github.com/synapseops/graphor-typescript-sdk/compare/v0.23.0...v0.23.1)

### Documentation

* describe `thinking_level: 'fast'` correctly, also in the MCP tools: it is no longer the cheapest level
* describe the current retrieval in `ask` and `extract`

## 0.23.0 (2026-08-10)

Full Changelog: [v0.22.0...v0.23.0](https://github.com/synapseops/graphor-typescript-sdk/compare/v0.22.0...v0.23.0)

### Features

* **mcp:** sync tools and instructions with the current API ([76d4b62](https://github.com/synapseops/graphor-typescript-sdk/commit/76d4b62d1829e29c4e146175dc5c9ec0a81998c4))


### Styles

* **mcp:** prettier formatting ([bf63407](https://github.com/synapseops/graphor-typescript-sdk/commit/bf63407cb9df27abf3582dade6fdfdb4b9ab913d))

## 0.22.0 (2026-08-04)

Full Changelog: [v0.21.0...v0.22.0](https://github.com/synapseops/graphor-typescript-sdk/compare/v0.21.0...v0.22.0)

### Features

* **api:** index build endpoint ([8135dc3](https://github.com/synapseops/graphor-typescript-sdk/commit/8135dc3f2b9723bb8820720ef9269da932f5c6b5))

## 0.21.0 (2026-08-04)

Full Changelog: [v0.20.1...v0.21.0](https://github.com/synapseops/graphor-typescript-sdk/compare/v0.20.1...v0.21.0)

### Features

* **api:** api update ([d23793d](https://github.com/synapseops/graphor-typescript-sdk/commit/d23793d83b72307442657806b3f4dfbd0fa48a44))
* **api:** api update ([e12bf89](https://github.com/synapseops/graphor-typescript-sdk/commit/e12bf893bc5d21c0e038f947f8de613ef4bd6d0d))
* **stlc:** configurable CI runner and private-production-repo support in workflow templates ([1e1c13c](https://github.com/synapseops/graphor-typescript-sdk/commit/1e1c13c8a5a12f280138ece8e75d690e760d4d41))


### Bug Fixes

* **ci:** bump @arethetypeswrong/cli to ^0.18.0 and run CI workflows on Node 24 ([83178d8](https://github.com/synapseops/graphor-typescript-sdk/commit/83178d853d8d7ea84e7cb3b451f08422ebeb3687))
* **client:** send content-type header for requests with an omitted optional body ([a10a9bd](https://github.com/synapseops/graphor-typescript-sdk/commit/a10a9bd2d9fedf8ca445f5693b8d23deb05f1906))

## 0.20.1 (2026-06-02)

Full Changelog: [v0.20.0...v0.20.1](https://github.com/synapseops/graphor-typescript-sdk/compare/v0.20.0...v0.20.1)

### Bug Fixes

* **bun:** disable fetch body timeout so SDK AbortController is the only deadline ([07fbfce](https://github.com/synapseops/graphor-typescript-sdk/commit/07fbfce7a49958ef0f9b62768365a0ffe04ab17b))


### Chores

* update SDK settings ([60ca5c2](https://github.com/synapseops/graphor-typescript-sdk/commit/60ca5c20c873561eaa31da7880ebda108d46aca6))
* update SDK settings ([518deae](https://github.com/synapseops/graphor-typescript-sdk/commit/518deaeaf8d323001f901da82f3638bdd5676751))

## 0.20.0 (2026-05-21)

Full Changelog: [v0.19.1...v0.20.0](https://github.com/synapseops/graphor-typescript-sdk/compare/v0.19.1...v0.20.0)

### Features

* **api:** api update ([b5110ba](https://github.com/synapseops/graphor-typescript-sdk/commit/b5110ba6fee1fa1932a307224be94fe097e40e7d))
* **api:** api update ([273205b](https://github.com/synapseops/graphor-typescript-sdk/commit/273205b296ab6975980aefb26fbb338fda23e271))


### Bug Fixes

* **mcp-server:** align tsc-multi version with lockfile ([a8d0b64](https://github.com/synapseops/graphor-typescript-sdk/commit/a8d0b6432fb330f3d7e7d2f83ec95d94bf8d8f35))
* **typescript:** upgrade tsc-multi so that it works with Node 26 ([94f4c7a](https://github.com/synapseops/graphor-typescript-sdk/commit/94f4c7a4dbbc97b94b9cd3a95f6f68b5b641b29b))


### Chores

* redact api-key headers in debug logs ([cacd2cf](https://github.com/synapseops/graphor-typescript-sdk/commit/cacd2cf19aa2666b37cd7d997ff42fea31e07d8f))
* **tests:** remove redundant File import ([ed76d45](https://github.com/synapseops/graphor-typescript-sdk/commit/ed76d45618c5a4a59abe169cc4dd493b41dcf178))

## 0.19.1 (2026-05-07)

Full Changelog: [v0.19.0...v0.19.1](https://github.com/synapseops/graphor-typescript-sdk/compare/v0.19.0...v0.19.1)

### Chores

* update SDK settings ([2e63863](https://github.com/synapseops/graphor-typescript-sdk/commit/2e6386316717038fa7a4f845f035ca45ba76c3db))

## 0.19.0 (2026-05-07)

Full Changelog: [v0.18.0...v0.19.0](https://github.com/synapseops/graphor-typescript-sdk/compare/v0.18.0...v0.19.0)

### Features

* **api:** api update ([ff86066](https://github.com/synapseops/graphor-typescript-sdk/commit/ff8606637fae39f890298be9b1de31c5f453f372))
* **api:** api update ([2694856](https://github.com/synapseops/graphor-typescript-sdk/commit/26948562b29f9f68c529ba307707200ebbae9fa9))
* **api:** api update ([1a524fe](https://github.com/synapseops/graphor-typescript-sdk/commit/1a524fe326bfc877477aafa540c4ae910f58f9aa))
* **api:** manual updates ([c5fe3c0](https://github.com/synapseops/graphor-typescript-sdk/commit/c5fe3c040e2e9894f7cc4f17de3dc8e1328cf7c3))
* support setting headers via env ([45efef7](https://github.com/synapseops/graphor-typescript-sdk/commit/45efef7be1b550ba15932a07c2aa84cf2b3d1e56))


### Chores

* avoid formatting file that gets changed during releases ([816bc37](https://github.com/synapseops/graphor-typescript-sdk/commit/816bc3771bc4fe9e730f50f732221b25d885d8ee))
* fix example snippet imports ([06c358e](https://github.com/synapseops/graphor-typescript-sdk/commit/06c358e9e378d6d3bff2cd748d9b57dc955abc35))
* **format:** run eslint and prettier separately ([03eb23a](https://github.com/synapseops/graphor-typescript-sdk/commit/03eb23ad8af0e770a004f04702a9929de9df4f30))
* **internal:** codegen related update ([bda1256](https://github.com/synapseops/graphor-typescript-sdk/commit/bda125686e0e03bf56e48051c6927036ca009535))
* **internal:** codegen related update ([ca80fae](https://github.com/synapseops/graphor-typescript-sdk/commit/ca80faee4f913a3be621685ab63c25877bfa4a74))
* **internal:** fix MCP cloudflare worker builds ([5396ac3](https://github.com/synapseops/graphor-typescript-sdk/commit/5396ac38eabb1e3d9c26a20cfeafc4b74a147590))
* **internal:** fix MCP cloudflare worker initialization ([f5f4275](https://github.com/synapseops/graphor-typescript-sdk/commit/f5f427594793fc9841db0a73ab14dbb9626c2353))
* **internal:** more robust bootstrap script ([63a3c2e](https://github.com/synapseops/graphor-typescript-sdk/commit/63a3c2eaf8aeedcac0a4c3170f9a322fde85ce4b))
* **internal:** show error causes in MCP servers when running in local mode ([86b4b4a](https://github.com/synapseops/graphor-typescript-sdk/commit/86b4b4ae0e88f2ef824036afe15958e2d67fbedd))
* **internal:** update docs ordering ([d7b4f2d](https://github.com/synapseops/graphor-typescript-sdk/commit/d7b4f2d42bccb67b755944a515a187215adf16e6))
* **mcp-server:** increase local docs search result count from 5 to 10 ([299b837](https://github.com/synapseops/graphor-typescript-sdk/commit/299b83778e49d3f83d5aef0d8580e90116212155))
* restructure docs search code ([b32decb](https://github.com/synapseops/graphor-typescript-sdk/commit/b32decb404548b73340aab88f6862c7d377a0430))


### Documentation

* update examples ([a9af2da](https://github.com/synapseops/graphor-typescript-sdk/commit/a9af2da26407f12effcb2623200f15156386fede))
* update http mcp docs ([784a240](https://github.com/synapseops/graphor-typescript-sdk/commit/784a240e877b952e9010089a1a909df5bdf65a6b))

## 0.18.0 (2026-04-07)

Full Changelog: [v0.17.0...v0.18.0](https://github.com/synapseops/graphor-typescript-sdk/compare/v0.17.0...v0.18.0)

### Features

* **api:** api update ([13931d5](https://github.com/synapseops/graphor-typescript-sdk/commit/13931d5fcedcac214f16126f7ca38d2f43808095))


### Chores

* **internal:** fix MCP server import ordering ([ad09a0c](https://github.com/synapseops/graphor-typescript-sdk/commit/ad09a0c7d01391008f1d6ac789d6981e00436e71))

## 0.17.0 (2026-04-06)

Full Changelog: [v0.16.0...v0.17.0](https://github.com/synapseops/graphor-typescript-sdk/compare/v0.16.0...v0.17.0)

### Features

* **api:** api update ([633efd0](https://github.com/synapseops/graphor-typescript-sdk/commit/633efd029bea165dd78f5e93bef5418d1a84181a))


### Chores

* **mcp-server:** log client info ([6ee0800](https://github.com/synapseops/graphor-typescript-sdk/commit/6ee0800ef3c7d7e5ec780311cd13b5717c0b5a7e))

## 0.16.0 (2026-04-02)

Full Changelog: [v0.15.1...v0.16.0](https://github.com/synapseops/graphor-typescript-sdk/compare/v0.15.1...v0.16.0)

### Features

* **api:** api update ([3bbead8](https://github.com/synapseops/graphor-typescript-sdk/commit/3bbead839fa8fc9701646c44c5656c48a02cddb6))


### Bug Fixes

* **internal:** gitignore generated `oidc` dir ([6485e2f](https://github.com/synapseops/graphor-typescript-sdk/commit/6485e2f04cfe58e1af41d98c5d39532b93ef1818))
* **mcp:** bump agents version in cloudflare worker MCP servers ([02452e5](https://github.com/synapseops/graphor-typescript-sdk/commit/02452e5e7f9cb4997dfd1e17442711f8af84b838))


### Chores

* **ci:** escape input path in publish-npm workflow ([9bae640](https://github.com/synapseops/graphor-typescript-sdk/commit/9bae64025d668996b9d2716536a65fae32b71b19))
* **ci:** skip lint on metadata-only changes ([cc4f70b](https://github.com/synapseops/graphor-typescript-sdk/commit/cc4f70bfba694ecc0060743fe2979e917a4bf182))
* **internal:** fix MCP server TS errors that occur with required client options ([9b97b9b](https://github.com/synapseops/graphor-typescript-sdk/commit/9b97b9b4bed48398461f579f3d22a26bf3baeb9c))
* **internal:** improve local docs search for MCP servers ([f2565fe](https://github.com/synapseops/graphor-typescript-sdk/commit/f2565fe317cd406af863e22f30f2d19296a52f76))
* **internal:** improve local docs search for MCP servers ([9a93e1c](https://github.com/synapseops/graphor-typescript-sdk/commit/9a93e1c7f57015d98af81ec38946e6363dc65fc0))
* **internal:** support custom-instructions-path flag in MCP servers ([5a0a60a](https://github.com/synapseops/graphor-typescript-sdk/commit/5a0a60ae4ab75a9c88412ac8ec942f667e55559b))
* **internal:** support local docs search in MCP servers ([79685bb](https://github.com/synapseops/graphor-typescript-sdk/commit/79685bb4ac5b9d68635bbb31140726d8915fea38))
* **internal:** support type annotations when running MCP in local execution mode ([2d014bb](https://github.com/synapseops/graphor-typescript-sdk/commit/2d014bbb50ee8ce5ac81d7c6dcfe16b72768419b))
* **internal:** support x-stainless-mcp-client-permissions headers in MCP servers ([f44b21c](https://github.com/synapseops/graphor-typescript-sdk/commit/f44b21c304a5cb8c9c957a5e080b972c3a38af2b))
* **internal:** tweak CI branches ([1f89c57](https://github.com/synapseops/graphor-typescript-sdk/commit/1f89c57930375be7c9e2fa31fb9abae7834c57f7))
* **internal:** update gitignore ([2c5d96d](https://github.com/synapseops/graphor-typescript-sdk/commit/2c5d96d12988d13962639aa7c9201e4ba60fe444))
* **mcp-server:** add support for session id, forward client info ([d64b4d5](https://github.com/synapseops/graphor-typescript-sdk/commit/d64b4d5fbece160c9ebfb09b0562ab4c15c217e9))
* update SDK settings ([e86ed48](https://github.com/synapseops/graphor-typescript-sdk/commit/e86ed4805acc884434cce240510745d1d4f772e1))

## 0.4.3 (2026-02-10)

Full Changelog: [v0.4.2...v0.4.3](https://github.com/synapseops/graphor-typescript-sdk/compare/v0.4.2...v0.4.3)

### Documentation

* **readme:** update ([153c368](https://github.com/synapseops/graphor-typescript-sdk/commit/153c368be44e84d4b245e9a2b036b18ffd5d7604))

## 0.4.2 (2026-02-10)

Full Changelog: [v0.0.1...v0.4.2](https://github.com/synapseops/graphor-typescript-sdk/compare/v0.0.1...v0.4.2)

### Features

* **api:** api update ([0f686b0](https://github.com/synapseops/graphor-typescript-sdk/commit/0f686b0bd56368415eb50b140a8c14bb337f0b38))
* **api:** api update ([f11be93](https://github.com/synapseops/graphor-typescript-sdk/commit/f11be9365691e89aad88d54c9fa5d4e11ed9f7cd))
* **api:** api update ([d32277d](https://github.com/synapseops/graphor-typescript-sdk/commit/d32277ddb7fdaf1eb85ed18780a5bafcc033fd1c))
* **api:** api update ([5ad42fd](https://github.com/synapseops/graphor-typescript-sdk/commit/5ad42fde9cb0162dd29758dfd820fcec62d192b8))
* **api:** manual updates ([25ea06d](https://github.com/synapseops/graphor-typescript-sdk/commit/25ea06d24da0bb21e0c78594fcd31bcd29cd98bf))
* **api:** manual updates ([a783c74](https://github.com/synapseops/graphor-typescript-sdk/commit/a783c74a9b59a8f35da65281129fa4df3dfcf2d1))
* **api:** manual updates ([1f997a8](https://github.com/synapseops/graphor-typescript-sdk/commit/1f997a8e571bd09556858368adfc5d0084712189))
* **api:** manual updates ([8e982cb](https://github.com/synapseops/graphor-typescript-sdk/commit/8e982cb5568ec0bac99339b768dc1fb4b50c5d64))


### Bug Fixes

* **client:** avoid memory leak with abort signals ([15e14bd](https://github.com/synapseops/graphor-typescript-sdk/commit/15e14bd243787944a5fe5421a88b1e2de8403840))


### Chores

* **ci:** upgrade `actions/github-script` ([b77f1ee](https://github.com/synapseops/graphor-typescript-sdk/commit/b77f1ee991cd4a12fc66783f92d80948389d265a))
* **client:** do not parse responses with empty content-length ([b91e45d](https://github.com/synapseops/graphor-typescript-sdk/commit/b91e45de2e60f565abd800aa72d77b1c86317590))
* configure new SDK language ([f078283](https://github.com/synapseops/graphor-typescript-sdk/commit/f07828334f19fdf42304cb3da859d4fc4bb48f01))
* configure new SDK language ([da4ce18](https://github.com/synapseops/graphor-typescript-sdk/commit/da4ce1872ff957d203ed135c297d693a28a18309))
* **internal:** update `actions/checkout` version ([39004f9](https://github.com/synapseops/graphor-typescript-sdk/commit/39004f98547edfcba6aeee3f57a731ab4e9d7c19))
* **internal:** update lock file ([fd16cec](https://github.com/synapseops/graphor-typescript-sdk/commit/fd16cece35d8b7d1acb4c383c4ce8f13deb358fa))
* **internal:** upgrade babel, qs, js-yaml ([b79e597](https://github.com/synapseops/graphor-typescript-sdk/commit/b79e597c30e17c90b1825189d5d1ece9f924403b))
* **internal:** upgrade brace-expansion and @babel/helpers ([647d7af](https://github.com/synapseops/graphor-typescript-sdk/commit/647d7af3bdfb9304a08025bf34f2639d38aece54))
* sync repo ([392f73f](https://github.com/synapseops/graphor-typescript-sdk/commit/392f73f00e137758492cbc146fb883ca9015eb70))
* sync repo ([9a78c9d](https://github.com/synapseops/graphor-typescript-sdk/commit/9a78c9d4fcd6c9e43e77e229162788adaa662fa0))
* update SDK settings ([2bdc306](https://github.com/synapseops/graphor-typescript-sdk/commit/2bdc3062b283ef55e183276074c386f60557e4d0))
* update SDK settings ([31015b6](https://github.com/synapseops/graphor-typescript-sdk/commit/31015b63cac9e20bccefe35ecbc30f13d181e565))
* update SDK settings ([970a15b](https://github.com/synapseops/graphor-typescript-sdk/commit/970a15b9c0e93eb9d1887c7f55e9219b46aa928d))
* update SDK settings ([22390b1](https://github.com/synapseops/graphor-typescript-sdk/commit/22390b100985f7ad43ab15d444ce6da5738f6958))
* update SDK settings ([4d361ac](https://github.com/synapseops/graphor-typescript-sdk/commit/4d361acab60cca536b3528cc696ebdf82c614437))
* update SDK settings ([73a01be](https://github.com/synapseops/graphor-typescript-sdk/commit/73a01be740cf289e84cb40b4451ae5f2fdd10d87))


### Documentation

* **readme:** update ([dded427](https://github.com/synapseops/graphor-typescript-sdk/commit/dded42711e175b45ee3916ec13a8640d82aa93c7))
