import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, test } from 'vitest';

const API_ROOT = join(process.cwd(), 'src/app/api');
const EXPLICIT_PUBLIC_EXCEPTIONS = new Set([
  'aldeias/[id]/GET', // GET público apenas quando activa e verificada.
  'aldeias/[id]/entrar/POST', // Entrada explícita numa aldeia pública.
]);

function routeFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const found: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) found.push(...routeFiles(full));
    else if (entry === 'route.ts') found.push(full);
  }
  return found;
}

function hasTenantGuard(source: string): boolean {
  return [
    /requireAldeiaAccess\s*\(/,
    /requirePermission\s*\([\s\S]{0,180}(?:aldeiaId|\bid\b)/,
    /user\.aldeiaId\s*!==?\s*(?:aldeiaId|id)\b/,
    /(?:aldeiaId|id)\s*!==?\s*user\.aldeiaId\b/,
    /aldeiaScopeDenied\s*\(/,
    /assertAldeiaAccess\s*\(/,
    /resolvePermissions\s*\(/,
    /checkPermission\s*\(/,
    /admins\.some\s*\(/,
    /userAldeiaRoles\s*:/,
    /isAdmin\s*\|\|\s*isSuperAdmin/,
  ].some((pattern) => pattern.test(source));
}

describe('No cross-tenant access in aldeia URL route handlers', () => {
  test('dynamic aldeia routes must declare a tenant or role guard (except documented public routes)', () => {
    const offenders: string[] = [];
    for (const file of routeFiles(API_ROOT)) {
      const rel = relative(API_ROOT, file).replaceAll('\\', '/');
      const segments = rel.split('/');
      const hasTenantParam = segments.some((segment) => segment === '[aldeiaId]' || segment === '[id]');
      if (!hasTenantParam || !/(?:aldeia|aldeias)/i.test(rel)) continue;
      const source = readFileSync(file, 'utf8');
      if (!/(?:aldeiaId|aldeia|admins|userAldeiaRoles)/i.test(source)) continue;

      const methods = [...source.matchAll(/export\s+async\s+function\s+(GET|POST|PUT|PATCH|DELETE)\b/g)];
      for (let index = 0; index < methods.length; index++) {
        const method = methods[index][1];
        const start = methods[index].index ?? 0;
        const end = index + 1 < methods.length ? (methods[index + 1].index ?? source.length) : source.length;
        const handler = source.slice(start, end);
        const exception = EXPLICIT_PUBLIC_EXCEPTIONS.has(rel.replace(/\/route\.ts$/, '') + '/' + method);
        if (!exception && !hasTenantGuard(handler)) offenders.push(rel + ' (' + method + ')');
      }
    }
    expect(offenders, 'Route handlers com aldeiaId dinâmico sem guard reconhecido').toEqual([]);
  });

  test('MANAGE_ALDEIA checks on dynamic tenant routes require an explicit tenant guard', () => {
    const offenders: string[] = [];
    for (const file of routeFiles(API_ROOT)) {
      const rel = relative(API_ROOT, file).replaceAll('\\', '/');
      const segments = rel.split('/');
      const hasTenantParam = segments.some((segment) => segment === '[aldeiaId]' || segment === '[id]');
      if (!hasTenantParam || !/(?:aldeia|aldeias)/i.test(rel)) continue;

      const source = readFileSync(file, 'utf8');
      const methods = [...source.matchAll(/export\s+async\s+function\s+(GET|POST|PUT|PATCH|DELETE)\b/g)];
      for (let index = 0; index < methods.length; index++) {
        const method = methods[index][1];
        const start = methods[index].index ?? 0;
        const end = index + 1 < methods.length ? (methods[index + 1].index ?? source.length) : source.length;
        const handler = source.slice(start, end);
        const checksDynamicTenantPermission =
          /requirePermission\s*\(\s*[^,]+,\s*['"]MANAGE_ALDEIA['"]\s*,\s*(?:id|aldeiaId)\b/.test(handler);
        if (checksDynamicTenantPermission && !/requireAldeiaAccess\s*\(/.test(handler)) {
          offenders.push(rel + ' (' + method + ')');
        }
      }
    }
    expect(offenders, 'MANAGE_ALDEIA com parâmetro dinâmico sem requireAldeiaAccess').toEqual([]);
  });

});
