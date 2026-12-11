import { type ReactNode } from 'react';
export type SegmentedOption<T extends string> = {
    value: T;
    label: string;
    icon?: ReactNode;
    /** Semantic token (CSS color value) used for the selected state and icon. */
    accent?: string;
};
type SegmentedControlProps<T extends string> = {
    id: string;
    value: T;
    options: ReadonlyArray<SegmentedOption<T>>;
    onChange: (value: T) => void;
    ariaLabelledBy: string;
    /** Narrowest option width in rem; options wrap into more rows below it. */
    minItemRem?: number;
};
/** Radio-group semantics with roving focus (WAI-ARIA radio group pattern). */
export declare function SegmentedControl<T extends string>({ id, value, options, onChange, ariaLabelledBy, minItemRem }: SegmentedControlProps<T>): import("react").JSX.Element;
export {};
