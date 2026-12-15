// A one-time browser-session reset for the two study apps. Never clear origin storage.
const OLD_KEYS={
  notes:["ege-notes-auth","ege-notes-auth-code-verifier","ege-notes-auth-user"],
  rift:["study-rift-auth-v1","study-rift-auth-v1-code-verifier","study-rift-auth-v1-user"],
};
export function retireStudySession(app, storage) {
  if(!Object.hasOwn(OLD_KEYS,app))return;
  for(const key of OLD_KEYS[app]){
    try { storage?.removeItem(key); } catch { /* blocked storage cannot be cleared */ }
  }
}
