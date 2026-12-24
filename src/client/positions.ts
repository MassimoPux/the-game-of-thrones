/** Schematic map positions (x, y) on a 900 × 1480 board, roughly following Westeros. */
export const POS: Record<string, [number, number]> = {
  bear_island: [110, 190], wolfswood: [230, 240], last_hearth: [420, 110], karhold: [580, 150],
  winterfell: [380, 270], dreadfort: [530, 260], the_rills: [210, 370], barrowton: [320, 410],
  white_harbor: [480, 410], the_neck: [390, 510],
  orkmont: [90, 560], great_wyk: [50, 650], old_wyk: [150, 610], pyke: [100, 720], harlaw: [190, 690],
  seagard: [290, 590], the_twins: [400, 600], riverrun: [330, 710], harrenhal: [460, 730], maidenpool: [570, 700],
  sisterton: [730, 470], hearts_home: [570, 590], the_eyrie: [670, 560], ironoak: [740, 630], gulltown: [790, 720],
  banefort: [170, 800], golden_tooth: [280, 800], fair_isle: [70, 880], casterly_rock: [180, 900], crakehall: [240, 990],
  stokeworth: [540, 810], crackclaw_point: [660, 790], kings_landing: [560, 900], dragonstone: [790, 860], masseys_hook: [690, 950],
  new_barrel: [320, 1070], highgarden: [390, 1150], horn_hill: [430, 1250], oldtown: [270, 1280], the_arbor: [170, 1360],
  harvest_hall: [570, 1040], storms_end: [730, 1060], blackhaven: [550, 1160], rainwood: [690, 1180], tarth: [830, 1130],
  skyreach: [450, 1340], yronwood: [590, 1290], starfall: [350, 1410], godsgrace: [560, 1410], sunspear: [730, 1400],
};
export const STRAITS = [['fair_isle', 'casterly_rock'], ['tarth', 'storms_end'], ['the_arbor', 'oldtown']];
