import { AccessToken } from "npm:livekit-server-sdk@2.18.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { ...corsHeaders, "Content-Type": "application/json" },
});

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const { action, username, password, campaignId, offset, search, deleted, userId, operation, reason, minutes, deletedAt, resolved, reportId, value, characterId, targetId, message } = await request.json();
    if (typeof username !== "string" || typeof password !== "string" || !username || !password ||
        !["login", "list", "delete", "users", "user-logs", "user-action", "feedback-list", "feedback-set", "room", "co-dm"].includes(action)) {
      return json({ error: "Eksik veya geçersiz admin isteği" }, 400);
    }
    if (action === "delete" && !campaignId) return json({ error: "Kampanya kimliği eksik" }, 400);

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!supabaseUrl || !serviceKey) return json({ error: "Admin sunucusu yapılandırılmamış" }, 503);

    const credentials = { p_username: username, p_password: password };
    const pageOffset = Number.isSafeInteger(offset) ? Math.max(0, Math.min(offset, 1000000)) : 0;
    let rpc: string;
    let body: Record<string, unknown> = credentials;
    const uuid = (input: unknown): input is string => typeof input === "string" && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(input);
    const livekit = {
      url: Deno.env.get("LIVEKIT_URL"), key: Deno.env.get("LIVEKIT_API_KEY"), secret: Deno.env.get("LIVEKIT_API_SECRET"),
    };
    switch (action) {
      case "login": rpc = "kadim_admin_valid"; break;
      case "list": rpc = "kadim_admin_room_list_v86"; break;
      case "co-dm":
        if (!uuid(campaignId)) return json({ error: "Geçersiz oda kimliği." }, 400);
        rpc = "kadim_admin_codm_open_v88";
        body = { ...credentials, p_campaign: campaignId };
        break;
      case "room":
        if (!uuid(campaignId) || !["inspect","session","hp","message","voice"].includes(operation) ||
            (targetId != null && !uuid(targetId))) return json({ error: "Geçersiz oda işlemi." }, 400);
        if (operation === "voice" && (!livekit.url || !livekit.key || !livekit.secret)) {
          return json({ error: "Ses sunucusu yapılandırılmamış." }, 503);
        }
        rpc = "kadim_admin_room_v86";
        body = { ...credentials, p_campaign: campaignId, p_action: operation,
          p_value: Number.isInteger(value) && value >= 0 && value <= 100000000 ? value : null,
          p_character: typeof characterId === "string" ? characterId.slice(0, 250) : null,
          p_target: targetId ?? null, p_message: typeof message === "string" ? message : null };
        break;
      case "delete":
        rpc = "kadim_admin_campaign_delete";
        body = { ...credentials, p_campaign: campaignId };
        break;
      case "users":
        rpc = "kadim_admin_user_list_v85";
        body = { ...credentials, p_search: typeof search === "string" ? search.slice(0, 100) : "", p_deleted: deleted === true, p_offset: pageOffset };
        break;
      case "user-logs":
        rpc = "kadim_admin_user_audit_v85";
        body = { ...credentials, p_offset: pageOffset };
        break;
      case "feedback-list":
        rpc = "kadim_admin_feedback_list_v85";
        body = { ...credentials, p_resolved: resolved === true, p_offset: pageOffset };
        break;
      case "feedback-set":
        if (typeof reportId !== "string" || !/^[1-9]\d{0,18}$/.test(reportId) || typeof resolved !== "boolean") {
          return json({ error: "Geçersiz bildirim veya işlem." }, 400);
        }
        rpc = "kadim_admin_feedback_set_v85";
        body = { ...credentials, p_id: reportId, p_resolved: resolved };
        break;
      case "user-action":
        if (typeof userId !== "string" || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(userId) ||
            !["timeout", "ban", "lift", "delete", "restore"].includes(operation)) {
          return json({ error: "Geçersiz kullanıcı veya işlem." }, 400);
        }
        rpc = "kadim_admin_user_action_v85";
        body = { ...credentials, p_target: userId, p_action: operation, p_reason: typeof reason === "string" ? reason : null,
          p_minutes: Number.isSafeInteger(minutes) ? minutes : null,
          p_deleted_at: typeof deletedAt === "string" && Number.isFinite(Date.parse(deletedAt)) ? deletedAt : null };
        break;
      default: return json({ error: "Geçersiz işlem." }, 400);
    }
    const response = await fetch(`${supabaseUrl}/rest/v1/rpc/${rpc}`, {
      method: "POST",
      headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      const detail = await response.json().catch(() => ({}));
      const denied = detail.code === "PT401" || (response.status === 400 && String(detail.message || "").includes("reddedildi"));
      if (["PT400", "PT404", "PT409"].includes(detail.code)) return json({ error: detail.message }, response.status);
      return json({ error: denied ? "Admin kullanıcı adı veya şifre yanlış" : "Admin işlemi tamamlanamadı" }, denied ? 401 : 500);
    }
    const data = await response.json();
    if (action === "login" && data !== true) return json({ error: "Admin kullanıcı adı veya şifre yanlış" }, 401);
    if (action === "room" && operation === "voice" && data?.ok === true && livekit.key && livekit.secret && livekit.url) {
      const token = new AccessToken(livekit.key, livekit.secret, { identity: `user:${crypto.randomUUID()}`, name: "Site Yönetimi", ttl: "5m" });
      token.addGrant({ roomJoin: true, room: `campaign-${campaignId.toLowerCase()}`, hidden: false, canPublish: true, canSubscribe: true, canPublishData: false });
      return json({ data: { serverUrl: livekit.url, participantToken: await token.toJwt() } });
    }
    return json({ data });
  } catch {
    console.error("Admin gateway request failed");
    return json({ error: "Admin sunucusuna ulaşılamadı" }, 500);
  }
});
