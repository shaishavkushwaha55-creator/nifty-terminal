// The few names of Cloudflare's runtime that worker.ts uses.
declare module 'cloudflare:workers' {
  export class DurableObject<E = unknown> { constructor(ctx: DurableState, env: E); protected ctx: DurableState; protected env: E }
  export interface DurableState { storage: { sql: { exec(text: string, ...values: unknown[]): Iterable<Record<string, unknown>> }; setAlarm(ms: number): Promise<void> } }
}
