export type CosmeticCategory = 'shovel' | 'character';
export interface Cosmetic { id: string; category: CosmeticCategory; price: number; icon: string; nameKey: string; descriptionKey: string; }
export const COSMETICS: Cosmetic[] = [
  { id: 'shovel_basic', category: 'shovel', price: 0, icon: '🪵', nameKey: 'skin_shovel_basic', descriptionKey: 'skin_shovel_basic_d' },
  { id: 'shovel_gold', category: 'shovel', price: 120, icon: '🥇', nameKey: 'skin_shovel_gold', descriptionKey: 'skin_shovel_gold_d' },
  { id: 'shovel_neon', category: 'shovel', price: 250, icon: '💚', nameKey: 'skin_shovel_neon', descriptionKey: 'skin_shovel_neon_d' },
  { id: 'shovel_ice', category: 'shovel', price: 400, icon: '🧊', nameKey: 'skin_shovel_ice', descriptionKey: 'skin_shovel_ice_d' },
  { id: 'char_basic', category: 'character', price: 0, icon: '🧑', nameKey: 'skin_char_basic', descriptionKey: 'skin_char_basic_d' },
  { id: 'char_camo', category: 'character', price: 150, icon: '🪖', nameKey: 'skin_char_camo', descriptionKey: 'skin_char_camo_d' },
  { id: 'char_gold', category: 'character', price: 300, icon: '👑', nameKey: 'skin_char_gold', descriptionKey: 'skin_char_gold_d' },
  { id: 'char_neon', category: 'character', price: 450, icon: '⚡', nameKey: 'skin_char_neon', descriptionKey: 'skin_char_neon_d' },
];
