import type { z } from 'zod';

export interface LlmClient {
  completeJson<T>(o: { system: string; user: string; schema: z.ZodType<T> }): Promise<T>;
}
