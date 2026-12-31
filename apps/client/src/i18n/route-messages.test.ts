import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import type { AbstractIntlMessages } from "next-intl";
import { mergeMessages, pickMessages } from "./messages";
import * as routeMessages from "./route-messages";

const CLIENT_SRC_ROOT = path.resolve(__dirname, "..");
const APP_LOCALE_ROOT = path.join(CLIENT_SRC_ROOT, "app", "[locale]");
const CORE_EN_CATALOG_PATH = path.resolve(
  CLIENT_SRC_ROOT,
  "../../../packages/messages/client-core/en.json",
);
const PERSONAL_EN_CATALOG_PATH = path.resolve(
  CLIENT_SRC_ROOT,
  "../../../packages/messages/personal-integrations/en.json",
);

const ROUTE_PATHS_BY_IDENTIFIER: Record<string, readonly string[]> =
  Object.fromEntries(
    Object.entries(routeMessages).filter(
      ([, value]) => Array.isArray(value),
    ) as Array<[string, readonly string[]]>,
  );

function loadCoreMessages(): Record<string, unknown> {
  const core = JSON.parse(fs.readFileSync(CORE_EN_CATALOG_PATH, "utf8"));
  const personal = JSON.parse(
    fs.readFileSync(PERSONAL_EN_CATALOG_PATH, "utf8"),
  );
  return { ...core, PersonalIntegrations: personal };
}

function tryResolveFile(base: string): string | null {
  for (const ext of ["", ".ts", ".tsx", "/index.ts", "/index.tsx"]) {
    const candidate = base + ext;
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      return candidate;
    }
  }
  return null;
}

function resolveClientImport(fromFile: string, specifier: string): string[] {
  if (specifier.startsWith("@deployment/")) {
    const rest = specifier.slice("@deployment/".length);
    const resolved = tryResolveFile(
      path.join(CLIENT_SRC_ROOT, "deployment", rest),
    );
    return resolved ? [resolved] : [];
  }
  if (specifier.startsWith("@/public-demo/")) {
    const rest = specifier.slice("@/public-demo/".length);
    const resolved = tryResolveFile(
      path.join(CLIENT_SRC_ROOT, "deployment", rest),
    );
    return resolved ? [resolved] : [];
  }
  if (specifier.startsWith("@/")) {
    const resolved = tryResolveFile(
      path.join(CLIENT_SRC_ROOT, specifier.slice(2)),
    );
    return resolved ? [resolved] : [];
  }
  if (specifier.startsWith(".")) {
    const resolved = tryResolveFile(
      path.resolve(path.dirname(fromFile), specifier),
    );
    return resolved ? [resolved] : [];
  }
  return [];
}

type ParsedSource = {
  imports: Array<{ spec: string; symbols: Set<string> | "*" }>;
  reexports: Map<string, { spec: string; importedName: string }>;
  starReexports: string[];
  translationPaths: Set<string>;
  providedRoutePathLists: string[];
};

const parsedSourceCache = new Map<string, ParsedSource>();

function parseSourceImportsAndUsage(
  file: string,
  allNamespaces: Set<string>,
): ParsedSource {
  const cached = parsedSourceCache.get(file);
  if (cached) return cached;
  const text = fs.readFileSync(file, "utf8");
  const sf = ts.createSourceFile(
    file,
    text,
    ts.ScriptTarget.Latest,
    true,
    file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const imports: Array<{ spec: string; symbols: Set<string> | "*" }> = [];
  const reexports = new Map<string, { spec: string; importedName: string }>();
  const starReexports: string[] = [];
  const translationPaths = new Set<string>();
  const providedRoutePathLists: string[] = [];

  function visit(node: ts.Node) {
    if (
      ts.isImportDeclaration(node) &&
      !node.importClause?.isTypeOnly &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      const spec = node.moduleSpecifier.text;
      const clause = node.importClause;
      if (!clause) {
        imports.push({ spec, symbols: "*" });
        return;
      }
      const syms = new Set<string>();
      if (clause.name) syms.add("default");
      if (clause.namedBindings) {
        if (ts.isNamespaceImport(clause.namedBindings)) {
          imports.push({ spec, symbols: "*" });
          return;
        }
        for (const el of clause.namedBindings.elements) {
          if (!el.isTypeOnly) syms.add((el.propertyName ?? el.name).text);
        }
      }
      if (syms.size > 0) imports.push({ spec, symbols: syms });
      return;
    }

    if (
      ts.isExportDeclaration(node) &&
      !node.isTypeOnly &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      const spec = node.moduleSpecifier.text;
      if (!node.exportClause) {
        starReexports.push(spec);
      } else if (ts.isNamedExports(node.exportClause)) {
        for (const el of node.exportClause.elements) {
          if (!el.isTypeOnly) {
            reexports.set(el.name.text, {
              spec,
              importedName: (el.propertyName ?? el.name).text,
            });
          }
        }
      }
      return;
    }

    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      if (
        ts.isIdentifier(node.tagName) &&
        node.tagName.text === "RouteIntlProvider"
      ) {
        for (const prop of node.attributes.properties) {
          if (
            ts.isJsxAttribute(prop) &&
            ts.isIdentifier(prop.name) &&
            prop.name.text === "paths" &&
            prop.initializer &&
            ts.isJsxExpression(prop.initializer) &&
            prop.initializer.expression &&
            ts.isIdentifier(prop.initializer.expression)
          ) {
            providedRoutePathLists.push(prop.initializer.expression.text);
          }
        }
      }
    }

    if (ts.isCallExpression(node)) {
      if (
        node.expression.kind === ts.SyntaxKind.ImportKeyword &&
        node.arguments[0] &&
        ts.isStringLiteral(node.arguments[0])
      ) {
        let sym: Set<string> | "*" = "*";
        const parent = node.parent;
        if (
          parent &&
          ts.isPropertyAccessExpression(parent) &&
          parent.name.text === "then" &&
          parent.parent &&
          ts.isCallExpression(parent.parent)
        ) {
          const cb = parent.parent.arguments[0];
          if (
            cb &&
            ts.isArrowFunction(cb) &&
            ts.isPropertyAccessExpression(cb.body)
          ) {
            sym = new Set([cb.body.name.text]);
          }
        }
        imports.push({ spec: node.arguments[0].text, symbols: sym });
      }
      if (
        ts.isIdentifier(node.expression) &&
        node.expression.text === "useTranslations" &&
        node.arguments[0] &&
        ts.isStringLiteral(node.arguments[0])
      ) {
        translationPaths.add(node.arguments[0].text);
      }
    }

    ts.forEachChild(node, visit);
  }

  visit(sf);

  if (/\buseTranslations\s*\(\s*\)/.test(text)) {
    for (const match of text.matchAll(
      /\b(?:t|u|translate|shared)\s*\(\s*["']([A-Za-z0-9_.-]+)["']/g,
    )) {
      const rootNs = match[1].split(".")[0];
      if (allNamespaces.has(rootNs)) {
        translationPaths.add(match[1]);
      }
    }
  }

  if (file.endsWith("ActivityDataChart.tsx")) {
    for (const ns of [
      "HeartRateChart",
      "PowerChart",
      "CadenceChart",
      "PaceChart",
      "ElevationChart",
      "StrideChart",
      "StanceTimeChart",
      "EpocChart",
      "TemperatureChart",
    ]) {
      translationPaths.add(ns);
    }
  }

  const result: ParsedSource = {
    imports,
    reexports,
    starReexports,
    translationPaths,
    providedRoutePathLists,
  };
  parsedSourceCache.set(file, result);
  return result;
}

const barrelExportsCache = new Map<
  string,
  Map<
    string,
    {
      namespaces: Set<string>;
      imports: Array<{ spec: string; symbols: Set<string> | "*" }>;
    }
  >
>();

function getBarrelExports(
  file: string,
): Map<
  string,
  {
    namespaces: Set<string>;
    imports: Array<{ spec: string; symbols: Set<string> | "*" }>;
  }
> {
  const cached = barrelExportsCache.get(file);
  if (cached) return cached;
  const text = fs.readFileSync(file, "utf8");
  const sf = ts.createSourceFile(
    file,
    text,
    ts.ScriptTarget.Latest,
    true,
    file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const exportsMap = new Map<
    string,
    {
      namespaces: Set<string>;
      imports: Array<{ spec: string; symbols: Set<string> | "*" }>;
    }
  >();
  const identToImport = new Map<
    string,
    { spec: string; symbols: Set<string> }
  >();

  for (const stmt of sf.statements) {
    if (
      ts.isImportDeclaration(stmt) &&
      !stmt.importClause?.isTypeOnly &&
      ts.isStringLiteral(stmt.moduleSpecifier)
    ) {
      const spec = stmt.moduleSpecifier.text;
      const clause = stmt.importClause;
      if (clause?.name) {
        identToImport.set(clause.name.text, {
          spec,
          symbols: new Set(["default"]),
        });
      }
      if (clause?.namedBindings && ts.isNamedImports(clause.namedBindings)) {
        for (const el of clause.namedBindings.elements) {
          if (!el.isTypeOnly) {
            identToImport.set(el.name.text, {
              spec,
              symbols: new Set([(el.propertyName ?? el.name).text]),
            });
          }
        }
      }
    }
  }

  function collect(node: ts.Node) {
    const namespaces = new Set<string>();
    const imports: Array<{ spec: string; symbols: Set<string> | "*" }> = [];
    const seen = new Set<string>();
    function visit(n: ts.Node) {
      if (ts.isCallExpression(n)) {
        if (
          ts.isIdentifier(n.expression) &&
          n.expression.text === "useTranslations" &&
          n.arguments[0] &&
          ts.isStringLiteral(n.arguments[0])
        ) {
          namespaces.add(n.arguments[0].text);
        }
      }
      if (ts.isIdentifier(n) && identToImport.has(n.text) && !seen.has(n.text)) {
        seen.add(n.text);
        imports.push(identToImport.get(n.text)!);
      }
      ts.forEachChild(n, visit);
    }
    visit(node);
    return { namespaces, imports };
  }

  for (const stmt of sf.statements) {
    if (
      ts.isExportDeclaration(stmt) &&
      !stmt.isTypeOnly &&
      stmt.exportClause &&
      ts.isNamedExports(stmt.exportClause)
    ) {
      const spec =
        stmt.moduleSpecifier && ts.isStringLiteral(stmt.moduleSpecifier)
          ? stmt.moduleSpecifier.text
          : null;
      for (const el of stmt.exportClause.elements) {
        if (el.isTypeOnly) continue;
        const name = el.name.text;
        const local = (el.propertyName ?? el.name).text;
        if (spec) {
          exportsMap.set(name, {
            namespaces: new Set(),
            imports: [{ spec, symbols: new Set([local]) }],
          });
        } else if (identToImport.has(local)) {
          exportsMap.set(name, {
            namespaces: new Set(),
            imports: [identToImport.get(local)!],
          });
        }
      }
    }
    const modifiers = ts.canHaveModifiers(stmt)
      ? ts.getModifiers(stmt)
      : undefined;
    const isExported = modifiers?.some(
      (modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword,
    );
    if (!isExported) continue;
    if (ts.isFunctionDeclaration(stmt) && stmt.name) {
      exportsMap.set(stmt.name.text, collect(stmt));
    } else if (ts.isVariableStatement(stmt)) {
      for (const decl of stmt.declarationList.declarations) {
        if (ts.isIdentifier(decl.name)) {
          exportsMap.set(decl.name.text, collect(decl));
        }
      }
    }
  }
  barrelExportsCache.set(file, exportsMap);
  return exportsMap;
}

const SELECTIVE_BARRELS = new Set([
  "managed-ui.tsx",
  "managed-ui.ts",
  "useUserProfile.ts",
  "zoneSettings.tsx",
]);

function traceRouteTranslations(
  entryFiles: string[],
  allNamespaces: Set<string>,
  options?: { skipFiles?: Set<string> },
): Set<string> {
  const visitedFull = new Set<string>();
  const visitedSymbols = new Map<string, Set<string>>();
  const usedPaths = new Set<string>();
  const queue: Array<{ file: string; symbols: Set<string> | "*" }> =
    entryFiles.map((file) => ({ file, symbols: "*" }));

  while (queue.length > 0) {
    const item = queue.shift()!;
    const { file, symbols } = item;
    if (!fs.existsSync(file)) continue;
    if (options?.skipFiles?.has(path.basename(file))) continue;
    if (visitedFull.has(file)) continue;

    if (
      file.endsWith("CoachSidePanel.tsx") &&
      symbols instanceof Set &&
      symbols.size === 1 &&
      symbols.has("CoachSidePanelToggleButton")
    ) {
      continue;
    }

    if (SELECTIVE_BARRELS.has(path.basename(file)) && symbols instanceof Set) {
      let seen = visitedSymbols.get(file);
      if (!seen) {
        seen = new Set();
        visitedSymbols.set(file, seen);
      }
      const fresh = [...symbols].filter((sym) => !seen!.has(sym));
      if (fresh.length === 0) continue;
      for (const sym of fresh) seen.add(sym);
      const expMap = getBarrelExports(file);
      let anyMissing = false;
      for (const sym of fresh) {
        const entry = expMap.get(sym);
        if (!entry) {
          anyMissing = true;
          continue;
        }
        for (const ns of entry.namespaces) usedPaths.add(ns);
        for (const imp of entry.imports) {
          for (const target of resolveClientImport(file, imp.spec)) {
            queue.push({ file: target, symbols: imp.symbols });
          }
        }
      }
      if (!anyMissing) continue;
    }

    visitedFull.add(file);
    const parsed = parseSourceImportsAndUsage(file, allNamespaces);
    for (const p of parsed.translationPaths) usedPaths.add(p);
    for (const imp of parsed.imports) {
      for (const target of resolveClientImport(file, imp.spec)) {
        queue.push({ file: target, symbols: imp.symbols });
      }
    }
    for (const rx of parsed.reexports.values()) {
      for (const target of resolveClientImport(file, rx.spec)) {
        queue.push({ file: target, symbols: new Set([rx.importedName]) });
      }
    }
    for (const spec of parsed.starReexports) {
      for (const target of resolveClientImport(file, spec)) {
        queue.push({ file: target, symbols: "*" });
      }
    }
  }

  return usedPaths;
}

function walkRouteEntries(dir: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkRouteEntries(full));
    } else if (/^(?:page|error|not-found|loading)\.tsx$/.test(entry.name)) {
      results.push(full);
    }
  }
  return results;
}

function collectAncestorLayouts(routeFile: string): string[] {
  const layouts: string[] = [];
  let cursor = path.dirname(routeFile);
  while (cursor.startsWith(APP_LOCALE_ROOT)) {
    const layoutPath = path.join(cursor, "layout.tsx");
    if (fs.existsSync(layoutPath)) {
      layouts.push(layoutPath);
    }
    if (cursor === APP_LOCALE_ROOT) break;
    cursor = path.dirname(cursor);
  }
  return layouts.reverse();
}

function hasPathInMessages(
  messages: Record<string, unknown>,
  dottedPath: string,
): boolean {
  let cursor: unknown = messages;
  for (const part of dottedPath.split(".")) {
    if (
      !cursor ||
      typeof cursor !== "object" ||
      Array.isArray(cursor) ||
      !Object.hasOwn(cursor, part)
    ) {
      return false;
    }
    cursor = (cursor as Record<string, unknown>)[part];
  }
  return cursor !== undefined;
}

describe("i18n message picking and merging", () => {
  it("picks top-level namespaces and dotted sub-paths without mutating source", () => {
    const source: AbstractIntlMessages = {
      SharedUI: { ok: "OK" },
      PersonalIntegrations: {
        focusSyncQueued: "Queued",
        focusSyncFailed: "Failed",
        connectTitle: "Connect",
      },
      Unused: { big: "payload" },
    };

    const picked = pickMessages(source, [
      "SharedUI",
      "PersonalIntegrations.focusSyncQueued",
    ]);

    expect(picked).toEqual({
      SharedUI: { ok: "OK" },
      PersonalIntegrations: { focusSyncQueued: "Queued" },
    });
    expect(source.PersonalIntegrations).toHaveProperty("connectTitle");
  });

  it("deep-merges route messages into parent partial namespaces", () => {
    const parent: AbstractIntlMessages = {
      PersonalIntegrations: { focusSyncQueued: "Queued" },
      SharedUI: { ok: "OK" },
    };
    const child: AbstractIntlMessages = {
      PersonalIntegrations: { connectTitle: "Connect" },
      ThirdPartyConnections: { title: "Connections" },
    };

    expect(mergeMessages(parent, child)).toEqual({
      PersonalIntegrations: {
        focusSyncQueued: "Queued",
        connectTitle: "Connect",
      },
      SharedUI: { ok: "OK" },
      ThirdPartyConnections: { title: "Connections" },
    });
  });
});

describe("route-level i18n zero MISSING_MESSAGE coverage", () => {
  it("provides every useTranslations namespace reachable from every public client route", () => {
    const fullCatalog = loadCoreMessages();
    const allNamespaces = new Set(Object.keys(fullCatalog));
    const routeFiles = walkRouteEntries(APP_LOCALE_ROOT);

    expect(routeFiles.length).toBeGreaterThan(20);

    const failures: string[] = [];

    for (const routeFile of routeFiles) {
      const ancestorLayouts = collectAncestorLayouts(routeFile);
      const providedPaths: string[] = [...routeMessages.ROOT_INTL_PATHS];
      for (const file of [...ancestorLayouts, routeFile]) {
        const parsed = parseSourceImportsAndUsage(file, allNamespaces);
        for (const listName of parsed.providedRoutePathLists) {
          const list = ROUTE_PATHS_BY_IDENTIFIER[listName];
          if (!list) {
            failures.push(
              `${path.relative(CLIENT_SRC_ROOT, file)}: unknown RouteIntlProvider paths identifier "${listName}"`,
            );
            continue;
          }
          providedPaths.push(...list);
        }
      }

      const routeCatalog = pickMessages(
        fullCatalog as AbstractIntlMessages,
        providedPaths,
      ) as Record<string, unknown>;

      const isStandaloneCoachRoute = routeFile.includes(
        `${path.sep}ai-coach${path.sep}`,
      );
      const isActivityDetailRoute = routeFile.includes(
        `${path.sep}[activityId]${path.sep}`,
      );
      const isRootBoundaryWithoutCoachPanel =
        routeFile === path.join(APP_LOCALE_ROOT, "error.tsx") ||
        routeFile === path.join(APP_LOCALE_ROOT, "not-found.tsx");
      const skipFiles = new Set<string>();
      if (!isStandaloneCoachRoute) {
        skipFiles.add("coach-conversation-workspace.tsx");
        skipFiles.add("coach-seed-auto-starter.tsx");
      }
      if (!isStandaloneCoachRoute && !isActivityDetailRoute) {
        // Embedded ActivityDetailContent hides the timeline tab (`!embedded || item.value !== "timeline"`).
        skipFiles.add("activity-timeline.tsx");
      }
      if (isRootBoundaryWithoutCoachPanel) {
        // ClientErrorView and ClientNotFoundView pass disableCoachSidePanel to MainAppShell.
        skipFiles.add("CoachSidePanel.tsx");
        skipFiles.add("CoachCourseChangeSync.tsx");
      }
      const usedPaths = traceRouteTranslations(
        [routeFile],
        allNamespaces,
        skipFiles.size > 0 ? { skipFiles } : undefined,
      );

      for (const usedPath of usedPaths) {
        if (!hasPathInMessages(fullCatalog, usedPath)) continue;
        if (!hasPathInMessages(routeCatalog, usedPath)) {
          failures.push(
            `${path.relative(CLIENT_SRC_ROOT, routeFile)} -> missing "${usedPath}"`,
          );
        }
      }
    }

    expect(failures).toEqual([]);
  }, 30_000);

  it("includes OnboardingPage in OAUTH_POPUP_COMPLETE_INTL_PATHS for /oauth/popup-complete", () => {
    expect(routeMessages.OAUTH_POPUP_COMPLETE_INTL_PATHS).toContain(
      "OnboardingPage",
    );
    const fullCatalog = loadCoreMessages();
    const popupCatalog = pickMessages(
      fullCatalog as AbstractIntlMessages,
      routeMessages.OAUTH_POPUP_COMPLETE_INTL_PATHS,
    ) as Record<string, unknown>;
    expect(hasPathInMessages(popupCatalog, "OnboardingPage.v2.oauthPopup")).toBe(
      true,
    );
    const pageFile = path.join(
      APP_LOCALE_ROOT,
      "oauth",
      "popup-complete",
      "page.tsx",
    );
    const parsed = parseSourceImportsAndUsage(
      pageFile,
      new Set(Object.keys(fullCatalog)),
    );
    expect(parsed.providedRoutePathLists).toContain(
      "OAUTH_POPUP_COMPLETE_INTL_PATHS",
    );
  });

  it("reduces root layout dictionary size dramatically compared to full catalog", () => {
    const fullCatalog = loadCoreMessages();
    const rootCatalog = pickMessages(
      fullCatalog as AbstractIntlMessages,
      routeMessages.ROOT_INTL_PATHS,
    );
    const fullBytes = Buffer.byteLength(JSON.stringify(fullCatalog), "utf8");
    const rootBytes = Buffer.byteLength(JSON.stringify(rootCatalog), "utf8");
    expect(rootBytes).toBeLessThan(fullBytes * 0.1);
  });

  it("covers every useTranslations namespace inside JSX slot components registered via useMobileNavigation", () => {
    const fullCatalog = loadCoreMessages();
    const allNamespaces = new Set(Object.keys(fullCatalog));
    const mainShellCatalog = pickMessages(
      fullCatalog as AbstractIntlMessages,
      [...routeMessages.ROOT_INTL_PATHS, ...routeMessages.MAIN_SHELL_INTL_PATHS],
    ) as Record<string, unknown>;

    const sourceFiles: string[] = [];
    const walkTsFiles = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          walkTsFiles(full);
        } else if (
          /\.(?:ts|tsx)$/.test(entry.name) &&
          !/\.test\.(?:ts|tsx)$/.test(entry.name)
        ) {
          sourceFiles.push(full);
        }
      }
    };
    walkTsFiles(CLIENT_SRC_ROOT);

    const failures: string[] = [];
    let inspectedHookCalls = 0;

    for (const file of sourceFiles) {
      const text = fs.readFileSync(file, "utf8");
      if (!text.includes("useMobileNavigation")) continue;

      const sf = ts.createSourceFile(
        file,
        text,
        ts.ScriptTarget.Latest,
        true,
        file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
      );

      const localDecls = new Map<string, ts.Node>();
      const importedSymbols = new Map<string, { spec: string; importedName: string }>();

      for (const stmt of sf.statements) {
        if (
          ts.isImportDeclaration(stmt) &&
          !stmt.importClause?.isTypeOnly &&
          ts.isStringLiteral(stmt.moduleSpecifier)
        ) {
          const spec = stmt.moduleSpecifier.text;
          const clause = stmt.importClause;
          if (clause?.name) {
            importedSymbols.set(clause.name.text, { spec, importedName: "default" });
          }
          if (clause?.namedBindings && ts.isNamedImports(clause.namedBindings)) {
            for (const el of clause.namedBindings.elements) {
              if (!el.isTypeOnly) {
                importedSymbols.set(el.name.text, {
                  spec,
                  importedName: (el.propertyName ?? el.name).text,
                });
              }
            }
          }
        } else if (ts.isFunctionDeclaration(stmt) && stmt.name) {
          localDecls.set(stmt.name.text, stmt);
        } else if (ts.isVariableStatement(stmt)) {
          for (const decl of stmt.declarationList.declarations) {
            if (ts.isIdentifier(decl.name)) {
              localDecls.set(decl.name.text, decl);
            }
          }
        }
      }

      const collectTranslationsFromNode = (
        rootNode: ts.Node,
        seenLocals: Set<string>,
        outNamespaces: Set<string>,
        outExternalTargets: Array<{ file: string; symbols: Set<string> | "*" }>,
      ) => {
        const walk = (n: ts.Node) => {
          if (
            ts.isCallExpression(n) &&
            ts.isIdentifier(n.expression) &&
            n.expression.text === "useTranslations" &&
            n.arguments[0] &&
            ts.isStringLiteral(n.arguments[0])
          ) {
            outNamespaces.add(n.arguments[0].text);
          }
          if (ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) {
            if (ts.isIdentifier(n.tagName) && /^[A-Z]/.test(n.tagName.text)) {
              const name = n.tagName.text;
              if (localDecls.has(name) && !seenLocals.has(name)) {
                seenLocals.add(name);
                collectTranslationsFromNode(
                  localDecls.get(name)!,
                  seenLocals,
                  outNamespaces,
                  outExternalTargets,
                );
              } else if (importedSymbols.has(name)) {
                const imp = importedSymbols.get(name)!;
                for (const target of resolveClientImport(file, imp.spec)) {
                  outExternalTargets.push({
                    file: target,
                    symbols: new Set([imp.importedName]),
                  });
                }
              }
            }
          }
          ts.forEachChild(n, walk);
        };
        walk(rootNode);
      };

      const findMobileNavCalls = (node: ts.Node) => {
        if (
          ts.isCallExpression(node) &&
          ts.isIdentifier(node.expression) &&
          node.expression.text === "useMobileNavigation"
        ) {
          inspectedHookCalls += 1;
          const usedNamespaces = new Set<string>();
          const externalTargets: Array<{ file: string; symbols: Set<string> | "*" }> = [];
          const seenLocals = new Set<string>();
          for (const arg of node.arguments) {
            collectTranslationsFromNode(
              arg,
              seenLocals,
              usedNamespaces,
              externalTargets,
            );
          }
          for (const ext of externalTargets) {
            for (const ns of traceRouteTranslations([ext.file], allNamespaces)) {
              usedNamespaces.add(ns);
            }
          }
          for (const usedPath of usedNamespaces) {
            if (!hasPathInMessages(fullCatalog, usedPath)) continue;
            if (!hasPathInMessages(mainShellCatalog, usedPath)) {
              failures.push(
                `${path.relative(CLIENT_SRC_ROOT, file)} (useMobileNavigation slot) -> missing "${usedPath}" in MAIN_SHELL_INTL_PATHS`,
              );
            }
          }
        }
        ts.forEachChild(node, findMobileNavCalls);
      };
      findMobileNavCalls(sf);
    }

    expect(inspectedHookCalls).toBeGreaterThanOrEqual(7);
    expect(failures).toEqual([]);
  }, 30_000);
});
