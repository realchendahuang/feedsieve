import { useQuery } from '@tanstack/react-query';
import { Mail } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { LoadError, Loading, PageHeader } from '../components/layout';
import { getMe } from '../lib/api';

export function SettingsPage() {
  const me = useQuery({ queryKey: ['me'], queryFn: getMe });
  return (
    <section>
      <PageHeader title="后台设置" />
      {me.isPending ? (
        <Loading rows={1} />
      ) : me.isError ? (
        <LoadError error={me.error} onRetry={() => void me.refetch()} />
      ) : (
        <Card className="mt-6 max-w-md py-0">
          <CardContent className="flex items-center gap-3.5 p-5">
            <div className="flex size-10 items-center justify-center rounded-[var(--tone-radius-md)] bg-[var(--tone-bg-subtle)] text-[var(--tone-ink)]">
              <Mail className="size-5" strokeWidth={1.5} absoluteStrokeWidth />
            </div>
            <div className="space-y-0.5">
              <div className="text-[length:var(--tone-text-sm)] font-medium text-[var(--tone-ink-muted)]">
                维护者身份
              </div>
              <div className="text-[length:var(--tone-text-caption)] font-semibold break-all text-[var(--tone-ink)]">
                {me.data.email}
              </div>
            </div>
          </CardContent>
        </Card>
      )}
    </section>
  );
}
