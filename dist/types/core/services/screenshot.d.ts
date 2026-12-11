/**
 * Screenshot sources: an in-page DOM snapshot (no permission prompt), the browser screen-capture
 * API as fallback, file upload and clipboard paste.
 */
export type ScreenshotErrorCode = 'capture_failed' | 'not_image' | 'too_large' | 'read_failed';
/** Typed failure; the UI maps `code` to localized copy. */
export declare class ScreenshotError extends Error {
    readonly code: ScreenshotErrorCode;
    constructor(code: ScreenshotErrorCode, message: string);
}
/** Snapshot of `rootElementId` (default: the body) rendered through an SVG foreignObject. */
export declare function captureAppView(rootElementId?: string): Promise<string>;
export declare function captureScreen(): Promise<string>;
export declare function readImageBlob(blob: Blob): Promise<string>;
/** Returns null when the clipboard holds no image or access is denied. */
export declare function readClipboardImage(): Promise<string | null>;
