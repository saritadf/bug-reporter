import { type AiModelId } from '../core/model/ai-models';
import type { DeveloperController } from './useDeveloperSession';
import type { BotWakeStatus } from './useBotWake';
type AiFixSectionProps = {
    aiModel: AiModelId | null;
    aiUseScreenshots: boolean;
    onModelChange: (model: AiModelId | null) => void;
    onUseScreenshotsChange: (value: boolean) => void;
    developer: DeveloperController;
    serviceAvailable: boolean;
    onKeyRemoved: () => void;
    botWakeStatus: BotWakeStatus;
    disabled: boolean;
};
export declare function AiFixSection({ aiModel, aiUseScreenshots, onModelChange, onUseScreenshotsChange, developer, serviceAvailable, onKeyRemoved, botWakeStatus, disabled, }: AiFixSectionProps): import("react").JSX.Element;
export {};
