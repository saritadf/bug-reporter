import { type ReactNode } from 'react';
import type { BugReporterLocale, BugReporterTranslate } from '../types';
import { type MessageKey, type MessageVars } from './messages';
export type Text = (key: MessageKey, vars?: MessageVars) => string;
export declare function createText(locale?: BugReporterLocale, translate?: BugReporterTranslate): Text;
export declare function BugReporterTextProvider({ locale, translate, children }: {
    locale?: BugReporterLocale;
    translate?: BugReporterTranslate;
    children: ReactNode;
}): import("react").JSX.Element;
export declare function useText(): Text;
/** Localized message for a failure: known server/client codes first, then the fallback. */
export declare function describeError(error: unknown, text: Text, fallback: MessageKey): string;
