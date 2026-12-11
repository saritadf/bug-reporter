import type { MessageKey } from '../i18n/messages';
import type { AiFixTier } from '../types';
export type AiModelId = 'gpt-5.4-mini' | 'gpt-5.4' | 'gpt-5.5' | 'gpt-5.3-codex' | 'gpt-5.2' | 'gpt-4.1-mini';
export type AiModelIcon = 'fast' | 'balanced' | 'deep';
export type AiModelChoice = {
    id: AiModelId;
    tier: AiFixTier;
    labelKey: MessageKey;
    recommendedForKey: MessageKey;
    /** Relative cost, 1 (cheapest) to 5. */
    costLevel: 1 | 2 | 3 | 4 | 5;
    icon: AiModelIcon;
};
/** Every AI fix runs on the reporting developer's own OpenAI key. */
export declare const AI_MODEL_CHOICES: readonly AiModelChoice[];
/** Semantic design tokens per tier (host CSS variables, never raw colors). */
export declare const AI_TIER_ACCENT: Record<AiFixTier, string>;
export declare function findAiModel(id: string | null | undefined): AiModelChoice | null;
/** English tier label for the Slack message (parsed by the fixer bot; never translated). */
export declare function aiTierLabel(tier: AiFixTier): string;
