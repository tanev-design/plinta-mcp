import fs from "node:fs";
import path from "node:path";

/**
 * Parses PLINTA_ALLOWED_DIRS (path-delimiter separated) into canonical real paths.
 * Defaults safely to process.cwd() when unset — never opens the entire filesystem root.
 */
export function getAllowedRoots(envValue = process.env.PLINTA_ALLOWED_DIRS): string[] {
  const raw = (envValue ?? "")
    .split(path.delimiter)
    .map((entry) => entry.trim())
    .filter(Boolean);

  const candidates = raw.length > 0 ? raw : [process.cwd()];
  const roots: string[] = [];

  for (const candidate of candidates) {
    const resolved = path.resolve(candidate);
    if (!fs.existsSync(resolved)) continue;
    try {
      const real = fs.realpathSync(resolved);
      if (!roots.includes(real)) roots.push(real);
    } catch {
      // Skip unreadable root entries
    }
  }

  return roots;
}

function isWithinRoot(candidatePath: string, rootPath: string): boolean {
  const normCandidate = process.platform === "win32" ? candidatePath.toLowerCase() : candidatePath;
  const normRoot = process.platform === "win32" ? rootPath.toLowerCase() : rootPath;
  if (normCandidate === normRoot) return true;
  const rootWithSep = normRoot.endsWith(path.sep) ? normRoot : `${normRoot}${path.sep}`;
  return normCandidate.startsWith(rootWithSep);
}

/**
 * Validates that a caller-supplied directory resolves (after symlink dereferencing) inside an
 * explicitly allowed root directory. Throws a clear Error on traversal, symlink escape, or missing dir.
 */
export function resolveAllowedDir(inputDir: string, allowedRoots?: string[]): string {
  const roots = allowedRoots ?? getAllowedRoots();
  if (roots.length === 0) {
    throw new Error("No readable sandbox roots configured via PLINTA_ALLOWED_DIRS.");
  }

  const candidate = path.resolve(inputDir);
  if (!fs.existsSync(candidate)) {
    throw new Error(`Directory does not exist: ${inputDir}`);
  }

  const realCandidate = fs.realpathSync(candidate);
  const stat = fs.statSync(realCandidate);
  if (!stat.isDirectory()) {
    throw new Error(`Path is not a directory: ${inputDir}`);
  }

  const allowed = roots.some((root) => isWithinRoot(realCandidate, root));
  if (!allowed) {
    throw new Error(
      `Access denied: "${inputDir}" is outside allowed sandbox roots (configure PLINTA_ALLOWED_DIRS to permit it).`
    );
  }

  return realCandidate;
}

/**
 * Checks whether a single discovered file stays inside the resolved target directory
 * (protects against symlinks inside a workspace pointing to sensitive files elsewhere).
 */
export function isSafeChildFile(filePath: string, rootDir: string): boolean {
  try {
    const realFile = fs.realpathSync(filePath);
    return isWithinRoot(realFile, rootDir);
  } catch {
    return false;
  }
}
