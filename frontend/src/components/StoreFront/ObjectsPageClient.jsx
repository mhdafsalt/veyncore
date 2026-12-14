'use client';

import React, { useCallback } from 'react';
import dynamic from 'next/dynamic';
import StoreFront from '@/components/StoreFront/StoreFront';
import VeynObjects from '@/components/VeynObjects/VeynObjects';

const DynamicSelectsHome = dynamic(() => import('@/components/StoreFront/SelectsHome'), {
  ssr: false,
});

export default function ObjectsPageClient(props) {
  const renderSelects = useCallback(
    (sectionProps) => <DynamicSelectsHome {...sectionProps} />,
    []
  );
  const renderObjects = useCallback(
    (sectionProps) => <VeynObjects {...sectionProps} />,
    []
  );

  return (
    <StoreFront
      {...props}
      renderSelects={renderSelects}
      renderObjects={renderObjects}
    />
  );
}
