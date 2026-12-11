/**
 * Public contract of the bug reporter. A host app (React or plain HTML) supplies a BugReporterConfig;
 * the widget never imports host modules, so the same code runs in every project.
 */
export type BugSeverity = 'critical' | 'high' | 'medium' | 'low';
export type BugIssueType = 'Functionality' | 'Design / UX';
export type AiFixTier = 'easy' | 'medium' | 'complex';
export type BugReporterLocale = 'es' | 'en';
/** i18next-compatible override: `key` is `bug_reporter.<name>`, `defaultValue` the built-in text. */
export type BugReporterTranslate = (key: string, defaultValue: string, vars?: Record<string, string | number>) => string;
/** Outcome feedback (haptics/sound) the host maps to its own system. */
export type BugReporterFeedback = 'success' | 'error' | 'destructive';
/** Environment snapshot attached to every report (rendered as "• label: value" in Slack). */
export type BugReporterContext = {
    user?: {
        id?: string | null;
        email?: string | null;
        displayName?: string | null;
    };
    details?: ReadonlyArray<{
        label: string;
        value: string;
    }>;
};
export type BugReporterUser = NonNullable<BugReporterContext['user']>;
export type BugReportSample = {
    summary: string;
    steps: string;
    expected: string;
    actual: string;
};
export type BugReporterConfig = {
    /** Project id registered in the shared service (table bug_reporter.projects). */
    project: string;
    /** Base URL of the shared service, e.g. "https://bug-reporter-0125.vercel.app". null disables sending. */
    serviceUrl: string | null;
    /** Built-in copy language. Default "es". */
    locale?: BugReporterLocale;
    /** Optional per-string override (e.g. the host's i18next `t`). */
    translate?: BugReporterTranslate;
    /** Environment details; a function is read when the report is sent. */
    context?: BugReporterContext | (() => BugReporterContext);
    /** Reporter names offered in the form. Empty or omitted hides the picker. */
    reporters?: readonly string[];
    /** Area label when the page path does not map to a known one. Default "App". */
    defaultArea?: string;
    /** Page label for the report. Default: location.pathname + location.search. */
    getPagePath?: () => string;
    /** Element captured for the automatic screenshot. Default: the whole document body. */
    captureRootElementId?: string;
    /** Fixer bot health URL, pinged to wake it when an AI fix is selected. */
    fixerBotHealthUrl?: string;
    privacy?: {
        notice: string;
        policyUrl?: string;
        policyLabel: string;
    };
    /** "Fill test bug" content, shown only when `showSampleReport` is true. */
    sampleReport?: BugReportSample;
    showSampleReport?: boolean;
    /** Haptic/sound hook for outcomes. */
    onFeedback?: (feedback: BugReporterFeedback) => void;
};
export type OpenBugReporterOptions = {
    /**
     * Slack channel alias for this report, resolved by the service through the project's channel
     * allowlist. Omit to route by issue type.
     */
    channel?: string;
    /** Capture the current screen when no draft exists. Default true. */
    captureScreenshot?: boolean;
};
