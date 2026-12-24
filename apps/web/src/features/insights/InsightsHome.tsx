'use client';

import { ArrowRight } from 'lucide-react';
import { useMemo } from 'react';
import { PageHeader } from '@/components/shell/StaffShell';
import { Button } from '@/components/ui/Button';
import { Alerts, Dashboard } from './Dashboard';
import { browserTimeZone, localDay, type ReportQuery, shiftDay } from './filters';
import { useInsightsText } from './text';

/**
 * The viewer block of A01: the people and watching cards of the last 7 days. Under the owner's money block it is a
 * section; for staff without the money block it is the whole page, with the open problems the owner reads at the top.
 */
export function InsightsHome({ standalone }: { standalone: boolean }) {
  const r = useInsightsText();
  const query = useMemo<ReportQuery>(() => {
    const today = localDay();
    return { from: shiftDay(today, -6), to: today, timeZone: browserTimeZone(), includeTest: false };
  }, []);
  const link = (
    <Button
      variant="secondary"
      size="sm"
      label={r('openReports')}
      iconEnd={ArrowRight}
      href="/admin/reports"
    />
  );
  return (
    <section aria-labelledby={standalone ? undefined : 'insights-home'} className="grid gap-6">
      {standalone ? (
        <PageHeader title={r('homeTitle')} body={r('homeBody')} actions={link} />
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="insights-home" className="type-title-lg">
            {r('homeViewersTitle')}
          </h2>
          {link}
        </div>
      )}
      {standalone && <Alerts />}
      <Dashboard query={query} />
    </section>
  );
}
