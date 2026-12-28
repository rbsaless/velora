const $ = (s) => document.querySelector(s),
  ed = $("#ed"),
  get = (id) => S.items.find((i) => i.id == id),
  esc = (s) =>
    String(s).replace(
      /[&<>"]/g,
      (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c],
    ),
  uid = () => Math.random().toString(36).slice(2, 9),
  svgIcon = (n) =>
    `<svg class="ic" aria-hidden="true"><use href="#i-${n}"></use></svg>`;
let S,
  sr,
  sm,
  si = 0,
  tm;
try {
  S = JSON.parse(localStorage.getItem("notas") || "null");
} catch (e) {}
const TODO =
  '<div class="todo"><input type="checkbox" contenteditable="false"><span>\u200b</span></div>';
if (!S || !S.items)
  S = {
    cur: "a",
    items: [
      {
        id: "a",
        t: "note",
        n: "Bem-vindo 👋",
        origin: "welcome",
        p: null,
        h:
          "<h1>Bem-vindo</h1><p>Digite <b>/</b> para inserir blocos, ou use a barra ao selecionar texto.</p>" +
          TODO,
      },
    ],
  };
S.items.forEach((i) => {
  i.t = "note";
  i.h = i.h || "";
  delete i.u;
  if (i.up && typeof i.up != "number") delete i.up;
});
/* Migração única: antes, cada bloco de subpágina criava uma linha vazia extra. */
if (!S.mig1) {
  S.items.forEach((i) => {
    if (!i.h || i.h.indexOf("data-pg") < 0) return;
    const t = document.createElement("div");
    t.innerHTML = i.h;
    t.querySelectorAll(".pg").forEach((g) => {
      const n = g.nextElementSibling;
      if (n && n.tagName == "P" && !n.textContent.trim() && !n.querySelector("img") && n.nextElementSibling)
        n.remove();
    });
    i.h = t.innerHTML;
  });
  S.mig1 = 1;
}
/* Lixeira: item apagado no editor fica com del=timestamp (some da tela, mas pode voltar com Ctrl+Z / colar). */
const hid = (x) => {
  while (x) {
    if (x.del) return true;
    x = get(x.p);
  }
  return false;
};
{
  const lim = Date.now() - 30 * 864e5; /* 30 dias */
  const old = new Set(S.items.filter((x) => x.del && x.del < lim).map((x) => x.id));
  let c = old.size > 0;
  while (c) {
    c = false;
    S.items.forEach((x) => {
      if (!old.has(x.id) && old.has(x.p)) (old.add(x.id), (c = true));
    });
  }
  if (old.size) S.items = S.items.filter((x) => !old.has(x.id));
}
/* Garante uma linha editável no fim do editor (para o cursor poder ir depois de um bloco fixo). */
function ensureTail(box) {
  const l = box.lastElementChild;
  if (l && (l.getAttribute("contenteditable") == "false" || l.matches(".pg,.cb,table,hr,.callout,.tg")))
    box.insertAdjacentHTML("beforeend", "<p><br></p>");
}
/* Estima o uso do localStorage da origem atual (não apenas das notas). */
/* Medidor do espaco no Supabase: tamanho das notas em relacao aos
   500 MB do banco gratuito. Nao soma o localStorage da origem, que e
   compartilhado com os outros apps em rbsaless.github.io e gerava
   alarme falso de 105%. */
const SUPABASE_LIMIT = 500 * 1024 * 1024;
function updateStorageMeter(unsaved = false) {
  if (!$("#storage")) return;
  let bytes = 0;
  try {
    bytes = new TextEncoder().encode(JSON.stringify(S)).length;
  } catch (e) {
    bytes = JSON.stringify(S).length;
  }
  const percent = (bytes / SUPABASE_LIMIT) * 100;
  const fmt = (n) =>
    n < 1024 * 1024
      ? Math.max(1, Math.round(n / 1024)).toLocaleString("pt-BR") + " KB"
      : (n / (1024 * 1024)).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " MB";
  const logged = !!(window.VELORA_SYNC && VELORA_SYNC.getSession());
  $(".storage-head span").textContent = logged ? "Armazenamento na nuvem" : "Notas neste aparelho";
  $("#storage-used").textContent = fmt(bytes);
  $("#storage-limit").textContent = logged ? "de 500 MB no Supabase (estimativa)" : "neste aparelho";
  $("#storage-percent").textContent = !logged
    ? "—"
    : percent < 0.1 ? "menos de 0,1%" : percent.toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + "%";
  $("#storage-fill").style.width = Math.max(percent, 0.5) + "%";
  $("#storage-fill").className = percent >= 95 ? "critical" : percent >= 85 ? "danger" : percent >= 70 ? "warning" : "";
  $(".storage-track").setAttribute("aria-valuenow", String(Math.min(100, Math.round(percent))));
  const note = $("#storage-note"), warning = $("#storage-warning");
  if (unsaved) {
    note.textContent = "A copia rapida deste navegador esta cheia.";
    warning.hidden = false;
    warning.textContent = "A copia rapida deste navegador falhou. Confira o estado da sincronizacao e faca um backup .json.";
  } else if (percent >= 85) {
    note.textContent = "Suas notas estao ocupando boa parte dos 500 MB.";
    warning.hidden = false;
    warning.textContent = "Faca um backup .json e considere reduzir imagens embutidas.";
  } else {
    note.textContent = logged
      ? "Estimativa do espaco das suas notas no Supabase."
      : "Entre para sincronizar e consultar o espaco na nuvem.";
    warning.hidden = true;
    warning.textContent = "";
  }
}
const save = () => {
    try {
      localStorage.setItem("notas", JSON.stringify(S));
      localStorage.setItem("velora-local-ts", String(Date.now()));
      $("#st").textContent = "";
      updateStorageMeter(false);
    } catch (e) {
      $("#st").textContent = "Copia local cheia (notas no IndexedDB)";
      updateStorageMeter(true);
    }
    if (window.__veloraSaved) window.__veloraSaved();
  },
  sv = () => {
    clearTimeout(tm);
    tm = setTimeout(save, 400);
  },
  path = (id) => {
    let a = [],
      q = get(id);
    while (q) {
      a.unshift(q.n);
      q = get(q.p);
    }
    return a.join(" / ");
  },
  parentPath = (id) => {
    const cur = get(id);
    return cur && cur.p ? path(cur.p) : "Raiz";
  };

/* ---------- Histórico de URL (Correção 6) ---------- */
function syncUrl(id, replace = false) {
  if (!id) return;
  const targetHash = "#note=" + encodeURIComponent(id);
  if (location.hash === targetHash) return;
  try {
    if (replace) history.replaceState({ noteId: id }, "", targetHash);
    else history.pushState({ noteId: id }, "", targetHash);
  } catch (e) {
    location.hash = targetHash;
  }
}

function readUrlNoteId() {
  const m = location.hash.match(/^#note=(.+)$/);
  if (!m) return null;
  try {
    return decodeURIComponent(m[1]);
  } catch (e) {
    return m[1];
  }
}

function openNote(id, opts = {}) {
  const { selectTitle = false, fromHistory = false, replaceHistory = false } = opts;
  const item = get(id);
  if (!item || hid(item)) return;
  S.cur = id;
  save();
  if (!fromHistory) syncUrl(id, replaceHistory);
  render();
  load();
  if (selectTitle) $("#ti").select();
}

window.addEventListener("popstate", () => {
  const id = readUrlNoteId();
  if (id && get(id) && !hid(get(id)) && id !== S.cur) {
    openNote(id, { fromHistory: true });
  }
});

/* ---------- sidebar ---------- */
function row(i, d, quick = false) {
  const k = !quick && S.items.some((x) => x.p == i.id && !x.del);
  const guides = quick
    ? ""
    : Array.from({ length: d }, (_, k) => `<span class="guide" style="left:${13 + k * 14}px" aria-hidden="true"></span>`).join("");
  const toggle = quick
    ? ""
    : `<span class="row-toggle"${k ? ' data-a="tg" title="' + (i.o ? "Recolher" : "Expandir") + '"' : ""}>${k ? svgIcon(i.o ? "chevron-down" : "chevron-right") : ""}</span>`;
  const acts = quick
    ? ""
    : `<span class="acts"><b data-a="np" title="Nova subpágina" aria-label="Nova subpágina">${svgIcon("plus")}</b><b data-a="menu" title="Opções" aria-label="Opções da página">${svgIcon("dots")}</b></span>`;
  return `<div class="row${quick ? " quick" : ""}${i.id == S.cur ? " on" : ""}" data-id="${i.id}"${quick ? "" : ' data-tree="1" draggable="true"'} style="padding-left:${6 + d * 14}px">${guides}${toggle}<span class="row-page-icon">${esc(i.ic || "📄")}</span><span class="nm" title="${esc(i.n)}">${esc(i.n)}</span>${acts}</div>`;
}
function setSideOpen(open) {
  const side = $("#side"), scrim = $("#side-scrim");
  if (side) side.classList.toggle("open", !!open);
  if (scrim) scrim.hidden = !open || innerWidth > 900;
  document.body.classList.toggle("side-open", !!open && innerWidth <= 900);
  const hb = $("#hb");
  if (hb) hb.setAttribute("aria-expanded", open ? "true" : "false");
}
function kids(p, d) {
  return S.items
    .filter((i) => i.p == p && !i.del)
    .map((i) => row(i, d) + (i.o ? kids(i.id, d + 1) : ""))
    .join("");
}

function makeSnippet(plainText, rawQuery) {
  if (!plainText) return "";
  const lower = plainText.toLowerCase();
  const idx = lower.indexOf(rawQuery);
  if (idx < 0) return esc(plainText.slice(0, 95)) + (plainText.length > 95 ? "…" : "");
  const start = Math.max(0, idx - 32);
  const end = Math.min(plainText.length, idx + rawQuery.length + 58);
  const before = (start > 0 ? "…" : "") + esc(plainText.slice(start, idx));
  const match = "<mark>" + esc(plainText.slice(idx, idx + rawQuery.length)) + "</mark>";
  const after = esc(plainText.slice(idx + rawQuery.length, end)) + (end < plainText.length ? "…" : "");
  return before + match + after;
}

function render() {
  const trEl = $("#tr"),
    keepScroll = trEl ? trEl.scrollTop : 0;
  const fv = S.items.filter((i) => i.f && !hid(i));
  const h =
    (fv.length
      ? `<div class="h">${svgIcon("star")} Favoritos</div>` +
        fv.map((i) => row(i, 0, true)).join("")
      : "") +
    `<div class="h">${svgIcon("folder")} Pastas e notas</div>` +
    kids(null, 0);
  $("#tr").innerHTML = h;
  $("#tr").scrollTop = keepScroll;
}
function scrollRowIntoView(id) {
  requestAnimationFrame(() => {
    const el = document.querySelector(`#tr .row[data-tree="1"][data-id="${id}"]`);
    if (el) el.scrollIntoView({ block: "nearest" });
  });
}
function mk(t, p) {
  const i = {
    id: uid(),
    t,
    n: t == "note" ? "Sem título" : "Nova pasta",
    p,
    h: "",
    o: 1,
  };
  S.items.push(i);
  if (p) get(p).o = 1;
  if (t == "note") {
    openNote(i.id, { selectTitle: true });
    scrollRowIntoView(i.id);
  } else {
    save();
    render();
    ren(i.id);
  }
}
function ren(id) {
  const i = get(id);
  render();
  const el = document.querySelector(`.row[data-tree="1"][data-id="${id}"] .nm`);
  if (!el) return;
  el.innerHTML = `<input value="${esc(i.n)}">`;
  const inpEl = el.firstChild;
  inpEl.focus();
  inpEl.select();
  const ok = () => {
    inpEl.onblur = null;
    i.n = inpEl.value.trim() || i.n;
    save();
    render();
    head();
  };
  inpEl.onblur = ok;
  inpEl.onclick = (e) => e.stopPropagation();
  inpEl.onkeydown = (e) => {
    if (e.key == "Enter") ok();
    if (e.key == "Escape") {
      e.stopPropagation();
      inpEl.onblur = null;
      render();
    }
  };
}
function purge(id) {
  const k = new Set([id]);
  let c = 1;
  while (c) {
    c = 0;
    S.items.forEach((i) => {
      if (!k.has(i.id) && k.has(i.p)) {
        k.add(i.id);
        c = 1;
      }
    });
  }
  S.items = S.items.filter((i) => !k.has(i.id));
  return k;
}
function del(id) {
  const k = purge(id);
  if (k.has(S.cur)) {
    const next = S.items.find((i) => i.t == "note" && !hid(i));
    S.cur = next ? next.id : null;
    if (S.cur) syncUrl(S.cur, true);
  }
  save();
  render();
  load();
}
/* Confirmação de exclusão em diálogo com o nome da página, vinculada ao ID:
   nunca vaza para a próxima página (item 5). */
function confirmDel(id) {
  const i = get(id);
  if (!i) return;
  ask(
    "Excluir “" + i.n + "”?",
    "A página e as subpáginas dela serão excluídas. Isso não tem desfazer.",
    [
      ["Excluir", () => del(id)],
      ["Cancelar"],
    ],
  );
}
$("#tr").onclick = (e) => {
  const a = e.target.closest("[data-a]"),
    r = e.target.closest(".row, .srow");
  if (!r) return;
  const id = r.dataset.id,
    i = get(id),
    k = a && a.dataset.a;
  if (k == "nn") mk("note", id);
  else if (k == "np") {
    const c = newSub(id);
    get(id).h += pgb(c);
    go(c.id);
  } else if (k == "tg") {
    i.o = !i.o;
    save();
    render();
  } else if (k == "menu") {
    pop(
      a,
`<div class="it" data-c="rn">${svgIcon("pencil")} Renomear</div><div class="it" data-c="np">${svgIcon("plus")} Nova subpágina</div><div class="it" data-c="del">${svgIcon("trash")} Excluir</div>`,
      (c) => {
        if (c == "rn") ren(id);
        else if (c == "np") {
          const ch = newSub(id);
          get(id).h += pgb(ch);
          go(ch.id);
          scrollRowIntoView(ch.id);
        } else if (c == "del") confirmDel(id);
      },
    );
  }
  else if (i.t == "folder") {
    i.o = !i.o;
    save();
    render();
  } else {
    openNote(id);
    setSideOpen(false);
  }
};
$("#nn").onclick = () => mk("note", null);
const tgSide = () => {
  if (innerWidth <= 900) setSideOpen(!$("#side").classList.contains("open"));
  else {
    document.body.classList.toggle("col");
    try {
      localStorage.setItem(
        "barra",
        document.body.classList.contains("col") ? "1" : "",
      );
    } catch (e) {}
    updateStorageMeter(false);
  }
};
$("#hb").onclick = $("#sc").onclick = $("#hb2").onclick = tgSide;
if ($("#side-scrim")) $("#side-scrim").onclick = () => setSideOpen(false);
window.addEventListener("resize", () => {
  if (innerWidth > 900) setSideOpen(false);
});
$("#wd").onclick = () => {
  document.body.classList.toggle("wide");
  try {
    localStorage.setItem(
      "larg",
      document.body.classList.contains("wide") ? "1" : "",
    );
  } catch (e) {}
};
try {
  if (localStorage.getItem("barra")) document.body.classList.add("col");
  if (localStorage.getItem("larg")) document.body.classList.add("wide");
} catch (e) {}
/* ---------- note header ---------- */
function load() {
  if ($("#gutter")) $("#gutter").hidden = true;
  const i = get(S.cur);
  $("#main").hidden = !i;
  $("#empty").hidden = !!i;
  if (!i) return;
  $("#ti").value = i.n;
  ed.innerHTML = i.h;
  ed.querySelectorAll(".pg").forEach((g) => {
    const c = get(g.dataset.pg);
    if (!c || c.p != i.id || c.del) g.remove();
    else {
      g.childNodes[0].textContent = (c.ic || "📄") + " ";
      g.lastElementChild.textContent = c.n;
    }
  });
  S.items
    .filter(
      (x) => x.p == i.id && !x.del && !ed.querySelector(`.pg[data-pg="${x.id}"]`),
    )
    .forEach((c) => ed.insertAdjacentHTML("beforeend", pgb(c)));
  if (!ed.children.length) ed.innerHTML = "<p><br></p>";
  ensureTail(ed);
  ensureBids();
  i.h = ed.innerHTML;
  ed.classList.toggle(
    "is-empty",
    !ed.textContent.replace(/[\s\u200b]/g, "") &&
      !ed.querySelector("img,table,hr,.pg,.cb"),
  );
  if (typeof clearSel == "function") clearSel();
  ed.querySelectorAll(".cb").forEach((b) => {
    const s = b.querySelector(".cl"),
      c = b.querySelector(".cc");
    if (s) s.value = b.dataset.lang || "text";
    if (c) c.textContent = "Copiar";
    const pr = b.querySelector("pre");
    if (pr) hlPre(pr);
  });
  head();
  if (typeof autoTitle == "function") autoTitle();
  if (typeof updateToc == "function") updateToc();
  if (typeof updateEdited == "function") updateEdited();
  if (!histApplying) {
    histLast = snap();
    histGroup = "";
  }
}
function head() {
  const i = get(S.cur);
  if (!i) return;
  {
    const a = [];
    let q = get(i.p);
    while (q) {
      a.unshift(q);
      q = get(q.p);
    }
    const parts = a.map(
      (x) =>
        `<a data-id="${x.id}" title="${esc(x.n)}">${esc(x.ic || "📄")} ${esc(x.n)}</a>`,
    );
    parts.push(
      `<span class="bc-cur">${esc(i.ic || "📄")} ${esc(i.n)}</span>`,
    );
    $("#bc").innerHTML = parts.join('<span class="bc-sep">/</span>');
  }
  const fav = $("#fav");
  fav.innerHTML = svgIcon(i.f ? "star-fill" : "star");
  fav.classList.toggle("on", !!i.f);
  fav.setAttribute("aria-pressed", i.f ? "true" : "false");
  fav.title = i.f ? "Remover dos favoritos" : "Favoritar";
  fav.setAttribute("aria-label", fav.title);
  $("#pi").textContent = i.ic || "📄";
  const hasCover = i.cover !== false;
  if ($("#cover")) $("#cover").hidden = !hasCover;
  if ($("#head")) $("#head").classList.toggle("has-cover", hasCover);
  const coverBtn = $("#cover-toggle");
  if (coverBtn) {
    coverBtn.innerHTML = svgIcon("image") + (hasCover ? " Ocultar capa" : " Mostrar capa");
    coverBtn.setAttribute("aria-pressed", hasCover ? "true" : "false");
  }
}
function autoTitle() {
  const t = $("#ti");
  if (!t || t.tagName != "TEXTAREA") return;
  t.style.height = "auto";
  t.style.height = t.scrollHeight + "px";
}
$("#ti").oninput = (e) => {
  const i = get(S.cur);
  e.target.value = e.target.value.replace(/\n/g, " ");
  i.n = e.target.value || "Sem título";
  i.up = Date.now();
  autoTitle();
  sv();
  render();
  head();
  histCommit("type");
};
/* Enter no título da página desce para o corpo (Correção 4) */
$("#ti").onkeydown = (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    ed.focus();
    let first = ed.firstElementChild;
    if (!first) {
      first = document.createElement("p");
      first.innerHTML = "<br>";
      ed.appendChild(first);
      inp();
    }
    const r = document.createRange();
    const s = getSelection();
    if (first.matches(".todo")) {
      const sp = first.querySelector("span") || first;
      r.selectNodeContents(sp);
      r.collapse(false);
    } else if (first.getAttribute("contenteditable") === "false" || first.matches(".pg,.cb,table,hr,.callout,.tg")) {
      const p = document.createElement("p");
      p.innerHTML = "<br>";
      first.before(p);
      r.setStart(p, 0);
      r.collapse(true);
      inp();
    } else {
      r.selectNodeContents(first);
      r.collapse(false);
    }
    s.removeAllRanges();
    s.addRange(r);
    sr = r.cloneRange();
  }
};
$("#fav").onclick = () => {
  const i = get(S.cur);
  i.f = !i.f;
  save();
  render();
  head();
};
function toggleCover() {
  const i = get(S.cur);
  if (!i) return;
  if (i.cover === false) delete i.cover;
  else i.cover = false;
  save();
  head();
}
if ($("#cover-toggle")) $("#cover-toggle").onclick = toggleCover;
$("#dl").onclick = () => confirmDel(S.cur);
$("#mv").onclick = (e) => {
  const i = get(S.cur),
    f = [
      ["root", "Raiz"],
      ...S.items
        .filter((x) => !isDesc(x, i.id) && !hid(x))
        .map((x) => [x.id, path(x.id), x.t == "folder" ? "folder" : "file"]),
    ];
  pop(
    e.currentTarget,
    f
      .map((x) => `<div class="it" data-c="${x[0]}">${svgIcon(x[2] || "folder")} ${esc(x[1])}</div>`)
      .join(""),
    (c) => {
      i.p = c == "root" ? null : c;
      if (i.p) get(i.p).o = 1;
      save();
      render();
      head();
    },
  );
};
/* ---------- popover ---------- */
function pop(b, h, f) {
  const p = $("#pop");
  p.innerHTML = h;
  p.hidden = false;
  const r = b.getBoundingClientRect();
  p.style.left = Math.max(4, Math.min(r.left, innerWidth - 260)) + "px";
  p.style.top = Math.min(r.bottom + 6, innerHeight - 240) + "px";
  p.onclick = (e) => {
    const t = e.target.closest("[data-c]");
    if (t) {
      p.hidden = true;
      f(t.dataset.c);
    }
  };
  const ins = [...p.querySelectorAll("input")];
  ins.forEach(
    (n) =>
      (n.onkeydown = (e) => {
        if (e.key == "Enter") p.querySelector("button").click();
      }),
  );
  (ins.find((x) => !x.value) || ins[0] || { focus() {} }).focus();
}
document.addEventListener("mousedown", (e) => {
  if (!e.target.closest("#pop")) $("#pop").hidden = true;
  if (!e.target.closest("#sl")) {
    sm = null;
    $("#sl").hidden = true;
  }
});
const COLF = [
    "#e5484d",
    "#f08c3a",
    "#d9a406",
    "#3fb06b",
    "#1aa39a",
    "#3b8eea",
    "#8e6cf0",
    "#e0539b",
    "#9b9aa8",
  ],
  COLB = [
    "rgba(255,99,99,.32)",
    "rgba(255,169,77,.34)",
    "rgba(255,212,59,.38)",
    "rgba(105,219,124,.30)",
    "rgba(77,212,172,.30)",
    "rgba(77,171,247,.32)",
    "rgba(151,117,250,.34)",
    "rgba(247,131,172,.32)",
    "rgba(134,142,150,.30)",
  ],
  mkSw = (l, t) =>
    l
      .map(
        (c) => `<span class="sw" data-c="${c}" style="background:${c}"></span>`,
      )
      .join("") + `<div class="it" data-c="d">${t}</div>`,
  SWF = mkSw(COLF, "Padrão (remover cor)"),
  SWB = mkSw(COLB, "Sem destaque");
/* ---------- editor commands ---------- */
document.addEventListener("selectionchange", () => {
  const s = getSelection();
  if (s.rangeCount && ed.contains(s.anchorNode))
    sr = s.getRangeAt(0).cloneRange();
  tbar();
  bubble();
});
function ex(c, v) {
  ed.focus();
  if (sr) {
    const s = getSelection();
    s.removeAllRanges();
    s.addRange(sr);
  }
  document.execCommand(c, false, v);
}
const blk = (t) =>
    ex(
      "formatBlock",
      document.queryCommandValue("formatBlock").toLowerCase() == t ? "p" : t,
    ),
  A = {
    h1: () => blk("h1"),
    h2: () => blk("h2"),
    h3: () => blk("h3"),
    b: () => ex("bold"),
    i: () => ex("italic"),
    u: () => ex("underline"),
    s: () => ex("strikeThrough"),
    code: () =>
      ex(
        "insertHTML",
        '<code style="background-color: rgba(255,99,99,.32)">' +
          esc(getSelection().toString() || "código") +
          "</code>\u200b",
      ),
    ul: () => ex("insertUnorderedList"),
    ol: () => ex("insertOrderedList"),
    todo: () => ex("insertHTML", TODO),
    quote: () => blk("blockquote"),
    call: () =>
      ex(
        "insertHTML",
        '<div class="callout"><span contenteditable="false">💡</span><div>Destaque</div></div><p><br></p>',
      ),
    pre: () =>
      ex("insertHTML", cbk(esc(getSelection().toString() || "// código"))),
    hr: () => ex("insertHorizontalRule"),
    undo: () => doUndo(),
    redo: () => doRedo(),
    clr: () => ex("removeFormat"),
    l: () => ex("justifyLeft"),
    c: () => ex("justifyCenter"),
    r: () => ex("justifyRight"),
    img: () => $("#file").click(),
    tab: () =>
      ex(
        "insertHTML",
        "<table><tr><th>Título</th><th>Título</th><th>Título</th></tr><tr><td><br></td><td><br></td><td><br></td></tr><tr><td><br></td><td><br></td><td><br></td></tr></table><p><br></p>",
      ),
    col2: () => cols(2),
    col3: () => cols(3),
    pg: () => subpage(),
    tog: () =>
      ex(
        "insertHTML",
        '<div class="tg"><div class="th"><span class="ar" contenteditable="false">▾</span><span>Alternar</span></div><div class="tc">Conteúdo</div></div><p><br></p>',
      ),
  };
$("#tb").onmousedown = (e) => {
  if (e.target.closest("button")) e.preventDefault();
};
$("#tb-more-btn").onclick = (e) => {
  e.stopPropagation();
  const m = $("#tb-more");
  m.hidden = !m.hidden;
  bubble();
};
const caretA = () => {
  let r = sr && sr.getBoundingClientRect();
  if (!r || (!r.top && !r.bottom)) {
    const n = sr && sr.startContainer,
      el = n && (n.nodeType == 3 ? n.parentElement : n);
    r = el ? el.getBoundingClientRect() : { left: 300, bottom: 200 };
  }
  return { getBoundingClientRect: () => r };
};
A.fc = (b) =>
  pop(b || caretA(), SWF, (c) =>
    ex("foreColor", c == "d" ? getComputedStyle(ed).color : c),
  );
A.bg = (b) =>
  pop(b || caretA(), SWB, (c) =>
    ex("hiliteColor", c == "d" ? "transparent" : c),
  );
A.link = (b) =>
  pop(
    b || caretA(),
    `<input id="ln" placeholder="Nome do link" value="${esc(sr ? sr.toString() : "")}"><input id="lu" placeholder="https://…"><button data-c="ok">OK</button>`,
    () => {
      let u = $("#lu").value.trim(),
        n = $("#ln").value.trim();
      if (!u) return;
      if (!/^(https?:|mailto:)/.test(u)) u = "https://" + u;
      ex(
        "insertHTML",
        `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(n || u)}</a>&nbsp;`,
      );
    },
  );
$("#tb").onclick = (e) => {
  const b = e.target.closest("button[data-a]");
  if (b) {
    A[b.dataset.a](b);
    $("#tb-more").hidden = true;
  }
};
/* Barra de formatação flutuante: perto da seleção no desktop e
   ancorada acima do teclado virtual em telas de toque. */
let tbHover = false;
const coarsePointer = () =>
  !!(window.matchMedia && matchMedia("(pointer: coarse)").matches);
function dockToolbar() {
  const t = $("#tb");
  t.classList.add("on", "dock");
  t.style.left = "";
  t.style.top = "";
}
function bubble() {
  const s = getSelection(),
    t = $("#tb"),
    n = s.anchorNode,
    el = n && (n.nodeType == 3 ? n.parentElement : n);
  if (
    !s.rangeCount ||
    s.isCollapsed ||
    !el ||
    !ed.contains(el) ||
    el.closest(".cb")
  ) {
    if (
      (!el || ed.contains(el)) &&
      (t.contains(document.activeElement) || document.activeElement === ed || tbHover)
    ) {
      dockToolbar();
      return;
    }
    t.classList.remove("on", "dock");
    $("#tb-more").hidden = true;
    return;
  }
  if (coarsePointer()) {
    dockToolbar();
    return;
  }
  const r = s.getRangeAt(0).getBoundingClientRect();
  if (!r.width && !r.height) return;
  t.classList.add("on");
  t.classList.remove("dock");
  const w = t.offsetWidth;
  const h = t.offsetHeight;
  t.style.left =
    Math.max(8, Math.min(r.left + r.width / 2 - w / 2, innerWidth - w - 8)) +
    "px";
  const aboveTop = r.top - h - 10;
  const belowTop = r.bottom + 10;
  if (aboveTop >= 8) {
    t.style.top = aboveTop + "px";
  } else {
    t.style.top = Math.min(belowTop, innerHeight - h - 8) + "px";
  }
}
ed.addEventListener("focus", () => setTimeout(bubble, 0));
ed.addEventListener("blur", () => setTimeout(bubble, 0));
ed.addEventListener("mouseenter", () => { tbHover = true; bubble(); });
ed.addEventListener("mouseleave", () => { tbHover = false; bubble(); });
function syncKeyboardOffset() {
  const vv = window.visualViewport;
  const offset = vv ? Math.max(0, innerHeight - vv.height - vv.offsetTop) : 0;
  document.documentElement.style.setProperty("--kb-offset", offset + "px");
  if ($("#tb").classList.contains("dock")) bubble();
}
if (window.visualViewport) {
  visualViewport.addEventListener("resize", syncKeyboardOffset);
  visualViewport.addEventListener("scroll", syncKeyboardOffset);
  syncKeyboardOffset();
}
$("#ff").onchange = (e) => {
  if (e.target.value) ex("fontName", e.target.value);
  e.target.value = "";
  $("#tb-more").hidden = true;
};
$("#fs").onchange = (e) => {
  if (e.target.value) ex("fontSize", e.target.value);
  e.target.value = "";
  $("#tb-more").hidden = true;
};
/* images (reduzidas para caber no armazenamento) */
function addImg(f) {
  const r = new FileReader();
  r.onload = () => {
    const im = new Image();
    im.onload = () => {
      const k = Math.min(1, 1200 / im.width),
        c = document.createElement("canvas");
      c.width = im.width * k;
      c.height = im.height * k;
      c.getContext("2d").drawImage(im, 0, 0, c.width, c.height);
      ex(
        "insertImage",
        c.toDataURL(f.type == "image/png" ? "image/png" : "image/jpeg", 0.85),
      );
    };
    im.src = r.result;
  };
  r.readAsDataURL(f);
}
$("#file").onchange = (e) => {
  if (e.target.files[0]) addImg(e.target.files[0]);
  e.target.value = "";
};
ed.onpaste = (e) => {
  const pn = getSelection().anchorNode,
    pe = pn && (pn.nodeType == 3 ? pn.parentElement : pn);
  if (pe && pe.closest && pe.closest(".cb pre")) {
    e.preventDefault();
    document.execCommand(
      "insertText",
      false,
      e.clipboardData.getData("text/plain"),
    );
    hlSoon();
    return;
  }
  const f = [...e.clipboardData.files].find((f) => f.type.startsWith("image/"));
  if (f) {
    e.preventDefault();
    addImg(f);
  }
};
ed.ondrop = (e) => {
  const f = [...e.dataTransfer.files].find((f) => f.type.startsWith("image/"));
  if (f) {
    e.preventDefault();
    addImg(f);
  }
};
ed.onfocus = () => {
  document.execCommand("styleWithCSS", false, true);
  document.execCommand("defaultParagraphSeparator", false, "p");
};
ed.addEventListener("change", (e) => {
  if (e.target.type == "checkbox") {
    e.target.toggleAttribute("checked", e.target.checked);
    inp();
  }
});
/* ---------- histórico granular (item 9) ----------
   Pilhas transitórias em memória (fora do JSON): cada entrada é o estado
   anterior da página (HTML + título + cursor por ID de bloco). Digitação é
   agrupada em janelas de ~700 ms; operações estruturais viram entrada própria. */
let histUndo = [],
  histRedo = [],
  histLast = null,
  histLastPush = 0,
  histGroup = "",
  histApplying = false,
  histForce = false,
  composing = false;
function ensureBids() {
  const seen = new Set();
  [...ed.children].forEach((el) => {
    let b = el.dataset ? el.dataset.bid : null;
    if (!b || seen.has(b)) {
      b = uid();
      if (el.dataset) el.dataset.bid = b;
    }
    seen.add(b);
  });
}
function caretInfo() {
  const s = getSelection();
  if (!s.rangeCount || !ed.contains(s.anchorNode)) return null;
  const blk = blockAt(s.anchorNode);
  if (!blk) return null;
  const r = document.createRange();
  r.setStart(blk, 0);
  r.setEnd(s.anchorNode, s.anchorOffset);
  return {
    bid: blk.dataset ? blk.dataset.bid : null,
    idx: [...ed.children].indexOf(blk),
    off: r.toString().length,
  };
}
function snap() {
  const i = get(S.cur);
  return {
    page: S.cur,
    html: ed.innerHTML,
    title: i ? i.n : "",
    caret: caretInfo(),
  };
}
function histCommit(kind) {
  if (histApplying) return;
  if (!histLast || histLast.page != S.cur) {
    histLast = snap();
    return;
  }
  const i = get(S.cur);
  if (ed.innerHTML == histLast.html && (!i || i.n == histLast.title)) return;
  const now = Date.now();
  const grouped =
    kind == "type" && histGroup == "type" && now - histLastPush < 700 && !histForce;
  if (!grouped) {
    histUndo.push(histLast);
    if (histUndo.length > 200) histUndo.shift();
    histRedo = [];
    histLastPush = now;
  }
  histGroup = kind;
  histForce = false;
  histLast = snap();
}
function restoreCaret(c) {
  if (!c) return;
  const blk =
    (c.bid && ed.querySelector(`[data-bid="${c.bid}"]`)) ||
    ed.children[Math.min(c.idx, ed.children.length - 1)];
  if (!blk) return;
  ed.focus();
  let left = c.off,
    node = null,
    off = 0;
  const walk = (el) => {
    for (const ch of el.childNodes) {
      if (node) return;
      if (ch.nodeType == 3) {
        if (left <= ch.data.length) {
          node = ch;
          off = left;
          return;
        }
        left -= ch.data.length;
      } else if (ch.nodeType == 1) walk(ch);
    }
  };
  walk(blk);
  const r = document.createRange();
  if (node) r.setStart(node, off);
  else r.setStart(blk, 0);
  r.collapse(true);
  const s = getSelection();
  s.removeAllRanges();
  s.addRange(r);
  sr = r.cloneRange();
}
function histRestore(target) {
  histApplying = true;
  try {
    if (target.page != S.cur && get(target.page) && !hid(get(target.page))) {
      S.cur = target.page;
      syncUrl(S.cur, true);
      render();
      load();
    }
    ed.innerHTML = target.html;
    const i = get(S.cur);
    if (i && target.title) {
      i.n = target.title;
      $("#ti").value = target.title;
      if ($("#ti").tagName == "TEXTAREA") autoTitle();
    }
    ensureBids();
    inp();
    render();
    head();
    restoreCaret(target.caret);
    histLast = snap();
    histGroup = "";
  } finally {
    histApplying = false;
  }
}
function doUndo() {
  if (!histUndo.length) return;
  histRedo.push(snap());
  histRestore(histUndo.pop());
}
function doRedo() {
  if (!histRedo.length) return;
  histUndo.push(snap());
  histRestore(histRedo.pop());
}
ed.addEventListener("compositionstart", () => (composing = true));
ed.addEventListener("compositionend", () => (composing = false));
ed.addEventListener("beforeinput", (e) => {
  if (e.inputType == "historyUndo") {
    e.preventDefault();
    doUndo();
  } else if (e.inputType == "historyRedo") {
    e.preventDefault();
    doRedo();
  }
});
document.addEventListener("keydown", (e) => {
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
  const k = e.key.toLowerCase();
  if (k != "z" && k != "y") return;
  const t = e.target;
  const inEd = t == ed || (t.closest && t.closest("#ed"));
  const inTitle = t == $("#ti");
  if (!inEd && !inTitle) return;
  e.preventDefault();
  if (k == "y" || e.shiftKey) doRedo();
  else doUndo();
});
function inp(kind) {
  const i = get(S.cur);
  if (i) {
    if (ed.innerHTML == "<br>") ed.innerHTML = "";
    ensureBids();
    [...ed.childNodes].forEach((n) => {
      if (n.nodeType == 3 && n.textContent.trim()) {
        const p = document.createElement("p");
        n.replaceWith(p);
        p.append(n);
        setCaret(p);
      }
    });
    ensureTail(ed);
    ensureBids();
    if (i.h != ed.innerHTML && !histApplying) i.up = Date.now();
    i.h = ed.innerHTML;
    ed.classList.toggle(
      "is-empty",
      !ed.textContent.replace(/[\s\u200b]/g, "") &&
        !ed.querySelector("img,table,hr,.pg,.cb"),
    );
    let ch = false;
    S.items.forEach((x) => {
      const has = ed.querySelector(`.pg[data-pg="${x.id}"]`);
      if (x.p == i.id && !x.del && !has) {
        x.del = Date.now();
        ch = true;
      } else if (x.del && has && !isDesc(i, x.id)) {
        delete x.del;
        x.p = i.id;
        ch = true;
      }
    });
    if (ch) {
      save();
      render();
    }
    sv();
    histCommit(kind || "op");
    if (typeof updateToc == "function") updateToc();
    if (typeof updateEdited == "function") updateEdited();
  }
  slash();
}
ed.oninput = (e) => {
  const converted = shortcut(e);
  const typing =
    !converted &&
    /^(insertText|deleteContentBackward|deleteContentForward|insertCompositionText)$/.test(
      e.inputType || "",
    );
  inp(typing ? "type" : "op");
  hlSoon();
};

/* ---------- helpers de bloco independente (Correção 1) ---------- */
function cleanClone(frag) {
  const d = document.createElement("div");
  d.appendChild(frag);
  d.querySelectorAll("span[style]").forEach((sp) => {
    sp.style.fontSize = "";
    sp.style.fontWeight = "";
    if (!sp.getAttribute("style")) sp.replaceWith(...sp.childNodes);
  });
  return d.innerHTML;
}

function splitBlockOnEnter(blk, s) {
  const rAfter = document.createRange();
  rAfter.setStart(s.anchorNode, s.anchorOffset);
  rAfter.setEnd(blk, blk.childNodes.length);
  const tailHtml = cleanClone(rAfter.extractContents()).trim();

  if (!blk.textContent.trim() && !blk.querySelector("img,br")) {
    blk.innerHTML = "<br>";
  }

  const np = document.createElement("p");
  np.innerHTML = tailHtml || "<br>";
  blk.after(np);

  const nr = document.createRange();
  nr.setStart(np, 0);
  nr.collapse(true);
  s.removeAllRanges();
  s.addRange(nr);
  sr = nr.cloneRange();
  inp();
}

/* ---------- menu "/" previsível (Correção 2) ---------- */
const nf = (s) =>
    s
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase(),
  SL = [
    ["h1", "Título 1", "h1 titulo heading grande", "H1", "Cabeçalho principal de seção", "Blocos"],
    ["h2", "Título 2", "h2 titulo heading", "H2", "Subtítulo médio de seção", "Blocos"],
    ["h3", "Título 3", "h3 titulo heading pequeno", "H3", "Subtítulo menor", "Blocos"],
    ["ul", "Lista com marcadores", "lista bullet", "•", "Lista simples com pontos", "Blocos"],
    ["ol", "Lista numerada", "lista 1.", "1.", "Lista ordenada por números", "Blocos"],
    ["todo", "Tarefa", "checkbox todo checklist", "☑", "Item de checklist marcável", "Blocos"],
    ["quote", "Citação", "citacao quote", "❝", "Destaque para citação ou trecho", "Blocos"],
    ["call", "Destaque", "callout aviso nota", "💡", "Caixa colorida de observação", "Blocos"],
    ["pre", "Bloco de código", "codigo code", "{ }", "Trecho de código com sintaxe", "Blocos"],
    ["hr", "Divisor", "linha separador", "—", "Linha horizontal divisória", "Blocos"],
    ["img", "Imagem", "foto figura", "🖼", "Enviar imagem do dispositivo", "Blocos"],
    ["tab", "Tabela", "table", "▦", "Grade editável de linhas e colunas", "Blocos"],
    ["col2", "2 colunas", "colunas", "▥", "Dividir conteúdo lado a lado", "Blocos"],
    ["col3", "3 colunas", "colunas", "Ⅲ", "Dividir conteúdo em 3 colunas", "Blocos"],
    ["tog", "Bloco recolhível", "toggle", "▸", "Seção expansível com conteúdo", "Blocos"],
    ["pg", "Subpágina", "pagina sub", "📄", "Criar página aninhada dentro desta", "Blocos"],
    ["b", "Negrito", "bold", "B", "Deixar texto selecionado em negrito", "Formatação"],
    ["i", "Itálico", "italic", "I", "Inclinar texto em itálico", "Formatação"],
    ["u", "Sublinhado", "underline", "U", "Sublinhar trecho de texto", "Formatação"],
    ["s", "Tachado", "strike", "S", "Riscar texto ao meio", "Formatação"],
    ["code", "Código inline", "codigo code", "</>", "Destacar comando ou variável", "Formatação"],
    ["fc", "Cor do texto", "cor color", "A", "Alterar a cor da fonte", "Formatação"],
    ["bg", "Cor de fundo", "destaque highlight cor", "🖍", "Aplicar marca-texto colorido", "Formatação"],
    ["link", "Link", "url", "🔗", "Inserir endereço externo clicável", "Formatação"],
    ["clr", "Limpar formatação", "clear", "Tx", "Remover estilos do texto", "Formatação"],
  ],
  BLOCK_CMDS = new Set([
    "h1", "h2", "h3", "ul", "ol", "todo", "quote", "call",
    "pre", "hr", "img", "tab", "col2", "col3", "tog", "pg",
  ]);

const SL_ICON = {
  ul: "list", todo: "check-square", quote: "quote", call: "bulb",
  pre: "code", img: "image", tab: "table", col2: "columns",
  col3: "columns", tog: "chevron-right", pg: "file-plus", link: "link",
};
const drawSl = () => {
  let lastGrp = null;
  $("#sl").innerHTML = sm.l
    .map((x, k) => {
      const grp = x[5];
      const header = grp !== lastGrp ? `<div class="sl-grp">${esc(grp)}</div>` : "";
      lastGrp = grp;
      return (
        header +
        `<div class="sl-it${k == si ? " on" : ""}" data-k="${k}">
          <span class="sl-ic">${SL_ICON[x[0]] ? svgIcon(SL_ICON[x[0]]) : esc(x[3])}</span>
          <div class="sl-tx">
            <div class="sl-tt">${esc(x[1])}</div>
            <div class="sl-ds">${esc(x[4])}</div>
          </div>
        </div>`
      );
    })
    .join("");
  const o = $("#sl .sl-it.on");
  if (o) o.scrollIntoView({ block: "nearest" });
};

function slash() {
  const s = getSelection(),
    n = s.anchorNode,
    menu = $("#sl"),
    off = () => {
      menu.hidden = true;
      sm = null;
    };
  if (!s.isCollapsed || !n || !ed.contains(n)) return off();
  const el = n.nodeType == 3 ? n.parentElement : n;
  if (el && el.closest && el.closest(".cb pre")) return off();

  if (n.nodeType != 3) return off();
  const before = n.textContent.slice(0, s.anchorOffset);
  const m = before.match(/\/([^\s/]*)$/);
  if (!m) return off();

  const q = nf(m[1]),
    l = SL.filter((x) => nf(x[1] + " " + x[2] + " " + x[4]).includes(q));
  if (!l.length) return off();
  if (!sm || sm.q !== q) si = 0;
  sm = { n, o: s.anchorOffset, len: m[1].length + 1, l, q };
  si = Math.min(si, l.length - 1);
  drawSl();
  const r = s.getRangeAt(0).getBoundingClientRect(),
    b = n.parentElement.getBoundingClientRect();
  const left = Math.max(8, Math.min(r.left || b.left, innerWidth - 300));
  const estH = Math.min(340, l.length * 46 + 48);
  const top =
    (r.bottom || b.bottom) + 6 + estH <= innerHeight
      ? (r.bottom || b.bottom) + 6
      : Math.max(8, (r.top || b.top) - estH - 6);
  menu.style.left = left + "px";
  menu.style.top = top + "px";
  menu.hidden = false;
}

function insertBlockAtCursor(cmd, curBlk) {
  const s = getSelection();
  const hasContent =
    curBlk &&
    (curBlk.textContent.replace(/[\s\u200b]/g, "").length > 0 ||
      curBlk.querySelector("img,input,table,hr"));

  let target;
  if (!curBlk || hasContent || curBlk.getAttribute("contenteditable") === "false" || curBlk.matches(".pg,.cb,table,hr,.callout,.tg,.todo")) {
    target = document.createElement("p");
    target.innerHTML = "<br>";
    if (curBlk) curBlk.after(target);
    else ed.appendChild(target);
  } else {
    target = curBlk;
  }

  const r = document.createRange();
  r.setStart(target, 0);
  r.collapse(true);
  s.removeAllRanges();
  s.addRange(r);
  sr = r.cloneRange();

  if (cmd == "h1" || cmd == "h2" || cmd == "h3" || cmd == "quote") {
    const nb = document.createElement(cmd == "quote" ? "blockquote" : cmd);
    nb.innerHTML = "<br>";
    target.replaceWith(nb);
    const nr = document.createRange();
    nr.setStart(nb, 0);
    nr.collapse(true);
    s.removeAllRanges();
    s.addRange(nr);
    sr = nr.cloneRange();
    inp();
    return;
  }

  if (cmd == "todo") {
    const wrap = document.createElement("div");
    wrap.innerHTML = TODO;
    const td = wrap.firstElementChild;
    target.replaceWith(td);
    const sp = td.querySelector("span");
    const nr = document.createRange();
    nr.selectNodeContents(sp);
    nr.collapse(false);
    s.removeAllRanges();
    s.addRange(nr);
    sr = nr.cloneRange();
    inp();
    return;
  }

  if (cmd == "ul" || cmd == "ol") {
    const list = document.createElement(cmd);
    const li = document.createElement("li");
    li.innerHTML = "<br>";
    list.appendChild(li);
    target.replaceWith(list);
    const nr = document.createRange();
    nr.setStart(li, 0);
    nr.collapse(true);
    s.removeAllRanges();
    s.addRange(nr);
    sr = nr.cloneRange();
    inp();
    return;
  }

  if (cmd == "hr") {
    const hr = document.createElement("hr");
    const nextP = document.createElement("p");
    nextP.innerHTML = "<br>";
    target.replaceWith(hr, nextP);
    const nr = document.createRange();
    nr.setStart(nextP, 0);
    nr.collapse(true);
    s.removeAllRanges();
    s.addRange(nr);
    sr = nr.cloneRange();
    inp();
    return;
  }

  A[cmd]();
  if (target.isConnected && !target.textContent.replace(/[\s\u200b]/g, "") && !target.querySelector("img,br")) {
    target.remove();
  }
  inp();
}

function pick(k) {
  const { n, o, len, l } = sm,
    r = document.createRange();
  r.setStart(n, o - len);
  r.setEnd(n, o);
  r.deleteContents();
  const s = getSelection();
  s.removeAllRanges();
  s.addRange(r);
  sr = r.cloneRange();
  sm = null;
  $("#sl").hidden = true;

  const f = l[k][0];
  const curBlk = blockAt(r.startContainer);

  if (BLOCK_CMDS.has(f)) {
    insertBlockAtCursor(f, curBlk);
    return;
  }

  ["fc", "bg", "link"].includes(f) ? setTimeout(() => A[f](), 0) : A[f]();
}
$("#sl").onmousedown = (e) => {
  e.preventDefault();
  const d = e.target.closest("[data-k]");
  if (d) pick(+d.dataset.k);
};

/* Clique na área vazia abaixo do conteúdo cria bloco novo no fim com cursor (Correção 4) */
ed.addEventListener("mousedown", (e) => {
  if (e.target !== ed) return;
  const last = ed.lastElementChild;
  if (!last) {
    e.preventDefault();
    const p = document.createElement("p");
    p.innerHTML = "<br>";
    ed.appendChild(p);
    setCaret(p);
    inp();
    return;
  }
  const lastRect = last.getBoundingClientRect();
  if (e.clientY > lastRect.bottom) {
    e.preventDefault();
    ed.focus();
    const isEmptyP =
      last.tagName === "P" &&
      !last.textContent.replace(/[\s\u200b]/g, "") &&
      !last.querySelector("img");
    let target = last;
    if (!isEmptyP) {
      target = document.createElement("p");
      target.innerHTML = "<br>";
      ed.appendChild(target);
      inp();
    }
    const r = document.createRange();
    r.setStart(target, 0);
    r.collapse(true);
    const s = getSelection();
    s.removeAllRanges();
    s.addRange(r);
    sr = r.cloneRange();
  }
});

ed.onkeydown = (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "e") {
    e.preventDefault();
    A.code();
    return;
  }
  if (sm) {
    const n = sm.l.length;
    if (e.key == "ArrowDown" || e.key == "ArrowUp") {
      e.preventDefault();
      si = (si + (e.key == "ArrowDown" ? 1 : n - 1)) % n;
      drawSl();
      return;
    }
    if (e.key == "Enter" || e.key == "Tab") {
      e.preventDefault();
      pick(si);
      return;
    }
    if (e.key == "Escape") {
      e.preventDefault();
      sm = null;
      $("#sl").hidden = true;
      return;
    }
  }
  const s = getSelection(),
    el =
      s.anchorNode &&
      (s.anchorNode.nodeType == 3 ? s.anchorNode.parentElement : s.anchorNode);
  if (!el || !el.closest) return;
  const cell = el.closest("td,th");
  if (e.key == "Tab" && cell) {
    e.preventDefault();
    const cs = [...cell.closest("table").querySelectorAll("td,th")],
      nx = cs[cs.indexOf(cell) + (e.shiftKey ? -1 : 1)];
    if (nx) setCaret(nx);
    return;
  }
  if (e.key == "Tab") {
    e.preventDefault();
    el.closest("pre")
      ? ex("insertText", "  ")
      : ex(e.shiftKey ? "outdent" : "indent");
    return;
  }
  if (e.key == "Enter" && !e.shiftKey) {
    const t = el.closest(".todo");
    if (t) {
      e.preventDefault();
      if (!t.textContent.replace(/[\s\u200b]/g, "")) {
        const p = document.createElement("p");
        p.innerHTML = "<br>";
        t.replaceWith(p);
        const r = document.createRange();
        r.setStart(p, 0);
        r.collapse(true);
        s.removeAllRanges();
        s.addRange(r);
        sr = r.cloneRange();
      } else {
        t.insertAdjacentHTML("afterend", TODO);
        const r = document.createRange();
        r.selectNodeContents(t.nextElementSibling.querySelector("span"));
        r.collapse(false);
        s.removeAllRanges();
        s.addRange(r);
        sr = r.cloneRange();
      }
      inp();
      return;
    }

    if (el.closest("li,pre,td,th,.callout,.tg")) return;

    const curBlk = blockAt(el);
    if (curBlk && /^(H[1-3]|BLOCKQUOTE|P|DIV)$/.test(curBlk.tagName) && !curBlk.className) {
      e.preventDefault();
      if (!s.isCollapsed) s.deleteFromDocument();
      splitBlockOnEnter(curBlk, s);
      return;
    }
  }
};
/* ---------- bloco de código e tema ---------- */
const LANG = [
    ["auto", "Automático"],
    ["text", "Texto"],
    ["c", "C"],
    ["cpp", "C++"],
    ["cs", "C#"],
    ["java", "Java"],
    ["py", "Python"],
    ["js", "JavaScript"],
    ["ts", "TypeScript"],
    ["html", "HTML"],
    ["css", "CSS"],
    ["sql", "SQL"],
    ["sh", "Bash"],
    ["json", "JSON"],
    ["php", "PHP"],
    ["go", "Go"],
    ["rs", "Rust"],
  ],
  cbk = (c) =>
    `<div class="cb" data-lang="auto"><div class="ch" contenteditable="false"><select class="cl">${LANG.map((l, k) => `<option value="${l[0]}"${k ? "" : " selected"}>${l[1]}</option>`).join("")}</select><button class="cc">Copiar</button></div><pre><code>${c}</code></pre></div><p><br></p>`;
function cp(t, b) {
  const ok = () => {
      b.textContent = "Copiado!";
      setTimeout(() => (b.textContent = "Copiar"), 1200);
    },
    fb = () => {
      const x = document.createElement("textarea");
      x.value = t;
      document.body.appendChild(x);
      x.select();
      document.execCommand("copy");
      x.remove();
      ok();
    };
  if (navigator.clipboard && navigator.clipboard.writeText)
    navigator.clipboard.writeText(t).then(ok, fb);
  else fb();
}
ed.addEventListener("change", (e) => {
  if (e.target.classList.contains("cl")) {
    const s = e.target;
    s.closest(".cb").dataset.lang = s.value;
    [...s.options].forEach((o) =>
      o.toggleAttribute("selected", o.value == s.value),
    );
    hlPre(s.closest(".cb").querySelector("pre"));
    inp();
  }
});
const TH = [
    ["dark", "moon", "Escuro (roxo)", "#6552e6"],
    ["black", "moon", "Preto", "#09090b"],
    ["grafite", "palette", "Grafite", "#7ba3ff"],
    ["light", "sun", "Claro", "#f3f1fa"],
    ["auto", "monitor", "Automático (sistema)", "#9b8cff"],
  ],
  icon = () => {
    const t = document.documentElement.dataset.theme || "auto";
    const cur = TH.find((x) => x[0] == t) || TH[4];
    $("#th").innerHTML = svgIcon(cur[1]);
    $("#th").title = "Tema: " + cur[2];
    $("#th").setAttribute("aria-label", "Tema atual: " + cur[2] + ". Escolher tema");
  },
  setTh = (t) => {
    const r = document.documentElement;
    if (t == "auto") r.removeAttribute("data-theme");
    else r.dataset.theme = t;
    try {
      t == "auto"
        ? localStorage.removeItem("tema")
        : localStorage.setItem("tema", t);
    } catch (e) {}
    updateStorageMeter(false);
    icon();
  };
try {
  const t = localStorage.getItem("tema");
  if (t) document.documentElement.dataset.theme = t;
} catch (e) {}
icon();
$("#th").onclick = (e) =>
  pop(
    e.currentTarget,
    TH.map(
      (x) => `<div class="it" data-c="${x[0]}"><span class="theme-dot" style="background:${x[3]}"></span>${svgIcon(x[1])} ${x[2]}</div>`,
    ).join(""),
    setTh,
  );
/* ---------- colorir código ---------- */
const KW = {
  c: [
    "if else for while do switch case break continue return struct typedef enum union sizeof static const extern goto default volatile register inline",
    "int char float double void long short unsigned signed size_t bool FILE NULL true false",
  ],
  cpp: [
    "if else for while do switch case break continue return struct class public private protected template typename namespace using new delete static const virtual override try catch throw auto this nullptr operator",
    "int char float double void long short unsigned signed bool string vector map std true false",
  ],
  cs: [
    "if else for foreach while do switch case break continue return class struct interface public private protected static const new using namespace try catch finally throw async await var override virtual abstract readonly this null",
    "int string bool double float long void char object decimal true false",
  ],
  java: [
    "if else for while do switch case break continue return class interface extends implements public private protected static final new try catch finally throw throws import package this super abstract null",
    "int long double float boolean char byte short void String true false",
  ],
  py: [
    "def class if elif else for while in not and or is return import from as with try except finally raise pass break continue lambda yield global async await del assert",
    "None True False int str float list dict set tuple self print len range",
  ],
  js: [
    "function const let var if else for while do switch case break continue return class extends new this try catch finally throw async await import export from default typeof instanceof in of delete void null undefined",
    "true false Array Object String Number Promise Map Set console",
  ],
  go: [
    "func package import var const type struct interface if else for range switch case default break continue return go defer select chan map fallthrough",
    "int string bool float64 error nil true false byte rune",
  ],
  rs: [
    "fn let mut const struct enum impl trait pub use mod if else match for while loop in return break continue self Self as ref move async await where",
    "i32 u32 i64 u64 usize f64 bool str String Vec Option Result Some None true false",
  ],
  php: [
    "function class public private protected static if else elseif foreach for while do switch case break continue return new try catch throw echo namespace use extends implements abstract final const",
    "null true false array string int bool",
  ],
  sql: [
    "select from where insert into values update set delete create table drop alter add join inner left right outer on group by order having limit offset as and or not in is null like distinct union primary key foreign references index case when then else end",
    "int integer varchar text date timestamp boolean float decimal serial",
  ],
  sh: [
    "if then else elif fi for while do done case esac in function return exit echo cd ls export source local",
    "true false",
  ],
  json: ["", "true false null"],
};
KW.ts = [
  KW.js[0] +
    " interface type enum implements public private protected readonly as namespace",
  KW.js[1] + " string number boolean any unknown never",
];
const RX = {},
  sp = (c, t) => `<span class="${c}">${esc(t)}</span>`,
  P = {
    cmC: /\/\/[^\n]*|\/\*[\s\S]*?\*\//,
    cmH: /#[^\n]*/,
    cmS: /--[^\n]*|\/\*[\s\S]*?\*\//,
    cmCss: /\/\*[\s\S]*?\*\//,
    st: /"(?:\\.|[^"\\\n])*"|\'(?:\\.|[^\'\\\n])*\'/,
    bt: /`(?:\\.|[^`\\])*`/,
    tq: /"""[\s\S]*?"""|\'\'\'[\s\S]*?\'\'\'/,
    key: /"(?:\\.|[^"\\\n])*"(?=\s*:)/,
    num: /\b0x[0-9a-fA-F]+\b|\b\d+(?:\.\d+)?(?:[eE][+-]?\d+)?[fFlLuU]*\b/,
    fn: /\b[A-Za-z_]\w*(?=\s*\()/,
    pp: /^[ \t]*#[ \t]*\w+(?:[ \t]*<[^>\n]+>)?/,
  };
function rxFor(l) {
  if (RX[l]) return RX[l];
  const k = KW[l] || ["", ""],
    W = (s) =>
      s.trim() ? "\\b(?:" + s.trim().split(/\s+/).join("|") + ")\\b" : "(?!)",
    S = (x) => x.source;
  let p;
  if (l == "css")
    p = [
      ["hc", S(P.cmCss)],
      ["hs", S(P.st)],
      ["hk", "@[\\w-]+"],
      ["hf", "[\\w-]+(?=\\s*:)"],
      ["ht", "[.#][A-Za-z_-][\\w-]*"],
      ["hn", "-?\\d*\\.?\\d+(?:px|em|rem|%|vh|vw|ms|s|deg)?"],
    ];
  else if (l == "json")
    p = [
      ["hf", S(P.key)],
      ["hs", S(P.st)],
      ["hn", S(P.num)],
      ["hk", W(k[1])],
    ];
  else {
    const cm = l == "py" || l == "sh" ? P.cmH : l == "sql" ? P.cmS : P.cmC;
    p = [
      ["hc", S(cm) + (l == "php" ? "|" + S(P.cmH) : "")],
      [
        "hs",
        (l == "py" ? S(P.tq) + "|" : "") +
          S(P.st) +
          (l == "js" || l == "ts" || l == "go" ? "|" + S(P.bt) : ""),
      ],
    ];
    if (l == "c" || l == "cpp") p.push(["pp", S(P.pp)]);
    if (l == "sh") p.push(["ht", "\\$\\{?\\w+\\}?"]);
    if (l == "py") p.push(["hf", "@\\w+"]);
    p.push(["hn", S(P.num)], ["hk", W(k[0])], ["ht", W(k[1])], ["hf", S(P.fn)]);
  }
  return (RX[l] = [
    new RegExp(
      p.map((x) => "(" + x[1] + ")").join("|"),
      l == "sql" ? "gmi" : "gm",
    ),
    p.map((x) => x[0]),
  ]);
}
function hl(t, l) {
  if (!l || l == "text") return esc(t);
  if (l == "html")
    return t.replace(/<!--[\s\S]*?-->|<\/?[A-Za-z][^>]*>|[^<]+|</g, (m) =>
      m.slice(0, 4) == "<!--"
        ? sp("hc", m)
        : m[0] == "<" && m.length > 1
          ? m
              .split(/("[^"]*"|\'[^\']*\')/)
              .map((x, i) => (!x ? "" : sp(i % 2 ? "hs" : "hk", x)))
              .join("")
          : esc(m),
    );
  const [rx, cls] = rxFor(l);
  let o = "",
    p = 0;
  for (const m of t.matchAll(rx)) {
    const c = cls[m.slice(1).findIndex((x) => x !== undefined)],
      s = m[0];
    o += esc(t.slice(p, m.index));
    p = m.index + s.length;
    if (c == "pp") {
      const q = /^([ \t]*#[ \t]*\w+)([\s\S]*)$/.exec(s);
      o +=
        sp("hk", q[1]) +
        q[2].replace(/^(\s*)(<[\s\S]*>)$/, (a, b, d) => b + sp("hs", d));
    } else o += sp(c, s);
  }
  return o + esc(t.slice(p));
}
function detect(t) {
  const T = [
    ["json", /^\s*[{\[][\s\S]*[}\]]\s*$/],
    ["php", /<\?php/],
    [
      "html",
      /<!DOCTYPE|<\/?(html|div|span|body|head|p|a|ul|li|script|style)\b[^>]*>/i,
    ],
    ["cpp", /#\s*include\s*<(iostream|vector|string|cstdio)>|std::|cout\s*<</],
    ["c", /^\s*#\s*include\s*<[\w.]+\.h>/m],
    ["java", /\bpublic\s+(static\s+)?(class|void)\b|System\.out/],
    ["cs", /\busing\s+System|Console\.Write/],
    ["go", /^package\s+\w+|\bfunc\s+\w*\(|fmt\./m],
    ["rs", /\bfn\s+\w+|let\s+mut\b|println!/],
    [
      "py",
      /^\s*(def|class)\s+\w+.*:\s*$|^\s*(import|from)\s+\w+|\bprint\(|\belif\b/m,
    ],
    ["sh", /^#!\/bin\/(ba)?sh|^\s*(echo|sudo|cd|ls|npm|git)\s/m],
    [
      "sql",
      /\b(select\s+[\s\S]+\s+from|insert\s+into|create\s+table|update\s+\w+\s+set)\b/i,
    ],
    ["ts", /:\s*(string|number|boolean)\b|\binterface\s+\w+/],
    ["js", /\b(const|let|var)\s+\w+\s*=|=>|function\s*\w*\(|console\./],
    ["css", /[\w.#:-]+\s*\{[^}]*:[^}]*\}/],
  ];
  for (const [l, r] of T)
    if (r.test(t)) {
      if (l == "json") {
        try {
          JSON.parse(t);
          return "json";
        } catch (e) {
          continue;
        }
      }
      return l;
    }
  return "text";
}
function txtOf(el) {
  let s = "";
  (function w(n) {
    for (const c of n.childNodes) {
      if (c.nodeType == 3) s += c.data;
      else if (c.nodeName == "BR") s += "\n";
      else {
        w(c);
        if (/^(DIV|P)$/.test(c.nodeName) && c.nextSibling) s += "\n";
      }
    }
  })(el);
  return s;
}
function caretOff(pre) {
  const s = getSelection();
  if (!s.rangeCount || !pre.contains(s.anchorNode)) return -1;
  const r = document.createRange();
  r.setStart(pre, 0);
  r.setEnd(s.anchorNode, s.anchorOffset);
  const d = document.createElement("div");
  d.appendChild(r.cloneContents());
  return txtOf(d).length;
}
function setOff(pre, o) {
  let n = 0;
  const w = (el) => {
    for (const c of el.childNodes) {
      if (c.nodeType == 3) {
        if (n + c.data.length >= o) {
          const r = document.createRange();
          r.setStart(c, o - n);
          r.collapse(true);
          const s = getSelection();
          s.removeAllRanges();
          s.addRange(r);
          sr = r.cloneRange();
          return true;
        }
        n += c.data.length;
      } else if (w(c)) return true;
    }
    return false;
  };
  return w(pre);
}
function hlPre(pre) {
  const cb = pre.closest(".cb");
  if (!cb) return;
  const t = txtOf(pre),
    o = caretOff(pre);
  let l = cb.dataset.lang || "auto";
  if (l == "auto") l = detect(t);
  const h = "<code>" + hl(t, l) + "</code>";
  if (pre.innerHTML == h) return;
  pre.innerHTML = h;
  if (o >= 0 && !setOff(pre, o)) setCaret(pre);
}
let ht;
function hlSoon() {
  const s = getSelection(),
    n = s.anchorNode,
    el = n && (n.nodeType == 3 ? n.parentElement : n),
    pre = el && el.closest && el.closest(".cb pre");
  if (!pre) return;
  clearTimeout(ht);
  ht = setTimeout(() => {
    if (!pre.isConnected) return;
    hlPre(pre);
    const i = get(S.cur);
    if (i) {
      i.h = ed.innerHTML;
      sv();
    }
  }, 350);
}
/* ---------- backup em JSON ---------- */
function toast(m) {
  const t = $("#toast");
  t.textContent = m;
  t.hidden = false;
  clearTimeout(t._t);
  t._t = setTimeout(() => (t.hidden = true), 3000);
}
function ask(t, m, bs) {
  const o = $("#ov2"),
    b = $("#ovb");
  $("#ovt").textContent = t;
  $("#ovp").textContent = m;
  b.innerHTML = "";
  bs.forEach(([l, f]) => {
    const x = document.createElement("button");
    x.textContent = l;
    x.onclick = () => {
      o.hidden = true;
      if (f) f();
    };
    b.appendChild(x);
  });
  o.hidden = false;
}
function clean(h) {
  const t = document.createElement("template");
  t.innerHTML = h;
  t.content
    .querySelectorAll("script,style,iframe,object,embed,link,meta,base,form")
    .forEach((x) => x.remove());
  t.content.querySelectorAll("*").forEach((e) =>
    [...e.attributes].forEach((a) => {
      const n = a.name.toLowerCase(),
        v = a.value.trim().toLowerCase();
      if (
        n.startsWith("on") ||
        ((n == "href" || n == "src") && /^(javascript|vbscript):/.test(v)) ||
        (n == "src" && /^data:/.test(v) && !/^data:image\//.test(v))
      )
        e.removeAttribute(a.name);
    }),
  );
  return t.innerHTML;
}
function norm(a) {
  if (!Array.isArray(a)) return null;
  const seen = new Set(),
    o = [];
  for (const i of a) {
    if (
      !i ||
      typeof i != "object" ||
      (i.t != "note" && i.t != "folder") ||
      i.id == null ||
      seen.has(String(i.id))
    )
      continue;
    seen.add(String(i.id));
    o.push({
      id: String(i.id),
      t: "note",
      n: String(i.n == null ? "Sem título" : i.n).slice(0, 200),
      p: i.p == null ? null : String(i.p),
      h: clean(String(i.h || "")),
      ic: i.ic ? String(i.ic).slice(0, 8) : "",
      f: !!i.f,
      o: i.o ? 1 : 0,
      ...(typeof i.up == "number" ? { up: i.up } : {}),
      ...(i.cover === false ? { cover: false } : {}),
      ...(typeof i.del == "number" ? { del: i.del } : {}),
      ...(i.origin == "welcome" ? { origin: "welcome" } : {}),
    });
  }
  return a.length && !o.length ? null : o;
}
function imp(it, cur, mg) {
  let all = it;
  if (mg) {
    const have = new Set(S.items.map((i) => i.id));
    all = S.items.concat(it.filter((i) => !have.has(i.id)));
  }
  const m = new Map(all.map((i) => [i.id, i]));
  all.forEach((i) => {
    if (i.p != null && !m.has(i.p)) i.p = null;
  });
  all.forEach((i) => {
    let q = i,
      n = 0;
    while (q && q.p != null && n <= all.length) {
      q = m.get(q.p);
      n++;
    }
    if (n > all.length) i.p = null;
  });
  S.items = all;
  if (!mg || !get(S.cur))
    S.cur = m.has(cur)
      ? cur
      : (all.find((i) => i.t == "note") || {}).id || null;
  if (S.cur) syncUrl(S.cur, true);
  save();
  render();
  load();
  toast(mg ? "Backup mesclado com sucesso" : "Backup restaurado");
}
$("#ex").onclick = () => {
  const d = {
      app: "notas",
      v: 1,
      em: new Date().toISOString(),
      cur: S.cur,
      items: S.items,
    },
    a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob([JSON.stringify(d, null, 1)], { type: "application/json" }),
  );
  a.download = "notas-" + new Date().toISOString().slice(0, 10) + ".json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  toast("Backup gerado: " + a.download);
};
$("#im").onclick = () => $("#jf").click();
$("#jf").onchange = (e) => {
  const f = e.target.files[0];
  e.target.value = "";
  if (!f) return;
  const r = new FileReader();
  r.onload = () => {
    let d;
    try {
      d = JSON.parse(r.result);
    } catch (x) {
      return toast("Arquivo inválido: não é um JSON");
    }
    const it = norm(d && d.items);
    if (!it) return toast("Arquivo inválido: não parece um backup deste app");
    ask(
      "Importar " + it.length + " itens?",
      "Substituir apaga o que você tem agora e usa só o arquivo. Mesclar mantém o que você tem e acrescenta o que estiver faltando.",
      [
        ["Substituir tudo", () => imp(it, d.cur, 0)],
        ["Mesclar", () => imp(it, d.cur, 1)],
        ["Cancelar"],
      ],
    );
  };
  r.readAsText(f);
};
/* ---------- subpáginas ---------- */
const pgb = (c) =>
    `<div class="pg" contenteditable="false" data-pg="${c.id}">${esc(c.ic || "📄")} <span>${esc(c.n)}</span></div>`,
  newSub = (pid) => {
    const par = get(pid),
      c = { id: uid(), t: "note", n: "Sem título", p: pid, h: "", o: 1 };
    S.items.push(c);
    par.o = 1;
    return c;
  },
  go = (id) => {
    openNote(id, { selectTitle: true });
  },
  isDesc = (x, id) => {
    while (x) {
      if (x.id == id) return true;
      x = get(x.p);
    }
    return false;
  };
function subpage() {
  const c = newSub(S.cur);
  ex("insertHTML", pgb(c));
  inp();
  go(c.id);
}
$("#bc").onclick = (e) => {
  const a = e.target.closest("[data-id]");
  if (a) {
    openNote(a.dataset.id);
  }
};

/* ---------- tabelas, colunas, toggle, arrastar, atalhos, imagem ---------- */
let drg,
  drgZone = "after",
  drgTarget = null;
const gutter = $("#gutter"),
  dh = $("#dh"),
  bAdd = $("#b-add");
const setCaret = (el) => {
    const r = document.createRange(),
      s = getSelection();
    r.selectNodeContents(el);
    r.collapse(false);
    s.removeAllRanges();
    s.addRange(r);
    sr = r.cloneRange();
  },
  cols = (n) =>
    ex(
      "insertHTML",
      '<div class="cols">' +
        '<div class="col">Coluna</div>'.repeat(n) +
        "</div><p><br></p>",
    ),
  blockAt = (t) => {
    if (t && t.nodeType == 3) t = t.parentElement;
    while (t && t != ed && t.parentElement != ed) t = t.parentElement;
    return t && t != ed && ed.contains(t) ? t : null;
  },
  clr = () => {
    ed.querySelectorAll(".drop-before,.drop-after,.dragging-blk").forEach((x) =>
      x.classList.remove("drop-before", "drop-after", "dragging-blk"),
    );
    drgTarget = null;
  },
  MS = {
    "#": "h1",
    "##": "h2",
    "###": "h3",
    "-": "ul",
    "*": "ul",
    "1.": "ol",
    "[]": "todo",
    ">": "tog",
    '"': "quote",
    "```": "pre",
    "---": "hr",
  };

function shortcut(e) {
  if (composing || e.isComposing) return false;
  if (/^(insertFromPaste|insertFromDrop|insertCompositionText)$/.test(e.inputType || ""))
    return false;
  if (!/^[\s\u00a0]$/.test(e.data || "")) return false;
  const s = getSelection(),
    n = s.anchorNode;
  if (!n || n.nodeType != 3 || !s.isCollapsed) return false;
  if (n.parentElement.closest("pre,code,td,th,.callout,.tg,.cb")) return false;
  /* Item vazio de lista/tarefa também converte: só o marcador digitado
     no item, sem conteúdo, senão o marcador fica literal. */
  const todoEl = n.parentElement.closest(".todo"),
    liEl = todoEl ? null : n.parentElement.closest("li");
  if (!todoEl && !liEl && n.previousSibling) return false;
  const marker = n.textContent
    .slice(0, s.anchorOffset)
    .replace(/\u200b/g, "")
    .replace(/[\s\u00a0]+$/, "");
  const k = MS[marker];
  if (!k) return false;

  const contentRoot = todoEl
    ? todoEl.querySelector("span") || todoEl
    : liEl || blockAt(n);
  if (!contentRoot) return false;
  if (todoEl || liEl) {
    const whole = contentRoot.textContent.replace(/\u200b/g, "");
    if (whole != marker + " " && whole != marker + "\u00a0") return false;
    if (contentRoot.querySelector("img,table,ul,ol,.pg,.cb")) return false;
  }

  const curBlk = todoEl || blockAt(n);
  if (!curBlk || (curBlk.className && !todoEl)) return false;
  /* O marcador precisa ser todo o conteúdo antes do cursor neste bloco. */
  if (
    !todoEl &&
    !liEl &&
    curBlk.firstChild &&
    curBlk.firstChild != n &&
    curBlk.firstChild.nodeType == 1
  )
    return false;

  /* Troca o bloco atual; em lista, parte a lista em antes/depois para
     não tocar nos outros itens. */
  const replaceBlk = (...els) => {
    if (!liEl) {
      curBlk.replaceWith(...els);
      return;
    }
    const list = liEl.parentElement,
      items = [...list.children],
      at = items.indexOf(liEl),
      seq = [];
    if (at > 0) {
      const before = list.cloneNode(false);
      items.slice(0, at).forEach((x) => before.appendChild(x));
      seq.push(before);
    }
    seq.push(...els);
    if (at < items.length - 1) {
      const after = list.cloneNode(false);
      items.slice(at + 1).forEach((x) => after.appendChild(x));
      seq.push(after);
    }
    list.replaceWith(...seq);
  };
  const caretIn = (el, atEnd) => {
    const r = document.createRange();
    if (atEnd) {
      r.selectNodeContents(el);
      r.collapse(false);
    } else {
      r.setStart(el, 0);
      r.collapse(true);
    }
    s.removeAllRanges();
    s.addRange(r);
    sr = r.cloneRange();
  };

  histForce = true;
  n.textContent = n.textContent.slice(s.anchorOffset);

  /* Mesmo tipo do item atual: só apaga o marcador, sem partir a lista. */
  if (todoEl && k == "todo") {
    contentRoot.textContent = "\u200b";
    caretIn(contentRoot, true);
    inp();
    return true;
  }
  if (liEl && (k == "ul" || k == "ol") && liEl.parentElement.tagName == k.toUpperCase()) {
    liEl.innerHTML = "<br>";
    caretIn(liEl, false);
    inp();
    return true;
  }

  if (k == "h1" || k == "h2" || k == "h3" || k == "quote") {
    const tag = k == "quote" ? "blockquote" : k;
    const nb = document.createElement(tag);
    nb.innerHTML =
      contentRoot.innerHTML.replace(/\u200b/g, "").trim() || "<br>";
    replaceBlk(nb);
    const r = document.createRange();
    r.setStart(nb, 0);
    r.collapse(true);
    s.removeAllRanges();
    s.addRange(r);
    sr = r.cloneRange();
    inp();
    return true;
  }

  if (k == "todo") {
    const txt = contentRoot.textContent.replace(/\u200b/g, "").trim();
    const wrap = document.createElement("div");
    wrap.innerHTML = TODO.replace("\u200b", txt ? esc(txt) : "\u200b");
    const td = wrap.firstElementChild;
    replaceBlk(td);
    const sp = td.querySelector("span");
    const r = document.createRange();
    r.selectNodeContents(sp);
    r.collapse(false);
    s.removeAllRanges();
    s.addRange(r);
    sr = r.cloneRange();
    inp();
    return true;
  }

  if (k == "hr") {
    const hr = document.createElement("hr");
    const np = document.createElement("p");
    np.innerHTML = contentRoot.innerHTML.replace(/\u200b/g, "").trim() || "<br>";
    replaceBlk(hr, np);
    const r = document.createRange();
    r.setStart(np, 0);
    r.collapse(true);
    s.removeAllRanges();
    s.addRange(r);
    sr = r.cloneRange();
    inp();
    return true;
  }

  /* Conversões estruturais manuais, sempre NESTE bloco (item 1):
     execCommand aqui convertia o bloco anterior em alguns casos. */
  const restHtml = contentRoot.innerHTML.replace(/\u200b/g, "").trim();
  const place = (el, sel) => {
    replaceBlk(el);
    const r = document.createRange();
    if (sel) {
      r.selectNodeContents(sel);
      r.collapse(false);
    } else {
      r.setStart(el, 0);
      r.collapse(true);
    }
    s.removeAllRanges();
    s.addRange(r);
    sr = r.cloneRange();
    inp();
    return true;
  };
  if (k == "ul" || k == "ol") {
    const list = document.createElement(k);
    const li = document.createElement("li");
    li.innerHTML = restHtml || "<br>";
    list.appendChild(li);
    return place(list, li);
  }
  if (k == "tog") {
    const wrap = document.createElement("div");
    wrap.innerHTML =
      '<div class="tg"><div class="th"><span class="ar" contenteditable="false">▾</span><span></span></div><div class="tc">Conteúdo</div></div>';
    const tg = wrap.firstElementChild;
    tg.querySelector(".th span:last-child").innerHTML = restHtml || "Alternar";
    return place(tg, tg.querySelector(".th span:last-child"));
  }
  if (k == "pre") {
    const wrap = document.createElement("div");
    wrap.innerHTML = cbk(
      esc(contentRoot.textContent.replace(/\u200b/g, "").trim() || "// código"),
    );
    const cb = wrap.firstElementChild;
    const after = wrap.children[1];
    replaceBlk(cb, after);
    const r = document.createRange();
    r.selectNodeContents(cb.querySelector("pre"));
    r.collapse(false);
    s.removeAllRanges();
    s.addRange(r);
    sr = r.cloneRange();
    inp();
    return true;
  }
  histForce = false;
  return false;
}

function tbar() {
  const s = getSelection(),
    n = s.anchorNode,
    el = n && (n.nodeType == 3 ? n.parentElement : n),
    c = el && el.closest && el.closest("td,th"),
    b = $("#tt");
  if (!c || !ed.contains(c)) {
    b.hidden = true;
    return;
  }
  const r = c.closest("table").getBoundingClientRect();
  b.style.left = Math.max(4, r.left) + "px";
  b.style.top = Math.max(4, r.top - 42) + "px";
  b.hidden = false;
  b._c = c;
}
$("#tt").onmousedown = (e) => e.preventDefault();
$("#tt").onclick = (e) => {
  const k = e.target.dataset.t,
    c = $("#tt")._c;
  if (!k || !c) return;
  const tr = c.parentElement,
    tb = c.closest("table"),
    i = c.cellIndex;
  if (k == "ar") {
    const n = tb.insertRow(tr.rowIndex + 1);
    for (let j = 0; j < tr.cells.length; j++) n.insertCell().innerHTML = "<br>";
  }
  if (k == "ac")
    [...tb.rows].forEach((r) => {
      const x = document.createElement(r.cells[0].tagName);
      x.innerHTML = "<br>";
      r.cells[Math.min(i, r.cells.length - 1)].after(x);
    });
  if (k == "dr") tb.rows.length > 1 ? tr.remove() : tb.remove();
  if (k == "dc")
    tr.cells.length > 1
      ? [...tb.rows].forEach((r) =>
          r.cells[Math.min(i, r.cells.length - 1)].remove(),
        )
      : tb.remove();
  if (k == "dt") tb.remove();
  $("#tt").hidden = true;
  inp();
};

/* Gutter lateral: + (inserir bloco abaixo) e alça de arraste (Correção 3) */
function findNearestBlock(y) {
  const kids = [...ed.children];
  if (!kids.length) return null;
  let best = kids[0];
  let bestDist = Infinity;
  for (const el of kids) {
    const r = el.getBoundingClientRect();
    const d = y < r.top ? r.top - y : y > r.bottom ? y - r.bottom : 0;
    if (d < bestDist) {
      bestDist = d;
      best = el;
    }
  }
  return best;
}

document.addEventListener("mousemove", (e) => {
  if (drg) return;
  if (e.target.closest("#gutter")) return;
  const edRect = ed.getBoundingClientRect();
  if (
    e.clientY < edRect.top - 10 ||
    e.clientY > edRect.bottom + 10 ||
    e.clientX < edRect.left - 56 ||
    e.clientX > edRect.right + 16
  ) {
    gutter.hidden = true;
    return;
  }
  const b = blockAt(e.target) || findNearestBlock(e.clientY);
  if (!b) {
    gutter.hidden = true;
    return;
  }
  const r = b.getBoundingClientRect();
  gutter._b = b;
  gutter.style.left = Math.max(4, edRect.left - 46) + "px";
  gutter.style.top = r.top + Math.min(4, Math.max(0, (r.height - 22) / 2)) + "px";
  gutter.hidden = false;
});
$("main").addEventListener("scroll", () => {
  if (!drg) gutter.hidden = true;
});

bAdd.onmousedown = (e) => e.preventDefault();
bAdd.onclick = () => {
  const b = gutter._b;
  if (!b) return;
  const p = document.createElement("p");
  p.innerHTML = "<br>";
  b.after(p);
  ed.focus();
  const r = document.createRange();
  r.setStart(p, 0);
  r.collapse(true);
  const s = getSelection();
  s.removeAllRanges();
  s.addRange(r);
  sr = r.cloneRange();
  inp();
};

/* Arrastar blocos com Pointer Events (item 2): fantasma seguindo o mouse,
   linha-guia antes/depois, zona lateral para coluna e seleção múltipla. */
let selBlks = new Set(),
  lastSelBlk = null;
function clearSel() {
  selBlks.forEach((b) => b.classList && b.classList.remove("sel-blk"));
  selBlks = new Set();
  lastSelBlk = null;
}
function setSel(list) {
  clearSel();
  list.forEach((b) => {
    selBlks.add(b);
    b.classList.add("sel-blk");
  });
  if (list.length) lastSelBlk = list[list.length - 1];
}
function selInOrder() {
  return [...ed.children].filter((b) => selBlks.has(b));
}
const guide = document.createElement("div");
guide.id = "drop-guide";
guide.hidden = true;
document.body.appendChild(guide);

dh.removeAttribute("draggable");
dh.addEventListener("pointerdown", (e) => {
  const b = gutter._b;
  if (!b) return;
  e.preventDefault();
  const sx = e.clientX,
    sy = e.clientY;
  let moved = false,
    ghost = null,
    target = null,
    zone = "after";
  const dragSet = selBlks.has(b) && selBlks.size > 1 ? selInOrder() : [b];
  dh.setPointerCapture(e.pointerId);

  const cleanup = () => {
    guide.hidden = true;
    if (ghost) ghost.remove();
    dragSet.forEach((x) => x.classList.remove("dragging-blk"));
    drg = null;
    drgTarget = null;
  };
  const onMove = (ev) => {
    if (!moved && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 5) return;
    if (!moved) {
      moved = true;
      drg = dragSet[0];
      dragSet.forEach((x) => x.classList.add("dragging-blk"));
      ghost = b.cloneNode(true);
      ghost.classList.add("drag-ghost");
      ghost.removeAttribute("data-bid");
      const br = b.getBoundingClientRect();
      ghost.style.width = br.width + "px";
      if (dragSet.length > 1)
        ghost.insertAdjacentHTML(
          "beforeend",
          `<span class="ghost-count">${dragSet.length} blocos</span>`,
        );
      document.body.appendChild(ghost);
    }
    ghost.style.left = ev.clientX + 14 + "px";
    ghost.style.top = ev.clientY + 10 + "px";
    const cand = findNearestBlock(ev.clientY);
    if (!cand || dragSet.includes(cand)) {
      target = null;
      guide.hidden = true;
      return;
    }
    target = cand;
    const r = cand.getBoundingClientRect();
    /* Coluna só com deslocamento horizontal claro: arrastar para cima/baixo
       perto da margem esquerda não pode virar coluna sem querer. */
    if (
      ev.clientX - sx > 50 &&
      ev.clientX > r.left + 8 &&
      ev.clientX < r.left + r.width * 0.22
    )
      zone = "col-left";
    else if (ev.clientX - sx > 70 && ev.clientX > r.right - r.width * 0.2)
      zone = "col-right";
    else zone = ev.clientY < r.top + r.height / 2 ? "before" : "after";
    drgTarget = target;
    drgZone = zone;
    guide.hidden = false;
    if (zone == "col-left" || zone == "col-right") {
      guide.className = "vertical";
      guide.style.left = (zone == "col-left" ? r.left - 7 : r.right + 5) + "px";
      guide.style.top = r.top + "px";
      guide.style.width = "2px";
      guide.style.height = r.height + "px";
    } else {
      guide.className = "";
      guide.style.left = r.left + "px";
      guide.style.top = (zone == "before" ? r.top - 3 : r.bottom + 1) + "px";
      guide.style.width = r.width + "px";
      guide.style.height = "2px";
    }
  };
  const onUp = (ev) => {
    dh.removeEventListener("pointermove", onMove);
    dh.removeEventListener("pointerup", onUp);
    dh.removeEventListener("pointercancel", onUp);
    if (!moved) {
      /* Clique na alça: seleciona bloco(s). Segundo clique no único
         selecionado abre o menu do bloco. */
      if (e.shiftKey && lastSelBlk && ed.contains(lastSelBlk)) {
        const kids = [...ed.children];
        const a = kids.indexOf(lastSelBlk),
          c = kids.indexOf(b);
        setSel(kids.slice(Math.min(a, c), Math.max(a, c) + 1));
      } else if (e.ctrlKey || e.metaKey) {
        const cur = new Set(selBlks);
        cur.has(b) ? cur.delete(b) : cur.add(b);
        setSel([...ed.children].filter((x) => cur.has(x)));
      } else if (selBlks.size == 1 && selBlks.has(b)) {
        pop(
          dh,
          '<div class="it" data-c="dup">Duplicar bloco</div><div class="it" data-c="rm">Excluir bloco</div>',
          (c) => {
            if (c == "dup") {
              const cl = b.cloneNode(true);
              delete cl.dataset.bid;
              b.after(cl);
            } else b.remove();
            clearSel();
            gutter.hidden = true;
            inp();
          },
        );
        return;
      } else setSel([b]);
      if (document.activeElement) document.activeElement.blur();
      return;
    }
    const t = target,
      z = zone;
    cleanup();
    if (!t || dragSet.includes(t)) return;
    histForce = true;
    if (z == "col-left" || z == "col-right") {
      const colNew = document.createElement("div");
      colNew.className = "col";
      dragSet.forEach((x) => colNew.appendChild(x));
      if (t.classList.contains("cols")) {
        z == "col-left" ? t.prepend(colNew) : t.appendChild(colNew);
      } else {
        const colsEl = document.createElement("div");
        colsEl.className = "cols";
        const colOld = document.createElement("div");
        colOld.className = "col";
        t.before(colsEl);
        colOld.appendChild(t);
        if (z == "col-left") colsEl.append(colNew, colOld);
        else colsEl.append(colOld, colNew);
      }
    } else if (z == "before") {
      dragSet.forEach((x) => t.before(x));
    } else {
      let ref = t;
      dragSet.forEach((x) => {
        ref.after(x);
        ref = x;
      });
    }
    setSel(dragSet.filter((x) => x.parentElement == ed));
    inp();
  };
  dh.addEventListener("pointermove", onMove);
  dh.addEventListener("pointerup", onUp);
  dh.addEventListener("pointercancel", onUp);
});

/* Seleção múltipla arrastando na margem esquerda da coluna: começar o
   arrasto na faixa livre à esquerda do texto (até ~72px antes da coluna,
   fora dos botões + e ⋮⋮ do gutter) e descer/subir seleciona o intervalo
   de blocos com a faixa visual .sel-blk. Clique dentro do texto continua
   escrevendo e arrastar pela alça continua movendo o bloco. */
document.addEventListener("pointerdown", (e) => {
  if (e.button != 0 || (e.pointerType && e.pointerType != "mouse" && e.pointerType != "pen"))
    return;
  const t = e.target;
  if (
    !t.closest ||
    t.closest(
      "#ed,#gutter,#side,#topbar,#search-ov,#pop,#sl,#ov,#ov2,#ov3,button,input,textarea,select,a",
    )
  )
    return;
  const edRect = ed.getBoundingClientRect();
  if (
    e.clientX >= edRect.left - 2 ||
    e.clientX < edRect.left - 72 ||
    e.clientY < edRect.top ||
    e.clientY > edRect.bottom
  )
    return;
  const start = findNearestBlock(e.clientY);
  if (!start) return;
  e.preventDefault();
  const kids = [...ed.children],
    from = kids.indexOf(start);
  const apply = (y) => {
    const cur = findNearestBlock(y);
    if (!cur) return;
    const to = kids.indexOf(cur);
    setSel(kids.slice(Math.min(from, to), Math.max(from, to) + 1));
  };
  apply(e.clientY);
  if (document.activeElement) document.activeElement.blur();
  const onMove = (ev) => apply(ev.clientY);
  const onUp = () => {
    document.removeEventListener("pointermove", onMove);
    document.removeEventListener("pointerup", onUp);
    document.removeEventListener("pointercancel", onUp);
  };
  document.addEventListener("pointermove", onMove);
  document.addEventListener("pointerup", onUp);
  document.addEventListener("pointercancel", onUp);
});
document.addEventListener("keydown", (e) => {
  if (!selBlks.size) return;
  if (e.key == "Escape") {
    clearSel();
    return;
  }
  if (e.key != "Delete" && e.key != "Backspace") return;
  const t = e.target;
  if (
    t == ed ||
    t == $("#ti") ||
    (t.closest && t.closest("input,textarea,select,#ed"))
  )
    return;
  e.preventDefault();
  const list = selInOrder();
  ask(
    "Excluir " + list.length + (list.length == 1 ? " bloco?" : " blocos?"),
    "Os blocos selecionados serão removidos desta página.",
    [
      [
        "Excluir",
        () => {
          histForce = true;
          list.forEach((b) => b.remove());
          clearSel();
          inp();
        },
      ],
      ["Cancelar"],
    ],
  );
});

ed.onclick = (e) => {
  const t = e.target,
    ln = t.closest && t.closest("a");
  if (ln && ln.href && !ln.closest(".pg")) {
    e.preventDefault();
    window.open(ln.href, "_blank", "noopener");
  }
  if (t.tagName == "IMG")
    pop(
      t,
      [25, 50, 75, 100]
        .map((v) => `<div class="it" data-c="${v}">${v}%</div>`)
        .join("") + '<div class="it" data-c="rm">Excluir imagem</div>',
      (c) => {
        c == "rm" ? t.remove() : (t.style.width = c + "%");
        inp();
      },
    );
  const cc = t.closest(".cc");
  if (cc) cp(cc.closest(".cb").querySelector("pre").textContent, cc);
  const pg = t.closest(".pg");
  if (pg && get(pg.dataset.pg)) {
    openNote(pg.dataset.pg);
  }
  if (t.classList.contains("ar")) {
    const g = t.closest(".tg");
    t.textContent = g.classList.toggle("c") ? "▸" : "▾";
    inp();
  }
};
/* ---------- exportar markdown ---------- */
function md(el) {
  return [...el.childNodes]
    .map((n) => {
      if (n.nodeType == 3) return n.textContent.replace(/\u200b/g, "");
      if (n.nodeType != 1) return "";
      const t = n.tagName.toLowerCase(),
        c = () => md(n),
        L = n.classList;
      if (/^h[1-3]$/.test(t)) return "#".repeat(+t[1]) + " " + c() + "\n\n";
      if (t == "b" || t == "strong") return "**" + c() + "**";
      if (t == "i" || t == "em") return "*" + c() + "*";
      if (t == "s" || t == "strike") return "~~" + c() + "~~";
      if (t == "pre") return "```\n" + n.textContent + "\n```\n\n";
      if (t == "code") return "`" + c() + "`";
      if (t == "ul" || t == "ol")
        return (
          [...n.children]
            .map((l, k) => (t == "ul" ? "- " : k + 1 + ". ") + md(l).trim())
            .join("\n") + "\n\n"
        );
      if (t == "table") {
        const rs = [...n.rows].map(
          (r) =>
            "| " +
            [...r.cells]
              .map((c) => c.textContent.trim().replace(/\|/g, "\\|"))
              .join(" | ") +
            " |",
        );
        rs.splice(1, 0, "|" + " --- |".repeat(n.rows[0].cells.length));
        return rs.join("\n") + "\n\n";
      }
      if (L.contains("cb"))
        return (
          "```" +
          (["text", "auto"].includes(n.dataset.lang) ? "" : n.dataset.lang) +
          "\n" +
          n.querySelector("pre").textContent +
          "\n```\n\n"
        );
      if (L.contains("tg"))
        return (
          "<details><summary>" +
          n.querySelector(".th").textContent.replace(/[▾▸]/, "").trim() +
          "</summary>\n\n" +
          md(n.querySelector(".tc")) +
          "\n</details>\n\n"
        );
      if (t == "blockquote") return "> " + c().trim() + "\n\n";
      if (t == "hr") return "---\n\n";
      if (t == "br") return "\n";
      if (t == "a") return "[" + c() + "](" + n.getAttribute("href") + ")";
      if (t == "img") return "![](" + n.src + ")\n\n";
      if (L.contains("todo"))
        return (
          "- [" +
          (n.querySelector("input").checked ? "x" : " ") +
          "] " +
          n.textContent.replace(/\u200b/g, "").trim() +
          "\n"
        );
      if (L.contains("callout"))
        return "> 💡 " + n.lastElementChild.textContent + "\n\n";
      return t == "p" || t == "div" ? c() + "\n\n" : c();
    })
    .join("");
}
$("#md").onclick = () => {
  $("#ta").value =
    "# " +
    get(S.cur).n +
    "\n\n" +
    md(ed)
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  $("#ov").hidden = false;
};
$("#cl").onclick = () => ($("#ov").hidden = true);
$("#cp").onclick = () => {
  $("#ta").select();
  document.execCommand("copy");
};
$("#dw").onclick = () => {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob([$("#ta").value], { type: "text/markdown" }),
  );
  a.download = get(S.cur).n + ".md";
  a.click();
};
/* ---------- arrastar páginas na barra lateral ---------- */
let dr;
const zone = (r, e) => {
    const b = r.getBoundingClientRect(),
      y = (e.clientY - b.top) / b.height;
    return y < 0.28 ? "b" : y > 0.72 ? "a" : "i";
  },
  clrD = () =>
    document
      .querySelectorAll(".dbf,.daf,.din")
      .forEach((x) => x.classList.remove("dbf", "daf", "din"));
let drDrop = null;
$("#tr").ondragstart = (e) => {
  const r = e.target.closest && e.target.closest(".row");
  if (!r) return;
  dr = r.dataset.id;
  drDrop = null;
  e.dataTransfer.setData("text/plain", dr);
  e.dataTransfer.effectAllowed = "move";
};
$("#tr").ondragover = (e) => {
  if (!dr) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = "move";
  const r = e.target.closest(".row");
  clrD();
  if (!r || r.dataset.id == dr || isDesc(get(r.dataset.id), dr)) {
    drDrop = null;
    return;
  }
  const z = zone(r, e);
  drDrop = { id: r.dataset.id, z };
  r.classList.add({ b: "dbf", a: "daf", i: "din" }[z]);
};
$("#tr").ondrop = (e) => {
  if (!dr) return;
  e.preventDefault();
  clrD();
  const id = dr,
    i = get(id);
  const stored = drDrop;
  dr = null;
  drDrop = null;
  const r = e.target.closest(".row");
  const targetId = stored ? stored.id : r ? r.dataset.id : null;
  const t = targetId ? get(targetId) : null;
  if (t && t != i && !isDesc(t, id)) {
    const z = stored ? stored.z : zone(r, e);
    S.items = S.items.filter((x) => x != i);
    if (z == "i") {
      i.p = t.id;
      t.o = 1;
      S.items.push(i);
    } else {
      i.p = t.p;
      const k = S.items.indexOf(t);
      S.items.splice(z == "b" ? k : k + 1, 0, i);
    }
  } else if (!t) {
    S.items = S.items.filter((x) => x != i);
    i.p = null;
    S.items.push(i);
  } else return;
  save();
  render();
  head();
  if (S.cur) load();
  scrollRowIntoView(id);
};
$("#tr").ondragend = () => {
  dr = null;
  drDrop = null;
  clrD();
};
const EM =
  "📄 📝 📓 📚 🎓 💻 🧠 💡 ⭐ 🔥 🚀 🎯 📅 ✅ 📌 🔖 🧪 🎨 🎵 🙏 🌍 🏠 💼 📁".split(
    " ",
  );
$("#pi").onclick = (e) =>
  pop(
    e.currentTarget,
    EM.map((x) => `<span class="sw2" data-c="${x}">${x}</span>`).join("") +
      '<div class="it" data-c="x">Remover ícone</div>',
    (c) => {
      const i = get(S.cur);
      i.ic = c == "x" ? "" : c;
      save();
      render();
      head();
    },
  );

/* ---------- Escape fecha qualquer menu ou janela (Correção 7) ---------- */
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  if (!$("#search-ov").hidden) {
    closeSearch();
    return;
  }
  if (!$("#pop").hidden) {
    $("#pop").hidden = true;
    return;
  }
  if (sm || !$("#sl").hidden) {
    sm = null;
    $("#sl").hidden = true;
    return;
  }
  if ($("#side").classList.contains("open")) {
    setSideOpen(false);
  }
  if ($("#tb").classList.contains("on")) {
    $("#tb").classList.remove("on", "dock");
    $("#tb-more").hidden = true;
    return;
  }
  if (!$("#tt").hidden) {
    $("#tt").hidden = true;
    return;
  }
  if (!$("#ov2").hidden) {
    $("#ov2").hidden = true;
    return;
  }
  if (!$("#ov3").hidden) {
    $("#ov3").hidden = true;
    return;
  }
  if (!$("#ov").hidden) {
    $("#ov").hidden = true;
    return;
  }
});

/* ---------- nuvem: Google Drive (pasta escondida do app) ---------- */
const GS = "https://www.googleapis.com/auth/drive.appdata",
  GF = "notas-backup.json";
let gTok = null,
  gExp = 0;
const lsg = (k) => {
    try {
      return localStorage.getItem(k) || "";
    } catch (e) {
      return "";
    }
  },
  lss = (k, v) => {
    try {
      v ? localStorage.setItem(k, v) : localStorage.removeItem(k);
    } catch (e) {}
    updateStorageMeter(false);
  },
  cmsg = (m) => ($("#cmsg").textContent = m),
  cst = () => {
    const t = lsg("g_last");
    $("#cst").textContent = t
      ? "Último envio/restauração neste aparelho: " + t
      : "Ainda não enviado deste aparelho.";
  },
  gStamp = () => {
    lss("g_last", new Date().toLocaleString("pt-BR"));
    cst();
  };
function gLoad() {
  return new Promise((ok, no) => {
    if (window.google && google.accounts && google.accounts.oauth2) return ok();
    const s = document.createElement("script");
    s.src = "https://accounts.google.com/gsi/client";
    s.onload = ok;
    s.onerror = () =>
      no(
        new Error(
          "Não consegui carregar o login do Google (sem internet ou scripts bloqueados nesta página).",
        ),
      );
    document.head.appendChild(s);
  });
}
function gToken() {
  return gLoad().then(
    () =>
      new Promise((ok, no) => {
        if (gTok && Date.now() < gExp - 60000) return ok(gTok);
        if (!lsg("g_cid"))
          return no(new Error("Cole o ID do cliente e clique em Guardar ID."));
        google.accounts.oauth2
          .initTokenClient({
            client_id: lsg("g_cid"),
            scope: GS,
            callback: (r) => {
              if (r.error) return no(new Error("Login recusado: " + r.error));
              gTok = r.access_token;
              gExp = Date.now() + r.expires_in * 1000;
              lss("g_on", "1");
              ok(gTok);
            },
            error_callback: (e) =>
              no(
                new Error(
                  "Login cancelado ou bloqueado (" + (e.type || "erro") + ").",
                ),
              ),
          })
          .requestAccessToken({ prompt: "" });
      }),
  );
}
const gHead = (t) => ({ headers: { Authorization: "Bearer " + t } });
async function gFind(t) {
  const r = await fetch(
    "https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&fields=files(id)&q=" +
      encodeURIComponent("name='" + GF + "'"),
    gHead(t),
  );
  if (!r.ok)
    throw new Error(
      "O Drive respondeu " +
        r.status +
        (r.status == 403 ? " (ative a Google Drive API no projeto)" : ""),
    );
  return (await r.json()).files[0];
}
async function cloudSave() {
  cmsg("Enviando…");
  const t = await gToken(),
    f = await gFind(t),
    bd = "nb" + Date.now(),
    meta = f ? { name: GF } : { name: GF, parents: ["appDataFolder"] },
    body = JSON.stringify({
      app: "notas",
      v: 1,
      em: new Date().toISOString(),
      cur: S.cur,
      items: S.items,
    }),
    mp =
      "--" +
      bd +
      "\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n" +
      JSON.stringify(meta) +
      "\r\n--" +
      bd +
      "\r\nContent-Type: application/json\r\n\r\n" +
      body +
      "\r\n--" +
      bd +
      "--",
    r = await fetch(
      "https://www.googleapis.com/upload/drive/v3/files" +
        (f ? "/" + f.id : "") +
        "?uploadType=multipart",
      {
        method: f ? "PATCH" : "POST",
        headers: {
          Authorization: "Bearer " + t,
          "Content-Type": "multipart/related; boundary=" + bd,
        },
        body: mp,
      },
    );
  if (!r.ok) throw new Error("Falha ao enviar (" + r.status + ")");
  gStamp();
  cmsg("Salvo no Google Drive ✓");
}
async function cloudLoad() {
  cmsg("Buscando…");
  const t = await gToken(),
    f = await gFind(t);
  if (!f) {
    cmsg("Ainda não há backup na nuvem.");
    return;
  }
  const r = await fetch(
    "https://www.googleapis.com/drive/v3/files/" + f.id + "?alt=media",
    gHead(t),
  );
  if (!r.ok) throw new Error("Falha ao baixar (" + r.status + ")");
  const d = await r.json(),
    it = norm(d && d.items);
  if (!it) {
    cmsg("O arquivo da nuvem não é um backup válido.");
    return;
  }
  $("#ov3").hidden = true;
  cmsg("");
  ask(
    "Restaurar " + it.length + " itens da nuvem?",
    "Substituir apaga o que você tem agora e usa a nuvem. Mesclar mantém o seu e acrescenta o que faltar.",
    [
      [
        "Substituir tudo",
        () => {
          imp(it, d.cur, 0);
          gStamp();
        },
      ],
      [
        "Mesclar",
        () => {
          imp(it, d.cur, 1);
          gStamp();
        },
      ],
      ["Cancelar"],
    ],
  );
}
const run = (f) =>
  f().catch((e) => {
    cmsg("⚠ " + e.message);
    toast("Nuvem: " + e.message);
  });
$("#cloud").onclick = () => {
  $("#cid").value = lsg("g_cid");
  cst();
  cmsg("");
  $("#ov3").hidden = false;
  gLoad().catch(() => {});
};
$("#ccl").onclick = () => ($("#ov3").hidden = true);
$("#cidb").onclick = () => {
  const v = $("#cid").value.trim();
  if (!/\.apps\.googleusercontent\.com$/.test(v))
    return cmsg("ID inválido: ele termina em .apps.googleusercontent.com");
  lss("g_cid", v);
  gTok = null;
  cmsg("ID guardado. Agora clique em Salvar agora.");
};
$("#csv").onclick = () => run(cloudSave);
$("#crs").onclick = () => run(cloudLoad);
$("#cdc").onclick = () => {
  if (gTok && window.google && google.accounts)
    google.accounts.oauth2.revoke(gTok, () => {});
  gTok = null;
  lss("g_on", "");
  cmsg("Desconectado. O backup continua guardado no seu Drive.");
};
$("#ex").addEventListener("click", () => {
  if (lsg("g_on") && lsg("g_cid"))
    cloudSave()
      .then(() => toast("Também salvo no Google Drive ✓"))
      .catch((e) => toast("Drive: " + e.message));
});
if (lsg("g_on")) gLoad().catch(() => {});


/* ---------- Fase 2: busca modal, barra redimensionável, topo ---------- */
function blockText(h) {
  const t = document.createElement("template");
  t.innerHTML = h || "";
  t.content
    .querySelectorAll(".ch,.ar,input,select,button,.pg,script,style")
    .forEach((x) => x.remove());
  /* Junta blocos com espaço: textContent puro concatenava o fim de um
     bloco com o começo do próximo no trecho da busca. */
  const BLOCK =
    /^(P|DIV|H[1-6]|LI|UL|OL|BLOCKQUOTE|PRE|TABLE|TR|TD|TH|HR|SECTION|ARTICLE)$/;
  let out = "";
  (function walk(node) {
    for (const c of node.childNodes) {
      if (c.nodeType == 3) out += c.data;
      else if (c.nodeType == 1) {
        if (c.nodeName == "BR") {
          out += " ";
          continue;
        }
        const isBlock =
          BLOCK.test(c.nodeName) ||
          c.classList.contains("todo") ||
          c.classList.contains("tg") ||
          c.classList.contains("callout") ||
          c.classList.contains("cb");
        if (isBlock) out += " ";
        walk(c);
        if (isBlock) out += " ";
      }
    }
  })(t.content);
  return out
    .replace(/\u200b/g, "")
    .replace(/\s+/g, " ")
    .trim();
}
let searchSel = 0,
  searchList = [];
function drawSearch() {
  const q = $("#search-q").value.toLowerCase().trim();
  const box = $("#search-res");
  if (!q) {
    searchList = S.items.filter((i) => !hid(i)).slice(0, 8);
    box.innerHTML =
      '<div class="h">Páginas</div>' +
      searchList
        .map(
          (i, k) =>
            `<div class="srow${k == searchSel ? " on" : ""}" data-id="${i.id}"><div class="srow-top"><span>${esc(i.ic || "📄")}</span><span class="nm">${esc(i.n)}</span></div><div class="srow-path">${esc(parentPath(i.id))}</div></div>`,
        )
        .join("");
    return;
  }
  searchList = S.items.filter((i) => {
    if (hid(i)) return false;
    return (
      i.n.toLowerCase().includes(q) ||
      blockText(i.h).toLowerCase().includes(q)
    );
  });
  searchSel = Math.min(searchSel, Math.max(0, searchList.length - 1));
  box.innerHTML =
    searchList
      .map((i, k) => {
        const snip = makeSnippet(blockText(i.h), q);
        return `<div class="srow${k == searchSel ? " on" : ""}" data-id="${i.id}">
          <div class="srow-top"><span>${esc(i.ic || "📄")}</span><span class="nm">${esc(i.n)}</span></div>
          <div class="srow-path">${esc(parentPath(i.id))}</div>
          ${snip ? `<div class="srow-snip">${snip}</div>` : ""}
        </div>`;
      })
      .join("") || '<div class="h">Nada encontrado</div>';
  const on = box.querySelector(".srow.on");
  if (on) on.scrollIntoView({ block: "nearest" });
}
function openSearch() {
  $("#search-ov").hidden = false;
  searchSel = 0;
  drawSearch();
  const inpEl = $("#search-q");
  inpEl.focus();
  inpEl.select();
}
function closeSearch() {
  $("#search-ov").hidden = true;
}
$("#q").onclick = openSearch;
$("#search-q").oninput = () => {
  searchSel = 0;
  drawSearch();
};
$("#search-q").onkeydown = (e) => {
  if (e.key == "ArrowDown" || e.key == "ArrowUp") {
    e.preventDefault();
    searchSel = Math.max(
      0,
      Math.min(
        searchList.length - 1,
        searchSel + (e.key == "ArrowDown" ? 1 : -1),
      ),
    );
    drawSearch();
  } else if (e.key == "Enter") {
    e.preventDefault();
    const i = searchList[searchSel];
    if (i) {
      closeSearch();
      openNote(i.id);
      scrollRowIntoView(i.id);
    }
  } else if (e.key == "Escape") {
    e.preventDefault();
    closeSearch();
  }
};
$("#search-res").onclick = (e) => {
  const r = e.target.closest(".srow");
  if (!r) return;
  closeSearch();
  openNote(r.dataset.id);
  scrollRowIntoView(r.dataset.id);
};
$("#search-ov").addEventListener("mousedown", (e) => {
  if (e.target == $("#search-ov")) closeSearch();
});
document.addEventListener("keydown", (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() == "k") {
    e.preventDefault();
    openSearch();
  }
});
/* menu da página na barra superior */
$("#pgmenu").onclick = (e) => {
  const i = get(S.cur);
  const coverLabel = i && i.cover === false ? "Mostrar capa" : "Ocultar capa";
  pop(
    e.currentTarget,
    `<div class="it" data-c="wd">${svgIcon("width")} Largura da página</div><div class="it" data-c="cover">${svgIcon("image")} ${coverLabel}</div><div class="it" data-c="md">${svgIcon("download")} Exportar .md</div><div class="it" data-c="mv">${svgIcon("move")} Mover para…</div><div class="it" data-c="dl">${svgIcon("trash")} Excluir página</div>`,
    (c) => {
      if (c == "dl") confirmDel(S.cur);
      else if (c == "cover") toggleCover();
      else if (c == "mv") moveMenu($("#pgmenu"));
      else $("#" + c).click();
    },
  );
};
function moveMenu(anchor) {
  const i = get(S.cur),
    f = [
      ["root", "Raiz"],
      ...S.items
        .filter((x) => !isDesc(x, i.id) && !hid(x))
        .map((x) => [x.id, path(x.id), x.t == "folder" ? "folder" : "file"]),
    ];
  pop(
    anchor,
    f.map((x) => `<div class="it" data-c="${x[0]}">${svgIcon(x[2] || "folder")} ${esc(x[1])}</div>`).join(""),
    (c) => {
      i.p = c == "root" ? null : c;
      if (i.p) get(i.p).o = 1;
      save();
      render();
      head();
    },
  );
}
$("#mv").onclick = (e) => moveMenu(e.currentTarget);
/* barra lateral redimensionável */
(function () {
  const side = $("#side"),
    handle = $("#side-resize");
  try {
    const w = parseInt(localStorage.getItem("velora-side-w") || "", 10);
    if (w >= 220 && w <= 400)
      document.documentElement.style.setProperty("--side-w", w + "px");
  } catch (e) {}
  if (!handle) return;
  handle.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    handle.setPointerCapture(e.pointerId);
    const move = (ev) => {
      const w = Math.max(220, Math.min(400, ev.clientX));
      document.documentElement.style.setProperty("--side-w", w + "px");
      handle._w = w;
    };
    const up = () => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", up);
      if (handle._w)
        try {
          localStorage.setItem("velora-side-w", String(handle._w));
        } catch (e) {}
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", up);
  });
})();
/* "editado em" e sumário lateral */
function updateEdited() {
  const i = get(S.cur),
    el = $("#edited");
  if (!el) return;
  el.textContent =
    i && i.up
      ? "Editado " +
        new Date(i.up).toLocaleString("pt-BR", {
          day: "2-digit",
          month: "2-digit",
          hour: "2-digit",
          minute: "2-digit",
        })
      : "";
}
function updateToc() {
  const toc = $("#toc");
  if (!toc) return;
  const hs = [...ed.querySelectorAll("h1,h2,h3")].filter((h) =>
    h.textContent.trim(),
  );
  toc.hidden = hs.length < 3;
  if (toc.hidden) return;
  toc.innerHTML = hs
    .map(
      (h, k) =>
        `<button class="toc-t toc-${h.tagName.toLowerCase()}" data-k="${k}" title="${esc(h.textContent.trim())}"></button>`,
    )
    .join("");
  toc.onclick = (e) => {
    const b = e.target.closest("[data-k]");
    if (b) hs[+b.dataset.k].scrollIntoView({ behavior: "smooth", block: "start" });
  };
}
/* clique na área vazia da coluna foca/cria o primeiro bloco (item 8) */
$("main").addEventListener("mousedown", (e) => {
  if (e.target != $("main") && e.target != $("#head")) return;
  const last = ed.lastElementChild;
  if (!last) return;
  e.preventDefault();
  ed.focus();
  const r = document.createRange();
  r.selectNodeContents(last);
  r.collapse(false);
  const s = getSelection();
  s.removeAllRanges();
  s.addRange(r);
  sr = r.cloneRange();
});

/* Inicialização respeitando hash na URL (Correção 6) */
const initialUrlId = readUrlNoteId();
if (initialUrlId && get(initialUrlId) && !hid(get(initialUrlId))) {
  S.cur = initialUrlId;
}
if (S.cur && get(S.cur)) {
  syncUrl(S.cur, true);
}
render();
load();
updateStorageMeter(false);
window.addEventListener("storage", () => updateStorageMeter(false));

/* ---------- sincronização Supabase + cache IndexedDB ----------
   Local-first: editar nunca espera a rede. O Supabase (mesmo projeto do
   Corrente, tabela velora_state) sincroniza entre aparelhos; o IndexedDB
   guarda a cópia local grande, além do limite de ~5 MB do localStorage. */
const VS = window.VELORA_SYNC;
let sbBusy = false,
  sbConflict = false,
  sbTimer = null,
  sbLastTry = 0,
  sbPendingRemote = null,
  sbWatching = false,
  sbConflictRevision = 0,
  sbRestoring = false,
  sbBackupBusy = false,
  sbBackupPromise = null,
  sbBackupRows = [];
/* Digitando em qualquer campo (editor, título, busca, texto longo):
   baixar da nuvem redesenha a tela e apagaria texto ainda não salvo. */
function sbTyping() {
  const a = document.activeElement;
  if (!a || a === document.body) return false;
  if (ed && (a === ed || ed.contains(a))) return true;
  const tag = (a.tagName || "").toUpperCase();
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || !!a.isContentEditable;
}
const sbBtn = $("#sb");
function sbStatus(kind, label, detail) {
  if (sbBtn) {
    sbBtn.className = kind || "";
    sbBtn.innerHTML = '<span class="dot"></span>' + esc(label);
    sbBtn.title = detail || label;
  }
  const st = $("#sst");
  if (st && detail) st.textContent = detail;
}
function sbTime() {
  return new Date().toLocaleTimeString("pt-BR", {
    hour: "2-digit",
    minute: "2-digit",
  });
}
/* IndexedDB: cópia local sem o teto do localStorage. */
function idbOpen() {
  return new Promise((ok, no) => {
    if (!window.indexedDB) return no(new Error("sem IndexedDB"));
    const r = indexedDB.open("velora", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("kv");
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });
}
async function idbPut(key, value) {
  const db = await idbOpen();
  return new Promise((ok, no) => {
    const tx = db.transaction("kv", "readwrite");
    tx.objectStore("kv").put(value, key);
    tx.oncomplete = () => ok();
    tx.onerror = () => no(tx.error);
  });
}
async function idbGet(key) {
  const db = await idbOpen();
  return new Promise((ok, no) => {
    const rq = db.transaction("kv").objectStore("kv").get(key);
    rq.onsuccess = () => ok(rq.result || null);
    rq.onerror = () => no(rq.error);
  });
}
let idbTimer = null,
  sbEditedAfterBoot = false;
function localGen() {
  return parseInt(localStorage.getItem("velora-local-gen") || "0", 10) || 0;
}
function idbSaveSoon() {
  clearTimeout(idbTimer);
  idbTimer = setTimeout(() => {
    const gen = localGen() + 1;
    try { localStorage.setItem("velora-local-gen", String(gen)); } catch (e) {}
    idbPut("state", { ts: Date.now(), gen, state: S }).catch(() => {});
  }, 600);
}
function applyState(next, keepCur) {
  const items = norm(next && next.items);
  if (!items) return false;
  const cur = keepCur && items.some((i) => i.id == S.cur && !i.del) ? S.cur : next.cur;
  S = { cur, items, mig1: 1 };
  if (!get(S.cur) || hid(get(S.cur))) {
    const first = S.items.find((i) => !i.del);
    S.cur = first ? first.id : null;
  }
  save();
  render();
  load();
  if (S.cur) syncUrl(S.cur, true);
  return true;
}
async function sbBackupLoser(state, origem) {
  const key = "backup-conflito-" + new Date().toISOString();
  try {
    await idbPut(key, { ts: Date.now(), origem, state });
  } catch (e) {
    try {
      localStorage.setItem("velora-" + key, JSON.stringify(state));
    } catch (e2) {}
  }
}
function sbShowConflict(session, row) {
  sbConflict = true;
  sbConflictRevision = row.revision || 0;
  sbStatus("err", "Conflito", "Este aparelho e a nuvem mudaram. Escolha qual versão fica; a outra vai para um backup local.");
  const alive = (st) => (st.items || []).filter((i) => !i.del).length;
  const blocks = (st) => (st.items || []).reduce((n, i) => n + ((i.h || "").match(/<(p|div|h[1-6]|li|table|hr|blockquote|pre)[ >]/g) || []).length, 0);
  const remoteWhen = row.updated_at
    ? new Date(row.updated_at).toLocaleString("pt-BR")
    : "data desconhecida";
  ask(
    "Qual versão fica?",
    "Este aparelho tem " + alive(S) + " páginas e " + blocks(S) + " blocos. A nuvem tem " + alive(row.state) +
      " páginas e " + blocks(row.state) + " blocos (atualizada em " + remoteWhen + "). A versão que não ficar será guardada num backup local deste aparelho.",
    [
      ["Usar a da nuvem", async () => {
        await sbBackupLoser(S, "este aparelho");
        sbConflict = false;
        if (applyState(row.state, true)) {
          VS.setMeta({ revision: row.revision, hash: VS.hashState(S) });
          sbStatus("ok", "Sincronizado ✓", "Sincronizado às " + sbTime() + " (versão da nuvem). A deste aparelho ficou em backup local.");
          toast("Versão da nuvem aplicada. A anterior ficou em backup local.");
          sbAfterSync(session, row.revision);
        }
      }],
      ["Usar a deste aparelho", async () => {
        await sbBackupLoser(row.state, "nuvem");
        sbConflict = false;
        try {
          const pushed = await VS.pushRemote(session, Object.assign({}, S, { schema: 1 }), row.revision + 1, row.revision);
          VS.setMeta({ revision: pushed.revision, hash: VS.hashState(S) });
          sbStatus("ok", "Sincronizado ✓", "Sincronizado às " + sbTime() + " (versão deste aparelho). A da nuvem ficou em backup local.");
          toast("Versão deste aparelho enviada. A da nuvem ficou em backup local.");
          sbAfterSync(session, pushed.revision);
        } catch (e) {
          sbStatus("err", "Erro ao sincronizar", e.message);
        }
      }],
      ["Decidir depois", () => { sbConflict = false; }],
    ],
  );
}
/* ---------- backup automático de segurança ----------
   Depois de sincronizar com sucesso, guarda a primeira cópia do dia
   (app_backups, app='velora'); restaurar fica na janela de
   sincronização, abaixo do medidor. Falha aqui é silenciosa e nunca
   quebra a sincronização. */
function sbCanonicalState() {
  return JSON.parse(JSON.stringify(Object.assign({}, S, { schema: 1 })));
}
function sbAfterSync(session, revision) {
  if (!VS || sbRestoring || sbBackupBusy || sbConflict || sbTyping()) return null;
  if (revision == null || !isFinite(Number(revision))) return null;
  if (VS.isSampleState(S)) return null;
  const snapshot = sbCanonicalState();
  sbBackupBusy = true;
  sbBackupPromise = (async () => {
    try {
      const s = session || (await VS.currentSession().catch(() => null));
      if (!s || sbRestoring) return;
      await VS.ensureDailyBackup(s, snapshot, revision, {
        conflict: sbConflict,
        typing: sbTyping(),
      });
      if (!$("#ov4").hidden) sbLoadBackups();
    } catch (e) {
      /* Silêncio total: tenta de novo no próximo sync/abertura. */
    } finally {
      sbBackupBusy = false;
      sbBackupPromise = null;
    }
  })();
  return sbBackupPromise;
}
function sbRenderBackups(rows, message) {
  sbBackupRows = rows || [];
  const list = $("#backup-list"), msg = $("#backup-msg");
  if (!list) return;
  const last = $("#backup-last");
  if (last)
    last.textContent = sbBackupRows.length
      ? "Última cópia: " + VS.formatBackupWhen(sbBackupRows[0]).toLowerCase() + "."
      : "";
  list.innerHTML = sbBackupRows
    .map(
      (r, idx) =>
        `<div class="backup-row"><div class="backup-info"><span class="backup-day">${esc(VS.formatBackupWhen(r))}</span><span class="backup-kind">${r.kind === "pre-restore" ? "Cópia de antes de uma restauração" : "Cópia diária automática"}</span></div><button class="bd backup-restore" data-backup-idx="${idx}" ${sbRestoring ? "disabled" : ""}>${svgIcon("undo")} Restaurar</button></div>`,
    )
    .join("");
  list.querySelectorAll(".backup-restore").forEach((b) => {
    b.onclick = () => sbAskRestore(sbBackupRows[Number(b.dataset.backupIdx)]);
  });
  if (msg) msg.textContent = message || (sbBackupRows.length ? "" : "Nenhuma cópia ainda. A primeira cópia do dia aparece depois de sincronizar.");
}
async function sbLoadBackups() {
  if (!VS) return;
  if (!VS.getSession()) {
    sbRenderBackups([], "Entre para ver e restaurar as cópias automáticas.");
    return;
  }
  try {
    const session = await VS.currentSession();
    if (!session) {
      sbRenderBackups([], "Entre para ver e restaurar as cópias automáticas.");
      return;
    }
    sbRenderBackups(await VS.fetchBackups(session));
  } catch (e) {
    /* Tabela ainda não criada ou rede fora: degrada em silêncio. */
    sbRenderBackups([], "As cópias automáticas aparecerão aqui depois da primeira sincronização do dia.");
  }
}
/* Flush do editor antes de restaurar: título e corpo entram no estado
   e o debounce de salvar é descarregado na hora. */
function sbFlushEditor() {
  try { clearTimeout(ht); } catch (e) {}
  const i = get(S.cur);
  if (i) {
    const ti = $("#ti");
    if (ti && ti.value) i.n = ti.value;
    if (ed && !$("#main").hidden) i.h = ed.innerHTML;
  }
  clearTimeout(tm);
  save();
}
function sbRestoreBlockedReason() {
  if (sbConflict) return "Há um conflito de sincronização pendente. Resolva o conflito antes de restaurar uma cópia.";
  if (sbTyping()) return "Você está digitando. Saia do editor antes de restaurar uma cópia.";
  if (sbPendingRemote) return "Há uma versão nova da nuvem esperando. Sincronize antes de restaurar uma cópia.";
  const meta = VS.getMeta();
  if (!meta.hash || VS.hashState(S) !== meta.hash)
    return "Há alteração neste aparelho ainda não sincronizada. Sincronize antes de restaurar uma cópia.";
  return "";
}
async function sbAskRestore(row) {
  if (!row || sbRestoring) return;
  if (sbConflict || sbTyping()) {
    const blocked = sbRestoreBlockedReason();
    $("#backup-msg").textContent = blocked;
    toast(blocked);
    return;
  }
  /* 1) Validar a cópia (app, estrutura, hash) antes de qualquer flush
        ou substituição. */
  let full;
  try {
    const session = await VS.currentSession();
    if (!session) throw new Error("Entre para restaurar uma cópia.");
    full = await VS.fetchBackup(session, row);
    if (!full) throw new Error("Esta cópia não foi encontrada na nuvem; nada foi alterado.");
    const invalid = VS.validateBackup(full);
    if (invalid) throw new Error(invalid);
  } catch (e) {
    $("#backup-msg").textContent = e.message;
    toast(e.message);
    return;
  }
  /* 2) Flush do editor/debounce e bloqueios (conflito, digitação,
        alteração ainda não sincronizada). */
  sbFlushEditor();
  const blocked = sbRestoreBlockedReason();
  if (blocked) {
    $("#backup-msg").textContent = blocked;
    toast(blocked);
    return;
  }
  const when = VS.formatBackupWhen(full);
  ask(
    "Restaurar a cópia de " + when.toLowerCase() + "?",
    "Isso substitui os dados atuais em todos os aparelhos pela cópia de " +
      when.toLowerCase() +
      ". Antes de substituir, o estado atual será preservado numa nova cópia de segurança, para você poder voltar.",
    [
      ["Cancelar", () => { $("#ov2").onkeydown = null; }],
      ["Restaurar", () => { $("#ov2").onkeydown = null; sbRestoreBackup(full); }],
    ],
  );
  /* Cancelar com foco inicial e sem Enter padrão para restaurar. */
  const btns = [...document.querySelectorAll("#ovb button")];
  if (btns[0]) btns[0].focus();
  $("#ov2").onkeydown = (e) => {
    if (e.key === "Enter" && document.activeElement !== btns[0]) e.preventDefault();
  };
}
function sbSetRestoringUI(on) {
  if (ed) ed.contentEditable = on ? "false" : "true";
  const ti = $("#ti");
  if (ti) ti.disabled = on;
  ["#snow", "#sout", "#scl"].forEach((sel) => {
    const el = $(sel);
    if (el) el.disabled = on;
  });
  document.querySelectorAll(".backup-restore").forEach((b) => (b.disabled = on));
  const ov = $("#ov4");
  if (ov) ov.setAttribute("aria-busy", on ? "true" : "false");
}
async function sbRestoreBackup(full) {
  if (!full || sbRestoring) return;
  const ref = full;
  /* Nunca restaurar (nem limpar retenção) ao mesmo tempo que a cópia
     diária está sendo gravada: espera ela terminar. */
  if (sbBackupPromise) {
    try { await sbBackupPromise; } catch (e) {}
  }
  sbFlushEditor();
  const blocked = sbRestoreBlockedReason();
  if (blocked) {
    $("#backup-msg").textContent = blocked;
    toast(blocked);
    return;
  }
  /* Suspender vigia e timers que escrevem; bloquear edição e ações
     conflitantes até a nova revisão ser aceita pelo banco. */
  clearTimeout(sbTimer);
  clearTimeout(idbTimer);
  let restoredOk = false;
  sbRestoring = true;
  sbBusy = true;
  sbSetRestoringUI(true);
  $("#backup-msg").textContent = "Restaurando a cópia… não feche o app nem edite até terminar.";
  sbStatus("busy", "Restaurando cópia…", "Restaurando a cópia de " + VS.formatBackupWhen(ref).toLowerCase() + "…");
  try {
    const session = await VS.currentSession();
    if (!session) throw new Error("Entre para restaurar uma cópia.");
    const meta = VS.getMeta();
    const knownRevision = meta.revision != null ? meta.revision : null;
    const result = await VS.restoreBackup(
      session,
      full,
      sbCanonicalState(),
      knownRevision,
      (state) => (applyState(state, true) ? sbCanonicalState() : null),
      { conflict: sbConflict, typing: sbTyping(), localUnsynced: !!sbRestoreBlockedReason() },
    );
    /* Sucesso só depois da persistência local e da nova revisão aceita
       pelo banco (restoreBackup só volta depois do CAS). */
    try {
      const gen = localGen() + 1;
      try { localStorage.setItem("velora-local-gen", String(gen)); } catch (e) {}
      await idbPut("state", { ts: Date.now(), gen, state: S });
    } catch (e) {}
    VS.setMeta({ revision: result.revision, hash: VS.hashState(S) });
    render();
    load();
    updateStorageMeter(false);
    sbStatus("ok", "Sincronizado ✓", "Cópia de " + VS.formatBackupWhen(ref).toLowerCase() + " restaurada às " + sbTime() + " e enviada para os outros aparelhos.");
    $("#backup-msg").textContent = "";
    toast("Cópia restaurada ✓");
    if (window.__veloraBc) window.__veloraBc.postMessage("synced");
    sbLoadBackups();
    restoredOk = true;
  } catch (e) {
    const message = (e && e.message) || "Não consegui restaurar esta cópia.";
    sbStatus("err", "Não consegui restaurar", message);
    $("#backup-msg").textContent = message;
    toast("Não consegui restaurar a cópia.");
  } finally {
    sbRestoring = false;
    sbBusy = false;
    sbSetRestoringUI(false);
    /* Vigia religa só após a confirmação remota, já com a nova
       revisão conhecida (meta); em falha, o ciclo normal retoma. */
    if (restoredOk) watchTick();
  }
}

async function syncNow(manual) {
  if (!VS || !VS.isConfigured() || sbBusy || sbConflict || sbRestoring) return;
  sbBusy = true;
  try {
    const session = await VS.currentSession().catch((e) => {
      if (e && (e.status === 401 || e.status === 403)) return null;
      throw e;
    });
    if (!session) {
      sbStatus("", "Entrar", "Entre para sincronizar entre aparelhos. Sem login, suas notas ficam só aqui.");
      $("#slogin").hidden = false;
      $("#sacts").hidden = true;
      return;
    }
    $("#slogin").hidden = true;
    $("#sacts").hidden = false;
    sbStatus("busy", "Sincronizando…", "Sincronizando…");
    const row = await VS.fetchRemote(session);
    const meta = VS.getMeta();
    const localHash = VS.hashState(S);
    const action = VS.decideSync({
      remoteExists: !!row,
      localSample: VS.isSampleState(S),
      localHash,
      remoteHash: row ? VS.hashState(row.state) : null,
      metaHash: meta.hash || null,
      metaRevision: meta.revision != null ? meta.revision : null,
      remoteRevision: row ? row.revision : null,
    });
    if (action === "wait") {
      sbStatus("", "Aguardando notas", "Conta conectada. Abra a Velora no aparelho que tem suas notas e entre lá primeiro; depois este aparelho baixa tudo.");
    } else if (action === "uptodate") {
      VS.setMeta({ revision: row.revision, hash: localHash });
      sbStatus("ok", "Sincronizado ✓", "Sincronizado às " + sbTime() + ".");
      if (manual) toast("Tudo sincronizado ✓");
      sbAfterSync(session, row.revision);
    } else if (action === "pull") {
      if (sbTyping()) {
        sbPendingRemote = row;
        sbStatus("busy", "Nova versão na nuvem", "Há uma versão nova na nuvem. Ela entra quando você sair do editor ou clicar em Sincronizar agora.");
      } else if (applyState(row.state, true)) {
        VS.setMeta({ revision: row.revision, hash: VS.hashState(S) });
        sbStatus("ok", "Sincronizado ✓", "Baixado da nuvem às " + sbTime() + ".");
        toast("Notas atualizadas da nuvem ✓");
        sbAfterSync(session, row.revision);
      } else {
        sbStatus("err", "Erro ao sincronizar", "A versão da nuvem veio inválida; nada foi alterado aqui.");
      }
    } else if (action === "push") {
      const expected = row ? row.revision : null;
      const pushed = await VS.pushRemote(session, Object.assign({}, S, { schema: 1 }), (row ? row.revision : 0) + 1, expected);
      VS.setMeta({ revision: pushed.revision, hash: VS.hashState(S) });
      sbStatus("ok", "Sincronizado ✓", "Sincronizado às " + sbTime() + ".");
      if (window.__veloraBc) window.__veloraBc.postMessage("synced");
      if (manual) toast("Sincronizado ✓");
      sbAfterSync(session, pushed.revision);
    } else {
      sbShowConflict(session, row);
    }
  } catch (e) {
    if (e && e.revisionConflict) {
      sbBusy = false;
      return syncNow(manual);
    }
    const offline = !navigator.onLine;
    sbStatus("err", offline ? "Offline" : "Erro ao sincronizar",
      offline ? "Sem internet agora. Suas notas estão salvas neste aparelho e sincronizam quando a conexão voltar."
              : "Não consegui sincronizar: " + e.message + " Suas notas seguem salvas neste aparelho.");
  } finally {
    sbBusy = false;
  }
}
/* Vigia entre aparelhos: a cada ~12s, com login, internet e aba visível,
   pergunta só o número da versão no banco. Se outro aparelho avançou,
   dispara a sincronização normal, que decide baixar ou conflito pelas
   regras de sempre. Nunca baixa por cima de digitação nem de edição
   local; falha de rede degrada em silêncio até o próximo ciclo. */
async function watchTick() {
  if (!VS || !VS.isConfigured() || sbWatching) return;
  if (!navigator.onLine || document.hidden) return;
  if (sbBusy || sbConflict || sbRestoring || sbTyping()) return;
  if (!VS.getSession()) return;
  sbWatching = true;
  try {
    const session = await VS.currentSession();
    if (!session) return;
    const row = await VS.fetchRevision(session);
    if (!row) return;
    const meta = VS.getMeta();
    const should = VS.watcherShouldSync({
      hasSession: true,
      online: navigator.onLine,
      visible: !document.hidden,
      syncing: sbBusy,
      conflict: sbConflict,
      editing: sbTyping(),
      knownRevision: meta.revision || 0,
      remoteRevision: row.revision || 0,
      pendingRevision: sbPendingRemote ? sbPendingRemote.revision || 0 : 0,
      conflictRevision: sbConflictRevision,
    });
    if (should) await syncNow(false);
  } catch (e) {
    /* Silêncio: sem internet, sessão vencida ou banco fora do ar não
       podem quebrar o app nem assustar com erro a cada ciclo. */
  } finally {
    sbWatching = false;
  }
}
setInterval(() => { watchTick(); }, 12000);
window.__veloraSaved = () => {
  sbEditedAfterBoot = true;
  if (sbRestoring) return;
  idbSaveSoon();
  if (!VS || !VS.getSession() || sbConflict) return;
  const meta = VS.getMeta();
  if (meta.hash && VS.hashState(S) === meta.hash) return;
  clearTimeout(sbTimer);
  sbTimer = setTimeout(() => syncNow(false), 2500);
};
if (sbBtn) sbBtn.onclick = () => { updateStorageMeter(false); $("#ov4").hidden = false; sbLoadBackups(); syncNow(false); };
$("#scl").onclick = () => ($("#ov4").hidden = true);
$("#sgh").onclick = () => { try { VS.loginGitHub(); } catch (e) { $("#smsg").textContent = e.message; } };
$("#sml").onclick = async () => {
  $("#smsg").textContent = "Enviando link…";
  try {
    const r = await VS.sendMagicLink($("#sem").value);
    $("#smsg").textContent = "Link enviado para " + r.email + ". Abra o e-mail neste aparelho e toque no link.";
  } catch (e) { $("#smsg").textContent = e.message; }
};
$("#snow").onclick = () => {
  if (sbPendingRemote) {
    const row = sbPendingRemote;
    sbPendingRemote = null;
    if (applyState(row.state, true)) {
      VS.setMeta({ revision: row.revision, hash: VS.hashState(S) });
      sbStatus("ok", "Sincronizado ✓", "Baixado da nuvem às " + sbTime() + ".");
      sbAfterSync(null, row.revision);
    }
    return;
  }
  syncNow(true);
};
$("#sout").onclick = async () => {
  await VS.logout();
  $("#slogin").hidden = false;
  $("#sacts").hidden = true;
  sbStatus("", "Entrar", "Você saiu. Suas notas continuam neste aparelho e na nuvem.");
  $("#smsg").textContent = "";
  sbLoadBackups();
};
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "visible") return;
  watchTick();
  if (Date.now() - sbLastTry > 15000) {
    sbLastTry = Date.now();
    syncNow(false);
  }
});
window.addEventListener("online", () => syncNow(false));
/* Outras abas da Velora: quando uma sincroniza, as outras conferem. */
try {
  const bc = new BroadcastChannel("velora-sync");
  bc.onmessage = () => { if (Date.now() - sbLastTry > 3000) { sbLastTry = Date.now(); syncNow(false); } };
  window.__veloraBc = bc;
} catch (e) {}
document.addEventListener("focusout", () => {
  if (!sbPendingRemote) return;
  /* Espera o foco assentar: sair de um campo para outro ainda é digitar. */
  setTimeout(() => {
    if (!sbPendingRemote || sbTyping()) return;
    const row = sbPendingRemote;
    sbPendingRemote = null;
    if (VS.hashState(S) === (VS.getMeta().hash || "")) {
      if (applyState(row.state, true)) {
        VS.setMeta({ revision: row.revision, hash: VS.hashState(S) });
        sbStatus("ok", "Sincronizado ✓", "Baixado da nuvem às " + sbTime() + ".");
        sbAfterSync(null, row.revision);
      }
    } else syncNow(false);
  }, 0);
});
/* Boot: volta do login, cópia grande do IndexedDB e primeira sincronização. */
(async () => {
  if (VS) {
    const came = VS.captureAuthCallback() || (VS.justCapturedAuth && VS.justCapturedAuth());
    if (came) toast("Entrada feita ✓ Sincronizando suas notas…");
    else if (VS.getLastAuthError()) toast(VS.getLastAuthError());
  }
  try {
    const rec = await idbGet("state");
    /* Geracao monotona, nao relogio; e leitura atrasada nunca passa por
       cima de edicao feita logo apos abrir. */
    if (!sbEditedAfterBoot && rec && rec.state && (rec.gen || 0) > localGen() &&
        VS.hashState(rec.state) !== VS.hashState(S)) {
      applyState(rec.state, true);
    }
  } catch (e) {}
  if (VS && VS.getSession()) syncNow(false);
  else sbStatus("", "Entrar", "Entre para sincronizar entre aparelhos. Sem login, suas notas ficam só aqui.");
})();
