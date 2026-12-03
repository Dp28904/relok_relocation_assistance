import { Skeleton } from '@/components/common/EmptyState';
import { PageContainer } from '@/components/layout/PageContainer';

export default function AppLoading() {
  return (
    <PageContainer>
      <Skeleton className="h-8 w-56" />
      <Skeleton className="h-4 w-96 max-w-full" />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {Array.from({ length: 6 }).map((_, i) => (
          <Skeleton key={i} className="h-64" />
        ))}
      </div>
    </PageContainer>
  );
}
