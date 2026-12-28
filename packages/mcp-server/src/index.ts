#!/usr/bin/env node

import { selectTools } from './server';
import { parseCLIOptions } from './options';
import { launchStdioServer } from './stdio';

async function main() {
  parseOptionsOrError();

  const selectedTools = selectTools();

  console.error(
    `MCP Server starting with ${selectedTools.length} tools:`,
    selectedTools.map((e) => e.tool.name),
  );

  await launchStdioServer();
}

if (require.main === module) {
  main().catch((error) => {
    console.error('Fatal error in main():', error);
    process.exit(1);
  });
}

function parseOptionsOrError() {
  try {
    return parseCLIOptions();
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
}
