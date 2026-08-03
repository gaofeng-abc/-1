export interface ValidationResult {
  ok: boolean;
  errors: string[];
}

export function validateJsonText(text: string): ValidationResult {
  try {
    JSON.parse(text);
    return { ok: true, errors: [] };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      ok: false,
      errors: [`JSON parse error: ${message}`]
    };
  }
}

export function validateRequiredKeys(value: unknown, keys: string[]): ValidationResult {
  const errors: string[] = [];

  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return {
      ok: false,
      errors: ['Expected an object']
    };
  }

  const record = value as Record<string, unknown>;
  for (const key of keys) {
    if (!(key in record)) {
      errors.push(`Missing required key: ${key}`);
    }
  }

  return {
    ok: errors.length === 0,
    errors
  };
}
