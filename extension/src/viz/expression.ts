// Evaluates the arithmetic in a formula visualization without eval().
// Mirrors evaluate() in backend/app/grounding/checks.py, including Python's rules for **, // and %.

const FUNCTIONS: Record<string, (...args: number[]) => number> = {
  sqrt: Math.sqrt, log: (x, base?: number) => (base === undefined ? Math.log(x) : Math.log(x) / Math.log(base)),
  log2: Math.log2, log10: Math.log10, exp: Math.exp, floor: Math.floor, ceil: Math.ceil, abs: Math.abs,
  min: Math.min, max: Math.max, round: Math.round, sin: Math.sin, cos: Math.cos, tanh: Math.tanh,
};
const CONSTANTS: Record<string, number> = { pi: Math.PI, e: Math.E };
const has = (object: object, key: string) => Object.prototype.hasOwnProperty.call(object, key);

export function evaluate(expression: string, variables: Record<string, number> = {}): number {
  const tokens = expression.match(/\d+\.?\d*(?:[eE][+-]?\d+)?|\.\d+|[A-Za-z_]\w*|\*\*|\/\/|\S/g) ?? [];
  let at = 0;
  const take = (token: string) => tokens[at] === token && ++at > 0;
  const need = (token: string) => {
    if (!take(token)) throw new Error(`expected ${token}`);
  };

  const sum = (): number => {
    let value = product();
    for (;;) {
      if (take("+")) value += product();
      else if (take("-")) value -= product();
      else return value;
    }
  };
  const product = (): number => {
    let value = unary();
    for (;;) {
      if (take("*")) value *= unary();
      else if (take("/")) value /= unary();
      else if (take("//")) value = Math.floor(value / unary());
      else if (take("%")) {
        const by = unary();
        value -= Math.floor(value / by) * by;
      } else return value;
    }
  };
  const unary = (): number => (take("-") ? -unary() : take("+") ? unary() : power());
  const power = (): number => {
    const base = atom();
    return take("**") ? base ** unary() : base;
  };
  const atom = (): number => {
    const token = tokens[at++] ?? "";
    if (token === "(") {
      const value = sum();
      need(")");
      return value;
    }
    if (/^[\d.]/.test(token)) return Number(token);
    if (tokens[at] === "(" && has(FUNCTIONS, token)) {
      at++;
      const args = [sum()];
      while (take(",")) args.push(sum());
      need(")");
      return FUNCTIONS[token](...args);
    }
    if (has(variables, token)) return variables[token];
    if (has(CONSTANTS, token)) return CONSTANTS[token];
    throw new Error(`unknown: ${token}`);
  };

  const result = sum();
  if (at !== tokens.length) throw new Error("unexpected text");
  return result;
}
