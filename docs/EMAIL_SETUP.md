# Email Alerts Setup Guide

FlowGuard supports multiple email providers for sending breaking change alerts. This guide covers setup for AWS SES, SendGrid, and development mode.

## Configuration

Email alerts are configured via environment variables in the worker service (`apps/worker/.env`).

### Environment Variables

```bash
# Email provider: 'ses', 'sendgrid', or 'mock'
EMAIL_PROVIDER=ses

# From address for alert emails
EMAIL_FROM=alerts@flowguard.dev

# Dashboard URL (used in email links)
DASHBOARD_URL=https://app.flowguard.dev
```

## AWS SES Setup

AWS Simple Email Service (SES) is the recommended production email provider.

### Prerequisites

1. **AWS Account** with SES enabled
2. **Verified sender email** or domain in SES
3. **IAM credentials** with SES send permissions

### Step 1: Verify Your Email/Domain

In the AWS SES console:

1. Navigate to **Verified identities**
2. Click **Create identity**
3. Choose **Email address** or **Domain**
4. Follow the verification process (email confirmation or DNS records)

### Step 2: Request Production Access

By default, SES accounts are in **sandbox mode** (can only send to verified addresses).

1. In SES console, go to **Account dashboard**
2. Click **Request production access**
3. Fill out the form describing your use case
4. Wait for approval (usually 24-48 hours)

### Step 3: Create IAM User

Create an IAM user with SES send permissions:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": [
        "ses:SendEmail",
        "ses:SendRawEmail"
      ],
      "Resource": "*"
    }
  ]
}
```

### Step 4: Configure Environment Variables

Add to `apps/worker/.env`:

```bash
EMAIL_PROVIDER=ses
EMAIL_FROM=alerts@yourdomain.com
AWS_REGION=us-east-1
AWS_ACCESS_KEY_ID=AKIAIOSFODNN7EXAMPLE
AWS_SECRET_ACCESS_KEY=wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY
DASHBOARD_URL=https://app.flowguard.dev
```

### Step 5: Test Email Delivery

Use the FlowGuard dashboard to send a test alert:

1. Navigate to **Settings → Alerts**
2. Create or edit an email alert rule
3. Click **Send Test Alert**
4. Check the recipient inbox

## SendGrid Setup

SendGrid is an alternative email provider with a simpler setup process.

### Step 1: Create SendGrid Account

1. Sign up at [sendgrid.com](https://sendgrid.com)
2. Verify your email address
3. Complete sender authentication (domain or single sender)

### Step 2: Create API Key

1. Go to **Settings → API Keys**
2. Click **Create API Key**
3. Choose **Restricted Access**
4. Enable **Mail Send** permission
5. Copy the API key (shown only once)

### Step 3: Configure Environment Variables

Add to `apps/worker/.env`:

```bash
EMAIL_PROVIDER=sendgrid
EMAIL_FROM=alerts@yourdomain.com
SENDGRID_API_KEY=SG.xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
DASHBOARD_URL=https://app.flowguard.dev
```

## Development Mode (Mock)

For local development and testing, use mock mode to log emails without sending:

```bash
EMAIL_PROVIDER=mock
EMAIL_FROM=alerts@flowguard.dev
DASHBOARD_URL=http://localhost:3000
```

Mock emails are logged to the console with full content for debugging.

## Using IAM Roles (Recommended for Production)

Instead of access keys, use IAM roles when running on AWS infrastructure (ECS, EKS, EC2):

1. Create an IAM role with the SES send policy (see Step 3 above)
2. Attach the role to your ECS task, EKS pod, or EC2 instance
3. **Omit** `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY` from environment variables
4. The AWS SDK will automatically use the instance role credentials

```bash
EMAIL_PROVIDER=ses
EMAIL_FROM=alerts@yourdomain.com
AWS_REGION=us-east-1
# No access keys needed - uses IAM role
DASHBOARD_URL=https://app.flowguard.dev
```

## Email Template

FlowGuard sends HTML emails with the following features:

- **Responsive design** - works on desktop and mobile
- **Severity highlighting** - critical changes in red, high priority in orange
- **Change details** - type, path, and description for each change
- **Dashboard link** - direct link to view full details
- **Plain text fallback** - for email clients that don't support HTML

## Troubleshooting

### Emails Not Sending

1. **Check worker logs** for error messages:
   ```bash
   docker compose logs worker
   ```

2. **Verify environment variables** are set correctly:
   ```bash
   pnpm --filter @flowguard/worker dev
   # Look for "Email service initialized with AWS SES" or similar
   ```

3. **Test AWS credentials**:
   ```bash
   aws ses verify-email-identity --email-address test@example.com --region us-east-1
   ```

### SES Sandbox Limitations

If in sandbox mode, you can only send to:
- Verified email addresses
- Verified domains

Request production access to send to any address.

### Rate Limits

- **AWS SES**: Default 1 email/second (can request increase)
- **SendGrid**: Varies by plan (100/day on free tier)

FlowGuard's alert worker has built-in rate limiting (100 alerts/minute) to prevent overwhelming email providers.

## Security Best Practices

1. **Use IAM roles** instead of access keys when possible
2. **Rotate credentials** regularly (every 90 days)
3. **Restrict IAM permissions** to only SES send actions
4. **Use environment variables** - never commit credentials to git
5. **Enable MFA** on AWS accounts with SES access
6. **Monitor usage** via AWS CloudWatch or SendGrid dashboard

## Cost Estimates

### AWS SES
- **$0.10 per 1,000 emails** sent
- **$0 for first 62,000 emails/month** if sending from EC2
- No monthly fees

### SendGrid
- **Free tier**: 100 emails/day
- **Essentials**: $19.95/month for 50,000 emails
- **Pro**: $89.95/month for 100,000 emails

## Support

For issues with email delivery:
- Check the [FlowGuard documentation](https://docs.flowguard.dev)
- Review worker logs for error messages
- Contact support at support@flowguard.dev
