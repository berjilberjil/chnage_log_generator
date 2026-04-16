'use client';

type Issue = {
  id: number;
  number: number;
  title: string;
  body: string | null;
  state: 'open' | 'closed';
  labels: Array<{ name: string }>;
};

type IssueListProps = {
  issues: Issue[];
  selectedIssues: Issue[];
  onToggleIssue: (issue: Issue) => void;
};

function getPreview(body: string | null): string {
  if (!body) {
    return 'No description available.';
  }

  const cleaned = body.replace(/\s+/g, ' ').trim();
  if (cleaned.length <= 120) {
    return cleaned;
  }

  return `${cleaned.slice(0, 117)}...`;
}

function capitalizeIssueTitle(title: string): string {
  const trimmed = title.trim();
  if (!trimmed) {
    return 'Untitled issue';
  }

  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
}

export function IssueList({ issues, selectedIssues, onToggleIssue }: IssueListProps) {
  const selectedIds = new Set(selectedIssues.map((issue) => issue.id));

  return (
    <ul className="space-y-3">
      {issues.map((issue) => {
        const isSelected = selectedIds.has(issue.id);
        const displayTitle = capitalizeIssueTitle(issue.title);
        const displayDescription = getPreview(issue.body);

        return (
          <li key={issue.id} className="rounded-xl border border-gray-200 bg-white p-4 transition hover:border-gray-300">
            <label className="flex cursor-pointer items-start gap-4">
              <input
                type="checkbox"
                checked={isSelected}
                onChange={() => onToggleIssue(issue)}
                className="mt-1 h-4 w-4 rounded border-gray-300 text-black focus:ring-black"
              />

              <div className="min-w-0 flex-1">
                <div className="flex flex-col gap-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-semibold text-gray-500">#{issue.number}</span>
                    <h3 className="text-sm font-semibold text-gray-900">{displayTitle}</h3>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${issue.state === 'closed' ? 'bg-green-100 text-green-800' : 'bg-blue-100 text-blue-800'}`}
                    >
                      {issue.state}
                    </span>
                  </div>
                </div>

                <p className="mt-2 text-xs leading-6 text-gray-600">{displayDescription}</p>
              </div>
            </label>
          </li>
        );
      })}
    </ul>
  );
}
