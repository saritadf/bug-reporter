export type BotWakeStatus = 'idle' | 'waking' | 'ready';
/** Pings the fixer bot's health URL so a sleeping host (Render free tier) is warm when the report lands. */
export declare function useBotWake(healthUrl: string | undefined): {
    status: BotWakeStatus;
    wake: () => void;
    cancel: () => void;
};
