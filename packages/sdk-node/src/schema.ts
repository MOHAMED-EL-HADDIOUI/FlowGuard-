/**
 * PII Handling Heuristics as defined in SECURITY.md
 */

export const DEFAULT_PII_FIELDS = new Set([
  'password', 'passwd', 'secret', 'token', 'access_token', 'refresh_token',
  'id_token', 'authorization', 'api_key', 'apikey', 'x-api-key', 'ssn',
  'social_security_number', 'credit_card', 'card_number', 'card_no',
  'cvv', 'cvc', 'pin', 'private_key', 'client_secret', 'session', 'session_id',
  'cookie', 'csrf', 'nonce', 'otp', 'mfa_code', 'recovery_code'
]);

export const PII_PATTERNS = {
  email: /[^\s@]+@[^\s@]+\.[^\s@]+/,
  ssn: /^\d{3}-\d{2}-\d{4}$/,
  bearer: /^Bearer\s+[A-Za-z0-9._-]+$/,
  jwt: /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/,
  aws: /^AKIA[0-9A-Z]{16}$/
};

/**
 * Strips PII values and replaces them with a redacted placeholder
 * to ensure that only the type is inferred later.
 */
export function redactPii(value: any, key?: string, customFields?: Set<string>): any {
  if (value === null || value === undefined) return value;
  
  if (key && (DEFAULT_PII_FIELDS.has(key.toLowerCase()) || customFields?.has(key.toLowerCase()))) {
    return '[REDACTED]';
  }

  if (typeof value === 'string') {
    for (const pattern of Object.values(PII_PATTERNS)) {
      if (pattern.test(value)) return '[REDACTED]';
    }
  }

  if (Array.isArray(value)) {
    return value.map((item) => redactPii(item, key, customFields));
  }

  if (typeof value === 'object' && value !== null) {
    const result: any = {};
    for (const [k, v] of Object.entries(value)) {
      result[k] = redactPii(v, k, customFields);
    }
    return result;
  }

  return value;
}

/**
 * Infers a clean JSON Schema from an object.
 * This is "lossy" regarding values — it only keeps names and types.
 */
export function inferSchema(val: any): any {
  if (val === null) return { type: 'null' };
  
  const type = typeof val;
  
  if (type === 'string') return { type: 'string' };
  if (type === 'number') return { type: 'number' };
  if (type === 'boolean') return { type: 'boolean' };
  
  if (Array.isArray(val)) {
    return {
      type: 'array',
      items: val.length > 0 ? inferSchema(val[0]) : { type: 'object' }
    };
  }
  
  if (type === 'object') {
    const properties: any = {};

  for (const [k, v] of Object.entries(val)) {
    properties[k] = inferSchema(v);
  }

  // Do NOT mark fields as required from a single observation.
  // Only a single sample is available, so we cannot distinguish
  // optional from required — defaulting to optional avoids
  // false-positive REQUIRED_FIELD_ADDED alerts.
  return {
    type: 'object',
    properties,
  };
  }
  
  return { type: 'string' }; // fallback
}
