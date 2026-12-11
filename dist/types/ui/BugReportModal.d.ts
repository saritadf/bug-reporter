import type { BugReporterConfig } from '../core/types';
type BugReportModalProps = {
    config: BugReporterConfig;
    isOpen: boolean;
    onClose: () => void;
    channel: string | null;
    initialScreenshot: string;
    isPreparingScreenshot: boolean;
};
export declare function BugReportModal({ config, isOpen, onClose, channel, initialScreenshot, isPreparingScreenshot }: BugReportModalProps): import("react").JSX.Element | null;
export {};
