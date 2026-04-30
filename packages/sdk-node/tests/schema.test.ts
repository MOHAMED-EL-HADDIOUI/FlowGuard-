import { describe, it, expect } from 'vitest';
import { inferSchema, redactPii } from '../src/schema.js';

describe('Schema Inference', () => {
  it('infers basic types', () => {
    expect(inferSchema('hello')).toEqual({ type: 'string' });
    expect(inferSchema(123)).toEqual({ type: 'number' });
    expect(inferSchema(true)).toEqual({ type: 'boolean' });
    expect(inferSchema(null)).toEqual({ type: 'null' });
  });

  it('infers objects', () => {
    const obj = { id: 1, name: 'Alice' };
    expect(inferSchema(obj)).toEqual({
      type: 'object',
      properties: {
        id: { type: 'number' },
        name: { type: 'string' }
      },
      required: ['id', 'name']
    });
  });

  it('infers nested structures', () => {
    const obj = { user: { id: 1 } };
    expect(inferSchema(obj)).toEqual({
      type: 'object',
      properties: {
        user: {
          type: 'object',
          properties: {
            id: { type: 'number' }
          },
          required: ['id']
        }
      },
      required: ['user']
    });
  });

  it('infers arrays', () => {
    const arr = [{ id: 1 }];
    expect(inferSchema(arr)).toEqual({
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'number' }
        },
        required: ['id']
      }
    });
  });
});

describe('PII Redaction', () => {
  it('redacts sensitive field names', () => {
    const obj = { password: 'secret123', email: 'alice@example.com' };
    const redacted = redactPii(obj);
    expect(redacted.password).toBe('[REDACTED]');
    expect(redacted.email).toBe('[REDACTED]');
  });

  it('redacts by pattern', () => {
    expect(redactPii('alice@example.com')).toBe('[REDACTED]');
    expect(redactPii('123-45-6789')).toBe('[REDACTED]'); // SSN
  });
});
