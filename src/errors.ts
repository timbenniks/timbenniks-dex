export class DexError extends Error {
  readonly code: string;
  readonly hint?: string;
  readonly retryable: boolean;

  constructor(
    message: string,
    options?: { code?: string; hint?: string; retryable?: boolean; cause?: unknown },
  ) {
    super(message, options?.cause ? { cause: options.cause } : undefined);
    this.name = "DexError";
    this.code = options?.code ?? "DEX_ERROR";
    this.hint = options?.hint;
    this.retryable = options?.retryable ?? false;
  }

  format() {
    const lines = [`What failed: ${this.message}`];
    if (this.code) lines.push(`Why: ${this.code}`);
    if (this.hint) lines.push(`What you can do: ${this.hint}`);
    if (this.retryable) lines.push("Dex can retry this.");
    return lines.join("\n");
  }
}

export function fail(message: string, hint?: string, code = "DEX_ERROR"): never {
  throw new DexError(message, { hint, code });
}
