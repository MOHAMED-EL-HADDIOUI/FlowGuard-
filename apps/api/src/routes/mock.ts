import type { FastifyInstance } from 'fastify';
import { authenticateApiKey } from '../plugins/auth.js';
import { pool } from '../db.js';

/**
 * Mock Server Generator - Generate mock servers from captured contracts
 */
export async function mockRoutes(fastify: FastifyInstance) {

  // ── Generate Mock Server Config ────────────────────────────────────────────
  fastify.get('/services/:serviceId/mock/config', async (request, reply) => {
    const { serviceId } = request.params as { serviceId: string };
    const { env = 'production' } = request.query as { env?: string };

    const auth = await authenticateApiKey(request, reply, 'read');
    if (!auth) return;

    // IDOR check: verify the service belongs to the authenticated user's org
    const svcCheck = await pool.query('SELECT org_id FROM services WHERE id = $1', [serviceId]);
    if (svcCheck.rows.length === 0 || svcCheck.rows[0].org_id !== auth.orgId) {
      return reply.forbidden('Access denied');
    }

    // Get service details
    const serviceResult = await pool.query(
      `SELECT s.*, o.slug as org_slug FROM services s
       JOIN organizations o ON s.org_id = o.id
       WHERE s.id = $1`,
      [serviceId]
    );

    if (serviceResult.rows.length === 0) {
      return reply.status(404).send({ error: { code: 'NOT_FOUND', message: 'Service not found' }});
    }

    const service = serviceResult.rows[0];

    // Get environment
    const envResult = await pool.query(
      `SELECT id FROM environments WHERE service_id = $1 AND name = $2`,
      [serviceId, env]
    );

    if (envResult.rows.length === 0) {
      return reply.status(404).send({ error: { code: 'NOT_FOUND', message: 'Environment not found' }});
    }

    const envId = envResult.rows[0].id;

    // Get all endpoints with their schemas and sample data
    const endpointsResult = await pool.query(
      `SELECT ep.id, ep.method, ep.path_pattern,
              sv.request_schema, sv.response_schema,
              sv.sample_count
       FROM endpoints ep
       LEFT JOIN schema_versions sv ON ep.id = sv.endpoint_id AND sv.is_canonical = true
       WHERE ep.env_id = $1
       ORDER BY ep.path_pattern, ep.method`,
      [envId]
    );

    // Generate mock config
    const mockConfig = {
      service: {
        id: service.id,
        name: service.name,
        port: 3000 + Math.floor(Math.random() * 1000),
      },
      endpoints: endpointsResult.rows.map((ep: any) => ({
        method: ep.method,
        path: ep.path_pattern.replace(/:(\w+)/g, '{$1}'), // Convert to mock server format
        requestSchema: ep.request_schema,
        responseSchema: ep.response_schema,
        sampleCount: ep.sample_count,
      })),
      generatedAt: new Date().toISOString(),
    };

    reply.send(mockConfig);
  });

  // ── Generate Mock Server Code ──────────────────────────────────────────────
  fastify.get('/services/:serviceId/mock/generate', async (request, reply) => {
    const { serviceId } = request.params as { serviceId: string };
    const { target = 'node' } = request.query as { target?: 'node' | 'python' | 'go' };

    const auth = await authenticateApiKey(request, reply, 'read');
    if (!auth) return;

    // IDOR check: verify the service belongs to the authenticated user's org
    const svcCheck = await pool.query('SELECT org_id FROM services WHERE id = $1', [serviceId]);
    if (svcCheck.rows.length === 0 || svcCheck.rows[0].org_id !== auth.orgId) {
      return reply.forbidden('Access denied');
    }

    // Get service and endpoints (same as above)
    const serviceResult = await pool.query(
      `SELECT s.*, o.slug as org_slug FROM services s
       JOIN organizations o ON s.org_id = o.id
       WHERE s.id = $1`,
      [serviceId]
    );

    if (serviceResult.rows.length === 0) {
      return reply.status(404).send({ error: { code: 'NOT_FOUND', message: 'Service not found' }});
    }

    const service = serviceResult.rows[0];

    const envResult = await pool.query(
      `SELECT id FROM environments WHERE service_id = $1 AND name = 'production'`,
      [serviceId]
    );

    if (envResult.rows.length === 0) {
      return reply.status(404).send({ error: { code: 'NOT_FOUND', message: 'No production environment' }});
    }

    const envId = envResult.rows[0].id;

    const endpointsResult = await pool.query(
      `SELECT ep.method, ep.path_pattern, sv.response_schema
       FROM endpoints ep
       LEFT JOIN schema_versions sv ON ep.id = sv.endpoint_id AND sv.is_canonical = true
       WHERE ep.env_id = $1`,
      [envId]
    );

    let code: string;
    let filename: string;
    let language: string;

    switch (target) {
      case 'python':
        {
          const result = generatePythonMock(service, endpointsResult.rows);
          code = result.code;
          filename = result.filename;
          language = 'python';
        }
        break;
      case 'go':
        {
          const result = generateGoMock(service, endpointsResult.rows);
          code = result.code;
          filename = result.filename;
          language = 'go';
        }
        break;
      case 'node':
      default:
        {
          const result = generateNodeMock(service, endpointsResult.rows);
          code = result.code;
          filename = result.filename;
          language = 'node';
        }
        break;
    }

    reply.send({
      service: service.name,
      language,
      filename,
      code,
      instructions: getRunInstructions(language, filename),
    });
  });

  // ── Generate WireMock Config ───────────────────────────────────────────────
  fastify.get('/services/:serviceId/mock/wiremock', async (request, reply) => {
    const { serviceId } = request.params as { serviceId: string };

    const auth = await authenticateApiKey(request, reply, 'read');
    if (!auth) return;

    // IDOR check: verify the service belongs to the authenticated user's org
    const svcCheck = await pool.query('SELECT org_id FROM services WHERE id = $1', [serviceId]);
    if (svcCheck.rows.length === 0 || svcCheck.rows[0].org_id !== auth.orgId) {
      return reply.forbidden('Access denied');
    }

    const serviceResult = await pool.query(
      `SELECT name FROM services WHERE id = $1`,
      [serviceId]
    );

    if (serviceResult.rows.length === 0) {
      return reply.status(404).send({ error: { code: 'NOT_FOUND', message: 'Service not found' }});
    }

    const envResult = await pool.query(
      `SELECT id FROM environments WHERE service_id = $1 AND name = 'production'`,
      [serviceId]
    );

    if (envResult.rows.length === 0) {
      return reply.status(404).send({ error: { code: 'NOT_FOUND', message: 'No production environment' }});
    }

    const envId = envResult.rows[0].id;

    const endpointsResult = await pool.query(
      `SELECT ep.method, ep.path_pattern, sv.response_schema
       FROM endpoints ep
       LEFT JOIN schema_versions sv ON ep.id = sv.endpoint_id AND sv.is_canonical = true
       WHERE ep.env_id = $1`,
      [envId]
    );

    // Generate WireMock stub mappings
    const stubMappings = endpointsResult.rows.map((ep: any) => {
      const response = generateSampleResponse(ep.response_schema);
      
      return {
        request: {
          method: ep.method,
          urlPattern: ep.path_pattern.replace(/:(\w+)/g, '[^/]+'),
        },
        response: {
          status: 200,
          headers: {
            'Content-Type': 'application/json',
          },
          jsonBody: response,
          fixedDelayMilliseconds: Math.floor(Math.random() * 100) + 50, // 50-150ms delay
        },
      };
    });

    const wiremockConfig = {
      mappings: stubMappings,
    };

    reply.send(wiremockConfig);
  });

  // ── Generate MSW (Mock Service Worker) Handlers ────────────────────────────
  fastify.get('/services/:serviceId/mock/msw', async (request, reply) => {
    const { serviceId } = request.params as { serviceId: string };

    const auth = await authenticateApiKey(request, reply, 'read');
    if (!auth) return;

    // IDOR check: verify the service belongs to the authenticated user's org
    const svcCheck = await pool.query('SELECT org_id FROM services WHERE id = $1', [serviceId]);
    if (svcCheck.rows.length === 0 || svcCheck.rows[0].org_id !== auth.orgId) {
      return reply.forbidden('Access denied');
    }

    const serviceResult = await pool.query(
      `SELECT name FROM services WHERE id = $1`,
      [serviceId]
    );

    const envResult = await pool.query(
      `SELECT id FROM environments WHERE service_id = $1 AND name = 'production'`,
      [serviceId]
    );

    if (envResult.rows.length === 0) {
      return reply.status(404).send({ error: { code: 'NOT_FOUND', message: 'No production environment' }});
    }

    const envId = envResult.rows[0].id;

    const endpointsResult = await pool.query(
      `SELECT ep.method, ep.path_pattern, sv.response_schema
       FROM endpoints ep
       LEFT JOIN schema_versions sv ON ep.id = sv.endpoint_id AND sv.is_canonical = true
       WHERE ep.env_id = $1`,
      [envId]
    );

    const mswHandlers = generateMswHandlers(serviceResult.rows[0].name, endpointsResult.rows);

    reply.send({
      service: serviceResult.rows[0].name,
      handlers: mswHandlers,
      setup: getMswSetup(serviceResult.rows[0].name),
    });
  });
}

/**
 * Generate Node.js mock server code
 */
function generateNodeMock(service: any, endpoints: any[]): { code: string; filename: string } {
  const endpointHandlers = endpoints.map((ep: any) => {
    const response = generateSampleResponse(ep.response_schema);
    const path = ep.path_pattern.replace(/:(\w+)/g, ':$1');
    
    return `
app.${ep.method.toLowerCase()}('${path}', (req, res) => {
  // Extract path params
  const params = req.params;
  
  // Simulate realistic response
  res.json(${JSON.stringify(response, null, 2)});
});`;
  }).join('\n');

  const code = `/**
 * Mock Server for ${service.name}
 * Generated by FlowGuard
 * 
 * Run: npx ts-node ${service.name.toLowerCase().replace(/\s/g, '-')}-mock.ts
 */

import express from 'express';

const app = express();
const PORT = process.env.PORT || ${3000 + Math.floor(Math.random() * 1000)};

app.use(express.json());

// Health check
app.get('/health', (req, res) => {
  res.json({ status: 'ok', service: '${service.name}' });
});

${endpointHandlers}

app.listen(PORT, () => {
  console.log(\`🚀 Mock server for ${service.name} running on http://localhost:\${PORT}\`);
  console.log(\`📝 Endpoints:\`);
${endpoints.map((ep: any) => `  console.log('  ${ep.method} ${ep.path_pattern}');`).join('\n')}
});
`;

  return {
    code,
    filename: `${service.name.toLowerCase().replace(/\s/g, '-')}-mock.ts`,
  };
}

/**
 * Generate Python mock server code
 */
function generatePythonMock(service: any, endpoints: any[]): { code: string; filename: string } {
  const endpointHandlers = endpoints.map((ep: any) => {
    const response = generateSampleResponse(ep.response_schema);
    const path = ep.path_pattern.replace(/:(\w+)/g, '<$1>');
    
    return `
@app.route('${path}', methods=['${ep.method}'])
def ${ep.method.toLowerCase()}_${path.replace(/\//g, '_').replace(/<|>/g, '')}(**kwargs):
    return jsonify(${JSON.stringify(response)})`;
  }).join('\n');

  const code = `"""
Mock Server for ${service.name}
Generated by FlowGuard

Run: python ${service.name.lower().replace(' ', '_')}_mock.py
"""

from flask import Flask, jsonify

app = Flask(__name__)
PORT = ${3000 + Math.floor(Math.random() * 1000)}

@app.route('/health')
def health():
    return jsonify({'status': 'ok', 'service': '${service.name}'})

${endpointHandlers}

if __name__ == '__main__':
    print(f"🚀 Mock server for ${service.name} running on http://localhost:{PORT}")
    app.run(port=PORT, debug=False)
`;

  return {
    code,
    filename: `${service.name.toLowerCase().replace(/\s/g, '_')}_mock.py`,
  };
}

/**
 * Generate Go mock server code
 */
function generateGoMock(service: any, endpoints: any[]): { code: string; filename: string } {
  const endpointHandlers = endpoints.map((ep: any) => {
    const response = generateSampleResponse(ep.response_schema);
    
    return `
	r.HandleFunc("${ep.path_pattern}", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(${JSON.stringify(response)})
	}).Methods("${ep.method}")`;
  }).join('\n');

  const code = `// Mock Server for ${service.name}
// Generated by FlowGuard
//
// Run: go run ${service.name.toLowerCase().replace(/\s/g, '-')}-mock.go

package main

import (
	"encoding/json"
	"fmt"
	"net/http"
	"github.com/gorilla/mux"
)

func main() {
	r := mux.NewRouter()
	
	r.HandleFunc("/health", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"status": "ok",
			"service": "${service.name}",
		})
	}).Methods("GET")
${endpointHandlers}

	port := ${3000 + Math.floor(Math.random() * 1000)}
	fmt.Printf("🚀 Mock server for ${service.name} running on http://localhost:%d\\n", port)
	http.ListenAndServe(fmt.Sprintf(":%d", port), r)
}
`;

  return {
    code,
    filename: `${service.name.toLowerCase().replace(/\s/g, '-')}-mock.go`,
  };
}

/**
 * Generate sample response from schema
 */
function generateSampleResponse(schema: any): any {
  if (!schema) return {};
  
  const sample: any = {};
  
  if (schema.properties) {
    for (const [key, value] of Object.entries(schema.properties as any)) {
      const prop = value as any;
      sample[key] = generateSampleValue(prop);
    }
  }
  
  return sample;
}

/**
 * Generate sample value based on schema type
 */
function generateSampleValue(schema: any): any {
  const type = schema.type || 'string';
  
  switch (type) {
    case 'string':
      if (schema.format === 'email') return 'user@example.com';
      if (schema.format === 'date-time') return new Date().toISOString();
      if (schema.enum) return schema.enum[0];
      return 'sample_string';
    case 'number':
      return schema.minimum || 0;
    case 'integer':
      return schema.minimum || 0;
    case 'boolean':
      return true;
    case 'array':
      if (schema.items) {
        return [generateSampleValue(schema.items)];
      }
      return [];
    case 'object':
      const obj: any = {};
      if (schema.properties) {
        for (const [key, value] of Object.entries(schema.properties)) {
          obj[key] = generateSampleValue(value);
        }
      }
      return obj;
    default:
      return null;
  }
}

/**
 * Generate MSW handlers
 */
function generateMswHandlers(serviceName: string, endpoints: any[]): string {
  const handlers = endpoints.map((ep: any) => {
    const response = generateSampleResponse(ep.response_schema);
    const path = ep.path_pattern.replace(/:(\w+)/g, ':$1');
    
    return `
  rest.${ep.method.toLowerCase()}('/api${path}', (req, res, ctx) => {
    return res(
      ctx.delay(${50 + Math.floor(Math.random() * 100)}),
      ctx.json(${JSON.stringify(response)})
    );
  }),`;
  }).join('\n');

  return `// MSW Handlers for ${serviceName}
import { rest } from 'msw';

export const handlers = [
${handlers}
];`;
}

/**
 * Get MSW setup code
 */
function getMswSetup(serviceName: string): string {
  return `// setupTests.ts
import { setupServer } from 'msw/node';
import { handlers } from './${serviceName.toLowerCase().replace(/\s/g, '-')}-handlers';

export const server = setupServer(...handlers);

beforeAll(() => server.listen());
afterEach(() => server.resetHandlers());
afterAll(() => server.close());`;
}

/**
 * Get run instructions for generated code
 */
function getRunInstructions(language: string, filename: string): string[] {
  switch (language) {
    case 'node':
      return [
        `npm install express @types/express`,
        `npx ts-node ${filename}`,
      ];
    case 'python':
      return [
        `pip install flask`,
        `python ${filename}`,
      ];
    case 'go':
      return [
        `go get github.com/gorilla/mux`,
        `go run ${filename}`,
      ];
    default:
      return [];
  }
}
