import { createClient } from "./vendor/supabase.js";
import { SUPABASE_URL as LEGACY_URL, SUPABASE_KEY as LEGACY_KEY } from "./config.js";
import { URL as NOTES_URL, KEY as NOTES_KEY } from "../notes/config.js";
import { USE_SHARED_STUDY_ACCOUNT as shared } from "../shared-account/rollout.js";
import { fetchWithDeadline, withDeadline } from "./network.js";
import { retireStudySession } from "../shared-account/session-reset.js";
try { retireStudySession("rift", window.localStorage); } catch {}
const SUPABASE_URL=shared?NOTES_URL:LEGACY_URL, SUPABASE_KEY=shared?NOTES_KEY:LEGACY_KEY;
export const cloud = createClient(SUPABASE_URL, SUPABASE_KEY, {
  global: { fetch: fetchWithDeadline },
  auth: {
    storageKey: shared ? "ege-notes-auth-v2" : "study-rift-auth-v2",
    ...(shared ? { flowType: "pkce" } : {}),
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
});
export class SaveStore {
  constructor(onStatus) {
    this.user = null;
    this.revision = 0;
    this.pending = null;
    this.running = false;
    this.blocked = false;
    this.onStatus = onStatus;
  }
  async load(user) {
    this.user = user;
    this.blocked = false;
    this.pending = null;
    const { data, error } = await cloud
      .from("study_rift_saves")
      .select("state,revision")
      .eq("user_id", user.id)
      .maybeSingle();
    if (error) throw error;
    this.revision = data?.revision || 0;
    return data?.state || null;
  }
  enqueue(state) {
    if (!this.user || this.blocked) return;
    this.pending = JSON.parse(JSON.stringify(state));
    this.onStatus("saving");
    this.flush();
  }
  async flush() {
    if (this.running || !this.pending || this.blocked) return;
    this.running = true;
    try {
      while (this.pending) {
        const state = this.pending;
        this.pending = null;
        let query;
        if (this.revision === 0) {
          query = cloud
            .from("study_rift_saves")
            .insert({
              user_id: this.user.id,
              state,
              revision: 1,
              updated_at: new Date().toISOString(),
            })
            .select("revision");
        } else {
          query = cloud
            .from("study_rift_saves")
            .update({
              state,
              revision: this.revision + 1,
              updated_at: new Date().toISOString(),
            })
            .eq("user_id", this.user.id)
            .eq("revision", this.revision)
            .select("revision");
        }
        const { data, error } = await query;
        if (error) {
          if (error.code === "23505") {
            this.blocked = true;
            this.onStatus("conflict");
            break;
          }
          this.pending = this.pending || state;
          this.onStatus("error");
          break;
        }
        if (!data?.length) {
          this.blocked = true;
          this.onStatus("conflict");
          break;
        }
        this.revision = data[0].revision;
        if (!this.pending) this.onStatus("saved");
      }
    } finally {
      this.running = false;
    }
  }
}
export async function authRequest(action, fields = {}) {
  const {
    data: { session },
  } = await withDeadline(cloud.auth.getSession());
  const res = await fetchWithDeadline(SUPABASE_URL + (shared ? "/functions/v1/study-rift-shared-profile" : "/functions/v1/study-rift-auth"), {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      apikey: SUPABASE_KEY,
      ...(session ? { Authorization: "Bearer " + session.access_token } : {}),
    },
    body: JSON.stringify({ action, ...fields }),
  });
  if (res.status >= 500) throw Error("Study Rift giriş sunucusu geçici olarak yanıt veremiyor. Biraz sonra tekrar dene.");
  const body = await withDeadline(res.json());
  if (!res.ok || body.error) throw Error(body.error || "Bağlantı kurulamadı.");
  if (body.session) {
    const { error } = await cloud.auth.setSession(body.session);
    if (error) throw error;
  }
  return body;
}
export async function masteryRequest(action, fields = {}) {
  const {
    data: { session },
    error,
  } = await withDeadline(cloud.auth.getSession());
  if (error || !session) throw Error("Ustalık sınavı için giriş yap.");
  const res = await fetchWithDeadline(SUPABASE_URL + "/functions/v1/study-rift-mastery", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      apikey: SUPABASE_KEY,
      Authorization: "Bearer " + session.access_token,
    },
    body: JSON.stringify({ action, ...fields }),
  });
  const data = await res.json();
  if (!res.ok) {
    const err = new Error(data.error || "Ustalık sunucusuna ulaşılamadı.");
    err.code = data.code;
    throw err;
  }
  return data;
}

export async function accountRequest(action, fields = {}) {
  const {
    data: { session },
    error,
  } = await withDeadline(cloud.auth.getSession());
  if (error || !session) throw Error("Önce giriş yap.");
  const res = await fetchWithDeadline(SUPABASE_URL + "/functions/v1/study-rift-account", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      apikey: SUPABASE_KEY,
      Authorization: "Bearer " + session.access_token,
    },
    body: JSON.stringify({ action, ...fields }),
  });
  const body = await res.json();
  if (!res.ok || body.error)
    throw Error(body.error || "Hesap işlemi tamamlanamadı.");
  return body;
}

export async function linkLegacyRift(username,password) {
  const {data:{session}}=await withDeadline(cloud.auth.getSession());
  if(!shared||!session)throw Error("Önce ortak çalışma hesabına giriş yap.");
  const old=await fetchWithDeadline(LEGACY_URL+"/functions/v1/study-rift-auth",{method:"POST",headers:{apikey:LEGACY_KEY,"Content-Type":"application/json"},body:JSON.stringify({action:"login",username,password})});
  const prior=await withDeadline(old.json());
  if(!old.ok||!prior.session?.access_token)throw Error(prior.error||"Eski hesaba giriş yapılamadı.");
  const r=await fetchWithDeadline(NOTES_URL+"/functions/v1/study-rift-link",{method:"POST",headers:{apikey:NOTES_KEY,Authorization:"Bearer "+session.access_token,"x-rift-legacy":prior.session.access_token}});
  const result=await withDeadline(r.json());
  if(!r.ok||!result.ok)throw Error(result.error||"Eski kayıt bağlanamadı.");
}
