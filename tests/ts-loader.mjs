// Test helper: the unit tests import TypeScript modules directly, and some of
// them import each other through the "@/" alias of the app. Node does not know
// that alias, so it is resolved here to the file it stands for.
import { registerHooks } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = pathToFileURL(`${fileURLToPath(new URL("..", import.meta.url))}/`);

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith("@/")) return nextResolve(new URL(`${specifier.slice(2)}.ts`, root).href, context);
    return nextResolve(specifier, context);
  },
});
