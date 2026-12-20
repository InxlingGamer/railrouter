import { configDefaults, defineConfig } from "vitest/config";

// Local git worktrees live in .worktrees/ (gitignored); their copies of the tests aren't ours to run.
export default defineConfig({ test: { exclude: [...configDefaults.exclude, ".worktrees/**"] } });
