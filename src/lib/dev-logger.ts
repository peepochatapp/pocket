type LogArgs = unknown[]

function noop(..._args: LogArgs) {}

export const devChatLogger = {
  debug: noop,
  debugLazy: (_fn: () => LogArgs) => {},
  warn: noop,
  error: noop,
}

export function isDevIrcLoggingEnabled(): boolean {
  return false
}
