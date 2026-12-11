type SecretFieldProps = {
    id: string;
    label: string;
    placeholder: string;
    submitLabel: string;
    busyLabel: string;
    busy: boolean;
    disabled: boolean;
    icon: React.ReactNode;
    onSubmit: (value: string) => Promise<boolean>;
};
/** Password-style input + submit button. A nested <form> is invalid inside the report form, so Enter is handled here. */
export declare function SecretField({ id, label, placeholder, submitLabel, busyLabel, busy, disabled, icon, onSubmit }: SecretFieldProps): import("react").JSX.Element;
export {};
