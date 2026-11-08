import { type Role } from '@prisma/client';

/** Datos de ejemplo. Credenciales de PRUEBA, documentadas en el README. */

export const DEMO_RESTAURANT = {
  slug: 'el-fogon',
  name: 'El Fogón Ecuatoriano',
  legalName: 'El Fogón Ecuatoriano (demo)',
  // RUC de sociedad ficticio con dígito verificador válido.
  ruc: '0991234578001',
  address: 'Av. 9 de Octubre y Boyacá, Guayaquil',
  phone: '042345678',
} as const;

export interface SeedUser {
  key: 'dueno' | 'mesero1' | 'mesero2' | 'cocina' | 'parrilla' | 'cajero';
  name: string;
  role: Role;
  email?: string;
  password?: string;
  pin: string;
}

export const DEMO_USERS: SeedUser[] = [
  {
    key: 'dueno',
    name: 'María Fernanda Torres',
    role: 'DUENO',
    email: 'dueno@dogui.test',
    password: 'Dogui2026!',
    pin: '9999',
  },
  { key: 'mesero1', name: 'Carlos Mendoza', role: 'MESERO', pin: '1111' },
  { key: 'mesero2', name: 'Ana Lucía Vera', role: 'MESERO', pin: '2222' },
  { key: 'cocina', name: 'Jorge Cedeño', role: 'COCINA', pin: '3333' },
  { key: 'parrilla', name: 'Luis Parrales', role: 'COCINA', pin: '4444' },
  { key: 'cajero', name: 'Gabriela Ponce', role: 'CAJERO', pin: '5555' },
];

export const STATIONS = [
  { key: 'cocina', name: 'Cocina', sortOrder: 1 },
  { key: 'parrilla', name: 'Parrilla', sortOrder: 2 },
] as const;
export type StationKey = (typeof STATIONS)[number]['key'];

export const CATEGORIES = [
  'Sopas',
  'Entradas',
  'Platos fuertes',
  'Parrilla',
  'Mariscos',
  'Bebidas',
  'Postres',
] as const;
export type CategoryName = (typeof CATEGORIES)[number];

export interface SeedDish {
  name: string;
  category: CategoryName;
  station: StationKey;
  priceCents: number;
  description: string;
  ingredients: string[];
  /** Peso relativo de popularidad para el historial. */
  popularity: number;
}

export const DISHES: SeedDish[] = [
  {
    name: 'Encebollado',
    category: 'Sopas',
    station: 'cocina',
    priceCents: 550,
    popularity: 10,
    description: 'Sopa de albacora con yuca y cebolla curtida, servida con chifles y canguil.',
    ingredients: ['albacora', 'yuca', 'cebolla colorada', 'tomate', 'cilantro', 'limón', 'chifles'],
  },
  {
    name: 'Locro de papa',
    category: 'Sopas',
    station: 'cocina',
    priceCents: 450,
    popularity: 5,
    description: 'Crema de papa chola con queso fresco y aguacate.',
    ingredients: ['papa chola', 'queso fresco', 'leche', 'aguacate', 'achiote', 'cebolla blanca'],
  },
  {
    name: 'Caldo de gallina criolla',
    category: 'Sopas',
    station: 'cocina',
    priceCents: 550,
    popularity: 4,
    description: 'Caldo casero de gallina de campo con papa, yuca y cebollín.',
    ingredients: ['gallina criolla', 'papa', 'yuca', 'zanahoria', 'cebollín', 'cilantro'],
  },
  {
    name: 'Bolón de verde',
    category: 'Entradas',
    station: 'cocina',
    priceCents: 350,
    popularity: 8,
    description: 'Bola de verde majado con queso o chicharrón, acompañada de huevo frito.',
    ingredients: ['plátano verde', 'queso', 'chicharrón', 'mantequilla', 'huevo'],
  },
  {
    name: 'Empanadas de viento',
    category: 'Entradas',
    station: 'cocina',
    priceCents: 250,
    popularity: 4,
    description: 'Dos empanadas fritas rellenas de queso y espolvoreadas con azúcar.',
    ingredients: ['harina', 'queso fresco', 'cebolla blanca', 'azúcar'],
  },
  {
    name: 'Llapingachos',
    category: 'Platos fuertes',
    station: 'parrilla',
    priceCents: 750,
    popularity: 6,
    description:
      'Tortillas de papa con queso a la plancha, chorizo, huevo frito, aguacate y salsa de maní.',
    ingredients: ['papa', 'queso', 'chorizo', 'huevo', 'aguacate', 'salsa de maní', 'curtido'],
  },
  {
    name: 'Seco de pollo',
    category: 'Platos fuertes',
    station: 'cocina',
    priceCents: 750,
    popularity: 9,
    description:
      'Pollo guisado en salsa de naranjilla y cerveza, con arroz amarillo y maduro frito.',
    ingredients: ['pollo', 'naranjilla', 'cerveza', 'arroz', 'maduro', 'aguacate', 'cilantro'],
  },
  {
    name: 'Seco de chivo',
    category: 'Platos fuertes',
    station: 'cocina',
    priceCents: 950,
    popularity: 4,
    description: 'Chivo tierno guisado al estilo costeño, con arroz, maduro y aguacate.',
    ingredients: ['chivo', 'naranjilla', 'chicha', 'arroz', 'maduro', 'aguacate'],
  },
  {
    name: 'Bandera',
    category: 'Platos fuertes',
    station: 'cocina',
    priceCents: 1050,
    popularity: 6,
    description: 'Combinado de ceviche de camarón, guatita y seco de chivo con arroz.',
    ingredients: ['camarón', 'guatita', 'chivo', 'arroz', 'maní', 'cebolla curtida'],
  },
  {
    name: 'Guatita',
    category: 'Platos fuertes',
    station: 'cocina',
    priceCents: 700,
    popularity: 4,
    description: 'Mondongo en salsa de maní con papas, acompañado de arroz y aguacate.',
    ingredients: ['mondongo', 'maní', 'papa', 'leche', 'arroz', 'aguacate'],
  },
  {
    name: 'Fritada',
    category: 'Platos fuertes',
    station: 'cocina',
    priceCents: 850,
    popularity: 5,
    description: 'Cerdo frito en su propia grasa con mote, maduro, tostado y llapingacho.',
    ingredients: ['cerdo', 'mote', 'maduro', 'tostado', 'llapingacho', 'curtido'],
  },
  {
    name: 'Churrasco',
    category: 'Parrilla',
    station: 'parrilla',
    priceCents: 950,
    popularity: 8,
    description:
      'Lomo de res a la plancha con huevo frito, arroz, papas fritas, menestra y ensalada.',
    ingredients: ['lomo de res', 'huevo', 'arroz', 'papas fritas', 'menestra', 'aguacate'],
  },
  {
    name: 'Parrillada para dos',
    category: 'Parrilla',
    station: 'parrilla',
    priceCents: 2400,
    popularity: 4,
    description:
      'Carne de res, chuleta, pollo, chorizo y morcilla a la brasa con papas y ensalada.',
    ingredients: ['carne de res', 'chuleta de cerdo', 'pollo', 'chorizo', 'morcilla', 'papas'],
  },
  {
    name: 'Chuzos de carne',
    category: 'Parrilla',
    station: 'parrilla',
    priceCents: 400,
    popularity: 5,
    description: 'Dos pinchos de carne de res marinada a la brasa con maduro.',
    ingredients: ['carne de res', 'pimiento', 'cebolla', 'maduro', 'ají'],
  },
  {
    name: 'Pollo a la brasa (1/4)',
    category: 'Parrilla',
    station: 'parrilla',
    priceCents: 700,
    popularity: 6,
    description: 'Cuarto de pollo a la brasa con papas fritas, arroz y ensalada.',
    ingredients: ['pollo', 'papas fritas', 'arroz', 'ensalada', 'ají'],
  },
  {
    name: 'Ceviche de camarón',
    category: 'Mariscos',
    station: 'cocina',
    priceCents: 900,
    popularity: 8,
    description: 'Camarón en jugo de limón y naranja con tomate y cebolla, con chifles y canguil.',
    ingredients: ['camarón', 'limón', 'naranja', 'tomate', 'cebolla colorada', 'cilantro'],
  },
  {
    name: 'Encocado de pescado',
    category: 'Mariscos',
    station: 'cocina',
    priceCents: 1000,
    popularity: 4,
    description: 'Pescado en salsa de coco al estilo esmeraldeño, con arroz y patacones.',
    ingredients: ['corvina', 'leche de coco', 'pimiento', 'cilantro', 'arroz', 'patacones'],
  },
  {
    name: 'Jugo natural',
    category: 'Bebidas',
    station: 'cocina',
    priceCents: 200,
    popularity: 12,
    description: 'Jugo del día: mora, naranjilla, maracuyá o tomate de árbol.',
    ingredients: ['fruta de temporada', 'agua', 'azúcar'],
  },
  {
    name: 'Limonada',
    category: 'Bebidas',
    station: 'cocina',
    priceCents: 175,
    popularity: 7,
    description: 'Limonada natural con hierbaluisa.',
    ingredients: ['limón', 'hierbaluisa', 'agua', 'azúcar'],
  },
  {
    name: 'Higos con queso',
    category: 'Postres',
    station: 'cocina',
    priceCents: 350,
    popularity: 3,
    description: 'Higos en almíbar de panela con queso fresco.',
    ingredients: ['higos', 'panela', 'canela', 'queso fresco'],
  },
];

export const TABLES = Array.from({ length: 10 }, (_, i) => ({
  name: `Mesa ${i + 1}`,
  capacity: [2, 2, 4, 4, 4, 4, 6, 6, 4, 8][i]!,
  sortOrder: i + 1,
}));

export const FIRST_NAMES = [
  'José',
  'Luis',
  'Juan',
  'Carlos',
  'Andrés',
  'Diego',
  'Fernando',
  'Pedro',
  'Miguel',
  'Xavier',
  'María',
  'Ana',
  'Gabriela',
  'Daniela',
  'Karla',
  'Verónica',
  'Paola',
  'Jessica',
  'Rosa',
  'Lucía',
];
export const LAST_NAMES = [
  'Zambrano',
  'Mendoza',
  'Vera',
  'Cedeño',
  'Macías',
  'Moreira',
  'Alcívar',
  'Intriago',
  'Loor',
  'Andrade',
  'Castro',
  'Salazar',
  'Villacís',
  'Ponce',
  'Bravo',
  'Quiñónez',
  'Chávez',
  'Torres',
];
export const COMPANY_NAMES = [
  'Comercial del Litoral S.A.',
  'Distribuidora Costa Verde Cía. Ltda.',
  'Servicios Portuarios del Guayas S.A.',
];

export const CANCEL_REASONS_PENDING = ['El cliente cambió de opinión', 'Pedido duplicado'];
export const CANCEL_REASONS_PREPARING = [
  'El cliente se retiró',
  'Plato equivocado',
  'Demora excesiva',
  'Se acabó el ingrediente',
];
