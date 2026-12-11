/**
 * In-place confirmation for destructive actions: the first tap arms the button (its label changes),
 * a second tap within 3 s runs the action. No blocking dialog stacked over the sheet.
 */
export declare function useConfirmTap(action: () => void): {
    armed: boolean;
    tap: () => void;
    disarm: () => void;
};
