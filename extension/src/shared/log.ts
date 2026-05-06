const PREFIX = "[note-rm]";

export const log = {
  info(...args: unknown[]) {
    console.log(PREFIX, ...args);
  },
  warn(...args: unknown[]) {
    console.warn(PREFIX, ...args);
  },
  error(...args: unknown[]) {
    console.error(PREFIX, ...args);
  },
};

export function installGlobalErrorHandlers(scope: string) {
  const tag = `${PREFIX}[${scope}]`;

  const target: EventTarget = typeof window !== "undefined" ? window : self;

  target.addEventListener("error", (event) => {
    const e = event as ErrorEvent;
    console.error(
      tag,
      "uncaught error",
      e.message,
      e.filename ? `${e.filename}:${e.lineno}:${e.colno}` : "",
      e.error
    );
  });

  target.addEventListener("unhandledrejection", (event) => {
    const e = event as PromiseRejectionEvent;
    console.error(tag, "unhandled promise rejection", e.reason);
  });
}
