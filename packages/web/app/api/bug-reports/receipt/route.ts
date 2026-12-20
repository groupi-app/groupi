import { forwardBugReport } from '@/lib/bug-report-ingress';

export const runtime = 'nodejs';
export const maxDuration = 60;
export const POST = (request: Request) => forwardBugReport(request, 'receipt');
