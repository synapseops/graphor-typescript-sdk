import Graphor, { ClientOptions } from 'graphor';
import { asErrorResult, asTextContentResult, McpTool, ToolCallResult } from './types';

/**
 * For a server whose users connect an application to their account instead of giving an API key. Such a
 * connection reaches one or more projects, may only read, and can be ended by its user at any time.
 */

export const PROJECT_HEADER = 'X-Graphor-Project';

/** What a refused connection tells the model, by the API's code. The last word is always the user's next step. */
const REFUSALS: Record<string, string> = {
  'connection.revoked': 'This connection was ended in Graphor. Connect again.',
  'connection.unknown': 'This connection was ended in Graphor. Connect again.',
  'connection.project_gone': 'The project of this connection no longer exists. Connect again.',
  'connection.project_required':
    'Say which project this is for: call list_projects and pass its id as project_id.',
  'connection.project_not_granted':
    'This connection cannot use that project. Call list_projects to see the ones it can use.',
  'connection.read_only':
    'This connection can only read. To change data, the user connects again and allows changes.',
};

/** The answers after which the connection never works again. */
const ENDED = new Set(['connection.revoked', 'connection.unknown']);

export type ConnectionRefusal = { code: string; message: string };

async function refusalOf(response: Response): Promise<ConnectionRefusal | undefined> {
  if (response.status !== 400 && response.status !== 401 && response.status !== 403) return undefined;
  try {
    const code = ((await response.clone().json()) as { code?: unknown } | null)?.code;
    if (typeof code !== 'string' || !Object.hasOwn(REFUSALS, code)) return undefined;
    // Only a 401 ends a connection: the same code under another status is not that answer.
    if (ENDED.has(code) && response.status !== 401) return undefined;
    return { code, message: REFUSALS[code]! };
  } catch {
    return undefined;
  }
}

/**
 * The client's `fetch`, which also notes that the API refused the connection. The tools word their own
 * errors and lose the code, so it is read here, once for all of them.
 */
export function watchRefusals(
  fetch: NonNullable<ClientOptions['fetch']>,
  onRefusal: (refusal: ConnectionRefusal, ended: boolean) => void,
): NonNullable<ClientOptions['fetch']> {
  return async (url, init) => {
    const response = await fetch(url, init);
    const refusal = await refusalOf(response);
    if (refusal) onRefusal(refusal, ENDED.has(refusal.code));
    return response;
  };
}

type Grant = { access?: unknown; projects?: unknown };

type Project = { id: string; name: string };

async function projectsOf(
  client: Graphor,
  signal?: AbortSignal,
): Promise<{ access: unknown; projects: Project[] }> {
  const grant = await client.get<Grant>('/connection', signal ? { signal } : {});
  const projects = Array.isArray(grant.projects) ? (grant.projects as Project[]) : [];
  return { access: grant.access, projects: projects.map(({ id, name }) => ({ id, name })) };
}

export const listProjectsTool: McpTool = {
  metadata: {
    resource: 'connection',
    operation: 'read',
    tags: ['projects'],
    httpMethod: 'get',
    httpPath: '/connection',
  },
  tool: {
    name: 'list_projects',
    annotations: { title: 'List projects', readOnlyHint: true, destructiveHint: false, openWorldHint: false },
    description:
      'List the projects this connection can use, with their ids. Every other tool needs one as project_id. ' +
      'If it is not clear which project the user means, ask.',
    inputSchema: { type: 'object', properties: {} },
  },
  handler: async (client, _args, context) => asTextContentResult(await projectsOf(client, context?.signal)),
};

/** The id as a header can carry it; anything else is no id. */
export function projectIdOf(value: string): string | undefined {
  const id = value.trim();
  return /^[\x21-\x7e]{1,100}$/.test(id) ? id : undefined;
}

const PROJECT_ID = { type: 'string', description: "The project's id, from list_projects." } as const;

/** The same tool with a required `project_id`. */
export function withProjectId(mcpTool: McpTool): McpTool {
  const { inputSchema } = mcpTool.tool;
  return {
    ...mcpTool,
    tool: {
      ...mcpTool.tool,
      inputSchema: {
        ...inputSchema,
        properties: { project_id: PROJECT_ID, ...inputSchema.properties },
        required: ['project_id', ...(inputSchema.required ?? [])],
      },
    },
  };
}

/** The answer to a call that names no project: the projects to choose from, never a guess. */
export async function askForProject(client: Graphor, signal?: AbortSignal): Promise<ToolCallResult> {
  const { projects } = await projectsOf(client, signal);
  return asErrorResult(
    'project_id is required. Choose one of these projects, or ask the user which one they mean:\n' +
      JSON.stringify(projects, null, 2),
  );
}

/**
 * The result with its project named. Ids work only in their own project, and two answers mislead when the
 * project is wrong: a build that is not there is "still in progress", and a conversation that is not there
 * is started anew.
 */
export function namingProject(result: ToolCallResult, projectId: string): ToolCallResult {
  return {
    ...result,
    content: [
      ...result.content,
      {
        type: 'text',
        text: `project_id: ${projectId}. Ids in this answer belong to this project, and ids of another project are not found in it.`,
      },
    ],
  };
}
