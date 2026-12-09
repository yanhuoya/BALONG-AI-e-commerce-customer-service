import { build } from 'esbuild'
import { desktopBuildOptions, developerPreloadOptions } from './electronBuildOptions.mjs'

await build(desktopBuildOptions())
await build(developerPreloadOptions())
