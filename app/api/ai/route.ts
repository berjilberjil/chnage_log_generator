import { NextRequest, NextResponse } from 'next/server';
import { transformIssueToFeature, RoadmapItem } from '@/lib/transform';

const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 6;

type RateEntry = {
  count: number;
  windowStart: number;
};

const requestLog = new Map<string, RateEntry>();
let totalApiCalls = 0;

function getClientKey(request: NextRequest): string {
  const forwardedFor = request.headers.get('x-forwarded-for');
  if (forwardedFor) {
    return forwardedFor.split(',')[0].trim();
  }

  return request.headers.get('x-real-ip') || 'unknown';
}

function transformWithRouteFallback(title: string, issueBody: string | null): RoadmapItem {
  const cleanTitle = title
    .replace(/^\[[^\]]+\]\s*/g, '')
    .replace(/^(feat|fix|chore|docs|refactor|test|build|ci):\s*/i, '')
    .trim();

  const description = (issueBody || 'Planned improvement to enhance user experience.')
    .replace(/\s+/g, ' ')
    .slice(0, 140)
    .trim();

  return {
    title: cleanTitle || 'Upcoming Improvement',
    description: description || 'Planned improvement to enhance user experience.',
    status: 'Planned',
  };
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
  try {
    totalApiCalls += 1;
    console.log(`[API /api/ai] Request #${totalApiCalls}`);

    const body = await request.json();
    const { title, body: issueBody } = body;

    if (!title) {
      return NextResponse.json(
        { error: 'Title is required' },
        { status: 400 }
      );
    }

    const clientKey = getClientKey(request);
    if (isRateLimited(clientKey)) {
      console.warn(`[API /api/ai] Rate limit hit for ${clientKey}, returning fallback`);
      return NextResponse.json(transformWithRouteFallback(title, issueBody), {
        status: 200,
        headers: {
          'x-fallback': 'rate-limited',
        },
      });
    }

    console.log(`[API /api/ai] Transforming issue for ${clientKey}`);

    const roadmapItem: RoadmapItem = await transformIssueToFeature(
      title,
      issueBody
    );

    return NextResponse.json(roadmapItem);
  } catch (error) {
    console.error('AI transformation error:', error);

    // Return safe fallback output instead of propagating 500 to callers.
    const fallback = transformWithRouteFallback('Upcoming improvement', null);
    return NextResponse.json(fallback, {
      status: 200,
      headers: {
        'x-fallback': 'error',
      },
    });
  }
}
