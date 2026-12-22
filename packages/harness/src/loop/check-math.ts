// The arithmetic behind the `check_math` tool. Code, no `eval`: numbers, + - * / ^, parentheses, unary signs.
// Symbolic math waits for the Python worker (SymPy, after the shed).

/** Longer is not a calculation a hint needs, and it bounds the parser's recursion. */
export const MAX_EXPRESSION_LENGTH = 200;

/** The value of `expression`. Throws on anything else, or on a result that is not a finite number. */
export function evaluate(expression: string): number {
  if (expression.length > MAX_EXPRESSION_LENGTH)
    throw new Error(`expression trop longue (plus de ${MAX_EXPRESSION_LENGTH} caractères)`);
  // A decimal comma is accepted, but 1,000 may mean one thousand: ask instead of guessing. 0,125 is not ambiguous.
  const ambiguous = /(?<!\d)(?!0,)\d+,\d{3}(?!\d)/.exec(expression);
  if (ambiguous)
    throw new Error(
      `« ${ambiguous[0]} » est ambigu (séparateur de milliers ?) : écris les milliers sans virgule`,
    );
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
