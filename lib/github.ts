export interface GitHubIssue {
  id: number;
  title: string;
  body: string | null;
  state: 'open' | 'closed';
  state_reason?: 'completed' | 'not_planned' | 'reopened' | null;
  created_at: string;
  labels: Array<{ name: string }>;
}

const GITHUB_ISSUES_API_URL = process.env.GITHUB_ISSUES_API_URL;

export async function fetchGitHubIssues(): Promise<GitHubIssue[]> {
  if (!GITHUB_ISSUES_API_URL) {
    throw new Error('Missing GITHUB_ISSUES_API_URL environment variable');
  }

  console.log('[GitHub] Fetching issues with 60s revalidation cache');

  const response = await fetch(
    GITHUB_ISSUES_API_URL,
    {
      headers: {
        Accept: 'application/vnd.github.v3+json',
      },
      // Cache GitHub responses for 60s to avoid repeated upstream calls.
      next: { revalidate: 60 },
    }
  );

  if (!response.ok) {
    throw new Error(`GitHub API error: ${response.status}`);
  }

  const issues: GitHubIssue[] = await response.json();

  // Hard cap to keep total transformations and API usage predictable.
  const limited = issues.slice(0, 5);
  console.log(`[GitHub] Retrieved ${issues.length} issues, returning ${limited.length}`);

  return limited;
}
