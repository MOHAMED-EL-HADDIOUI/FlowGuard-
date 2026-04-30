/**
 * PII field name blocklist from SECURITY.md.
 * Fields matching these names are excluded from schema capture.
 */
export const PII_FIELD_BLOCKLIST = new Set([
  'password',
  'passwd',
  'secret',
  'token',
  'access_token',
  'refresh_token',
  'id_token',
  'authorization',
  'api_key',
  'apikey',
  'x-api-key',
  'ssn',
  'social_security_number',
  'credit_card',
  'card_number',
  'card_no',
  'cvv',
  'cvc',
  'pin',
  'private_key',
  'client_secret',
  'session',
  'session_id',
  'cookie',
  'csrf',
  'nonce',
  'otp',
  'mfa_code',
  'recovery_code',
]);

/**
 * Recursively scan a JSON schema and strip any properties whose names
 * match the PII blocklist. This is the server-side safety net.
 */
export function stripPiiFromSchema(schema: Record<string, unknown>): Record<string, unknown> {
  if (!schema || typeof schema !== 'object') return schema;

  const result: Record<string, unknown> = { ...schema };

  if (result.properties && typeof result.properties === 'object') {
    const props = { ...(result.properties as Record<string, unknown>) };
    const required = Array.isArray(result.required) ? [...result.required] : [];

    for (const fieldName of Object.keys(props)) {
      if (PII_FIELD_BLOCKLIST.has(fieldName.toLowerCase())) {
        delete props[fieldName];
        const idx = required.indexOf(fieldName);
        if (idx >= 0) required.splice(idx, 1);
      } else {
        // Recurse into nested objects
        const prop = props[fieldName];
        if (prop && typeof prop === 'object') {
          props[fieldName] = stripPiiFromSchema(prop as Record<string, unknown>);
        }
      }
    }

    result.properties = props;
    if (required.length > 0) {
      result.required = required;
    } else {
      delete result.required;
    }
  }

  // Recurse into array items
  if (result.items && typeof result.items === 'object') {
    result.items = stripPiiFromSchema(result.items as Record<string, unknown>);
  }

  return result;
}
