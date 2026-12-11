import type { ButtonHTMLAttributes, ReactNode } from 'react';
type BugReporterButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'onClick' | 'type' | 'children'> & {
    /**
     * Slack channel alias this button reports to, e.g. "design". Must exist in the project's channel
     * map in the service; omit to route by issue type (or the project's default channel).
     */
    channel?: string;
    /** Capture the current screen on open (when there is no draft). Default true. */
    captureScreenshot?: boolean;
    /** Runs before opening, e.g. to close the menu that holds the button so it is not captured. */
    onBeforeOpen?: () => void;
    children: ReactNode;
};
export declare function BugReporterButton({ channel, captureScreenshot, onBeforeOpen, children, ...buttonProps }: BugReporterButtonProps): import("react").JSX.Element;
export {};
