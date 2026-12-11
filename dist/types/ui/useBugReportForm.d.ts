import { type BugReportDraft } from '../core/model/draft';
import type { BugReporterUser } from '../core/types';
export declare function inferReporter(reporters: readonly string[], user: BugReporterUser): string;
export type DraftValidationError = 'summary' | 'steps' | 'expected' | 'actual';
/** First missing required field, in reading order. */
export declare function validateDraft(draft: BugReportDraft): DraftValidationError | null;
/** Draft state that survives minimizing: loaded on open, persisted on every change. */
export declare function useBugReportForm(options: {
    isOpen: boolean;
    reporters: readonly string[];
    user: BugReporterUser;
    initialScreenshot: string;
}): {
    draft: BugReportDraft | null;
    update: (patch: Partial<BugReportDraft>) => void;
};
