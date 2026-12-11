export type AiKeyStatus = {
    configured: boolean;
    provider: 'openai';
    last4: string | null;
    updatedAt: string | null;
};
export type DeveloperSession = {
    developer: {
        id: string;
        name: string;
    };
    aiKey: AiKeyStatus;
};
export declare function serviceEndpoint(serviceUrl: string, path: string): string;
export declare function fetchDeveloper(serviceUrl: string, token: string): Promise<DeveloperSession>;
export declare function saveAiKey(serviceUrl: string, token: string, apiKey: string): Promise<DeveloperSession>;
export declare function deleteAiKey(serviceUrl: string, token: string): Promise<DeveloperSession>;
