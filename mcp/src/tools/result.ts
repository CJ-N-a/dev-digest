import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';

/** Compact success result: structuredContent plus the same data as one-line JSON text. */
export function okResult<T extends Record<string, unknown>>(data: T): CallToolResult {
  return { structuredContent: data, content: [{ type: 'text', text: JSON.stringify(data) }] };
}
