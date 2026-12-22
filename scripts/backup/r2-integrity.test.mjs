import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { validateBackupManifest, validateR2Backup } from "./r2-integrity.mjs";
import { assessGfsPruneSafety } from "./gfs-prune-plan.mjs";
const bytes = Buffer.from("deterministic encrypted fixture bytes");
const sha = createHash("sha256").update(bytes).digest("hex");
const prefix = "backups/daily/2026-12-21/", manifestKey = `${prefix}manifest.json`;
const manifest = { manifest_version:"1.2", backup_date_utc:"2026-12-21", github_run_id:"123456", created_at:"2026-12-21T04:00:00Z", dump_table_counts:{}, dump_table_counts_approximate:true, dump_table_counts_pre_dump:true, dump_table_counts_captured_at:"2026-12-21T03:59:00Z", dump_table_counts_semantic:"approx_pre_dump_not_consistent_with_dump", export_table_counts:{}, export_table_counts_captured_at:{}, files:[{name:"database.dump.age",role:"primary",size_bytes:bytes.length,sha256:sha}] };
const manifestBytes = Buffer.from(JSON.stringify(manifest));
function makeClient({ objects, pages, getOverrides = {} } = {}) {
  const store = new Map(objects ?? [[manifestKey,manifestBytes],[`${prefix}database.dump.age`,bytes],[`${prefix}database.dump.age.sha256`,Buffer.from(sha+"  database.dump.age\n")]]);
  let pageIndex=0;
  return {
    async listObjectsV2() { if (pages) { const page=pages[pageIndex++]; if(page instanceof Error) throw page; return page; } return {objects:[...store.keys()].map(key=>({key})),isTruncated:false}; },
    async getObject({key}) { if(getOverrides[key] instanceof Error) throw getOverrides[key]; const body=Object.hasOwn(getOverrides,key)?getOverrides[key]:store.get(key); if(body===undefined) throw new Error("NoSuchKey"); return {body}; },
    async deleteObject(){throw new Error("delete must never be called");}, async putObject(){throw new Error("put must never be called");}
  };
}
const run=(client,extra={})=>validateR2Backup({client,bucket:"test-bucket",prefix,manifestKey,manifestBytes,...extra});
test("1. accepts the real v1.2 manifest structure",()=>assert.equal(validateBackupManifest(manifestBytes).manifest_version,"1.2"));
test("2. rejects malformed JSON",()=>assert.throws(()=>validateBackupManifest("{"),{code:"manifest_json_invalid"}));
test("3. rejects unsupported manifest versions",()=>assert.throws(()=>validateBackupManifest({...manifest,manifest_version:"9.0"}),{code:"manifest_version_unsupported"}));
test("4. rejects missing required fields",()=>{const {github_run_id,...incomplete}=manifest;assert.throws(()=>validateBackupManifest(incomplete),{code:"manifest_field_missing"});});
test("5. rejects missing R2 objects",async()=>assert.rejects(run(makeClient({objects:[[manifestKey,manifestBytes]]})),{code:"object_missing"}));
test("6. rejects incorrect object sizes",async()=>assert.rejects(run(makeClient({getOverrides:{[`${prefix}database.dump.age`]:Buffer.from("wrong size")}})),{code:"object_size_mismatch"}));
test("7. rejects incorrect content SHA-256",async()=>assert.rejects(run(makeClient({getOverrides:{[`${prefix}database.dump.age`]:Buffer.alloc(bytes.length,0x78)}})),{code:"object_hash_mismatch"}));
test("8. rejects duplicate manifest objects",()=>assert.throws(()=>validateBackupManifest({...manifest,files:[...manifest.files,manifest.files[0]]}),{code:"manifest_object_duplicate"}));
test("9. rejects unsafe object paths",()=>assert.throws(()=>validateBackupManifest({...manifest,files:[{...manifest.files[0],name:"../database.dump.age"}]}),{code:"manifest_object_name_unsafe"}));
test("10. follows complete paginated inventories",async()=>{const all=[manifestKey,`${prefix}database.dump.age`,`${prefix}database.dump.age.sha256`];const client=makeClient({pages:[{objects:[{key:all[0]}],isTruncated:true,nextContinuationToken:"page-2"},{objects:[{key:all[1]},{key:all[2]}],isTruncated:false}]});const result=await run(client);assert.equal(result.inventoryPages,2);assert.equal(result.status,"PASS");});
test("11. rejects truncated inventory without a continuation token",async()=>assert.rejects(run(makeClient({pages:[{objects:[],isTruncated:true}]})),{code:"inventory_pagination_incomplete"}));
test("12. treats network errors as validation failures without leaking details",async()=>{const client=makeClient({pages:[new Error("secret endpoint and credentials")]});await assert.rejects(run(client),e=>e.code==="inventory_network_error"&&!e.message.includes("credentials"));});
test("13. rejects malformed/partial inventory responses",async()=>assert.rejects(run(makeClient({pages:[{objects:[{key:`${prefix}x`}]}]})),{code:"inventory_response_invalid"}));
test("14. rejects corrupted object content",async()=>assert.rejects(run(makeClient({getOverrides:{[`${prefix}database.dump.age`]:Buffer.alloc(bytes.length,0x79)}})),{code:"object_hash_mismatch"}));
test("15. rejects empty inventory",async()=>assert.rejects(run(makeClient({objects:[[manifestKey,manifestBytes]]})),{code:"object_missing"}));
test("16. accepts a fully intact backup and checks bytes, size and sidecar",async()=>{const result=await run(makeClient());assert.equal(result.status,"PASS");assert.equal(result.objectsChecked,1);assert.equal(result.results[0].sha256,sha);});
test("17. validation path never invokes destructive or write methods",async()=>{let mutations=0;const client=makeClient();client.deleteObject=async()=>{mutations++;};client.putObject=async()=>{mutations++;};const result=await run(client);assert.equal(result.status,"PASS");assert.equal(mutations,0);});
test("18. successful integrity validation still cannot authorize pruning",async()=>{const result=await run(makeClient());assert.equal(result.deletionAuthorized,false);const assessment=assessGfsPruneSafety({enabled:true,manifestValid:true,objectsPresent:true,sizesVerified:true,hashesVerified:true,networkOk:true,inventoryComplete:true,latestRecoverable:true});assert.equal(assessment.deletionAuthorized,false);assert.ok(assessment.blockers.includes("race_safe_delete_protocol_not_implemented"));});
test("19. rejects an unexpected object under the backup prefix",async()=>{const client=makeClient({objects:[[manifestKey,manifestBytes],[`${prefix}database.dump.age`,bytes],[`${prefix}database.dump.age.sha256`,Buffer.from(sha+"  database.dump.age\n")],[`${prefix}untracked.bin`,Buffer.from("x")]]});await assert.rejects(run(client),{code:"inventory_unexpected_objects"});});
test("20. rejects a manifest whose date differs from its R2 prefix",async()=>assert.rejects(run(makeClient({objects:[["backups/daily/2026-12-20/manifest.json",manifestBytes]]}),{prefix:"backups/daily/2026-12-20/",manifestKey:"backups/daily/2026-12-20/manifest.json"}),{code:"scope_manifest_mismatch"}));

test("21. rejects a mismatched SHA-256 sidecar", async () => {
  const client = makeClient({ getOverrides: {
    [`${prefix}database.dump.age.sha256`]: Buffer.from("0".repeat(64) + "  database.dump.age\n"),
  } });
  await assert.rejects(run(client), { code: "sidecar_mismatch" });
});

test("22. rejects a repeated pagination token instead of looping", async () => {
  const page = { objects: [], isTruncated: true, nextContinuationToken: "repeat-token" };
  const client = makeClient({ pages: [page, page] });
  await assert.rejects(run(client), { code: "inventory_pagination_incomplete" });
});

test("23. rejects supplied manifest bytes that differ from the stored R2 manifest", async () => {
  const client = makeClient({ getOverrides: { [manifestKey]: Buffer.from(JSON.stringify({ ...manifest, github_run_id: "999" })) } });
  await assert.rejects(run(client), { code: "manifest_content_mismatch" });
});
