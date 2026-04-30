import { describe, it, expect } from 'vitest';
import { diffSchemas } from '../src/diff.js';
import type { DiffInput } from '../src/diff.js';

describe('Diff Engine - Edge Cases', () => {
  describe('Deep Nesting', () => {
    it('should handle deeply nested objects up to max depth', () => {
      const prev: DiffInput = {
        request: {
          type: 'object',
          properties: {
            level1: {
              type: 'object',
              properties: {
                level2: {
                  type: 'object',
                  properties: {
                    level3: {
                      type: 'object',
                      properties: {
                        value: { type: 'string' },
                      },
                    },
                  },
                },
              },
            },
          },
        },
        response: {},
      };

      const next: DiffInput = {
        request: {
          type: 'object',
          properties: {
            level1: {
              type: 'object',
              properties: {
                level2: {
                  type: 'object',
                  properties: {
                    level3: {
                      type: 'object',
                      properties: {
                        value: { type: 'number' }, // Changed type
                      },
                    },
                  },
                },
              },
            },
          },
        },
        response: {},
      };

      const changes = diffSchemas(prev, next);

      expect(changes.length).toBeGreaterThan(0);
      expect(changes[0].type).toBe('FIELD_TYPE_CHANGED');
      expect(changes[0].path).toContain('level3');
    });

    it('should truncate diff at max depth', () => {
      // Create a schema with 25 levels of nesting (exceeds default max of 20)
      let deepSchema: any = { type: 'string' };
      for (let i = 0; i < 25; i++) {
        deepSchema = {
          type: 'object',
          properties: {
            [`level${i}`]: deepSchema,
          },
        };
      }

      const prev: DiffInput = {
        request: deepSchema,
        response: {},
      };

      const next: DiffInput = {
        request: deepSchema,
        response: {},
      };

      const changes = diffSchemas(prev, next, 20);

      // Should not throw, should handle gracefully
      expect(Array.isArray(changes)).toBe(true);
    });
  });

  describe('Large Schemas', () => {
    it('should handle schemas with many properties', () => {
      const properties: Record<string, any> = {};
      for (let i = 0; i < 100; i++) {
        properties[`field${i}`] = { type: 'string' };
      }

      const prev: DiffInput = {
        request: {
          type: 'object',
          properties,
        },
        response: {},
      };

      const next: DiffInput = {
        request: {
          type: 'object',
          properties: {
            ...properties,
            newField: { type: 'string' },
          },
        },
        response: {},
      };

      const changes = diffSchemas(prev, next);

      expect(changes.length).toBe(1);
      expect(changes[0].type).toBe('NEW_OPTIONAL_FIELD');
    });
  });

  describe('Rename Detection Edge Cases', () => {
    it('should not detect rename for very long field names', () => {
      const longName1 = 'a'.repeat(250);
      const longName2 = 'b'.repeat(250);

      const prev: DiffInput = {
        request: {
          type: 'object',
          properties: {
            [longName1]: { type: 'string' },
          },
        },
        response: {},
      };

      const next: DiffInput = {
        request: {
          type: 'object',
          properties: {
            [longName2]: { type: 'string' },
          },
        },
        response: {},
      };

      const changes = diffSchemas(prev, next);

      // Should detect as removal + addition, not rename
      expect(changes.some(c => c.type === 'FIELD_REMOVED')).toBe(true);
      expect(changes.some(c => c.type === 'NEW_OPTIONAL_FIELD')).toBe(true);
      expect(changes.some(c => c.type === 'FIELD_RENAMED')).toBe(false);
    });
  });

  describe('Null and Undefined Handling', () => {
    it('should handle null schemas gracefully', () => {
      const prev: DiffInput = {
        request: {
          type: 'object',
          properties: {},
        },
        response: {},
      };

      const next: DiffInput = {
        request: null as any,
        response: {},
      };

      const changes = diffSchemas(prev, next);

      expect(changes.length).toBeGreaterThan(0);
      expect(changes[0].severity).toBe('CRITICAL');
    });
  });
});
