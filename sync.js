/* ===== Velora — sincronização Supabase (projeto reaproveitado do Corrente) =====
   Local-first: a Velora continua abrindo e editando sem login e sem internet.
   Com login (GitHub ou e-mail), o estado sincroniza com a tabela velora_state
   do mesmo projeto Supabase do Corrente de Estudos (gaveta separada, RLS por
   usuário). A chave anon é pública por desenho; quem protege é o RLS.
   Conflito nunca resolve em silêncio: decideSync() devolve "conflict" e a
   interface pede escolha, guardando o lado perdedor em backup local. */
(function (root, factory) {
  "use strict";
  var api = factory(root);
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.VELORA_SYNC = api;
})(typeof window !== "undefined" ? window : null, function (root) {
  "use strict";

  var CONFIG = {
    url: "https://htijugcethvjdvtxtayq.supabase.co",
    anonKey: "sb_publishable_kQCU1m8GmLIbxFnyXN8ORg_6-xDl99r",
    table: "velora_state",
  };
  var SESSION_KEY = "velora-supabase-session";
  var META_KEY = "velora-sync-meta";
  var MAX_CLOUD_BYTES = 16 * 1024 * 1024;
  var lastAuthError = null;
  var justCaptured = false;

  function config() {
    return {
      url: String(CONFIG.url || "").replace(/\/+$/, ""),
      anonKey: String(CONFIG.anonKey || ""),
      table: CONFIG.table,
    };
  }
  function isConfigured() {
    var c = config();
    return /^https:\/\/[A-Za-z0-9.-]+$/.test(c.url) && c.anonKey.length >= 20;
  }
  function restUrl(query) {
    var c = config();
    return c.url + "/rest/v1/" + c.table + (query || "");
  }
  function appRedirectUrl() {
    if (!root || !root.location) return "";
    return root.location.origin + root.location.pathname;
  }
  function normalizeEmail(email) {
    return String(email || "").trim().toLowerCase();
  }
  function isValidEmail(email) {
    var value = normalizeEmail(email);
    return (
      value.length >= 3 &&
      value.length <= 254 &&
      /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) &&
      value.indexOf("..") < 0
    );
  }
  function buildMagicLinkRequest(email, redirectTo) {
    var c = config();
    var redirect = redirectTo || appRedirectUrl();
    return {
      url: c.url + "/auth/v1/otp?redirect_to=" + encodeURIComponent(redirect),
      options: {
        method: "POST",
        headers: {
          apikey: c.anonKey,
          Authorization: "Bearer " + c.anonKey,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          email: normalizeEmail(email),
          create_user: true,
          options: { email_redirect_to: redirect },
        }),
      },
    };
  }
  function storage() {
    try {
      return root && root.localStorage ? root.localStorage : null;
    } catch (e) {
      return null;
    }
  }
  function readJson(key) {
    var st = storage();
    if (!st) return null;
    try {
      return JSON.parse(st.getItem(key) || "null");
    } catch (e) {
      return null;
    }
  }
  function writeJson(key, value) {
    var st = storage();
    if (!st) return;
    try {
      if (value == null) st.removeItem(key);
      else st.setItem(key, JSON.stringify(value));
    } catch (e) {}
  }
  function getSession() {
    var s = readJson(SESSION_KEY);
    return s && s.access_token ? s : null;
  }
  function getMeta() {
    return readJson(META_KEY) || {};
  }
  function setMeta(patch) {
    var meta = Object.assign({}, getMeta(), patch || {});
    writeJson(META_KEY, meta);
    return meta;
  }

  /* Hash do conteúdo que importa (itens), sem a página aberta: trocar de
     página não é mudança de conteúdo e não deve disparar sincronização. */
  /* JSON canonico com chaves ordenadas: o Postgres jsonb reordena as
     chaves ao guardar, e sem isso o mesmo conteudo gerava hash diferente
     na nuvem e no aparelho, repetindo o conflito a cada recarga. */
  function canonical(value) {
    if (Array.isArray(value))
      return "[" + value.map(canonical).join(",") + "]";
    if (value && typeof value === "object")
      return (
        "{" +
        Object.keys(value)
          .sort()
          .map(function (k) {
            return JSON.stringify(k) + ":" + canonical(value[k]);
          })
          .join(",") +
        "}"
      );
    return JSON.stringify(value);
  }
  function hashState(state) {
    var text = "";
    try {
      text = canonical((state && state.items) || []);
    } catch (e) {
      text = "";
    }
    var h1 = 5381,
      h2 = 52711;
    for (var i = 0; i < text.length; i++) {
      var ch = text.charCodeAt(i);
      h1 = ((h1 << 5) + h1 + ch) >>> 0;
      h2 = ((h2 << 5) - h2 + ch) >>> 0;
    }
    return text.length + ":" + h1.toString(36) + ":" + h2.toString(36);
  }
  /* Aparelho novo: só a página de boas-vindas de exemplo. Nunca envia isso
     por cima da nuvem; baixa a nuvem. */
  function isSampleState(state) {
    if (!state || !Array.isArray(state.items)) return true;
    var alive = state.items.filter(function (i) {
      return i && !i.del;
    });
    return (
      alive.length <= 1 &&
      (!alive.length || alive[0].origin === "welcome" || /^Bem-vindo/.test(String(alive[0].n || "")))
    );
  }
  /* Decisão de sincronização, pura e testável.
     Entradas: hashes local/remoto/meta (última versão comum), revisions
     meta/remota, se existe linha remota e se o local é só o exemplo. */
  function decideSync(o) {
    o = o || {};
    if (!o.remoteExists) return o.localSample ? "wait" : "push";
    if (o.localHash && o.localHash === o.remoteHash) return "uptodate";
    if (o.localSample) return "pull";
    var hasMeta = o.metaRevision != null && !!o.metaHash;
    if (hasMeta && o.remoteRevision === o.metaRevision && o.localHash === o.metaHash)
      return "uptodate";
    if (hasMeta && o.remoteRevision === o.metaRevision && o.localHash !== o.metaHash)
      return "push";
    if (hasMeta && o.remoteRevision !== o.metaRevision && o.localHash === o.metaHash)
      return "pull";
    return "conflict";
  }
  /* Vigia entre aparelhos, decisão pura e testável: só vale sincronizar
     quando o banco avançou além da revisão conhecida neste aparelho.
     Conflito já mostrado (mesma revisão) e versão nova já esperando o
     fim da digitação não redisparam; revisão além deles, sim. */
  function watcherShouldSync(o) {
    o = o || {};
    if (!o.hasSession || !o.online || !o.visible) return false;
    if (o.syncing || o.conflict || o.editing) return false;
    var remote = Number(o.remoteRevision) || 0;
    var known = Number(o.knownRevision) || 0;
    if (remote <= known) return false;
    var pending = Number(o.pendingRevision) || 0;
    if (pending && remote <= pending) return false;
    var conflictRev = Number(o.conflictRevision) || 0;
    if (conflictRev && remote <= conflictRev) return false;
    return true;
  }

  function authErrorMessage(params) {
    var code = String(params.get("error_code") || "");
    var description = String(params.get("error_description") || "");
    if (code === "otp_expired" || /expired|invalid/i.test(description))
      return "O link de entrada expirou ou já foi usado. Peça um novo link pelo e-mail.";
    if (code === "access_denied" || params.get("error") === "access_denied")
      return "A entrada foi recusada. Tente entrar de novo.";
    return "Não consegui concluir a entrada. Tente de novo.";
  }
  /* Volta do login no fragmento da URL. A Velora usa #note=id para a página
     aberta: só tratamos como auth se houver access_token ou error de auth,
     e limpamos o fragmento para o token não ficar no histórico. */
  function parseAuthCallback(hash) {
    var raw = String(hash || "").replace(/^#/, "");
    if (!raw || /^note=/.test(raw)) return null;
    var params = new URLSearchParams(raw);
    if (!params.get("access_token") && !params.get("error") && !params.get("error_code"))
      return null;
    if (params.get("error") || params.get("error_code")) {
      return {
        session: null,
        type: params.get("type") || "",
        error: authErrorMessage(params),
      };
    }
    return {
      session: {
        access_token: params.get("access_token"),
        refresh_token: params.get("refresh_token") || "",
        expires_at:
          Math.floor(Date.now() / 1000) +
          (parseInt(params.get("expires_in") || "3600", 10) || 3600),
        user: null,
      },
      type: params.get("type") || "",
      error: null,
    };
  }
  function getLastAuthError() {
    return lastAuthError;
  }
  function captureAuthCallback() {
    if (!root || !root.location) return null;
    var parsed = parseAuthCallback(root.location.hash || "");
    if (!parsed) return null;
    try {
      root.history.replaceState(
        null,
        "",
        root.location.pathname + root.location.search
      );
    } catch (e) {}
    if (parsed.error) {
      lastAuthError = parsed.error;
      return null;
    }
    lastAuthError = null;
    justCaptured = true;
    writeJson(SESSION_KEY, parsed.session);
    return parsed.session;
  }

  function headers(session, extra) {
    var c = config();
    return Object.assign(
      {
        apikey: c.anonKey,
        Authorization:
          "Bearer " + ((session && session.access_token) || c.anonKey),
        "Content-Type": "application/json",
      },
      extra || {}
    );
  }
  async function request(url, options) {
    var r = await fetch(url, options || {});
    var text = await r.text();
    var body = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch (e) {}
    if (!r.ok) {
      var msg =
        (body &&
          (body.message || body.msg || body.error_description || body.error)) ||
        "Erro " + r.status + " ao falar com o banco online.";
      var err = new Error(msg);
      err.status = r.status;
      throw err;
    }
    return body;
  }
  async function refreshSession(session) {
    if (!session || !session.refresh_token) return session;
    if (session.expires_at && session.expires_at * 1000 > Date.now() + 60000)
      return session;
    var c = config();
    var body = await request(c.url + "/auth/v1/token?grant_type=refresh_token", {
      method: "POST",
      headers: headers(null),
      body: JSON.stringify({ refresh_token: session.refresh_token }),
    });
    var next = {
      access_token: body.access_token,
      refresh_token: body.refresh_token || session.refresh_token,
      expires_at: Math.floor(Date.now() / 1000) + (body.expires_in || 3600),
      user: body.user || session.user,
    };
    writeJson(SESSION_KEY, next);
    return next;
  }
  async function ensureUser(session) {
    session = await refreshSession(session);
    if (session && session.user && session.user.id) return session;
    var c = config();
    var user = await request(c.url + "/auth/v1/user", {
      headers: headers(session),
    });
    session.user = user;
    writeJson(SESSION_KEY, session);
    return session;
  }
  async function currentSession() {
    var s = getSession() || captureAuthCallback();
    if (!s) return null;
    try {
      return await ensureUser(s);
    } catch (e) {
      if (e.status === 401 || e.status === 403) writeJson(SESSION_KEY, null);
      throw e;
    }
  }
  async function sendMagicLink(email) {
    var value = normalizeEmail(email);
    if (!isValidEmail(value))
      throw new Error("Digite um e-mail válido para receber o link de entrada.");
    if (!isConfigured()) throw new Error("Banco online ainda não configurado.");
    var req = buildMagicLinkRequest(value);
    try {
      await request(req.url, req.options);
    } catch (e) {
      if (e.status === 429 || /rate limit|too many/i.test(e.message || ""))
        throw new Error(
          "Muitos links pedidos em pouco tempo. Aguarde alguns minutos e tente de novo."
        );
      if (/redirect/i.test(e.message || ""))
        throw new Error("O endereço de retorno da Velora não está liberado no Supabase.");
      throw new Error(
        "Não consegui enviar o link de entrada. Confira a internet e tente de novo."
      );
    }
    return { email: value };
  }
  function loginGitHub() {
    if (!isConfigured()) throw new Error("Banco online ainda não configurado.");
    var c = config();
    root.location.assign(
      c.url +
        "/auth/v1/authorize?provider=github&redirect_to=" +
        encodeURIComponent(appRedirectUrl())
    );
  }
  async function logout() {
    var s = getSession();
    writeJson(SESSION_KEY, null);
    writeJson(META_KEY, null);
    if (s && isConfigured()) {
      try {
        await fetch(config().url + "/auth/v1/logout", {
          method: "POST",
          headers: headers(s),
        });
      } catch (e) {}
    }
  }
  async function fetchRemote(session) {
    var rows = await request(
      restUrl("?select=user_id,state,revision,updated_at&limit=1"),
      { headers: headers(session) }
    );
    return Array.isArray(rows) && rows.length ? rows[0] : null;
  }
  /* Vigia: consulta enxuta, só a revisão, sem baixar as notas inteiras. */
  async function fetchRevision(session) {
    var rows = await request(
      restUrl("?select=revision,updated_at&limit=1"),
      { headers: headers(session) }
    );
    return Array.isArray(rows) && rows.length ? rows[0] : null;
  }
  function revisionConflictError() {
    var err = new Error("O banco mudou durante a gravação; nada foi sobrescrito.");
    err.code = "revision-conflict";
    err.revisionConflict = true;
    return err;
  }
  /* Compare-and-swap por revision: PATCH filtrando a revision lida.
     0 linhas = outro aparelho gravou no meio; nada é sobrescrito. */
  async function pushRemote(session, state, revision, expectedRevision) {
    var payload = JSON.stringify(state);
    if (payload.length > MAX_CLOUD_BYTES)
      throw new Error(
        "Suas notas estão grandes demais para sincronizar (" +
          Math.round(payload.length / 1048576) +
          " MB). Faça backup .json e reduza imagens embutidas."
      );
    var body = {
      state: state,
      revision: revision,
      updated_at: new Date().toISOString(),
    };
    var rows;
    if (expectedRevision == null) {
      try {
        rows = await request(restUrl(""), {
          method: "POST",
          headers: headers(session, { Prefer: "return=representation" }),
          body: JSON.stringify(
            Object.assign({ user_id: session.user.id }, body)
          ),
        });
      } catch (e) {
        if (e && (e.status === 409 || e.status === 400))
          throw revisionConflictError();
        throw e;
      }
    } else {
      rows = await request(
        restUrl(
          "?user_id=eq." +
            encodeURIComponent(session.user.id) +
            "&revision=eq." +
            encodeURIComponent(expectedRevision)
        ),
        {
          method: "PATCH",
          headers: headers(session, { Prefer: "return=representation" }),
          body: JSON.stringify(body),
        }
      );
      if (!Array.isArray(rows) || !rows.length) throw revisionConflictError();
    }
    return Array.isArray(rows) && rows.length ? rows[0] : null;
  }
  /* Captura imediata ao carregar: o app troca o fragmento para #note=id
     ao abrir a pagina inicial, o que apagaria o #access_token da volta
     do login antes do boot capturar a sessao. */
  try {
    captureAuthCallback();
  } catch (e) {}
  return {
    isConfigured: isConfigured,
    justCapturedAuth: function () {
      return justCaptured;
    },
    parseAuthCallback: parseAuthCallback,
    captureAuthCallback: captureAuthCallback,
    getLastAuthError: getLastAuthError,
    currentSession: currentSession,
    getSession: getSession,
    sendMagicLink: sendMagicLink,
    loginGitHub: loginGitHub,
    logout: logout,
    fetchRemote: fetchRemote,
    fetchRevision: fetchRevision,
    pushRemote: pushRemote,
    getMeta: getMeta,
    setMeta: setMeta,
    hashState: hashState,
    isSampleState: isSampleState,
    decideSync: decideSync,
    watcherShouldSync: watcherShouldSync,
    isValidEmail: isValidEmail,
    SESSION_KEY: SESSION_KEY,
    META_KEY: META_KEY,
  };
});
