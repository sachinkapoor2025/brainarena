/**
 * Cognito refresh-session revocation is a later AWS API call.
 * This port is not connected. Application-session revoke does not call it
 * and does not store a refresh token.
 */
export interface CognitoRefreshSessionPort {
  readonly connected: false;
  revokeOriginSession(input: {
    readonly subject: string;
    readonly originJti: string;
  }): Promise<"not_connected">;
}

export function disconnectedCognitoRefreshSessionPort(): CognitoRefreshSessionPort {
  return {
    connected: false,
    revokeOriginSession() {
      return Promise.resolve("not_connected");
    },
  };
}
