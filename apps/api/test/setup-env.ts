import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseEnv } from 'node:util';

// Carga el .env de la raíz del monorepo para los tests. Se asigna a mano porque Jest le da a cada
// archivo de test su propia copia de process.env (process.loadEnvFile escribiría en otra).
const envFile = resolve(__dirname, '../../../.env');
if (existsSync(envFile)) {
  const vars = parseEnv(readFileSync(envFile, 'utf8'));
  for (const [key, value] of Object.entries(vars)) {
    if (process.env[key] === undefined) process.env[key] = value;
  }
}
