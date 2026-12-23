import { execFileSync } from "node:child_process";
import ts from "typescript";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
const K = ts.SyntaxKind;
function read(f, d) {
  const name = f.fileName.split("/src/").pop(),
    line = (x) => f.getLineAndCharacterOfPosition(x).line + 1;
  const lines = f.text.trimEnd().split("\n");
  d.files[name] = lines.length;
  d.loc += lines.length;
  const printer = ts.createPrinter({ removeComments: true });
  d.code += printer
    .printFile(f)
    .split("\n")
    .filter((line) => line.trim()).length;
  d.docs += (f.text.match(/\/\*\*[^]*?\*\//g) ?? []).reduce(
    (sum, doc) => sum + doc.split("\n").length,
    0,
  );
  function walk(n, depth, fun, outer) {
    const is = (...a) => a.includes(n.kind);
    if (ts.isFunctionLike(n) && n.body) {
      let start = line(n.getStart(f)),
        end = line(n.end - 1),
        label = ts.isConstructorDeclaration(n)
          ? "constructor"
          : (n.name?.getText(f) ?? n.parent.name?.getText(f) ?? "λ");
      fun = {
        name: label,
        file: name,
        start,
        end,
        len: end - start + 1,
        args: n.parameters.length,
        cc: 1,
        depth: 0,
        outer,
      };
      d.fn.push(fun);
      depth = 0;
      outer++;
    }
    if (fun) {
      if (ts.isAsExpression(n) && n.type.getText(f) !== "const")
        fun.assertions = (fun.assertions ?? 0) + 1;
      if (ts.isConditionalExpression(n) && ts.isConditionalExpression(n.parent))
        fun.ternaries = (fun.ternaries ?? 0) + 1;
      const ctrl = is(
        K.IfStatement,
        K.ForOfStatement,
        K.ForStatement,
        K.ForInStatement,
        K.DoStatement,
        K.WhileStatement,
        K.ConditionalExpression,
        K.CatchClause,
      );
      if (
        ctrl ||
        is(K.CaseClause) ||
        (ts.isBinaryExpression(n) &&
          [K.AmpersandAmpersandToken, K.BarBarToken, K.QuestionQuestionToken].includes(
            n.operatorToken.kind,
          ))
      )
        fun.cc++;
      if (ctrl || is(K.SwitchStatement, K.TryStatement)) depth++;
      fun.depth = Math.max(fun.depth, depth);
    }
    if (
      is(
        K.AnyKeyword,
        K.UnknownKeyword,
        K.NonNullExpression,
        K.TypeAssertionExpression,
        K.AsExpression,
      )
    ) {
      const key = is(K.AsExpression) && n.type.getText(f) === "const" ? "const" : K[n.kind];
      d.types[key] = (d.types[key] || 0) + 1;
    }
    if (ts.isCallExpression(n) || ts.isNewExpression(n)) {
      const count = n.arguments?.length ?? 0;
      if (count > d.call) d.call = count;
      if (count > 4) d.calls.push(name + ":" + line(n.getStart(f)) + "×" + count);
    }
    ts.forEachChild(n, (c) => walk(c, depth, fun, outer));
  }
  walk(f, 0, null, 0);
}
const priv = (n) =>
  (n.name && ts.isPrivateIdentifier(n.name)) ||
  n.modifiers?.some((t) => [K.PrivateKeyword, K.ProtectedKeyword].includes(t.kind));

const hash = (text) => createHash("sha256").update(text).digest("hex");
export function inventory(program, file, record) {
  const checker = program.getTypeChecker();
  const seen = new Set();
  const exports = checker.getExportsOfModule(checker.getSymbolAtLocation(file));
  function visit(n, key) {
    if (seen.has(n) || priv(n)) return;
    seen.add(n);
    const node = ts.isVariableDeclaration(n) ? n.parent.parent : n;
    const prose = node.jsDoc?.map((d) => ts.getTextOfJSDocComment(d.comment) ?? "").join(" ") ?? "";
    const callable = ts.isVariableDeclaration(n) || ts.isPropertyDeclaration(n) ? n.initializer : n;
    const needsReturn =
      callable &&
      ts.isFunctionLike(callable) &&
      callable.body &&
      !ts.isConstructorDeclaration(n) &&
      !ts.isSetAccessorDeclaration(n) &&
      !callable.type;
    const signature = n
      .getSourceFile()
      .text.slice(n.getStart(), n.body?.getStart() ?? n.end)
      .replace(/\/\*[^]*?\*\//g, "")
      .replace(/\s+/g, " ");
    record({
      key,
      node,
      kind: K[n.kind],
      signature: hash(signature).slice(0, 12),
      documented: /[A-Za-z]{2,}\s+[A-Za-z]/.test(prose) && !/^\s*(?:TODO|FIXME|TBD)\b/i.test(prose),
      needsReturn: !!needsReturn,
    });
    for (const m of n.members ?? [])
      visit(
        m,
        key +
          "." +
          (ts.isConstructorDeclaration(m) ? "constructor" : (m.name?.getText() ?? "index")),
      );
    for (const p of n.parameters ?? []) {
      if (ts.isConstructorDeclaration(n) && ts.isParameterPropertyDeclaration(p, n))
        visit(p, key.replace(/constructor$/, p.name.getText()));
      else nested(p.type, key + "." + p.name.getText());
    }
    nested(n.type, key);
  }
  function nested(t, key) {
    if (!t) return;
    if (ts.isTypeLiteralNode(t)) {
      for (const m of t.members) visit(m, key + "." + (m.name?.getText() ?? "index"));
      return;
    }
    if (ts.isTypeReferenceNode(t) || ts.isTypeQueryNode(t)) {
      let s = checker.getSymbolAtLocation(t.typeName ?? t.exprName);
      if (s?.flags & ts.SymbolFlags.Alias) s = checker.getAliasedSymbol(s);
      for (const declaration of s?.declarations ?? []) {
        if (
          declaration
            .getSourceFile()
            .fileName.startsWith(file.fileName.slice(0, file.fileName.lastIndexOf("/") + 1)) &&
          !ts.isTypeParameterDeclaration(declaration)
        )
          visit(declaration, s.name);
      }
    }
    ts.forEachChild(t, (child) => nested(child, key));
  }
  for (let s of exports) {
    if (s.flags & ts.SymbolFlags.Alias) s = checker.getAliasedSymbol(s);
    for (const n of s.declarations ?? []) visit(n, s.name);
  }
  return exports.map((s) => s.name).sort();
}
export function analyze() {
  const config = ts.parseJsonConfigFileContent(
    ts.readConfigFile("tsconfig.json", ts.sys.readFile).config,
    ts.sys,
    process.cwd(),
  );
  const program = ts.createProgram(config.fileNames, config.options);
  program.getTypeChecker();
  const packages = {},
    debt = [];
  for (const path of config.fileNames) {
    const file = program.getSourceFile(path),
      pkg = path.split("/packages/")[1].split("/")[0];
    const data = (packages[pkg] ??= {
      pkg,
      files: {},
      fn: [],
      types: {},
      loc: 0,
      docs: 0,
      code: 0,
      call: 0,
      calls: [],
      api: [],
    });
    read(file, data);
    if (path.endsWith("/index.ts"))
      data.exports = inventory(program, file, ({ node, ...entry }) => {
        const source = node.getSourceFile();
        const id = [
          pkg,
          source.fileName.split("/src/").pop(),
          entry.key,
          entry.kind,
          entry.signature,
        ].join("/");
        data.api.push({
          ...entry,
          file: source.fileName.slice(process.cwd().length + 1),
          offset: node.getStart(),
        });
        if (!entry.documented) debt.push("docs/" + id);
        if (entry.needsReturn) debt.push("return/" + id);
      });
  }
  return { packages, debt: debt.sort() };
}
export function compare(actual, approved) {
  const current = new Set(actual),
    baseline = new Set(approved);
  if (current.size !== actual.length || baseline.size !== approved.length)
    throw Error("Ambiguous quality identity");
  return [
    ...actual.filter((k) => !baseline.has(k)).map((k) => "New " + k),
    ...approved.filter((k) => !current.has(k)).map((k) => "Stale " + k),
  ];
}
// Anonymous callbacks and overloaded names cannot always be matched unambiguously.
// Print absolute measurements for these rather than guessing a delta.
export function changes(previous, current) {
  const metrics = ["len", "cc", "depth", "args", "assertions", "ternaries"];
  const unique = (list, name) => list.filter((f) => f.name === name);
  return current.flatMap((f) => {
    const candidates = unique(previous, f.name);
    const match =
      candidates.length === 1 && unique(current, f.name).length === 1 && f.name !== "λ"
        ? candidates[0]
        : undefined;
    const details = metrics.flatMap((key) => {
      const now = f[key] ?? 0;
      const delta = match ? now - (match[key] ?? 0) : undefined;
      if (!match || delta)
        return [key + "=" + now + (match ? " (" + (delta > 0 ? "+" : "") + delta + ")" : "")];
      return [];
    });
    return details.length ? [[f.start, f.name, ...details]] : [];
  });
}

function reviewChanges(packages, base) {
  const git = (...args) => execFileSync("git", args, { encoding: "utf8" });
  const tracked = new Set(git("ls-tree", "-r", "--name-only", base, "packages").split("\n"));
  for (const data of Object.values(packages))
    for (const file of Object.keys(data.files)) {
      const path = "packages/" + data.pkg + "/src/" + file;
      const prior = tracked.has(path) ? git("show", base + ":" + path) : "";
      if (readFileSync(path, "utf8") === prior) continue;
      const snapshot = {
        files: {},
        loc: 0,
        docs: 0,
        code: 0,
        call: 0,
        fn: [],
        calls: [],
        types: {},
      };
      read(ts.createSourceFile(path, prior, ts.ScriptTarget.Latest, true), snapshot);
      for (const row of changes(
        snapshot.fn,
        data.fn.filter((f) => f.file === file),
      ))
        console.log("Review change", path, ...row);
    }
}

export function enforce(actual, approved) {
  const issues = compare(actual, approved);
  if (approved.length) issues.push("The retired debt baseline must stay empty");
  return issues;
}

if (process.argv[1] === import.meta.filename) {
  const report = analyze();
  if (process.argv.includes("--json")) console.log(JSON.stringify(report));
  else {
    if (process.env.PIXELEAF_REVIEW_BASE)
      reviewChanges(report.packages, process.env.PIXELEAF_REVIEW_BASE);
    const issues = enforce(
      report.debt,
      JSON.parse(readFileSync("scripts/quality-baseline.json", "utf8")),
    );
    for (const data of Object.values(report.packages)) {
      for (const f of data.fn)
        if (f.len > (f.name === "constructor" ? 40 : 50) || f.depth > 3 || f.cc > 10 || f.args > 4)
          console.log(
            "Review",
            data.pkg,
            f.file,
            f.start,
            f.name,
            "lines",
            f.len,
            "CC",
            f.cc,
            "depth",
            f.depth,
            "args",
            f.args,
          );
    }
    if (issues.length) throw Error(issues.join("\n"));
    console.log(report.debt.length, "existing issues");
  }
}
