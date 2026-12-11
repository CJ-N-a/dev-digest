/** The only output channel of this package: stdout is reserved for the MCP protocol. */
export function log(message: string): void {
  process.stderr.write(`[devdigest-mcp] ${message}\n`);
}
