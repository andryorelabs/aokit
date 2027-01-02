/* oxlint-disable typescript/no-unsafe-argument, typescript/no-unsafe-assignment, typescript/no-unsafe-call, typescript/no-unsafe-member-access, typescript/no-unsafe-return -- plain JS that handles the untyped rules and nodes of any plugin */

/**
 * Lets typescript-eslint style rules read types when Oxlint runs them as a JS plugin.
 *
 * Oxlint parses files itself and offers no parser services. This file compiles the Project that
 * owns the linted file with TypeScript and offers that program through the services that
 * `@typescript-eslint/utils` documents, pairing syntax nodes by their position in the source.
 */
import path from "node:path";

import ts from "typescript";

/** Diagnostics that mean a tsconfig, or one that it extends, could not be read. */
const unreadableFileCodes = new Set([5012, 5014, 5083, 6053]);

/** TypeScript gives every syntax error a code below this one. */
const firstNonSyntaxCode = 2000;

/** ESTree wrappers that can share their position with the node they wrap. */
const wrapperKinds = new Map([
  ["ExpressionStatement", [ts.SyntaxKind.ExpressionStatement]],
  ["TSLiteralType", [ts.SyntaxKind.LiteralType]],
  ["TSTypeReference", [ts.SyntaxKind.TypeReference]],
  ["VariableDeclarator", [ts.SyntaxKind.VariableDeclaration]],
  ["VariableDeclaration", [ts.SyntaxKind.VariableStatement, ts.SyntaxKind.VariableDeclarationList]],
]);

/** ESTree nodes that TypeScript folds into the declaration around them. */
const foldedTypes = new Set([
  "ClassBody",
  "FunctionExpression",
  "TSEmptyBodyFunctionExpression",
  "TSEnumBody",
  "TSInterfaceBody",
  "TSTypeParameterInstantiation",
]);

/** ESTree nodes whose range also covers a type annotation, unlike the TypeScript name. */
const bindingTypes = new Set([
  "ArrayPattern",
  "Identifier",
  "JSXIdentifier",
  "ObjectPattern",
  "PrivateIdentifier",
]);

/** The compiled Project of each tsconfig path. */
const projects = new Map();

/** The last linted file with its services, which all the rules that run on it share. */
let current;

function isName(node) {
  return ts.isIdentifier(node) || ts.isPrivateIdentifier(node);
}

function isBindingTarget(node) {
  return isName(node) || ts.isObjectBindingPattern(node) || ts.isArrayBindingPattern(node);
}

/** Where a declaration starts for ESTree, which keeps `export` and `default` outside of it. */
function startAfterExport(node, sourceFile) {
  const modifiers = ts.canHaveModifiers(node) ? (ts.getModifiers(node) ?? []) : [];
  const last = modifiers.findLast(
    ({ kind }) => kind === ts.SyntaxKind.ExportKeyword || kind === ts.SyntaxKind.DefaultKeyword,
  );
  return last && ts.skipTrivia(sourceFile.text, last.end);
}

/** Finds the TypeScript node for an ESTree node, and the reverse, in one source file. */
class NodePairs {
  #sourceFile;
  #sourceCode;
  #bySpan = new Map();
  #bindingsByStart = new Map();
  #estreeNodes;

  constructor(sourceFile, sourceCode) {
    this.#sourceFile = sourceFile;
    this.#sourceCode = sourceCode;
    this.#index(sourceFile);
  }

  #index(parent) {
    ts.forEachChild(parent, (node) => {
      const start = ts.isJsxText(node) ? node.pos : node.getStart(this.#sourceFile);
      this.#addSpan(start, node);
      const exportedStart = startAfterExport(node, this.#sourceFile);
      if (exportedStart !== undefined) this.#addSpan(exportedStart, node);
      if (isBindingTarget(node)) this.#bindingsByStart.set(start, node);
      this.#index(node);
    });
  }

  #addSpan(start, node) {
    const span = `${start}:${node.end}`;
    const nodes = this.#bySpan.get(span);
    if (nodes) nodes.push(node);
    else this.#bySpan.set(span, [node]);
  }

  toTypeScript(node) {
    if (!node) return undefined;
    if (node.type === "Program") return this.#sourceFile;
    const [start, end] = node.range;
    const sameSpan = this.#bySpan.get(`${start}:${end}`) ?? [];
    const kinds = wrapperKinds.get(node.type);
    if (kinds) return sameSpan.find(({ kind }) => kinds.includes(kind));
    const binding = bindingTypes.has(node.type) ? this.#bindingsByStart.get(start) : undefined;
    const match = binding ?? sameSpan.findLast((candidate) => !isName(candidate));
    return match ?? (foldedTypes.has(node.type) ? this.toTypeScript(node.parent) : undefined);
  }

  toEstree(node) {
    this.#estreeNodes ??= this.#collectEstreeNodes();
    return this.#estreeNodes.get(node);
  }

  /**
   * Visits parents first, so a node that several ESTree nodes stand for yields the outermost one,
   * except that an exported declaration yields the declaration and not its export.
   */
  #collectEstreeNodes() {
    const { ast, visitorKeys } = this.#sourceCode;
    const found = new Map();
    const pending = [ast];
    while (pending.length > 0) {
      const node = pending.pop();
      const match = this.toTypeScript(node);
      const isExportedDeclaration = node.declaration && match && !ts.isExportAssignment(match);
      if (match && !found.has(match) && !isExportedDeclaration) found.set(match, node);
      const children = (visitorKeys[node.type] ?? []).flatMap((key) => node[key] ?? []);
      pending.push(...children.filter((child) => child !== null));
    }
    return found;
  }
}

function describe(diagnostic) {
  return ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n");
}

function parseTsconfig(configPath) {
  const { config, error } = ts.readConfigFile(configPath, (file) => ts.sys.readFile(file));
  const parsed = ts.parseJsonConfigFileContent(
    config ?? {},
    ts.sys,
    path.dirname(configPath),
    undefined,
    configPath,
  );
  const failure =
    error ??
    parsed.errors.find(({ code }) => code < firstNonSyntaxCode || unreadableFileCodes.has(code));
  if (failure) throw new Error(`cannot read ${configPath}: ${describe(failure)}`);
  return parsed;
}

/** One tsconfig and its program, which is rebuilt when a linted text differs from the one read. */
class Project {
  #texts = new Map();
  #parsed;
  #host;
  #program;

  constructor(configPath) {
    this.#parsed = parseTsconfig(configPath);
    this.#host = ts.createCompilerHost(this.#parsed.options, true);
    const readFromDisk = this.#host.getSourceFile.bind(this.#host);
    this.#host.getSourceFile = (fileName, options, ...rest) => {
      const text = this.#texts.get(path.resolve(fileName));
      return text === undefined
        ? readFromDisk(fileName, options, ...rest)
        : ts.createSourceFile(fileName, text, options, true);
    };
    this.#compile();
  }

  #compile() {
    this.#program = ts.createProgram({
      rootNames: this.#parsed.fileNames,
      options: this.#parsed.options,
      host: this.#host,
      oldProgram: this.#program,
    });
  }

  /** The program that holds `text` for `filename`, or nothing when it does not cover the file. */
  programFor(filename, text) {
    const sourceFile = this.#program.getSourceFile(filename);
    if (!sourceFile) return undefined;
    if (sourceFile.text !== text) {
      this.#texts.set(path.resolve(filename), text);
      this.#compile();
    }
    return this.#program;
  }
}

function projectFor(filename) {
  const configPath = ts.findConfigFile(path.dirname(filename), (file) => ts.sys.fileExists(file));
  if (!configPath) return undefined;
  const project = projects.get(configPath) ?? new Project(configPath);
  projects.set(configPath, project);
  return project;
}

function createServices(program, pairs) {
  const checker = program.getTypeChecker();
  const options = program.getCompilerOptions();
  const toTypeScript = (node) => pairs.toTypeScript(node);
  const toEstree = (node) => pairs.toEstree(node);
  return {
    program,
    emitDecoratorMetadata: options.emitDecoratorMetadata ?? false,
    experimentalDecorators: options.experimentalDecorators ?? false,
    isolatedDeclarations: options.isolatedDeclarations ?? false,
    esTreeNodeToTSNodeMap: {
      get: toTypeScript,
      has: (node) => toTypeScript(node) !== undefined,
    },
    tsNodeToESTreeNodeMap: { get: toEstree, has: (node) => toEstree(node) !== undefined },
    getContextualType: (node) => checker.getContextualType(toTypeScript(node)),
    getResolvedSignature: (node) => checker.getResolvedSignature(toTypeScript(node)),
    getSymbolAtLocation: (node) => checker.getSymbolAtLocation(toTypeScript(node)),
    getTypeAtLocation: (node) => checker.getTypeAtLocation(toTypeScript(node)),
    getTypeFromTypeNode: (node) => checker.getTypeFromTypeNode(toTypeScript(node)),
    getTypeOfSymbolAtLocation: (symbol, node) =>
      checker.getTypeOfSymbolAtLocation(symbol, toTypeScript(node)),
  };
}

/** The file's source code with parser services, or nothing when no tsconfig covers the file. */
function addServices(filename, sourceCode) {
  const program = projectFor(filename)?.programFor(filename, sourceCode.text);
  if (!program) return undefined;
  const pairs = new NodePairs(program.getSourceFile(filename), sourceCode);
  const services = createServices(program, pairs);
  return Object.create(sourceCode, { parserServices: { enumerable: true, value: services } });
}

function typedSourceCode({ filename, sourceCode }) {
  const { ast } = sourceCode;
  if (current?.ast !== ast) current = { ast, typed: addServices(filename, sourceCode) };
  return current.typed;
}

function withTypes(rule) {
  return {
    ...rule,
    create(context) {
      const sourceCode = typedSourceCode(context);
      if (sourceCode) {
        return rule.create(
          Object.create(context, {
            sourceCode: { configurable: true, enumerable: true, value: sourceCode },
          }),
        );
      }
      return rule.meta?.docs?.requiresTypeChecking ? {} : rule.create(context);
    },
  };
}

/**
 * Wraps every rule of a plugin so that it can read types.
 *
 * In a file that the nearest `tsconfig.json` does not cover, a rule that declares
 * `meta.docs.requiresTypeChecking` does not run, and the other rules run without types.
 */
export function withTypeInformation(plugin) {
  const rules = Object.entries(plugin.rules).map(([name, rule]) => [name, withTypes(rule)]);
  return { ...plugin, rules: Object.fromEntries(rules) };
}
