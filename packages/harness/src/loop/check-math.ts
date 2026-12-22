// The arithmetic behind the `check_math` tool. Code, no `eval`: numbers, + - * / ^, parentheses, unary signs.
// Symbolic math waits for the Python worker (SymPy, after the shed).

/** The value of `expression`. Throws on anything else, or on a result that is not a finite number. */
export function evaluate(expression: string): number {
  const tokens = expression.match(/\d+(?:[.,]\d+)?|\S/g) ?? [];
  let i = 0;
  const peek = () => tokens[i];
  const next = () => tokens[i++];

  // expr = term (("+" | "-") term)*
  const expr = (): number => {
    let value = term();
    while (peek() === "+" || peek() === "-") value = next() === "+" ? value + term() : value - term();
    return value;
  };
  // term = unary (("*" | "/") unary)*
  const term = (): number => {
    let value = unary();
    while (peek() === "*" || peek() === "/") value = next() === "*" ? value * unary() : value / unary();
    return value;
  };
  // unary = ("-" | "+") unary | power. So -2 ^ 2 is -(2 ^ 2).
  const unary = (): number => {
    const sign = peek();
    if (sign !== "-" && sign !== "+") return power();
    next();
    return sign === "-" ? -unary() : unary();
  };
  // power = primary ("^" unary)?, right to left: 2 ^ 3 ^ 2 is 2 ^ 9.
  const power = (): number => {
    const base = primary();
    if (peek() !== "^") return base;
    next();
    return base ** unary();
  };
  const primary = (): number => {
    const token = next();
    if (token === "(") {
      const value = expr();
      if (next() !== ")") throw new Error("parenthèse non fermée");
      return value;
    }
    if (token !== undefined && /^\d/.test(token)) return Number(token.replace(",", "."));
    throw new Error(token === undefined ? "expression incomplète" : `symbole inconnu « ${token} »`);
  };

  const value = expr();
  if (i < tokens.length) throw new Error(`symbole inattendu « ${tokens[i]} »`);
  if (!Number.isFinite(value)) throw new Error("résultat non fini");
  return value;
}
