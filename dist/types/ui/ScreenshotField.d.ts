type ScreenshotFieldProps = {
    screenshots: string[];
    onChange: (screenshots: string[]) => void;
    onError: (message: string) => void;
    /** Index of the screenshot shown full size, or null. Rendered by the dialog (no nested modal). */
    onPreview: (index: number) => void;
    captureRootElementId?: string;
    isPreparing: boolean;
    disabled: boolean;
};
export declare function ScreenshotField({ screenshots, onChange, onError, onPreview, captureRootElementId, isPreparing, disabled }: ScreenshotFieldProps): import("react").JSX.Element;
export {};
