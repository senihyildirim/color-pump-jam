// Shared constants for Color Pump Jam.

export const COLORS = {
  blue: '#2f93ff',
  green: '#4fd032',
  yellow: '#ffc21a',
  pink: '#ff4f9f',
  purple: '#a258ff',
  orange: '#ff8426',
};

export const COLOR_LABELS = {
  blue: 'BLUE',
  green: 'GREEN',
  yellow: 'YELLOW',
  pink: 'PINK',
  purple: 'PURPLE',
  orange: 'ORANGE',
};

// Bottles pump from these slots under the board.
export const SLOTS = 5;

export const STORAGE_KEY = 'colorpumpjam.save.v1';
export const START_COINS = 500;

// World sizes, in board cells. The board stands upright: x runs right, y runs
// up and z comes out of the board toward the player.
export const TANK_DEPTH = 0.5; // how far a tank's rim stands out from the board
export const RIM = 0.11; // thickness of a tank's coloured rim
export const WATER_Z0 = 0.07;
export const WATER_Z1 = 0.4;

export const BOTTLE_W = 0.88;
export const BOTTLE_D = 0.56;
export const BOTTLE_BODY_H = 0.86;
export const BOTTLE_H = 1.22; // body, neck and cap
export const BOTTLE_Z = 0.62; // bottles stand this far in front of the board
