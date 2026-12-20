import { createContext, useContext } from 'react';
import { useStore } from 'zustand';
import { useProjectStore } from './projectStore';

// Keep the WebGL canvas and camera mounted when its data source changes.
export const ViewportStore = createContext(useProjectStore);
type State = ReturnType<typeof useProjectStore.getState>;
export function useViewportStore(): State;
export function useViewportStore<T>(select: (state: State) => T): T;
export function useViewportStore<T>(select?: (state: State) => T) {
  return useStore(useContext(ViewportStore), select ?? ((state: State) => state as T));
}
