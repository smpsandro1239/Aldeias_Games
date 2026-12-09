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


type ExportedMethod = { method: string; handler: string; alias: boolean };

function exportedMethodBodies(source: string): ExportedMethod[] {
  const declarations = new Map<string, { bodyStart: number; bodyEnd: number }>();
  const declarationRe = /(?:export\s+)?async\s+function\s+(\w+)\s*\(/g;
  let declaration: RegExpExecArray | null;
  while ((declaration = declarationRe.exec(source)) !== null) {
    // Route handlers in this codebase enter their executable body at the try block.
    const tryIndex = source.indexOf('\n  try {', declaration.index);
    if (tryIndex < 0) continue;
    const open = source.indexOf('{', tryIndex);
    let depth = 1;
    let cursor = open + 1;
    while (cursor < source.length && depth > 0) {
      if (source[cursor] === '{') depth++;
      else if (source[cursor] === '}') depth--;
      cursor++;
    }
    declarations.set(declaration[1], { bodyStart: open + 1, bodyEnd: cursor - 1 });
  }
  const methods: ExportedMethod[] = [];
  const directRe = /export\s+async\s+function\s+(GET|POST|PUT|PATCH|DELETE)\b/g;
  let direct: RegExpExecArray | null;
  while ((direct = directRe.exec(source)) !== null) {
    const d = declarations.get(direct[1]);
    if (d) methods.push({ method: direct[1], handler: source.slice(d.bodyStart, d.bodyEnd), alias: false });
  }
  const aliasRe = /\bexport\s*\{\s*(\w+)\s+as\s+(GET|POST|PUT|PATCH|DELETE)\s*\}/g;
  let alias: RegExpExecArray | null;
  while ((alias = aliasRe.exec(source)) !== null) {
    const d = declarations.get(alias[1]);
    if (d) methods.push({ method: alias[2], handler: source.slice(d.bodyStart, d.bodyEnd), alias: true });
  }
  return methods;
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

      for (const { method, handler, alias } of exportedMethodBodies(source)) {
        const exception = !alias && EXPLICIT_PUBLIC_EXCEPTIONS.has(rel.replace(/\/route\.ts$/, '') + '/' + method);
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
      for (const { method, handler } of exportedMethodBodies(source)) {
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
