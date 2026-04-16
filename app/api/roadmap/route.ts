import { NextRequest, NextResponse } from 'next/server';
import { transformIssuesBatch, type GitHubIssue } from '@/lib/transform';

const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 6;

type RateEntry = {
  count: number;
  windowStart: number;
};

const requestLog = new Map<string, RateEntry>();

function getClientKey(request: NextRequest): string {
  const forwardedFor = request.headers.get('x-forwarded-for');
  if (forwardedFor) {
    return forwardedFor.split(',')[0].trim();
  }

  return request.headers.get('x-real-ip') || 'unknown';
}

function isRateLimited(clientKey: string): boolean {
  const now = Date.now();
  const current = requestLog.get(clientKey);

  if (!current || now - current.windowStart >= RATE_LIMIT_WINDOW_MS) {
    requestLog.set(clientKey, { count: 1, windowStart: now });
    return false;
  }

  current.count += 1;
  requestLog.set(clientKey, current);
  return current.count > RATE_LIMIT_MAX_REQUESTS;
}

export async function POST(request: NextRequest) {
  const clientKey = getClientKey(request);

  if (isRateLimited(clientKey)) {
    return NextResponse.json(
      { error: 'Too many roadmap requests. Please try again shortly.' },
      { status: 429 }
    );
  }

  try {
    const body = await request.json();
    const rawIssues = Array.isArray(body?.issues) ? body.issues : [];

    const parsedIssues = rawIssues.filter(
      (issue: unknown): issue is { title?: unknown; body?: unknown } =>
        typeof issue === 'object' && issue !== null
    );

    const issues: GitHubIssue[] = parsedIssues
      .map((issue: { title?: unknown; body?: unknown }) => ({
        title: typeof issue.title === 'string' ? issue.title : 'Untitled issue',
        body: typeof issue.body === 'string' ? issue.body : null,
      }))
      .slice(0, 5);

    if (issues.length === 0) {
      return NextResponse.json({ error: 'No issues provided' }, { status: 400 });
    }

    const roadmap = await transformIssuesBatch(issues);
    return NextResponse.json({ roadmap });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json(
      { error: `Failed to generate roadmap: ${message}` },
      { status: 500 }
    );
  }
}
