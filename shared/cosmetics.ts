export type CosmeticCategory = 'shovel' | 'character' | 'background';
export interface Cosmetic {
  id: string; category: CosmeticCategory; price: number; icon: string;
  nameKey: string; descriptionKey: string; bonusPercent?: number; rarity?: 'common'|'rare'|'epic'|'legendary'|'mythic';
}
export const COSMETICS: Cosmetic[] = [
  { id: 'shovel_basic', category: 'shovel', price: 0, icon: '🪏', nameKey: 'skin_shovel_basic', descriptionKey: 'skin_shovel_basic_d', bonusPercent: 0 , rarity: 'common'},
  { id: 'shovel_gold', category: 'shovel', price: 1000, icon: '🥇', nameKey: 'skin_shovel_gold', descriptionKey: 'skin_shovel_gold_d', bonusPercent: 25 , rarity: 'rare'},
  { id: 'shovel_neon', category: 'shovel', price: 2500, icon: '💚', nameKey: 'skin_shovel_neon', descriptionKey: 'skin_shovel_neon_d', bonusPercent: 35 , rarity: 'rare'},
  { id: 'shovel_ice', category: 'shovel', price: 5000, icon: '❄️', nameKey: 'skin_shovel_ice', descriptionKey: 'skin_shovel_ice_d', bonusPercent: 45 , rarity: 'epic'},
  { id: 'shovel_military', category: 'shovel', price: 7500, icon: '🪖', nameKey: 'skin_shovel_military', descriptionKey: 'skin_shovel_military_d', bonusPercent: 50 , rarity: 'epic'},
  { id: 'shovel_lava', category: 'shovel', price: 10000, icon: '🌋', nameKey: 'skin_shovel_lava', descriptionKey: 'skin_shovel_lava_d', bonusPercent: 60 , rarity: 'epic'},
  { id: 'shovel_crystal', category: 'shovel', price: 15000, icon: '💎', nameKey: 'skin_shovel_crystal', descriptionKey: 'skin_shovel_crystal_d', bonusPercent: 70 , rarity: 'legendary'},
  { id: 'shovel_toxic', category: 'shovel', price: 20000, icon: '☣️', nameKey: 'skin_shovel_toxic', descriptionKey: 'skin_shovel_toxic_d', bonusPercent: 80 , rarity: 'legendary'},
  { id: 'shovel_galaxy', category: 'shovel', price: 30000, icon: '🌌', nameKey: 'skin_shovel_galaxy', descriptionKey: 'skin_shovel_galaxy_d', bonusPercent: 100 , rarity: 'mythic'},
  { id: 'shovel_diamond', category: 'shovel', price: 50000, icon: '👑', nameKey: 'skin_shovel_diamond', descriptionKey: 'skin_shovel_diamond_d', bonusPercent: 150 , rarity: 'mythic'},

  { id: 'bg_basic', category: 'background', price: 0, icon: '🌿', nameKey: 'bg_basic', descriptionKey: 'bg_basic_d' },
  { id: 'bg_cosmos', category: 'background', price: 2000, icon: '🌌', nameKey: 'bg_cosmos', descriptionKey: 'bg_cosmos_d', bonusPercent: 5 },
  { id: 'bg_city', category: 'background', price: 3000, icon: '🌆', nameKey: 'bg_city', descriptionKey: 'bg_city_d', bonusPercent: 10 },
  { id: 'bg_lava', category: 'background', price: 4000, icon: '🌋', nameKey: 'bg_lava', descriptionKey: 'bg_lava_d', bonusPercent: 15 },
  { id: 'bg_winter', category: 'background', price: 4500, icon: '❄️', nameKey: 'bg_winter', descriptionKey: 'bg_winter_d', bonusPercent: 20 },
  { id: 'bg_neon', category: 'background', price: 5000, icon: '💜', nameKey: 'bg_neon', descriptionKey: 'bg_neon_d', bonusPercent: 25 },
  { id: 'bg_forest', category: 'background', price: 6000, icon: '🌲', nameKey: 'bg_forest', descriptionKey: 'bg_forest_d', bonusPercent: 30 },
  { id: 'bg_ocean', category: 'background', price: 8000, icon: '🌊', nameKey: 'bg_ocean', descriptionKey: 'bg_ocean_d', bonusPercent: 35 },
  { id: 'bg_cyberpunk', category: 'background', price: 10000, icon: '🏙️', nameKey: 'bg_cyberpunk', descriptionKey: 'bg_cyberpunk_d', bonusPercent: 40 },
  { id: 'bg_galaxy', category: 'background', price: 15000, icon: '🌠', nameKey: 'bg_galaxy', descriptionKey: 'bg_galaxy_d', bonusPercent: 45 },
  { id: 'bg_gold', category: 'background', price: 25000, icon: '👑', nameKey: 'bg_gold', descriptionKey: 'bg_gold_d', bonusPercent: 50 },

  // Temporary event catalog; ownership is permanent, but purchases are accepted only while the event is active.
  { id: 'event_knife', category: 'shovel', price: 1488, icon: '🔪', nameKey: 'event_knife', descriptionKey: 'event_item_d', bonusPercent: 50 },
  { id: 'event_character', category: 'character', price: 1488, icon: '🧍', nameKey: 'event_character', descriptionKey: 'event_item_d', bonusPercent: 50 },
  { id: 'event_background', category: 'background', price: 14888, icon: '🖼️', nameKey: 'event_background', descriptionKey: 'event_item_d', bonusPercent: 50 },
];
