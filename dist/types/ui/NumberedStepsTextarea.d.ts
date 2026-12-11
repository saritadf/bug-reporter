type NumberedStepsTextareaProps = {
    id: string;
    /** Raw steps, one per line, without numbers. */
    value: string;
    onChange: (value: string) => void;
    placeholder: string;
};
/** Textarea that keeps "1. 2. 3." numbering while the value stays plain lines. Enter splits a step. */
export declare function NumberedStepsTextarea({ id, value, onChange, placeholder }: NumberedStepsTextareaProps): import("react").JSX.Element;
export {};
