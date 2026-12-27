import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

function loadTsOptions(rootDir, configName, fallback) {
  const cfgPath = path.join(rootDir, configName);
  if (!fs.existsSync(cfgPath)) return fallback;
  const read = ts.readConfigFile(cfgPath, ts.sys.readFile);
  if (read.error) return fallback;
  const parsed = ts.parseJsonConfigFileContent(read.config, ts.sys, rootDir);
  return { ...parsed.options, noEmit: true };
}

function buildProgram(rootNames, options) {
  if (rootNames.length === 0) return null;
  const program = ts.createProgram(rootNames, options);
  return { program, checker: program.getTypeChecker() };
}

export function createTypePrograms(rootDir, prodEntries) {
  const srcFiles = [];
  const serverFiles = [];

  for (const entry of prodEntries) {
    if (!entry.rel.endsWith('.ts') && !entry.rel.endsWith('.tsx')) continue;
    if (entry.rel.startsWith('src/')) srcFiles.push(entry.full);
    else if (entry.rel.startsWith('server/')) serverFiles.push(entry.full);
  }

  // Empty types/typeRoots on fixtures without tsconfig avoids scanning node_modules/@types.
  const srcOpts = loadTsOptions(rootDir, 'tsconfig.json', {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    jsx: ts.JsxEmit.ReactJSX,
    strict: true,
    skipLibCheck: true,
    types: [],
    typeRoots: [],
    noEmit: true,
  });
  const serverOpts = loadTsOptions(rootDir, 'tsconfig.server.json', {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.NodeNext,
    moduleResolution: ts.ModuleResolutionKind.NodeNext,
    strict: true,
    skipLibCheck: true,
    types: [],
    typeRoots: [],
    noEmit: true,
  });

  const srcCtx = buildProgram(srcFiles, srcOpts);
  const serverCtx = buildProgram(serverFiles, serverOpts);

  const getCheckerFor = (fullPath) => {
    const srcSf = srcCtx?.program.getSourceFile(fullPath);
    if (srcSf) return { sf: srcSf, checker: srcCtx.checker };
    const serverSf = serverCtx?.program.getSourceFile(fullPath);
    if (serverSf) return { sf: serverSf, checker: serverCtx.checker };
    return null;
  };

  return { srcCtx, serverCtx, getCheckerFor };
}
