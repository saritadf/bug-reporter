import { type PointerEvent } from 'react';
/**
 * Swipe-down-to-dismiss for the bottom sheet (phones only). Bound to the grabber + header zone so
 * scrolling the form never fights the gesture. The minimize button stays as the tap alternative.
 */
export declare function useSheetDrag(onDismiss: () => void): {
    offset: number;
    phase: "idle" | "dragging" | "settling";
    onSettled: () => void;
    handlers: {
        onPointerDown: (event: PointerEvent<HTMLElement>) => void;
        onPointerMove: (event: PointerEvent<HTMLElement>) => void;
        onPointerUp: (event: PointerEvent<HTMLElement>) => void;
        onPointerCancel: (event: PointerEvent<HTMLElement>) => void;
    };
};
