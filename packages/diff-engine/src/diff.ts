import type { Change, ChangeType, Severity, JsonSchema, JsonSchemaProperty } from '@flowguard/contracts';
import { levenshtein, hasSameStructure } from './utils.js';

// ─── Max depth for recursion ───────────────────────────────────────────────

const DEFAULT_MAX_DEPTH = 20;

// ─── Type Compatibility ────────────────────────────────────────────────────

function isWideningChange(oldType: string, newType: string, oldSchema?: JsonSchemaProperty, newSchema?: JsonSchemaProperty): boolean {
  // JSON Schema nullable: type stays the same but nullable changes from false to true
  if (oldType === newType && newSchema?.nullable === true && oldSchema?.nullable !== true) {
    return true;
  }

  // Union type widening: check if old type is one of the union members
  if (newType.includes('|')) {
    const newMembers = newType.split('|').map(t => t.trim());
    if (newMembers.includes(oldType)) return true;
  }

  return false;
}

function getTypeChangeSeverity(
  oldType: string,
  newType: string,
  oldSchema?: JsonSchemaProperty,
  newSchema?: JsonSchemaProperty,
): Severity {
  // Widening (e.g. string → string | null, or nullable: true added)
  if (isWideningChange(oldType, newType, oldSchema, newSchema)) return 'MEDIUM';

  // Enum narrowing: string → enum
  if (oldType === 'string' && newSchema?.enum && newSchema.enum.length > 0) return 'HIGH';

  // Enum widening: enum → string
  if (oldSchema?.enum && oldSchema.enum.length > 0 && newType === 'string' && !newSchema?.enum)
    return 'LOW';

  // All other type changes are critical
  return 'CRITICAL';
}

// ─── Rename Detection ──────────────────────────────────────────────────────

interface RenameCandidate {
  removedKey: string;
  addedKey: string;
  confidence: number;
}

const MAX_STRING_LENGTH_FOR_LEVENSHTEIN = 200;

function detectRenames(
  removedKeys: string[],
  addedKeys: string[],
  prevProps: Record<string, JsonSchemaProperty>,
  nextProps: Record<string, JsonSchemaProperty>,
  prevRequired: string[],
  nextRequired: string[],
): RenameCandidate[] {
  const renames: RenameCandidate[] = [];

  for (const removed of removedKeys) {
    let bestMatch: RenameCandidate | null = null;

    for (const added of addedKeys) {
      const prevProp = prevProps[removed];
      const nextProp = nextProps[added];

      // Same type is required for rename detection
      if (prevProp.type !== nextProp.type) continue;

      let confidence = 0;

      // Levenshtein distance with max string length guard
      if (removed.length > MAX_STRING_LENGTH_FOR_LEVENSHTEIN || added.length > MAX_STRING_LENGTH_FOR_LEVENSHTEIN) {
        // Skip levenshtein for very long keys, use only structural similarity
        confidence += 0;
      } else {
        const dist = levenshtein(removed, added);
        if (dist < 3) confidence += 0.4;
        else if (dist < 5) confidence += 0.2;
      }

      // Same position in required array → weight 0.3
      const prevReqIdx = prevRequired.indexOf(removed);
      const nextReqIdx = nextRequired.indexOf(added);
      if (prevReqIdx >= 0 && prevReqIdx === nextReqIdx) confidence += 0.3;
      else if (prevReqIdx < 0 && nextReqIdx < 0) confidence += 0.15;

      // Same nested structure → weight 0.3
      if (
        hasSameStructure(
          prevProp as unknown as Record<string, unknown>,
          nextProp as unknown as Record<string, unknown>,
        )
      )
        confidence += 0.3;

      if (!bestMatch || confidence > bestMatch.confidence) {
        bestMatch = { removedKey: removed, addedKey: added, confidence };
      }
    }

    if (bestMatch && bestMatch.confidence >= 0.5) {
      renames.push(bestMatch);
    }
  }

  return renames;
}

// ─── Core Diff Functions ───────────────────────────────────────────────────

function diffProperties(
  path: string,
  prev: JsonSchemaProperty | JsonSchema,
  next: JsonSchemaProperty | JsonSchema,
  context: 'request' | 'response',
  depth: number = 0,
  maxDepth: number = DEFAULT_MAX_DEPTH,
): Change[] {
  if (depth >= maxDepth) {
    return [{
      type: 'FIELD_TYPE_CHANGED' as ChangeType,
      severity: 'INFO' as Severity,
      path,
      description: `Max depth (${maxDepth}) reached, diff truncated`,
      previousValue: null,
      nextValue: null,
    }];
  }

  const changes: Change[] = [];
  const prevProps = prev.properties ?? {};
  const nextProps = next.properties ?? {};
  const prevRequired = prev.required ?? [];
  const nextRequired = next.required ?? [];

  const prevKeys = Object.keys(prevProps);
  const nextKeys = Object.keys(nextProps);

  const removedKeys = prevKeys.filter((k) => !(k in nextProps));
  const addedKeys = nextKeys.filter((k) => !(k in prevProps));
  const commonKeys = prevKeys.filter((k) => k in nextProps);

  // ── Rename detection ──────────────────────────────────────────────────
  const renames = detectRenames(removedKeys, addedKeys, prevProps, nextProps, prevRequired, nextRequired);
  const renamedRemovedKeys = new Set(renames.filter((r) => r.confidence >= 0.85).map((r) => r.removedKey));
  const renamedAddedKeys = new Set(renames.filter((r) => r.confidence >= 0.85).map((r) => r.addedKey));

  // Emit renames with high confidence
  for (const rename of renames) {
    if (rename.confidence >= 0.85) {
      changes.push({
        type: 'FIELD_RENAMED',
        severity: 'HIGH',
        path: `${path}.${rename.removedKey}`,
        description: `Field \`${rename.removedKey}\` likely renamed to \`${rename.addedKey}\``,
        previousValue: prevProps[rename.removedKey],
        nextValue: nextProps[rename.addedKey],
        confidence: rename.confidence,
      });
    }
  }

  // ── Removed fields ────────────────────────────────────────────────────
  for (const key of removedKeys) {
    if (renamedRemovedKeys.has(key)) continue;

    const wasRequired = prevRequired.includes(key);
    let severity: Severity;

    if (wasRequired) {
      severity = 'CRITICAL';
    } else if (context === 'request') {
      severity = 'HIGH';
    } else {
      severity = 'MEDIUM';
    }

    changes.push({
      type: 'FIELD_REMOVED',
      severity,
      path: `${path}.${key}`,
      description: `${wasRequired ? 'Required f' : 'F'}ield \`${key}\` removed from ${context}`,
      previousValue: prevProps[key],
      nextValue: null,
    });
  }

  // ── Added fields ──────────────────────────────────────────────────────
  for (const key of addedKeys) {
    if (renamedAddedKeys.has(key)) continue;

    const isRequired = nextRequired.includes(key);

    if (isRequired && context === 'request') {
      changes.push({
        type: 'REQUIRED_FIELD_ADDED',
        severity: 'HIGH',
        path: `${path}.${key}`,
        description: `New required field \`${key}\` added to request`,
        previousValue: null,
        nextValue: nextProps[key],
      });
    } else if (isRequired && context === 'response') {
      changes.push({
        type: 'NEW_REQUIRED_FIELD_IN_RESPONSE',
        severity: 'MEDIUM',
        path: `${path}.${key}`,
        description: `New required field \`${key}\` added to response`,
        previousValue: null,
        nextValue: nextProps[key],
      });
    } else {
      changes.push({
        type: 'NEW_OPTIONAL_FIELD',
        severity: 'INFO',
        path: `${path}.${key}`,
        description: `New optional field \`${key}\` added`,
        previousValue: null,
        nextValue: nextProps[key],
      });
    }
  }

  // ── Required changes (optional → required promotion) ──────────────────
  for (const key of commonKeys) {
    const wasRequired = prevRequired.includes(key);
    const isRequired = nextRequired.includes(key);

    if (!wasRequired && isRequired) {
      changes.push({
        type: 'OPTIONAL_TO_REQUIRED',
        severity: 'HIGH',
        path: `${path}.${key}`,
        description: `Field \`${key}\` changed from optional to required`,
        previousValue: { required: false },
        nextValue: { required: true },
      });
    }
  }

  // ── Recurse into common fields ────────────────────────────────────────
  for (const key of commonKeys) {
    const prevProp = prevProps[key];
    const nextProp = nextProps[key];

    changes.push(...diffNode(`${path}.${key}`, prevProp, nextProp, context, depth + 1, maxDepth));
  }

  return changes;
}

function diffNode(
  path: string,
  prev: JsonSchemaProperty,
  next: JsonSchemaProperty,
  context: 'request' | 'response',
  depth: number = 0,
  maxDepth: number = DEFAULT_MAX_DEPTH,
): Change[] {
  if (depth >= maxDepth) {
    return [{
      type: 'NEW_OPTIONAL_FIELD' as ChangeType,
      severity: 'INFO' as Severity,
      path,
      description: `Max depth (${maxDepth}) reached, diff truncated`,
      previousValue: null,
      nextValue: null,
    }];
  }

  const changes: Change[] = [];

  // Handle null/undefined schemas
  if (!prev && !next) return changes;
  if (!prev || !next) {
    changes.push({
      type: 'FIELD_TYPE_CHANGED',
      severity: 'CRITICAL',
      path,
      description: `Schema ${!prev ? 'added' : 'removed'} at ${path}`,
      previousValue: prev,
      nextValue: next,
    });
    return changes;
  }

  // Type changed
  if (prev.type !== next.type) {
    const severity = getTypeChangeSeverity(prev.type, next.type, prev, next);
    changes.push({
      type: 'FIELD_TYPE_CHANGED',
      severity,
      path,
      description: `Field type changed from \`${prev.type}\` to \`${next.type}\``,
      previousValue: { type: prev.type },
      nextValue: { type: next.type },
    });
    // Don't recurse further on type changes
    return changes;
  }

  // Both are objects → diff properties
  if (prev.type === 'object' && next.type === 'object') {
    changes.push(...diffProperties(path, prev, next, context, depth, maxDepth));
  }

  // Both are arrays → diff items
  if (prev.type === 'array' && next.type === 'array') {
    if (prev.items && next.items) {
      changes.push(...diffNode(`${path}.items`, prev.items, next.items, context, depth + 1, maxDepth));
    } else if (prev.items && !next.items) {
      changes.push({
        type: 'FIELD_REMOVED',
        severity: 'HIGH',
        path: `${path}.items`,
        description: 'Array items schema removed',
        previousValue: prev.items,
        nextValue: null,
      });
    } else if (!prev.items && next.items) {
      changes.push({
        type: 'NEW_OPTIONAL_FIELD',
        severity: 'INFO',
        path: `${path}.items`,
        description: 'Array items schema added',
        previousValue: null,
        nextValue: next.items,
      });
    }
  }

  // Enum changes - use Set for O(n+m) comparison
  if (prev.enum || next.enum) {
    const prevValues = (prev.enum ?? []).map((v) => String(v));
    const nextValues = (next.enum ?? []).map((v) => String(v));

    const prevSet = new Set(prevValues);
    const nextSet = new Set(nextValues);

    // Use original values for display
    const prevOriginalValues = prev.enum ?? [];
    const nextOriginalValues = next.enum ?? [];

    const removed: { original: any; str: string }[] = [];
    const added: { original: any; str: string }[] = [];

    for (let i = 0; i < prevValues.length; i++) {
      if (!nextSet.has(prevValues[i])) {
        removed.push({ original: prevOriginalValues[i], str: prevValues[i] });
      }
    }
    for (let i = 0; i < nextValues.length; i++) {
      if (!prevSet.has(nextValues[i])) {
        added.push({ original: nextOriginalValues[i], str: nextValues[i] });
      }
    }

    for (const val of removed) {
      changes.push({
        type: 'ENUM_VALUE_REMOVED',
        severity: context === 'request' ? 'CRITICAL' : 'HIGH',
        path,
        description: `Enum value \`${val.str}\` removed from ${context}`,
        previousValue: prevOriginalValues,
        nextValue: nextOriginalValues,
      });
    }

    for (const val of added) {
      changes.push({
        type: 'NEW_OPTIONAL_FIELD',
        severity: 'INFO',
        path,
        description: `Enum value \`${val.str}\` added`,
        previousValue: prevOriginalValues,
        nextValue: nextOriginalValues,
      });
    }
  }

  return changes;
}

// ─── Public API ────────────────────────────────────────────────────────────

export interface DiffInput {
  request: JsonSchema;
  response: Record<string, JsonSchema>;
}

export function diffSchemas(prev: DiffInput, next: DiffInput, maxDepth: number = DEFAULT_MAX_DEPTH): Change[] {
  const changes: Change[] = [];

  // ── Diff request schemas ──────────────────────────────────────────────
  if (prev.request && next.request) {
    changes.push(...diffProperties('request', prev.request, next.request, 'request', 0, maxDepth));
  } else if (!prev.request && next.request) {
    changes.push({
      type: 'NEW_OPTIONAL_FIELD',
      severity: 'INFO',
      path: 'request',
      description: 'Request schema added',
      previousValue: null,
      nextValue: next.request,
    });
  } else if (prev.request && !next.request) {
    changes.push({
      type: 'FIELD_REMOVED',
      severity: 'CRITICAL',
      path: 'request',
      description: 'Request schema removed',
      previousValue: prev.request,
      nextValue: null,
    });
  }

  // ── Diff response schemas per status code ─────────────────────────────
  const prevStatusCodes = Object.keys(prev.response ?? {});
  const nextStatusCodes = Object.keys(next.response ?? {});

  // Removed status codes
  for (const code of prevStatusCodes) {
    if (!nextStatusCodes.includes(code)) {
      changes.push({
        type: 'STATUS_CODE_REMOVED',
        severity: 'MEDIUM',
        path: `response.${code}`,
        description: `Response status code ${code} no longer observed`,
        previousValue: prev.response[code],
        nextValue: null,
      });
    }
  }

  // Added status codes
  for (const code of nextStatusCodes) {
    if (!prevStatusCodes.includes(code)) {
      changes.push({
        type: 'NEW_OPTIONAL_FIELD',
        severity: 'INFO',
        path: `response.${code}`,
        description: `New response status code ${code} observed`,
        previousValue: null,
        nextValue: next.response[code],
      });
    }
  }

  // Common status codes — recurse
  for (const code of prevStatusCodes) {
    if (nextStatusCodes.includes(code)) {
      const prevSchema = prev.response[code];
      const nextSchema = next.response[code];
      if (prevSchema && nextSchema) {
        changes.push(
          ...diffProperties(`response.${code}`, prevSchema, nextSchema, 'response', 0, maxDepth),
        );
      }
    }
  }

  return changes;
}

export { levenshtein, hasSameStructure } from './utils.js';
