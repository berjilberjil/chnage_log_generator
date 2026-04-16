import { AuthPanel } from '@/components/AuthPanel';

export default function Home() {
  return (
    <div className="min-h-screen bg-gray-50 px-4 py-8 sm:px-6 lg:px-10 xl:px-14">
      <main className="mx-auto w-full max-w-7xl">
        <h1 className="mb-2 text-3xl font-bold text-gray-900">GitHub Changelog Generator</h1>
        <p className="mb-8 text-gray-600">
          Login with GitHub, pick a repository, select issues, and generate an AI changelog.
        </p>

        <AuthPanel />
      </main>
    </div>
  );
}
