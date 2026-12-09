'use client';

import { readJSON, writeJSON } from './safe-storage';

/** A display-only mirror of the authenticated customer for the client header. */

export interface LocalAccount {
  fullName: string;
  email: string;
  phone?: string;
  /** ISO timestamp the record was created — purely informational. */
  joinedAt: string;
}

const KEY = 'ajooba-account-v1';

const listeners = new Set<() => void>();
let boundWindow: Window | null = null;

function notify() {
  for (const l of listeners) l();
}

function bindStorageListener() {
  if (
    typeof window === 'undefined' ||
    typeof window.addEventListener !== 'function' ||
    boundWindow === window
  ) {
    return;
  }
  boundWindow = window;
  window.addEventListener('storage', (event: StorageEvent) => {
    if (event.key === null || event.key === KEY) {
      notify();
    }
  });
}

export const accountStore = {
  read(): LocalAccount | null {
    return readJSON<LocalAccount | null>(KEY, null);
  },
  write(account: LocalAccount): void {
    writeJSON(KEY, account);
    notify();
  },
  signOut(): void {
    writeJSON<null>(KEY, null);
    notify();
  },
  subscribe(listener: () => void): () => void {
    bindStorageListener();
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
};
