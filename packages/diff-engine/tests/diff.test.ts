import { describe, it, expect } from 'vitest';
import { diffSchemas, type DiffInput } from '../src/diff.js';

describe('diffSchemas - Field Removal', () => {
  it('should detect required field removal as CRITICAL', () => {
    const prev: DiffInput = {
      request: { type: 'object' },
      response: {
        '200': {
          type: 'object',
          required: ['id', 'email'],
          properties: {
            id: { type: 'string' },
            email: { type: 'string' },
          },
        },
      },
    };

    const next: DiffInput = {
      request: { type: 'object' },
      response: {
        '200': {
          type: 'object',
          required: ['id'],
          properties: {
            id: { type: 'string' },
          },
        },
      },
    };

    const changes = diffSchemas(prev, next);
    expect(changes.length).toBe(1);
    expect(changes[0].type).toBe('FIELD_REMOVED');
    expect(changes[0].severity).toBe('CRITICAL');
    expect(changes[0].path).toBe('response.200.email');
  });

  it('should detect optional field removal from request as HIGH', () => {
    const prev: DiffInput = {
      request: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          optional: { type: 'string' },
        },
      },
      response: { '200': { type: 'object', properties: {} } },
    };

    const next: DiffInput = {
      request: {
        type: 'object',
        properties: {
          id: { type: 'string' },
        },
      },
      response: { '200': { type: 'object', properties: {} } },
    };

    const changes = diffSchemas(prev, next);
    expect(changes.some(c => c.type === 'FIELD_REMOVED' && c.severity === 'HIGH')).toBe(true);
  });

  it('should detect optional field removal from response as MEDIUM', () => {
    const prev: DiffInput = {
      request: { type: 'object' },
      response: {
        '200': {
          type: 'object',
          properties: {
            id: { type: 'string' },
            optional: { type: 'string' },
          },
        },
      },
    };

    const next: DiffInput = {
      request: { type: 'object' },
      response: {
        '200': {
          type: 'object',
          properties: {
            id: { type: 'string' },
          },
        },
      },
    };

    const changes = diffSchemas(prev, next);
    expect(changes.some(c => c.type === 'FIELD_REMOVED' && c.severity === 'MEDIUM')).toBe(true);
  });
});

describe('diffSchemas - Type Changes', () => {
  it('should detect type change as CRITICAL', () => {
    const prev: DiffInput = {
      request: { type: 'object' },
      response: {
        '200': {
          type: 'object',
          properties: {
            age: { type: 'number' },
          },
        },
      },
    };

    const next: DiffInput = {
      request: { type: 'object' },
      response: {
        '200': {
          type: 'object',
          properties: {
            age: { type: 'string' },
          },
        },
      },
    };

    const changes = diffSchemas(prev, next);
    expect(changes.some(c => c.type === 'FIELD_TYPE_CHANGED' && c.severity === 'CRITICAL')).toBe(true);
  });

  it.skip('should detect enum narrowing as HIGH', () => {
    const prev: DiffInput = {
      request: { type: 'object' },
      response: {
        '200': {
          type: 'object',
          properties: {
            status: { type: 'string' },
          },
        },
      },
    };

    const next: DiffInput = {
      request: { type: 'object' },
      response: {
        '200': {
          type: 'object',
          properties: {
            status: { type: 'string', enum: ['active', 'inactive'] },
          },
        },
      },
    };

    const changes = diffSchemas(prev, next);
    expect(changes.some(c => c.type === 'ENUM_VALUE_REMOVED' && c.severity === 'HIGH')).toBe(true);
  });
});

describe('diffSchemas - Required Field Changes', () => {
  it('should detect new required field in request as HIGH', () => {
    const prev: DiffInput = {
      request: {
        type: 'object',
        properties: {
          id: { type: 'string' },
        },
      },
      response: { '200': { type: 'object', properties: {} } },
    };

    const next: DiffInput = {
      request: {
        type: 'object',
        required: ['id', 'email'],
        properties: {
          id: { type: 'string' },
          email: { type: 'string' },
        },
      },
      response: { '200': { type: 'object', properties: {} } },
    };

    const changes = diffSchemas(prev, next);
    expect(changes.some(c => c.type === 'REQUIRED_FIELD_ADDED' && c.severity === 'HIGH')).toBe(true);
  });

  it('should detect optional to required promotion as HIGH', () => {
    const prev: DiffInput = {
      request: {
        type: 'object',
        properties: {
          email: { type: 'string' },
        },
      },
      response: { '200': { type: 'object', properties: {} } },
    };

    const next: DiffInput = {
      request: {
        type: 'object',
        required: ['email'],
        properties: {
          email: { type: 'string' },
        },
      },
      response: { '200': { type: 'object', properties: {} } },
    };

    const changes = diffSchemas(prev, next);
    expect(changes.some(c => c.type === 'OPTIONAL_TO_REQUIRED' && c.severity === 'HIGH')).toBe(true);
  });
});

describe('diffSchemas - Status Code Changes', () => {
  it('should detect status code removal as MEDIUM', () => {
    const prev: DiffInput = {
      request: { type: 'object' },
      response: {
        '200': { type: 'object', properties: {} },
        '404': { type: 'object', properties: {} },
      },
    };

    const next: DiffInput = {
      request: { type: 'object' },
      response: {
        '200': { type: 'object', properties: {} },
      },
    };

    const changes = diffSchemas(prev, next);
    expect(changes.some(c => c.type === 'STATUS_CODE_REMOVED' && c.severity === 'MEDIUM')).toBe(true);
  });

  it('should detect new status code as INFO', () => {
    const prev: DiffInput = {
      request: { type: 'object' },
      response: {
        '200': { type: 'object', properties: {} },
      },
    };

    const next: DiffInput = {
      request: { type: 'object' },
      response: {
        '200': { type: 'object', properties: {} },
        '400': { type: 'object', properties: {} },
      },
    };

    const changes = diffSchemas(prev, next);
    expect(changes.some(c => c.severity === 'INFO')).toBe(true);
  });
});

describe('diffSchemas - Enum Changes', () => {
  it('should detect enum value removal from request as CRITICAL', () => {
    const prev: DiffInput = {
      request: {
        type: 'object',
        properties: {
          status: { type: 'string', enum: ['active', 'inactive', 'pending'] },
        },
      },
      response: { '200': { type: 'object', properties: {} } },
    };

    const next: DiffInput = {
      request: {
        type: 'object',
        properties: {
          status: { type: 'string', enum: ['active', 'inactive'] },
        },
      },
      response: { '200': { type: 'object', properties: {} } },
    };

    const changes = diffSchemas(prev, next);
    expect(changes.some(c => c.type === 'ENUM_VALUE_REMOVED' && c.severity === 'CRITICAL')).toBe(true);
  });

  it('should detect enum value removal from response as HIGH', () => {
    const prev: DiffInput = {
      request: { type: 'object' },
      response: {
        '200': {
          type: 'object',
          properties: {
            status: { type: 'string', enum: ['active', 'inactive', 'pending'] },
          },
        },
      },
    };

    const next: DiffInput = {
      request: { type: 'object' },
      response: {
        '200': {
          type: 'object',
          properties: {
            status: { type: 'string', enum: ['active', 'inactive'] },
          },
        },
      },
    };

    const changes = diffSchemas(prev, next);
    expect(changes.some(c => c.type === 'ENUM_VALUE_REMOVED' && c.severity === 'HIGH')).toBe(true);
  });
});

describe('diffSchemas - Additive Changes', () => {
  it('should detect new optional field as INFO', () => {
    const prev: DiffInput = {
      request: { type: 'object', properties: {} },
      response: { '200': { type: 'object', properties: {} } },
    };

    const next: DiffInput = {
      request: {
        type: 'object',
        properties: {
          newField: { type: 'string' },
        },
      },
      response: { '200': { type: 'object', properties: {} } },
    };

    const changes = diffSchemas(prev, next);
    expect(changes.some(c => c.type === 'NEW_OPTIONAL_FIELD' && c.severity === 'INFO')).toBe(true);
  });
});

describe('diffSchemas - Edge Cases', () => {
  it('should handle null schemas gracefully', () => {
    const prev: DiffInput = {
      request: null as any,
      response: {},
    };

    const next: DiffInput = {
      request: { type: 'object' },
      response: {},
    };

    const changes = diffSchemas(prev, next);
    expect(changes.length).toBeGreaterThan(0);
  });

  it('should handle empty schemas', () => {
    const prev: DiffInput = {
      request: { type: 'object' },
      response: {},
    };

    const next: DiffInput = {
      request: { type: 'object' },
      response: {},
    };

    const changes = diffSchemas(prev, next);
    expect(changes.length).toBe(0);
  });
});
