/** HTTP client for the bug reporter API. Errors carry the server's stable `code`. */
export declare class BugReporterApiError extends Error {
    readonly code: string;
    readonly status: number;
    constructor(code: string, message: string, status: number);
}
export declare function requestJson<T>(url: string, init: {
    method: 'GET' | 'POST' | 'DELETE';
    accessToken?: string | null;
    body?: unknown;
}): Promise<T>;
