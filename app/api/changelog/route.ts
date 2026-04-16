import { NextRequest, NextResponse } from 'next/server';
import {
  generateChangelog,
  type ChangelogIssue,
  type ChangelogLanguage,
  type ChangelogTone,
  type ChangelogType,
} from '@/lib/changelog';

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
      { changelog: [], error: 'Too many changelog requests. Please try again shortly.' },
      { status: 429 }
    );
  }

  try {
    const body = await request.json();
    const rawIssues = Array.isArray(body?.issues) ? body.issues : [];
    const tone: ChangelogTone = body?.tone === 'creative' || body?.tone === 'casual' || body?.tone === 'professional' ? body.tone : 'professional';
    const type: ChangelogType = body?.type === 'bulletin' ? body.type : 'announcement';
    const language: ChangelogLanguage = body?.language === 'Tamil' ? 'Tamil' : 'English';

    const issues: ChangelogIssue[] = rawIssues
      .filter((issue: unknown): issue is { title?: unknown; body?: unknown; state?: unknown; state_reason?: unknown; number?: unknown; labels?: unknown } => typeof issue === 'object' && issue !== null)
      .map((issue: { title?: unknown; body?: unknown; state?: unknown; state_reason?: unknown; number?: unknown; labels?: unknown }, index: number) => ({
        title: typeof issue.title === 'string' ? issue.title : 'Untitled issue',
        body: typeof issue.body === 'string' ? issue.body : null,
        state: issue.state === 'closed' ? 'closed' : 'open',
        state_reason: typeof issue.state_reason === 'string' ? (issue.state_reason as 'completed' | 'not_planned' | 'reopened' | null) : null,
        number: typeof issue.number === 'number' ? issue.number : index + 1,
        labels: Array.isArray(issue.labels)
          ? issue.labels
              .filter((label: unknown): label is { name?: unknown } => typeof label === 'object' && label !== null)
              .map((label: { name?: unknown }) => ({
                name: typeof label.name === 'string' ? label.name : '',
              }))
              .filter((label) => label.name.length > 0)
          : [],
      }))
      .slice(0, 10);

    if (issues.length === 0) {
      return NextResponse.json(
        { changelog: [], error: 'No selected issues provided.' },
        { status: 400 }
      );
    }

    const result = await generateChangelog(issues, tone, type, language);
    return NextResponse.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json(
      { changelog: [], error: `Failed to generate changelog: ${message}` },
      { status: 500 }
    );
  }
}
