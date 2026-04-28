import { z } from 'zod';

export const scanInputSchema = z.object({
  target: z.string().min(1, 'Target is required').trim(),
  type: z.enum(['user', 'group']),
});

export type ScanInput = z.infer<typeof scanInputSchema>;
