'use client';

type RepoOption = {
  id: number;
  name: string;
  full_name: string;
};

type RepoSelectorProps = {
  repos: RepoOption[];
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
};

export function RepoSelector({ repos, value, onChange, disabled = false }: RepoSelectorProps) {
  return (
    <div>
      <label htmlFor="repo-selector" className="mb-2 block text-sm font-medium text-gray-700">
        Choose a repository
      </label>
      <select
        id="repo-selector"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        disabled={disabled}
        className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-gray-900 focus:border-blue-500 focus:outline-none disabled:cursor-not-allowed disabled:bg-gray-100"
      >
        <option value="">Select a repository</option>
        {repos.map((repo) => (
          <option key={repo.id} value={repo.full_name}>
            {repo.full_name}
          </option>
        ))}
      </select>
    </div>
  );
}
