export function createSmsProvider(adapter = null) {
  if (!adapter) {
    return {
      available: false,
      async sendOtp() {
        throw new Error('sms_provider_unavailable');
      },
    };
  }
  if (typeof adapter.sendOtp !== 'function') {
    throw new TypeError('SMS provider adapter must implement sendOtp');
  }
  return { ...adapter, available: true };
}

// Inject a compliant SMS delivery adapter before enabling production OTP login.
export const smsProvider = createSmsProvider();
