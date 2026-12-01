import Ajv, { type ErrorObject, type ValidateFunction } from 'ajv';

/** One compiler for model schemas and direct tool invocations. Never coerce,
 * default, or strip model input: those changes can alter the user's intent. */
const ajv = new Ajv({ allErrors: true, strict: false, verbose: true });
const validators = new WeakMap<object, ValidateFunction>();

export type ToolInputIssue = { path: string; message: string };

export class ToolInputValidationError extends Error {
  readonly code = 'INVALID_INPUT';
  constructor(readonly issues: ToolInputIssue[]) {
    super(issues.map((issue) => `${issue.path}: ${issue.message}`).join('; '));
    this.name = 'ToolInputValidationError';
  }
}

function issue(error: ErrorObject): ToolInputIssue {
  const property =
    error.params.missingProperty ?? error.params.additionalProperty;
  const path = `${error.instancePath}${property ? `/${property}` : ''}` || '/';
  if (error.keyword === 'additionalProperties') {
    // Ajv's wording reads as a fault inside the named field, so models keep editing its contents.
    const allowed = Object.keys(
      (error.parentSchema as { properties?: object } | undefined)?.properties ??
        {},
    );
    return {
      path,
      message: `unknown property${allowed.length ? `; allowed here: ${allowed.join(', ')}` : ''}`,
    };
  }
  const expected =
    error.keyword === 'enum'
      ? `; allowed: ${error.params.allowedValues.join(', ')}`
      : '';
  return { path, message: `${error.message ?? 'invalid value'}${expected}` };
}

export function toolSchemaValidator<T = unknown>(schema: object) {
  let validate = validators.get(schema);
  if (!validate) {
    validate = ajv.compile(schema);
    validators.set(schema, validate);
  }
  const compiled = validate;
  return (value: unknown) => {
    if (compiled(value)) return { success: true as const, value: value as T };
    const issues = (compiled.errors ?? [])
      .filter((error) => error.keyword !== 'if')
      .slice(0, 12)
      .map(issue);
    return {
      success: false as const,
      error: new ToolInputValidationError(issues),
    };
  };
}

/**
 * Complete tool-call JSON whose only defect is missing closing brackets after a finished value.
 * Models regularly stop one `}` short on long nested inputs. Appending the closers changes no
 * value, so this stays within the no-coercion rule above; anything else is left for the model.
 */
export function closeUnterminatedToolJson(text: string): string | undefined {
  const trimmed = text.trimEnd();
  if (!/[}\]]$/.test(trimmed)) return undefined;
  const open: string[] = [];
  let inString = false;
  for (let index = 0; index < trimmed.length; index += 1) {
    const char = trimmed[index];
    if (inString) {
      if (char === '\\') index += 1;
      else if (char === '"') inString = false;
    } else if (char === '"') inString = true;
    else if (char === '{' || char === '[') open.push(char === '{' ? '}' : ']');
    else if ((char === '}' || char === ']') && open.pop() !== char)
      return undefined;
  }
  if (inString || !open.length) return undefined;
  const repaired = trimmed + open.reverse().join('');
  try {
    JSON.parse(repaired);
    return repaired;
  } catch {
    return undefined;
  }
}
