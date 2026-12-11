const { execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");

function findRcedit(projectDir) {
  const localTool = path.join(projectDir, "build", "tools", "rcedit-x64.exe");
  if (fs.existsSync(localTool)) return localTool;

  const cacheRoot = path.join(
    process.env.LOCALAPPDATA || "",
    "electron-builder",
    "Cache",
    "winCodeSign"
  );
  if (fs.existsSync(cacheRoot)) {
    for (const dir of fs.readdirSync(cacheRoot)) {
      const candidate = path.join(cacheRoot, dir, "rcedit-x64.exe");
      if (fs.existsSync(candidate)) return candidate;
    }
  }
  throw new Error("rcedit-x64.exe not found in build/tools or electron-builder cache");
}

exports.default = async function afterPack(context) {
  if (context.electronPlatformName !== "win32") return;

  const projectDir = context.packager.projectDir;
  const productFilename = context.packager.appInfo.productFilename;
  const exePath = path.join(context.appOutDir, `${productFilename}.exe`);
  const icoPath = path.join(projectDir, "build", "icon.ico");

  if (!fs.existsSync(exePath)) {
    throw new Error(`Target executable not found: ${exePath}`);
  }
  if (!fs.existsSync(icoPath)) {
    throw new Error(`Icon file not found: ${icoPath}`);
  }

  const rcedit = findRcedit(projectDir);
  console.log(`  • embedding FanDuck icon & metadata into ${exePath}`);
  execFileSync(
    rcedit,
    [
      exePath,
      "--set-icon",
      icoPath,
      "--set-version-string",
      "ProductName",
      "FanDuck AI",
      "--set-version-string",
      "FileDescription",
      "FanDuck AI - Local AI Studio",
      "--set-version-string",
      "CompanyName",
      "FanDuck",
      "--set-version-string",
      "LegalCopyright",
      "Copyright (C) 2026 FanDuck",
      "--set-file-version",
      "1.0.2",
      "--set-product-version",
      "1.0.2",
    ],
    { stdio: "inherit" }
  );
};
