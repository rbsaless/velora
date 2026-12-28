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
  /* Backup automático de segurança: tabela compartilhada com o Corrente
     (app_backups), uma cópia diária protegida + uma de pré-restauração. */
  var BACKUP_TABLE = "app_backups";
  var BACKUP_APP = "velora";
  var BACKUP_RETENTION_DAYS = 14;
  var BACKUP_CLEANUP_KEY = "velora-backup-cleanup-day";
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
  /* ---------- backup automático de segurança (app_backups) ----------
     Backup imutável (sem UPDATE/upsert): depois de uma sincronização
     bem-sucedida, guarda a primeira cópia do dia (kind='daily', única
     por dia); pre-restore pode ter várias linhas, uma por restauração.
     Cópias anteriores a 14 dias atrás são apagadas, no máximo uma vez
     por dia por aparelho. Qualquer falha aqui (rede, tabela ainda não
     criada) degrada em silêncio: nunca quebra a sincronização nem mostra
     erro; tenta de novo no próximo sync/abertura. */
  function backupUrl(query) {
    var c = config();
    return c.url + "/rest/v1/" + BACKUP_TABLE + (query || "");
  }
  function pad2(n) {
    return (n < 10 ? "0" : "") + n;
  }
  /* Dia local (não UTC): a cópia é "do dia" no relógio do dono. */
  function localDay(date) {
    var d = date instanceof Date ? date : new Date();
    return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
  }
  function addDays(day, delta) {
    var p = String(day || "").split("-");
    var d = new Date(+p[0], (+p[1] || 1) - 1, (+p[2] || 1) + delta);
    return localDay(d);
  }
  /* Retenção: apaga cópias (daily e pre-restore) com day anterior a
     esta data (14 dias atrás), preservando a única cópia. */
  function backupCutoffDay(today) {
    return addDays(today || localDay(), -BACKUP_RETENTION_DAYS);
  }
  function formatBackupDay(day) {
    var p = String(day || "").split("-");
    if (p.length !== 3) return String(day || "");
    try {
      return new Date(+p[0], +p[1] - 1, +p[2]).toLocaleDateString("pt-BR", {
        day: "numeric",
        month: "long",
        year: "numeric",
      });
    } catch (e) {
      return p[2] + "/" + p[1] + "/" + p[0];
    }
  }
  function backupKindLabel(kind) {
    return kind === "pre-restore" ? "Pré-restauração" : "Diária";
  }
  /* Hoje/Ontem/data + hora, no relógio local do aparelho. O dia da
     cópia é sempre a data local (day), consistente com a gravação. */
  function formatBackupWhen(row, now) {
    row = row || {};
    var today = localDay(now);
    var time = "";
    if (row.created_at) {
      var d = new Date(row.created_at);
      if (!isNaN(d.getTime()))
        time = d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
    }
    var label =
      row.day === today ? "Hoje" :
      row.day === addDays(today, -1) ? "Ontem" :
      formatBackupDay(row.day);
    return time ? label + ", " + time : label;
  }
  /* Decisão pura: só grava com sessão, sem conflito pendente, sem
     digitação em andamento e com estado real (não vazio nem exemplo). */
  function shouldCreateDailyBackup(o) {
    o = o || {};
    return !!(
      o.hasSession &&
      !o.conflict &&
      !o.typing &&
      !o.editing &&
      o.state &&
      !isSampleState(o.state)
    );
  }
  /* Lista ordenada por created_at desc (mais recente primeiro);
     sem created_at, cai para dia/kind como desempate. */
  function sortBackups(rows) {
    return (Array.isArray(rows) ? rows.slice() : []).sort(function (a, b) {
      var ca = String(a.created_at || ""), cb = String(b.created_at || "");
      if (ca !== cb) return ca < cb ? 1 : -1;
      if (a.day !== b.day) return a.day < b.day ? 1 : -1;
      var ka = a.kind === "pre-restore" ? 0 : 1;
      var kb = b.kind === "pre-restore" ? 0 : 1;
      return ka - kb;
    });
  }
  /* Validação da cópia antes de restaurar: app certo, estrutura
     esperada e hash conferindo com o estado guardado. Devolve a
     mensagem de recusa ou null se estiver íntegra. Em dúvida, recusa:
     estado vazio/exemplo nunca é aplicado nem gravado como cópia. */
  function validateBackup(backup) {
    if (!backup || typeof backup !== "object")
      return "Esta cópia veio vazia ou inválida; nada foi alterado.";
    if (backup.app != null && backup.app !== BACKUP_APP)
      return "Esta cópia é de outro aplicativo; nada foi alterado.";
    if (backup.kind != null && backup.kind !== "daily" && backup.kind !== "pre-restore")
      return "Esta cópia veio com tipo desconhecido; nada foi alterado.";
    var state = backup.state;
    if (!state || typeof state !== "object" || !Array.isArray(state.items) || isSampleState(state))
      return "Esta cópia veio vazia ou inválida; nada foi alterado.";
    if (state.schema != null && state.schema !== 1)
      return "Esta cópia veio num formato que esta versão não entende; nada foi alterado.";
    for (var i = 0; i < state.items.length; i++) {
      var item = state.items[i];
      if (!item || typeof item !== "object" || item.id == null)
        return "Esta cópia veio com uma página inválida; nada foi alterado.";
      if (item.t != null && item.t !== "note" && item.t !== "folder")
        return "Esta cópia veio com uma página inválida; nada foi alterado.";
      if (item.n != null && typeof item.n !== "string")
        return "Esta cópia veio com uma página inválida; nada foi alterado.";
      if (item.h != null && typeof item.h !== "string")
        return "Esta cópia veio com uma página inválida; nada foi alterado.";
      if (item.cover != null && typeof item.cover !== "boolean")
        return "Esta cópia veio com a capa inválida; nada foi alterado.";
    }
    if (!backup.hash || backup.hash !== hashState(state))
      return "Esta cópia não confere com a assinatura guardada (hash divergente); nada foi alterado.";
    return null;
  }
  /* Plano puro da retenção: ids a apagar. Apaga daily e pre-restore
     anteriores ao corte, mas nunca deixa o dono sem cópia nenhuma:
     a única cópia existente é preservada, e se todas forem antigas a
     mais recente (inclusive o pre-restore mais recente) fica. */
  function planBackupCleanup(rows, today) {
    var all = sortBackups(rows);
    if (all.length <= 1) return [];
    var cutoff = backupCutoffDay(today);
    var candidates = all.filter(function (r) { return r.day < cutoff; });
    if (candidates.length === all.length) candidates = candidates.slice(1);
    return candidates.map(function (r) { return r.id; }).filter(Boolean);
  }
  function cloneState(state) {
    try {
      return JSON.parse(JSON.stringify(state));
    } catch (e) {
      return state;
    }
  }
  function buildBackupRow(session, state, revision, kind, day) {
    return {
      user_id: session && session.user ? session.user.id : null,
      app: BACKUP_APP,
      day: day || localDay(),
      kind: kind === "pre-restore" ? "pre-restore" : "daily",
      state: cloneState(state),
      revision:
        revision == null || !isFinite(Number(revision)) ? null : Number(revision),
      hash: hashState(state),
    };
  }
  function backupUserFilter(session) {
    return (
      "user_id=eq." +
      encodeURIComponent(session.user.id) +
      "&app=eq." +
      BACKUP_APP
    );
  }
  /* Lista leve (sem baixar o estado de cada cópia); o estado só vem
     quando o dono confirma restaurar aquela cópia. */
  async function fetchBackups(session) {
    var rows = await request(
      backupUrl(
        "?select=id,app,day,kind,revision,hash,created_at&" +
          backupUserFilter(session) +
          "&order=created_at.desc&limit=30"
      ),
      { headers: headers(session) }
    );
    return sortBackups(rows);
  }
  async function fetchBackup(session, ref) {
    var filter =
      ref && ref.id
        ? "id=eq." + encodeURIComponent(ref.id)
        : "day=eq." +
          encodeURIComponent(ref.day) +
          "&kind=eq." +
          encodeURIComponent(ref.kind);
    var rows = await request(
      backupUrl(
        "?select=id,app,day,kind,state,revision,hash,created_at&" +
          backupUserFilter(session) +
          "&" +
          filter +
          "&limit=1"
      ),
      { headers: headers(session) }
    );
    return Array.isArray(rows) && rows.length ? rows[0] : null;
  }
  async function fetchDailyBackup(session, day) {
    var rows = await request(
      backupUrl(
        "?select=id,day,kind&" +
          backupUserFilter(session) +
          "&kind=eq.daily&day=eq." +
          encodeURIComponent(day) +
          "&limit=1"
      ),
      { headers: headers(session) }
    );
    return Array.isArray(rows) && rows.length ? rows[0] : null;
  }
  /* Limpeza de retenção: daily e pre-restore deste app/usuário,
     anteriores ao corte, preservando a única cópia (planBackupCleanup).
     No máximo uma vez por dia por aparelho (controle em localStorage,
     marcado só depois que a limpeza dá certo). Só é chamada depois do
     daily do dia confirmado, nunca durante uma restauração. */
  async function cleanupOldBackups(session, today, store) {
    var st = store || storage();
    var last = null;
    try {
      last = st ? st.getItem(BACKUP_CLEANUP_KEY) : null;
    } catch (e) {}
    if (last === today) return { skipped: true, deleted: 0 };
    var rows = await request(
      backupUrl(
        "?select=id,app,day,kind,created_at&" +
          backupUserFilter(session) +
          "&order=created_at.desc"
      ),
      { headers: headers(session) }
    );
    var ids = planBackupCleanup(rows, today);
    var deleted = 0;
    if (ids.length) {
      var removed = await request(
        backupUrl(
          "?" +
            backupUserFilter(session) +
            "&id=in.(" +
            ids.map(encodeURIComponent).join(",") +
            ")"
        ),
        {
          method: "DELETE",
          headers: headers(session, { Prefer: "return=representation" }),
        }
      );
      deleted = Array.isArray(removed) ? removed.length : 0;
    }
    try {
      if (st) st.setItem(BACKUP_CLEANUP_KEY, today);
    } catch (e) {}
    return { skipped: false, deleted: deleted };
  }
  /* Ponto de entrada pós-sync. Nunca lança: devolve o desfecho para
     quem quiser observar (testes), e o app ignora em silêncio. */
  var backupInFlight = false;
  var restoreInFlight = false;
  async function ensureDailyBackup(session, state, revision, opts) {
    if (backupInFlight || restoreInFlight)
      return { status: "skipped", day: (opts && opts.day) || localDay(opts && opts.now) };
    backupInFlight = true;
    try {
      return await ensureDailyBackupInner(session, state, revision, opts);
    } finally {
      backupInFlight = false;
    }
  }
  async function ensureDailyBackupInner(session, state, revision, opts) {
    opts = opts || {};
    var today = opts.day || localDay(opts.now);
    if (
      !session ||
      !session.user ||
      !session.user.id ||
      revision == null ||
      !isFinite(Number(revision)) ||
      !shouldCreateDailyBackup({
        hasSession: true,
        conflict: opts.conflict,
        typing: opts.typing,
        editing: opts.editing,
        state: state,
      })
    )
      return { status: "skipped", day: today };
    /* Fotografia do estado sincronizado: digitar depois não entra na
       cópia nem muda o que foi verificado aqui. */
    var snapshot = cloneState(state);
    var status;
    try {
      var existing = await fetchDailyBackup(session, today);
      if (existing) {
        status = "exists";
      } else {
        try {
          var rows = await request(backupUrl(""), {
            method: "POST",
            headers: headers(session, { Prefer: "return=representation" }),
            body: JSON.stringify(
              buildBackupRow(session, snapshot, revision, "daily", today)
            ),
          });
          var row = Array.isArray(rows) && rows.length ? rows[0] : null;
          /* Só é cópia confirmada se o banco devolveu a linha gravada. */
          if (!row || row.kind !== "daily" || row.day !== today || row.app !== BACKUP_APP)
            return { status: "error", day: today };
          status = "created";
        } catch (e) {
          /* Colisão simultânea: outro aparelho gravou a cópia do dia
             no meio. Idempotente e silencioso; a primeira cópia
             continua protegida, nada é sobrescrito. */
          if (!e || e.status !== 409) throw e;
          status = "exists";
        }
      }
    } catch (e) {
      return { status: "error", day: today };
    }
    /* Retenção só depois de confirmar a gravação do novo daily, nunca
       durante a gravação; falha na limpeza não invalida a cópia nem a
       sincronização (silêncio, e o controle diário não é marcado). */
    if (status === "created") {
      try {
        await cleanupOldBackups(session, today, opts.storage);
      } catch (e) {}
    }
    return { status: status, day: today };
  }
  /* Pré-restauração imutável: cada restauração grava uma NOVA linha
     (insert puro, sem upsert — não há policy de UPDATE), para o dono
     poder voltar ao estado de antes de qualquer restauração. */
  async function savePreRestoreBackup(session, state, revision, day) {
    var when = day || localDay();
    var rows = await request(
      backupUrl(""),
      {
        method: "POST",
        headers: headers(session, {
          Prefer: "return=representation",
        }),
        body: JSON.stringify(
          buildBackupRow(session, state, revision, "pre-restore", when)
        ),
      }
    );
    var row = Array.isArray(rows) && rows.length ? rows[0] : null;
    /* Sem a linha devolvida pelo banco, a pré-restauração não está
       confirmada e a restauração não pode prosseguir. */
    if (!row || row.kind !== "pre-restore" || row.day !== when || row.app !== BACKUP_APP)
      throw new Error("O banco não confirmou a cópia de pré-restauração.");
    return row;
  }
  function restoreError(stage, message, cause) {
    var err = new Error(message);
    err.stage = stage;
    if (cause) err.cause = cause;
    return err;
  }
  /* Restaurar uma cópia, na ordem combinada:
     0) bloqueia com conflito pendente, digitação ou alteração local
        ainda não sincronizada; e confere se a revisão remota ainda é
        a conhecida (outro aparelho pode ter avançado);
     1) estado atual vira pré-restauração do dia, confirmada pelo
        banco ANTES de substituir qualquer dado;
     2) a cópia é aplicada localmente pelo caminho normal do app
        (applyState devolve o estado canônico aplicado, ou null se a
        cópia for inválida — nesse caso nada muda);
     3) relê a revisão remota vigente imediatamente antes de enviar e
        sobe como nova revisão pelo CAS existente; se a revisão mudou
        no meio, interrompe, volta ao estado anterior e avisa — nunca
        sobrescreve em silêncio. A vigia propaga a nova revisão. */
  async function restoreBackup(session, backup, currentState, knownRevision, applyState, opts) {
    if (restoreInFlight || backupInFlight)
      throw restoreError("blocked", "Já há uma cópia ou restauração em andamento. Aguarde terminar.");
    restoreInFlight = true;
    try {
      return await restoreBackupInner(session, backup, currentState, knownRevision, applyState, opts);
    } finally {
      restoreInFlight = false;
    }
  }
  async function restoreBackupInner(session, backup, currentState, knownRevision, applyState, opts) {
    opts = opts || {};
    if (opts.conflict)
      throw restoreError("blocked", "Há um conflito de sincronização pendente. Resolva o conflito antes de restaurar uma cópia.");
    if (opts.typing || opts.editing)
      throw restoreError("blocked", "Você está digitando. Saia do editor antes de restaurar uma cópia.");
    if (opts.localUnsynced)
      throw restoreError("blocked", "Há alteração neste aparelho ainda não sincronizada. Sincronize antes de restaurar uma cópia.");
    var invalid = validateBackup(backup);
    if (invalid) throw restoreError("validate", invalid);
    var known = knownRevision == null ? null : Number(knownRevision);
    async function remoteRevisionNow() {
      var row = await fetchRevision(session);
      return row && row.revision != null ? Number(row.revision) : null;
    }
    var remoteBefore;
    try {
      remoteBefore = await remoteRevisionNow();
    } catch (e) {
      throw restoreError("concurrency", "Não consegui conferir a versão atual da nuvem; nada foi restaurado. Confira a internet e tente de novo.", e);
    }
    if (remoteBefore !== known)
      throw restoreError("concurrency", "A nuvem mudou em outro aparelho (revisão " + remoteBefore + ", este aparelho conhecia " + known + "). Sincronize e reavalie antes de restaurar; nada foi sobrescrito.");
    var currentSnapshot = cloneState(currentState);
    try {
      await savePreRestoreBackup(
        session,
        currentSnapshot,
        known,
        opts.day || localDay(opts.now)
      );
    } catch (e) {
      throw restoreError(
        "pre-restore",
        "Não consegui guardar e confirmar a cópia de segurança do estado atual, então nada foi restaurado.",
        e
      );
    }
    var applied;
    try {
      applied = applyState(cloneState(backup.state));
    } catch (e) {
      try {
        applyState(cloneState(currentSnapshot));
      } catch (e2) {}
      throw restoreError("apply", "Não consegui aplicar esta cópia; seus dados atuais foram mantidos.", e);
    }
    if (!applied)
      throw restoreError("apply", "Esta cópia veio inválida; seus dados atuais foram mantidos.");
    function rollback() {
      try {
        return !!applyState(cloneState(currentSnapshot));
      } catch (e) {
        return false;
      }
    }
    var remoteNow;
    try {
      remoteNow = await remoteRevisionNow();
    } catch (e) {
      var rb1 = rollback();
      var err1 = restoreError("concurrency", "Não consegui reconferir a versão da nuvem antes de enviar a cópia restaurada." + (rb1 ? " Seus dados atuais foram mantidos; tente de novo." : " Confira a sincronização antes de editar."), e);
      err1.rolledBack = rb1;
      throw err1;
    }
    if (remoteNow !== known) {
      var rb2 = rollback();
      var err2 = restoreError("concurrency", "Outro aparelho sincronizou durante a restauração (revisão " + remoteNow + "). A restauração foi interrompida para não sobrescrever nada." + (rb2 ? " Seus dados atuais foram mantidos; sincronize e reavalie." : " Confira a sincronização antes de editar."));
      err2.rolledBack = rb2;
      throw err2;
    }
    try {
      var pushed = await pushRemote(
        session,
        applied,
        (remoteNow == null ? 0 : remoteNow) + 1,
        remoteNow
      );
      return {
        revision: pushed && pushed.revision != null ? pushed.revision : (remoteNow || 0) + 1,
        pushed: pushed,
      };
    } catch (e) {
      var rolledBack = rollback();
      var err = restoreError(
        e && e.revisionConflict ? "concurrency" : "push",
        (e && e.revisionConflict
          ? "Outro aparelho sincronizou durante a restauração. A restauração foi interrompida para não sobrescrever nada."
          : "Não consegui enviar a cópia restaurada para a nuvem.") +
          (rolledBack
            ? " Seus dados atuais foram mantidos neste aparelho; sincronize e tente de novo."
            : " Confira a sincronização antes de editar."),
        e
      );
      err.rolledBack = rolledBack;
      throw err;
    }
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
    localDay: localDay,
    addDays: addDays,
    backupCutoffDay: backupCutoffDay,
    formatBackupDay: formatBackupDay,
    formatBackupWhen: formatBackupWhen,
    backupKindLabel: backupKindLabel,
    validateBackup: validateBackup,
    planBackupCleanup: planBackupCleanup,
    shouldCreateDailyBackup: shouldCreateDailyBackup,
    sortBackups: sortBackups,
    buildBackupRow: buildBackupRow,
    fetchBackups: fetchBackups,
    fetchBackup: fetchBackup,
    fetchDailyBackup: fetchDailyBackup,
    cleanupOldBackups: cleanupOldBackups,
    ensureDailyBackup: ensureDailyBackup,
    savePreRestoreBackup: savePreRestoreBackup,
    restoreBackup: restoreBackup,
    SESSION_KEY: SESSION_KEY,
    META_KEY: META_KEY,
    BACKUP_APP: BACKUP_APP,
    BACKUP_RETENTION_DAYS: BACKUP_RETENTION_DAYS,
    BACKUP_CLEANUP_KEY: BACKUP_CLEANUP_KEY,
  };
});
