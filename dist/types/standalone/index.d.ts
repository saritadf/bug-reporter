import type { BugReporterConfig, OpenBugReporterOptions } from '../core/types';
declare function init(config: BugReporterConfig): void;
declare function destroy(): void;
declare function open(options?: OpenBugReporterOptions): void;
/** Calls `listener` now and whenever a minimized draft appears or disappears. */
declare function onDraftChange(listener: (hasDraft: boolean) => void): () => void;
export { destroy, init, onDraftChange, open };
