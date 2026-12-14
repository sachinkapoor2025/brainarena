export type AttributeCondition =
  | { readonly op: "not_exists"; readonly attribute: string }
  | { readonly op: "eq"; readonly attribute: string; readonly value: string | number };

export type WriteCondition =
  | { readonly op: "none" }
  | { readonly op: "and"; readonly terms: readonly WriteCondition[] }
  | { readonly op: "or"; readonly terms: readonly WriteCondition[] }
  | { readonly op: "attr"; readonly check: AttributeCondition };

export function none(): WriteCondition {
  return { op: "none" };
}

export function attr(check: AttributeCondition): WriteCondition {
  return { op: "attr", check };
}

export function and(...terms: readonly WriteCondition[]): WriteCondition {
  return { op: "and", terms };
}

export function or(...terms: readonly WriteCondition[]): WriteCondition {
  return { op: "or", terms };
}

export function notExists(attribute: string): WriteCondition {
  return attr({ op: "not_exists", attribute });
}

export function eq(attribute: string, value: string | number): WriteCondition {
  return attr({ op: "eq", attribute, value });
}

export function evaluateCondition(
  item: Readonly<Record<string, unknown>> | null,
  condition: WriteCondition,
): boolean {
  if (condition.op === "none") {
    return true;
  }
  if (condition.op === "and") {
    return condition.terms.every((term) => evaluateCondition(item, term));
  }
  if (condition.op === "or") {
    return condition.terms.some((term) => evaluateCondition(item, term));
  }
  return evaluateAttribute(item, condition.check);
}

function evaluateAttribute(
  item: Readonly<Record<string, unknown>> | null,
  check: AttributeCondition,
): boolean {
  if (check.op === "not_exists") {
    return item === null || !Object.hasOwn(item, check.attribute);
  }
  if (item === null || !Object.hasOwn(item, check.attribute)) {
    return false;
  }
  return item[check.attribute] === check.value;
}

export interface CompiledCondition {
  readonly expression: string | undefined;
  readonly names: Readonly<Record<string, string>>;
  readonly values: Readonly<Record<string, string | number>>;
}

export function compileCondition(condition: WriteCondition): CompiledCondition {
  const names = new Map<string, string>();
  const values = new Map<string, string | number>();
  const expression = compileNode(condition, names, values);
  return {
    expression,
    names: Object.fromEntries(names),
    values: Object.fromEntries(values),
  };
}

function compileNode(
  condition: WriteCondition,
  names: Map<string, string>,
  values: Map<string, string | number>,
): string | undefined {
  if (condition.op === "none") {
    return undefined;
  }
  if (condition.op === "and" || condition.op === "or") {
    const joiner = condition.op === "and" ? " AND " : " OR ";
    const parts = condition.terms.map((term) => compileNode(term, names, values) ?? "");
    return `(${parts.join(joiner)})`;
  }
  return compileAttribute(condition.check, names, values);
}

function compileAttribute(
  check: AttributeCondition,
  names: Map<string, string>,
  values: Map<string, string | number>,
): string {
  const token = nameToken(check.attribute, names);
  if (check.op === "not_exists") {
    return `attribute_not_exists(${token})`;
  }
  const valueToken = `:v${String(values.size)}`;
  values.set(valueToken, check.value);
  return `${token} = ${valueToken}`;
}

function nameToken(attribute: string, names: Map<string, string>): string {
  for (const [token, stored] of names) {
    if (stored === attribute) {
      return token;
    }
  }
  const token = `#n${String(names.size)}`;
  names.set(token, attribute);
  return token;
}
