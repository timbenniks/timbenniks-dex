import { z } from "zod";

// Input schemas shared by the MCP tools, the CLI, and `record ideas --file`.
// Storage types live in types.ts; these describe what callers may send.

const key = z.string().trim().min(1, "key is required");
const text = z.string().trim().min(1);
const optionalText = z
  .string()
  .trim()
  .optional()
  .transform((value) => (value ? value : undefined));

export const specKindSchema = z.enum(["prd", "trd", "spec"]);

export const codebasesSchema = z
  .array(z.string().trim().min(1))
  .optional()
  .transform((value) => (value?.length ? [...new Set(value)] : undefined));

export const dodItemSchema = z.union([
  z
    .string()
    .trim()
    .min(1)
    .transform((value) => ({ text: value, done: false })),
  z.object({ text: text, done: z.boolean().default(false) }),
]);

export const ideaInputSchema = z.object({
  key,
  title: text,
  description: optionalText,
  status: z.string().trim().min(1).default("Unknown"),
  maturity: z.string().trim().min(1).default("Unknown"),
  rank: z.coerce.number().int().default(0),
  url: optionalText,
  updatedAt: optionalText,
  codebases: codebasesSchema,
});

export const ideasInputSchema = z.array(ideaInputSchema).min(1, "Pass at least one idea.");

export const specInputSchema = z.object({
  ideaKey: key,
  kind: specKindSchema,
  title: text,
  url: optionalText,
  pageId: optionalText,
});

export const epicInputSchema = z.object({
  key,
  ideaKey: key,
  title: text,
  status: z.string().trim().min(1).default("To Do"),
  codebases: codebasesSchema,
});

export const subtaskInputSchema = z.object({
  key,
  epicKey: key,
  title: text,
  status: z.string().trim().min(1).default("To Do"),
  branch: optionalText,
  dod: z.array(dodItemSchema).default([]),
  codebases: codebasesSchema,
});

export const dodInputSchema = z.object({
  subtaskKey: key,
  text,
  done: z.boolean().default(false),
});

export const claimInputSchema = z.object({
  subtaskKey: key,
  agent: text,
  note: optionalText,
});

export const releaseInputSchema = z.object({ subtaskKey: key });

export const codebaseInputSchema = z.object({ key, codebase: text });

export type IdeaInput = z.infer<typeof ideaInputSchema>;
export type SpecInput = z.infer<typeof specInputSchema>;
export type EpicInput = z.infer<typeof epicInputSchema>;
export type SubtaskInput = z.infer<typeof subtaskInputSchema>;

export function formatIssues(error: z.ZodError) {
  return error.issues
    .map((issue) =>
      issue.path.length ? `${issue.path.join(".")}: ${issue.message}` : issue.message,
    )
    .join("; ");
}
