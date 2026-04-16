'use client';

interface FeatureCardProps {
  title: string;
  description: string;
  status: 'Planned' | 'In Progress' | 'Completed';
}

const statusStyles = {
  Planned: {
    bg: 'bg-yellow-100',
    text: 'text-yellow-800',
    border: 'border-yellow-300',
  },
  'In Progress': {
    bg: 'bg-blue-100',
    text: 'text-blue-800',
    border: 'border-blue-300',
  },
  Completed: {
    bg: 'bg-green-100',
    text: 'text-green-800',
    border: 'border-green-300',
  },
};

export function FeatureCard({ title, description, status }: FeatureCardProps) {
  const styles = statusStyles[status];

  return (
    <div className={`p-6 rounded-lg border ${styles.border} bg-white shadow-sm hover:shadow-md transition-shadow`}>
      <div className="flex items-start justify-between mb-3">
        <h3 className="text-lg font-semibold text-gray-900">{title}</h3>
        <span className={`px-2.5 py-0.5 rounded-full text-xs font-medium ${styles.bg} ${styles.text}`}>
          {status}
        </span>
      </div>
      <p className="text-gray-600 text-sm leading-relaxed">{description}</p>
    </div>
  );
}
