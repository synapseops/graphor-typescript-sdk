import yargs from 'yargs';
import { hideBin } from 'yargs/helpers';

const NO_HTTP =
  'The HTTP mode ended in version 0.31. Connect to the hosted server at https://mcp.graphor.workers.dev/mcp, ' +
  'or run this package without --transport, over stdio.';

/** The server has one transport, stdio. The option stays so that configurations that name it go on working. */
export function parseCLIOptions(): { transport: 'stdio' } {
  const { transport } = yargs(hideBin(process.argv))
    .option('transport', { type: 'string', default: 'stdio', description: 'What transport to use: stdio' })
    .env('MCP_SERVER')
    .version(true)
    .help()
    .parseSync();

  if (transport === 'http') throw new Error(NO_HTTP);
  if (transport !== 'stdio') throw new Error(`Unknown transport: ${transport}. Use stdio.`);
  return { transport };
}
