import { config } from './config.js';

export function createKycProvider(adapter = null) {
  if (!adapter) {
    return {
      name: config.kycProvider,
      available: false,
      async startVerification() {
        return { status: 'UNAVAILABLE' };
      },
      async verifyCallback() {
        return null;
      },
    };
  }
  if (typeof adapter.startVerification !== 'function' || typeof adapter.verifyCallback !== 'function') {
    throw new TypeError('KYC provider adapter must implement startVerification and verifyCallback');
  }
  return {
    ...adapter,
    name: adapter.name,
    available: true,
  };
}

// Inject an approved provider adapter here once its production contract is implemented.
export const kycProvider = createKycProvider();
