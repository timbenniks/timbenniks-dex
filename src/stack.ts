import type { ChangeLayer, ChangeStack } from "./types";

const LAYERS: Array<{ id: string; name: string; reason: string; test: (file: string) => boolean }> =
  [
    {
      id: "types",
      name: "Contracts and types",
      reason: "Shared shapes that later layers depend on.",
      test: (file) => /types?\.ts$|schema|contract/i.test(file),
    },
    {
      id: "impl",
      name: "Implementation",
      reason: "Core behavior for the change.",
      test: (file) => file.startsWith("src/") && !file.includes("cli") && !/\.test\./.test(file),
    },
    {
      id: "cli",
      name: "CLI and wiring",
      reason: "How the change is invoked.",
      test: (file) => /cli|command|index\./i.test(file),
    },
    {
      id: "tests",
      name: "Tests",
      reason: "Evidence that the change holds.",
      test: (file) => /(^|\/)test\/|\.test\.|\.spec\.|e2e/i.test(file),
    },
    {
      id: "config",
      name: "Configuration",
      reason: "Project and workflow settings.",
      test: (file) => /\.ya?ml$|\.json$|\.dex\//.test(file),
    },
  ];

export function buildChangeStack(files: string[], prNumber?: number): ChangeStack {
  const unique = [...new Set(files.filter(Boolean))];
  const used = new Set<string>();
  const layers: ChangeLayer[] = [];
  for (const layer of LAYERS) {
    const matched = unique.filter((file) => !used.has(file) && layer.test(file));
    for (const file of matched) used.add(file);
    if (matched.length) {
      layers.push({
        id: layer.id,
        name: layer.name,
        summary: `${matched.length} file${matched.length === 1 ? "" : "s"}`,
        files: matched.sort(),
        dependsOn: layers.map((item) => item.id),
      });
    }
  }
  const leftover = unique.filter((file) => !used.has(file));
  if (leftover.length) {
    layers.push({
      id: "other",
      name: "Supporting files",
      summary: `${leftover.length} file${leftover.length === 1 ? "" : "s"}`,
      files: leftover.sort(),
      dependsOn: layers.map((item) => item.id),
    });
  }
  return {
    prNumber,
    cohorts: layers.length
      ? [
          {
            id: "change",
            name: "Architecture of the change",
            reason: "Grouped by layer so review can walk contracts → implementation → tests.",
            layers,
          },
        ]
      : [],
  };
}
