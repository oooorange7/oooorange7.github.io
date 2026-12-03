(() => {
  "use strict";

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (v) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const clone = (o) => JSON.parse(JSON.stringify(o));

  const KEY_PIN = "alkalab_pin_v1";
  const KEY_CACHE = "alkalab_private_cache_v1";
  const KEY_CHECK = "alkalab_check_";
  const API_URL = String(window.ALKALAB_API_URL || "").trim().replace(/\/+$/, "");
  const desktop = window.matchMedia("(min-width: 960px)");

  /* ============ 通用图标与档位定义（不含任何门店配方数据） ============ */
  const ROLE = {
    espresso: { ico: "☕", bg: "#ecdfd2" },
    ice:      { ico: "🧊", bg: "#e3eff6" },
    water:    { ico: "💧", bg: "#e3eff6" },
    soda:     { ico: "🫧", bg: "#e3eff6" },
    milk:     { ico: "🥛", bg: "#f1ece4" },
    thick:    { ico: "🧈", bg: "#fbf0d9" },
    cream:    { ico: "🍦", bg: "#f5efe6" },
    syrup:    { ico: "🍯", bg: "#fbecd8" },
    juice:    { ico: "🍊", bg: "#fde7d9" },
    fruit:    { ico: "🍍", bg: "#fdf1cf" },
    tea:      { ico: "🍃", bg: "#e5efe0" },
    matcha:   { ico: "🍵", bg: "#e5efe0" },
    cocoa:    { ico: "🍫", bg: "#eee1d6" },
    garnish:  { ico: "🌿", bg: "#e5efe0" }
  };
  const ROLE_KEYS = Object.keys(ROLE);

  const CATS = ["黑咖", "拿铁", "特调", "无咖啡", "备料"];
  const TEMP_LABEL = { hot: "热", noice: "去冰", less: "少冰", normal: "正常冰" };
  const TEMP_ALL = [
    { k: "hot",    l: "热" },
    { k: "noice",  l: "去冰" },
    { k: "less",   l: "少冰" },
    { k: "normal", l: "正常冰" }
  ];
  const TEMP_LEGACY_MAP = { half: "less", ice: "less", full: "normal" };

  const SWEET_ALL = [
    { k: "zero", l: "不加糖" },
    { k: "low",  l: "少糖" },
    { k: "half", l: "半糖" },
    { k: "full", l: "全糖" }
  ];
  const SWEET_LABEL = { zero: "不加糖", low: "少糖", half: "半糖", full: "全糖" };

  /* ============ 状态 ============ */
  const state = {
    pin: "",
    unlocked: false,
    cat: "全部",
    q: "",
    sel: null,
    temp: null,
    sweet: null,
    defaultRecipes: [],
    recipeStore: { overrides: {}, custom: [], deleted: [] },
    recipeEdit: false,
    recipeDraft: null,
    recipeIsNew: false,
    openPicker: null,
    beans: [],
    defaultBeans: [],
    beanEdit: false,
    syncState: "",
    checklist: [],
    checked: {}
  };

  const today = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  };

  function toast(msg) {
    const el = $("#toast");
    el.textContent = msg;
    el.classList.add("is-show");
    clearTimeout(toast.t);
    toast.t = setTimeout(() => el.classList.remove("is-show"), 1800);
  }

  /* ============ 口令鉴权 & 数据拉取 ============ */
  function showLockScreen(errMsg = "") {
    state.unlocked = false;
    state.pin = "";
    state.defaultRecipes = [];
    state.beans = [];
    state.checklist = [];
    state.recipeEdit = false;
    state.recipeDraft = null;
    state.beanEdit = false;
    $("#appShell").hidden = true;
    $("#lockScreen").hidden = false;
    const err = $("#lockErr");
    err.textContent = errMsg;
    err.hidden = !errMsg;
    $("#lockBtn").disabled = false;
    $("#lockBtn").textContent = "进入";
    setTimeout(() => { const inp = $("#lockInput"); if (inp) { inp.value = ""; inp.focus(); } }, 20);
  }

  function clearAuthAndLock(msg = "") {
    localStorage.removeItem(KEY_PIN);
    localStorage.removeItem(KEY_CACHE);
    showLockScreen(msg);
  }

  function applyBootstrap(data) {
    state.beans = Array.isArray(data.beans) ? data.beans : [];
    state.defaultBeans = Array.isArray(data.defaultBeans) ? data.defaultBeans : state.beans;
    state.defaultRecipes = Array.isArray(data.defaultRecipes) ? data.defaultRecipes : [];
    state.recipeStore = data.recipeStore && typeof data.recipeStore === "object"
      ? {
          overrides: data.recipeStore.overrides || {},
          custom: Array.isArray(data.recipeStore.custom) ? data.recipeStore.custom : [],
          deleted: Array.isArray(data.recipeStore.deleted) ? data.recipeStore.deleted : []
        }
      : { overrides: {}, custom: [], deleted: [] };
    state.checklist = Array.isArray(data.checklist) ? data.checklist : [];
    try { localStorage.setItem(KEY_CACHE, JSON.stringify(data)); } catch (_) {}
  }

  function renderAll() {
    renderChips();
    renderMenu();
    if (desktop.matches) {
      const list = allRecipes();
      if (!state.sel || !findRecipe(state.sel)) {
        if (list[0]) selectRecipe(list[0].id);
        else renderSheet();
      } else {
        renderSheet();
      }
    } else if (state.sel && findRecipe(state.sel)) {
      renderSheet();
    } else {
      renderSheet();
    }
    renderBeans();
    renderCheck();
  }

  async function fetchBootstrap(pin, isSilent = false) {
    if (!API_URL) {
      showLockScreen("未配置 API 地址");
      return false;
    }
    try {
      const res = await fetch(`${API_URL}/bootstrap`, {
        cache: "no-store",
        headers: { "X-Edit-Pin": pin }
      });
      if (res.status === 401) {
        clearAuthAndLock(isSilent ? "口令已变更，请重新输入" : "口令错误，请重试");
        return false;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      state.pin = pin;
      state.unlocked = true;
      state.syncState = "synced";
      localStorage.setItem(KEY_PIN, pin);
      applyBootstrap(data);
      $("#lockScreen").hidden = true;
      $("#appShell").hidden = false;
      renderAll();
      return true;
    } catch (_) {
      if (isSilent && state.unlocked) {
        state.syncState = "offline";
        updateBeanTag();
        return false;
      }
      showLockScreen("连接服务器失败，请稍后重试");
      return false;
    }
  }

  /* ============ 配方合并与规格 ============ */
  const vKey = (t, s) => `${t || "_"}|${s || "_"}`;

  function normalizeTemps(temps) {
    if (!Array.isArray(temps) || !temps.length) return null;
    const keys = new Set(temps.map((t) => TEMP_LEGACY_MAP[t] || t));
    const list = TEMP_ALL.map((x) => x.k).filter((k) => keys.has(k));
    return list.length ? list : null;
  }

  function normalizeSweets(sweets) {
    if (!Array.isArray(sweets) || !sweets.length) return null;
    const keys = new Set(sweets.map((s) => s.k));
    const list = SWEET_ALL.filter((x) => keys.has(x.k)).map((x) => ({ k: x.k, l: x.l }));
    return list.length ? list : null;
  }

  function allRecipes() {
    const del = new Set(state.recipeStore.deleted || []);
    const builtIns = state.defaultRecipes.filter((r) => !del.has(r.id)).map((r) => {
      const ov = state.recipeStore.overrides[r.id];
      if (!ov) return r;
      return {
        ...r,
        ...ov,
        variants: { ...(r.variants || {}), ...(ov.variants || {}) },
        _isBuiltIn: true,
        _hasOverride: true
      };
    });
    const customs = (state.recipeStore.custom || []).map((r) => ({ ...r, _isBuiltIn: false }));
    return [...builtIns, ...customs];
  }

  const findRecipe = (id) => allRecipes().find((r) => r.id === id);

  function getRecipeSteps(r, t, s) {
    const key = vKey(t, s);
    if (r.variants && Array.isArray(r.variants[key])) return r.variants[key];
    // 如果用户新勾了去冰等未预置组合，优先复用最接近的冰饮/默认步骤
    if (r.variants) {
      const fallbackKeys = [
        vKey("less", s),
        vKey("normal", s),
        vKey(t, "half"),
        vKey("normal", "half"),
        vKey("hot", s)
      ];
      for (const fk of fallbackKeys) {
        if (Array.isArray(r.variants[fk])) {
          const base = clone(r.variants[fk]);
          if (t === "noice") return base.filter((st) => !(st.items && st.items.length === 1 && st.items[0].r === "ice"));
          return base;
        }
      }
      const first = Object.values(r.variants).find((v) => Array.isArray(v) && v.length);
      if (first) return first;
    }
    return [];
  }

  function ensureDraftSteps() {
    const d = state.recipeDraft;
    if (!d) return [];
    if (!d.variants) d.variants = {};
    const key = vKey(state.temp, state.sweet);
    if (!Array.isArray(d.variants[key])) {
      const src = findRecipe(d.id);
      const base = src ? getRecipeSteps(src, state.temp, state.sweet) : [];
      d.variants[key] = clone(base.length ? base : [{ title: "", items: [{ r: "espresso", name: "浓缩", amt: "2 份", bean: !!d.bean }], note: "" }]);
    }
    return d.variants[key];
  }

  function updateLocalCache() {
    try {
      localStorage.setItem(KEY_CACHE, JSON.stringify({
        beans: state.beans,
        defaultBeans: state.defaultBeans,
        defaultRecipes: state.defaultRecipes,
        recipeStore: state.recipeStore,
        checklist: state.checklist
      }));
    } catch (_) {}
  }

  async function pushRecipesToCloud() {
    try {
      const res = await fetch(`${API_URL}/recipes`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", "X-Edit-Pin": state.pin },
        body: JSON.stringify({ store: state.recipeStore })
      });
      if (res.status === 401) {
        clearAuthAndLock("口令已失效，请重新输入");
        return { ok: false };
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      updateLocalCache();
      return { ok: true, synced: true };
    } catch (_) {
      updateLocalCache();
      return { ok: true, offline: true };
    }
  }

  /* ============ 菜单 ============ */
  function visibleRecipes() {
    const q = state.q.trim().toLowerCase();
    return allRecipes().filter((r) => {
      if (state.cat !== "全部" && r.cat !== state.cat) return false;
      if (!q) return true;
      return `${r.name}${r.sub || ""}${r.cat}`.toLowerCase().includes(q);
    });
  }

  function renderChips() {
    $("#chips").innerHTML = ["全部", ...CATS]
      .map((c) => `<button class="chip ${c === state.cat ? "is-active" : ""}" data-cat="${c}" type="button">${c}</button>`)
      .join("");
  }

  function tileTags(r) {
    if (!r.temps || !r.temps.length) return `<i class="tag tag-prep">备料</i>`;
    const hasHot = r.temps.includes("hot");
    const hasIce = r.temps.some((t) => t !== "hot");
    return `${hasHot ? `<i class="tag tag-hot">热</i>` : ""}${hasIce ? `<i class="tag tag-ice">冰</i>` : ""}`;
  }

  function renderMenu() {
    const list = visibleRecipes();
    const box = $("#menuList");
    const deletedCount = (state.recipeStore.deleted || []).length;
    if (!list.length) {
      box.innerHTML = `<div class="menu-empty">没有找到「${esc(state.q)}」</div>`;
      return;
    }
    box.innerHTML = CATS.map((c) => {
      const items = list.filter((r) => r.cat === c);
      if (!items.length) return "";
      return `
        <section class="menu-sec">
          <h3>${c}</h3>
          <div class="tiles">
            ${items.map((r) => `
              <button class="tile ${state.sel === r.id ? "is-selected" : ""}" data-id="${esc(r.id)}" type="button">
                <span class="tile-name">${esc(r.name)}${r.sub ? `<span class="tile-sub">${esc(r.sub)}</span>` : ""}</span>
                <span class="tags">${tileTags(r)}</span>
              </button>`).join("")}
          </div>
        </section>`;
    }).join("") + (deletedCount ? `<div style="margin-top:14px;text-align:center"><button class="btn-reset-one" data-restore-deleted type="button">恢复已删除的默认饮品（${deletedCount}）</button></div>` : "");
  }

  /* ============ 做单卡 ============ */
  const getBean = (id) => state.beans.find((b) => b.id === id);

  function renderItem(item, recipe) {
    const role = ROLE[item.r] || ROLE.garnish;
    let amt = item.amt;
    let info = item.info || "";
    if ((item.bean || item.r === "espresso") && recipe.bean) {
      const b = getBean(recipe.bean);
      if (amt == null) amt = b ? b.shots : "前段";
      if (b && !info) {
        const parts = [b.name, b.dose, b.grind ? `研磨 ${b.grind}` : ""];
        if (item.amt != null) parts.push(b.shots);
        info = parts.filter(Boolean).join(" · ");
      }
    }
    return `
      <div class="item">
        <span class="ico" style="background:${role.bg}">${item.ico || role.ico}</span>
        <span class="iname">${esc(item.name)}${info ? `<span class="iinfo">${esc(info)}</span>` : ""}</span>
        <span class="iamt">${esc(amt || "")}${item.calc ? `<span class="icalc">${esc(item.calc)}</span>` : ""}</span>
      </div>`;
  }

  function renderSheetEdit() {
    const box = $("#sheetInner");
    const d = state.recipeDraft;
    const steps = ensureDraftSteps();
    const isBuiltIn = state.defaultRecipes.some((x) => x.id === d.id);
    const hasOverride = !!state.recipeStore.overrides[d.id];

    const tempSeg = d.temps
      ? `<div class="seg">${d.temps.map((t) => `
          <button class="${t === state.temp ? "is-active" : ""} ${t === "hot" ? "hot" : "ice"}" data-temp="${t}" type="button">
            ${TEMP_LABEL[t] || t}
          </button>`).join("")}</div>`
      : "";
    const sweetSeg = d.sweets
      ? `<div class="seg">${d.sweets.map((s) => `
          <button class="${s.k === state.sweet ? "is-active" : ""}" data-sweet="${s.k}" type="button">${esc(SWEET_LABEL[s.k] || s.l)}</button>`).join("")}</div>`
      : "";

    const curSpecParts = [];
    if (d.temps && state.temp) curSpecParts.push(TEMP_LABEL[state.temp] || state.temp);
    if (d.sweets && state.sweet) curSpecParts.push(SWEET_LABEL[state.sweet] || state.sweet);

    const tempSummary = d.temps && d.temps.length
      ? `冷热：${d.temps.map((t) => TEMP_LABEL[t] || t).join(" / ")}`
      : "冷热：不设（备料）";
    const sweetSummary = d.sweets && d.sweets.length
      ? `糖度：${d.sweets.map((s) => SWEET_LABEL[s.k] || s.l).join(" / ")}`
      : "糖度：不设";
    const tempSet = new Set(d.temps || []);
    const sweetSet = new Set((d.sweets || []).map((s) => s.k));

    box.innerHTML = `
      <div class="sheet-head">
        <div class="sheet-title-row">
          <div class="sheet-title">
            <div class="sheet-cat">${state.recipeIsNew ? "新增饮品" : "编辑做法"}</div>
          </div>
          <div class="sheet-acts">
            <button class="btn" data-rcancel type="button">取消</button>
            <button class="btn is-primary" data-rsave type="button">保存同步</button>
          </div>
        </div>
        <div class="redit-meta">
          <div class="redit-row">
            <input class="e e-name" data-rf="name" value="${esc(d.name)}" placeholder="饮品名称">
            <input class="e" data-rf="sub" value="${esc(d.sub || "")}" placeholder="副标题（可选）">
          </div>
          <div class="redit-row">
            <select class="redit-select" data-rf="cat">
              ${CATS.map((c) => `<option value="${c}" ${d.cat === c ? "selected" : ""}>分类：${c}</option>`).join("")}
            </select>
            <select class="redit-select" data-rf="bean">
              <option value="" ${!d.bean ? "selected" : ""}>豆子：不关联</option>
              ${state.beans.map((b) => `<option value="${esc(b.id)}" ${d.bean === b.id ? "selected" : ""}>豆子：${esc(b.name || b.id)}</option>`).join("")}
            </select>
          </div>
          <div class="redit-row">
            <div class="mpick ${state.openPicker === "temp" ? "is-open" : ""}">
              <button class="mpick-btn" data-mpick="temp" type="button">${esc(tempSummary)}</button>
              <div class="mpick-menu" ${state.openPicker === "temp" ? "" : "hidden"}>
                ${TEMP_ALL.map((p) => `
                  <label class="mpick-opt">
                    <input type="checkbox" data-tchk="${p.k}" ${tempSet.has(p.k) ? "checked" : ""}>
                    <span>${p.l}</span>
                  </label>
                `).join("")}
              </div>
            </div>
            <div class="mpick ${state.openPicker === "sweet" ? "is-open" : ""}">
              <button class="mpick-btn" data-mpick="sweet" type="button">${esc(sweetSummary)}</button>
              <div class="mpick-menu" ${state.openPicker === "sweet" ? "" : "hidden"}>
                ${SWEET_ALL.map((p) => `
                  <label class="mpick-opt">
                    <input type="checkbox" data-schk="${p.k}" ${sweetSet.has(p.k) ? "checked" : ""}>
                    <span>${p.l}</span>
                  </label>
                `).join("")}
              </div>
            </div>
          </div>
        </div>
        ${tempSeg || sweetSeg ? `<div class="opts">${tempSeg}${sweetSeg}</div>` : ""}
        ${curSpecParts.length ? `<div class="redit-hint">正在编辑：${esc(curSpecParts.join(" · "))}（可切上方标签分别编辑）</div>` : ""}
      </div>

      <ol class="steps">
        ${steps.map((st, si) => `
          <li class="step" data-si="${si}">
            <span class="step-no">${si + 1}</span>
            <div>
              <div class="estep-head">
                <input class="e" data-st="title" data-si="${si}" value="${esc(st.title || "")}" placeholder="步骤动作（可留空）">
                <button class="ibtn" data-smove="-1" data-si="${si}" type="button" title="上移" ${si === 0 ? "disabled" : ""}>↑</button>
                <button class="ibtn" data-smove="1" data-si="${si}" type="button" title="下移" ${si === steps.length - 1 ? "disabled" : ""}>↓</button>
                <button class="ibtn is-del" data-sdel="${si}" type="button" title="删除步骤">×</button>
              </div>
              ${(st.items || []).map((item, ii) => `
                <div class="eitem">
                  <select data-it="r" data-si="${si}" data-ii="${ii}" aria-label="图标">
                    ${ROLE_KEYS.map((rk) => `<option value="${rk}" ${(item.r || "garnish") === rk ? "selected" : ""}>${ROLE[rk].ico}</option>`).join("")}
                  </select>
                  <input class="e" data-it="name" data-si="${si}" data-ii="${ii}" value="${esc(item.name || "")}" placeholder="原料名">
                  <input class="e e-amt" data-it="amt" data-si="${si}" data-ii="${ii}" value="${esc(item.amt ?? "")}" placeholder="克重">
                  <button class="ibtn is-del" data-idel="${ii}" data-si="${si}" type="button" title="删原料">×</button>
                </div>
              `).join("")}
              <div class="estep-foot">
                <button class="btn-mini" data-iadd="${si}" type="button">+ 加原料</button>
                <input class="e" data-st="note" data-si="${si}" value="${esc(st.note || "")}" placeholder="步骤备注（可留空）">
              </div>
            </div>
          </li>
        `).join("")}
      </ol>

      <div class="redit-foot">
        <button class="btn-add" data-sadd type="button">+ 加步骤</button>
        <div class="redit-foot-row">
          ${!state.recipeIsNew ? `<button class="bean-del" data-rdel type="button">删除饮品</button>` : `<span></span>`}
          ${isBuiltIn && hasOverride ? `<button class="btn-reset-one" data-rreset type="button">恢复此项默认</button>` : ""}
        </div>
      </div>
    `;
  }

  function renderSheet() {
    if (state.recipeEdit && state.recipeDraft) return renderSheetEdit();
    const box = $("#sheetInner");
    const r = findRecipe(state.sel);
    if (!r) {
      box.innerHTML = `<div class="sheet-empty">点左侧饮品查看做法</div>`;
      return;
    }
    const steps = getRecipeSteps(r, state.temp, state.sweet);

    const tempSeg = r.temps
      ? `<div class="seg">${r.temps.map((t) => `
          <button class="${t === state.temp ? "is-active" : ""} ${t === "hot" ? "hot" : "ice"}" data-temp="${t}" type="button">
            ${TEMP_LABEL[t] || t}
          </button>`).join("")}</div>`
      : "";
    const sweetSeg = r.sweets
      ? `<div class="seg">${r.sweets.map((s) => `
          <button class="${s.k === state.sweet ? "is-active" : ""}" data-sweet="${s.k}" type="button">${esc(SWEET_LABEL[s.k] || s.l)}</button>`).join("")}</div>`
      : "";

    box.innerHTML = `
      <div class="sheet-head">
        <div class="sheet-title-row">
          <button class="back" data-close type="button" aria-label="返回">
            <svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>
          </button>
          <div class="sheet-title">
            <div class="sheet-cat">${esc(r.cat)}</div>
            <h2>${esc(r.name)}${r.sub ? `<small>${esc(r.sub)}</small>` : ""}</h2>
          </div>
          <div class="sheet-acts">
            <button class="btn" data-redit type="button">编辑</button>
          </div>
        </div>
        ${tempSeg || sweetSeg ? `<div class="opts">${tempSeg}${sweetSeg}</div>` : ""}
      </div>
      <ol class="steps">
        ${steps.map((st, i) => {
          const isAction = !st.items || !st.items.length;
          return `
            <li class="step ${isAction ? "is-action" : ""}">
              <span class="step-no">${i + 1}</span>
              <div>
                ${st.title ? `<div class="step-title">${esc(st.title)}</div>` : ""}
                ${(st.items || []).map((x) => renderItem(x, r)).join("")}
                ${st.note ? `<div class="step-note">${esc(st.note)}</div>` : ""}
              </div>
            </li>`;
        }).join("")}
      </ol>
      ${r.cat !== "备料" ? `
        <div class="qc">
          <span>萃取 <b>24–38s</b></span>
          <span>饮料 <b>±10g</b></span>
          <span>奶/水 <b>±20g</b></span>
          <span>糖浆 <b>±3g</b></span>
          <span>无撒漏</span>
        </div>` : ""}
    `;
  }

  function startEditRecipe(r, isNew = false) {
    state.recipeIsNew = isNew;
    state.recipeEdit = true;
    state.openPicker = null;
    state.recipeDraft = {
      id: r.id,
      name: r.name || "",
      sub: r.sub || "",
      cat: r.cat || "特调",
      bean: r.bean || "",
      temps: normalizeTemps(r.temps),
      sweets: normalizeSweets(r.sweets),
      defaultSweet: r.defaultSweet,
      variants: r.variants ? clone(r.variants) : {}
    };
    ensureDraftSteps();
    renderSheet();
    $("#sheetInner").scrollTop = 0;
  }

  function startNewRecipe() {
    const defaultCat = state.cat !== "全部" ? state.cat : "特调";
    const id = `c${Date.now()}`;
    const isPrep = defaultCat === "备料";
    const fresh = {
      id,
      name: "",
      sub: "",
      cat: defaultCat,
      bean: isPrep ? "" : ((state.beans[0] && state.beans[0].id) || ""),
      temps: isPrep ? null : ["hot", "less", "normal"],
      sweets: isPrep ? null : [{ k: "half", l: "半糖" }, { k: "full", l: "全糖" }],
      defaultSweet: isPrep ? undefined : "half",
      variants: {}
    };
    state.sel = id;
    state.temp = fresh.temps ? "normal" : null;
    state.sweet = fresh.sweets ? "half" : null;
    startEditRecipe(fresh, true);
    if (!desktop.matches) openSheet();
    setTimeout(() => { const inp = $("#sheetInner [data-rf='name']"); if (inp) inp.focus(); }, 30);
  }

  async function saveDraftRecipe() {
    const d = state.recipeDraft;
    if (!d) return;
    if (!d.name.trim()) {
      toast("请填写饮品名称");
      const inp = $("#sheetInner [data-rf='name']");
      if (inp) inp.focus();
      return;
    }
    const clean = {
      id: d.id,
      name: d.name.trim(),
      sub: (d.sub || "").trim(),
      cat: d.cat || "特调",
      bean: d.bean || "",
      temps: d.temps,
      sweets: d.sweets,
      defaultSweet: d.defaultSweet,
      variants: d.variants || {}
    };

    const isBuiltIn = state.defaultRecipes.some((x) => x.id === clean.id);
    if (isBuiltIn) state.recipeStore.overrides[clean.id] = clean;
    else {
      const idx = state.recipeStore.custom.findIndex((x) => x.id === clean.id);
      if (idx >= 0) state.recipeStore.custom[idx] = clean;
      else state.recipeStore.custom.push(clean);
    }

    const res = await pushRecipesToCloud();
    if (!res.ok) return;

    state.recipeEdit = false;
    state.recipeDraft = null;
    state.recipeIsNew = false;
    state.openPicker = null;
    state.sel = clean.id;
    renderMenu();
    renderSheet();
    renderBeans();
    toast(res.synced ? "做法已同步到全店" : "同步失败，已暂存本机");
  }

  function selectRecipe(id) {
    const r = findRecipe(id);
    if (!r) return;
    state.recipeEdit = false;
    state.recipeDraft = null;
    state.recipeIsNew = false;
    state.openPicker = null;
    state.sel = id;
    state.temp = r.temps ? (r.temps.includes("normal") ? "normal" : r.temps[0]) : null;
    state.sweet = r.sweets ? (r.defaultSweet || r.sweets[0].k) : null;
    $$(".tile").forEach((el) => el.classList.toggle("is-selected", el.dataset.id === id));
    renderSheet();
    $("#sheetInner").scrollTop = 0;
    if (!desktop.matches) openSheet();
  }

  function openSheet() {
    const sheet = $("#sheet");
    if (sheet.classList.contains("is-open")) return;
    sheet.classList.add("is-open");
    document.documentElement.style.overflow = "hidden";
    document.body.style.overflow = "hidden";
    history.pushState({ sheet: true }, "");
  }

  function closeSheet(fromPop = false) {
    const sheet = $("#sheet");
    if (!sheet.classList.contains("is-open")) return;
    sheet.classList.remove("is-open");
    document.documentElement.style.overflow = "";
    document.body.style.overflow = "";
    if (!fromPop && history.state && history.state.sheet) history.back();
  }

  /* ============ 豆单 ============ */
  function updateBeanTag() {
    const tag = $("#beanModTag");
    tag.classList.remove("is-ok");
    if (state.syncState === "saving") {
      tag.textContent = "同步中…";
      tag.hidden = false;
    } else if (state.syncState === "synced") {
      tag.textContent = "云端已同步";
      tag.classList.add("is-ok");
      tag.hidden = false;
    } else if (state.syncState === "offline") {
      tag.textContent = "离线缓存";
      tag.hidden = false;
    } else {
      tag.hidden = true;
    }
  }

  async function pushBeansToCloud(reset = false) {
    state.syncState = "saving";
    updateBeanTag();
    try {
      const res = await fetch(`${API_URL}/beans`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", "X-Edit-Pin": state.pin },
        body: JSON.stringify(reset ? { reset: true } : { beans: state.beans })
      });
      if (res.status === 401) {
        clearAuthAndLock("口令已失效，请重新输入");
        return false;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (Array.isArray(data.beans)) state.beans = data.beans;
      updateLocalCache();
      state.syncState = "synced";
      updateBeanTag();
      toast(reset ? "已恢复默认并同步" : "已同步到全店");
      return true;
    } catch (_) {
      updateLocalCache();
      state.syncState = "offline";
      updateBeanTag();
      toast("同步失败，已暂存本机");
      return true;
    }
  }

  const beanUse = (id) => allRecipes().filter((r) => r.bean === id).map((r) => r.name).join(" · ");

  function renderBeans() {
    updateBeanTag();
    $("#beanEditBtn").textContent = state.beanEdit ? "保存同步" : "编辑";
    $("#beanEditBtn").classList.toggle("is-primary", state.beanEdit);
    $("#beanTools").hidden = !state.beanEdit;

    const list = $("#beanList");
    if (!state.beans.length && !state.beanEdit) {
      list.innerHTML = `<div class="menu-empty">还没有豆子，点「编辑」添加</div>`;
      return;
    }

    list.innerHTML = state.beans.map((b) => {
      const use = beanUse(b.id);
      const shotCls = b.shots === "前段" ? "front" : "full";
      if (!state.beanEdit) {
        return `
          <article class="bean">
            <div class="bean-name">${esc(b.name)}</div>
            ${use ? `<div class="bean-use">${esc(use)}</div>` : ""}
            <div class="bvals">
              <div class="bv"><span class="bv-k">粉重</span><span class="bv-v">${esc(b.dose || "—")}</span></div>
              <div class="bv"><span class="bv-k">研磨</span><span class="bv-v">${esc(b.grind || "—")}</span></div>
              <div class="bv ${shotCls}"><span class="bv-k">萃取</span><span class="bv-v">${esc(b.shots)}</span></div>
            </div>
            ${b.note ? `<div class="bean-note">${esc(b.note)}</div>` : ""}
          </article>`;
      }
      return `
        <article class="bean" data-bid="${esc(b.id)}">
          <input class="e e-name" data-f="name" value="${esc(b.name)}" placeholder="豆子名称">
          ${use ? `<div class="bean-use">${esc(use)}</div>` : ""}
          <div class="bvals">
            <label class="bv"><span class="bv-k">粉重</span><input class="e" data-f="dose" value="${esc(b.dose)}" placeholder="18g"></label>
            <label class="bv"><span class="bv-k">研磨</span><input class="e" data-f="grind" value="${esc(b.grind)}" placeholder="2.4"></label>
            <div class="bv"><span class="bv-k">萃取</span>
              <div class="shot-seg">
                <button class="${b.shots === "前段" ? "is-active" : ""}" data-shot="前段" type="button">前段</button>
                <button class="${b.shots === "完整" ? "is-active" : ""}" data-shot="完整" type="button">完整</button>
              </div>
            </div>
          </div>
          <input class="e e-note" data-f="note" value="${esc(b.note)}" placeholder="备注（可不填）">
          <button class="bean-del" data-del type="button">删除</button>
        </article>`;
    }).join("");
  }

  /* ============ 清单 ============ */
  const KEY_ITEM = 17;

  function loadCheck() {
    try { state.checked = JSON.parse(localStorage.getItem(KEY_CHECK + today()) || "{}"); }
    catch (_) { state.checked = {}; }
  }

  function renderCheck() {
    const total = state.checklist.reduce((n, g) => n + g.items.length, 0);
    const done = Object.values(state.checked).filter(Boolean).length;
    $$(".js-check-count").forEach((el) => { el.textContent = total ? `${done}/${total}` : ""; });
    $("#checkBar").style.width = total ? `${(done / total) * 100}%` : "0%";
    let n = 0;
    $("#checkGroups").innerHTML = state.checklist.map((g) => `
      <div class="cgroup">
        <h3>${esc(g.title)}${g.time ? `<span>${esc(g.time)}</span>` : ""}</h3>
        ${g.items.map((text) => {
          n += 1;
          const on = !!state.checked[n];
          return `
            <button class="crow ${on ? "is-done" : ""} ${n === KEY_ITEM ? "is-key" : ""}" data-n="${n}" type="button">
              <span class="cbox">${on ? "✓" : ""}</span>
              <span class="ctext">${esc(text)}</span>
            </button>`;
        }).join("")}
      </div>`).join("");
  }

  /* ============ 事件 ============ */
  function switchTab(tab) {
    $$("[data-tab]").forEach((b) => b.classList.toggle("is-active", b.dataset.tab === tab));
    $$(".view").forEach((v) => v.classList.toggle("is-active", v.dataset.view === tab));
    closeSheet();
    window.scrollTo(0, 0);
    if (state.unlocked && !state.beanEdit && !state.recipeEdit) {
      fetchBootstrap(state.pin, true);
    }
  }

  function bind() {
    // 解锁表单
    $("#lockForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const pin = $("#lockInput").value.trim();
      if (!pin) return;
      $("#lockErr").hidden = true;
      $("#lockBtn").disabled = true;
      $("#lockBtn").textContent = "验证中…";
      await fetchBootstrap(pin, false);
    });

    $("#lockOutBtn").addEventListener("click", () => {
      clearAuthAndLock("");
    });

    $$("[data-tab]").forEach((b) => b.addEventListener("click", () => switchTab(b.dataset.tab)));

    $("#chips").addEventListener("click", (e) => {
      const b = e.target.closest("[data-cat]");
      if (!b) return;
      state.cat = b.dataset.cat;
      renderChips();
      renderMenu();
    });

    $("#search").addEventListener("input", (e) => {
      state.q = e.target.value;
      renderMenu();
    });

    $("#recipeAddBtn").addEventListener("click", startNewRecipe);

    $("#menuList").addEventListener("click", async (e) => {
      if (e.target.closest("[data-restore-deleted]")) {
        if (!confirm("恢复全部已删除的默认饮品？")) return;
        state.recipeStore.deleted = [];
        await pushRecipesToCloud();
        renderMenu();
        renderBeans();
        toast("已恢复并同步");
        return;
      }
      const t = e.target.closest("[data-id]");
      if (t) selectRecipe(t.dataset.id);
    });

    $("#sheetInner").addEventListener("click", async (e) => {
      if (e.target.closest("[data-close]")) {
        state.recipeEdit = false;
        state.recipeDraft = null;
        state.recipeIsNew = false;
        state.openPicker = null;
        return closeSheet();
      }
      const mp = e.target.closest("[data-mpick]");
      if (mp) {
        const which = mp.dataset.mpick;
        state.openPicker = state.openPicker === which ? null : which;
        return renderSheet();
      }
      if (state.openPicker && !e.target.closest(".mpick")) {
        state.openPicker = null;
        renderSheet();
      }
      const t = e.target.closest("[data-temp]");
      if (t) {
        state.temp = t.dataset.temp;
        if (state.recipeEdit) ensureDraftSteps();
        return renderSheet();
      }
      const s = e.target.closest("[data-sweet]");
      if (s) {
        state.sweet = s.dataset.sweet;
        if (state.recipeEdit) ensureDraftSteps();
        return renderSheet();
      }

      if (e.target.closest("[data-redit]")) {
        const r = findRecipe(state.sel);
        if (r) startEditRecipe(r, false);
        return;
      }

      if (e.target.closest("[data-rcancel]")) {
        const wasNew = state.recipeIsNew;
        state.recipeEdit = false;
        state.recipeDraft = null;
        state.recipeIsNew = false;
        state.openPicker = null;
        if (wasNew) {
          const first = allRecipes()[0];
          state.sel = desktop.matches && first ? first.id : null;
          if (!desktop.matches) closeSheet();
        }
        renderMenu();
        renderSheet();
        return;
      }

      if (e.target.closest("[data-rsave]")) {
        await saveDraftRecipe();
        return;
      }

      if (e.target.closest("[data-rreset]")) {
        const id = state.recipeDraft && state.recipeDraft.id;
        if (!id || !confirm("恢复为系统默认做法？")) return;
        delete state.recipeStore.overrides[id];
        const res = await pushRecipesToCloud();
        if (!res.ok) return;
        state.recipeEdit = false;
        state.recipeDraft = null;
        state.openPicker = null;
        selectRecipe(id);
        renderMenu();
        renderBeans();
        toast("已恢复默认");
        return;
      }

      if (e.target.closest("[data-rdel]")) {
        const d = state.recipeDraft;
        if (!d || !confirm(`删除「${d.name || "该饮品"}」？`)) return;
        const isBuiltIn = state.defaultRecipes.some((x) => x.id === d.id);
        if (isBuiltIn) {
          delete state.recipeStore.overrides[d.id];
          if (!state.recipeStore.deleted.includes(d.id)) state.recipeStore.deleted.push(d.id);
        } else {
          state.recipeStore.custom = state.recipeStore.custom.filter((x) => x.id !== d.id);
        }
        const res = await pushRecipesToCloud();
        if (!res.ok) return;
        state.recipeEdit = false;
        state.recipeDraft = null;
        state.recipeIsNew = false;
        state.openPicker = null;
        const next = allRecipes()[0];
        if (desktop.matches && next) selectRecipe(next.id);
        else { state.sel = null; closeSheet(); renderSheet(); }
        renderMenu();
        renderBeans();
        toast("已删除并同步");
        return;
      }

      if (!state.recipeEdit || !state.recipeDraft) return;
      const steps = ensureDraftSteps();

      if (e.target.closest("[data-sadd]")) {
        steps.push({ title: "", items: [{ r: "milk", name: "", amt: "" }], note: "" });
        return renderSheet();
      }
      const sdel = e.target.closest("[data-sdel]");
      if (sdel) {
        steps.splice(Number(sdel.dataset.sdel), 1);
        return renderSheet();
      }
      const smove = e.target.closest("[data-smove]");
      if (smove) {
        const si = Number(smove.dataset.si);
        const ni = si + Number(smove.dataset.smove);
        if (ni >= 0 && ni < steps.length) {
          [steps[si], steps[ni]] = [steps[ni], steps[si]];
          renderSheet();
        }
        return;
      }
      const iadd = e.target.closest("[data-iadd]");
      if (iadd) {
        const si = Number(iadd.dataset.iadd);
        if (!Array.isArray(steps[si].items)) steps[si].items = [];
        steps[si].items.push({ r: "syrup", name: "", amt: "" });
        return renderSheet();
      }
      const idel = e.target.closest("[data-idel]");
      if (idel) {
        const si = Number(idel.dataset.si);
        const ii = Number(idel.dataset.idel);
        if (steps[si] && Array.isArray(steps[si].items)) {
          steps[si].items.splice(ii, 1);
          renderSheet();
        }
      }
    });

    $("#sheetInner").addEventListener("input", (e) => {
      if (!state.recipeEdit || !state.recipeDraft) return;
      const d = state.recipeDraft;
      const rf = e.target.closest("[data-rf]");
      if (rf) { d[rf.dataset.rf] = rf.value; return; }

      const steps = ensureDraftSteps();
      const stInp = e.target.closest("[data-st]");
      if (stInp) {
        const si = Number(stInp.dataset.si);
        if (steps[si]) steps[si][stInp.dataset.st] = stInp.value;
        return;
      }

      const itInp = e.target.closest("[data-it]");
      if (itInp) {
        const si = Number(itInp.dataset.si);
        const ii = Number(itInp.dataset.ii);
        const item = steps[si] && steps[si].items && steps[si].items[ii];
        if (!item) return;
        const field = itInp.dataset.it;
        item[field] = itInp.value;
        if (field === "amt") delete item.calc;
      }
    });

    $("#sheetInner").addEventListener("change", (e) => {
      if (!state.recipeEdit || !state.recipeDraft) return;
      const d = state.recipeDraft;

      const rf = e.target.closest("select[data-rf]");
      if (rf) { d[rf.dataset.rf] = rf.value; return; }

      const tchk = e.target.closest("[data-tchk]");
      if (tchk) {
        const cur = new Set(d.temps || []);
        if (tchk.checked) cur.add(tchk.dataset.tchk);
        else cur.delete(tchk.dataset.tchk);
        const ordered = TEMP_ALL.map((p) => p.k).filter((k) => cur.has(k));
        d.temps = ordered.length ? ordered : null;
        state.temp = d.temps ? (d.temps.includes(state.temp) ? state.temp : (d.temps.includes("normal") ? "normal" : d.temps[0])) : null;
        ensureDraftSteps();
        return renderSheet();
      }

      const schk = e.target.closest("[data-schk]");
      if (schk) {
        const cur = new Set((d.sweets || []).map((s) => s.k));
        if (schk.checked) cur.add(schk.dataset.schk);
        else cur.delete(schk.dataset.schk);
        const ordered = SWEET_ALL.filter((p) => cur.has(p.k)).map((p) => ({ k: p.k, l: p.l }));
        d.sweets = ordered.length ? ordered : null;
        d.defaultSweet = d.sweets ? (d.sweets.some((s) => s.k === "half") ? "half" : d.sweets[0].k) : undefined;
        state.sweet = d.sweets ? (d.sweets.some((x) => x.k === state.sweet) ? state.sweet : d.defaultSweet) : null;
        ensureDraftSteps();
        return renderSheet();
      }

      const itSel = e.target.closest("select[data-it='r']");
      if (itSel) {
        const steps = ensureDraftSteps();
        const si = Number(itSel.dataset.si);
        const ii = Number(itSel.dataset.ii);
        const item = steps[si] && steps[si].items && steps[si].items[ii];
        if (item) {
          item.r = itSel.value;
          delete item.ico;
          item.bean = item.r === "espresso" && !!d.bean;
        }
      }
    });

    window.addEventListener("popstate", () => closeSheet(true));
    desktop.addEventListener("change", () => {
      $("#sheet").classList.remove("is-open");
      document.documentElement.style.overflow = "";
      document.body.style.overflow = "";
      if (history.state && history.state.sheet) history.replaceState(null, "");
      if (state.unlocked && desktop.matches && !state.sel) {
        const first = allRecipes()[0];
        if (first) selectRecipe(first.id);
      }
    });

    // 豆单
    $("#beanEditBtn").addEventListener("click", async () => {
      if (!state.beanEdit) {
        state.beanEdit = true;
        renderBeans();
        return;
      }
      const ok = await pushBeansToCloud(false);
      if (!ok) return;
      state.beanEdit = false;
      renderBeans();
    });

    $("#beanList").addEventListener("input", (e) => {
      const inp = e.target.closest("[data-f]");
      const card = e.target.closest("[data-bid]");
      if (!inp || !card) return;
      const b = getBean(card.dataset.bid);
      if (!b) return;
      b[inp.dataset.f] = inp.value.trim();
      if (state.sel) renderSheet();
    });

    $("#beanList").addEventListener("click", (e) => {
      const card = e.target.closest("[data-bid]");
      if (!card) return;
      const b = getBean(card.dataset.bid);
      if (!b) return;
      const sh = e.target.closest("[data-shot]");
      if (sh) {
        b.shots = sh.dataset.shot;
        $$("[data-shot]", card).forEach((x) => x.classList.toggle("is-active", x === sh));
        if (state.sel) renderSheet();
        return;
      }
      if (e.target.closest("[data-del]") && confirm(`删除「${b.name || "这支豆子"}」？`)) {
        state.beans = state.beans.filter((x) => x !== b);
        renderBeans();
      }
    });

    $("#beanAddBtn").addEventListener("click", () => {
      state.beans.push({ id: `b${Date.now()}`, name: "", dose: "", grind: "", shots: "完整", note: "" });
      renderBeans();
      const inputs = $$("#beanList .e-name");
      if (inputs.length) inputs[inputs.length - 1].focus();
    });

    $("#beanResetBtn").addEventListener("click", async () => {
      if (!confirm("恢复为系统默认豆单并同步到全店？")) return;
      const ok = await pushBeansToCloud(true);
      if (!ok) return;
      state.beanEdit = false;
      renderBeans();
      if (state.sel) renderSheet();
    });

    // 清单
    $("#checkGroups").addEventListener("click", (e) => {
      const row = e.target.closest("[data-n]");
      if (!row) return;
      const n = row.dataset.n;
      state.checked[n] = !state.checked[n];
      localStorage.setItem(KEY_CHECK + today(), JSON.stringify(state.checked));
      renderCheck();
    });

    $("#checkResetBtn").addEventListener("click", () => {
      if (!confirm("清空今天的勾选？")) return;
      state.checked = {};
      localStorage.setItem(KEY_CHECK + today(), "{}");
      renderCheck();
    });
  }

  function init() {
    loadCheck();
    bind();
    const savedPin = (localStorage.getItem(KEY_PIN) || "").trim();
    if (!savedPin) {
      showLockScreen("");
      return;
    }
    // 先用本机缓存秒开，同时在后台严格校对口令（若改过口令会立刻踢回锁屏）
    try {
      const cached = JSON.parse(localStorage.getItem(KEY_CACHE) || "null");
      if (cached && Array.isArray(cached.defaultRecipes)) {
        state.pin = savedPin;
        state.unlocked = true;
        applyBootstrap(cached);
        $("#lockScreen").hidden = true;
        $("#appShell").hidden = false;
        renderAll();
      }
    } catch (_) {}
    fetchBootstrap(savedPin, true);
  }

  init();
})();
