/**
 * In-progress report, kept in sessionStorage so minimizing the modal never loses work.
 * Screenshots are data URLs: sessionStorage (not localStorage) keeps them out of long-term quota.
 */
import type { BugIssueType, BugSeverity } from '../types';
import { type AiModelId } from './ai-models';
export declare const DRAFT_CHANGED_EVENT = "bug-reporter:draft-changed";
export type BugReportDraft = {
    reporter: string;
    issueType: BugIssueType;
    severity: BugSeverity;
    summary: string;
    steps: string;
    expected: string;
    actual: string;
    extraContext: string;
    screenshots: string[];
    aiModel: AiModelId | null;
    aiUseScreenshots: boolean;
};
export declare function createEmptyDraft(reporter: string): BugReportDraft;
/** A steps field holding only "1." / "2." prefixes counts as empty. */
export declare function hasMeaningfulSteps(steps: string): boolean;
export declare function isDraftEmpty(draft: BugReportDraft): boolean;
export declare function readDraft(fallbackReporter: string): BugReportDraft | null;
export declare function hasDraft(): boolean;
export declare function writeDraft(draft: BugReportDraft): void;
export declare function clearDraft(): void;
