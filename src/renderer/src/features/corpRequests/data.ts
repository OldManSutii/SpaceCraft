import type { CorpRequestDef, LocationDef } from './types'

// Item/reward data is manually sourced from Stephen's own in-game screenshots
// — never fabricated. New requests must come from the user. 'RP' reward
// label = repeatable, 'LP' = weekly (the default). Duplicate-looking
// requests reappearing in a new location get merged into that request's
// `locations` array rather than creating a new row.
export const REQUESTS: CorpRequestDef[] = [
  {
    id: 'magnetic',
    title: 'Magnetic Materials',
    color: 'var(--violet)',
    active: false,
    locations: ['helicon'],
    items: [
      { id: 'm1', name: 'Elmerium Engine', needed: 15 },
      { id: 'm2', name: 'Magnetic Coil', needed: 1500 },
      { id: 'm3', name: 'Wire', needed: 2000 },
      { id: 'm4', name: 'Nut and Bolt', needed: 2000 }
    ]
  },
  {
    id: 'steel',
    title: 'Steel Materials',
    color: 'var(--steel)',
    active: false,
    locations: ['helicon'],
    items: [
      { id: 's1', name: 'Small Steel Part Casing', needed: 2 },
      { id: 's2', name: 'Structural Beam', needed: 400 },
      { id: 's3', name: 'Steel Ingot', needed: 1000 },
      { id: 's4', name: 'Nut and Bolt', needed: 5000 }
    ]
  },
  {
    id: 'xenic',
    title: 'Xenic Fluids',
    color: 'var(--teal)',
    active: false,
    locations: ['helicon'],
    items: [
      { id: 'x1', name: 'Xenic Oil Bottle', needed: 100 },
      { id: 'x2', name: 'Ethanol Bottle', needed: 200 },
      { id: 'x3', name: 'Thermal Paste Bottle', needed: 200 }
    ]
  },
  {
    id: 'unbending',
    title: 'Unbending Materials',
    color: 'var(--rose)',
    active: false,
    locations: ['helicon'],
    level: 4,
    rewards: { currency: 65875, tokens: 500, xp: 314 },
    items: [
      { id: 'u1', name: 'Solid Frame Casing', needed: 3 },
      { id: 'u2', name: 'Small Solid Frame Casing', needed: 20 },
      { id: 'u3', name: 'Unbending Beam', needed: 100 },
      { id: 'u4', name: 'Heavy-Duty Beam', needed: 800 }
    ]
  },
  {
    id: 'steel2',
    title: 'Steel Materials',
    color: 'var(--steel)',
    active: true,
    locations: ['helicon'],
    level: 2,
    rewards: { currency: 14758, tokens: 60, xp: 26 },
    items: [
      { id: 'st2a', name: 'Small Steel Part Casing', needed: 2 },
      { id: 'st2b', name: 'Structural Beam', needed: 400 },
      { id: 'st2c', name: 'Steel Ingot', needed: 1000 },
      { id: 'st2d', name: 'Nut and Bolt', needed: 5000 }
    ]
  },
  {
    id: 'elmerium',
    title: 'Elmerium Materials',
    color: 'var(--indigo)',
    active: true,
    locations: ['helicon'],
    level: 3,
    rewards: { currency: 26975, tokens: 200, xp: 128 },
    items: [
      { id: 'elm1', name: 'Confinement Chamber', needed: 60 },
      { id: 'elm2', name: 'Monomagnetic Sheet', needed: 1000 },
      { id: 'elm3', name: 'Elmerium Core', needed: 1000 }
    ]
  },
  {
    id: 'mechbatteries',
    title: 'Mechanical Batteries',
    color: 'var(--amber)',
    active: true,
    locations: ['helicon'],
    level: 2,
    rewards: { currency: 14657, tokens: 60, xp: 26 },
    items: [
      { id: 'mb1', name: 'Flywheel Battery', needed: 50 },
      { id: 'mb2', name: 'Motor', needed: 300 },
      { id: 'mb3', name: 'Concrete', needed: 1000 }
    ]
  },
  {
    id: 'thermalsheets',
    title: 'Thermal Sheets',
    color: 'var(--rose)',
    active: true,
    locations: ['helicon'],
    repeatable: true,
    level: 2,
    rewards: { currency: 2325, tokens: 3, tokenLabel: 'RP', xp: 8 },
    items: [{ id: 'ts1', name: 'Thermal Sheet', needed: 300 }]
  },
  {
    id: 'strongmetalsheets',
    title: 'Strong Metal Sheets',
    color: 'var(--steel)',
    active: true,
    locations: ['helicon'],
    repeatable: true,
    level: 2,
    rewards: { currency: 4000, tokens: 3, tokenLabel: 'RP', xp: 9 },
    items: [{ id: 'sms1', name: 'Strong Metal Sheet', needed: 400 }]
  },
  {
    id: 'smallmodulekits',
    title: 'Small Module Kits',
    color: 'var(--violet)',
    active: true,
    locations: ['helicon'],
    repeatable: true,
    level: 3,
    rewards: { currency: 4813, tokens: 20, tokenLabel: 'RP', xp: 39 },
    items: [{ id: 'smk1', name: 'Small Module Kit', needed: 100 }]
  },
  {
    id: 'mercurybottles',
    title: 'Mercury Bottles',
    color: 'var(--indigo)',
    active: true,
    locations: ['helicon'],
    repeatable: true,
    level: 4,
    rewards: { currency: 35250, tokens: 200, tokenLabel: 'RP', xp: 136 },
    items: [{ id: 'merc1', name: 'Mercury Bottle', needed: 300 }]
  },
  {
    id: 'advstorages',
    title: 'Advanced Storages',
    color: 'var(--teal)',
    active: true,
    locations: ['ur'],
    level: 4,
    rewards: { currency: 71688, tokens: 500, xp: 333 },
    items: [
      { id: 'as1', name: 'Large Cargo Hold', needed: 3 },
      { id: 'as2', name: 'Medium Liquid Tank', needed: 10 },
      { id: 'as3', name: 'Hydraulic Actuator', needed: 50 }
    ]
  },
  {
    id: 'btitanium2',
    title: 'B-Titanium Materials',
    color: 'var(--amber)',
    active: true,
    locations: ['helicon', 'ur'],
    level: 3,
    rewards: { currency: 24375, tokens: 200, xp: 120 },
    items: [
      { id: 'bt2a', name: 'Titanium Part Casing', needed: 5 },
      { id: 'bt2b', name: 'Small Titanium Part Casing', needed: 7 },
      { id: 'bt2c', name: 'Heavy-Duty Beam', needed: 200 },
      { id: 'bt2d', name: 'Structural Beam', needed: 400 }
    ]
  },
  {
    id: 'btitaniumingots',
    title: 'B-Titanium Ingots',
    color: 'var(--violet)',
    active: true,
    locations: ['ur', 'nemea'],
    repeatable: true,
    level: 2,
    rewards: { currency: 6177, tokens: 3, tokenLabel: 'RP', xp: 11 },
    items: [{ id: 'bti1', name: 'B-Titanium Ingot', needed: 180 }]
  },
  {
    id: 'microchips',
    title: 'Microchips',
    color: 'var(--indigo)',
    active: true,
    locations: ['ur'],
    repeatable: true,
    level: 3,
    rewards: { currency: 5025, tokens: 20, tokenLabel: 'RP', xp: 39 },
    items: [{ id: 'mc1', name: 'Microchip', needed: 2000 }]
  },
  {
    id: 'smallsteelcasings',
    title: 'Small Steel Casings',
    color: 'var(--steel)',
    active: true,
    locations: ['ur'],
    repeatable: true,
    level: 4,
    rewards: { currency: 76875, tokens: 200, tokenLabel: 'RP', xp: 250 },
    items: [{ id: 'ssc1', name: 'Small Steel Part Casing', needed: 200 }]
  },
  {
    id: 'supporthardware',
    title: 'Support Hardware',
    color: 'var(--rose)',
    active: true,
    locations: ['ur', 'nemea'],
    repeatable: true,
    level: 3,
    rewards: { currency: 8520, tokens: 20, tokenLabel: 'RP', xp: 47 },
    items: [{ id: 'sh1', name: 'Support Hardware', needed: 160 }]
  },
  {
    id: 'mercurybottles2',
    title: 'Mercury Bottles',
    color: 'var(--indigo)',
    active: true,
    locations: ['ur', 'nemea'],
    repeatable: true,
    level: 4,
    rewards: { currency: 52875, tokens: 200, tokenLabel: 'RP', xp: 183 },
    items: [{ id: 'merc2', name: 'Mercury Bottle', needed: 300 }]
  },
  {
    id: 'smalltitaniumcasings2',
    title: 'Small Titanium Casings',
    color: 'var(--amber)',
    active: true,
    locations: ['ur', 'nemea'],
    repeatable: true,
    level: 5,
    rewards: { currency: 110625, tokens: 300, tokenLabel: 'RP', xp: 349 },
    items: [{ id: 'stc1', name: 'Small Titanium Part Casing', needed: 100 }]
  },
  {
    id: 'crystallinefocuser',
    title: 'Crystalline Focuser',
    color: 'var(--teal)',
    active: true,
    locations: ['syracuse'],
    repeatable: true,
    level: 3,
    rewards: { currency: 8663, tokens: 30, tokenLabel: 'RP', xp: 47 },
    items: [{ id: 'cf1', name: 'Crystalline Focuser', needed: 250 }]
  },
  {
    id: 'cartpushers',
    title: 'Cart Pushers',
    color: 'var(--rose)',
    active: true,
    locations: ['raqmu'],
    repeatable: true,
    level: 4,
    rewards: { currency: 37800, tokens: 200, tokenLabel: 'RP', xp: 142 },
    items: [{ id: 'cp1', name: '"Cart Pusher" Thruster', needed: 80 }]
  },
  {
    id: 'cargoholds',
    title: 'Cargo Holds',
    color: 'var(--violet)',
    active: true,
    locations: ['raqmu'],
    repeatable: true,
    level: 2,
    rewards: { currency: 4200, tokens: 3, tokenLabel: 'RP', xp: 9 },
    items: [{ id: 'ch1', name: 'Cargo Hold', needed: 5 }]
  }
]

export const LOCATIONS: LocationDef[] = [
  { id: 'helicon', label: 'Helicon' },
  { id: 'ur', label: 'Ur' },
  { id: 'syracuse', label: 'Syracuse' },
  { id: 'raqmu', label: 'Raqmu' },
  { id: 'nemea', label: 'Nemea' }
]
