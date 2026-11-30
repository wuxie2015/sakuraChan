import { defaultLiquid } from "./cloth.js";

const translations = {
  全身: "Full body",
  上半身: "Upper body",
  面部特写: "Face",
  布料特写: "Fabric detail",
  实验室: "LAB",
  收起: "Hide",
  展开: "Show",
  布料: "Fabric",
  泼水: "Water",
  "高清 2×": "HD 2×",
  "超清 3×": "Ultra 3×",
  黑: "Black",
  烟灰: "Gray",
  肤: "Nude",
  白: "White",
  "厚度 / 不透明度": "Thickness / opacity",
  弹性回复: "Elastic recovery",
  "韧性（断裂伸长）": "Toughness (break strain)",
  抽丝倾向: "Unraveling",
  预张力: "Pretension",
  贴合度: "Adhesion",
  拉扯褶皱: "Pull wrinkles",
  待机动作: "Idle motion",
  撕裂音效: "Tear audio",
  重置布料: "Reset fabric",
  清除水分: "Clear water",
  开启: "On",
  关闭: "Off",
  轻微: "Subtle",
  自然: "Natural",
  明显: "Lively",
  液体颜色: "Liquid color",
  液体透明度: "Transparency",
  单次水量: "Water per splash",
  落点范围: "Splash radius",
  液体黏度: "Viscosity",
  表面张力: "Surface tension",
  浸透速度: "Absorption",
  干燥速度: "Drying speed",
  "轻点袜面，水分会摊开、流动并浸透": "Tap fabric to splash, flow and soak",
  "按住袜面向外拉扯 · 用力拉动可撕裂":
    "Drag fabric outward to stretch and tear",
  "空白处旋转 · 滚轮缩放": "Drag background to orbit · Scroll to zoom",
  "轻点袜面泼水 · 拖动可以连续泼水":
    "Tap fabric to splash · Drag for more water",
  实时模拟: "Live simulation",
};

export function createUI(state, actions) {
  let english = false,
    mode = "fabric",
    toastTimer;
  const t = (text) => (english ? (translations[text] ?? text) : text);
  const $ = (selector) => document.querySelector(selector);
  const translate = () =>
    document.querySelectorAll("[data-i18n]").forEach((el) => {
      el.textContent = t(el.dataset.i18n);
    });
  const rangeUpdates = [];
  function range(parent, key, label, min, max, step, getter, setter, format) {
    const row = document.createElement("div");
    row.className = "control";
    row.innerHTML = `<div class="control-heading"><label for="${key}" data-i18n="${label}">${label}</label><output for="${key}"></output></div><input class="range" type="range" id="${key}" min="${min}" max="${max}" step="${step}" aria-label="${label}" />`;
    const input = row.querySelector("input"),
      output = row.querySelector("output");
    const update = () => {
      const value = getter();
      input.value = value;
      output.textContent = format(value);
      input.style.setProperty(
        "--fill",
        `${((value - min) / (max - min)) * 100}%`,
      );
      input.setAttribute("aria-valuetext", format(value));
    };
    input.addEventListener("input", () => {
      setter(Number(input.value));
      update();
      actions.change?.();
    });
    rangeUpdates.push(update);
    update();
    $(parent).append(row);
    return row;
  }
  const f = state.fabric,
    w = state.liquid;
  range(
    "#fabric-controls",
    "fabric-denier",
    "厚度 / 不透明度",
    25,
    100,
    1,
    () => f.denier * 100,
    (v) => (f.denier = v / 100),
    (v) => `${Math.round(v)}%`,
  );
  range(
    "#fabric-controls",
    "fabric-stiffness",
    "弹性回复",
    0,
    2,
    0.02,
    () => f.stiffness * 2,
    (v) => (f.stiffness = v / 2),
    (v) => v.toFixed(2),
  );
  range(
    "#fabric-controls",
    "fabric-toughness",
    "韧性（断裂伸长）",
    2.5,
    8,
    0.1,
    () => f.toughness,
    (v) => (f.toughness = v),
    (v) => `×${v.toFixed(2)}`,
  );
  range(
    "#fabric-controls",
    "fabric-unravel",
    "抽丝倾向",
    0,
    200,
    1,
    () => f.runTendency * 100,
    (v) => (f.runTendency = v / 100),
    (v) => `${Math.round(v)}%`,
  );
  range(
    "#fabric-controls",
    "fabric-tension",
    "预张力",
    -20,
    20,
    1,
    () => (1 - f.tension) * 100,
    (v) => (f.tension = 1 - v / 100),
    (v) => `${Math.round(v)}%`,
  );
  range(
    "#fabric-controls",
    "fabric-adhesion",
    "贴合度",
    0,
    200,
    1,
    () => (f.adhesion / 0.12) * 100,
    (v) => (f.adhesion = (v / 100) * 0.12),
    (v) => `${Math.round(v)}%`,
  );
  const toggle = document.createElement("div");
  toggle.className = "toggle-row";
  toggle.innerHTML =
    '<span data-i18n="拉扯褶皱">拉扯褶皱</span><div class="toggle-right"><span id="wrinkles-label" data-i18n="开启">开启</span><button class="switch" role="switch" aria-checked="true" aria-label="拉扯褶皱"></button></div>';
  toggle.querySelector("button").onclick = (event) => {
    f.wrinkles = !f.wrinkles;
    event.currentTarget.setAttribute("aria-checked", String(f.wrinkles));
    $("#wrinkles-label").dataset.i18n = f.wrinkles ? "开启" : "关闭";
    translate();
    actions.change?.();
  };
  $("#fabric-controls").append(toggle);
  range(
    "#water-sliders",
    "liquid-transparency",
    "液体透明度",
    0,
    100,
    1,
    () => w.transparency * 100,
    (v) => (w.transparency = v / 100),
    (v) => `${Math.round(v)}%`,
  );
  range(
    "#water-sliders",
    "liquid-flow",
    "单次水量",
    0.2,
    8,
    0.1,
    () => w.flow,
    (v) => (w.flow = v),
    (v) => `${v.toFixed(1)} ml`,
  );
  range(
    "#water-sliders",
    "liquid-spread",
    "落点范围",
    0.008,
    0.05,
    0.001,
    () => w.spread,
    (v) => (w.spread = v),
    (v) => `${(v * 100).toFixed(1)} cm`,
  );
  range(
    "#water-sliders",
    "liquid-viscosity",
    "液体黏度",
    0.5,
    12,
    0.1,
    () => w.viscosity,
    (v) => (w.viscosity = v),
    (v) => `×${v.toFixed(1)}`,
  );
  range(
    "#water-sliders",
    "liquid-tension",
    "表面张力",
    0.2,
    2,
    0.05,
    () => w.surfaceTension,
    (v) => (w.surfaceTension = v),
    (v) => `${Math.round(v * 100)}%`,
  );
  range(
    "#water-sliders",
    "liquid-absorption",
    "浸透速度",
    0,
    5,
    0.1,
    () => w.absorption,
    (v) => (w.absorption = v),
    (v) => `×${v.toFixed(1)}`,
  );
  range(
    "#water-sliders",
    "liquid-evaporation",
    "干燥速度",
    0,
    5,
    0.1,
    () => w.evaporation,
    (v) => (w.evaporation = v),
    (v) => `×${v.toFixed(1)}`,
  );
  $("#water-color").oninput = (event) => {
    w.color = event.target.value;
    actions.change?.();
  };
  const idleRow = range(
    "#shared-controls",
    "idle-level",
    "待机动作",
    0,
    3,
    1,
    () => state.idle,
    (v) => (state.idle = v),
    (v) => t(["关闭", "轻微", "自然", "明显"][v]),
  );
  const stops = document.createElement("div");
  stops.className = "idle-stops";
  stops.innerHTML = ["关闭", "轻微", "自然", "明显"]
    .map(
      (s, i) =>
        `<span data-level="${i}" data-i18n="${s}" class="${i === 1 ? "selected" : ""}">${s}</span>`,
    )
    .join("");
  idleRow.append(stops);
  $("#idle-level").addEventListener("input", () =>
    stops
      .querySelectorAll("span")
      .forEach((s, i) => s.classList.toggle("selected", i === state.idle)),
  );
  const audioRow = range(
    "#shared-controls",
    "audio-volume",
    "撕裂音效",
    0,
    100,
    1,
    () => state.volume * 100,
    (v) => (state.volume = v / 100),
    (v) => `${Math.round(v)}%`,
  );
  function setMode(next) {
    mode = next;
    state.mode = next;
    actions.mode?.(next);
    for (const m of ["fabric", "water"]) {
      $(`#mode-${m}`).classList.toggle("active", m === next);
      $(`#mode-${m}`).setAttribute("aria-selected", String(m === next));
      $(`#${m}-controls`).hidden = m !== next;
    }
    audioRow.hidden = mode === "water";
    $("#reset").dataset.i18n = mode === "fabric" ? "重置布料" : "清除水分";
    $("#hint-text").dataset.i18n =
      mode === "fabric"
        ? "按住袜面向外拉扯 · 用力拉动可撕裂"
        : "轻点袜面泼水 · 拖动可以连续泼水";
    translate();
  }
  $("#mode-fabric").onclick = () => setMode("fabric");
  $("#mode-water").onclick = () => setMode("water");
  $("#hint-text").dataset.i18n = "按住袜面向外拉扯 · 用力拉动可撕裂";
  $("#nav-hint").dataset.i18n = "空白处旋转 · 滚轮缩放";
  $("#reset").onclick = () => {
    actions.reset(mode);
    showToast(
      mode === "fabric"
        ? english
          ? "Fabric restored"
          : "布料已重置"
        : english
          ? "Water cleared"
          : "水分已清除",
    );
  };
  $("#language").onclick = () => {
    english = !english;
    document.documentElement.lang = english ? "en" : "zh-CN";
    $("#language").textContent = english ? "中" : "EN";
    $("#language").setAttribute(
      "aria-label",
      english ? "切换中文" : "Switch to English",
    );
    translate();
    rangeUpdates.forEach((update) => update());
  };
  $("#collapse").onclick = () => {
    const collapsed = $(".panel").classList.toggle("collapsed");
    $("#collapse").setAttribute("aria-expanded", String(!collapsed));
    $("#collapse span").dataset.i18n = collapsed ? "展开" : "收起";
    translate();
    actions.resize?.();
  };
  document.querySelectorAll("[data-color]").forEach(
    (button) =>
      (button.onclick = () => {
        document
          .querySelectorAll("[data-color]")
          .forEach((b) => b.classList.toggle("active", b === button));
        state.color = button.dataset.color;
        actions.change?.();
      }),
  );
  document.querySelectorAll("[data-quality]").forEach(
    (button) =>
      (button.onclick = () => {
        document
          .querySelectorAll("[data-quality]")
          .forEach((b) => b.classList.toggle("active", b === button));
        state.quality = Number(button.dataset.quality);
        actions.quality?.();
      }),
  );
  document.querySelectorAll("[data-view]").forEach(
    (button) =>
      (button.onclick = () => {
        document
          .querySelectorAll("[data-view]")
          .forEach((b) => b.classList.toggle("active", b === button));
        actions.view?.(button.dataset.view);
      }),
  );
  $(".brand").onclick = (event) => {
    event.preventDefault();
    actions.home?.();
  };
  if (matchMedia("(max-width:700px)").matches) {
    $(".panel").classList.add("collapsed");
    $("#collapse").setAttribute("aria-expanded", "false");
    $("#collapse span").dataset.i18n = "展开";
    translate();
  }
  function showToast(message) {
    clearTimeout(toastTimer);
    $("#toast").textContent = message;
    $("#toast").classList.add("visible");
    toastTimer = setTimeout(
      () => $("#toast").classList.remove("visible"),
      2200,
    );
  }
  return {
    toast: showToast,
    status(fps, broken) {
      $("#fps").textContent = `${Math.round(fps)} FPS`;
      $("#simulation-status").textContent = broken
        ? english
          ? `${broken} yarn breaks`
          : `${broken} 处纤维断裂`
        : t("实时模拟");
    },
    translate,
  };
}
