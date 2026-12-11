import type { BugReporterConfig } from '../core/types';
/** Listens for openBugReporter() and renders the modal. Shared by the React and standalone builds. */
export declare function BugReporterRoot({ config }: {
    config: BugReporterConfig;
}): import("react").JSX.Element;
