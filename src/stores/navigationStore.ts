'use client';

import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import type { ModuleId } from '@/lib/types';

export interface NavigationState {
  selectedPage: ModuleId;
  setSelectedPage: (page: ModuleId) => void;
}

export const useNavigationStore = create<NavigationState>()(
  persist(
    (set) => ({
      selectedPage: 'home',
      setSelectedPage: (page) => set({ selectedPage: page }),
    }),
    {
      name: 'cortex-navigation-state-v1',
      storage: createJSONStorage(() => localStorage),
      skipHydration: true,
    }
  )
);
