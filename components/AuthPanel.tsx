'use client';

import { useEffect, useRef, useState } from 'react';
import { signIn, signOut, useSession } from 'next-auth/react';
import { IssueList } from '@/components/IssueList';
import { RepoSelector } from '@/components/RepoSelector';

type Repo = {
  id: number;
  name: string;
  full_name: string;
  html_url: string;
  private: boolean;
};

type GitHubIssue = {
  id: number;
  number: number;
  title: string;
  body: string | null;
  state: 'open' | 'closed';
  state_reason?: 'completed' | 'not_planned' | 'reopened' | null;
  labels: Array<{ name: string }>;
  pull_request?: {
    url: string;
  };
};

type ChangelogEntry = {
  issue: string;
  title: string;
  description: string;
  category: 'Integrations' | 'Beta Feature' | 'New Feature' | 'Bug Fixes' | 'Improvements';
};

type ChangelogResult = {
  changelog: ChangelogEntry[];
};

type ChangelogTone = 'creative' | 'casual' | 'professional';
type ChangelogType = 'announcement' | 'bulletin';
type ChangelogLanguage = 'English' | 'Tamil';

const CHANGELOG_CATEGORIES: Array<ChangelogEntry['category']> = [
  'Integrations',
  'Beta Feature',
  'New Feature',
  'Bug Fixes',
  'Improvements',
];

const CATEGORY_STYLES: Record<ChangelogEntry['category'], string> = {
  Integrations: 'border-cyan-200 bg-cyan-50 text-cyan-800',
  'Beta Feature': 'border-orange-200 bg-orange-50 text-orange-800',
  'New Feature': 'border-green-200 bg-green-50 text-green-800',
  'Bug Fixes': 'border-amber-200 bg-amber-50 text-amber-800',
  Improvements: 'border-indigo-200 bg-indigo-50 text-indigo-800',
};

const TONE_OPTIONS: Array<{ value: ChangelogTone; label: string }> = [
  { value: 'creative', label: 'Creative' },
  { value: 'casual', label: 'Casual' },
  { value: 'professional', label: 'Professional' },
];

const TYPE_OPTIONS: Array<{ value: ChangelogType; label: string }> = [
  { value: 'announcement', label: 'Announcement' },
  { value: 'bulletin', label: 'Bulletin' },
];

const LANGUAGE_OPTIONS: Array<{ value: ChangelogLanguage; label: string }> = [
  { value: 'English', label: 'English' },
  { value: 'Tamil', label: 'Tamil' },
];

function toParagraphs(text: string): string[] {
  const chunks = text
    .split(/(?<=[.!?])\s+/)
    .map((chunk) => chunk.trim())
    .filter((chunk) => chunk.length > 0);

  if (chunks.length === 0) {
    return ['No details available for this release note.'];
  }

  const paragraphs: string[] = [];
  for (let i = 0; i < chunks.length; i += 2) {
    const partA = chunks[i];
    const partB = chunks[i + 1];
    paragraphs.push(partB ? `${partA} ${partB}` : partA);
  }

  return paragraphs;
}

function formatReleaseDate(): string {
  return new Date().toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function validateAndNormalizeChangelog(data: unknown, expectedCount: number): ChangelogResult | null {
  if (!data || typeof data !== 'object') {
    return null;
  }

  const candidate = data as Partial<ChangelogResult>;

  const validateEntries = (entries: unknown): ChangelogEntry[] => {
    if (!Array.isArray(entries)) {
      return [];
    }

    return entries
      .filter(
        (item): item is ChangelogEntry =>
          typeof item === 'object' &&
          item !== null &&
          'issue' in item &&
          'title' in item &&
          'description' in item &&
          'category' in item &&
          typeof item.issue === 'string' &&
          typeof item.title === 'string' &&
          typeof item.description === 'string' &&
          typeof item.category === 'string' &&
          CHANGELOG_CATEGORIES.includes(item.category as ChangelogEntry['category']) &&
          item.issue.trim().length > 0 &&
          item.title.trim().length > 0 &&
          item.description.trim().length > 0
      )
      .map((item) => ({
        issue: item.issue.trim(),
        title: item.title.trim(),
        description: item.description.trim(),
        category: item.category as ChangelogEntry['category'],
      }));
  };

  const changelog = validateEntries(candidate.changelog);

  const total = changelog.length;
  if (total !== expectedCount) {
    console.error(`[Validation] Count mismatch: expected ${expectedCount}, got ${total}`);
    return null;
  }

  return {
    changelog,
  };
}

export function AuthPanel() {
  const { data: session, status } = useSession();
  const [repos, setRepos] = useState<Repo[]>([]);
  const [selectedRepo, setSelectedRepo] = useState('');
  const [issues, setIssues] = useState<GitHubIssue[]>([]);
  const [selectedIssues, setSelectedIssues] = useState<GitHubIssue[]>([]);
  const [changelog, setChangelog] = useState<ChangelogResult | null>(null);
  const [generatedIssueCount, setGeneratedIssueCount] = useState(0);
  const [loadingRepos, setLoadingRepos] = useState(false);
  const [loadingIssues, setLoadingIssues] = useState(false);
  const [loadingChangelog, setLoadingChangelog] = useState(false);
  const [repoError, setRepoError] = useState<string | null>(null);
  const [issueError, setIssueError] = useState<string | null>(null);
  const [changelogError, setChangelogError] = useState<string | null>(null);
  const [activeChangelogFilter, setActiveChangelogFilter] = useState<'All' | ChangelogEntry['category']>('All');
  const [selectedTone, setSelectedTone] = useState<ChangelogTone>('professional');
  const [selectedType, setSelectedType] = useState<ChangelogType>('announcement');
  const [selectedLanguage, setSelectedLanguage] = useState<ChangelogLanguage>('English');

  const issueCacheRef = useRef<Map<string, GitHubIssue[]>>(new Map());
  const inFlightRepoRef = useRef<string | null>(null);

  useEffect(() => {
    async function fetchRepos(accessToken: string) {
      setLoadingRepos(true);
      setRepoError(null);

      try {
        const response = await fetch('https://api.github.com/user/repos?sort=updated&per_page=100', {
          headers: {
            Authorization: `Bearer ${accessToken}`,
            Accept: 'application/vnd.github+json',
          },
        });

        if (!response.ok) {
          throw new Error(`GitHub repos fetch failed: ${response.status}`);
        }

        const data = (await response.json()) as Repo[];
        setRepos(data);
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Unknown error';
        setRepoError(message);
      } finally {
        setLoadingRepos(false);
      }
    }

    if (status === 'authenticated' && session?.accessToken) {
      void fetchRepos(session.accessToken);
      return;
    }

    if (status !== 'authenticated') {
      setRepos([]);
      setSelectedRepo('');
      setIssues([]);
      setSelectedIssues([]);
      setChangelog(null);
      setGeneratedIssueCount(0);
      setRepoError(null);
      setIssueError(null);
      setChangelogError(null);
      setSelectedTone('professional');
      setSelectedType('announcement');
      setSelectedLanguage('English');
      issueCacheRef.current.clear();
    }
  }, [session?.accessToken, status]);

  useEffect(() => {
    async function fetchIssuesForRepo(accessToken: string, repoFullName: string) {
      if (issueCacheRef.current.has(repoFullName)) {
        setIssues(issueCacheRef.current.get(repoFullName) ?? []);
        setSelectedIssues([]);
        setChangelog(null);
        setGeneratedIssueCount(0);
        setIssueError(null);
        setActiveChangelogFilter('All');
        return;
      }

      if (inFlightRepoRef.current === repoFullName) {
        return;
      }

      inFlightRepoRef.current = repoFullName;
      setLoadingIssues(true);
      setIssueError(null);
      setSelectedIssues([]);
      setChangelog(null);
      setGeneratedIssueCount(0);
      setChangelogError(null);
      setActiveChangelogFilter('All');

      try {
        const issuesResponse = await fetch(`https://api.github.com/repos/${repoFullName}/issues?state=all&per_page=100`, {
          headers: {
            Authorization: `Bearer ${accessToken}`,
            Accept: 'application/vnd.github+json',
          },
        });

        if (!issuesResponse.ok) {
          throw new Error(`Issues fetch failed: ${issuesResponse.status}`);
        }

        const allIssues = (await issuesResponse.json()) as GitHubIssue[];
        const filteredIssues = allIssues.filter((issue) => !issue.pull_request).slice(0, 10);

        issueCacheRef.current.set(repoFullName, filteredIssues);
        setIssues(filteredIssues);
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Unknown error';
        setIssueError(message);
        setIssues([]);
      } finally {
        setLoadingIssues(false);
        inFlightRepoRef.current = null;
      }
    }

    if (status !== 'authenticated' || !session?.accessToken || !selectedRepo) {
      return;
    }

    void fetchIssuesForRepo(session.accessToken, selectedRepo);
  }, [selectedRepo, session?.accessToken, status]);

  function handleToggleIssue(issue: GitHubIssue) {
    setSelectedIssues((current) => {
      const exists = current.some((selectedIssue) => selectedIssue.id === issue.id);
      if (exists) {
        return current.filter((selectedIssue) => selectedIssue.id !== issue.id);
      }

      return [...current, issue];
    });

    setChangelog(null);
    setGeneratedIssueCount(0);
    setChangelogError(null);
  }

  function handleToggleSelectAllIssues() {
    setSelectedIssues((current) => {
      if (current.length === issues.length) {
        return [];
      }
      return [...issues];
    });

    setChangelog(null);
    setGeneratedIssueCount(0);
    setChangelogError(null);
  }

  async function handleGenerateChangelog() {
    if (selectedIssues.length === 0) {
      return;
    }

    const selectedForGeneration = selectedIssues.slice(0, 10);

    setLoadingChangelog(true);
    setChangelogError(null);

    try {
      const response = await fetch('/api/changelog', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          issues: selectedForGeneration.map((issue) => ({
            title: issue.title,
            body: issue.body,
            state: issue.state,
            state_reason: issue.state_reason ?? null,
            number: issue.number,
            labels: issue.labels,
          })),
          tone: selectedTone,
          type: selectedType,
          language: selectedLanguage,
        }),
      });

      if (!response.ok) {
        const errorPayload = (await response.json().catch(() => null)) as { error?: string } | null;
        throw new Error(errorPayload?.error || `Changelog generation failed: ${response.status}`);
      }

      const data = await response.json();
      const validated = validateAndNormalizeChangelog(data, selectedForGeneration.length);

      if (!validated) {
        throw new Error('Invalid changelog response: item count mismatch');
      }

      setChangelog(validated);
      setGeneratedIssueCount(selectedForGeneration.length);
      setActiveChangelogFilter('All');
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      setChangelogError(message);
      setChangelog(null);
      setGeneratedIssueCount(0);
    } finally {
      setLoadingChangelog(false);
    }
  }

  const generateDisabled = selectedIssues.length === 0 || loadingIssues || loadingChangelog;

  if (status === 'loading') {
    return <p className="text-gray-600">Checking login status...</p>;
  }

  if (status !== 'authenticated') {
    return (
      <button
        type="button"
        onClick={() => signIn('github')}
        className="rounded-lg bg-black px-4 py-2 text-white hover:bg-gray-800"
      >
        Login with GitHub
      </button>
    );
  }

  return (
    <div className="w-full rounded-xl border border-gray-200 bg-white p-5 shadow-sm sm:p-6 lg:p-8">
      <div className="mb-4 flex items-center justify-between gap-4">
        <p className="text-gray-900">
          Logged in as <span className="font-semibold">{session.user?.name ?? 'GitHub User'}</span>
        </p>
        <button
          type="button"
          onClick={() => signOut()}
          className="rounded-lg border border-gray-300 px-4 py-2 text-gray-800 hover:bg-gray-100"
        >
          Logout
        </button>
      </div>

      <div className="space-y-5">
        <h2 className="text-lg font-semibold text-gray-900">Generate a changelog from selected issues</h2>

        {loadingRepos ? <p className="text-gray-600">Loading repositories...</p> : null}
        {repoError ? <p className="text-sm text-red-600">{repoError}</p> : null}

        {!loadingRepos && !repoError && repos.length === 0 ? (
          <p className="text-gray-600">No repositories found.</p>
        ) : null}

        {!loadingRepos && repos.length > 0 ? (
          <RepoSelector
            repos={repos}
            value={selectedRepo}
            onChange={setSelectedRepo}
            disabled={loadingIssues || loadingChangelog}
          />
        ) : null}

        {!selectedRepo && repos.length > 0 ? (
          <p className="text-sm text-gray-600">Select a repository to load issues.</p>
        ) : null}

        {loadingIssues ? <p className="text-gray-700">Loading issues...</p> : null}

        {issueError ? <p className="text-sm text-red-600">{issueError}</p> : null}

        {!loadingIssues && selectedRepo && !issueError && issues.length === 0 ? (
          <p className="text-sm text-gray-600">No issues found for this repository.</p>
        ) : null}

        {!loadingIssues && issues.length > 0 ? (
          <div className="space-y-4">
            <div className="rounded-xl border border-gray-200 bg-gray-50 p-4">
              <div className="grid gap-3 md:grid-cols-3">
                <label className="space-y-2 text-sm font-medium text-gray-700">
                  <span>Tone</span>
                  <select
                    value={selectedTone}
                    onChange={(event) => setSelectedTone(event.target.value as ChangelogTone)}
                    disabled={loadingIssues || loadingChangelog}
                    className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-gray-900 outline-none transition focus:border-gray-900 disabled:cursor-not-allowed disabled:bg-gray-100"
                  >
                    {TONE_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-2 text-sm font-medium text-gray-700">
                  <span>Type</span>
                  <select
                    value={selectedType}
                    onChange={(event) => setSelectedType(event.target.value as ChangelogType)}
                    disabled={loadingIssues || loadingChangelog}
                    className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-gray-900 outline-none transition focus:border-gray-900 disabled:cursor-not-allowed disabled:bg-gray-100"
                  >
                    {TYPE_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-2 text-sm font-medium text-gray-700">
                  <span>Language</span>
                  <select
                    value={selectedLanguage}
                    onChange={(event) => setSelectedLanguage(event.target.value as ChangelogLanguage)}
                    disabled={loadingIssues || loadingChangelog}
                    className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-gray-900 outline-none transition focus:border-gray-900 disabled:cursor-not-allowed disabled:bg-gray-100"
                  >
                    {LANGUAGE_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <p className="mt-3 text-xs text-gray-500">
                Default settings are Professional, Announcement, and English. Change them before generating if you want a different release style.
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-gray-600">
                {selectedIssues.length} selected of {issues.length}
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleToggleSelectAllIssues}
                  disabled={loadingIssues || loadingChangelog}
                  className="rounded-lg border border-gray-300 px-3 py-2 text-sm text-gray-700 transition hover:bg-gray-100 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {selectedIssues.length === issues.length ? 'Clear All' : 'Select All'}
                </button>
                <button
                  type="button"
                  onClick={handleGenerateChangelog}
                  disabled={generateDisabled}
                  className="rounded-lg bg-black px-4 py-2 text-white transition hover:bg-gray-800 disabled:cursor-not-allowed disabled:bg-gray-300"
                >
                  Generate Changelog
                </button>
              </div>
            </div>

            <IssueList
              issues={issues}
              selectedIssues={selectedIssues}
              onToggleIssue={handleToggleIssue}
            />
          </div>
        ) : null}

        {loadingChangelog ? <p className="text-gray-700">Generating changelog...</p> : null}

        {changelogError ? <p className="text-sm text-red-600">{changelogError}</p> : null}

        {changelog ? (
          <section className="rounded-2xl border border-gray-200 bg-[#fcfcfc] p-5 sm:p-6 lg:p-8">
            <h3 className="mb-1 text-3xl font-semibold tracking-tight text-gray-900">Changelog</h3>
            <p className="mb-6 text-sm text-gray-500">
              Scroll through the latest features, improvements, and updates generated from {generatedIssueCount} selected issues.
            </p>
            <div className="mb-6 flex flex-wrap gap-2 text-xs text-gray-600">
              <span className="rounded-full border border-gray-200 bg-white px-3 py-1">Tone: {selectedTone}</span>
              <span className="rounded-full border border-gray-200 bg-white px-3 py-1">Type: {selectedType}</span>
              <span className="rounded-full border border-gray-200 bg-white px-3 py-1">Language: {selectedLanguage}</span>
            </div>

            <div className="mb-6 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => setActiveChangelogFilter('All')}
                className={`rounded-full border px-4 py-2 text-sm font-medium transition ${
                  activeChangelogFilter === 'All'
                    ? 'border-gray-900 bg-gray-900 text-white'
                    : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-100'
                }`}
              >
                All
              </button>
              {CHANGELOG_CATEGORIES.map((category) => (
                <button
                  key={category}
                  type="button"
                  onClick={() => setActiveChangelogFilter(category)}
                  className={`rounded-full border px-4 py-2 text-sm font-medium transition ${
                    activeChangelogFilter === category
                      ? CATEGORY_STYLES[category]
                      : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-100'
                  }`}
                >
                  {category}
                </button>
              ))}
            </div>

            <div className="space-y-12">
              {changelog.changelog
                .filter((entry) => activeChangelogFilter === 'All' || entry.category === activeChangelogFilter)
                .map((entry, index) => (
                <article key={`changelog-${index}`} className="grid gap-4 lg:gap-6 xl:gap-8 md:grid-cols-[150px_1fr]">
                  <aside className="hidden pt-2 text-right md:block">
                    <p className="text-xl font-semibold text-gray-800">{formatReleaseDate()}</p>
                    <p className="mt-1 text-sm text-gray-500">Release note</p>
                  </aside>

                  <div className="relative pl-6">
                    <div className="absolute bottom-0 left-0 top-0 w-0.75 rounded-full bg-yellow-400" />

                    <div className="mb-3 flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-800">
                        ✨ Featured
                      </span>
                      <span className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-semibold ${CATEGORY_STYLES[entry.category]}`}>
                        {entry.category}
                      </span>
                    </div>

                    <h4 className="text-3xl font-bold leading-tight text-gray-900">{entry.title}</h4>

                    <div className="mt-5 space-y-4 text-base leading-relaxed text-gray-700 sm:text-lg">
                      {toParagraphs(entry.description).map((paragraph, paragraphIndex) => (
                        <p key={`entry-${index}-paragraph-${paragraphIndex}`}>{paragraph}</p>
                      ))}
                    </div>

                    <div className="mt-5 text-xs text-gray-500">Release entry</div>
                  </div>
                </article>
              ))}
            </div>
          </section>
        ) : null}
      </div>
    </div>
  );
}
