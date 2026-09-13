export class DexError extends Error {
  readonly code: string;
  readonly hint?: string;

  constructor(message: string, options?: { code?: string; hint?: string; cause?: unknown }) {
    super(message, options?.cause ? { cause: options.cause } : undefined);
    this.name = "DexError";
    this.code = options?.code ?? "DEX_ERROR";
    this.hint = options?.hint;
  }

  format() {
    const lines = [`What failed: ${this.message}`, `Why: ${this.code}`];
    if (this.hint) lines.push(`What you can do: ${this.hint}`);
    return lines.join("\n");
  }
}
