// Security utilities for the StockLedger platform

/**
 * Input validation utilities
 */

/**
 * Validate string length
 */
export function validateStringLength(
  value: string,
  minLength: number = 1,
  maxLength: number = 255,
  fieldName: string = "Field"
): { valid: boolean; error?: string } {
  if (value.length < minLength) {
    return {
      valid: false,
      error: `${fieldName} must be at least ${minLength} characters`,
    };
  }
  if (value.length > maxLength) {
    return {
      valid: false,
      error: `${fieldName} must not exceed ${maxLength} characters`,
    };
  }
  return { valid: true };
}

/**
 * Validate number range
 */
export function validateNumberRange(
  value: number,
  min: number = 0,
  max: number = Number.MAX_SAFE_INTEGER,
  fieldName: string = "Value"
): { valid: boolean; error?: string } {
  if (isNaN(value)) {
    return { valid: false, error: `${fieldName} must be a valid number` };
  }
  if (value < min) {
    return { valid: false, error: `${fieldName} must be at least ${min}` };
  }
  if (value > max) {
    return { valid: false, error: `${fieldName} must not exceed ${max}` };
  }
  return { valid: true };
}
