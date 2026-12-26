import type { AssetCategory, MaterialAsset, PropAsset } from '../types/esn';

export const ASSET_CATEGORY_LABELS: Record<AssetCategory, string> = {
  everyday_props: 'Everyday Props',
  furniture_interiors: 'Furniture & Interiors',
  technology: 'Technology',
  nature: 'Nature',
  weather_atmosphere: 'Weather & Atmosphere',
  food_drink: 'Food & Drink',
  transport_city: 'Transport & City',
  story_symbols: 'Story Symbols',
  environment_kits: 'Environment Kits',
  surface_materials: 'Surface Materials',
  fx: 'FX & Lighting',
};

const baseProp = (
  partial: Partial<PropAsset> &
    Pick<PropAsset, 'id' | 'name' | 'category' | 'assetType' | 'proceduralRecipe'>
): PropAsset => ({
  tags: [],
  dimensions: { width: 64, height: 64 },
  nativeScale: 1,
  pivot: { x: 0.5, y: 0.5 },
  anchors: { center: { x: 0.5, y: 0.5 }, grip: { x: 0.5, y: 0.5 }, base: { x: 0.5, y: 1 } },
  contactPoint: { x: 0.5, y: 1 },
  layerDepth: 20,
  allowedTransforms: { translate: true, rotate: true, scale: true, flip: true },
  physics: { weight: 1, gravity: 980, bounce: 0.25, drag: 0.08, settleTolerance: 1.5 },
  compatibleProfiles: ['pixel', 'rigged2d', 'hybrid'],
  license: 'ESN Studio Built-in Procedural (CC0)',
  source: 'ESN Studio Core Pack',
  byteSize: 0,
  storageLocation: 'procedural',
  isPlaceholder: false,
  version: '1.0.0',
  validationStatus: 'verified',
  ...partial,
});

export const CORE_PROP_ASSETS: PropAsset[] = [
  // Everyday & Food/Drink
  baseProp({
    id: 'prop_ceramic_mug',
    name: 'Warm Ceramic Mug',
    category: 'food_drink',
    assetType: 'procedural',
    proceduralRecipe: 'mug_ceramic',
    tags: ['mug', 'coffee', 'drink', 'grab', 'starter'],
    dimensions: { width: 38, height: 34 },
    anchors: { grip: { x: 0.85, y: 0.52 }, base: { x: 0.45, y: 0.96 }, rim: { x: 0.45, y: 0.14 } },
    physics: { weight: 0.6, gravity: 980, bounce: 0.14, drag: 0.1, settleTolerance: 1.2 },
    layerDepth: 25,
  }),
  baseProp({
    id: 'prop_open_notebook',
    name: 'Open Notebook',
    category: 'everyday_props',
    assetType: 'procedural',
    proceduralRecipe: 'notebook',
    tags: ['book', 'notes', 'study', 'desk'],
    dimensions: { width: 68, height: 42 },
    physics: { weight: 0.5, gravity: 900, bounce: 0.08, drag: 0.14, settleTolerance: 1 },
  }),
  baseProp({
    id: 'prop_smartphone',
    name: 'Smartphone',
    category: 'technology',
    assetType: 'procedural',
    proceduralRecipe: 'phone',
    tags: ['phone', 'tech', 'message', 'glow'],
    dimensions: { width: 22, height: 36 },
    physics: { weight: 0.3, gravity: 980, bounce: 0.18, drag: 0.08, settleTolerance: 1 },
  }),
  baseProp({
    id: 'prop_backpack',
    name: 'Canvas Backpack',
    category: 'everyday_props',
    assetType: 'procedural',
    proceduralRecipe: 'bag',
    tags: ['bag', 'travel', 'school', 'carry'],
    dimensions: { width: 52, height: 60 },
    physics: { weight: 2.2, gravity: 980, bounce: 0.08, drag: 0.18, settleTolerance: 1.5 },
  }),
  baseProp({
    id: 'prop_water_bottle',
    name: 'Glass Water Bottle',
    category: 'food_drink',
    assetType: 'procedural',
    proceduralRecipe: 'bottle',
    tags: ['bottle', 'water', 'drink', 'glass'],
    dimensions: { width: 24, height: 52 },
    physics: { weight: 0.9, gravity: 980, bounce: 0.12, drag: 0.1, settleTolerance: 1.2 },
  }),

  // Furniture / Interiors
  baseProp({
    id: 'prop_wood_table',
    name: 'Low Wooden Side Table',
    category: 'furniture_interiors',
    assetType: 'procedural',
    proceduralRecipe: 'table_wood',
    tags: ['table', 'furniture', 'surface', 'starter'],
    dimensions: { width: 150, height: 76 },
    layerDepth: 8,
    physics: { weight: 10, gravity: 0, bounce: 0, drag: 0.5, settleTolerance: 1 },
    anchors: { surface: { x: 0.5, y: 0.06 }, base: { x: 0.5, y: 1.0 } },
  }),
  baseProp({
    id: 'prop_cozy_chair',
    name: 'Studio Stool Chair',
    category: 'furniture_interiors',
    assetType: 'procedural',
    proceduralRecipe: 'chair_wood',
    tags: ['chair', 'sit', 'furniture'],
    dimensions: { width: 58, height: 84 },
    layerDepth: 7,
  }),
  baseProp({
    id: 'prop_desk_lamp',
    name: 'Warm Desk Lamp',
    category: 'furniture_interiors',
    assetType: 'procedural',
    proceduralRecipe: 'lamp_desk',
    tags: ['lamp', 'light', 'cozy', 'room'],
    dimensions: { width: 54, height: 88 },
    layerDepth: 16,
  }),
  baseProp({
    id: 'prop_window_frame',
    name: 'Daylight Window',
    category: 'furniture_interiors',
    assetType: 'procedural',
    proceduralRecipe: 'window_day',
    tags: ['window', 'light', 'room', 'sky'],
    dimensions: { width: 164, height: 120 },
    layerDepth: 3,
  }),

  // Technology
  baseProp({
    id: 'prop_laptop',
    name: 'Open Laptop',
    category: 'technology',
    assetType: 'procedural',
    proceduralRecipe: 'laptop',
    tags: ['laptop', 'computer', 'work', 'screen'],
    dimensions: { width: 82, height: 54 },
  }),
  baseProp({
    id: 'prop_headphones',
    name: 'Over-Ear Headphones',
    category: 'technology',
    assetType: 'procedural',
    proceduralRecipe: 'headphones',
    tags: ['audio', 'music', 'headphones', 'tech'],
    dimensions: { width: 42, height: 42 },
  }),

  // Nature & Weather
  baseProp({
    id: 'prop_potted_plant',
    name: 'Potted Leaf Plant',
    category: 'nature',
    assetType: 'procedural',
    proceduralRecipe: 'plant_pot',
    tags: ['plant', 'nature', 'room', 'green'],
    dimensions: { width: 54, height: 86 },
    layerDepth: 12,
  }),
  baseProp({
    id: 'prop_cloud_soft',
    name: 'Floating Cloud',
    category: 'nature',
    assetType: 'procedural',
    proceduralRecipe: 'cloud',
    tags: ['cloud', 'sky', 'outdoor'],
    dimensions: { width: 120, height: 56 },
    layerDepth: 2,
  }),
  baseProp({
    id: 'fx_rain_curtain',
    name: 'Soft Rain Overlay',
    category: 'weather_atmosphere',
    assetType: 'effect',
    proceduralRecipe: 'fx_rain',
    tags: ['rain', 'weather', 'mood', 'fx'],
    dimensions: { width: 960, height: 540 },
    layerDepth: 45,
  }),
  baseProp({
    id: 'fx_light_rays',
    name: 'Diagonal Window Rays',
    category: 'weather_atmosphere',
    assetType: 'effect',
    proceduralRecipe: 'fx_rays',
    tags: ['light', 'sunbeam', 'warm', 'fx'],
    dimensions: { width: 420, height: 360 },
    layerDepth: 40,
  }),
  baseProp({
    id: 'fx_steam_wisps',
    name: 'Warm Steam Wisps',
    category: 'fx',
    assetType: 'effect',
    proceduralRecipe: 'fx_steam',
    tags: ['steam', 'coffee', 'warm', 'fx'],
    dimensions: { width: 32, height: 48 },
    layerDepth: 32,
  }),

  // Transport / City
  baseProp({
    id: 'prop_street_lamp',
    name: 'Evening Street Lamp',
    category: 'transport_city',
    assetType: 'procedural',
    proceduralRecipe: 'street_lamp',
    tags: ['street', 'city', 'lamp', 'night'],
    dimensions: { width: 52, height: 196 },
    layerDepth: 6,
  }),

  // Story Symbols
  baseProp({
    id: 'sym_heart',
    name: 'Warm Heart Symbol',
    category: 'story_symbols',
    assetType: 'procedural',
    proceduralRecipe: 'symbol_heart',
    tags: ['heart', 'love', 'care', 'symbol'],
    dimensions: { width: 36, height: 34 },
    layerDepth: 35,
  }),
  baseProp({
    id: 'sym_question',
    name: 'Question Mark Bubble',
    category: 'story_symbols',
    assetType: 'procedural',
    proceduralRecipe: 'symbol_question',
    tags: ['question', 'confused', 'symbol'],
    dimensions: { width: 36, height: 42 },
    layerDepth: 35,
  }),
  baseProp({
    id: 'sym_thought_cloud',
    name: 'Thought Cloud',
    category: 'story_symbols',
    assetType: 'procedural',
    proceduralRecipe: 'symbol_thought',
    tags: ['thought', 'idea', 'symbol'],
    dimensions: { width: 78, height: 54 },
    layerDepth: 34,
  }),
  baseProp({
    id: 'sym_heavy_weight',
    name: 'Emotional Weight Block',
    category: 'story_symbols',
    assetType: 'procedural',
    proceduralRecipe: 'symbol_weight',
    tags: ['weight', 'stress', 'metaphor', 'symbol'],
    dimensions: { width: 54, height: 48 },
    physics: { weight: 6, gravity: 1200, bounce: 0.05, drag: 0.25, settleTolerance: 1 },
    layerDepth: 26,
  }),

  // Environment Kits
  baseProp({
    id: 'env_cozy_room',
    name: 'Quiet Study Room',
    category: 'environment_kits',
    assetType: 'environment',
    proceduralRecipe: 'env_cozy_room',
    tags: ['room', 'interior', 'cozy', 'starter'],
    dimensions: { width: 960, height: 540 },
    layerDepth: 0,
  }),
  baseProp({
    id: 'env_cafe_corner',
    name: 'Warm Café Corner',
    category: 'environment_kits',
    assetType: 'environment',
    proceduralRecipe: 'env_cafe',
    tags: ['cafe', 'coffee', 'interior'],
    dimensions: { width: 960, height: 540 },
    layerDepth: 0,
  }),
  baseProp({
    id: 'env_evening_park',
    name: 'Quiet Park Walkway',
    category: 'environment_kits',
    assetType: 'environment',
    proceduralRecipe: 'env_park',
    tags: ['park', 'outdoor', 'evening'],
    dimensions: { width: 960, height: 540 },
    layerDepth: 0,
  }),
  baseProp({
    id: 'env_minimal_stage',
    name: 'Minimal Studio Stage',
    category: 'environment_kits',
    assetType: 'environment',
    proceduralRecipe: 'env_stage',
    tags: ['minimal', 'explainer', 'clean'],
    dimensions: { width: 960, height: 540 },
    layerDepth: 0,
  }),
];

export const CORE_MATERIAL_ASSETS: MaterialAsset[] = [
  {
    ...baseProp({
      id: 'mat_warm_wood',
      name: 'Warm Oak Grain',
      category: 'surface_materials',
      assetType: 'material',
      proceduralRecipe: 'mat_wood',
      tags: ['wood', 'warm', 'surface'],
    }),
    materialKind: 'wood',
    baseColor: '#7C5338',
    secondaryColor: '#5B3A24',
    roughness: 0.72,
    patternScale: 1,
  },
  {
    ...baseProp({
      id: 'mat_brushed_metal',
      name: 'Brushed Steel',
      category: 'surface_materials',
      assetType: 'material',
      proceduralRecipe: 'mat_metal',
      tags: ['metal', 'industrial', 'surface'],
    }),
    materialKind: 'metal',
    baseColor: '#6B7280',
    secondaryColor: '#4B5563',
    roughness: 0.35,
    patternScale: 1,
  },
  {
    ...baseProp({
      id: 'mat_frosted_glass',
      name: 'Soft Frosted Glass',
      category: 'surface_materials',
      assetType: 'material',
      proceduralRecipe: 'mat_glass',
      tags: ['glass', 'window', 'surface'],
    }),
    materialKind: 'glass',
    baseColor: '#93C5FD',
    secondaryColor: '#1E293B',
    roughness: 0.12,
    patternScale: 1,
  },
  {
    ...baseProp({
      id: 'mat_woven_fabric',
      name: 'Woven Linen Fabric',
      category: 'surface_materials',
      assetType: 'material',
      proceduralRecipe: 'mat_fabric',
      tags: ['fabric', 'soft', 'surface'],
    }),
    materialKind: 'fabric',
    baseColor: '#475569',
    secondaryColor: '#334155',
    roughness: 0.9,
    patternScale: 1,
  },
  {
    ...baseProp({
      id: 'mat_cream_paper',
      name: 'Notebook Paper',
      category: 'surface_materials',
      assetType: 'material',
      proceduralRecipe: 'mat_paper',
      tags: ['paper', 'journal', 'surface'],
    }),
    materialKind: 'paper',
    baseColor: '#E8E0CF',
    secondaryColor: '#CBC0AB',
    roughness: 0.85,
    patternScale: 1,
  },
  {
    ...baseProp({
      id: 'mat_slate_stone',
      name: 'Pixel Slate Tile',
      category: 'surface_materials',
      assetType: 'material',
      proceduralRecipe: 'mat_stone',
      tags: ['stone', 'pixel', 'floor', 'surface'],
    }),
    materialKind: 'pixel_texture',
    baseColor: '#2B3340',
    secondaryColor: '#1F2630',
    roughness: 0.8,
    patternScale: 2,
  },
  {
    ...baseProp({
      id: 'mat_amber_emissive',
      name: 'Warm Lamp Glow',
      category: 'surface_materials',
      assetType: 'material',
      proceduralRecipe: 'mat_emissive',
      tags: ['emissive', 'glow', 'amber', 'light'],
    }),
    materialKind: 'emissive',
    baseColor: '#E5A93C',
    secondaryColor: '#FDE68A',
    roughness: 0.1,
    patternScale: 1,
  },
];

export const ALL_CORE_ASSETS: PropAsset[] = [...CORE_PROP_ASSETS, ...CORE_MATERIAL_ASSETS];

export function deduplicateAssets(existing: PropAsset[], incoming: PropAsset[]): {
  added: PropAsset[];
  duplicates: Array<{ asset: PropAsset; reason: string }>;
} {
  const seenIds = new Set(existing.map((a) => a.id));
  const seenHashes = new Set(
    existing.map((a) => a.contentHash).filter((h): h is string => Boolean(h))
  );

  const added: PropAsset[] = [];
  const duplicates: Array<{ asset: PropAsset; reason: string }> = [];

  for (const item of incoming) {
    if (seenIds.has(item.id)) {
      duplicates.push({ asset: item, reason: `Duplicate ID "${item.id}"` });
      continue;
    }
    if (item.contentHash && seenHashes.has(item.contentHash)) {
      duplicates.push({ asset: item, reason: `Matching content hash (${item.contentHash.slice(0, 10)}…)` });
      continue;
    }
    seenIds.add(item.id);
    if (item.contentHash) seenHashes.add(item.contentHash);
    added.push(item);
  }

  return { added, duplicates };
}
