import { mkdir, open, readFile, rm, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { dirname, isAbsolute, join, normalize, parse, relative, resolve } from 'node:path';
import {
  assembleAsm,
  mergeAsmResults,
  type AsmAssembleResult,
  type AsmDiagnostic,
  type AsmSourceMapEntry,
  type AsmSymbol
} from '../shared/compiler/asm-assembler';
import {
  compileCToAsm,
  collectCFunctionSignatures,
  type CCompilerSymbol,
  type CDiagnostic,
  type CCompileResult,
  type CFunctionSignature,
  type CSourceMapEntry
} from '../shared/compiler/c-frontend';
import {
  optimizeGeneratedAsm,
  type GeneratedAsmOptimizationResult
} from '../shared/compiler/asm-optimizer';
import {
  createProjectInputFingerprint,
  getProjectBuildManifestPath,
  type ProjectBuildManifest
} from './build-manifest';
import { loadProjectFromFile } from './project-service';
import { stripUtf8Bom } from '../shared/text-encoding';
import { loadSdkHeaderInclude, tryReadSdkRootFile, type SdkHeaderInclude } from './sdk-header-service';
import { loadMcuCodeRange } from './mcu-resource-service';

export type BuildArtifactKind = 'asm' | 'bin' | 'hex' | 'map' | 'lst' | 'sym' | 'sourcemap' | 'manifest';

export interface BuildArtifact {
  kind: BuildArtifactKind;
  path: string;
}

export interface BuildResult {
  success: boolean;
  projectPath: string;
  diagnostics: Array<CDiagnostic | AsmDiagnostic>;
  artifacts: BuildArtifact[];
  sourceMap: BuildSourceMapEntry[];
  transcript: string[];
}

export interface BuildSourceMapEntry {
  address: number;
  sourceName: string;
  line: number;
  text: string;
  machineBytes: number[];
  diagnosticRefs: BuildDiagnosticRef[];
  symbolRefs: BuildSymbolRef[];
  asmSourceName?: string;
  asmLine?: number;
  asmText?: string;
}

export interface BuildDiagnosticRef {
  severity: CDiagnostic['severity'] | AsmDiagnostic['severity'];
  code: string;
  message: string;
  sourceName: string;
  line: number;
  column?: number;
}

export interface BuildSymbolRef {
  name: string;
  kind: 'variable' | 'register' | 'label' | 'equ';
  sourceName: string;
  line: number;
  /** C variable/register storage metadata used by the debugger variable view. */
  address?: number;
  size?: number;
  typeName?: string;
}

export interface BuildProjectOptions {
  /** When set, only compile/assemble these project-relative source paths. */
  onlySourcePaths?: string[];
}

interface BuildOutputSettings {
  asm: boolean;
  bin: boolean;
  hex: boolean;
  map: boolean;
  lst: boolean;
  sym: boolean;
}

interface BuildCapacityUsage {
  codeBytes: number;
  rwDataBytes: number;
  ziDataBytes: number;
  maxSfrAddress: number;
}

interface LinkedBuildUnit {
  sourceFile: { path: string; type: string; role: string };
  baseAddress: number;
  assembled: AsmAssembleResult;
  asmText: string;
  source?: string;
  compiled?: CCompileResult;
  mappingDiagnostics?: Array<CDiagnostic | AsmDiagnostic>;
}

function getBuildOutputSettings(build: {
  outputFormat: string;
  generateListFile: boolean;
  generateSymbolTable: boolean;
  outputFiles: {
    asm: boolean;
    bin: boolean;
    hex: boolean;
    map: boolean;
    lst: boolean;
  };
}): BuildOutputSettings {
  const outputFormat = build.outputFormat.toUpperCase();
  return {
    asm: build.outputFiles.asm,
    bin: build.outputFiles.bin && outputFormat.includes('BIN'),
    hex: build.outputFiles.hex && outputFormat.includes('HEX'),
    map: build.outputFiles.map && outputFormat.includes('MAP'),
    lst: build.outputFiles.lst && build.generateListFile,
    sym: build.generateSymbolTable
  };
}

export async function buildProject(
  projectPath: string,
  options: BuildProjectOptions = {}
): Promise<BuildResult> {
  const loaded = await loadProjectFromFile(projectPath);
  const projectRoot = dirname(projectPath);
  const buildPath = join(projectRoot, loaded.project.build.buildPath);
  const mcuCodeRange = loadMcuCodeRange(loaded.project.target.mcu, loaded.project.target.mtpBytes);
  const codeRange = mcuCodeRange.codeRange;
  const sdkHeaderInclude = await loadSdkHeaderInclude(loaded.project.target.mcu);
  if (sdkHeaderInclude.configurationError) {
    return {
      success: false,
      projectPath,
      diagnostics: [
        {
          severity: 'error',
          code: 'SDK_HEADER_INVALID',
          message: sdkHeaderInclude.configurationError,
          sourceName: 'hk64s8x.h',
          line: 1
        }
      ],
      artifacts: [],
      sourceMap: [],
      transcript: [
        `Rebuilding '${loaded.project.name}'`,
        `SDK header configuration error: ${sdkHeaderInclude.configurationError}`,
        'Build failed: 1 error(s), 0 warning(s)',
        'FAILED'
      ]
    };
  }
  let diagnostics: Array<CDiagnostic | AsmDiagnostic> = [];
  const artifacts: BuildArtifact[] = [];
  const sourceMap: BuildSourceMapEntry[] = [];
  const onlySourcePaths = normalizeOnlySourcePaths(options.onlySourcePaths);
  const transcript = [
    onlySourcePaths
      ? `Compiling selected file(s) in '${loaded.project.name}'`
      : `Rebuilding '${loaded.project.name}'`
  ];
  if (mcuCodeRange.warning) transcript.push(`Warning: ${mcuCodeRange.warning}`);
  const outputSettings = getBuildOutputSettings(loaded.project.build);
  transcript.push(
    `Build options: optimization=${loaded.project.build.optimization}, warnings=${loaded.project.build.warningLevel}, labels=${loaded.project.build.labelsCaseSensitive ? 'case-sensitive' : 'case-insensitive'}`
  );
  const buildManifestPath = getProjectBuildManifestPath(projectPath, loaded.project);
  let totalCodeBytes = 0;
  let totalRoDataBytes = 0;
  let totalRwDataBytes = 0;
  let totalZiDataBytes = 0;
  let maxSfrAddress = -1;

  await mkdir(buildPath, { recursive: true });
  // Remove generated files before a full rebuild so disabled outputs cannot
  // leave stale artifacts behind. Partial compiles keep the verified project
  // image and manifest intact, but refresh only the selected source outputs.
  await clearGeneratedBuildOutputs(
    buildPath,
    loaded.project.name,
    loaded.project.files,
    onlySourcePaths,
    !onlySourcePaths
  );

  const cFiles = loaded.project.files.filter(
    (file) => file.type === 'c' && isSelectedSource(file.path, onlySourcePaths)
  );
  const asmFiles = loaded.project.files.filter(
    (file) => file.type === 'asm' && isSelectedSource(file.path, onlySourcePaths)
  );
  if (onlySourcePaths && cFiles.length === 0 && asmFiles.length === 0) {
    transcript.push('No matching C/ASM source file was selected for compile.');
    transcript.push('Build failed: 1 error(s), 0 warning(s)');
    transcript.push('FAILED');
    return {
      success: false,
      projectPath,
      diagnostics: [
        {
          severity: 'error',
          code: 'BUILD_SOURCE_NOT_FOUND',
          message: `Selected source was not found in the project: ${[...onlySourcePaths].join(', ')}`,
          sourceName: [...onlySourcePaths][0] ?? 'project',
          line: 1
        }
      ],
      artifacts: [],
      sourceMap: [],
      transcript
    };
  }

  const orderedSourceFiles = [...cFiles, ...asmFiles].sort(compareBuildSourceOrder);
  const linkedUnits: LinkedBuildUnit[] = [];
  const cInputs = new Map<string, {
    source: string;
    expandedSource: string;
    includeDiagnostics: CDiagnostic[];
    signatures: CFunctionSignature[];
  }>();
  for (const sourceFile of orderedSourceFiles.filter((file) => file.type === 'c')) {
    const source = stripUtf8Bom(await readFile(join(projectRoot, sourceFile.path), 'utf8'));
    const includeExpansion = expandCIncludes(
      source,
      sourceFile.path,
      createIncludeResolver(projectRoot, loaded.project.includePaths, sdkHeaderInclude)
    );
    cInputs.set(sourceFile.path, {
      source,
      expandedSource: includeExpansion.source,
      includeDiagnostics: includeExpansion.diagnostics,
      signatures: collectCFunctionSignatures(includeExpansion.source, {
        sourceName: sourceFile.path,
        defines: loaded.project.defines
      })
    });
  }
  const allCFunctionSignatures = [...cInputs.values()].flatMap((input) => input.signatures);
  const asmInputs = new Map<string, string>();
  for (const sourceFile of orderedSourceFiles.filter((file) => file.type === 'asm')) {
    const source = stripUtf8Bom(await readFile(join(projectRoot, sourceFile.path), 'utf8'));
    asmInputs.set(sourceFile.path, source);
  }
  const allAsmLabelNames = [...asmInputs.values()].flatMap(extractAsmLabelNames);
  const allExternalFunctions = mergeExternalFunctionSignatures(
    allCFunctionSignatures,
    allAsmLabelNames.map((name) => ({
      name,
      returnType: 'void',
      parameters: [],
      interrupt: false
    }))
  );
  const allLinkPlaceholders = {
    ...createExternalSymbolPlaceholders(allExternalFunctions),
    ...Object.fromEntries(allAsmLabelNames.map((name) => [name, 0]))
  };
  let linkCursor = 0;
  let dataCursor = 0x80;

  for (const sourceFile of orderedSourceFiles) {
    const baseName = parse(sourceFile.path).name;
    const asmSourceName = `${loaded.project.build.buildPath}/${baseName}.asm`;
    const asmPath = join(buildPath, `${baseName}.asm`);
    const mapPath = join(buildPath, `${baseName}.map`);
    const lstPath = join(buildPath, `${baseName}.lst`);
    const symPath = join(buildPath, `${baseName}.sym`);
    const binPath = join(buildPath, `${baseName}.bin`);
    const hexPath = join(buildPath, `${baseName}.hex`);
    const sourceMapPath = join(buildPath, `${baseName}.sourcemap.json`);

    if (sourceFile.type === 'c') {
      transcript.push(`compiling ${sourceFile.path}...`);
      const input = cInputs.get(sourceFile.path)!;
      const source = input.source;
      diagnostics.push(...input.includeDiagnostics);
      const externalFunctions = allExternalFunctions.filter((signature) =>
        !input.signatures.some((local) => local.name === signature.name)
      );
      const compiledBase = compileCToAsm(input.expandedSource, {
        sourceName: sourceFile.path,
        defines: loaded.project.defines,
        dataBaseAddress: dataCursor,
        emitEntryPoint: sourceFile.role === 'main',
        externalFunctions
      });
      const optimization = optimizeGeneratedAsm(compiledBase.asm, loaded.project.build.optimization);
      const compiled: CCompileResult = {
        ...compiledBase,
        asm: optimization.asm,
        sourceMap: remapCSourceMapForOptimization(compiledBase.sourceMap, optimization)
      };
      if (loaded.project.build.optimization !== 'none') {
        transcript.push(
          `Optimization (${loaded.project.build.optimization}): ${optimization.applied.length > 0
            ? optimization.applied.join(', ')
            : 'no applicable generated-ASM transformations'}`
        );
      }
      diagnostics.push(...compiled.diagnostics);
      const strictWarnings = loaded.project.build.warningLevel === 'all'
        ? collectStrictCWarnings(source, sourceFile.path)
        : [];
      if (loaded.project.build.warningLevel === 'all') {
        diagnostics.push(...strictWarnings);
      }
      const cDiagnostics = [...input.includeDiagnostics, ...compiled.diagnostics, ...strictWarnings];
      totalRwDataBytes += compiled.symbols.reduce((sum, symbol) => sum + Math.max(0, symbol.initializedBytes), 0);
      totalZiDataBytes += compiled.symbols.reduce((sum, symbol) => sum + Math.max(0, symbol.zeroInitializedBytes), 0);
      maxSfrAddress = Math.max(maxSfrAddress, maxRegisterAddress(compiled.symbols));
      dataCursor = nextDataAddress(compiled.symbols, dataCursor);

      if (outputSettings.asm) {
        await writeFile(asmPath, compiled.asm, 'utf8');
        artifacts.push({ kind: 'asm', path: asmPath });
      }

      const assembled = assembleAsm(compiled.asm, {
        sourceName: asmSourceName,
        resolveInclude: createIncludeResolver(projectRoot, loaded.project.includePaths, sdkHeaderInclude),
        codeRange,
        labelsCaseSensitive: loaded.project.build.labelsCaseSensitive,
        externalSymbols: createExternalSymbolPlaceholders(externalFunctions)
      });
      diagnostics.push(...assembled.diagnostics);
      const linkBase = linkCursor;
      const linkedAssembled = assembleAsm(compiled.asm, {
        sourceName: asmSourceName,
        resolveInclude: createIncludeResolver(projectRoot, loaded.project.includePaths, sdkHeaderInclude),
        codeRange,
        labelsCaseSensitive: loaded.project.build.labelsCaseSensitive,
        baseAddress: linkBase,
        externalSymbols: createExternalSymbolPlaceholders(externalFunctions)
      });
      linkCursor = nextLinkAddress(linkedAssembled, linkCursor);
      linkedUnits.push({
        sourceFile,
        baseAddress: linkBase,
        assembled: linkedAssembled,
        asmText: compiled.asm,
        source,
        compiled,
        mappingDiagnostics: cDiagnostics
      });

      const mappingDiagnostics = [...cDiagnostics, ...linkedAssembled.diagnostics];
      const fileSourceMap = createCBuildSourceMap(linkedAssembled.sourceMap, compiled.sourceMap, {
        diagnostics: mappingDiagnostics,
        source,
        symbols: compiled.symbols
      });
      if (outputSettings.bin) {
        await writeBinaryArtifact(binPath, assembled.binary);
        artifacts.push({ kind: 'bin', path: binPath });
      }
      if (outputSettings.hex) {
        await writeFile(hexPath, assembled.hex, 'utf8');
        artifacts.push({ kind: 'hex', path: hexPath });
      }
      if (outputSettings.map) {
        await writeFile(
          mapPath,
          `${createMapFile(compiled, assembled, validateCapacityUsage({
            codeBytes: assembled.binary.byteLength,
            rwDataBytes: compiled.symbols.reduce((sum, symbol) => sum + Math.max(0, symbol.initializedBytes), 0),
            ziDataBytes: compiled.symbols.reduce((sum, symbol) => sum + Math.max(0, symbol.zeroInitializedBytes), 0),
            maxSfrAddress: maxRegisterAddress(compiled.symbols)
          }, loaded.project.target, loaded.project.name))}${assembled.map}`,
          'utf8'
        );
        artifacts.push({ kind: 'map', path: mapPath });
      }
      if (outputSettings.lst) {
        await writeFile(lstPath, createListFile(sourceFile.path, assembled.lst, fileSourceMap), 'utf8');
        artifacts.push({ kind: 'lst', path: lstPath });
      }
      if (outputSettings.sym) {
        await writeFile(symPath, `${createSymbolFile(compiled)}${assembled.sym}`, 'utf8');
        artifacts.push({ kind: 'sym', path: symPath });
      }
      await writeFile(sourceMapPath, `${JSON.stringify(fileSourceMap, null, 2)}\n`, 'utf8');
      sourceMap.push(...fileSourceMap);
      artifacts.push({ kind: 'sourcemap', path: sourceMapPath });
      continue;
    }

    transcript.push(`assembling ${sourceFile.path}...`);
    const source = asmInputs.get(sourceFile.path) ?? '';
    const assembled = assembleAsm(source, {
      sourceName: sourceFile.path,
      resolveInclude: createIncludeResolver(projectRoot, loaded.project.includePaths, sdkHeaderInclude),
      codeRange,
      labelsCaseSensitive: loaded.project.build.labelsCaseSensitive,
      externalSymbols: allLinkPlaceholders
    });
    diagnostics.push(...assembled.diagnostics);
    const linkBase = linkCursor;
    const linkedAssembled = assembleAsm(source, {
      sourceName: sourceFile.path,
      resolveInclude: createIncludeResolver(projectRoot, loaded.project.includePaths, sdkHeaderInclude),
      codeRange,
      labelsCaseSensitive: loaded.project.build.labelsCaseSensitive,
      baseAddress: linkBase,
      externalSymbols: allLinkPlaceholders
    });
    linkCursor = nextLinkAddress(linkedAssembled, linkCursor);
    linkedUnits.push({ sourceFile, baseAddress: linkBase, assembled: linkedAssembled, asmText: source });

    if (outputSettings.bin) {
      await writeBinaryArtifact(binPath, assembled.binary);
      artifacts.push({ kind: 'bin', path: binPath });
    }
    if (outputSettings.hex) {
      await writeFile(hexPath, assembled.hex, 'utf8');
      artifacts.push({ kind: 'hex', path: hexPath });
    }
    if (outputSettings.map) {
      await writeFile(mapPath, assembled.map, 'utf8');
      artifacts.push({ kind: 'map', path: mapPath });
    }
    if (outputSettings.lst) {
      await writeFile(lstPath, assembled.lst, 'utf8');
      artifacts.push({ kind: 'lst', path: lstPath });
    }
    if (outputSettings.sym) {
      await writeFile(symPath, assembled.sym, 'utf8');
      artifacts.push({ kind: 'sym', path: symPath });
    }
    const fileSourceMap = createAsmBuildSourceMap(
      linkedAssembled.sourceMap,
      linkedAssembled.diagnostics,
      linkedAssembled.symbols
    );
    await writeFile(sourceMapPath, `${JSON.stringify(fileSourceMap, null, 2)}\n`, 'utf8');
    sourceMap.push(...fileSourceMap);
    artifacts.push({ kind: 'sourcemap', path: sourceMapPath });
  }

  const linkSymbols = collectLinkedLabelSymbols(linkedUnits);
  for (const unit of linkedUnits) {
    unit.assembled = assembleAsm(unit.asmText, {
      sourceName: unit.sourceFile.type === 'c'
        ? `${loaded.project.build.buildPath}/${parse(unit.sourceFile.path).name}.asm`
        : unit.sourceFile.path,
      resolveInclude: createIncludeResolver(projectRoot, loaded.project.includePaths, sdkHeaderInclude),
      codeRange,
      labelsCaseSensitive: loaded.project.build.labelsCaseSensitive,
      baseAddress: unit.baseAddress,
      externalSymbols: linkSymbols
    });
  }

  sourceMap.length = 0;
  for (const unit of linkedUnits) {
    const baseName = parse(unit.sourceFile.path).name;
    const sourceMapPath = join(buildPath, `${baseName}.sourcemap.json`);
    const mappingDiagnostics = [
      ...(unit.mappingDiagnostics ?? []),
      ...unit.assembled.diagnostics
    ];
    const fileSourceMap = unit.sourceFile.type === 'c' && unit.compiled && unit.source
      ? createCBuildSourceMap(unit.assembled.sourceMap, unit.compiled.sourceMap, {
        diagnostics: mappingDiagnostics,
        source: unit.source,
        symbols: unit.compiled.symbols
      })
      : createAsmBuildSourceMap(
        unit.assembled.sourceMap,
        unit.assembled.diagnostics,
        unit.assembled.symbols
      );
    await writeFile(sourceMapPath, `${JSON.stringify(fileSourceMap, null, 2)}\n`, 'utf8');
    if (outputSettings.lst) {
      await writeFile(
        join(buildPath, `${baseName}.lst`),
        createListFile(unit.sourceFile.path, unit.assembled.lst, fileSourceMap),
        'utf8'
      );
    }
    sourceMap.push(...fileSourceMap);
  }

  const linkedImage = mergeAsmResults(
    linkedUnits.map((unit) => unit.assembled),
    { sourceName: loaded.project.name, codeRange }
  );
  appendUniqueDiagnostics(diagnostics, linkedImage.diagnostics);
  totalCodeBytes = linkedImage.binary.byteLength;

  const projectAsmPath = join(buildPath, `${loaded.project.name}.asm`);
  const projectBinPath = join(buildPath, `${loaded.project.name}.bin`);
  const projectHexPath = join(buildPath, `${loaded.project.name}.hex`);
  const projectMapPath = join(buildPath, `${loaded.project.name}.map`);
  const projectLstPath = join(buildPath, `${loaded.project.name}.lst`);
  const projectSymPath = join(buildPath, `${loaded.project.name}.sym`);
  const projectAsm = createLinkedAsmListing(linkedUnits);
  if (!onlySourcePaths) {
    if (outputSettings.asm) {
      await writeFile(projectAsmPath, projectAsm, 'utf8');
      artifacts.push({ kind: 'asm', path: projectAsmPath });
    }
    if (outputSettings.bin) {
      await writeBinaryArtifact(projectBinPath, linkedImage.binary);
      artifacts.push({ kind: 'bin', path: projectBinPath });
    }
    if (outputSettings.hex) {
      await writeFile(projectHexPath, linkedImage.hex, 'utf8');
      artifacts.push({ kind: 'hex', path: projectHexPath });
    }
    if (outputSettings.map) {
      await writeFile(projectMapPath, linkedImage.map, 'utf8');
      artifacts.push({ kind: 'map', path: projectMapPath });
    }
    if (outputSettings.lst) {
      await writeFile(projectLstPath, linkedImage.lst, 'utf8');
      artifacts.push({ kind: 'lst', path: projectLstPath });
    }
    if (outputSettings.sym) {
      await writeFile(projectSymPath, linkedImage.sym, 'utf8');
      artifacts.push({ kind: 'sym', path: projectSymPath });
    }
  }

  diagnostics.push(...validateCapacityUsage({
    codeBytes: totalCodeBytes,
    rwDataBytes: totalRwDataBytes,
    ziDataBytes: totalZiDataBytes,
    maxSfrAddress
  }, loaded.project.target, loaded.project.name));

  if (loaded.project.build.warningLevel === 'none') {
    diagnostics = diagnostics.filter((diagnostic) => diagnostic.severity !== 'warning');
  }

  const success = diagnostics.every((diagnostic) => diagnostic.severity !== 'error');
  const projectSourceMapPath = join(buildPath, `${loaded.project.name}.sourcemap.json`);
  if (!onlySourcePaths) {
    await writeFile(projectSourceMapPath, `${JSON.stringify(sourceMap, null, 2)}\n`, 'utf8');
    artifacts.push({ kind: 'sourcemap', path: projectSourceMapPath });
  }
  const errorCount = diagnostics.filter((diagnostic) => diagnostic.severity === 'error').length;
  const warningCount = diagnostics.filter((diagnostic) => diagnostic.severity === 'warning').length;
  if (success) {
    transcript.push(formatProgramSizeLine({
      codeBytes: totalCodeBytes,
      roDataBytes: totalRoDataBytes,
      rwDataBytes: totalRwDataBytes,
      ziDataBytes: totalZiDataBytes
    }));
  }
  transcript.push(`Build ${success ? 'completed' : 'failed'}: ${errorCount} error(s), ${warningCount} warning(s)`);
  transcript.push(success ? 'SUCCESS' : 'FAILED');

  if (!success) {
    await clearGeneratedBuildOutputs(
      buildPath,
      loaded.project.name,
      loaded.project.files,
      onlySourcePaths,
      !onlySourcePaths
    );
    artifacts.length = 0;
    transcript.push('Generated build outputs were cleared because the build failed.');
  }

  if (success && !onlySourcePaths) {
    const manifest: ProjectBuildManifest = {
      version: 1,
      projectName: loaded.project.name,
      targetMcu: loaded.project.target.mcu,
      inputFingerprint: await createProjectInputFingerprint(projectPath, loaded.project),
      builtAt: new Date().toISOString(),
      ...(outputSettings.bin
        ? { finalBinPath: normalize(relative(projectRoot, projectBinPath)).replace(/\\/g, '/') }
        : {})
    };
    await writeFile(buildManifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
    artifacts.push({ kind: 'manifest', path: buildManifestPath });
  } else if (success && onlySourcePaths) {
    transcript.push('Partial compile completed (project build manifest unchanged).');
  }

  return {
    success,
    projectPath,
    diagnostics,
    artifacts,
    sourceMap,
    transcript
  };
}

function compareBuildSourceOrder(
  left: { type: string; role: string; path: string },
  right: { type: string; role: string; path: string }
): number {
  const order = (file: { type: string; role: string }): number => {
    if (file.type === 'asm' && file.role === 'startup') return 0;
    if (file.type === 'c' && file.role === 'main') return 1;
    return 2;
  };
  return order(left) - order(right) || left.path.localeCompare(right.path);
}

function nextDataAddress(symbols: CCompilerSymbol[], current: number): number {
  return symbols
    .filter((symbol) => symbol.kind !== 'register')
    .reduce((next, symbol) => Math.max(next, symbol.address + symbol.size), current);
}

function createExternalSymbolPlaceholders(
  functions: CFunctionSignature[]
): Record<string, number> {
  const symbols: Record<string, number> = {};
  for (const functionSignature of functions) {
    symbols[functionSignature.name] = 0;
    for (const parameter of functionSignature.parameters) {
      symbols[`${functionSignature.name}_${parameter.name}`] = 0;
    }
  }
  return symbols;
}

function mergeExternalFunctionSignatures(
  ...groups: CFunctionSignature[][]
): CFunctionSignature[] {
  const byName = new Map<string, CFunctionSignature>();
  for (const group of groups) {
    for (const signature of group) {
      byName.set(signature.name, signature);
    }
  }
  return [...byName.values()];
}

function extractAsmLabelNames(source: string): string[] {
  const names = new Set<string>();
  for (const rawLine of source.split(/\r\n|\n|\r/)) {
    const match = /^\s*([A-Za-z_]\w*)\s*:/i.exec(rawLine.replace(/;.*/, ''));
    if (match) names.add(match[1]);
  }
  return [...names];
}

function collectLinkedLabelSymbols(units: LinkedBuildUnit[]): Record<string, number> {
  const symbols: Record<string, number> = {};
  for (const unit of units) {
    for (const [name, symbol] of Object.entries(unit.assembled.symbols)) {
      if (symbol.external || name in symbols) continue;
      symbols[name] = symbol.value;
    }
  }
  return symbols;
}

function nextLinkAddress(assembled: AsmAssembleResult, current: number): number {
  if (assembled.bytes.length === 0) return current;
  const maxByteAddress = Math.max(...assembled.bytes.map((byte) => byte.address));
  return Math.max(current, Math.ceil((maxByteAddress + 1) / 2));
}

function createLinkedAsmListing(units: LinkedBuildUnit[]): string {
  return units
    .map((unit) => [
      `; Linked source: ${unit.sourceFile.path}`,
      `; Relocated MTP word base: 0x${unit.baseAddress.toString(16).toUpperCase().padStart(4, '0')}`,
      unit.asmText.trimEnd(),
      ''
    ].join('\n'))
    .join('\n');
}

function appendUniqueDiagnostics(
  target: Array<CDiagnostic | AsmDiagnostic>,
  additions: Array<CDiagnostic | AsmDiagnostic>
): void {
  const keys = new Set(target.map((diagnostic) => diagnosticKey(diagnostic)));
  for (const diagnostic of additions) {
    const key = diagnosticKey(diagnostic);
    if (keys.has(key)) continue;
    keys.add(key);
    target.push(diagnostic);
  }
}

function diagnosticKey(diagnostic: CDiagnostic | AsmDiagnostic): string {
  return `${diagnostic.severity}:${diagnostic.code}:${diagnostic.sourceName}:${diagnostic.line}:${diagnostic.column ?? ''}:${diagnostic.message}`;
}

async function writeBinaryArtifact(path: string, binary: Uint8Array): Promise<void> {
  try {
    await writeFile(path, binary);
    return;
  } catch (error) {
    if (!isWindowsMappedFileWriteError(error)) throw error;
  }

  // A running simulator or scanner can keep a mapped view of an existing BIN.
  // Windows then rejects CREATE_ALWAYS, while in-place writes remain valid.
  let handle;
  try {
    handle = await open(path, 'r+');
    await handle.write(binary, 0, binary.byteLength, 0);
    await handle.truncate(binary.byteLength);
    await handle.sync();
  } catch (error) {
    throw new Error(
      `BUILD_OUTPUT_BUSY: Cannot update '${path}'. Stop debugging or close the program using this BIN file, then build again.`,
      { cause: error }
    );
  } finally {
    await handle?.close();
  }
}

function isWindowsMappedFileWriteError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const code = (error as NodeJS.ErrnoException).code;
  return code === 'UNKNOWN' || code === 'EBUSY' || code === 'EPERM' || code === 'EACCES';
}

async function clearGeneratedBuildOutputs(
  buildPath: string,
  projectName: string,
  projectFiles: Array<{ path: string }>,
  onlySourcePaths: Set<string> | null,
  includeProjectOutputs: boolean
): Promise<void> {
  const sourceBaseNames = projectFiles
    .filter((file) => !onlySourcePaths || isSelectedSource(file.path, onlySourcePaths))
    .map((file) => parse(file.path).name);
  const baseNames = new Set(sourceBaseNames);
  if (includeProjectOutputs) baseNames.add(projectName);

  const generatedExtensions = [
    '.asm',
    '.bin',
    '.hex',
    '.map',
    '.lst',
    '.sym',
    '.sourcemap.json',
    '.lib'
  ];
  const paths = [...baseNames].flatMap((baseName) =>
    generatedExtensions.map((extension) => join(buildPath, `${baseName}${extension}`))
  );
  if (includeProjectOutputs) {
    paths.push(join(buildPath, `${projectName}.build-manifest.json`));
  }

  await Promise.all(paths.map((path) => rm(path, { force: true })));
}

export function formatProgramSizeLine(sizes: {
  codeBytes: number;
  roDataBytes: number;
  rwDataBytes: number;
  ziDataBytes: number;
}): string {
  return (
    `Program Size: Code=${sizes.codeBytes} RO-data=${sizes.roDataBytes}` +
    ` RW-data=${sizes.rwDataBytes} ZI-data=${sizes.ziDataBytes}`
  );
}

function validateCapacityUsage(
  usage: BuildCapacityUsage,
  target: { mtpBytes: number; sramBytes: number; sfrBytes: number },
  projectName: string
): CDiagnostic[] {
  const diagnostics: CDiagnostic[] = [];
  const dataBytes = usage.rwDataBytes + usage.ziDataBytes;

  if (usage.codeBytes > target.mtpBytes) {
    diagnostics.push({
      severity: 'error',
      code: 'BUILD_MTP_CAPACITY',
      message: `Program code uses ${usage.codeBytes} byte(s), exceeding target MTP capacity ${target.mtpBytes} byte(s).`,
      sourceName: projectName,
      line: 1
    });
  }

  if (dataBytes > target.sramBytes) {
    diagnostics.push({
      severity: 'error',
      code: 'BUILD_SRAM_CAPACITY',
      message: `Program data uses ${dataBytes} byte(s), exceeding target SRAM capacity ${target.sramBytes} byte(s).`,
      sourceName: projectName,
      line: 1
    });
  }

  if (usage.maxSfrAddress >= target.sfrBytes) {
    diagnostics.push({
      severity: 'error',
      code: 'BUILD_SFR_CAPACITY',
      message: `Program references SFR address ${formatAddress(usage.maxSfrAddress)}, exceeding target SFR capacity ${target.sfrBytes} byte(s).`,
      sourceName: projectName,
      line: 1
    });
  }

  return diagnostics;
}

function maxRegisterAddress(symbols: CCompilerSymbol[]): number {
  return symbols
    .filter((symbol) => symbol.kind === 'register')
    .reduce((maxAddress, symbol) => Math.max(maxAddress, symbol.address + symbol.size - 1), -1);
}

interface CIncludeExpansion {
  source: string;
  diagnostics: CDiagnostic[];
}

/**
 * The C frontend compiles one translation unit. Expand quoted headers so their
 * static helper implementations (for example delay_200ms) are callable from C.
 * Main-source include lines remain one blank line, preserving editor line numbers.
 */
function expandCIncludes(
  source: string,
  sourceName: string,
  resolveInclude: (includePath: string, fromSourceName: string) => { sourceName: string; source: string } | null
): CIncludeExpansion {
  const diagnostics: CDiagnostic[] = [];
  const includedSourceNames = new Set<string>([sourceName]);
  const headerSources: string[] = [];
  const includePattern = /^\s*#include\s+"([^"]+)"[^\r\n]*/gm;

  const removeAndCollectIncludes = (currentSource: string, currentSourceName: string): string => {
    let expanded = '';
    let offset = 0;
    let match: RegExpExecArray | null;

    while ((match = includePattern.exec(currentSource)) !== null) {
      expanded += currentSource.slice(offset, match.index);
      // Keep CR/LF characters only: all original source lines retain their positions.
      expanded += match[0].replace(/[^\r\n]/g, '');
      offset = match.index + match[0].length;

      const [, includePath] = match;
      const resolved = resolveInclude(includePath, currentSourceName);
      if (!resolved) {
        diagnostics.push({
          severity: 'error',
          code: 'C_INCLUDE_NOT_FOUND',
          message: `Include file ${includePath} was not found.`,
          sourceName: currentSourceName,
          line: lineAtOffset(currentSource, match.index)
        });
        continue;
      }

      if (includedSourceNames.has(resolved.sourceName)) continue;
      includedSourceNames.add(resolved.sourceName);
      headerSources.push(removeAndCollectIncludes(resolved.source, resolved.sourceName));
    }

    expanded += currentSource.slice(offset);
    return expanded;
  };

  const mainSource = removeAndCollectIncludes(source, sourceName);
  return {
    source: headerSources.length === 0 ? mainSource : `${mainSource}\n${headerSources.join('\n')}`,
    diagnostics
  };
}

function createCBuildSourceMap(
  asmSourceMap: AsmSourceMapEntry[],
  cSourceMap: CSourceMapEntry[],
  context: {
    diagnostics: Array<CDiagnostic | AsmDiagnostic>;
    source: string;
    symbols: CCompilerSymbol[];
  }
): BuildSourceMapEntry[] {
  const cEntryByAsmLine = new Map(cSourceMap.map((entry) => [entry.asmLine, entry]));
  const sourceLines = context.source.split(/\r?\n/);

  return asmSourceMap.map((asmEntry) => {
    const cEntry = cEntryByAsmLine.get(asmEntry.line);
    if (!cEntry) {
      const asmOnlyEntry = {
        address: asmEntry.address,
        sourceName: asmEntry.sourceName,
        line: asmEntry.line,
        text: asmEntry.text,
        machineBytes: [...asmEntry.machineBytes]
      };

      return {
        ...asmOnlyEntry,
        diagnosticRefs: createDiagnosticRefs(asmOnlyEntry, context.diagnostics),
        symbolRefs: []
      };
    }

    const mappedEntry = {
      address: asmEntry.address,
      sourceName: cEntry.sourceName,
      line: cEntry.sourceLine,
      text: cEntry.asmText,
      machineBytes: [...asmEntry.machineBytes],
      asmSourceName: asmEntry.sourceName,
      asmLine: asmEntry.line,
      asmText: asmEntry.text
    };

    return {
      ...mappedEntry,
      diagnosticRefs: createDiagnosticRefs(mappedEntry, context.diagnostics),
      symbolRefs: createCSourceSymbolRefs(cEntry, context.symbols, sourceLines)
    };
  });
}

function remapCSourceMapForOptimization(
  sourceMap: CSourceMapEntry[],
  optimization: GeneratedAsmOptimizationResult
): CSourceMapEntry[] {
  const optimizedLineByOriginalLine = new Map<number, number>();
  for (const [optimizedLine, originalLine] of optimization.sourceLineMap) {
    if (!optimizedLineByOriginalLine.has(originalLine)) {
      optimizedLineByOriginalLine.set(originalLine, optimizedLine);
    }
  }
  const optimizedLines = optimization.asm.split(/\r?\n/);

  return sourceMap.flatMap((entry) => {
    const asmLine = optimizedLineByOriginalLine.get(entry.asmLine);
    if (!asmLine) return [];
    return [{
      ...entry,
      asmLine,
      asmText: optimizedLines[asmLine - 1]?.trim() ?? entry.asmText
    }];
  });
}

function collectStrictCWarnings(source: string, sourceName: string): CDiagnostic[] {
  const diagnostics: CDiagnostic[] = [];
  const includeLines = new Map<string, number>();
  let inBlockComment = false;

  for (const [index, rawLine] of source.split(/\r?\n/).entries()) {
    const lineNumber = index + 1;
    let line = rawLine;
    if (inBlockComment) {
      const end = line.indexOf('*/');
      if (end < 0) continue;
      line = line.slice(end + 2);
      inBlockComment = false;
    }
    const blockStart = line.indexOf('/*');
    if (blockStart >= 0) {
      const end = line.indexOf('*/', blockStart + 2);
      if (end < 0) {
        line = line.slice(0, blockStart);
        inBlockComment = true;
      } else {
        line = `${line.slice(0, blockStart)}${line.slice(end + 2)}`;
      }
    }
    line = line.replace(/\/\/.*$/, '');

    const include = /^\s*#include\s+["<]([^">]+)[">]/.exec(line);
    if (include) {
      const priorLine = includeLines.get(include[1]);
      if (priorLine !== undefined) {
        diagnostics.push({
          severity: 'warning',
          code: 'C_DUPLICATE_INCLUDE',
          message: `Header '${include[1]}' was already included on line ${priorLine}.`,
          sourceName,
          line: lineNumber
        });
      } else {
        includeLines.set(include[1], lineNumber);
      }
    }

    const selfAssignment = /^\s*([A-Za-z_]\w*)\s*=\s*\1\s*;\s*$/.exec(line);
    if (selfAssignment) {
      diagnostics.push({
        severity: 'warning',
        code: 'C_SELF_ASSIGNMENT',
        message: `Self-assignment '${selfAssignment[1]} = ${selfAssignment[1]}' has no effect.`,
        sourceName,
        line: lineNumber
      });
    }

    if (/^\s*while\s*\(\s*1\s*\)\s*\{\s*\}\s*$/.test(line)) {
      diagnostics.push({
        severity: 'warning',
        code: 'C_EMPTY_INFINITE_LOOP',
        message: 'Empty while(1) loop has no observable work.',
        sourceName,
        line: lineNumber
      });
    }
  }

  return diagnostics;
}

function createAsmBuildSourceMap(
  asmSourceMap: AsmSourceMapEntry[],
  diagnostics: AsmDiagnostic[],
  symbols: Record<string, AsmSymbol>
): BuildSourceMapEntry[] {
  const symbolDefinitions = createAsmSymbolDefinitions(symbols);

  return asmSourceMap.map((entry) => ({
    ...entry,
    machineBytes: [...entry.machineBytes],
    diagnosticRefs: createDiagnosticRefs(entry, diagnostics),
    symbolRefs: createAsmSourceSymbolRefs(entry, symbolDefinitions)
  }));
}

function createDiagnosticRefs(
  entry: Pick<BuildSourceMapEntry, 'sourceName' | 'line' | 'asmSourceName' | 'asmLine'>,
  diagnostics: Array<CDiagnostic | AsmDiagnostic>
): BuildDiagnosticRef[] {
  const refs = diagnostics.filter((diagnostic) => {
    if (diagnostic.sourceName === entry.sourceName && diagnostic.line === entry.line) return true;
    return Boolean(entry.asmSourceName && diagnostic.sourceName === entry.asmSourceName && diagnostic.line === entry.asmLine);
  });

  return [...new Map(refs.map((diagnostic) => {
    const column = 'column' in diagnostic ? diagnostic.column : undefined;
    return [
      `${diagnostic.sourceName}:${diagnostic.line}:${column ?? ''}:${diagnostic.code}:${diagnostic.message}`,
      {
        severity: diagnostic.severity,
        code: diagnostic.code,
        message: diagnostic.message,
        sourceName: diagnostic.sourceName,
        line: diagnostic.line,
        ...(column !== undefined ? { column } : {})
      }
    ] as const;
  })).values()];
}

function createAsmSymbolDefinitions(
  symbols: Record<string, AsmSymbol>
): Map<string, BuildSymbolRef> {
  const definitions = new Map<string, BuildSymbolRef>();

  for (const [name, symbol] of Object.entries(symbols)) {
    definitions.set(name, {
      name,
      kind: symbol.kind,
      sourceName: symbol.sourceName,
      line: symbol.line
    });
  }

  return definitions;
}

function createAsmSourceSymbolRefs(
  entry: AsmSourceMapEntry,
  definitions: Map<string, BuildSymbolRef>
): BuildSymbolRef[] {
  return [...definitions.values()]
    .filter((definition) => definition.line !== entry.line)
    .filter((definition) => new RegExp(`\\b${escapeRegExp(definition.name)}\\b`).test(entry.text));
}

function createCSourceSymbolRefs(
  entry: CSourceMapEntry,
  symbols: CCompilerSymbol[],
  sourceLines: string[]
): BuildSymbolRef[] {
  const sourceLine = sourceLines[entry.sourceLine - 1] ?? '';

  return symbols
    .filter((symbol) => {
      const sourceName = symbol.name.includes('.')
        ? symbol.name.slice(symbol.name.lastIndexOf('.') + 1)
        : symbol.name;
      return new RegExp(`\\b${escapeRegExp(symbol.name)}\\b`).test(sourceLine)
        || new RegExp(`\\b${escapeRegExp(sourceName)}\\b`).test(sourceLine);
    })
    .map((symbol) => ({
      name: symbol.name,
      kind: mapCSourceSymbolKind(symbol.kind),
      sourceName: entry.sourceName,
      line: entry.sourceLine,
      address: symbol.address,
      size: symbol.size,
      typeName: symbol.typeName
    }));
}

function mapCSourceSymbolKind(kind: CCompilerSymbol['kind']): BuildSymbolRef['kind'] {
  if (kind === 'register') return 'register';
  return 'variable';
}

function createMapFile(
  compiled: CCompileResult,
  assembled: ReturnType<typeof assembleAsm>,
  capacityDiagnostics: CDiagnostic[]
): string {
  const variables = compiled.symbols.filter((symbol) => symbol.kind !== 'register');
  const registers = compiled.symbols.filter((symbol) => symbol.kind === 'register');
  const labels = Object.entries(assembled.symbols).filter(([, symbol]) => symbol.kind === 'label');
  const codeStart = assembled.words.length > 0 ? Math.min(...assembled.words.map((word) => word.address)) : null;
  const codeEnd = assembled.words.length > 0 ? Math.max(...assembled.words.map((word) => word.address)) : null;
  const dataStart = variables.length > 0 ? Math.min(...variables.map((symbol) => symbol.address)) : null;
  const dataEnd = variables.length > 0
    ? Math.max(...variables.map((symbol) => symbol.address + symbol.size - 1))
    : null;
  const lines = [
    '# HK64S8x MAP',
    '[Variables]',
    ...variables.map((symbol) => {
      return `${symbol.name} ${symbol.kind} ${symbol.typeName} ${formatAddress(symbol.address)} size=${symbol.size} rw=${symbol.initializedBytes} zi=${symbol.zeroInitializedBytes}`;
    }),
    '[Registers]',
    ...registers.map((symbol) => `${symbol.name} ${symbol.typeName} ${formatAddress(symbol.address)} size=${symbol.size}`),
    '[Labels]',
    ...labels.map(([name, symbol]) => `${name} ${symbol.kind.toUpperCase()} ${formatAddress(symbol.value)}`),
    '[Code Range]',
    codeStart === null || codeEnd === null
      ? 'none'
      : `${formatAddress(codeStart)}..${formatAddress(codeEnd)} bytes=${assembled.binary.byteLength}`,
    '[Data Range]',
    dataStart === null || dataEnd === null
      ? 'none'
      : `${formatAddress(dataStart)}..${formatAddress(dataEnd)} bytes=${dataEnd - dataStart + 1}`,
    '[Overflow Notes]',
    ...(capacityDiagnostics.length === 0
      ? ['none']
      : capacityDiagnostics.map((diagnostic) => `${diagnostic.code}: ${diagnostic.message}`))
  ];
  return `${lines.join('\n')}\n`;
}

function createListFile(sourceName: string, listing: string, sourceMap: BuildSourceMapEntry[] = []): string {
  if (sourceMap.length === 0) {
    return [`Generated from ${sourceName}`, '', listing].join('\n');
  }

  const rows = sourceMap.map((entry) => {
    const address = formatAddress(entry.address);
    const bytes = entry.machineBytes.map((byte) => byte.toString(16).toUpperCase().padStart(2, '0')).join(' ');
    const sourceLine = `${entry.sourceName}:${entry.line}`;
    const asmLine = entry.asmLine === undefined ? '-' : String(entry.asmLine);
    return `${sourceLine.padEnd(28)} asm=${asmLine.padStart(4)} addr=${address} bytes=${bytes.padEnd(5)} ${entry.text}`;
  });

  return [`Generated from ${sourceName}`, 'Source Line                 ASM    Address Bytes Text', ...rows, ''].join('\n');
}

function createSymbolFile(compiled: CCompileResult): string {
  return `${compiled.symbols
    .map((symbol) => `${symbol.name}=${formatAddress(symbol.address)}`)
    .join('\n')}\n`;
}

function createIncludeResolver(
  projectRoot: string,
  includePaths: string[] = [],
  sdkHeaderInclude?: SdkHeaderInclude
): (includePath: string, fromSourceName: string) => { sourceName: string; source: string } | null {
  return (includePath, fromSourceName) => {
    const normalizedIncludeName = normalize(includePath).replace(/\\/g, '/').split('/').at(-1)?.toLowerCase() ?? '';
    if (normalizedIncludeName === 'hk64s8x.h' && sdkHeaderInclude?.sharedHeader) {
      return {
        sourceName: sdkHeaderInclude.sharedHeader.sourceName,
        source: sdkHeaderInclude.sharedHeader.source
      };
    }

    const sourceDir = dirname(fromSourceName);
    const candidatePaths: Array<{ sourceName: string; absolutePath: string }> = [
      {
        sourceName: normalize(join(sourceDir === '.' ? '' : sourceDir, includePath)).replace(/\\/g, '/'),
        absolutePath: join(projectRoot, sourceDir === '.' ? '' : sourceDir, includePath)
      },
      ...includePaths.map((basePath) => {
        const absoluteBasePath = isAbsolute(basePath);
        const absolutePath = absoluteBasePath
          ? join(basePath, includePath)
          : join(projectRoot, basePath, includePath);
        return {
          sourceName: normalize(absoluteBasePath ? absolutePath : join(basePath, includePath)).replace(/\\/g, '/'),
          absolutePath
        };
      })
    ];

    for (const candidate of candidatePaths) {
      try {
        return {
          sourceName: candidate.sourceName,
          source: stripUtf8Bom(readFileSync(candidate.absolutePath, 'utf8'))
        };
      } catch {
        // Try the next include search path.
      }
    }

    for (const rootPath of sdkHeaderInclude?.roots ?? []) {
      const resolved = tryReadSdkRootFile(rootPath, includePath);
      if (resolved) return resolved;
    }

    const virtualHeader = sdkHeaderInclude?.virtualHeaders.find(
      (header) => header.includeName.toLowerCase() === normalizedIncludeName
    );
    if (virtualHeader) {
      return {
        sourceName: virtualHeader.sourceName,
        source: virtualHeader.source
      };
    }

    return null;
  };
}

function formatAddress(value: number): string {
  return `0x${value.toString(16).toUpperCase().padStart(4, '0')}`;
}

function lineAtOffset(source: string, offset: number): number {
  return source.slice(0, offset).split(/\r\n|\r|\n/).length;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function normalizeOnlySourcePaths(paths: string[] | undefined): Set<string> | null {
  if (!paths || paths.length === 0) return null;
  return new Set(paths.map((path) => path.replace(/\\/g, '/').replace(/^\.\//, '')));
}

function isSelectedSource(filePath: string, onlySourcePaths: Set<string> | null): boolean {
  if (!onlySourcePaths) return true;
  const normalized = filePath.replace(/\\/g, '/').replace(/^\.\//, '');
  return onlySourcePaths.has(normalized);
}
