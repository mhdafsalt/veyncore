'use client';

import { createContext, useContext } from 'react';

const StorefrontContext = createContext({
  activeSizeCardKey: null,
  onSizeCardChange: () => {},
  onHeroPrimaryImageReady: () => {},
  onNewArrivalsReady: () => {},
  initialSubcategories: null,
});

export function StorefrontProvider({ value, children }) {
  return (
    <StorefrontContext.Provider value={value}>
      {children}
    </StorefrontContext.Provider>
  );
}

export function useStorefront() {
  return useContext(StorefrontContext);
}
