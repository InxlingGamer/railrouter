// In-process TS loading avoids esbuild/child processes in the Windows sandbox.
import { readFile } from 'node:fs/promises';
import ts from 'typescript';
export async function load(url, context, nextLoad) {
  if (!url.endsWith('.ts')) return nextLoad(url, context);
  const source = await readFile(new URL(url), 'utf8');
  return { format: 'module', shortCircuit: true, source: ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2023, module: ts.ModuleKind.ESNext, verbatimModuleSyntax: true },
    fileName: new URL(url).pathname,
  }).outputText };
}
