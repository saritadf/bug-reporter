import type { DeveloperController } from './useDeveloperSession';
type DeveloperPanelProps = {
    controller: DeveloperController;
    disabled: boolean;
    /** Called after the stored OpenAI key was deleted (host haptics). */
    onKeyRemoved: () => void;
};
/**
 * Developer identity (personal token, stored on this device) and the developer's own OpenAI key,
 * stored encrypted by the service. The browser only ever sees the key's last 4 characters.
 */
export declare function DeveloperPanel({ controller, disabled, onKeyRemoved }: DeveloperPanelProps): import("react").JSX.Element;
export {};
