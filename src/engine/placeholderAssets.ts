import type { Project, PropAsset } from '../types/esn';

/** Adds a simple stand-in for every prop that has no artwork, so it stays visible. */
export function withPlaceholderAssets(assets: PropAsset[], project: Project): PropAsset[] {
  const byId = new Map(assets.map((a) => [a.id, a]));
  const template = assets[0];
  for (const scene of project.scenes) {
    for (const prop of scene.props) {
      if (byId.has(prop.assetId) || !template) continue;
      byId.set(prop.assetId, {
        ...template,
        id: prop.assetId,
        name: prop.label,
        tags: ['placeholder'],
        proceduralRecipe: 'placeholder',
        dataUrl: undefined,
        opfsKey: undefined,
        contentHash: undefined,
        dimensions: { width: 56, height: 56 },
        nativeScale: 1,
      });
    }
  }
  return [...byId.values()];
}
