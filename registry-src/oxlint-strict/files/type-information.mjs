/**
 * Gives Oxlint jsPlugin rules the TypeScript type information that typescript-eslint provides under
 * ESLint. Each file is typed by the program of its nearest `tsconfig.json`; a file that no program
 * covers is linted without types.
 */
import ts from "typescript";

/**
 * @typedef {{ type: string, range: [number, number] }} EsNode
 * @typedef {{ physicalFilename: string, sourceCode: { text: string } }} RuleContext
 * @typedef {{ create(context: unknown): unknown }} Rule
 * @typedef {{ program: ts.Program, options: ts.CompilerOptions }} Project
 * @typedef {{ file?: string, text?: string, services?: object }} Cache
 */

/**
 * ESTree node types that map onto the outermost of several TypeScript nodes sharing one source
 * range (a statement around its expression, a declarator around its name). Every other type maps
 * onto the innermost one.
 */
const outermostTypes =
  /(?:Statement|Declaration|Declarator)$|^(?:Property|MethodDefinition|PropertyDefinition|AccessorProperty|TSPropertySignature|TSMethodSignature|ExportSpecifier|ImportSpecifier|SwitchCase|CatchClause)$/;

/**
 * One project per tsconfig, shared by every rule and file.
 *
 * @type {Map<string, Project>}
 */
const projects = new Map();

/**
 * The services last built, since every wrapped rule asks once per file.
 *
 * @type {Cache}
 */
const current = {};

/**
 * Builds the program of a tsconfig. Diagnostics of its options are ignored, as typescript-eslint
 * does; a tsconfig that cannot be read throws.
 *
 * @param {string} tsconfig
 * @returns {Project} The program and its compiler options.
 */
function createProject(tsconfig) {
  const read = ts.readConfigFile(tsconfig, (file) => ts.sys.readFile(file));
  if (read.error !== undefined) {
    const reason = ts.flattenDiagnosticMessageText(read.error.messageText, "\n");
    throw new Error(`type-information: cannot read ${tsconfig}: ${reason}`);
  }
  const parsed = ts.parseJsonConfigFileContent(
    read.config,
    ts.sys,
    tsconfig.slice(0, tsconfig.lastIndexOf("/")),
    undefined,
    tsconfig,
  );
  const program = ts.createProgram({
    rootNames: parsed.fileNames,
    options: { ...parsed.options, noEmit: true },
    projectReferences: parsed.projectReferences,
  });
  return { program, options: parsed.options };
}

/**
 * @param {string} file
 * @returns {Project | undefined} The cached or newly built project.
 */
function projectFor(file) {
  const tsconfig = ts.findConfigFile(file, (candidate) => ts.sys.fileExists(candidate));
  if (tsconfig === undefined) {
    return undefined;
  }
  const known = projects.get(tsconfig);
  if (known !== undefined) {
    return known;
  }
  const project = createProject(tsconfig);
  projects.set(tsconfig, project);
  return project;
}

/**
 * @param {number} start
 * @param {number} end
 */
function rangeKey(start, end) {
  return `${String(start)}:${String(end)}`;
}

/**
 * @param {ts.SourceFile} sourceFile
 */
function indexSourceFile(sourceFile) {
  /** @type {Map<string, ts.Node[]>} */
  const index = new Map();
  const visit = (/** @type {ts.Node} */ node) => {
    const key = rangeKey(node.getStart(sourceFile), node.end);
    const bucket = index.get(key);
    if (bucket === undefined) {
      index.set(key, [node]);
    } else {
      bucket.push(node);
    }
    ts.forEachChild(node, visit);
  };
  ts.forEachChild(sourceFile, visit);
  return index;
}

/**
 * @param {ts.SourceFile} sourceFile
 * @param {number} start
 * @param {number} end
 */
function smallestContaining(sourceFile, start, end) {
  /** @type {ts.Node} */
  let node = sourceFile;
  for (;;) {
    const next = ts.forEachChild(node, (child) =>
      child.getStart(sourceFile) <= start && child.end >= end ? child : undefined,
    );
    if (next === undefined) {
      return node;
    }
    node = next;
  }
}

/**
 * The parser services of one file: ESTree-to-TypeScript node maps resolved by exact source range
 * (falling back to the smallest containing node) and the checker shortcuts.
 *
 * @param {Project} project
 * @param {ts.SourceFile} sourceFile
 */
function createServices(project, sourceFile) {
  /** @type {Map<string, ts.Node[]> | undefined} */
  let index;
  /** @type {WeakMap<EsNode, ts.Node>} */
  const forward = new WeakMap();
  /** @type {WeakMap<ts.Node, EsNode>} */
  const reverse = new WeakMap();
  const findTsNode = (/** @type {EsNode} */ node) => {
    const [start, end] = node.range;
    index ??= indexSourceFile(sourceFile);
    const bucket = index.get(rangeKey(start, end));
    if (bucket === undefined) {
      return smallestContaining(sourceFile, start, end);
    }
    const match = outermostTypes.test(node.type) ? bucket[0] : bucket.at(-1);
    return match ?? sourceFile;
  };
  const toTsNode = (/** @type {EsNode} */ node) => {
    if (node.type === "Program") {
      return sourceFile;
    }
    const cached = forward.get(node);
    if (cached !== undefined) {
      return cached;
    }
    const tsNode = findTsNode(node);
    forward.set(node, tsNode);
    if (!reverse.has(tsNode)) {
      reverse.set(tsNode, node);
    }
    return tsNode;
  };
  const checker = () => project.program.getTypeChecker();
  return {
    program: project.program,
    esTreeNodeToTSNodeMap: {
      get: toTsNode,
      has: (/** @type {Partial<EsNode> | undefined} */ node) => node?.range !== undefined,
    },
    tsNodeToESTreeNodeMap: {
      get: (/** @type {ts.Node} */ tsNode) => reverse.get(tsNode),
      has: (/** @type {ts.Node} */ tsNode) => reverse.has(tsNode),
    },
    getTypeAtLocation: (/** @type {EsNode} */ node) => checker().getTypeAtLocation(toTsNode(node)),
    getSymbolAtLocation: (/** @type {EsNode} */ node) =>
      checker().getSymbolAtLocation(toTsNode(node)),
    emitDecoratorMetadata: project.options.emitDecoratorMetadata,
    experimentalDecorators: project.options.experimentalDecorators,
    isolatedDeclarations: project.options.isolatedDeclarations,
  };
}

/**
 * The parser services of the file being linted, or `undefined` when no program covers it or the
 * program's copy differs from the text Oxlint lints.
 *
 * @param {RuleContext} context
 */
function servicesFor(context) {
  const file = context.physicalFilename;
  const { text } = context.sourceCode;
  if (file === current.file && text === current.text) {
    return current.services;
  }
  const project = projectFor(file);
  const sourceFile = project?.program.getSourceFile(file);
  current.file = file;
  current.text = text;
  current.services = sourceFile?.text === text ? createServices(project, sourceFile) : undefined;
  return current.services;
}

/**
 * Oxlint freezes its context, so the services are added through prototypes. The properties stay
 * configurable so that a rule may wrap the context in its own Proxy.
 *
 * @param {RuleContext} context
 * @returns {unknown} The context, typed when a program covers the file.
 */
function contextWithTypes(context) {
  const services = servicesFor(context);
  if (services === undefined) {
    return context;
  }
  /** @type {unknown} */
  const sourceCode = Object.create(context.sourceCode, {
    parserServices: { value: services, writable: true, configurable: true },
  });
  return Object.create(context, {
    sourceCode: { value: sourceCode, writable: true, configurable: true },
  });
}

/**
 * Returns `plugin` with every rule's `create` given a context whose `sourceCode.parserServices`
 * carries TypeScript type information.
 *
 * @param {{ rules?: Record<string, Rule> }} plugin
 */
export function withTypeInformation(plugin) {
  /** @type {[string, Rule][]} */
  const rules = Object.entries(plugin.rules ?? {}).map(([name, rule]) => [
    name,
    {
      ...rule,
      create: (/** @type {RuleContext} */ context) => rule.create(contextWithTypes(context)),
    },
  ]);
  return { ...plugin, rules: Object.fromEntries(rules) };
}
