/**
 * Type definitions for TapTap MCP Server
 */

import { Tool } from '@modelcontextprotocol/sdk/types.js';

export type { MacToken } from '../../../../src/shared/types.js';

// ============================================================================
// Context Types - 已移至 context.ts
// ============================================================================
export type { AppContext, SessionContext, TokenSource } from './context.js';
export { getTokenSourceLabel } from './context.js';

// ============================================================================
// Log Types - 日志相关类型（无外部依赖，Server 和 Proxy 共用）
// ============================================================================
export type { LogLevel, LogConfig } from './log.js';
export { LOG_LEVEL_PRIORITY } from './log.js';

// 前向声明
import type { ResolvedContext as RC } from './context.js';

/**
 * Extra capabilities passed to tool handlers
 * Separated from ResolvedContext to keep business context clean from transport-layer concerns
 */
export interface ToolCallExtra {
  /** Send progress notification (only effective when client requested a progressToken) */
  sendProgress?: (progress: number, total?: number, message?: string) => Promise<void>;
}

/**
 * Tool Registration Interface
 * Combines tool definition and handler in a single object
 */
export interface ToolRegistration<T = any> {
  /** MCP Tool definition (JSON Schema) */
  definition: Tool;

  /** Tool handler function - 接受 ResolvedContext 和可选的 ToolCallExtra */
  handler: (args: T, context: RC, extra?: ToolCallExtra) => Promise<string>;

  /** Whether this tool requires authentication */
  requiresAuth?: boolean;
}

/**
 * Resource Registration Interface
 * Combines resource definition and handler in a single object
 */
export interface ResourceRegistration {
  /** Resource URI */
  uri: string;

  /** Resource name */
  name: string;

  /** Resource description */
  description?: string;

  /** MIME type */
  mimeType?: string;

  /** Resource handler function */
  handler: (args?: any) => Promise<string>;
}

/**
 * Prompt Registration Interface
 * Combines prompt definition and handler in a single object
 */
export interface PromptRegistration {
  /** Prompt name */
  name: string;

  /** Prompt description */
  description?: string;

  /** Prompt arguments */
  arguments?: Array<{
    name: string;
    description?: string;
    required?: boolean;
  }>;

  /** Prompt handler function */
  handler: (args?: any) => Promise<{
    messages: Array<{
      role: string;
      content: {
        type: string;
        text: string;
      };
    }>;
  }>;
}

/**
 * Feature Module Interface
 * Represents a complete feature module with tools, resources, and prompts
 */
export interface FeatureModule {
  /** Module name */
  name: string;

  /** Tools provided by this module */
  tools: ToolRegistration[];

  /** Resources provided by this module */
  resources: ResourceRegistration[];

  /** Prompts provided by this module (optional) */
  prompts?: PromptRegistration[];
}
