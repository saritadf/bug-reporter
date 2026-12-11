import { type DeveloperSession } from '../core/services/developer-service';
/** Errors stay raw; the UI localizes them with describeError(). */
export type DeveloperState = {
    phase: 'idle';
} | {
    phase: 'loading';
} | {
    phase: 'no-token';
} | {
    phase: 'unavailable';
    error: unknown;
} | {
    phase: 'ready';
    session: DeveloperSession;
};
export type DeveloperController = {
    state: DeveloperState;
    isMutating: boolean;
    mutationError: unknown;
    signIn: (token: string) => Promise<boolean>;
    signOut: () => void;
    saveKey: (apiKey: string) => Promise<boolean>;
    removeKey: () => Promise<boolean>;
    refresh: () => void;
    /** Token of the signed-in developer, or null. */
    token: string | null;
};
export declare function useDeveloperSession(serviceUrl: string | null, enabled: boolean): DeveloperController;
