/**
 * Builds the stand-alone demo: bundles demo/src/demo.ts (plus the shared
 * board code from lib/) into one script and inlines it into
 * demo/src/template.html, writing demo/horizon-demo.html.
 *
 *   npm run build:demo
 */
import { build } from "esbuild";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const DEMO_OUTPUT = path.join(root, "demo", "horizon-demo.html");
const PLACEHOLDER = "/*__DEMO_SCRIPT__*/";

export async function buildDemoHtml(): Promise<string> {
  const result = await build({
    entryPoints: [path.join(root, "demo", "src", "demo.ts")],
    bundle: true,
    format: "iife",
    target: "es2020",
    write: false,
    legalComments: "none",
    logLevel: "silent",
  });
  const script = result.outputFiles[0].text.trimEnd();
  const template = readFileSync(path.join(root, "demo", "src", "template.html"), "utf8");
  if (!template.includes(PLACEHOLDER)) throw new Error(`template.html is missing ${PLACEHOLDER}`);

  const banner =
    "<!--\n  GENERATED FILE – do not edit by hand.\n" +
    "  Source: demo/src/template.html + demo/src/demo.ts (+ lib/board.ts).\n" +
    "  Rebuild with: npm run build:demo\n-->\n";
  // Split/join instead of replace() so "$" in the script is not treated specially.
  return template.replace("<!doctype html>\n", "<!doctype html>\n" + banner).split(PLACEHOLDER).join(script);
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  buildDemoHtml()
    .then((html) => {
      writeFileSync(DEMO_OUTPUT, html);
      console.log(`Wrote ${path.relative(root, DEMO_OUTPUT)} (${Math.round(html.length / 1024)} KB)`);
    })
    .catch((e) => {
      console.error(e);
      process.exit(1);
    });
}
