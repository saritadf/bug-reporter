import type { OpenBugReporterOptions } from './types';
export declare const OPEN_BUG_REPORTER_EVENT = "bug-reporter:open";
export type OpenBugReporterDetail = {
    channel: string | null;
    captureScreenshot: boolean;
};
/** Opens the reporter from anywhere (button, shortcut, shake gesture). BugReporterHost must be mounted. */
export declare function openBugReporter(options?: OpenBugReporterOptions): void;
