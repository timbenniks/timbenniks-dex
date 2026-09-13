export function slug(value: string) {
  return (
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "work"
  );
}

export function branchName(prefix: string, key: string, title: string) {
  const cleanPrefix = prefix.replace(/\/+$/, "") || "feat";
  return `${cleanPrefix}/${key}-${slug(title)}`;
}
