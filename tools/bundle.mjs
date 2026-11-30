// Builds dist/gif4mcu.html: the web tool as one file that works offline (no fetch, no eval).
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
const root = new URL("../", import.meta.url);
const read = (p) => readFileSync(new URL(p, root), "utf8");
const page = read("index.html");
const body = read("src/index.js").replace(/^export /gm, "");
const sample = read("src/sample.js").replace(/^export /gm, "");
const inline = [
  "{",
  body,
  sample,
  "lib = { decode, encode, resize, roundCorners, dropFrames, fitToScreen, toCHeader, DISPLAYS };",
  "sampleAnimation = sampleAnimationFn();",
  "}",
  "workerSource = " + JSON.stringify(body) + ";",
].join("\n").replace("export function sampleAnimation", "function sampleAnimation").replace("sampleAnimationFn()", "sampleAnimation");
const start = page.indexOf("// LOADER-START"), end = page.indexOf("// LOADER-END");
if (start < 0 || end < 0) throw new Error("markers not found");
let out = page.slice(0, start) + "// (inlined by tools/bundle.mjs)\n" + inline + "\n" + page.slice(end);
// inside the block, the sample function is declared with the same name as the outer variable: rename it
out = out.replace("function sampleAnimation(", "function makeSample(").replace("sampleAnimation = sampleAnimation;", "sampleAnimation = makeSample;");
if (out.includes("</script" + ">", out.indexOf("<script type=\"module\">") + 30) && out.split("</script>").length > 2) throw new Error("unexpected </script> inside the code");
mkdirSync(new URL("dist/", root), { recursive: true });
writeFileSync(new URL("dist/gif4mcu.html", root), out);
console.log("dist/gif4mcu.html", (out.length / 1024).toFixed(0) + " KB");
