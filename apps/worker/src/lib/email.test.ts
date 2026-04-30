import { describe, it, expect } from 'vitest';
import { emailService } from '../lib/email.js';

describe('Email Service', () => {
  it('should send breaking change alert email', async () => {
    const emailOptions = {
      to: 'test@example.com',
      serviceName: 'payment-api',
      endpoint: 'POST /api/payments',
      changes: [
        {
          type: 'FIELD_REMOVED',
          severity: 'CRITICAL',
          path: 'request.body.cardNumber',
          message: 'Required field removed',
        },
        {
          type: 'TYPE_CHANGED',
          severity: 'HIGH',
          path: 'response.200.amount',
          message: 'Type changed from number to string',
        },
      ],
      dashboardUrl: 'https://app.flowguard.dev/services/payment-api',
    };

    // In mock mode, this should not throw
    await expect(
      emailService.sendBreakingChangeAlert(emailOptions)
    ).resolves.not.toThrow();
  });

  it('should send email to multiple recipients', async () => {
    const emailOptions = {
      to: ['dev@example.com', 'ops@example.com'],
      serviceName: 'user-api',
      endpoint: 'GET /api/users/:id',
      changes: [
        {
          type: 'FIELD_REMOVED',
          severity: 'CRITICAL',
          path: 'response.200.email',
          message: 'Required field removed from response',
        },
      ],
      dashboardUrl: 'https://app.flowguard.dev/services/user-api',
    };

    await expect(
      emailService.sendBreakingChangeAlert(emailOptions)
    ).resolves.not.toThrow();
  });

  it('should handle empty changes array', async () => {
    const emailOptions = {
      to: 'test@example.com',
      serviceName: 'test-api',
      endpoint: 'GET /api/test',
      changes: [],
      dashboardUrl: 'https://app.flowguard.dev/services/test-api',
    };

    await expect(
      emailService.sendBreakingChangeAlert(emailOptions)
    ).resolves.not.toThrow();
  });

  it('should send generic email', async () => {
    await expect(
      emailService.send({
        to: 'test@example.com',
        subject: 'Test Email',
        html: '<p>Test content</p>',
        text: 'Test content',
      })
    ).resolves.not.toThrow();
  });
});
