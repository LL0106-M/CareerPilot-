import { createHash } from 'node:crypto'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const assetsDirectory = join(process.cwd(), 'public', 'assets')
const optimizedAssets = [
  'bobo-idle-v1.webp',
  'careerpilot-landscape-v1.webp',
  'careerpilot-wordmark-v1.webp',
]

describe('first-load visual assets', () => {
  it('uses versioned WebP assets within a one megabyte combined budget', () => {
    const paths = optimizedAssets.map((name) => join(assetsDirectory, name))

    for (const path of paths) expect(existsSync(path), path).toBe(true)
    const totalBytes = paths.reduce((total, path) => total + statSync(path).size, 0)
    expect(totalBytes).toBeLessThan(1_000_000)
  })

  it('ships the registered Sylva living-green source byte-for-byte', () => {
    const registeredAssets = {
      'landing-pages/inner-green-3d.html': '69c3694bd63f44ef9f007ebe4dac57a83e4402e0cdf6b54dd10b96dd4f05e197',
      'landing-pages/inner-green-assets/three.min.js': '8a5f7249903b54d30f79f708699d2fed2d6a1d0741a4cd41377d1f01bb5a2271',
      'landing-pages/inner-green-assets/card-ecostove.jpg': '70ce084084902bc502f00c366405b661ecdff90dee95d363b36a6e146829e433',
      'landing-pages/inner-green-assets/card-ethos.jpg': '337627390f499b3ae272cec9e2f83c817694a82f42e1aa10a7b26a2c7d679dff',
      'landing-pages/inner-green-assets/lexend-latin.woff2': '1ec8f6ee2750554b4bc59ff0b507d316a82a7ba37e0e5bebc41d3bd9b9faad46',
    }

    for (const [relativePath, expectedHash] of Object.entries(registeredAssets)) {
      const path = join(process.cwd(), 'public', relativePath)
      expect(existsSync(path), path).toBe(true)
      expect(createHash('sha256').update(readFileSync(path)).digest('hex')).toBe(expectedHash)
    }
  })
})
