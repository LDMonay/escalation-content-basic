/**
 * Copy the built module into the local Foundry install.
 *
 * Pack databases are NOT overwritten by default: once a pack exists in the Foundry data directory
 * it is the copy you have been authoring in, and clobbering it would throw that work away. Pass
 * `--force-packs` when you deliberately want the built packs to replace the local ones.
 *
 * Foundry must be shut down first — LevelDB holds an exclusive lock on every open pack. Rather than
 * discovering that partway through, every pack is probed up front and the whole deploy aborts before
 * anything is touched (see {@link assertPacksUnlocked}).
 */
import path from "node:path";
import process from "node:process";
import { rename } from "node:fs/promises";
import { copy, ensureDir, pathExists, remove } from "fs-extra";

import { DEPLOY_TARGET, DIST, MODULE, getPacks, requireFoundryData } from "./config.mjs";

requireFoundryData();

const forcePacks = process.argv.includes("--force-packs");

/**
 * Abort unless every pack we are about to replace can actually be replaced.
 *
 * Replacing a pack means deleting a directory of LevelDB files. If Foundry has the database open,
 * Windows refuses to unlink the files it holds — but only once the delete is already underway, which
 * leaves the pack stripped of the files that were removed before the failure. A pack missing CURRENT
 * or its MANIFEST will not open again.
 *
 * Renaming a directory fails the same way an unlink does when a file inside it is held open, so
 * renaming each pack aside and straight back is a cheap, non-destructive probe for the same condition.
 *
 * @param {{name: string, deployed: string}[]} packs - The packs about to be replaced.
 */
async function assertPacksUnlocked(packs) {
    const locked = [];
    for (const pack of packs) {
        if (!(await pathExists(pack.deployed))) continue;
        const probe = `${pack.deployed}.deploy-probe`;
        try {
            await rename(pack.deployed, probe);
            await rename(probe, pack.deployed);
        } catch {
            locked.push(pack.name);
        }
    }

    if (locked.length) {
        console.error(
            `Cannot deploy: ${locked.join(", ")} ${locked.length === 1 ? "is" : "are"} locked, which means ` +
                `Foundry is running.\nClose Foundry and run this again. Nothing has been modified.`,
        );
        process.exit(1);
    }
}

if (!(await pathExists(DIST))) {
    console.error(`Build output not found at ${DIST}. Run "npm run build" first.`);
    process.exit(1);
}

// Only a forced deploy replaces packs that already exist; otherwise they are skipped untouched, and a
// pack that does not exist yet cannot be locked.
const packs = getPacks();
if (forcePacks) await assertPacksUnlocked(packs);

await ensureDir(DEPLOY_TARGET);

for (const file of ["module.json", "LICENSE", "README.md"]) {
    const source = path.join(DIST, file);
    if (await pathExists(source)) await copy(source, path.join(DEPLOY_TARGET, file), { overwrite: true });
}

for (const pack of packs) {
    if ((await pathExists(pack.deployed)) && !forcePacks) {
        console.log(`Skipped ${pack.name} (already deployed — pass --force-packs to overwrite)`);
        continue;
    }
    await remove(pack.deployed);
    await copy(pack.dist, pack.deployed);
    console.log(`Deployed ${pack.name}`);
}

console.log(`Copied ${MODULE.id} to ${DEPLOY_TARGET}`);
process.exit(0);
