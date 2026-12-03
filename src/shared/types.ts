/**
 * Shared type definitions
 *
 * 只放 Web 端与旧版 Open API MCP 都需要的基础类型，不依赖任何业务模块。
 */

/**
 * MAC Token interface
 * Used for MAC (Message Authentication Code) Token authentication
 */
export interface MacToken {
  /** mac_key id, The key identifier */
  kid: string;

  /** Token type, such as "mac" */
  token_type: string;

  /** mac key */
  mac_key: string;

  /** mac algorithm name, such as "hmac-sha-1" */
  mac_algorithm: string;

  /**
   * Preserve the full OAuth token payload from TapTap.
   *
   * Current MCP logic only requires the MAC fields above, but some agent/DC
   * capabilities may also rely on extra token fields returned during OAuth.
   */
  [key: string]: unknown;
}
