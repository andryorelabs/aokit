import type { ModuleManifest } from "@aokit/module";

import { AokitError } from "../cli/envelope.ts";
import type { AnswerValue } from "../engine/interpolate.ts";

/** Answers keyed by Module name, then answer key. */
export type AnswerMap = Record<string, Record<string, AnswerValue>>;

interface RawAnswer {
  readonly module: string;
  readonly key: string;
  readonly raw: string;
}

type DeclaredAnswer = NonNullable<ModuleManifest["answers"]>[string];

const answerFix =
  "pass answers as `--answer <module.key=value>`, for example `--answer next.appRouter=true`";

function parseRawAnswer(flag: string): RawAnswer {
  const equals = flag.indexOf("=");
  const left = equals === -1 ? "" : flag.slice(0, equals);
  const dot = left.indexOf(".");
  const module = dot === -1 ? "" : left.slice(0, dot);
  const key = dot === -1 ? "" : left.slice(dot + 1);
  if (module === "" || key === "") {
    throw new AokitError(
      "INVALID_INPUT",
      `malformed --answer \`${flag}\`: expected <module.key=value>`,
      answerFix,
    );
  }
  return { module, key, raw: flag.slice(equals + 1) };
}

function coerce(entry: RawAnswer, declared: DeclaredAnswer): AnswerValue {
  const label = `${entry.module}.${entry.key}`;
  if (declared.type === "boolean") {
    if (entry.raw !== "true" && entry.raw !== "false") {
      throw new AokitError(
        "INVALID_INPUT",
        `--answer ${label} must be true or false, got \`${entry.raw}\``,
        `use \`--answer ${label}=true\` or \`--answer ${label}=false\``,
      );
    }
    return entry.raw === "true";
  }
  if (declared.type === "number") {
    const parsed = Number(entry.raw);
    if (entry.raw.trim() === "" || !Number.isFinite(parsed)) {
      throw new AokitError(
        "INVALID_INPUT",
        `--answer ${label} must be a number, got \`${entry.raw}\``,
        `use \`--answer ${label}=<number>\``,
      );
    }
    return parsed;
  }
  const choices = declared.choices ?? [];
  if (declared.type === "select" && !choices.includes(entry.raw)) {
    throw new AokitError(
      "INVALID_INPUT",
      `--answer ${label} must be one of ${choices.join(", ")}, got \`${entry.raw}\``,
      `use \`--answer ${label}=<${choices.join("|")}>\``,
    );
  }
  return entry.raw;
}

/** Declared answers merged over their defaults; answers with neither value nor default are omitted. */
export function effectiveAnswers(
  manifest: ModuleManifest,
  given: Readonly<Record<string, AnswerValue>>,
): Record<string, AnswerValue> {
  const merged: Record<string, AnswerValue> = {};
  for (const [name, answer] of Object.entries(manifest.answers ?? {})) {
    const value = given[name] ?? answer.default;
    if (value !== undefined) {
      merged[name] = value;
    }
  }
  return merged;
}

/** One Module's declaration of a shared Answer. */
interface Declarer {
  readonly module: string;
  readonly declared: DeclaredAnswer;
}

/** Every Answer key with the Modules that declare it, in Module order. */
function declarersByKey(modules: readonly ModuleManifest[]): Map<string, Declarer[]> {
  const byKey = new Map<string, Declarer[]>();
  for (const manifest of modules) {
    for (const [key, declared] of Object.entries(manifest.answers ?? {})) {
      const declarers = byKey.get(key) ?? [];
      declarers.push({ module: manifest.name, declared });
      byKey.set(key, declarers);
    }
  }
  return byKey;
}

function declarationOf(declared: DeclaredAnswer): string {
  return JSON.stringify([declared.type, (declared.choices ?? []).toSorted()]);
}

function assertSameDeclaration(key: string, declarers: readonly Declarer[]): void {
  const [first, ...others] = declarers;
  const other = others.find(
    ({ declared }) =>
      first !== undefined && declarationOf(declared) !== declarationOf(first.declared),
  );
  if (first !== undefined && other !== undefined) {
    throw new AokitError(
      "INVALID_INPUT",
      `Modules \`${first.module}\` and \`${other.module}\` declare the shared Answer \`${key}\` with a different type or choices`,
      `select only one of \`${first.module}\` and \`${other.module}\``,
    );
  }
}

/** The one value the declarers of a shared Answer were given; fails when two of them differ. */
function sharedValue(
  key: string,
  declarers: readonly Declarer[],
  given: AnswerMap,
): AnswerValue | undefined {
  const explicit = declarers.flatMap(({ module }) => {
    const value = given[module]?.[key];
    return value === undefined ? [] : [{ module, value }];
  });
  const [first, ...others] = explicit;
  const other = others.find(({ value }) => value !== first?.value);
  if (first !== undefined && other !== undefined) {
    throw new AokitError(
      "INVALID_INPUT",
      `the shared Answer \`${key}\` has different values: \`${first.module}.${key}=${String(first.value)}\` and \`${other.module}.${key}=${String(other.value)}\``,
      `use one value of \`${key}\` for every Module; a Module already in the Project keeps its locked value`,
    );
  }
  return first?.value;
}

/** The default of a shared Answer; fails when its declarers disagree and no value was given. */
function sharedDefault(key: string, declarers: readonly Declarer[]): AnswerValue | undefined {
  const defaults = new Set(declarers.flatMap(({ declared }) => declared.default ?? []));
  if (defaults.size > 1) {
    const names = declarers.map(({ module }) => `\`${module}\``).join(", ");
    throw new AokitError(
      "INVALID_INPUT",
      `Modules ${names} declare different defaults for the shared Answer \`${key}\``,
      `pass \`--answer ${declarers[0]?.module}.${key}=<value>\`, which applies to all of them`,
    );
  }
  return [...defaults][0];
}

/**
 * Validates every `--answer` against the resolved Modules, coerces it to its declared type and
 * gives it to every Module that declares the same key.
 */
export function parseAnswers(
  flags: readonly string[],
  modules: readonly ModuleManifest[],
): AnswerMap {
  const byName = new Map(modules.map((manifest) => [manifest.name, manifest]));
  const answers: AnswerMap = {};
  for (const flag of flags) {
    const entry = parseRawAnswer(flag);
    const manifest = byName.get(entry.module);
    if (manifest === undefined) {
      throw new AokitError(
        "INVALID_INPUT",
        `--answer \`${flag}\` names Module \`${entry.module}\`, which is not selected`,
        `add \`${entry.module}\` to --modules, or drop the answer`,
      );
    }
    const declared = manifest.answers?.[entry.key];
    if (declared === undefined) {
      const known = Object.keys(manifest.answers ?? {}).join(", ") || "none";
      throw new AokitError(
        "INVALID_INPUT",
        `Module \`${entry.module}\` has no answer \`${entry.key}\` (declared: ${known})`,
        `choose one of the declared answers of \`${entry.module}\``,
      );
    }
    (answers[entry.module] ??= {})[entry.key] = coerce(entry, declared);
  }
  for (const [key, declarers] of declarersByKey(modules)) {
    const value = sharedValue(key, declarers, answers);
    if (value === undefined) continue;
    assertSameDeclaration(key, declarers);
    for (const { module } of declarers) {
      (answers[module] ??= {})[key] = value;
    }
  }
  return answers;
}

/** The Modules a Project already has, with the answers its Lockfile records. */
export interface LockedAnswers {
  readonly modules: readonly ModuleManifest[];
  readonly answers: AnswerMap;
}

/**
 * The answers of `modules`: the given value, else the one another Module or `locked` holds for the
 * same key, else the default. Fails with `INVALID_INPUT` when Modules disagree on a shared Answer,
 * and with `MISSING_VALUE`, naming the flag, for an answer with neither value nor default.
 */
export function completeAnswers(
  given: AnswerMap,
  modules: readonly ModuleManifest[],
  locked: LockedAnswers = { modules: [], answers: {} },
): AnswerMap {
  const lockedByKey = declarersByKey(locked.modules);
  const known: AnswerMap = { ...locked.answers, ...given };
  const shared = new Map<string, AnswerValue | undefined>();
  for (const [key, declarers] of declarersByKey(modules)) {
    const all = [...(lockedByKey.get(key) ?? []), ...declarers];
    assertSameDeclaration(key, all);
    shared.set(key, sharedValue(key, all, known) ?? sharedDefault(key, all));
  }
  const complete: AnswerMap = {};
  for (const manifest of modules) {
    for (const [key, declared] of Object.entries(manifest.answers ?? {})) {
      const value = shared.get(key);
      if (value === undefined) {
        throw new AokitError(
          "MISSING_VALUE",
          `missing value for \`--answer ${manifest.name}.${key}=<value>\`${declared.message === undefined ? "" : ` (${declared.message})`}`,
          `pass \`--answer ${manifest.name}.${key}=<value>\``,
        );
      }
      (complete[manifest.name] ??= {})[key] = value;
    }
  }
  return complete;
}
