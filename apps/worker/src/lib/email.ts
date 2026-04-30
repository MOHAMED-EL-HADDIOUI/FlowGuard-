import { SESClient, SendEmailCommand } from '@aws-sdk/client-ses';
import { config } from '../config.js';

/**
 * Email service for sending alert notifications
 * Supports AWS SES and SendGrid
 */

interface EmailOptions {
  to: string | string[];
  subject: string;
  html: string;
  text?: string;
}

interface EmailProvider {
  send(options: EmailOptions): Promise<void>;
}

/**
 * AWS SES Email Provider
 */
class SESEmailProvider implements EmailProvider {
  private client: SESClient;
  private fromEmail: string;

  constructor() {
    this.client = new SESClient({
      region: config.AWS_REGION || 'us-east-1',
      credentials: config.AWS_ACCESS_KEY_ID && config.AWS_SECRET_ACCESS_KEY
        ? {
            accessKeyId: config.AWS_ACCESS_KEY_ID,
            secretAccessKey: config.AWS_SECRET_ACCESS_KEY,
          }
        : undefined, // Use IAM role if credentials not provided
    });
    this.fromEmail = config.EMAIL_FROM || 'alerts@flowguard.dev';
  }

  async send(options: EmailOptions): Promise<void> {
    const recipients = Array.isArray(options.to) ? options.to : [options.to];

    const command = new SendEmailCommand({
      Source: this.fromEmail,
      Destination: {
        ToAddresses: recipients,
      },
      Message: {
        Subject: {
          Data: options.subject,
          Charset: 'UTF-8',
        },
        Body: {
          Html: {
            Data: options.html,
            Charset: 'UTF-8',
          },
          Text: options.text
            ? {
                Data: options.text,
                Charset: 'UTF-8',
              }
            : undefined,
        },
      },
    });

    await this.client.send(command);
  }
}

/**
 * SendGrid Email Provider
 */
class SendGridEmailProvider implements EmailProvider {
  private apiKey: string;
  private fromEmail: string;

  constructor() {
    this.apiKey = config.SENDGRID_API_KEY!;
    this.fromEmail = config.EMAIL_FROM || 'alerts@flowguard.dev';
  }

  async send(options: EmailOptions): Promise<void> {
    const recipients = Array.isArray(options.to) ? options.to : [options.to];

    const response = await fetch('https://api.sendgrid.com/v3/mail/send', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${this.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        personalizations: [
          {
            to: recipients.map(email => ({ email })),
          },
        ],
        from: { email: this.fromEmail },
        subject: options.subject,
        content: [
          {
            type: 'text/html',
            value: options.html,
          },
          ...(options.text
            ? [
                {
                  type: 'text/plain',
                  value: options.text,
                },
              ]
            : []),
        ],
      }),
    });

    if (!response.ok) {
      const error = await response.text();
      throw new Error(`SendGrid API error: ${error}`);
    }
  }
}

/**
 * Mock Email Provider (for development/testing)
 */
class MockEmailProvider implements EmailProvider {
  async send(options: EmailOptions): Promise<void> {
    console.log('📧 [MOCK EMAIL]');
    console.log('To:', options.to);
    console.log('Subject:', options.subject);
    console.log('HTML:', options.html.substring(0, 100) + '...');
    console.log('---');
  }
}

/**
 * Email service singleton
 */
class EmailService {
  private provider: EmailProvider;

  constructor() {
    // Select provider based on configuration
    if (config.EMAIL_PROVIDER === 'ses' && config.AWS_REGION) {
      this.provider = new SESEmailProvider();
      console.log('✅ Email service initialized with AWS SES');
    } else if (config.EMAIL_PROVIDER === 'sendgrid' && config.SENDGRID_API_KEY) {
      this.provider = new SendGridEmailProvider();
      console.log('✅ Email service initialized with SendGrid');
    } else {
      this.provider = new MockEmailProvider();
      console.warn('⚠️  Email service using MOCK provider (development mode)');
    }
  }

  /**
   * Send an email
   */
  async send(options: EmailOptions): Promise<void> {
    try {
      await this.provider.send(options);
    } catch (error) {
      console.error('Failed to send email:', error);
      throw error;
    }
  }

  /**
   * Send breaking change alert email
   */
  async sendBreakingChangeAlert(options: {
    to: string | string[];
    serviceName: string;
    endpoint: string;
    changes: Array<{
      type: string;
      severity: string;
      path: string;
      message: string;
    }>;
    dashboardUrl: string;
  }): Promise<void> {
    const criticalChanges = options.changes.filter(c => c.severity === 'CRITICAL');
    const highChanges = options.changes.filter(c => c.severity === 'HIGH');

    const subject = `🚨 Breaking Changes Detected: ${options.serviceName} ${options.endpoint}`;

    const html = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Breaking Changes Alert</title>
</head>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; padding: 20px;">
  <div style="background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); padding: 30px; border-radius: 8px 8px 0 0; text-align: center;">
    <h1 style="color: white; margin: 0; font-size: 24px;">⚠️ Breaking Changes Detected</h1>
  </div>

  <div style="background: #f9fafb; padding: 30px; border: 1px solid #e5e7eb; border-top: none; border-radius: 0 0 8px 8px;">
    <p style="font-size: 16px; margin-top: 0;">
      Breaking changes have been detected in your API contract:
    </p>

    <div style="background: white; padding: 20px; border-radius: 6px; border-left: 4px solid #ef4444; margin: 20px 0;">
      <h2 style="margin-top: 0; font-size: 18px; color: #1f2937;">
        ${options.serviceName}
      </h2>
      <p style="margin: 5px 0; color: #6b7280;">
        <strong>Endpoint:</strong> ${options.endpoint}
      </p>
      <p style="margin: 5px 0; color: #6b7280;">
        <strong>Total Changes:</strong> ${options.changes.length}
        ${criticalChanges.length > 0 ? `(${criticalChanges.length} CRITICAL)` : ''}
        ${highChanges.length > 0 ? `(${highChanges.length} HIGH)` : ''}
      </p>
    </div>

    ${criticalChanges.length > 0 ? `
    <div style="margin: 20px 0;">
      <h3 style="color: #dc2626; font-size: 16px; margin-bottom: 10px;">🔴 Critical Changes</h3>
      ${criticalChanges.map(change => `
        <div style="background: #fef2f2; padding: 12px; border-radius: 4px; margin-bottom: 8px; border-left: 3px solid #dc2626;">
          <strong style="color: #991b1b;">${change.type}</strong>
          <p style="margin: 5px 0 0 0; color: #7f1d1d; font-size: 14px;">
            ${change.path}: ${change.message}
          </p>
        </div>
      `).join('')}
    </div>
    ` : ''}

    ${highChanges.length > 0 ? `
    <div style="margin: 20px 0;">
      <h3 style="color: #ea580c; font-size: 16px; margin-bottom: 10px;">🟠 High Priority Changes</h3>
      ${highChanges.map(change => `
        <div style="background: #fff7ed; padding: 12px; border-radius: 4px; margin-bottom: 8px; border-left: 3px solid #ea580c;">
          <strong style="color: #9a3412;">${change.type}</strong>
          <p style="margin: 5px 0 0 0; color: #7c2d12; font-size: 14px;">
            ${change.path}: ${change.message}
          </p>
        </div>
      `).join('')}
    </div>
    ` : ''}

    <div style="margin: 30px 0; text-align: center;">
      <a href="${options.dashboardUrl}" style="display: inline-block; background: #3b82f6; color: white; padding: 12px 24px; text-decoration: none; border-radius: 6px; font-weight: 500;">
        View in Dashboard →
      </a>
    </div>

    <div style="margin-top: 30px; padding-top: 20px; border-top: 1px solid #e5e7eb; font-size: 14px; color: #6b7280;">
      <p style="margin: 5px 0;">
        <strong>What should I do?</strong>
      </p>
      <ul style="margin: 10px 0; padding-left: 20px;">
        <li>Review the changes in your dashboard</li>
        <li>Assess impact on downstream consumers</li>
        <li>Coordinate with affected teams</li>
        <li>Consider rolling back if unintentional</li>
      </ul>
    </div>

    <div style="margin-top: 20px; padding: 15px; background: #eff6ff; border-radius: 6px; font-size: 13px; color: #1e40af;">
      💡 <strong>Tip:</strong> Configure your alert rules in the dashboard to customize which changes trigger notifications.
    </div>
  </div>

  <div style="text-align: center; margin-top: 20px; font-size: 12px; color: #9ca3af;">
    <p>
      You're receiving this because you have alert rules configured for this service.
      <br>
      <a href="${options.dashboardUrl}/settings/alerts" style="color: #6b7280;">Manage alert settings</a>
    </p>
  </div>
</body>
</html>
    `;

    const text = `
Breaking Changes Detected

Service: ${options.serviceName}
Endpoint: ${options.endpoint}
Total Changes: ${options.changes.length}

${criticalChanges.length > 0 ? `
CRITICAL CHANGES:
${criticalChanges.map(c => `- ${c.type}: ${c.path} - ${c.message}`).join('\n')}
` : ''}

${highChanges.length > 0 ? `
HIGH PRIORITY CHANGES:
${highChanges.map(c => `- ${c.type}: ${c.path} - ${c.message}`).join('\n')}
` : ''}

View in Dashboard: ${options.dashboardUrl}

What should I do?
- Review the changes in your dashboard
- Assess impact on downstream consumers
- Coordinate with affected teams
- Consider rolling back if unintentional
    `;

    await this.send({
      to: options.to,
      subject,
      html,
      text,
    });
  }
}

// Export singleton instance
export const emailService = new EmailService();
