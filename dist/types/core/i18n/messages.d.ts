/**
 * Message catalog. Keys come from the English locale; every locale must define all of them.
 * Placeholders use i18next syntax ({{name}}) so hosts can pass their own `t` as `translate`.
 */
import type { BugReporterLocale } from '../types';
import { EN } from './locales/en';
export type MessageKey = keyof typeof EN;
export type MessageCatalog = Record<MessageKey, string>;
export type MessageVars = Record<string, string | number>;
export declare const MESSAGE_NAMESPACE = "bug_reporter";
export declare const LOCALES: Record<BugReporterLocale, MessageCatalog>;
export declare function interpolate(template: string, vars?: MessageVars): string;
export declare function isMessageKey(key: string): key is MessageKey;
