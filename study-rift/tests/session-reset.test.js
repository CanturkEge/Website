import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
const source=await readFile(new URL("../../shared-account/session-reset.js",import.meta.url),"utf8");
const {retireStudySession}=await import("data:text/javascript;base64,"+Buffer.from(source).toString("base64"));
test("retire only the old study auth keys without touching D&D and saves",()=>{
  const keys=new Set(["ege-notes-auth","ege-notes-auth-code-verifier","study-rift-auth-v1","study-rift-auth-v1-user","study-rift-auth-v2","dnd-auth","study-rift-save-example","notes-scratch-v2:example"]);
  const storage={removeItem:k=>keys.delete(k)};
  retireStudySession("notes",storage);
  assert.equal(keys.has("study-rift-auth-v1"),true);
  retireStudySession("rift",storage);
  assert.deepEqual([...keys],["study-rift-auth-v2","dnd-auth","study-rift-save-example","notes-scratch-v2:example"]);
});
