import type { BugReportWirePayload } from '../model/report-payload';
export type SubmitReportResult = {
    channel: string | null;
    aiFix: {
        provider: 'openai';
    } | null;
};
/** The developer token is sent only with AI fix requests. */
export declare function submitReport(serviceUrl: string, payload: BugReportWirePayload, developerToken: string | null): Promise<SubmitReportResult>;
