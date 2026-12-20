'use client';

import type { ReactNode } from 'react';
import { SettingsPageTemplate } from '@/components/templates/settings-page-template';

export function GroupSettingsPanel({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <SettingsPageTemplate
      title={title}
      maxWidth='md'
      showMobileBack={false}
      className='pt-3 md:pt-8'
    >
      <div className='flex flex-col gap-6'>{children}</div>
    </SettingsPageTemplate>
  );
}
