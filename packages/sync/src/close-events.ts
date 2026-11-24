export interface CloseEvent {
  readonly code: number;
  readonly reason: string;
}

export const ServerShutdown = { code: 1001, reason: "Server Shutting Down" } as const satisfies CloseEvent;
export const MessageTooBig = { code: 1009, reason: "Message Too Big" } as const satisfies CloseEvent;
export const InternalError = { code: 1011, reason: "Internal Error" } as const satisfies CloseEvent;
export const ResetConnection = { code: 4205, reason: "Reset Connection" } as const satisfies CloseEvent;
export const Unauthorized = { code: 4401, reason: "Unauthorized" } as const satisfies CloseEvent;
export const Forbidden = { code: 4403, reason: "Forbidden" } as const satisfies CloseEvent;
export const ConnectionTimeout = { code: 4408, reason: "Connection Timeout" } as const satisfies CloseEvent;
