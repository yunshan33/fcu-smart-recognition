// 偵測範圍編輯器：在畫面上點出多邊形的頂點，點回第一點（或按「完成」）封閉；可拖曳頂點、雙擊頂點刪除。
// 範圍座標存成未鏡像的畫面比例（0–1）；鏡像顯示時只在畫面上左右翻轉。
const COLOR = { include: "#4fd1b5", exclude: "#ef6f5e", draft: "#f2b54a" };
const KIND_TEXT = { include: "偵測區", exclude: "排除區" };
const uid = () => Math.random().toString(36).slice(2, 9);

export function createZoneEditor({ stage, layer, getZones, saveZones, isMirror, redraw, onState }) {
  let editing = false, draft = null, drag = null;

  const toNorm = e => {
    const r = stage.getBoundingClientRect();
    let x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
    if (isMirror()) x = 1 - x;
    return { x: Math.min(1, Math.max(0, x)), y: Math.min(1, Math.max(0, y)) };
  };
  const pxDist = (a, b) => {
    const r = stage.getBoundingClientRect();
    return Math.hypot((a.x - b.x) * r.width, (a.y - b.y) * r.height);
  };

  function emit() { onState?.({ editing, drawing: !!draft, draftPoints: draft?.pts.length ?? 0 }); }

  function renderHandles() {
    if (!editing) { layer.replaceChildren(); return; }
    const mirror = isMirror();
    const zones = getZones();
    const items = [];
    const add = (z, i, p, isDraft) => {
      const h = document.createElement("div");
      h.className = "zhandle" + (isDraft ? " draft" : "") + (isDraft && i === 0 && draft.pts.length >= 3 ? " close" : "");
      h.style.left = `${(mirror ? 1 - p.x : p.x) * 100}%`;
      h.style.top = `${p.y * 100}%`;
      h.style.borderColor = isDraft ? COLOR.draft : COLOR[z.kind];
      h.title = isDraft ? (i === 0 ? "點這裡完成" : "") : "拖曳移動，雙擊刪除這個頂點";
      if (!isDraft) {
        h.addEventListener("pointerdown", e => {
          e.stopPropagation(); e.preventDefault();
          h.setPointerCapture(e.pointerId);
          drag = { z, i };
        });
        h.addEventListener("pointermove", e => {
          if (!drag || drag.z !== z || drag.i !== i) return;
          z.pts[i] = toNorm(e);
          h.style.left = `${(isMirror() ? 1 - z.pts[i].x : z.pts[i].x) * 100}%`;
          h.style.top = `${z.pts[i].y * 100}%`;
          redraw();
        });
        h.addEventListener("pointerup", () => { if (drag) { drag = null; saveZones(zones); } });
        h.addEventListener("dblclick", e => {
          e.stopPropagation();
          if (z.pts.length > 3) { z.pts.splice(i, 1); saveZones(zones); renderHandles(); redraw(); }
        });
      } else if (i === 0) {
        h.addEventListener("pointerdown", e => { e.stopPropagation(); e.preventDefault(); finish(); });
      }
      items.push(h);
    };
    zones.forEach(z => z.pts.forEach((p, i) => add(z, i, p, false)));
    draft?.pts.forEach((p, i) => add(null, i, p, true));
    layer.replaceChildren(...items);
  }

  function onStageDown(e) {
    if (!editing || !draft || e.button > 0) return;
    e.preventDefault();
    const p = toNorm(e);
    if (draft.pts.length >= 3 && pxDist(p, draft.pts[0]) < 16) { finish(); return; }
    draft.pts.push(p);
    renderHandles(); redraw(); emit();
  }
  stage.addEventListener("pointerdown", onStageDown);
  window.addEventListener("keydown", e => {
    if (!draft) return;
    if (e.key === "Escape") cancel();
    if (e.key === "Enter") finish();
  });

  function finish() {
    if (!draft) return;
    if (draft.pts.length >= 3) {
      const zones = getZones();
      const n = zones.filter(z => z.kind === draft.kind).length + 1;
      zones.push({ id: uid(), name: `${KIND_TEXT[draft.kind]} ${n}`, kind: draft.kind, pts: draft.pts });
      saveZones(zones);
    }
    draft = null;
    stage.classList.remove("drawing");
    renderHandles(); redraw(); emit();
  }
  function cancel() {
    draft = null;
    stage.classList.remove("drawing");
    renderHandles(); redraw(); emit();
  }

  return {
    get editing() { return editing; },
    get drawing() { return !!draft; },
    setEditing(on) {
      editing = on;
      if (!on) { draft = null; stage.classList.remove("drawing"); }
      stage.classList.toggle("editing", on);
      renderHandles(); redraw(); emit();
    },
    add(kind) {
      if (!editing) this.setEditing(true);
      draft = { kind, pts: [] };
      stage.classList.add("drawing");
      renderHandles(); redraw(); emit();
    },
    finish, cancel,
    refresh() { renderHandles(); },
    // 在骨架畫布上畫出範圍（畫布本身會跟著鏡像翻轉，所以文字要反向畫才不會左右顛倒）
    draw(ctx, w, h) {
      const zones = getZones();
      if (!zones.length && !draft) return;
      const lw = Math.max(2, w / 400);
      const mirror = isMirror();
      const poly = (pts, color, dashed, fill) => {
        ctx.beginPath();
        pts.forEach((p, i) => (i ? ctx.lineTo(p.x * w, p.y * h) : ctx.moveTo(p.x * w, p.y * h)));
        if (fill) { ctx.closePath(); ctx.fillStyle = color + (editing ? "33" : "1f"); ctx.fill(); }
        ctx.setLineDash(dashed ? [lw * 4, lw * 3] : []);
        ctx.strokeStyle = color; ctx.lineWidth = lw;
        ctx.stroke();
        ctx.setLineDash([]);
      };
      for (const z of zones) {
        if (z.pts.length < 3) continue;
        poly(z.pts, COLOR[z.kind], z.kind === "exclude", true);
        // 名稱標在最上面的頂點
        const top = z.pts.reduce((a, b) => (b.y < a.y ? b : a));
        const fs = Math.max(12, w / 60);
        ctx.save();
        ctx.font = `700 ${fs}px "Noto Sans TC", sans-serif`;
        const text = z.name || KIND_TEXT[z.kind];
        const tw = ctx.measureText(text).width;
        ctx.translate(top.x * w, Math.max(fs * 1.3, top.y * h - 4));
        if (mirror) ctx.scale(-1, 1);
        ctx.fillStyle = COLOR[z.kind];
        ctx.fillRect(mirror ? -tw - 8 : 0, -fs * 1.25, tw + 8, fs * 1.35);
        ctx.fillStyle = z.kind === "include" ? "#06221c" : "#fff";
        ctx.fillText(text, mirror ? -tw - 4 : 4, -fs * 0.28);
        ctx.restore();
      }
      if (draft?.pts.length) poly(draft.pts, COLOR.draft, true, false);
    },
    // 側邊欄的範圍清單：改名、切換種類、刪除
    renderList(ul) {
      const zones = getZones();
      ul.replaceChildren(...zones.map(z => {
        const li = document.createElement("li");
        const chip = document.createElement("span"); chip.className = "zchip " + z.kind;
        const name = document.createElement("input");
        Object.assign(name, { type: "text", value: z.name, maxLength: 20, disabled: !editing });
        name.setAttribute("aria-label", "範圍名稱");
        name.addEventListener("change", () => { z.name = name.value.trim() || KIND_TEXT[z.kind]; saveZones(zones); redraw(); });
        const kind = document.createElement("select");
        kind.disabled = !editing;
        kind.setAttribute("aria-label", "範圍種類");
        for (const k of ["include", "exclude"]) {
          const o = document.createElement("option"); o.value = k; o.textContent = KIND_TEXT[k]; kind.append(o);
        }
        kind.value = z.kind;
        kind.addEventListener("change", () => { z.kind = kind.value; chip.className = "zchip " + z.kind; saveZones(zones); renderHandles(); redraw(); });
        const del = document.createElement("button");
        Object.assign(del, { type: "button", className: "small ghost", textContent: "刪除", hidden: !editing });
        del.addEventListener("click", () => {
          zones.splice(zones.indexOf(z), 1);
          saveZones(zones); renderHandles(); redraw(); this.renderList(ul);
        });
        li.append(chip, name, kind, del);
        return li;
      }));
    },
  };
}
