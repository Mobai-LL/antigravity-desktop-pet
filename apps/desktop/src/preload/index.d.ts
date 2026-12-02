import type { AgpetApi } from './index';

declare global {
  interface Window {
    agpet: AgpetApi;
  }
}

export {};
