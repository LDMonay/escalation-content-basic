/**
 * Build the distributable module into `dist/`.
 *
 * Compiles every `src/packs/<pack>/*.json` directory into the LevelDB database Foundry expects,
 * then copies the manifest and the loose files that ship alongside it.
 */
import path from "node:path";
import process from "node:process";
import { readFile, readdir } from "node:fs/promises";
import { compilePack } from "@foundryvtt/foundryvtt-cli";
import { ClassicLevel } from "classic-level";
import { copy, emptyDir, ensureDir, pathExists } from "fs-extra";

import { DIST, MODULE, ROOT, getPacks } from "./config.mjs";

/**
 * Count the documents actually stored in a compiled pack.
 *
 * A compile that writes nothing still leaves a valid, empty LevelDB behind, so "the build succeeded"
 * is not evidence that the pack has any content in it — an empty pack deploys and loads perfectly
 * happily, it just has nothing in it. Reopening the database and counting is the only honest check.
 *
 * @param {string} dir - The compiled pack directory.
 * @returns {Promise<number>} How many documents it holds.
 */
async function countCompiled(dir) {
    const db = new ClassicLevel(dir, { keyEncoding: "utf8", valueEncoding: "json" });
    try {
        let count = 0;
        for await (const _key of db.keys()) count++;
        return count;
    } finally {
        await db.close();
    }
}

/**
 * Count the rows a pack's sources should compile to.
 *
 * Embedded documents — an item's active effects, an actor's items — are stored as rows of their own
 * rather than nested inside their parent, and each one carries the `_key` that addresses it. Counting
 * `_key` occurrences therefore gives the expected row count for free, without this having to mirror
 * Foundry's document hierarchy.
 *
 * @param {string} dir - The pack source directory.
 * @returns {Promise<number>} How many rows the sources describe.
 */
async function countExpected(dir) {
    /**
     * @param {*} node - Any value from the parsed document.
     * @returns {number} Keys found at or below this node.
     */
    const countKeys = (node) => {
        if (Array.isArray(node)) return node.reduce((sum, entry) => sum + countKeys(entry), 0);
        if (node === null || typeof node !== "object") return 0;
        return Object.entries(node).reduce((sum, [key, value]) => sum + (key === "_key" ? 1 : countKeys(value)), 0);
    };

    let expected = 0;
    for (const file of (await readdir(dir)).filter((name) => name.endsWith(".json"))) {
        expected += countKeys(JSON.parse(await readFile(path.join(dir, file), "utf8")));
    }
    return expected;
}

await emptyDir(DIST);

for (const pack of getPacks()) {
    await ensureDir(pack.src);
    await ensureDir(pack.dist);
    await compilePack(pack.src, pack.dist, { log: true });

    // Verify against the sources rather than trusting the compile to have reported its own failure.
    const expected = await countExpected(pack.src);
    const compiled = await countCompiled(pack.dist);
    if (compiled !== expected) {
        console.error(`${pack.name}: sources describe ${expected} row(s) but the compiled pack holds ${compiled}.`);
        process.exit(1);
    }
}

await copy(path.join(ROOT, "module.json"), path.join(DIST, "module.json"));

for (const file of ["LICENSE", "README.md"]) {
    const source = path.join(ROOT, file);
    if (await pathExists(source)) await copy(source, path.join(DIST, file));
}

console.log(`Built ${MODULE.id} v${MODULE.version} into ${DIST}`);
process.exit(0);
