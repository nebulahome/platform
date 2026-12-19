/**
 * What a multi-entity action or scene does when one member fails.
 */
import { z } from 'zod';

/** What happens when one member fails: leave what succeeded, or undo it. */
export const ON_FAILURE = ['partial', 'rollback'] as const;

/** How a partial failure is handled. */
export type OnFailure = (typeof ON_FAILURE)[number];

/** Validates an {@link OnFailure} mode. */
export const onFailureSchema = z.enum(ON_FAILURE);
