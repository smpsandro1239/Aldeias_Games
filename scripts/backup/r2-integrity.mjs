import { createHash } from "node:crypto";
const SUPPORTED_MANIFEST_VERSION = "1.2";
const SAFE_OBJECT_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*\.age$/;
const SHA256 = /^[a-f0-9]{64}$/;
function fail(code, message) { const error = new Error(message); error.code = code; throw error; }
function isPlainObject(value) { return value !== null && typeof value === "object" && !Array.isArray(value); }

export function validateBackupManifest(input) {
  let manifest;
  try { manifest = typeof input === "string" || Buffer.isBuffer(input) ? JSON.parse(input.toString()) : input; }
  catch { fail("manifest_json_invalid", "Manifest is not valid JSON"); }
  if (!isPlainObject(manifest)) fail("manifest_shape_invalid", "Manifest root must be an object");
  for (const field of ["manifest_version", "backup_date_utc", "github_run_id", "created_at", "files"]) {
    if (!Object.hasOwn(manifest, field)) fail("manifest_field_missing", `Required manifest field missing: ${field}`);
  }
  if (manifest.manifest_version !== SUPPORTED_MANIFEST_VERSION) fail("manifest_version_unsupported", `Unsupported manifest version: ${String(manifest.manifest_version)}`);
  if (typeof manifest.backup_date_utc !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(manifest.backup_date_utc) ||
      Number.isNaN(Date.parse(`${manifest.backup_date_utc}T00:00:00Z`)) ||
      new Date(`${manifest.backup_date_utc}T00:00:00Z`).toISOString().slice(0, 10) !== manifest.backup_date_utc) fail("manifest_date_invalid", "backup_date_utc must be a real YYYY-MM-DD date");
  if (typeof manifest.github_run_id !== "string" || !/^\d+$/.test(manifest.github_run_id)) fail("manifest_run_id_invalid", "github_run_id must be a numeric string");
  if (typeof manifest.created_at !== "string" || Number.isNaN(Date.parse(manifest.created_at))) fail("manifest_created_at_invalid", "created_at must be a valid timestamp");
  if (!Array.isArray(manifest.files) || manifest.files.length === 0) fail("manifest_files_invalid", "files must be a non-empty array");
  const names = new Set(), files = [];
  for (const entry of manifest.files) {
    if (!isPlainObject(entry)) fail("manifest_file_invalid", "Each files entry must be an object");
    for (const field of ["name", "role", "size_bytes", "sha256"]) if (!Object.hasOwn(entry, field)) fail("manifest_field_missing", `Required file field missing: ${field}`);
    if (typeof entry.name !== "string" || !SAFE_OBJECT_NAME.test(entry.name) || entry.name.includes("..") || entry.name.startsWith(".")) fail("manifest_object_name_unsafe", `Unsafe backup object name: ${String(entry.name)}`);
    if (names.has(entry.name)) fail("manifest_object_duplicate", `Duplicate backup object: ${entry.name}`);
    names.add(entry.name);
    if (!["primary", "auxiliary"].includes(entry.role)) fail("manifest_role_invalid", `Invalid role for ${entry.name}`);
    if (!Number.isSafeInteger(entry.size_bytes) || entry.size_bytes <= 0) fail("manifest_size_invalid", `Invalid size_bytes for ${entry.name}`);
    if (typeof entry.sha256 !== "string" || !SHA256.test(entry.sha256)) fail("manifest_sha256_invalid", `Invalid SHA-256 for ${entry.name}`);
    files.push({ name: entry.name, role: entry.role, size_bytes: entry.size_bytes, sha256: entry.sha256 });
  }
  const primaries = files.filter((entry) => entry.role === "primary");
  if (primaries.length !== 1 || primaries[0].name !== "database.dump.age") fail("manifest_primary_invalid", "Exactly one primary database.dump.age object is required");
  return { ...manifest, files };
}
async function bodyToBuffer(body) {
  if (Buffer.isBuffer(body)) return body;
  if (body instanceof Uint8Array) return Buffer.from(body);
  if (typeof body === "string") return Buffer.from(body);
  if (body && typeof body.transformToByteArray === "function") return Buffer.from(await body.transformToByteArray());
  if (body && typeof body[Symbol.asyncIterator] === "function") {
    const chunks = []; for await (const chunk of body) chunks.push(Buffer.from(chunk)); return Buffer.concat(chunks);
  }
  fail("object_body_invalid", "R2 getObject returned an unsupported or empty body");
}

/** Read-only adapter: listObjectsV2({bucket,prefix,continuationToken}) => {objects:[{key}],isTruncated,nextContinuationToken}; getObject({bucket,key}) => {body}. */
export async function validateR2Backup({ client, bucket, prefix, manifestKey, manifestBytes }) {
  if (!client || typeof client.listObjectsV2 !== "function" || typeof client.getObject !== "function") fail("client_invalid", "A read-only client with listObjectsV2 and getObject is required");
  if (typeof bucket !== "string" || !bucket || typeof prefix !== "string" || !/^backups\/daily\/\d{4}-\d{2}-\d{2}\/$/.test(prefix) || manifestKey !== `${prefix}manifest.json`) fail("scope_invalid", "Bucket and daily backup prefix/manifest key are invalid");
  let storedManifest;
  try {
    const stored = await client.getObject({ bucket, key: manifestKey });
    if (!stored || stored.body == null) fail("manifest_read_error", "R2 returned no manifest content");
    storedManifest = await bodyToBuffer(stored.body);
  } catch (error) {
    if (error.code) throw error;
    fail("manifest_read_error", "Unable to read manifest from R2");
  }
  if (manifestBytes != null && !storedManifest.equals(Buffer.isBuffer(manifestBytes) ? manifestBytes : Buffer.from(String(manifestBytes)))) {
    fail("manifest_content_mismatch", "Supplied manifest bytes do not match the stored R2 manifest");
  }
  const manifest = validateBackupManifest(storedManifest);
  if (prefix !== `backups/daily/${manifest.backup_date_utc}/`) fail("scope_manifest_mismatch", "R2 prefix date does not match manifest backup_date_utc");
  const expected = new Set([manifestKey]);
  for (const file of manifest.files) { expected.add(`${prefix}${file.name}`); expected.add(`${prefix}${file.name}.sha256`); }
  const inventory = new Set(), tokens = new Set();
  let continuationToken, pages = 0;
  try {
    do {
      const page = await client.listObjectsV2({ bucket, prefix, continuationToken }); pages += 1;
      if (!page || !Array.isArray(page.objects) || typeof page.isTruncated !== "boolean") fail("inventory_response_invalid", "R2 returned an incomplete list response");
      for (const item of page.objects) {
        if (!item || typeof item.key !== "string" || !item.key.startsWith(prefix)) fail("inventory_entry_invalid", "R2 inventory contains an invalid or out-of-prefix key");
        if (inventory.has(item.key)) fail("inventory_duplicate_key", `R2 inventory repeated key: ${item.key}`);
        inventory.add(item.key);
      }
      if (page.isTruncated) {
        const next = page.nextContinuationToken;
        if (typeof next !== "string" || !next || tokens.has(next)) fail("inventory_pagination_incomplete", "R2 pagination is truncated without a new continuation token");
        tokens.add(next); continuationToken = next;
      } else {
        if (page.nextContinuationToken != null) fail("inventory_response_invalid", "R2 returned a continuation token on a final page");
        continuationToken = undefined;
      }
    } while (continuationToken !== undefined);
  } catch (error) { if (error.code) throw error; fail("inventory_network_error", "R2 inventory request failed"); }
  const missing = [...expected].filter((key) => !inventory.has(key));
  const unexpected = [...inventory].filter((key) => !expected.has(key));
  if (missing.length) fail("object_missing", `Required R2 objects missing: ${missing.join(", ")}`);
  if (unexpected.length) fail("inventory_unexpected_objects", `Unexpected objects under backup prefix: ${unexpected.join(", ")}`);

  const results = [];
  for (const file of manifest.files) {
    const key = `${prefix}${file.name}`;
    let response;
    try { response = await client.getObject({ bucket, key }); }
    catch { fail("object_read_error", `Unable to read R2 object: ${file.name}`); }
    if (!response || response.body == null) fail("object_body_invalid", `R2 returned no content for ${file.name}`);
    const bytes = await bodyToBuffer(response.body), actualSize = bytes.byteLength;
    const actualSha256 = createHash("sha256").update(bytes).digest("hex");
    if (actualSize !== file.size_bytes) fail("object_size_mismatch", `Size mismatch for ${file.name}`);
    if (actualSha256 !== file.sha256) fail("object_hash_mismatch", `SHA-256 mismatch for ${file.name}`);
    let sidecar;
    try {
      const sidecarResponse = await client.getObject({ bucket, key: `${key}.sha256` });
      sidecar = (await bodyToBuffer(sidecarResponse?.body)).toString("utf8").trim();
    } catch { fail("sidecar_read_error", `Unable to read SHA-256 sidecar for ${file.name}`); }
    const [sidecarHash, sidecarName] = sidecar.split(/\s+/);
    if (sidecarHash !== file.sha256 || sidecarName !== file.name) fail("sidecar_mismatch", `SHA-256 sidecar mismatch for ${file.name}`);
    results.push({ key, sizeBytes: actualSize, sha256: actualSha256, status: "PASS" });
  }
  return { status: "PASS", manifestVersion: manifest.manifest_version, backupDateUtc: manifest.backup_date_utc, inventoryComplete: true, inventoryPages: pages, objectsChecked: results.length, results, unexpectedObjects: [], deletionAuthorized: false };
}
