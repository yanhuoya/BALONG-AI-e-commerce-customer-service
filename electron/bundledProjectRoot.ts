import path from 'node:path'

// Installed and isolated verification bundles sit directly below their resource root.
// A normal source build adds .local/build between the bundle and checkout root.
const bundleParent = typeof __dirname === 'string' ? path.dirname(__dirname) : process.cwd()
const onsiteFolder = path.dirname(bundleParent)
export const bundledProjectRoot =
  path.basename(bundleParent) === 'build' && path.basename(onsiteFolder) === '.local'
    ? path.dirname(onsiteFolder)
    : bundleParent
