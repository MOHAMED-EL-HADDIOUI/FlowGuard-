import * as core from '@actions/core';
import * as github from '@actions/github';

async function run() {
  try {
    const apiKey = core.getInput('api-key', { required: true });
    core.setSecret(apiKey);
    const service = core.getInput('service', { required: true });
    const env = core.getInput('env') || 'production';
    const sinceInput = core.getInput('since') || '24h';
    const failOnBreaking = core.getInput('fail-on-breaking') === 'true';

    core.info(`🛡️ FlowGuard: Checking contracts for service "${service}" against "${env}"...`);

    // Convert since (e.g. 24h) to ISO string
    const now = new Date();
    const durationMatch = sinceInput.match(/^(\d+)([hdm])$/);
    if (!durationMatch) {
      throw new Error(`Invalid 'since' format: ${sinceInput}. Use '24h', '7d', etc.`);
    }
    const [_, value, unit] = durationMatch;
    const sinceDate = new Date(now);
    if (unit === 'h') sinceDate.setHours(now.getHours() - parseInt(value));
    if (unit === 'd') sinceDate.setDate(now.getDate() - parseInt(value));
    if (unit === 'm') sinceDate.setMonth(now.getMonth() - parseInt(value));

    const since = sinceDate.toISOString();

    const url = `https://api.flowguard.dev/v1/contracts/${encodeURIComponent(service)}/diff?env=${encodeURIComponent(env)}&since=${since}`;

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 30000);
    try {
      const response = await fetch(url, {
        headers: {
          'Authorization': `Bearer ${apiKey}`
        },
        signal: controller.signal
      });

      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`FlowGuard API error: ${response.status} - ${errorText}`);
      }

      const data = await response.json() as Record<string, any>;

      if (data.hasBreakingChanges) {
        core.setFailed(`❌ FlowGuard detected BREAKING CHANGES in service "${service}"!`);

        console.table(data.changes.map((c: Record<string, any>) => ({
          Severity: c.severity_max,
          Endpoint: `${c.method} ${c.path}`,
          Summary: c.changes[0]?.message || 'Structural change'
        })));

        core.info(`View details: https://flowguard.dev/services/${service}/changes`);
      } else {
        core.info(`✅ FlowGuard: No breaking changes detected for "${service}". Safe to deploy!`);

        if (data.summary.medium > 0 || data.summary.low > 0) {
          core.info(`ℹ️ Note: Found ${data.summary.medium + data.summary.low} non-breaking changes.`);
        }
      }
    } finally {
      clearTimeout(timeoutId);
    }

  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    core.setFailed(`FlowGuard Action failed: ${errorMessage}`);
  }
}

run();
