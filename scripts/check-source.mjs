import { readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { parse } from "@babel/parser";
import postcss from "postcss";
export async function sourceFiles() {
  const result = ["vite.config.ts", "index.html"];
  async function walk(folder) {
    for (const entry of await readdir(folder, { withFileTypes: true })) {
      const file = path.join(folder, entry.name);
      if (entry.isDirectory()) await walk(file);
      else if (/\.(ts|tsx|cts|js|mjs|cjs|css|html)$/.test(file))
        result.push(file);
    }
  }
  for (const folder of ["electron", "src", "public", "tests", "scripts"])
    await walk(folder);
  return result;
}
export function commentRanges(source, file) {
  if (file.endsWith(".css")) {
    const ranges = [];
    postcss.parse(source).walkComments((node) =>
      ranges.push({
        start: node.source.start.offset,
        end: node.source.end.offset + 1,
      }),
    );
    return ranges;
  }
  if (file.endsWith(".html"))
    return [...source.matchAll(/<!--[\s\S]*?-->/g)].map((match) => ({
      start: match.index,
      end: match.index + match[0].length,
    }));
  return (
    parse(source, { sourceType: "unambiguous", plugins: ["typescript", "jsx"] })
      .comments || []
  );
}
const files = await sourceFiles();
const remove = process.argv.includes("--remove");
let comments = 0;
for (const file of files) {
  let source = await readFile(file, "utf8");
  const ranges = commentRanges(source, file);
  comments += ranges.length;
  if (remove && ranges.length) {
    for (const range of ranges.sort((a, b) => b.start - a.start))
      source = source.slice(0, range.start) + source.slice(range.end);
    await writeFile(file, source);
  }
}
if (comments && !remove) throw Error(`Found ${comments} source comments`);
console.log(
  `${files.length} source files checked; ${remove ? "removed" : "found"} ${comments} comments.`,
);
