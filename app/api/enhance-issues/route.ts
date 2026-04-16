import { NextRequest, NextResponse } from 'next/server';
import { enhanceIssuesForDisplay, type ChangelogIssue } from '@/lib/changelog';

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const rawIssues = Array.isArray(body?.issues) ? body.issues : [];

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
        { issues: [], error: 'No issues provided.' },
        { status: 400 }
      );
    }

    const result = await enhanceIssuesForDisplay(issues);
    return NextResponse.json({ issues: result });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json(
      { issues: [], error: `Failed to enhance issues: ${message}` },
      { status: 500 }
    );
  }
}
