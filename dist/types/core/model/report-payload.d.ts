/**
 * Builds the wire payload for POST /api/bug-report.
 * The Slack text format is parsed by the fixer bot (ai-bot/fixer_bot/config.py): keep the
 * "*Summary*", "*Steps to reproduce*", "*Expected*", "*Actual*", "*Environment*" and "*AI fix:*" lines stable.
 */
import type { BugReporterContext, BugSeverity } from '../types';
import type { BugReportDraft } from './draft';
export type ReportEnvironment = {
    pagePath: string;
    viewport: {
        width: number;
        height: number;
    };
    defaultArea: string;
};
export type BugFixMeta = {
    summary: string;
    steps: string;
    expected: string;
    actual: string;
    extraContext: string;
    page: string;
    area: string;
    issueType: string;
    acceptanceCriteria: string[];
    evidence: {
        screenshots: number;
        useScreenshotsForAi: boolean;
    };
    aiProvider: 'openai' | '';
    aiTier: string;
    aiModel?: string;
    aiUseScreenshots: boolean;
    severity: BugSeverity;
};
export type BugReportWirePayload = {
    project: string;
    title: string;
    summary: string;
    description: string;
    issueType: string;
    channel?: string;
    requestAiFix: boolean;
    bugFixMeta: BugFixMeta;
    screenshotDataUrls: string[];
};
export declare function areaForPath(pagePath: string, defaultArea: string): string;
export declare function formatNumberedSteps(steps: string): string;
export declare function buildReportPayload(project: string, draft: BugReportDraft, context: BugReporterContext, env: ReportEnvironment, channel?: string): BugReportWirePayload;
