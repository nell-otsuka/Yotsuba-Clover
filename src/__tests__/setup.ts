import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

if (typeof document !== 'undefined') {
  afterEach(() => {
    if (
      typeof document !== 'undefined' &&
      document.body &&
      typeof document.body.removeChild === 'function'
    ) {
      cleanup();
    }
  });
}
