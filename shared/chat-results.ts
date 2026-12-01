import { z } from 'zod';
import { moduleReferenceInputSchema } from './references';

export const MAX_CHAT_RESULTS = 50;
const locatorSchema = z.record(z.string().min(1).max(80), z.union([z.string().max(1024), z.number().finite(), z.boolean()]))
  .refine(locator => Object.keys(locator).length <= 16 && JSON.stringify(locator).length <= 4096);

/** Only the owner of the invoked tool can supply the identity and optional reopening data. */
export const moduleResultReferenceSchema = moduleReferenceInputSchema.omit({ moduleId: true }).extend({
  title: z.string().trim().min(1).max(300),
  description: z.string().max(500).optional(),
  locator: locatorSchema.optional()
}).strict();
export const chatResultReferenceSchema = moduleResultReferenceSchema.extend({
  moduleId: moduleReferenceInputSchema.shape.moduleId, key: z.uuid()
});
export type ChatResultReference = z.infer<typeof chatResultReferenceSchema>;
export const chatResultsSchema = z.array(chatResultReferenceSchema).max(MAX_CHAT_RESULTS)
  .refine(items => new Set(items.map(item => item.key)).size === items.length);
export const openChatResultSchema = z.object({
  sessionId: z.string().min(1).max(128), messageId: z.string().min(1).max(128), key: z.uuid()
}).strict();
export type OpenChatResultRequest = z.infer<typeof openChatResultSchema>;

export function resultHref(key: string) { return `ovd-result:${key}`; }
export function isResultHref(value: string) { return /^ovd-result:[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/.test(value); }
