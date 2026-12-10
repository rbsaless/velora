const $ = (s) => document.querySelector(s),
  ed = $("#ed"),
  get = (id) => S.items.find((i) => i.id == id),
  esc = (s) =>
    String(s).replace(
      /[&<>"]/g,
      (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c],
    ),
  uid = () => Math.random().toString(36).slice(2, 9);
let S,
  sr,
  sm,
  si = 0,
  tm;
try {
  S = JSON.parse(localStorage.getItem("notas") || "null");
} catch (e) {}
const TODO =
  '<div class="todo"><input type="checkbox" contenteditable="false"><span>Tarefa</span></div>';
if (!S || !S.items)
  S = {
    cur: "a",
    items: [
      {
        id: "a",
        t: "note",
        n: "Bem-vindo 👋",
        p: null,
        h:
          "<h1>Bem-vindo</h1><p>Digite <b>/</b> para inserir blocos, ou use a barra acima.</p>" +
          TODO,
      },
    ],
  };
S.items.forEach((i) => {
  i.t = "note";
  i.h = i.h || "";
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
const STORAGE_LIMIT = 5 * 1024 * 1024; // referência aproximada: 5 MiB
function updateStorageMeter(unsaved = false) {
  if (!$("#storage")) return;
  let bytes = 0;
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      const value = localStorage.getItem(key) || "";
      // Estimativa: duas unidades de byte por caractere UTF-16.
      bytes += (key.length + value.length) * 2;
    }
  } catch (e) {
    $("#storage-used").textContent = "Indisponível";
    $("#storage-percent").textContent = "—";
    $("#storage-note").textContent = "Não foi possível consultar o armazenamento.";
    return;
  }
  const percent = Math.round((bytes / STORAGE_LIMIT) * 100);
  const shownPercent = Math.min(percent, 100);
  const formatMiB = (n) => (n / (1024 * 1024)).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  $("#storage-used").textContent = formatMiB(bytes) + " MiB";
  $("#storage-limit").textContent = "de ~5 MiB";
  $("#storage-percent").textContent = percent + "%";
  $("#storage-fill").style.width = shownPercent + "%";
  $("#storage-fill").className = percent >= 95 ? "critical" : percent >= 85 ? "danger" : percent >= 70 ? "warning" : "";
  $(".storage-track").setAttribute("aria-valuenow", String(shownPercent));
  const note = $("#storage-note"), warning = $("#storage-warning");
  if (unsaved) {
    note.textContent = "Atenção: a última alteração não foi salva.";
    warning.hidden = false;
    warning.textContent = "Libere espaço ou faça uma cópia de segurança antes de continuar.";
  } else if (percent >= 95) {
    note.textContent = "Armazenamento muito próximo da referência estimada.";
    warning.hidden = false;
    warning.textContent = "Faça um backup e evite adicionar conteúdo até liberar espaço.";
  } else if (percent >= 85) {
    note.textContent = "O armazenamento está ficando cheio.";
    warning.hidden = false;
    warning.textContent = "Recomendamos fazer um backup.";
  } else if (percent >= 70) {
    note.textContent = "Atenção: o uso do armazenamento está elevado.";
    warning.hidden = false;
    warning.textContent = "Considere fazer um backup preventivo.";
  } else {
    note.textContent = "Estimativa do armazenamento deste navegador.";
    warning.hidden = true;
    warning.textContent = "";
  }
}
const save = () => {
    try {
      localStorage.setItem("notas", JSON.stringify(S));
      $("#st").textContent = "";
      updateStorageMeter(false);
    } catch (e) {
      $("#st").textContent = "Armazenamento cheio";
      updateStorageMeter(true);
    }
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
  };
/* ---------- sidebar ---------- */
function row(i, d) {
  const f = i.t == "folder",
    k = S.items.some((x) => x.p == i.id && !x.del);
  return `<div class="row${i.id == S.cur ? " on" : ""}" data-id="${i.id}" draggable="true" style="padding-left:${6 + d * 14}px"><span style="width:12px;text-align:center;color:var(--m)"${k ? ' data-a="tg"' : ""}>${k ? (i.o ? "▾" : "▸") : ""}</span><span>${esc(i.ic || "📄")}</span><span class="nm">${esc(i.n)}</span><span class="acts">${f ? '<b data-a="nn" title="Nova nota aqui">＋</b><b data-a="nf" title="Subpasta">📁</b>' : '<b data-a="np" title="Nova subpágina">＋</b>'}<b data-a="rn" title="Renomear">✎</b><b data-a="del" title="Excluir">🗑</b></span></div>`;
}
function kids(p, d) {
  return S.items
    .filter((i) => i.p == p && !i.del)
    .map((i) => row(i, d) + (i.o ? kids(i.id, d + 1) : ""))
    .join("");
}
function render() {
  const q = $("#q").value.toLowerCase().trim(),
    tx = (h) => {
      const d = document.createElement("div");
      d.innerHTML = h;
      return d.textContent.toLowerCase();
    };
  let h;
  if (q)
    h =
      S.items
        .filter(
          (i) =>
            i.t == "note" &&
            !hid(i) &&
            (i.n.toLowerCase().includes(q) || tx(i.h).includes(q)),
        )
        .map((i) => row(i, 0))
        .join("") || '<div class="h">Nada encontrado</div>';
  else {
    const fv = S.items.filter((i) => i.f && !hid(i));
    h =
      (fv.length
        ? '<div class="h">⭐ Favoritos</div>' +
          fv.map((i) => row(i, 0)).join("")
        : "") +
      '<div class="h">Pastas e notas</div>' +
      kids(null, 0);
  }
  $("#tr").innerHTML = h;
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
    S.cur = i.id;
    save();
    render();
    load();
    $("#ti").select();
  } else {
    save();
    render();
    ren(i.id);
  }
}
function ren(id) {
  const i = get(id);
  render();
  const el = document.querySelector(`.row[data-id="${id}"] .nm`);
  if (!el) return;
  el.innerHTML = `<input value="${esc(i.n)}">`;
  const inp = el.firstChild;
  inp.focus();
  inp.select();
  const ok = () => {
    inp.onblur = null;
    i.n = inp.value.trim() || i.n;
    save();
    render();
    head();
  };
  inp.onblur = ok;
  inp.onclick = (e) => e.stopPropagation();
  inp.onkeydown = (e) => {
    if (e.key == "Enter") ok();
    if (e.key == "Escape") {
      inp.onblur = null;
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
  if (k.has(S.cur))
    S.cur = (S.items.find((i) => i.t == "note" && !hid(i)) || {}).id || null;
  save();
  render();
  load();
}
const cf = (b, fn) => {
  if (b.dataset.cf) {
    fn();
    return;
  }
  b.dataset.cf = 1;
  const o = b.textContent;
  b.textContent = "Confirmar?";
  b.classList.add("cf");
  setTimeout(() => {
    delete b.dataset.cf;
    b.textContent = o;
    b.classList.remove("cf");
  }, 2500);
};
$("#tr").onclick = (e) => {
  const a = e.target.closest("[data-a]"),
    r = e.target.closest(".row");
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
  } else if (k == "nf") mk("folder", id);
  else if (k == "rn") ren(id);
  else if (k == "del") cf(a, () => del(id));
  else if (i.t == "folder") {
    i.o = !i.o;
    save();
    render();
  } else {
    S.cur = id;
    save();
    render();
    load();
    $("#side").classList.remove("open");
  }
};
$("#nn").onclick = () => mk("note", null);
$("#q").oninput = render;
const tgSide = () => {
  if (innerWidth <= 700) $("#side").classList.toggle("open");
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
  $("#dh").hidden = true;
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
  ensureTail(ed);
  i.h = ed.innerHTML;
  ed.querySelectorAll(".cb").forEach((b) => {
    const s = b.querySelector(".cl"),
      c = b.querySelector(".cc");
    if (s) s.value = b.dataset.lang || "text";
    if (c) c.textContent = "Copiar";
    const pr = b.querySelector("pre");
    if (pr) hlPre(pr);
  });
  head();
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
    $("#bc").innerHTML = a.length
      ? a
          .map((x) =>
            x.t == "note"
              ? `<a data-id="${x.id}" style="cursor:pointer;text-decoration:underline">${esc(x.n)}</a>`
              : esc(x.n),
          )
          .join(" / ")
      : "Raiz";
  }
  $("#fav").textContent = i.f ? "★" : "☆";
  $("#pi").textContent = i.ic || "📄";
}
$("#ti").oninput = (e) => {
  const i = get(S.cur);
  i.n = e.target.value || "Sem título";
  sv();
  render();
};
$("#fav").onclick = () => {
  const i = get(S.cur);
  i.f = !i.f;
  save();
  render();
  head();
};
$("#dl").onclick = (e) => cf(e.currentTarget, () => del(S.cur));
$("#mv").onclick = (e) => {
  const i = get(S.cur),
    f = [
      ["root", "📁 Raiz"],
      ...S.items
        .filter((x) => !isDesc(x, i.id) && !hid(x))
        .map((x) => [x.id, (x.t == "folder" ? "📁 " : "📄 ") + path(x.id)]),
    ];
  pop(
    e.currentTarget,
    f
      .map((x) => `<div class="it" data-c="${x[0]}">${esc(x[1])}</div>`)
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
  p.style.left = Math.max(4, Math.min(r.left, innerWidth - 250)) + "px";
  p.style.top = r.bottom + 6 + "px";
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
    undo: () => ex("undo"),
    redo: () => ex("redo"),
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
  const b = e.target.closest("button");
  if (b) A[b.dataset.a](b);
};
/* a barra de formatação só aparece flutuando quando há texto selecionado */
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
    if (!t.contains(document.activeElement)) t.classList.remove("on");
    return;
  }
  const r = s.getRangeAt(0).getBoundingClientRect();
  if (!r.width && !r.height) return;
  t.classList.add("on");
  const w = t.offsetWidth;
  t.style.left =
    Math.max(8, Math.min(r.left + r.width / 2 - w / 2, innerWidth - w - 8)) +
    "px";
  t.style.top = Math.max(8, r.top - t.offsetHeight - 8) + "px";
}
$("#ff").onchange = (e) => {
  if (e.target.value) ex("fontName", e.target.value);
  e.target.value = "";
};
$("#fs").onchange = (e) => {
  if (e.target.value) ex("fontSize", e.target.value);
  e.target.value = "";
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
  if (drg) {
    e.preventDefault();
    dropB(e);
    return;
  }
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
function inp() {
  const i = get(S.cur);
  if (i) {
    if (ed.innerHTML == "<br>") ed.innerHTML = "";
    [...ed.childNodes].forEach((n) => {
      if (n.nodeType == 3 && n.textContent.trim()) {
        const p = document.createElement("p");
        n.replaceWith(p);
        p.append(n);
        setCaret(p);
      }
    });
    ensureTail(ed);
    i.h = ed.innerHTML;
    /* Bloco sumiu do editor -> subpágina vai para a lixeira. Bloco voltou (Ctrl+Z, Ctrl+Y, colar) -> restaura. */
    let ch = false;
    S.items.forEach((x) => {
      const has = ed.querySelector(`.pg[data-pg="${x.id}"]`);
      if (x.p == i.id && !x.del && !has) {
        x.del = Date.now();
        ch = true;
      } else if (x.del && has && !isDesc(i, x.id)) {
        delete x.del;
        x.p = i.id; /* colado em outra nota: passa a pertencer a ela */
        ch = true;
      }
    });
    if (ch) {
      save();
      render();
    }
    sv();
  }
  slash();
}
ed.oninput = (e) => {
  shortcut(e);
  inp();
  hlSoon();
};
/* ---------- menu "/" ---------- */
const nf = (s) =>
    s
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase(),
  SL = [
    ["h1", "Título 1", "h1 titulo heading grande"],
    ["h2", "Título 2", "h2 titulo heading"],
    ["h3", "Título 3", "h3 titulo heading pequeno"],
    ["ul", "Lista com marcadores", "lista bullet"],
    ["ol", "Lista numerada", "lista 1."],
    ["todo", "Tarefa", "checkbox todo"],
    ["quote", "Citação", "citacao quote"],
    ["call", "Destaque 💡", "callout aviso"],
    ["pre", "Bloco de código", "codigo code"],
    ["hr", "Divisor", "linha separador"],
    ["img", "Imagem", "foto figura"],
    ["tab", "Tabela", "table"],
    ["col2", "2 colunas", "colunas"],
    ["col3", "3 colunas", "colunas"],
    ["tog", "Bloco recolhível (toggle)", "toggle"],
    ["pg", "Página (subpágina)", "pagina sub"],
    ["b", "Negrito", "bold"],
    ["i", "Itálico", "italic"],
    ["u", "Sublinhado", "underline"],
    ["s", "Tachado", "strike"],
    ["code", "Código inline", "codigo code"],
    ["fc", "Cor do texto", "cor color"],
    ["bg", "Cor de fundo (marca-texto)", "destaque highlight cor"],
    ["link", "Link", "url"],
    ["clr", "Limpar formatação", "clear"],
  ];
const drawSl = () => {
  $("#sl").innerHTML = sm.l
    .map(
      (x, k) =>
        `<div class="${k == si ? "on" : ""}" data-k="${k}">${x[1]}</div>`,
    )
    .join("");
  const o = $("#sl .on");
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
  const m =
    s.isCollapsed &&
    n &&
    n.nodeType == 3 &&
    n.textContent.slice(0, s.anchorOffset).match(/(^|\s)\/(\S*)$/);
  if (!m) return off();
  const q = nf(m[2]),
    l = SL.filter((x) => nf(x[1] + " " + x[2]).includes(q));
  if (!l.length) return off();
  sm = { n, o: s.anchorOffset, len: m[2].length + 1, l };
  si = Math.min(si, l.length - 1);
  drawSl();
  const r = s.getRangeAt(0).getBoundingClientRect(),
    b = n.parentElement.getBoundingClientRect();
  menu.style.left = Math.min(r.left || b.left, innerWidth - 230) + "px";
  menu.style.top =
    Math.min((r.bottom || b.bottom) + 6, innerHeight - 260) + "px";
  menu.hidden = false;
}
function pick(k) {
  const { n, o, len, l } = sm,
    r = document.createRange();
  r.setStart(n, o - len);
  r.setEnd(n, o);
  r.deleteContents();
  sr = r.cloneRange();
  sm = null;
  $("#sl").hidden = true;
  const f = l[k][0];
  ["fc", "bg", "link"].includes(f) ? setTimeout(() => A[f](), 0) : A[f]();
}
$("#sl").onmousedown = (e) => {
  e.preventDefault();
  const d = e.target.closest("[data-k]");
  if (d) pick(+d.dataset.k);
};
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
  }
  if (e.key == "Enter" && !e.shiftKey) {
    const t = el.closest(".todo");
    if (t) {
      e.preventDefault();
      if (!t.textContent.replace(/[\s\u200b]/g, ""))
        t.outerHTML = "<p><br></p>";
      else {
        t.insertAdjacentHTML("afterend", TODO.replace("Tarefa", "\u200b"));
        const r = document.createRange();
        r.selectNodeContents(t.nextElementSibling.querySelector("span"));
        r.collapse(false);
        s.removeAllRanges();
        s.addRange(r);
      }
      inp();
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
    ["dark", "🟣", "Escuro (roxo)"],
    ["black", "⚫", "Preto"],
    ["grafite", "🔘", "Grafite"],
    ["light", "☀️", "Claro"],
    ["auto", "🖥", "Automático (sistema)"],
  ],
  icon = () => {
    const t = document.documentElement.dataset.theme || "auto";
    $("#th").textContent = (TH.find((x) => x[0] == t) || TH[3])[1];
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
      (x) => `<div class="it" data-c="${x[0]}">${x[1]} ${x[2]}</div>`,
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
    st: /"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'/,
    bt: /`(?:\\.|[^`\\])*`/,
    tq: /"""[\s\S]*?"""|'''[\s\S]*?'''/,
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
              .split(/("[^"]*"|'[^']*')/)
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
/* reconhece a linguagem sozinho quando o seletor está em "Automático" */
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
/* texto puro do bloco, posição do cursor e re-colorir sem perder o cursor */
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
/* limpa o HTML de um arquivo importado: tira scripts, onclick=… e links perigosos */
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
/* confere o formato do arquivo e devolve a lista limpa (ou null se não for um backup válido) */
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
    S.cur = id;
    save();
    render();
    load();
    $("#ti").select();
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
    S.cur = a.dataset.id;
    save();
    render();
    load();
  }
};
/* ---------- tabelas, colunas, toggle, arrastar, atalhos, imagem ---------- */
let drg;
const dh = $("#dh");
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
  clr = () =>
    ed.querySelectorAll(".dro").forEach((x) => x.classList.remove("dro")),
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
  if (!/^[\s\u00a0]$/.test(e.data || "")) return;
  const s = getSelection(),
    n = s.anchorNode;
  if (
    !n ||
    n.nodeType != 3 ||
    n.previousSibling ||
    n.parentElement.closest("pre,code")
  )
    return;
  const k =
    MS[n.textContent.slice(0, s.anchorOffset).replace(/[\s\u00a0]+$/, "")];
  if (!k) return;
  n.textContent = n.textContent.slice(s.anchorOffset);
  const r = document.createRange();
  r.setStart(n, 0);
  r.collapse(true);
  s.removeAllRanges();
  s.addRange(r);
  sr = r.cloneRange();
  A[k]();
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
ed.addEventListener("mousemove", (e) => {
  if (drg) return;
  const b = blockAt(e.target);
  if (!b) return;
  const r = b.getBoundingClientRect();
  dh._b = b;
  dh.style.left = Math.max(0, r.left - 24) + "px";
  dh.style.top = r.top + "px";
  dh.hidden = false;
});
ed.addEventListener("scroll", () => (dh.hidden = true));
dh.ondragstart = (e) => {
  drg = dh._b;
  e.dataTransfer.setData("text/plain", "b");
  e.dataTransfer.setDragImage(drg, 0, 0);
};
dh.ondragend = () => {
  drg = null;
  clr();
};
dh.onclick = () =>
  pop(
    dh,
    '<div class="it" data-c="dup">Duplicar bloco</div><div class="it" data-c="rm">Excluir bloco</div>',
    (c) => {
      const b = dh._b;
      if (!b) return;
      c == "dup" ? b.after(b.cloneNode(true)) : b.remove();
      dh.hidden = true;
      inp();
    },
  );
ed.ondragover = (e) => {
  if (!drg) return;
  e.preventDefault();
  clr();
  const b = blockAt(e.target);
  if (b && b != drg) b.classList.add("dro");
};
function dropB(e) {
  const b = blockAt(e.target);
  clr();
  if (b && b != drg && !drg.contains(b)) {
    const r = b.getBoundingClientRect();
    e.clientY < r.top + r.height / 2 ? b.before(drg) : b.after(drg);
  }
  drg = null;
  inp();
}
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
    S.cur = pg.dataset.pg;
    save();
    render();
    load();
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
          n.textContent.trim() +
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
$("#tr").ondragstart = (e) => {
  const r = e.target.closest && e.target.closest(".row");
  if (!r) return;
  dr = r.dataset.id;
  e.dataTransfer.setData("text/plain", dr);
  e.dataTransfer.effectAllowed = "move";
};
$("#tr").ondragover = (e) => {
  if (!dr) return;
  const r = e.target.closest(".row");
  if (r && (r.dataset.id == dr || isDesc(get(r.dataset.id), dr))) return;
  e.preventDefault();
  clrD();
  if (r) r.classList.add({ b: "dbf", a: "daf", i: "din" }[zone(r, e)]);
};
$("#tr").ondrop = (e) => {
  if (!dr) return;
  e.preventDefault();
  clrD();
  const id = dr,
    r = e.target.closest(".row"),
    i = get(id);
  dr = null;
  if (r) {
    const t = get(r.dataset.id);
    if (t == i || isDesc(t, id)) return;
    const z = zone(r, e);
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
  } else {
    S.items = S.items.filter((x) => x != i);
    i.p = null;
    S.items.push(i);
  }
  save();
  render();
  head();
  if (S.cur) load();
};
$("#tr").ondragend = () => {
  dr = null;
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
/* "Salvar .json" também envia para o Drive quando a nuvem já foi conectada */
$("#ex").addEventListener("click", () => {
  if (lsg("g_on") && lsg("g_cid"))
    cloudSave()
      .then(() => toast("Também salvo no Google Drive ✓"))
      .catch((e) => toast("Drive: " + e.message));
});
if (lsg("g_on")) gLoad().catch(() => {});
render();
load();
updateStorageMeter(false);
window.addEventListener("storage", () => updateStorageMeter(false));
