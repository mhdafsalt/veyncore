'use client';

import React, { useCallback } from 'react';
import dynamic from 'next/dynamic';
import StoreFront from '@/components/StoreFront/StoreFront';
import SelectsHome from '@/components/StoreFront/SelectsHome';

const DynamicVeynObjects = dynamic(() => import('@/components/VeynObjects/VeynObjects'), {
  ssr: false,
});

export default function SelectsPageClient(props) {
  const renderSelects = useCallback(
    (sectionProps) => <SelectsHome {...sectionProps} />,
    []
  );
  const renderObjects = useCallback(
    (sectionProps) => <DynamicVeynObjects {...sectionProps} />,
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
