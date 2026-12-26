// esbuild writes this module when packaging the local HTTP runtime.
declare module '*/.local/desktop/backend.mjs' {
  export const listening: typeof import('../server/index').listening
  export const desktopToken: typeof import('../server/index').desktopToken
  export const unavailableProjects: typeof import('../server/index').unavailableProjects
}
