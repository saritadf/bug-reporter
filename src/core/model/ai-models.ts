import type { MessageKey } from '../i18n/messages'
import type { AiFixTier } from '../types'

export type AiModelId = 'gpt-5.4-mini' | 'gpt-5.4' | 'gpt-5.5' | 'gpt-5.3-codex' | 'gpt-5.2' | 'gpt-4.1-mini'

export type AiModelIcon = 'fast' | 'balanced' | 'deep'

export type AiModelChoice = {
  id: AiModelId
  tier: AiFixTier
  labelKey: MessageKey
  recommendedForKey: MessageKey
  /** Relative cost, 1 (cheapest) to 5. */
  costLevel: 1 | 2 | 3 | 4 | 5
  icon: AiModelIcon
}

/** Every AI fix runs on the reporting developer's own OpenAI key. */
export const AI_MODEL_CHOICES: readonly AiModelChoice[] = [
  { id: 'gpt-5.4-mini', tier: 'easy', labelKey: 'model_gpt_5_4_mini_label', recommendedForKey: 'model_gpt_5_4_mini_for', costLevel: 1, icon: 'fast' },
  { id: 'gpt-5.4', tier: 'medium', labelKey: 'model_gpt_5_4_label', recommendedForKey: 'model_gpt_5_4_for', costLevel: 2, icon: 'balanced' },
  { id: 'gpt-5.5', tier: 'complex', labelKey: 'model_gpt_5_5_label', recommendedForKey: 'model_gpt_5_5_for', costLevel: 4, icon: 'deep' },
  { id: 'gpt-5.3-codex', tier: 'complex', labelKey: 'model_gpt_5_3_codex_label', recommendedForKey: 'model_gpt_5_3_codex_for', costLevel: 3, icon: 'deep' },
  { id: 'gpt-5.2', tier: 'medium', labelKey: 'model_gpt_5_2_label', recommendedForKey: 'model_gpt_5_2_for', costLevel: 3, icon: 'balanced' },
  { id: 'gpt-4.1-mini', tier: 'easy', labelKey: 'model_gpt_4_1_mini_label', recommendedForKey: 'model_gpt_4_1_mini_for', costLevel: 1, icon: 'fast' },
]

/** Semantic design tokens per tier (host CSS variables, never raw colors). */
export const AI_TIER_ACCENT: Record<AiFixTier, string> = {
  easy: 'var(--color-success, #34c759)',
  medium: 'var(--color-primary, #007aff)',
  complex: 'var(--color-warning, #ff9500)',
}

const TIER_LABEL: Record<AiFixTier, string> = {
  easy: 'Easy fix',
  medium: 'Medium fix',
  complex: 'Complex fix',
}

export function findAiModel(id: string | null | undefined): AiModelChoice | null {
  if (!id) return null
  return AI_MODEL_CHOICES.find(choice => choice.id === id) ?? null
}

/** English tier label for the Slack message (parsed by the fixer bot; never translated). */
export function aiTierLabel(tier: AiFixTier): string {
  return TIER_LABEL[tier]
}
