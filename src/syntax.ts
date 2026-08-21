import { pathToFiletype, SyntaxStyle } from "@opentui/core";

export type SyntaxPalette = {
  fg: string;
  muted: string;
  accent: string;
  warn: string;
  ok: string;
  fail: string;
};

/** Tree-sitter capture bases used by OpenTUI's bundled highlight queries. */
export function syntaxStylesForTheme(theme: SyntaxPalette) {
  return {
    default: { fg: theme.fg },
    comment: { fg: theme.muted, italic: true },
    keyword: { fg: theme.accent, bold: true },
    string: { fg: theme.ok },
    number: { fg: theme.warn },
    boolean: { fg: theme.warn },
    constant: { fg: theme.warn },
    function: { fg: theme.accent },
    type: { fg: theme.accent },
    constructor: { fg: theme.accent },
    module: { fg: theme.accent },
    variable: { fg: theme.fg },
    property: { fg: theme.fg },
    parameter: { fg: theme.fg },
    operator: { fg: theme.fail },
    punctuation: { fg: theme.muted },
  };
}

export function createDiffSyntaxStyle(theme: SyntaxPalette) {
  return SyntaxStyle.fromStyles(syntaxStylesForTheme(theme));
}

export function filetypeFromPath(path: string) {
  return pathToFiletype(path) ?? undefined;
}
