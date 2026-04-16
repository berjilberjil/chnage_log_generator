import { Suspense } from 'react';
import { unstable_cache } from 'next/cache';
import { fetchGitHubIssues } from '@/lib/github';
import { transformIssuesBatch } from '@/lib/transform';
import { FeatureCard } from '@/components/FeatureCard';

const MAX_ISSUES = 5;

const getCachedRoadmapItems = unstable_cache(
  async () => {
    console.log('[Roadmap] Running transformation pipeline');
    const issues = await fetchGitHubIssues();
    const limitedIssues = issues.slice(0, MAX_ISSUES);
    const roadmapItems = await transformIssuesBatch(limitedIssues);
    console.log(`[Roadmap] Pipeline produced ${roadmapItems.length} items`);
    return roadmapItems;
  },
  ['roadmap-items-v1'],
  { revalidate: 60 }
);

async function RoadmapContent() {
  console.log('[Roadmap] Loading cached roadmap items');
  const roadmapItems = await getCachedRoadmapItems();

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
      {roadmapItems.map((item, index) => (
        <FeatureCard
          key={`${item.title}-${index}`}
          title={item.title}
          description={item.description}
          status={item.status}
        />
      ))}
    </div>
  );
}

function LoadingSkeleton() {
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
      {[...Array(MAX_ISSUES)].map((_, i) => (
        <div key={i} className="p-6 rounded-lg border border-gray-200 bg-white">
          <div className="h-4 bg-gray-200 rounded w-3/4 mb-3 animate-pulse" />
          <div className="h-3 bg-gray-200 rounded w-full mb-2 animate-pulse" />
          <div className="h-3 bg-gray-200 rounded w-2/3 animate-pulse" />
        </div>
      ))}
    </div>
  );
}

export default function RoadmapPage() {
  return (
    <main className="min-h-screen bg-gray-50">
      <div className="max-w-7xl mx-auto px-4 py-12">
        <header className="mb-8">
          <h1 className="text-3xl font-bold text-gray-900 mb-2">
            🚀 Product Roadmap
          </h1>
          <p className="text-gray-600">
            AI-powered insights from React&apos;s GitHub issues
            <span className="ml-2 text-xs text-gray-400">(max 5 items)</span>
          </p>
        </header>

        <Suspense fallback={<LoadingSkeleton />}>
          <RoadmapContent />
        </Suspense>
      </div>
    </main>
  );
}
