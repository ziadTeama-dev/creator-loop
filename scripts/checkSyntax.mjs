import { readdir } from "node:fs/promises";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const sourceDirectories = ["src", "public", "test", "scripts"];
const checkedFiles = [];

const collectSourceFiles = async (directory) => {
    const entries = await readdir(directory, { withFileTypes: true });

    for (const entry of entries) {
        const fullPath = path.join(directory, entry.name);

        if (entry.isDirectory()) {
            if (entry.name !== "node_modules") {
                await collectSourceFiles(fullPath);
            }
            continue;
        }

        if (entry.isFile() && /\.(?:mjs|js)$/.test(entry.name)) {
            checkedFiles.push(fullPath);
        }
    }
};

// Check every first-party JS module without executing browser-only code or connecting to services.
for (const directory of sourceDirectories) {
    await collectSourceFiles(path.join(projectRoot, directory));
}

let hasErrors = false;

for (const file of checkedFiles) {
    const result = spawnSync(process.execPath, ["--check", file], {
        cwd: projectRoot,
        stdio: "inherit"
    });

    if (result.status !== 0) {
        hasErrors = true;
    }
}

if (hasErrors) {
    console.error("JavaScript syntax checks failed.");
    process.exitCode = 1;
} else {
    console.log(`Syntax check passed for ${checkedFiles.length} JavaScript file(s).`);
}
