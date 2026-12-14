import React from 'react';

/** Original vector previews for shovel and character cosmetics. */
export function CosmeticArt({ id }: { id: string }) {
  const shovel = id.startsWith('shovel_');
  const palette: Record<string, { main: string; light: string; dark: string }> = {
    shovel_basic:{main:'#9aa7b5',light:'#eef5fa',dark:'#46515e'}, shovel_gold:{main:'#e4b83f',light:'#fff0a1',dark:'#8a5716'},
    shovel_neon:{main:'#28e8ce',light:'#b4fff5',dark:'#087b78'}, shovel_ice:{main:'#9cddf5',light:'#f1ffff',dark:'#477eaa'},
    shovel_military:{main:'#718a43',light:'#c0cf82',dark:'#344421'}, shovel_lava:{main:'#e84a20',light:'#ffd07a',dark:'#692016'},
    shovel_crystal:{main:'#a98aff',light:'#f2eaff',dark:'#4a3c91'}, shovel_toxic:{main:'#85d92b',light:'#e4ff9a',dark:'#31551b'},
    shovel_galaxy:{main:'#754bd1',light:'#e5caff',dark:'#30205f'}, shovel_diamond:{main:'#a9f0ff',light:'#ffffff',dark:'#477f9b'},
    char_basic:{main:'#398ad7',light:'#a6d9ff',dark:'#17466f'}, char_camo:{main:'#718a43',light:'#c0cf82',dark:'#344421'},
    char_gold:{main:'#e7b83c',light:'#fff0a0',dark:'#805014'}, char_neon:{main:'#22d9c7',light:'#a5fff3',dark:'#087b83'},
  };
  const c = palette[id] || palette.shovel_basic;
  return <svg viewBox="0 0 100 100" role="img" aria-label={id}>
    <defs><linearGradient id={'g-'+id} x1="0" y1="0" x2="1" y2="1"><stop stopColor={c.light}/><stop offset=".48" stopColor={c.main}/><stop offset="1" stopColor={c.dark}/></linearGradient></defs>
    {shovel ? <g transform="rotate(28 50 50)"><rect x="45" y="8" width="10" height="61" rx="5" fill={'url(#g-'+id+')'} stroke={c.dark} strokeWidth="2"/><path d="M50 8 C35 8 31 18 34 29 L39 43 Q50 49 61 43 L66 29 C69 18 65 8 50 8Z" fill={'url(#g-'+id+')'} stroke={c.dark} strokeWidth="2.5"/><path d="M42 18 Q50 13 58 18" fill="none" stroke={c.light} strokeWidth="3" strokeLinecap="round"/><rect x="41" y="65" width="18" height="9" rx="4.5" fill={c.dark}/></g>
    : <g><path d="M23 88 Q25 61 39 55 L50 51 61 55 Q75 61 77 88Z" fill={'url(#g-'+id+')'} stroke={c.dark} strokeWidth="2.5"/><path d="M37 43 Q35 20 50 17 Q65 20 63 43 L59 55 41 55Z" fill={c.main} stroke={c.dark} strokeWidth="2.5"/><path d="M34 36 Q50 26 66 36 L63 42 Q50 38 37 42Z" fill={c.dark}/><path d="M41 47 Q50 52 59 47" fill="none" stroke={c.light} strokeWidth="3" strokeLinecap="round"/><path d="M43 65 L50 73 57 65" fill="none" stroke={c.light} strokeWidth="3" strokeLinecap="round"/><circle cx="44" cy="39" r="2" fill="#18212b"/><circle cx="56" cy="39" r="2" fill="#18212b"/></g>}
  </svg>;
}
