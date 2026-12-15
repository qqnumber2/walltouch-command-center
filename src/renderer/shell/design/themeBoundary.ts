import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import ts from "typescript";
import { visualThemeIds } from "../../../shared/themeContracts";

const forbidden = /(interaction|navigation|privacy|audio|provider)/i;
const stableIds = new Set<string>(visualThemeIds);

export async function findThemeBoundaryViolations(root: string): Promise<string[]> {
  const files = await sourceFiles(root); const violations: string[] = [];
  for (const file of files) {
    if (!forbidden.test(file)) continue;
    const source = ts.createSourceFile(file, await readFile(file, "utf8"), ts.ScriptTarget.ES2022, true);
    if (containsThemeBranch(source)) violations.push(file);
  }
  return violations;
}

export async function findProductionThemeBoundaryViolations(sourceRoot: string): Promise<string[]> {
  return findThemeBoundaryViolations(sourceRoot);
}

async function sourceFiles(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const nested = await Promise.all(entries.map((entry) => entry.isDirectory() ? sourceFiles(join(directory, entry.name)) : entry.name.endsWith(".ts") || entry.name.endsWith(".tsx") ? [join(directory, entry.name)] : []));
  return nested.flat();
}

function containsThemeBranch(source: ts.SourceFile): boolean {
  const aliases = new Set<string>(); let found = false;
  const visit = (node: ts.Node): void => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer && isThemeExpression(node.initializer, aliases)) aliases.add(node.name.text);
    if (ts.isBindingElement(node) && ((node.propertyName && ts.isIdentifier(node.propertyName) && node.propertyName.text === "visualTheme") || (!node.propertyName && ts.isIdentifier(node.name) && node.name.text === "visualTheme"))) found = true;
    if (ts.isPropertyAccessExpression(node) && node.name.text === "visualTheme") found = true;
    if (ts.isStringLiteral(node) && stableIds.has(node.text)) found = true;
    if (ts.isConditionalExpression(node) && isThemeExpression(node.condition, aliases)) found = true;
    if (ts.isBinaryExpression(node) && [ts.SyntaxKind.EqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsToken, ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsEqualsToken].includes(node.operatorToken.kind) && ((isThemeExpression(node.left, aliases) && isStableIdLiteral(node.right)) || (isThemeExpression(node.right, aliases) && isStableIdLiteral(node.left)))) found = true;
    if (ts.isSwitchStatement(node) && isThemeExpression(node.expression, aliases) && node.caseBlock.clauses.some((clause) => ts.isCaseClause(clause) && isStableIdLiteral(clause.expression))) found = true;
    ts.forEachChild(node, visit);
  };
  visit(source); return found;
}

function isThemeExpression(node: ts.Expression, aliases: Set<string>): boolean {
  return ts.isIdentifier(node) ? aliases.has(node.text) : ts.isPropertyAccessExpression(node) ? node.name.text === "visualTheme" : false;
}
function isStableIdLiteral(node: ts.Expression): boolean { return ts.isStringLiteral(node) && stableIds.has(node.text); }
