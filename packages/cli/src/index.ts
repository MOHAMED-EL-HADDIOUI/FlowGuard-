#!/usr/bin/env node

/**
 * FlowGuard CLI
 * 
 * Usage:
 *   flowguard <command> [options]
 * 
 * Commands:
 *   check          Check for breaking changes
 *   export         Export OpenAPI/GraphQL/gRPC schemas
 *   mock           Generate mock server
 *   docs           Generate API documentation
 *   status         Get service health status
 *   impact         Analyze service dependencies
 *   stream         Connect to real-time event stream
 *   login          Authenticate with FlowGuard
 *   whoami         Show current user/org
 *   version        Show CLI version
 */

import { Command } from 'commander';
import { createWriteStream, writeFileSync } from 'fs';
import { join } from 'path';
import { promisify } from 'util';
import { pipeline } from 'stream';

const pipelineAsync = promisify(pipeline);

const program = new Command();
const VERSION = '1.0.0';
const DEFAULT_API_URL = 'https://api.flowguard.dev/v1';

// Load or get API key
function getApiKey(): string {
  return process.env.FLOWGUARD_API_KEY || '';
}

function getApiUrl(): string {
  return process.env.FLOWGUARD_API_URL || DEFAULT_API_URL;
}

async function apiRequest(endpoint: string, options: RequestInit = {}): Promise<any> {
  const apiKey = getApiKey();
  const apiUrl = getApiUrl();

  const response = await fetch(`${apiUrl}${endpoint}`, {
    ...options,
    headers: {
      'Authorization': `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      ...options.headers,
    },
  });

  if (!response.ok) {
    const error = await response.text();
    throw new Error(`API Error: ${response.status} - ${error}`);
  }

  return response.json() as Promise<any>;
}

program
  .name('flowguard')
  .version(VERSION)
  .description('FlowGuard CLI - API Contract Testing');

// ─── check command ────────────────────────────────────────────────────────────
program
  .command('check')
  .description('Check for breaking changes in a service')
  .requiredOption('-s, --service <name>', 'Service name')
  .option('-e, --env <environment>', 'Environment', 'production')
  .option('--since <time>', 'Check since (e.g., 24h, 7d)', '24h')
  .option('--fail-on <severity>', 'Fail on severity', 'critical')
  .option('-o, --output <file>', 'Output file')
  .action(async (options) => {
    try {
      console.log(`🔍 Checking breaking changes for ${options.service}...`);
      
      const sinceDate = new Date();
      const match = options.since.match(/^(\d+)([hd])$/);
      if (match) {
        const [, value, unit] = match;
        if (unit === 'h') sinceDate.setHours(sinceDate.getHours() - parseInt(value));
        if (unit === 'd') sinceDate.setDate(sinceDate.getDate() - parseInt(value));
      }

      const result = await apiRequest(
        `/contracts/${encodeURIComponent(options.service)}/diff?env=${encodeURIComponent(options.env)}&since=${sinceDate.toISOString()}`
      );

      if (options.output) {
        writeFileSync(options.output, JSON.stringify(result, null, 2));
        console.log(`📄 Results saved to ${options.output}`);
      }

      if (result.hasBreakingChanges) {
        const severityThreshold = ['critical', 'high', 'medium', 'low'].indexOf(options.failOn);
        const detectedSeverity = ['critical', 'high', 'medium', 'low'].indexOf(result.summary.critical > 0 ? 'critical' : result.summary.high > 0 ? 'high' : result.summary.medium > 0 ? 'medium' : 'low');
        
        if (detectedSeverity <= severityThreshold) {
          console.log('❌ Breaking changes detected:');
          for (const change of result.changes.slice(0, 5)) {
            console.log(`   ${change.severity_max}: ${change.endpoint}`);
          }
          if (result.changes.length > 5) {
            console.log(`   ... and ${result.changes.length - 5} more`);
          }
          process.exit(1);
        }
      }

      console.log('✅ No breaking changes detected. Safe to deploy!');
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      console.error(`Error: ${errorMessage}`);
      process.exit(1);
    }
  });

// ─── export command ───────────────────────────────────────────────────────────
program
  .command('export')
  .description('Export API schemas')
  .requiredOption('-s, --service <id>', 'Service ID')
  .option('-f, --format <format>', 'Output format (openapi, graphql, grpc, proto)', 'openapi')
  .option('-o, --output <file>', 'Output file')
  .action(async (options) => {
    try {
      console.log(`📦 Exporting ${options.format} schema for ${options.service}...`);
      
      const result = await apiRequest(`/services/${encodeURIComponent(options.service)}/export/${encodeURIComponent(options.format)}`);
      
      const output = options.format === 'openapi' && !options.output?.endsWith('.json')
        ? JSON.stringify(result, null, 2)
        : result.sdl || result.content || JSON.stringify(result, null, 2);

      if (options.output) {
        writeFileSync(options.output, output);
        console.log(`📄 Exported to ${options.output}`);
      } else {
        console.log(output);
      }
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      console.error(`Error: ${errorMessage}`);
      process.exit(1);
    }
  });

// ─── mock command ─────────────────────────────────────────────────────────────
program
  .command('mock')
  .description('Generate mock server')
  .requiredOption('-s, --service <id>', 'Service ID')
  .option('-t, --target <target>', 'Target (node, python, go)', 'node')
  .option('-o, --output <file>', 'Output file')
  .action(async (options) => {
    try {
      console.log(`🎭 Generating ${options.target} mock server for ${options.service}...`);
      
      const result = await apiRequest(`/services/${encodeURIComponent(options.service)}/mock/generate?target=${encodeURIComponent(options.target)}`);
      
      if (options.output) {
        writeFileSync(options.output, result.code);
        console.log(`📄 Mock server saved to ${options.output}`);
        console.log(`\nRun with: ${options.target === 'node' ? `npx ts-node ${options.output}` : options.target === 'python' ? `python ${options.output}` : `go run ${options.output}`}`);
      } else {
        console.log(result.code);
      }
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      console.error(`Error: ${errorMessage}`);
      process.exit(1);
    }
  });

// ─── docs command ─────────────────────────────────────────────────────────────
program
  .command('docs')
  .description('Generate API documentation')
  .requiredOption('-s, --service <id>', 'Service ID')
  .option('-f, --format <format>', 'Output format (markdown, html)', 'markdown')
  .option('-o, --output <file>', 'Output file')
  .action(async (options) => {
    try {
      console.log(`📚 Generating documentation for ${options.service}...`);
      
      const result = await apiRequest(`/services/${encodeURIComponent(options.service)}/ai/docs?format=${encodeURIComponent(options.format)}`);
      
      if (options.output) {
        writeFileSync(options.output, result.content);
        console.log(`📄 Documentation saved to ${options.output}`);
      } else {
        console.log(result.content);
      }
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      console.error(`Error: ${errorMessage}`);
      process.exit(1);
    }
  });

// ─── status command ───────────────────────────────────────────────────────────
program
  .command('status')
  .description('Get service health status')
  .requiredOption('-s, --service <id>', 'Service ID')
  .action(async (options) => {
    try {
      console.log(`📊 Getting health status for ${options.service}...`);
      
      const health = await apiRequest(`/services/${encodeURIComponent(options.service)}/health`);
      
      console.log(`\nService: ${health.service?.name || options.service}`);
      console.log(`Health Score: ${(health as Record<string, any>).score}/100 (${(health as Record<string, any>).grade})`);
      console.log(`\nBreakdown:`);
      console.log(`  Stability:   ${health.breakdown?.stability || 'N/A'}`);
      console.log(`  Performance: ${health.breakdown?.performance || 'N/A'}`);
      console.log(`  Reliability: ${health.breakdown?.reliability || 'N/A'}`);
      
      if (health.recommendations?.length > 0) {
        console.log(`\nRecommendations:`);
        health.recommendations.forEach((r: string) => console.log(`  • ${r}`));
      }
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      console.error(`Error: ${errorMessage}`);
      process.exit(1);
    }
  });

// ─── impact command ───────────────────────────────────────────────────────────
program
  .command('impact')
  .description('Analyze service dependencies')
  .requiredOption('-s, --service <id>', 'Service ID')
  .action(async (options) => {
    try {
      console.log(`🕸️  Analyzing impact for ${options.service}...`);
      
      const impact = await apiRequest(`/services/${encodeURIComponent(options.service)}/impact`);
      
      console.log(`\nService: ${impact.service?.name || options.service}`);
      console.log(`Impact Score: ${impact.impact?.score}/100`);
      console.log(`Consumers: ${impact.impact?.consumerCount || 0}`);
      console.log(`Providers: ${impact.impact?.providerCount || 0}`);
      
      if (impact.consumers?.length > 0) {
        console.log(`\nConsumers:`);
        impact.consumers.forEach((c: any) => console.log(`  • ${c.name}`));
      }
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      console.error(`Error: ${errorMessage}`);
      process.exit(1);
    }
  });

// ─── login command ────────────────────────────────────────────────────────────
program
  .command('login')
  .description('Authenticate with FlowGuard')
  .option('--api-key <key>', 'API key')
  .option('--api-url <url>', 'API URL', DEFAULT_API_URL)
  .action(async (options) => {
    const apiKey = options.apiKey || process.env.FLOWGUARD_API_KEY;
    
    if (!apiKey) {
      console.log('Please provide your API key:');
      console.log('  flowguard login --api-key fg_live_xxxx');
      console.log('\nOr set the FLOWGUARD_API_KEY environment variable.');
      return;
    }

    // Validate API key
    try {
      process.env.FLOWGUARD_API_KEY = apiKey;
      process.env.FLOWGUARD_API_URL = options.apiUrl;
      
      await apiRequest('/organizations/me');
      console.log('✅ Successfully authenticated!');
      console.log('\nSet these environment variables for future use:');
      console.log(`  export FLOWGUARD_API_KEY="${apiKey.slice(0, 8)}${'*'.repeat(Math.max(0, apiKey.length - 8))}"`);
      console.log(`  export FLOWGUARD_API_URL="${options.apiUrl}"`);
    } catch (error: any) {
      console.error(`❌ Authentication failed: ${error.message}`);
      process.exit(1);
    }
  });

// ─── whoami command ───────────────────────────────────────────────────────────
program
  .command('whoami')
  .description('Show current user and organization')
  .action(async () => {
    try {
      const org = await apiRequest('/organizations/me');
      console.log(`Organization: ${org.name}`);
      console.log(`Plan: ${org.plan}`);
      console.log(`Services: ${org.service_count}`);
    } catch (error: any) {
      console.log('Not authenticated. Run: flowguard login');
    }
  });

// ─── stream command ───────────────────────────────────────────────────────────
program
  .command('stream')
  .description('Connect to real-time event stream')
  .option('-s, --services <ids>', 'Filter by services (comma-separated)')
  .option('--severities <levels>', 'Filter by severities (comma-separated)')
  .action(async (options) => {
    try {
      const apiKey = getApiKey();
      const apiUrl = getApiUrl();
      
      let url = `${apiUrl}/stream`;
      const params = new URLSearchParams();
      
      if (options.services) params.append('services', options.services);
      if (options.severities) params.append('severities', options.severities);
      
      if (params.toString()) url += `?${params.toString()}`;

      console.log(`📡 Connecting to real-time stream...`);
      console.log(`   ${url}\n`);

      const response = await fetch(url, {
        headers: { 'Authorization': `Bearer ${apiKey}` },
      });

      if (!response.ok) {
        throw new Error(`Failed to connect: ${response.status}`);
      }

      const reader = response.body?.getReader();
      const decoder = new TextDecoder();

      if (!reader) {
        throw new Error('No response body');
      }

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        const chunk = decoder.decode(value);
        const lines = chunk.split('\n');

        for (const line of lines) {
          if (line.startsWith('data:')) {
            const data = JSON.parse(line.slice(5));
            console.log(`[${data.type || 'event'}]`, JSON.stringify(data.data || data, null, 2));
          }
        }
      }
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      console.error(`Error: ${errorMessage}`);
      process.exit(1);
    }
  });

// Parse and run
program.parse();
