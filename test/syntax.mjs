// Reads every JavaScript and Python file of the repository, without running it, for what keeps a
// program from being loaded at all: `node --check` and Python's `compileall`. Not every file is
// loaded by a test (the checks against a real HubDeck are not). Run with `npm test`; the Python
// files are skipped without `python3`.

import { execFile, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { availableParallelism, tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { Script } from "node:vm";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const python = process.env.PYTHON ?? "python3";

/** The files with one of these endings in a folder and the folders in it, but for npm's and hidden ones. */
function filesOf(folder, endings) {
  return readdirSync(folder, { withFileTypes: true })
    .filter((e) => e.name !== "node_modules" && !e.name.startsWith("."))
    .flatMap((e) => (e.isDirectory() ? filesOf(join(folder, e.name), endings) : endings.some((x) => e.name.endsWith(x)) ? [join(folder, e.name)] : []));
}

/** What is wrong with a JavaScript file ("": nothing). */
async function problemIn(file) {
  const said = await new Promise((r) => execFile(process.execPath, ["--check", file], (e, out, err) => r(e ? err || String(e) : "")));
  if (said || !file.endsWith(".js")) return said;
  // the settings pages load a .js file as a plain script. Node would take it as a module too, and
  // a `return` or an `await` outside every function with it, which a browser does not
  try {
    new Script(readFileSync(file, "utf8"), { filename: file });
    return "";
  } catch (e) {
    return e.stack;
  }
}

const problems = [];
const scripts = filesOf(root, [".mjs", ".js"]);
const waiting = [...scripts];
await Promise.all(
  Array.from({ length: availableParallelism() }, async () => {
    for (let file = waiting.shift(); file; file = waiting.shift()) {
      const problem = await problemIn(file);
      if (problem) problems.push(`${relative(root, file)}:\n${problem}`);
    }
  }),
);
console.log(`${scripts.length} JavaScript files read.`);

if (spawnSync(python, ["--version"]).status !== 0) {
  console.log(`Skipped: no ${python} here to read the Python files with. Set PYTHON to one.`);
} else {
  const programs = filesOf(root, [".py"]);
  // what it compiles goes into a folder that is thrown away, not into __pycache__ beside each file
  const scratch = mkdtempSync(join(tmpdir(), "decklink-syntax-"));
  const run = spawnSync(python, ["-m", "compileall", "-q", "-f", ...programs], { encoding: "utf8", env: { ...process.env, PYTHONPYCACHEPREFIX: scratch } });
  rmSync(scratch, { recursive: true, force: true });
  if (run.status !== 0) problems.push(run.stdout + run.stderr);
  console.log(`${programs.length} Python files read.`);
}

if (problems.length) {
  console.error(`\nnot ok: ${problems.length === 1 ? "a file" : "files"} that cannot be loaded:\n\n${problems.join("\n")}`);
  process.exitCode = 1;
} else console.log("Every file can be loaded, as far as its syntax goes.");
