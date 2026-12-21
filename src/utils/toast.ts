export type TwToastType = 'success' | 'info' | 'warning' | 'error';

export interface TwToastItem {
  id: number;
  message: string;
  type: TwToastType;
}

type ToastListener = (toast: TwToastItem | null) => void;

const listeners = new Set<ToastListener>();
let activeTimer: number | null = null;

export function showTwToast(message: string, type: TwToastType = 'info'): void {
  const item: TwToastItem = { id: Date.now() + Math.floor(Math.random() * 1000), message, type };
  if (activeTimer !== null) {
    window.clearTimeout(activeTimer);
    activeTimer = null;
  }
  listeners.forEach((fn) => fn(item));
  activeTimer = window.setTimeout(() => {
    listeners.forEach((fn) => fn(null));
    activeTimer = null;
  }, 3000);
}

export function subscribeTwToast(listener: ToastListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

declare global {
  interface Window {
    showTwToast?: (message: string, type?: TwToastType) => void;
  }
}

if (typeof window !== 'undefined') {
  window.showTwToast = showTwToast;
}
