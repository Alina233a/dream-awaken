import { getContext, extension_settings } from "../../../extensions.js";
import { saveSettingsDebounced, getRequestHeaders } from "../../../../script.js";

const extensionName = "dream-awaken";

// 自动获取当前插件自己的真实文件夹路径（兼容全局安装与 default-user 安装）
const CURRENT_EXT_DIR_URL = new URL(".", import.meta.url);
const EXT_FOLDER_NAME = CURRENT_EXT_DIR_URL.pathname.replace(/\/+$/, "").split("/").pop() || extensionName;

const DEFAULT_HERO_BGS = {
    day:    "https://images.unsplash.com/photo-1513694203232-719a280e022f?auto=format&fit=crop&w=1200&q=80",
    night:  "https://images.unsplash.com/photo-1518709268805-4e9042af9f23?auto=format&fit=crop&w=1200&q=80",
    glass:  "https://images.unsplash.com/photo-1507525428034-b723cf961d3e?auto=format&fit=crop&w=1200&q=80",
    tavern: "https://images.unsplash.com/photo-1519681393784-d120267933ba?auto=format&fit=crop&w=1200&q=80"
};

const THEME_META = {
    day:    { icon: "☼", label: "日间纸本", short: "☼ 日间" },
    night:  { icon: "☾", label: "夜间银盐", short: "☾ 夜间" },
    glass:  { icon: "◈", label: "液态玻璃", short: "◈ 液态玻璃" },
    tavern: { icon: "❖", label: "跟随酒馆", short: "❖ 跟随酒馆" }
};

// ================= 性能优化核心：视口懒加载 + 分帧挂载队列 + ResizeObserver 自动回收 =================
const activeResizeObservers = new Set();
let lazyIframeObserver = null;
let pendingFrameQueue = [];
let rafDrainId = null;

function cleanupObservers() {
    activeResizeObservers.forEach((ro) => {
        try {
            ro.disconnect();
        } catch (e) {}
    });
    activeResizeObservers.clear();

    if (lazyIframeObserver) {
        try {
            lazyIframeObserver.disconnect();
        } catch (e) {}
    }
    if (rafDrainId) {
        cancelAnimationFrame(rafDrainId);
        rafDrainId = null;
    }
    pendingFrameQueue = [];
}

function enqueueIframeMount(taskFn) {
    pendingFrameQueue.push(taskFn);
    if (!rafDrainId) {
        const drain = () => {
            // 每一渲染帧最多挂载 2 个沙盒 iframe，彻底避免点击瞬间主线程卡顿
            let count = 0;
            while (pendingFrameQueue.length > 0 && count < 2) {
                const fn = pendingFrameQueue.shift();
                try {
                    fn();
                } catch (e) {}
                count++;
            }
            if (pendingFrameQueue.length > 0) {
                rafDrainId = requestAnimationFrame(drain);
            } else {
                rafDrainId = null;
            }
        };
        rafDrainId = requestAnimationFrame(drain);
    }
}

function ensureLazyObserver() {
    if (lazyIframeObserver) return lazyIframeObserver;
    const scrollRoot = document.querySelector("#ins-theater-overlay .rv-scroll") || null;
    lazyIframeObserver = new IntersectionObserver(
        (entries) => {
            entries.forEach((entry) => {
                if (!entry.isIntersecting) return;
                const iframe = entry.target;
                lazyIframeObserver.unobserve(iframe);
                if (iframe.dataset.mounted === "1") return;
                iframe.dataset.mounted = "1";
                if (typeof iframe._daMountFn === "function") {
                    enqueueIframeMount(iframe._daMountFn);
                }
            });
        },
        {
            root: scrollRoot,
            rootMargin: "240px 0px"
        }
    );
    return lazyIframeObserver;
}

function scheduleLazyIframe(iframe, mountFn) {
    if (!iframe) return;
    if (iframe.dataset.mounted === "1") return;
    iframe._daMountFn = mountFn;
    if ("IntersectionObserver" in window) {
        ensureLazyObserver().observe(iframe);
    } else {
        iframe.dataset.mounted = "1";
        enqueueIframeMount(mountFn);
    }
}

// ================= 当前角色与当前聊天窗口作用域识别 =================
function getActiveScope() {
    const ctx = (typeof getContext === "function" ? getContext() : null) || {};
    let charKey = "";
    let charName = "";

    if (ctx.groupId) {
        charKey = `group_${ctx.groupId}`;
        const grp = Array.isArray(ctx.groups)
            ? ctx.groups.find((g) => String(g.id) === String(ctx.groupId))
            : null;
        charName = (grp && grp.name) || "群聊档案";
    } else if (
        ctx.characterId !== undefined &&
        ctx.characterId !== null &&
        ctx.characters &&
        ctx.characters[ctx.characterId]
    ) {
        const ch = ctx.characters[ctx.characterId];
        // avatar 文件名是 SillyTavern 中最稳定的单角色唯一标识
        charKey = ch.avatar ? `char_${ch.avatar}` : `char_${ch.name || ctx.characterId}`;
        charName = ch.name || ctx.name2 || "当前角色";
    } else if (ctx.name2) {
        charKey = `char_${ctx.name2}`;
        charName = ctx.name2;
    }

    const rawChatId =
        ctx.chatId || (ctx.chat_metadata && ctx.chat_metadata.file_name) || "";
    const chatKey = rawChatId
        ? String(rawChatId).replace(/\.(jsonl|json)$/i, "")
        : "";

    return {
        hasChar: Boolean(charKey),
        charKey,
        charName: charName || "未选择角色",
        chatKey: chatKey || (charKey ? `${charKey}__default` : "")
    };
}

function formatBranchShortName(chatKey, charName = "") {
    if (!chatKey) return "默认对话";
    let label = String(chatKey).replace(/\.(jsonl|json)$/i, "");
    if (charName && label.startsWith(charName + " - ")) {
        label = label.slice((charName + " - ").length);
    }
    label = label.replace(/@\d+h\s*\d+m\s*\d+s.*$/i, "").trim();
    return label.length > 22 ? label.slice(0, 20) + "…" : label || chatKey;
}

function formatCodeDate(ts) {
    const d = ts ? new Date(ts) : new Date();
    return `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, "0")}.${String(d.getDate()).padStart(2, "0")}`;
}

function indexToSubLetter(subIdx) {
    const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
    return subIdx < 26 ? letters[subIdx] : String(subIdx + 1);
}

// 生成标题上方的精准楼层分镜微标（例如 FRAME #95 或同楼多卡 FRAME #95-A / #95-B）
function buildFrameBadgeInfo(item, activeScope) {
    const hasFloor = typeof item.mesId === "number" && item.mesId >= 0;
    if (!hasFloor) {
        return {
            label: "FRAME · MANUAL",
            canJump: false,
            otherBranch: false,
            branchName: ""
        };
    }
    const subTotal = item.subTotal || 1;
    const subIdx = item.subIndex || 0;
    const suffix = subTotal > 1 ? `-${indexToSubLetter(subIdx)}` : "";
    const sameChat =
        !item.chatKey ||
        !activeScope.chatKey ||
        item.chatKey === activeScope.chatKey;

    return {
        label: `FRAME #${item.mesId}${suffix}`,
        canJump: true,
        otherBranch: !sameChat,
        branchName: formatBranchShortName(
            item.chatKey,
            item.charName || activeScope.charName
        )
    };
}

// 点击卡面 FRAME #楼层 ↗ 平滑滚回酒馆对应消息楼层并高亮
function jumpToChatFloor(item) {
    const scope = getActiveScope();
    if (typeof item.mesId !== "number" || item.mesId < 0) return;

    if (item.chatKey && scope.chatKey && item.chatKey !== scope.chatKey) {
        const bName = formatBranchShortName(
            item.chatKey,
            item.charName || scope.charName
        );
        $("#rv-dock-msg").text(
            `该底片位于平行存档「${bName}」第 #${item.mesId} 楼，切换至该聊天后即可直达`
        );
        if (window.toastr) {
            toastr.info(
                `该底片属于聊天存档「${bName}」第 #${item.mesId} 楼，请先切回该存档`
            );
        }
        return;
    }

    const targetMes = document.querySelector(
        `#chat .mes[mesid="${item.mesId}"]`
    );
    if (!targetMes) {
        $("#rv-dock-msg").text(
            `第 #${item.mesId} 楼暂未加载到当前屏幕（可能被折叠在历史顶部）`
        );
        if (window.toastr) {
            toastr.warning(
                `未在当前屏幕找到第 #${item.mesId} 楼，请向上加载更多聊天记录后再试`
            );
        }
        return;
    }

    $("#rv-theme-wrap").removeClass("open");
    $("#rv-viewer-mask").removeClass("open");
    $("#ins-theater-overlay").removeClass("active");
    cleanupObservers();

    requestAnimationFrame(() => {
        targetMes.scrollIntoView({ behavior: "smooth", block: "center" });
        targetMes.classList.remove("da-floor-flash");
        void targetMes.offsetWidth;
        targetMes.classList.add("da-floor-flash");
        setTimeout(() => targetMes.classList.remove("da-floor-flash"), 2400);
    });
}

function compressImageFile(file, maxWidth = 1200, quality = 0.82) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = reject;
        reader.onload = (ev) => {
            const img = new Image();
            img.onerror = reject;
            img.onload = () => {
                let w = img.width;
                let h = img.height;
                if (w > maxWidth) {
                    h = Math.round((h * maxWidth) / w);
                    w = maxWidth;
                }
                const canvas = document.createElement("canvas");
                canvas.width = w;
                canvas.height = h;
                const ctx = canvas.getContext("2d");
                ctx.drawImage(img, 0, 0, w, h);
                resolve(canvas.toDataURL("image/jpeg", quality));
            };
            img.src = ev.target.result;
        };
        reader.readAsDataURL(file);
    });
}

let resizeRaf = null;
function syncDeviceAndViewport() {
    if (resizeRaf) cancelAnimationFrame(resizeRaf);
    resizeRaf = requestAnimationFrame(() => {
        const overlay = document.getElementById("ins-theater-overlay");
        if (!overlay) return;

        const uaMobile =
            /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(
                navigator.userAgent
            );
        const coarse =
            window.matchMedia && window.matchMedia("(pointer: coarse)").matches;
        const isMobile =
            window.innerWidth <= 768 ||
            ((uaMobile || coarse) && window.innerWidth <= 900);

        overlay.setAttribute("data-device", isMobile ? "mobile" : "desktop");

        const vv = window.visualViewport;
        overlay.style.setProperty(
            "--da-vv-height",
            `${Math.round(vv ? vv.height : window.innerHeight)}px`
        );
        overlay.style.setProperty(
            "--da-vv-top",
            `${Math.round(vv ? vv.offsetTop : 0)}px`
        );
    });
}

function loadSettings() {
    if (!extension_settings[extensionName]) {
        extension_settings[extensionName] = {
            theme: "night",
            viewLayout: "list",
            heroBgs: { ...DEFAULT_HERO_BGS },
            sortOrder: "newest",
            autoCapture: true,
            watchTags: [],
            detailKeywords: [],
            capturedHashes: [],
            items: []
        };
    }
    const s = extension_settings[extensionName];
    if (s.theme === "noir") s.theme = "night";
    if (s.theme === "mist") s.theme = "day";
    if (!THEME_META[s.theme]) s.theme = "night";
    if (s.viewLayout !== "grid" && s.viewLayout !== "list") {
        s.viewLayout = "list";
    }
    if (!s.heroBgs) {
        s.heroBgs = { ...DEFAULT_HERO_BGS };
        if (s.heroBg) s.heroBgs.night = s.heroBg;
    }
    if (typeof s.autoCapture !== "boolean") s.autoCapture = true;
    if (!Array.isArray(s.watchTags)) s.watchTags = [];
    if (!Array.isArray(s.detailKeywords)) s.detailKeywords = [];
    if (!Array.isArray(s.capturedHashes)) s.capturedHashes = [];
    if (!Array.isArray(s.items)) s.items = [];
    // 移除早期内置的全局 demo 假卡，防止串入各个角色窗口
    s.items = s.items.filter((it) => it && it.id !== "rv-demo-1");
    return s;
}

function getHeroForTheme(settings, themeKey) {
    return (
        (settings.heroBgs && settings.heroBgs[themeKey]) ||
        DEFAULT_HERO_BGS[themeKey] ||
        DEFAULT_HERO_BGS.day
    );
}

function applyTheme(themeKey) {
    const settings = loadSettings();
    const validKey = THEME_META[themeKey] ? themeKey : "day";
    settings.theme = validKey;

    $("#ins-theater-overlay").attr("data-theme", validKey);
    $("#rv-theme-txt").text(THEME_META[validKey].short);
    $("#rv-hero-img").attr("src", getHeroForTheme(settings, validKey));

    $(".rv-theme-option").removeClass("selected");
    $(`.rv-theme-option[data-t="${validKey}"]`).addClass("selected");
}

function mountSandboxHtml(iframe, rawHtml) {
    if (!iframe) return;
    const wrappedDoc = `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<style>
    *, *::before, *::after { box-sizing: border-box; }
    html, body {
        margin: 0;
        padding: 2px 0;
        width: 100%;
        background: transparent;
        overflow-x: auto;
        overflow-y: hidden;
        font-family: 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif;
        line-height: 1.6;
        word-break: break-word;
    }
    img, video, table { max-width: 100% !important; }
    summary::-webkit-details-marker { display: none; }
</style>
</head>
<body>${rawHtml || ""}</body>
</html>`;

    iframe.onload = () => {
        try {
            const doc =
                iframe.contentDocument || iframe.contentWindow.document;
            if (!doc || !doc.body) return;
            let lastH = 0;
            const sync = () => {
                if (!iframe.isConnected) return;
                const h = Math.max(
                    doc.documentElement.scrollHeight,
                    doc.body.scrollHeight
                );
                if (h > 0 && Math.abs(h - lastH) > 2) {
                    lastH = h;
                    iframe.style.height = `${h + 6}px`;
                }
            };
            sync();
            setTimeout(sync, 120);
            doc.addEventListener(
                "toggle",
                () => {
                    lastH = 0;
                    iframe.style.height = "auto";
                    sync();
                    setTimeout(sync, 60);
                },
                true
            );
            doc.addEventListener("click", () => setTimeout(sync, 80));
            if (window.ResizeObserver) {
                const ro = new ResizeObserver(() =>
                    requestAnimationFrame(sync)
                );
                ro.observe(doc.body);
                activeResizeObservers.add(ro);
            }
        } catch (e) {}
    };
    iframe.srcdoc = wrappedDoc;
}

function mountSquareSandboxHtml(iframe, rawHtml, onZoomClick) {
    if (!iframe) return;
    const wrappedDoc = `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<style>
    *, *::before, *::after { box-sizing: border-box; }
    html, body {
        margin: 0; padding: 0; width: 100%; height: 100%;
        background: transparent; overflow-x: hidden; overflow-y: auto;
        font-family: 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif;
        line-height: 1.6; word-break: break-word; cursor: zoom-in;
    }
    ::-webkit-scrollbar { width: 3px; }
    ::-webkit-scrollbar-thumb { background: rgba(140,130,120,0.28); border-radius: 99px; }
    #sq-scale-root { padding: 4px 6px; margin: 0 auto; }
    img, video, table { max-width: 100% !important; }
    summary::-webkit-details-marker { display: none; }
</style>
</head>
<body><div id="sq-scale-root">${rawHtml || ""}</div></body>
</html>`;

    iframe.onload = () => {
        try {
            const doc =
                iframe.contentDocument || iframe.contentWindow.document;
            if (!doc) return;
            const fitScale = () => {
                if (!iframe.isConnected) return;
                const boxW = iframe.clientWidth || 220;
                const targetW = 332;
                const wrap = doc.getElementById("sq-scale-root");
                if (!wrap) return;
                if (boxW < targetW) {
                    const sc = Math.max(0.56, boxW / targetW);
                    wrap.style.width = `${targetW}px`;
                    wrap.style.transform = `scale(${sc})`;
                    wrap.style.transformOrigin = "top left";
                } else {
                    wrap.style.width = "100%";
                    wrap.style.transform = "none";
                }
            };
            fitScale();
            setTimeout(fitScale, 100);
            if (window.ResizeObserver) {
                const ro = new ResizeObserver(() =>
                    requestAnimationFrame(fitScale)
                );
                ro.observe(iframe);
                activeResizeObservers.add(ro);
            }

            if (typeof onZoomClick === "function") {
                doc.addEventListener("click", (ev) => {
                    if (
                        ev.target.closest(
                            "summary, details, a, button, input"
                        )
                    ) {
                        return;
                    }
                    onZoomClick();
                });
            }
        } catch (e) {}
    };
    iframe.srcdoc = wrappedDoc;
}

// ================= 视图状态：当前窗口专属隔离 vs 单角色跨窗口记忆馆 =================
let scopeMode = "chat";          // "chat" = 仅当前聊天窗口 | "character" = 当前角色全窗口记忆馆
let activeBranchFilter = "ALL";  // 角色记忆馆下的平行存档分支筛选
let activeFilter = "ALL";        // 用户自定义标签筛选
let onlyPinned = false;          // ☆ 仅星标筛选
let editingId = null;
let searchDebounceTimer = null;

function getScopedItems(settings, activeScope) {
    const all = settings.items || [];
    if (!activeScope.hasChar) {
        return all.filter((it) => !it.charKey);
    }
    if (scopeMode === "character") {
        // 单角色全窗口记忆馆：汇总当前角色名下所有平行聊天存档分支的全部底片
        return all.filter((it) => it.charKey === activeScope.charKey);
    }
    // 默认窗口模式：严格只显示当前打开的这一个聊天窗口里的底片
    return all.filter(
        (it) =>
            it.charKey === activeScope.charKey &&
            it.chatKey === activeScope.chatKey
    );
}

function openDarkroomViewer(item, badgeInfo) {
    $("#rv-vw-title").text(item.title || "无题底片");
    const cleanTag = (item.tag || "").trim();
    const tagPart = cleanTag ? ` // #${cleanTag}` : "";
    const branchPart =
        scopeMode === "character" && item.chatKey
            ? ` · ${formatBranchShortName(item.chatKey, item.charName)}`
            : "";
    $("#rv-vw-meta").text(
        `${badgeInfo.label}${tagPart}${branchPart} · ${formatCodeDate(item.createdAt)}`
    );

    const jumpBtn = $("#rv-vw-jump");
    if (badgeInfo.canJump) {
        jumpBtn
            .show()
            .text(
                badgeInfo.otherBranch
                    ? `↗ ${badgeInfo.label}`
                    : `↗ 跳至 #${item.mesId} 楼`
            );
        jumpBtn
            .off("click")
            .on("click", () => jumpToChatFloor(item));
    } else {
        jumpBtn.hide();
    }

    mountSandboxHtml(document.getElementById("rv-vw-frame"), item.html);
    $("#rv-viewer-mask").addClass("open");
}

function renderBranchBar(charItems, activeScope) {
    const bar = $("#rv-branch-scroll");
    if (scopeMode !== "character" || !activeScope.hasChar) {
        bar.hide().empty();
        return;
    }

    const branchMap = new Map();
    charItems.forEach((it) => {
        const key = it.chatKey || "__unassigned__";
        branchMap.set(key, (branchMap.get(key) || 0) + 1);
    });

    if (activeBranchFilter !== "ALL" && !branchMap.has(activeBranchFilter)) {
        activeBranchFilter = "ALL";
    }

    bar.empty().css("display", "flex");

    const allBtn = $(
        `<button type="button" class="rv-filter-chip rv-branch-chip ${activeBranchFilter === "ALL" ? "active" : ""}"></button>`
    );
    allBtn.text(
        `✦ 全部时间线 // ${String(charItems.length).padStart(2, "0")}`
    );
    allBtn.attr("data-branch", "ALL");
    bar.append(allBtn);

    Array.from(branchMap.entries()).forEach(([bKey, count]) => {
        const isCurrent = bKey === activeScope.chatKey;
        const shortName =
            bKey === "__unassigned__"
                ? "独立手写集"
                : formatBranchShortName(bKey, activeScope.charName);
        const btn = $(
            `<button type="button" class="rv-filter-chip rv-branch-chip ${activeBranchFilter === bKey ? "active" : ""}"></button>`
        );
        btn.text(`${isCurrent ? "● " : ""}${shortName} (${count})`);
        btn.attr("data-branch", bKey);
        bar.append(btn);
    });
}

function renderFilterChips(items) {
    const bar = $("#rv-tag-scroll");
    const userTags = Array.from(
        new Set(items.map((i) => (i.tag || "").trim()).filter(Boolean))
    );
    if (activeFilter !== "ALL" && !userTags.includes(activeFilter)) {
        activeFilter = "ALL";
    }
    bar.empty();

    if (userTags.length === 0) {
        bar.hide();
        return;
    }

    bar.css("display", "flex");
    const allChip = $(
        `<button type="button" class="rv-filter-chip ${activeFilter === "ALL" ? "active" : ""}" data-filter="ALL">ALL // ${String(items.length).padStart(2, "0")}</button>`
    );
    bar.append(allChip);

    userTags.forEach((t) => {
        const chip = $(
            `<button type="button" class="rv-filter-chip ${activeFilter === t ? "active" : ""}"></button>`
        );
        chip.attr("data-filter", t);
        chip.text(`# ${t}`);
        bar.append(chip);
    });
}

function updateHeaderMetrics(scopedItems, activeScope) {
    const totalStr = String(scopedItems.length).padStart(2, "0");
    const userTags = Array.from(
        new Set(scopedItems.map((i) => (i.tag || "").trim()).filter(Boolean))
    );
    const tagCountStr = String(userTags.length).padStart(2, "0");
    const pinCountStr = String(
        scopedItems.filter((i) => i.pinned).length
    ).padStart(2, "0");

    $("#rv-hero-total").text(`RECORDS // ${totalStr}`);
    $("#rv-dock-count").text(`${totalStr} FRAMES`);
    $("#rv-m-total").text(totalStr);
    $("#rv-m-tags").text(tagCountStr);
    $("#rv-m-pins").text(pinCountStr);

    if (!activeScope.hasChar) {
        $("#rv-hero-scope-badge").text("未打开角色窗口");
    } else if (scopeMode === "character") {
        $("#rv-hero-scope-badge").text(
            `✦ ${activeScope.charName} · 全角色记忆馆`
        );
    } else {
        $("#rv-hero-scope-badge").text(
            `● ${activeScope.charName} · 当前窗口`
        );
    }

    $("#rv-tile-scope").toggleClass("active", scopeMode === "character");
    $("#rv-scope-title").text(
        scopeMode === "character" ? "返回当前窗" : "角色记忆馆"
    );
    $("#rv-scope-sub").text(
        scopeMode === "character" ? "ALL BRANCHES ✦" : "CHARACTER VAULT"
    );

    $("#rv-only-pin-btn").toggleClass("active", onlyPinned);
    $("#rv-only-pin-btn").text(onlyPinned ? "★ 仅星标" : "☆ 仅星标");
}

function renderStream(keyword = "") {
    cleanupObservers();

    const settings = loadSettings();
    const activeScope = getActiveScope();
    const scopedAll = getScopedItems(settings, activeScope);

    // 检测旧版未绑定角色字段的历史底片，支持用户一键认领归入当前角色
    const legacyOrphans = activeScope.hasChar
        ? (settings.items || []).filter((it) => !it.charKey)
        : [];

    const listEl = $("#rv-card-stream");
    const q = keyword.trim().toLowerCase();
    const isGrid = settings.viewLayout === "grid";

    updateHeaderMetrics(scopedAll, activeScope);

    const anyExpanded = scopedAll.some((i) => i.expanded);
    $("#rv-fold-sub").text(anyExpanded ? "COLLAPSE ALL" : "EXPAND ALL");
    $("#rv-sort-sub").text(
        settings.sortOrder === "oldest" ? "OLDEST ↑" : "NEWEST ↓"
    );

    $("#rv-view-list").toggleClass("active", !isGrid);
    $("#rv-view-grid").toggleClass("active", isGrid);

    renderBranchBar(scopedAll, activeScope);

    const branchFiltered =
        scopeMode === "character" && activeBranchFilter !== "ALL"
            ? scopedAll.filter(
                  (it) => (it.chatKey || "__unassigned__") === activeBranchFilter
              )
            : scopedAll;

    renderFilterChips(branchFiltered);

    const sorted = [...branchFiltered].sort((a, b) => {
        if (Boolean(a.pinned) !== Boolean(b.pinned)) {
            return a.pinned ? -1 : 1;
        }
        return settings.sortOrder === "oldest"
            ? (a.createdAt || 0) - (b.createdAt || 0)
            : (b.createdAt || 0) - (a.createdAt || 0);
    });

    const filtered = sorted.filter((item) => {
        if (onlyPinned && !item.pinned) return false;
        const cleanTag = (item.tag || "").trim();
        const okTag = activeFilter === "ALL" || cleanTag === activeFilter;
        const okQ =
            !q ||
            (item.title || "").toLowerCase().includes(q) ||
            cleanTag.toLowerCase().includes(q);
        return okTag && okQ;
    });

    listEl.toggleClass("grid-mode", isGrid);
    listEl.empty();

    if (!activeScope.hasChar && !filtered.length) {
        listEl.removeClass("grid-mode");
        listEl.html(
            `<div class="rv-empty">请先在酒馆打开任意角色的聊天窗口。<br><span style="font-size:11.5px;font-family:var(--rv-mono);">OPEN A CHARACTER CHAT TO ISOLATE FRAMES</span></div>`
        );
        return;
    }

    if (!filtered.length) {
        listEl.removeClass("grid-mode");
        const claimHtml =
            legacyOrphans.length > 0
                ? `<div style="margin-top:12px;"><button type="button" class="rv-roam-btn" id="rv-claim-legacy">✦ 将旧版未归类底片 (${legacyOrphans.length}) 归入当前对话</button></div>`
                : "";
        const emptyHint = onlyPinned
            ? "当前范围内尚无标星（★）底片。"
            : scopeMode === "character"
              ? `「${activeScope.charName}」的所有时间线暂未收录底片。`
              : `当前聊天窗口暂未收录底片，可点「⚙ 捕获规则 → 扫描当前聊天」或点第 4 格「角色记忆馆」。`;
        listEl.html(
            `<div class="rv-empty">${emptyHint}<br><span style="font-size:11.5px;font-family:var(--rv-mono);">NO MATCHING FRAME IN VAULT</span>${claimHtml}</div>`
        );
        return;
    }

    const frag = document.createDocumentFragment();

    filtered.forEach((item, idx) => {
        const serialNum = String(idx + 1).padStart(2, "0");
        const badgeInfo = buildFrameBadgeInfo(item, activeScope);
        const cleanTag = (item.tag || "").trim();
        const showBranchTag = scopeMode === "character" && item.chatKey;
        const branchShort = showBranchTag
            ? formatBranchShortName(
                  item.chatKey,
                  item.charName || activeScope.charName
              )
            : "";

        if (isGrid) {
            const sq = document.createElement("div");
            sq.className = `rv-square-item ${item.pinned ? "pinned" : ""}`;
            sq.dataset.id = item.id;
            sq.innerHTML = `
                <div class="rv-sq-top">
                    <h4 class="rv-sq-title"></h4>
                    <div class="rv-sq-tools">
                        <button type="button" class="rv-act-icon ${item.pinned ? "starred" : ""}" data-action="pin" title="星标置顶">${item.pinned ? "★" : "☆"}</button>
                        <button type="button" class="rv-act-icon" data-action="edit" title="改名或手动加标签">✎</button>
                        <button type="button" class="rv-act-icon rv-act-del" data-action="del" title="移除底片">✕</button>
                    </div>
                </div>
                <div class="rv-sq-submeta">
                    ${
                        badgeInfo.canJump
                            ? `<button type="button" class="rv-frame-jump ${badgeInfo.otherBranch ? "is-other-chat" : ""}" data-action="jump" title="${badgeInfo.otherBranch ? `属于存档：${badgeInfo.branchName}` : `点击直达酒馆第 #${item.mesId} 楼`}">${badgeInfo.label} ↗</button>`
                            : `<span class="rv-frame-code">${badgeInfo.label}</span>`
                    }
                    ${showBranchTag ? `<span class="rv-branch-mini" title="${branchShort}">${branchShort}</span>` : ""}
                </div>
                <div class="rv-sq-stage" data-action="zoom">
                    <iframe class="rv-sq-iframe" sandbox="allow-same-origin"></iframe>
                    <button type="button" class="rv-sq-zoom-btn" data-action="zoom" title="全幅放大精读">⤢ 放大显影</button>
                </div>
                ${cleanTag ? `<div class="rv-sq-tag-row"><span class="rv-pill-tag"></span></div>` : ""}
            `;

            const titleEl = sq.querySelector(".rv-sq-title");
            titleEl.textContent = item.title || "无题底片";
            titleEl.title = item.title || "";
            if (cleanTag) {
                sq.querySelector(".rv-pill-tag").textContent = `# ${cleanTag}`;
            }

            const iframe = sq.querySelector("iframe");
            scheduleLazyIframe(iframe, () => {
                mountSquareSandboxHtml(iframe, item.html, () =>
                    openDarkroomViewer(item, badgeInfo)
                );
            });

            frag.appendChild(sq);
            return;
        }

        const isExp = Boolean(item.expanded);
        const card = document.createElement("div");
        card.className = `rv-film-card ${isExp ? "expanded" : ""} ${item.pinned ? "pinned" : ""}`;
        card.dataset.id = item.id;
        card.innerHTML = `
            <div class="rv-card-head" data-action="toggle-card">
                <div class="rv-index-spine">
                    <span class="rv-index-num">${serialNum}</span>
                    <span class="rv-index-sprocket">35MM</span>
                </div>
                <div class="rv-card-body-meta">
                    <div class="rv-card-eyebrow">
                        ${
                            badgeInfo.canJump
                                ? `<button type="button" class="rv-frame-jump ${badgeInfo.otherBranch ? "is-other-chat" : ""}" data-action="jump" title="${badgeInfo.otherBranch ? `属于存档：${badgeInfo.branchName}` : `点击直接跳回酒馆第 #${item.mesId} 楼`}">${badgeInfo.label} ↗</button>`
                                : `<span class="rv-frame-code">${badgeInfo.label}</span>`
                        }
                        ${cleanTag ? `<span class="rv-pill-tag"></span>` : ""}
                        ${item.pinned ? `<span class="rv-pin-badge">PINNED</span>` : ""}
                    </div>
                    <h4 class="rv-card-title"></h4>
                    <div class="rv-card-subline">
                        <span>${formatCodeDate(item.createdAt)}</span>
                        ${showBranchTag ? `<span class="rv-branch-mini">· ${branchShort}</span>` : ""}
                    </div>
                </div>
                <div class="rv-card-actions">
                    <button type="button" class="rv-act-icon ${item.pinned ? "starred" : ""}" data-action="pin" title="星标置顶">${item.pinned ? "★" : "☆"}</button>
                    <button type="button" class="rv-act-icon" data-action="edit" title="改名或手动加标签">✎</button>
                    <button type="button" class="rv-act-pill" data-action="view" title="全幅精读"><span class="rv-play-ico">▶</span><span class="rv-play-txt"> 显影</span></button>
                    <button type="button" class="rv-act-icon rv-act-del" data-action="del" title="移除底片">✕</button>
                </div>
            </div>
            <div class="rv-sandbox-box">
                <iframe class="ins-html-frame" sandbox="allow-same-origin" scrolling="no"></iframe>
            </div>
        `;

        if (cleanTag) {
            card.querySelector(".rv-pill-tag").textContent = `# ${cleanTag}`;
        }
        card.querySelector(".rv-card-title").textContent =
            item.title || "无题底片";

        const iframe = card.querySelector("iframe");
        if (isExp) {
            scheduleLazyIframe(iframe, () =>
                mountSandboxHtml(iframe, item.html)
            );
        }

        frag.appendChild(card);
    });

    listEl[0].appendChild(frag);
}

function injectModal() {
    if ($("#ins-theater-overlay").length) return;
    const settings = loadSettings();
    const curTheme = settings.theme || "night";

    const themeOptionsHtml = Object.entries(THEME_META)
        .map(
            ([k, v]) => `
        <button type="button" class="rv-theme-option ${k === curTheme ? "selected" : ""}" data-t="${k}">
            <span class="rv-opt-left"><span>${v.icon}</span><span>${v.label}</span></span>
            <span class="rv-opt-check">✓</span>
        </button>
    `
        )
        .join("");

    const modalHtml = `
        <div class="da-check-toast" id="da-check-toast">
            <div class="da-check-toast-title">大梦初醒已检查更新</div>
            <div class="da-check-toast-sub" id="da-check-toast-sub">当前已是最新版</div>
        </div>

        <div id="da-update-center-mask">
            <div class="da-update-card">
                <div class="da-upd-eyebrow">DREAM AWAKEN // UPDATE</div>
                <h3 class="da-upd-title">发现新版本可更新</h3>
                <div class="da-upd-ver-pill">
                    <span id="da-upd-old">v1.0.0</span>
                    <span>→</span>
                    <b id="da-upd-new">v1.0.1</b>
                </div>
                <p class="da-upd-desc" id="da-upd-desc">大梦初醒发布了新版本，点击下方按钮将自动完成扩展更新并刷新酒馆页面，无需手动刷新。</p>
                <div class="da-upd-actions">
                    <button type="button" class="da-upd-btn" id="da-upd-later">稍后再说</button>
                    <button type="button" class="da-upd-btn primary" id="da-upd-confirm">✦ 立即更新并刷新</button>
                </div>
            </div>
        </div>

        <div id="ins-theater-overlay" data-theme="${curTheme}">
            <div class="rv-frame">
                <div class="rv-topbar">
                    <div class="rv-literary-left">
                        <span class="rv-poetic-badge">✦ 大梦初醒</span>
                        <span class="rv-poetic-motto">浮生若梦 · 醒时留白</span>
                    </div>
                    <div class="rv-top-actions">
                        <div class="rv-theme-dropdown-wrap" id="rv-theme-wrap">
                            <button type="button" class="rv-mini-pill-btn" id="rv-theme-trigger" title="选择界面视觉主题">
                                <span id="rv-theme-txt">${THEME_META[curTheme].short}</span>
                                <span class="rv-theme-caret">▾</span>
                            </button>
                            <div class="rv-theme-menu" id="rv-theme-menu">
                                ${themeOptionsHtml}
                            </div>
                        </div>
                        <button type="button" class="rv-icon-circle" id="ins-close-modal" title="关闭">✕</button>
                    </div>
                </div>

                <div class="rv-scroll">
                    <div class="rv-editorial-hero" id="rv-hero-card" title="点击画报空白处可更换当前主题底图">
                        <img id="rv-hero-img" class="rv-hero-backdrop" src="${getHeroForTheme(settings, curTheme)}" alt="" />
                        <div class="rv-hero-vignette"></div>
                        <svg class="rv-astrolabe-watermark" viewBox="0 0 200 200" fill="none" stroke="currentColor" stroke-width="0.9">
                            <circle cx="100" cy="100" r="82" stroke-dasharray="3 3"/>
                            <circle cx="100" cy="100" r="58"/>
                            <circle cx="100" cy="100" r="28"/>
                            <ellipse cx="100" cy="100" rx="82" ry="32" transform="rotate(-28 100 100)"/>
                            <line x1="10" y1="100" x2="190" y2="100" stroke-opacity="0.5"/>
                            <line x1="100" y1="10" x2="100" y2="190" stroke-opacity="0.5"/>
                        </svg>

                        <div class="rv-hero-inner">
                            <div class="rv-hero-toprow">
                                <span class="rv-serial-tag">MEMORY FOLIO // 大梦初醒</span>
                                <span class="rv-upload-chip" id="rv-hero-scope-badge" title="点击可切换「仅当前聊天窗口」与「当前角色记忆馆」">● 当前窗口</span>
                                <input type="file" id="rv-bg-file" accept="image/*" style="display:none;" />
                            </div>

                            <div class="rv-hero-main">
                                <h1 class="rv-en-display">Dream Awaken.</h1>
                                <div class="rv-cn-title-row">
                                    <span class="rv-cn-title">大梦初醒</span>
                                    <span class="rv-hz-meta">// ARCHIVE EDITION</span>
                                </div>
                                <p class="rv-poetic-line" id="rv-poetic-quote" contenteditable="true" spellcheck="false" title="点击直接修改文案，按回车保存"></p>
                            </div>

                            <div class="rv-hero-bottom-telemetry">
                                <span id="rv-hero-total">RECORDS // 00</span>
                                <span>SANDBOX ISOLATED · 35MM</span>
                            </div>
                        </div>
                    </div>

                    <div class="rv-console-grid">
                        <button type="button" class="rv-console-tile" id="rv-tile-new">
                            <div class="rv-tile-top"><span>01 // INPUT</span><span>＋</span></div>
                            <div class="rv-tile-title">手动显影</div>
                            <div class="rv-tile-sub">PASTE HTML</div>
                        </button>
                        <button type="button" class="rv-console-tile" id="rv-tile-fold">
                            <div class="rv-tile-top"><span>02 // VIEW</span><span>⇕</span></div>
                            <div class="rv-tile-title">全部展收</div>
                            <div class="rv-tile-sub" id="rv-fold-sub">EXPAND ALL</div>
                        </button>
                        <button type="button" class="rv-console-tile" id="rv-tile-sort">
                            <div class="rv-tile-top"><span>03 // ORDER</span><span>⇅</span></div>
                            <div class="rv-tile-title">时间轴序</div>
                            <div class="rv-tile-sub" id="rv-sort-sub">NEWEST ↓</div>
                        </button>
                        <button type="button" class="rv-console-tile" id="rv-tile-scope" title="在「仅看当前聊天窗口」与「当前角色跨分支记忆馆」之间切换">
                            <div class="rv-tile-top"><span>04 // ARCHIVE</span><span>✦</span></div>
                            <div class="rv-tile-title" id="rv-scope-title">角色记忆馆</div>
                            <div class="rv-tile-sub" id="rv-scope-sub">CHARACTER VAULT</div>
                        </button>
                    </div>

                    <div class="rv-composer-drawer" id="rv-composer">
                        <div class="rv-composer-head">
                            <span id="rv-comp-mode-label">MANUAL DEVELOPER // 手动录入或编辑底片</span>
                            <button type="button" class="rv-act-icon" id="rv-comp-cancel">✕</button>
                        </div>
                        <div class="rv-composer-row">
                            <input type="text" id="rv-inp-title" class="rv-input-field" placeholder="标题（留空则自动采用 HTML 内置标题）" />
                            <input type="text" id="rv-inp-tag" class="rv-input-field" placeholder="自定义标签（选填，默认不加任何标签）" />
                        </div>
                        <textarea id="rv-inp-html" class="rv-textarea-field" placeholder="在此粘贴完整的 HTML 代码片段（支持带 <style> 的任意排版，可自行添加多个专属小剧场）..."></textarea>
                        <div class="rv-composer-foot">
                            <button type="button" class="rv-roam-btn" id="rv-comp-save">✦ 显影留存</button>
                        </div>
                    </div>

                    <div class="rv-telemetry-bar">
                        <div class="rv-metrics-group">
                            <span class="rv-metric-item">FRAMES <b id="rv-m-total">00</b></span>
                            <span class="rv-metric-sep">/</span>
                            <span class="rv-metric-item">TAGS <b id="rv-m-tags">00</b></span>
                            <span class="rv-metric-sep">/</span>
                            <span class="rv-metric-item">PINNED <b id="rv-m-pins">00</b></span>
                        </div>
                        <div class="rv-roam-actions">
                            <button type="button" class="rv-roam-btn" id="rv-only-pin-btn" title="仅筛选已标星（★）收藏底片">☆ 仅星标</button>
                            <button type="button" class="rv-roam-btn" id="rv-btn-tuner" title="设置自动识别规则">⚙ 捕获规则</button>
                            <button type="button" class="rv-roam-btn" id="rv-btn-random">✦ 随机漫游</button>
                        </div>
                    </div>

                    <div class="rv-tuner-drawer" id="rv-tuner-drawer">
                        <div class="rv-tuner-head">
                            <div class="rv-tuner-title-group">
                                <span class="rv-tuner-eyebrow">TAG SNIFFER // 自动捕获规则（由你自由定义）</span>
                                <span class="rv-tuner-desc">自动剥离思维链与小说正文；同楼层多个小剧场会自动标为 #楼层-A / #楼层-B</span>
                            </div>
                            <div class="rv-tuner-controls">
                                <button type="button" class="rv-auto-switch ${settings.autoCapture !== false ? "on" : ""}" id="rv-auto-switch">
                                    <span class="rv-switch-dot"></span>
                                    <span id="rv-auto-txt">${settings.autoCapture !== false ? "AUTO · ON" : "AUTO · OFF"}</span>
                                </button>
                            </div>
                        </div>
                        <div class="rv-tuner-grid">
                            <div class="rv-rule-box">
                                <div class="rv-rule-label-row">
                                    <span class="rv-rule-name">方式一：自定义尖括号标签</span>
                                    <span class="rv-rule-hint">识别 &lt;标签名&gt;...&lt;/标签名&gt;</span>
                                </div>
                                <div class="rv-chip-well" id="rv-well-tags">
                                    <input type="text" class="rv-chip-input" id="rv-add-tag-inp" placeholder="输入标签名按回车添加（例：dream）" />
                                </div>
                            </div>
                            <div class="rv-rule-box">
                                <div class="rv-rule-label-row">
                                    <span class="rv-rule-name">方式二：折叠条标题词（选填）</span>
                                    <span class="rv-rule-hint">识别「▸ 点击展开...」折叠块</span>
                                </div>
                                <div class="rv-chip-well" id="rv-well-details">
                                    <input type="text" class="rv-chip-input" id="rv-add-det-inp" placeholder="若小剧场用折叠条包裹，可填标题词回车" />
                                </div>
                            </div>
                        </div>
                        <div class="rv-tuner-foot">
                            <span class="rv-tuner-tip">说明：若旧卡片混入过正文，点「✦ 净化重扫」可洗净重抓（标星与手动卡会自动保留）</span>
                            <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
                                <button type="button" class="rv-roam-btn" id="rv-btn-import" title="从 JSON 备份导入恢复">⤒ 导入</button>
                                <input type="file" id="rv-import-file" accept=".json,application/json" style="display:none;" />
                                <button type="button" class="rv-roam-btn" id="rv-tile-export" title="导出 JSON 备份归档">⤓ 备份</button>
                                <button type="button" class="rv-roam-btn" id="rv-btn-rescan-clean" title="清理当前窗口混入正文的旧自动卡并重新纯净提取">✦ 净化重扫</button>
                                <button type="button" class="rv-roam-btn" id="rv-btn-scan-chat">⟳ 扫描当前聊天</button>
                            </div>
                        </div>
                    </div>

                    <div class="rv-deck-bar">
                        <div class="rv-switch-group">
                            <button type="button" class="rv-switch-btn active" data-tab="favorites">已显影底片</button>
                            <button type="button" class="rv-switch-btn" data-tab="worldbook">世界书静默舱</button>
                        </div>
                        <div class="rv-deck-right" id="rv-search-wrap">
                            <div class="rv-layout-toggle" title="切换保留方式：列表展开式 / 正方形双列橱窗式">
                                <button type="button" class="rv-layout-btn ${settings.viewLayout !== "grid" ? "active" : ""}" id="rv-view-list" title="列表展开式（默认）">
                                    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round">
                                        <line x1="2.5" y1="4" x2="13.5" y2="4"/>
                                        <line x1="2.5" y1="8" x2="13.5" y2="8"/>
                                        <line x1="2.5" y1="12" x2="13.5" y2="12"/>
                                    </svg>
                                </button>
                                <button type="button" class="rv-layout-btn ${settings.viewLayout === "grid" ? "active" : ""}" id="rv-view-grid" title="正方形双列橱窗式">
                                    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round">
                                        <rect x="2.2" y="2.2" width="4.6" height="4.6" rx="1"/>
                                        <rect x="9.2" y="2.2" width="4.6" height="4.6" rx="1"/>
                                        <rect x="2.2" y="9.2" width="4.6" height="4.6" rx="1"/>
                                        <rect x="9.2" y="9.2" width="4.6" height="4.6" rx="1"/>
                                    </svg>
                                </button>
                            </div>
                            <div class="rv-search-pill">
                                <span class="rv-search-ico">⌕</span>
                                <input type="text" id="ins-search-input" placeholder="检索标题或手动标签..." />
                            </div>
                        </div>
                    </div>

                    <div id="ins-tab-favorites">
                        <div class="rv-tag-scroll rv-branch-bar" id="rv-branch-scroll" style="display:none;"></div>
                        <div class="rv-tag-scroll" id="rv-tag-scroll"></div>
                        <div id="rv-card-stream"></div>
                    </div>

                    <div id="ins-tab-worldbook" style="display:none;">
                        <div class="rv-empty">
                            世界书静默显影舱 · 待接入<br>
                            <span style="font-size:11.5px;font-family:var(--rv-mono);">SILENT LOREBOOK GENERATOR READY FOR PHASE II</span>
                        </div>
                    </div>
                </div>

                <div class="rv-bottom-capsule">
                    <div class="rv-cap-left">
                        <span class="rv-cap-badge">SANDBOX · ON</span>
                        <span class="rv-cap-status" id="rv-dock-msg">大梦初醒已就绪 · 点卡面「FRAME #楼层 ↗」可直达对应剧情楼层</span>
                    </div>
                    <span class="rv-cap-right" id="rv-dock-count">00 FRAMES</span>
                </div>

                <div class="rv-viewer-mask" id="rv-viewer-mask">
                    <div class="rv-viewer-dialog">
                        <div class="rv-viewer-head">
                            <div style="min-width:0;flex:1;">
                                <div style="font-family:var(--rv-serif);font-size:16px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;" id="rv-vw-title"></div>
                                <div style="font-family:var(--rv-mono);font-size:10.5px;color:var(--rv-ink-muted);" id="rv-vw-meta"></div>
                            </div>
                            <div style="display:flex;align-items:center;gap:8px;flex-shrink:0;">
                                <button type="button" class="rv-roam-btn" id="rv-vw-jump" style="display:none;">↗ 跳至楼层</button>
                                <button type="button" class="rv-icon-circle" id="rv-vw-close">✕</button>
                            </div>
                        </div>
                        <div class="rv-viewer-body">
                            <iframe id="rv-vw-frame" class="ins-html-frame" sandbox="allow-same-origin" scrolling="no"></iframe>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    `;
    $("body").append(modalHtml);
    $("#rv-poetic-quote").text(
        settings.heroQuote ||
            "所有未曾惊动白昼的吉光片羽，都在这页旧梦里静默显影。"
    );

    syncDeviceAndViewport();
    window.addEventListener("resize", syncDeviceAndViewport, { passive: true });
    if (window.visualViewport) {
        window.visualViewport.addEventListener(
            "resize",
            syncDeviceAndViewport,
            { passive: true }
        );
    }

    const closeModal = () => {
        $("#rv-theme-wrap").removeClass("open");
        $("#ins-theater-overlay").removeClass("active");
        cleanupObservers();
    };
    $("#ins-close-modal").on("click", closeModal);
    $("#ins-theater-overlay").on("click", function (e) {
        if (e.target === this) closeModal();
    });

    $("#da-upd-later").on("click", () =>
        $("#da-update-center-mask").removeClass("open")
    );

    $("#rv-view-list").on("click", () => {
        if (settings.viewLayout === "list") return;
        settings.viewLayout = "list";
        saveSettingsDebounced();
        renderStream($("#ins-search-input").val() || "");
    });
    $("#rv-view-grid").on("click", () => {
        if (settings.viewLayout === "grid") return;
        settings.viewLayout = "grid";
        saveSettingsDebounced();
        renderStream($("#ins-search-input").val() || "");
    });

    $("#rv-theme-trigger").on("click", (e) => {
        e.stopPropagation();
        $("#rv-theme-wrap").toggleClass("open");
    });

    $("#rv-theme-menu").on("click", ".rv-theme-option", function (e) {
        e.stopPropagation();
        const chosen = $(this).data("t");
        applyTheme(chosen);
        saveSettingsDebounced();
        $("#rv-theme-wrap").removeClass("open");
    });

    $(document).on("click.rvThemeClose", (e) => {
        if (!$(e.target).closest("#rv-theme-wrap").length) {
            $("#rv-theme-wrap").removeClass("open");
        }
    });

    $("#rv-hero-card").on("click", function (e) {
        if (
            $(e.target).closest("#rv-poetic-quote, #rv-hero-scope-badge")
                .length ||
            e.target.id === "rv-bg-file"
        ) {
            return;
        }
        $("#rv-bg-file").trigger("click");
    });

    $("#rv-hero-scope-badge").on("click", (e) => {
        e.stopPropagation();
        $("#rv-tile-scope").trigger("click");
    });

    $("#rv-poetic-quote")
        .on("keydown", function (e) {
            if (e.key === "Enter") {
                e.preventDefault();
                this.blur();
            }
        })
        .on("blur", function () {
            const txt =
                ($(this).text() || "").trim() ||
                "所有未曾惊动白昼的吉光片羽，都在这页旧梦里静默显影。";
            $(this).text(txt);
            settings.heroQuote = txt;
            saveSettingsDebounced();
        });

    $("#rv-bg-file").on("change", async function (e) {
        const file = e.target.files && e.target.files[0];
        if (!file) return;
        try {
            const compressedDataUrl = await compressImageFile(file, 1200, 0.82);
            const activeTheme = settings.theme || "day";
            if (!settings.heroBgs) settings.heroBgs = { ...DEFAULT_HERO_BGS };
            settings.heroBgs[activeTheme] = compressedDataUrl;
            $("#rv-hero-img").attr("src", compressedDataUrl);
            saveSettingsDebounced();
        } catch (err) {}
        e.target.value = "";
    });

    const closeComposer = () => {
        editingId = null;
        $("#rv-composer").removeClass("open");
        $("#rv-tile-new").removeClass("active");
        $("#rv-inp-title, #rv-inp-tag, #rv-inp-html").val("");
    };

    $("#rv-tile-new").on("click", () => {
        if ($("#rv-composer").hasClass("open") && !editingId) {
            closeComposer();
        } else {
            editingId = null;
            const sc = getActiveScope();
            const hint = sc.hasChar
                ? `归属：${sc.charName}`
                : "标签选填，默认留空";
            $("#rv-comp-mode-label").text(
                `MANUAL DEVELOPER // 手动录入底片（${hint}）`
            );
            $("#rv-inp-title, #rv-inp-tag, #rv-inp-html").val("");
            $("#rv-composer").addClass("open");
            $("#rv-tile-new").addClass("active");
        }
    });
    $("#rv-comp-cancel").on("click", closeComposer);

    $("#rv-tile-fold").on("click", () => {
        const sc = getActiveScope();
        const scoped = getScopedItems(settings, sc);
        const anyExp = scoped.some((i) => i.expanded);
        scoped.forEach((i) => {
            i.expanded = !anyExp;
        });
        saveSettingsDebounced();
        renderStream($("#ins-search-input").val() || "");
    });

    $("#rv-tile-sort").on("click", () => {
        settings.sortOrder =
            settings.sortOrder === "oldest" ? "newest" : "oldest";
        saveSettingsDebounced();
        renderStream($("#ins-search-input").val() || "");
    });

    // 第 4 格：切换「当前对话专属视图」 <-> 「单角色跨分支记忆馆」
    $("#rv-tile-scope").on("click", () => {
        const sc = getActiveScope();
        if (!sc.hasChar) {
            $("#rv-dock-msg").text(
                "请先在酒馆进入一个角色的聊天界面，即可开启该角色的记忆馆"
            );
            if (window.toastr) toastr.info("请先打开一个角色对话");
            return;
        }
        scopeMode = scopeMode === "chat" ? "character" : "chat";
        activeBranchFilter = "ALL";
        activeFilter = "ALL";
        renderStream($("#ins-search-input").val() || "");
        $("#rv-dock-msg").text(
            scopeMode === "character"
                ? `已开启「${sc.charName}」角色记忆馆 · 可跨分支查阅该角色全部底片`
                : `已切回「${sc.charName}」当前聊天窗口专属视图`
        );
    });

    // 保留在捕获规则抽屉底部的备用导入/导出能力
    $("#rv-tile-export").on("click", () => {
        const sc = getActiveScope();
        const exportTarget = sc.hasChar
            ? getScopedItems(settings, sc)
            : settings.items || [];
        const payload = JSON.stringify(exportTarget, null, 2);
        const blob = new Blob([payload], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `dream-awaken-${sc.charName || "backup"}-${formatCodeDate(Date.now())}.json`;
        a.click();
        URL.revokeObjectURL(url);
    });

    $("#rv-btn-import").on("click", () => $("#rv-import-file").trigger("click"));
    $("#rv-import-file").on("change", function (e) {
        const file = e.target.files && e.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = (ev) => {
            try {
                const parsed = JSON.parse(ev.target.result);
                if (Array.isArray(parsed)) {
                    const sc = getActiveScope();
                    const normalized = parsed.map((it) => ({
                        ...it,
                        id:
                            it.id ||
                            "rv-" +
                                Date.now() +
                                "-" +
                                Math.random().toString(36).slice(2, 5),
                        charKey: it.charKey || sc.charKey,
                        charName: it.charName || sc.charName,
                        chatKey: it.chatKey || sc.chatKey
                    }));
                    settings.items = [...normalized, ...(settings.items || [])];
                    saveSettingsDebounced();
                    renderStream($("#ins-search-input").val() || "");
                    $("#rv-dock-msg").text(
                        `已成功导入 ${normalized.length} 张底片`
                    );
                }
            } catch (err) {}
        };
        reader.readAsText(file);
        e.target.value = "";
    });

    $("#rv-only-pin-btn").on("click", () => {
        onlyPinned = !onlyPinned;
        renderStream($("#ins-search-input").val() || "");
    });

    $("#rv-btn-random").on("click", () => {
        const sc = getActiveScope();
        const arr = getScopedItems(settings, sc);
        if (!arr.length) return;
        const pick = arr[Math.floor(Math.random() * arr.length)];
        openDarkroomViewer(pick, buildFrameBadgeInfo(pick, sc));
    });

    $("#rv-branch-scroll").on("click", ".rv-branch-chip", function () {
        activeBranchFilter = $(this).attr("data-branch") || "ALL";
        renderStream($("#ins-search-input").val() || "");
    });

    $("#rv-tag-scroll").on("click", ".rv-filter-chip", function () {
        activeFilter = $(this).attr("data-filter") || "ALL";
        renderStream($("#ins-search-input").val() || "");
    });

    // 卡片流全局单一事件委托：点击展开、星标、删除全部原地更新 DOM，不重绘全部 iframe
    $("#rv-card-stream").on("click", function (e) {
        const claimBtn = e.target.closest("#rv-claim-legacy");
        if (claimBtn) {
            const sc = getActiveScope();
            if (!sc.hasChar) return;
            let claimed = 0;
            (settings.items || []).forEach((it) => {
                if (!it.charKey) {
                    it.charKey = sc.charKey;
                    it.charName = sc.charName;
                    it.chatKey = sc.chatKey;
                    claimed++;
                }
            });
            if (claimed > 0) {
                saveSettingsDebounced();
                renderStream($("#ins-search-input").val() || "");
                $("#rv-dock-msg").text(
                    `已将 ${claimed} 张旧版底片归入「${sc.charName}」当前聊天`
                );
            }
            return;
        }

        const actionEl = e.target.closest("[data-action]");
        if (!actionEl) return;
        const cardEl = actionEl.closest("[data-id]");
        if (!cardEl) return;

        const item = (settings.items || []).find(
            (x) => x.id === cardEl.dataset.id
        );
        if (!item) return;

        const act = actionEl.dataset.action;
        const activeScope = getActiveScope();
        const badgeInfo = buildFrameBadgeInfo(item, activeScope);

        if (act === "jump") {
            e.stopPropagation();
            jumpToChatFloor(item);
            return;
        }

        if (act === "pin") {
            e.stopPropagation();
            item.pinned = !item.pinned;
            saveSettingsDebounced();
            if (onlyPinned) {
                renderStream($("#ins-search-input").val() || "");
            } else {
                cardEl.classList.toggle("pinned", item.pinned);
                actionEl.classList.toggle("starred", item.pinned);
                actionEl.textContent = item.pinned ? "★" : "☆";
                const eyebrow = cardEl.querySelector(".rv-card-eyebrow");
                if (eyebrow) {
                    const badge = eyebrow.querySelector(".rv-pin-badge");
                    if (item.pinned && !badge) {
                        eyebrow.insertAdjacentHTML(
                            "beforeend",
                            `<span class="rv-pin-badge">PINNED</span>`
                        );
                    } else if (!item.pinned && badge) {
                        badge.remove();
                    }
                }
                updateHeaderMetrics(
                    getScopedItems(settings, activeScope),
                    activeScope
                );
            }
            return;
        }

        if (act === "edit") {
            e.stopPropagation();
            editingId = item.id;
            $("#rv-comp-mode-label").text(
                `EDIT // ${badgeInfo.label}（可手动添加自定义标签）`
            );
            $("#rv-inp-title").val(item.title || "");
            $("#rv-inp-tag").val((item.tag || "").trim());
            $("#rv-inp-html").val(item.html || "");
            $("#rv-composer").addClass("open");
            $("#rv-tile-new").addClass("active");
            const scrollBox = document.querySelector(
                "#ins-theater-overlay .rv-scroll"
            );
            if (scrollBox) scrollBox.scrollTo({ top: 180, behavior: "smooth" });
            return;
        }

        if (act === "view" || act === "zoom") {
            e.stopPropagation();
            openDarkroomViewer(item, badgeInfo);
            return;
        }

        if (act === "del") {
            e.stopPropagation();
            settings.items = (settings.items || []).filter(
                (x) => x.id !== item.id
            );
            saveSettingsDebounced();
            cardEl.remove();
            updateHeaderMetrics(
                getScopedItems(settings, activeScope),
                activeScope
            );
            if (!document.querySelector("#rv-card-stream [data-id]")) {
                renderStream($("#ins-search-input").val() || "");
            }
            return;
        }

        if (act === "toggle-card") {
            if (e.target.closest(".rv-card-actions, .rv-frame-jump")) return;
            item.expanded = !item.expanded;
            cardEl.classList.toggle("expanded", item.expanded);
            const iframe = cardEl.querySelector("iframe");
            if (item.expanded && iframe && iframe.dataset.mounted !== "1") {
                iframe.dataset.mounted = "1";
                enqueueIframeMount(() => mountSandboxHtml(iframe, item.html));
            }
            const scoped = getScopedItems(settings, activeScope);
            $("#rv-fold-sub").text(
                scoped.some((i) => i.expanded) ? "COLLAPSE ALL" : "EXPAND ALL"
            );
            saveSettingsDebounced();
        }
    });

    $(".rv-switch-btn").on("click", function () {
        $(".rv-switch-btn").removeClass("active");
        $(this).addClass("active");
        const tab = $(this).data("tab");
        $("#ins-tab-favorites").toggle(tab === "favorites");
        $("#rv-search-wrap").css(
            "display",
            tab === "favorites" ? "flex" : "none"
        );
        $("#ins-tab-worldbook").toggle(tab === "worldbook");
    });

    $("#rv-vw-close").on("click", () =>
        $("#rv-viewer-mask").removeClass("open")
    );
    $("#rv-viewer-mask").on("click", function (e) {
        if (e.target === this) $(this).removeClass("open");
    });

    // 搜索防抖，防止连续打字触发高频重绘
    $("#ins-search-input").on("input", function () {
        const val = $(this).val();
        clearTimeout(searchDebounceTimer);
        searchDebounceTimer = setTimeout(() => renderStream(val), 160);
    });
}

// ================= 开屏自动检查 GitHub 更新 + 屏幕正中央一键更新并自动刷新 =================
function compareSemver(vRemote, vLocal) {
    const a = String(vRemote || "0")
        .replace(/^v/i, "")
        .split(".")
        .map((n) => parseInt(n, 10) || 0);
    const b = String(vLocal || "0")
        .replace(/^v/i, "")
        .split(".")
        .map((n) => parseInt(n, 10) || 0);
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
        const diff = (a[i] || 0) - (b[i] || 0);
        if (diff !== 0) return diff;
    }
    return 0;
}

function parseGithubRawManifestUrls(homePage) {
    if (
        !homePage ||
        typeof homePage !== "string" ||
        homePage.includes("你的")
    ) {
        return [];
    }
    const m = homePage.match(/github\.com\/([^/]+)\/([^/#?]+)/i);
    if (!m) return [];
    const owner = m[1];
    const repo = m[2].replace(/\.git$/i, "");
    const ts = Date.now();
    return [
        `https://raw.githubusercontent.com/${owner}/${repo}/main/manifest.json?t=${ts}`,
        `https://raw.githubusercontent.com/${owner}/${repo}/master/manifest.json?t=${ts}`
    ];
}

async function performOneClickExtensionUpdate() {
    const btn = $("#da-upd-confirm");
    btn.prop("disabled", true).text("正在拉取更新并刷新...");

    const headers =
        typeof getRequestHeaders === "function"
            ? getRequestHeaders()
            : { "Content-Type": "application/json" };

    // 依次兼容新旧版 SillyTavern 的扩展更新 API（兼容全局与用户级安装）
    const candidatePayloads = [
        { extensionName: EXT_FOLDER_NAME, global: false },
        { extensionName: EXT_FOLDER_NAME, global: true },
        { extensionName: extensionName, global: false },
        { extensionName: extensionName, global: true }
    ];

    let updatedOk = false;
    for (const bodyObj of candidatePayloads) {
        try {
            const resp = await fetch("/api/extensions/update", {
                method: "POST",
                headers,
                body: JSON.stringify(bodyObj)
            });
            if (resp.ok) {
                updatedOk = true;
                break;
            }
        } catch (e) {}
    }

    if (updatedOk) {
        btn.text("✓ 更新完成，正在刷新页面...");
        setTimeout(() => window.location.reload(), 450);
    } else {
        btn.prop("disabled", false).text("立即刷新页面");
        $("#da-upd-desc").text(
            "提示：若你不是通过酒馆 Git 链接安装的，请先在扩展面板点一次更新；若已同步文件，直接点下方按钮即可刷新生效。"
        );
        btn.off("click").on("click", () => window.location.reload());
    }
}

async function checkExtensionUpdateOnBoot() {
    try {
        const localUrl =
            new URL("manifest.json", CURRENT_EXT_DIR_URL).href +
            `?t=${Date.now()}`;
        const localResp = await fetch(localUrl);
        if (!localResp.ok) return;
        const localManifest = await localResp.json();
        const localVer = localManifest.version || "1.0.0";

        const rawUrls = parseGithubRawManifestUrls(
            localManifest.homePage || ""
        );
        if (!rawUrls.length) return;

        let remoteManifest = null;
        for (const u of rawUrls) {
            try {
                const r = await fetch(u, { cache: "no-store" });
                if (r.ok) {
                    remoteManifest = await r.json();
                    break;
                }
            } catch (e) {}
        }

        if (!remoteManifest || !remoteManifest.version) return;
        const remoteVer = remoteManifest.version;

        if (compareSemver(remoteVer, localVer) > 0) {
            $("#da-upd-old").text(`v${localVer.replace(/^v/i, "")}`);
            $("#da-upd-new").text(`v${remoteVer.replace(/^v/i, "")}`);
            $("#da-upd-confirm")
                .off("click")
                .on("click", performOneClickExtensionUpdate);
            $("#da-update-center-mask").addClass("open");
        } else {
            $("#da-check-toast-sub").text(
                `当前 v${localVer.replace(/^v/i, "")} 已是最新版`
            );
            const toast = $("#da-check-toast");
            toast.addClass("show");
            setTimeout(() => toast.removeClass("show"), 2600);
        }
    } catch (err) {
        // 离线或网络波动时静默跳过，不影响酒馆正常使用
    }
}

// ================= 核心纯净嗅探引擎（剥离思维链 `-->` 尾巴与混入的小说正文） =================
function purifyCardHtmlFragment(rawChunk) {
    if (!rawChunk || typeof rawChunk !== "string") return "";
    let s = rawChunk
        .replace(/<!--[\s\S]*?-->/g, "")
        .replace(/^[\s\S]*?-->\s*/g, "") // 清除未闭合的思维链残尾（例如 `模块... -->）
        .replace(/<(thinking|think|cot)\b[^>]*>[\s\S]*?<\/\1>/gi, "")
        .trim();

    if (!s) return "";

    if (
        /<(div|section|article|table|details|style|aside|figure|main|header|blockquote)\b/i.test(
            s
        )
    ) {
        const parser = new DOMParser();
        const doc = parser.parseFromString(`<body>${s}</body>`, "text/html");
        const elementChildren = Array.from(doc.body.children);
        const hasCardBlock = elementChildren.some((el) =>
            /^(DIV|SECTION|ARTICLE|TABLE|DETAILS|ASIDE|FIGURE|MAIN|BLOCKQUOTE)$/i.test(
                el.tagName
            )
        );

        if (hasCardBlock) {
            const keptHtml = [];
            Array.from(doc.body.childNodes).forEach((node) => {
                // 只提取真正的 HTML 元素节点，彻底抛弃游离在容器外的纯文本小说段落
                if (node.nodeType === Node.ELEMENT_NODE) {
                    const tag = node.tagName.toUpperCase();
                    if (
                        (tag === "P" || tag === "BR") &&
                        !node.getAttribute("style") &&
                        !node.getAttribute("class")
                    ) {
                        return;
                    }
                    keptHtml.push(node.outerHTML);
                }
            });
            if (keptHtml.length > 0) return keptHtml.join("\n").trim();
        }
    }
    return s;
}

function maskBacktickInlineTags(text) {
    // 屏蔽单行反引号里的伪标签提及（如思考链里写的 `<dream>模块`），保留 ```html 围栏代码块
    return text.replace(/(^|[^`])`([^`\n]+)`(?!`)/g, "$1");
}

function extractSnippetsFromMessage(rawText, settings) {
    const results = [];
    if (!rawText || typeof rawText !== "string") return results;

    let preCleaned = rawText
        .replace(/<!--[\s\S]*?-->/g, "")
        .replace(/<(thinking|think|cot)\b[^>]*>[\s\S]*?<\/\1>/gi, "");

    preCleaned = maskBacktickInlineTags(preCleaned);

    const cleaned = preCleaned.replace(
        /```(?:html|htm|xml)?\s*([\s\S]*?)```/gi,
        "$1"
    );

    (settings.watchTags || []).forEach((rawTag) => {
        const tag = String(rawTag || "").trim();
        if (!tag) return;
        const safe = tag.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        const reg = new RegExp(
            `<${safe}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${safe}>`,
            "gi"
        );
        let m;
        while ((m = reg.exec(cleaned)) !== null) {
            let inner = (m[1] || "").trim();
            // 若内部还存在同名真实开标签（前一个是思维链残片），自动取最后一次真实开标签之后的内容
            const nestedOpen = new RegExp(`<${safe}(?:\\s[^>]*)?>`, "gi");
            let lastOpen = null;
            let nm;
            while ((nm = nestedOpen.exec(inner)) !== null) lastOpen = nm;
            if (lastOpen) {
                inner = inner
                    .slice(lastOpen.index + lastOpen[0].length)
                    .trim();
            }
            const purified = purifyCardHtmlFragment(inner);
            if (purified) results.push({ html: purified });
        }
    });

    const kws = (settings.detailKeywords || [])
        .map((k) => String(k || "").trim())
        .filter(Boolean);
    if (kws.length) {
        const detReg = /<details(?:\s[^>]*)?>[\s\S]*?<\/details>/gi;
        let dm;
        while ((dm = detReg.exec(cleaned)) !== null) {
            const block = purifyCardHtmlFragment(dm[0].trim());
            if (!block || results.some((r) => r.html.includes(block))) continue;
            const sumMatch = block.match(
                /<summary(?:\s[^>]*)?>([\s\S]*?)<\/summary>/i
            );
            const sumText = sumMatch
                ? sumMatch[1].replace(/<[^>]+>/g, "").trim()
                : "";
            const hit = kws.find((kw) =>
                sumText.toLowerCase().includes(kw.toLowerCase())
            );
            if (hit) results.push({ html: block });
        }
    }
    return results;
}

function deriveSmartTitle(html) {
    const tmp = document.createElement("div");
    tmp.innerHTML = html;
    tmp.querySelectorAll("style, script, pre, svg").forEach((n) => n.remove());

    const heading = tmp.querySelector(
        "h1, h2, h3, h4, h5, strong, b, summary"
    );
    if (heading && heading.textContent.trim()) {
        return heading.textContent
            .trim()
            .replace(/^[▸▶•·\s]+/, "")
            .slice(0, 32);
    }
    const candidates = Array.from(tmp.querySelectorAll("span, div, p"));
    for (const el of candidates) {
        if (el.children.length > 0) continue;
        const txt = (el.textContent || "").trim();
        if (!txt || txt.length < 2) continue;
        if (/^\d{1,2}[:月./]\d{1,2}/.test(txt)) continue;
        return txt.slice(0, 32);
    }
    return (
        (tmp.textContent || "").trim().replace(/\s+/g, " ").slice(0, 28) ||
        "未命名小剧场"
    );
}

function makeScopedHash(chatKey, html) {
    const str = `${chatKey || "global"}::${html.replace(/\s+/g, "")}`;
    let h = 5381;
    for (let i = 0; i < str.length; i++) {
        h = ((h << 5) + h) ^ str.charCodeAt(i);
    }
    return "h_" + (h >>> 0).toString(36) + "_" + str.length;
}

function scanSingleChatMessage(msgObj, mesId, notify = true) {
    const settings = loadSettings();
    if (!msgObj || !msgObj.mes) return 0;

    const scope = getActiveScope();
    const found = extractSnippetsFromMessage(msgObj.mes, settings);
    if (!found.length) return 0;

    const subTotal = found.length;
    let addedCount = 0;

    found.forEach((f, subIndex) => {
        const hash = makeScopedHash(scope.chatKey, f.html);
        const existing = (settings.items || []).find(
            (i) => i.chatKey === scope.chatKey && i.html === f.html
        );
        if (existing) {
            if (typeof mesId === "number") {
                existing.mesId = mesId;
                existing.subIndex = subIndex;
                existing.subTotal = subTotal;
            }
            return;
        }
        if (settings.capturedHashes.includes(hash)) return;

        settings.items.unshift({
            id:
                "rv-" +
                Date.now() +
                "-" +
                Math.random().toString(36).slice(2, 6),
            title: deriveSmartTitle(f.html),
            tag: "",
            pinned: false,
            expanded: true,
            html: f.html,
            charKey: scope.charKey,
            charName: scope.charName,
            chatKey: scope.chatKey,
            mesId: typeof mesId === "number" ? mesId : undefined,
            subIndex,
            subTotal,
            createdAt: Date.now() + subIndex
        });
        settings.capturedHashes.push(hash);
        if (settings.capturedHashes.length > 1200) {
            settings.capturedHashes.shift();
        }
        addedCount++;
    });

    if (addedCount > 0) {
        saveSettingsDebounced();
        if ($("#ins-theater-overlay").hasClass("active")) {
            renderStream($("#ins-search-input").val() || "");
        }
        if (notify && window.toastr) {
            toastr.success(
                `已自动收入 ${addedCount} 篇小剧场至「大梦初醒」`
            );
        }
    }
    return addedCount;
}

function bindTunerEvents() {
    const settings = loadSettings();

    const renderChipsUI = () => {
        const renderWell = (wellSel, arrKey, inpSel, isAngleBracket) => {
            const well = $(wellSel);
            const inp = $(inpSel);
            well.find(".rv-token-pill").remove();
            (settings[arrKey] || []).forEach((val, idx) => {
                const pill = $(
                    `<span class="rv-token-pill"><span class="t-txt"></span><button type="button" class="rv-token-del" title="移除">×</button></span>`
                );
                pill.find(".t-txt").text(isAngleBracket ? `<${val}>` : val);
                pill.find(".rv-token-del").on("click", (e) => {
                    e.stopPropagation();
                    settings[arrKey].splice(idx, 1);
                    saveSettingsDebounced();
                    renderChipsUI();
                });
                pill.insertBefore(inp);
            });
        };
        renderWell("#rv-well-tags", "watchTags", "#rv-add-tag-inp", true);
        renderWell(
            "#rv-well-details",
            "detailKeywords",
            "#rv-add-det-inp",
            false
        );
    };

    $("#rv-btn-tuner").on("click", () => {
        $("#rv-tuner-drawer").toggleClass("open");
        renderChipsUI();
    });

    $("#rv-well-tags, #rv-well-details").on("click", function () {
        $(this).find("input").trigger("focus");
    });

    const bindChipInput = (inpSel, arrKey) => {
        $(inpSel).on("keydown", function (e) {
            const clean = ($(this).val() || "").replace(/[<>,，]/g, "").trim();
            if (
                (e.key === "Enter" || e.key === "," || e.key === "，") &&
                clean
            ) {
                e.preventDefault();
                if (!settings[arrKey].includes(clean)) {
                    settings[arrKey].push(clean);
                    saveSettingsDebounced();
                }
                $(this).val("");
                renderChipsUI();
            } else if (
                e.key === "Backspace" &&
                !$(this).val() &&
                settings[arrKey].length
            ) {
                settings[arrKey].pop();
                saveSettingsDebounced();
                renderChipsUI();
            }
        });
    };
    bindChipInput("#rv-add-tag-inp", "watchTags");
    bindChipInput("#rv-add-det-inp", "detailKeywords");

    $("#rv-auto-switch").on("click", function () {
        settings.autoCapture = !settings.autoCapture;
        $(this).toggleClass("on", settings.autoCapture);
        $("#rv-auto-txt").text(
            settings.autoCapture ? "AUTO · ON" : "AUTO · OFF"
        );
        saveSettingsDebounced();
    });

    const runScan = (purgeOldDirtyAuto = false) => {
        if (
            !(settings.watchTags || []).length &&
            !(settings.detailKeywords || []).length
        ) {
            $("#rv-dock-msg").text(
                "请先在上方输入框添加至少一个你要识别的标签或标题词"
            );
            if (window.toastr) toastr.warning("请先填写你要识别的标签名");
            return;
        }
        const scope = getActiveScope();
        if (!scope.hasChar) {
            $("#rv-dock-msg").text("请先打开一个角色聊天窗口再执行扫描");
            return;
        }
        if (purgeOldDirtyAuto) {
            // 保留已标星和手动录入的底片，仅清理当前窗口曾混入正文的旧自动捕获卡并重新提取
            settings.items = (settings.items || []).filter((it) => {
                if (
                    it.charKey !== scope.charKey ||
                    it.chatKey !== scope.chatKey
                ) {
                    return true;
                }
                if (it.pinned || typeof it.mesId !== "number") return true;
                return false;
            });
            settings.capturedHashes = [];
        }
        const ctx = getContext();
        const chat = (ctx && ctx.chat) || [];
        let totalAdded = 0;
        chat.forEach((msg, idx) => {
            if (msg && !msg.is_user) {
                totalAdded += scanSingleChatMessage(msg, idx, false);
            }
        });
        saveSettingsDebounced();
        renderStream($("#ins-search-input").val() || "");
        $("#rv-dock-msg").text(
            totalAdded > 0
                ? `扫描完毕：新收录 ${totalAdded} 张纯净剧场底片`
                : "扫描完毕：当前聊天暂无未收录的匹配片段"
        );
        if (window.toastr) {
            toastr.info(
                totalAdded > 0
                    ? `新收录 ${totalAdded} 篇纯净小剧场`
                    : "暂无新的匹配片段"
            );
        }
    };

    $("#rv-btn-scan-chat").on("click", () => runScan(false));
    $("#rv-btn-rescan-clean").on("click", () => runScan(true));

    $("#rv-comp-save")
        .off("click")
        .on("click", () => {
            const rawHtml = ($("#rv-inp-html").val() || "").trim();
            if (!rawHtml) {
                $("#rv-dock-msg").text("请先贴入需要显影的 HTML 内容");
                return;
            }
            const extracted = extractSnippetsFromMessage(rawHtml, settings);
            const finalHtml = extracted.length
                ? extracted[0].html
                : purifyCardHtmlFragment(rawHtml);

            const title =
                ($("#rv-inp-title").val() || "").trim() ||
                deriveSmartTitle(finalHtml);
            const tag = ($("#rv-inp-tag").val() || "").trim();
            const scope = getActiveScope();

            if (editingId) {
                const target = settings.items.find((i) => i.id === editingId);
                if (target) {
                    target.title = title;
                    target.tag = tag;
                    target.html = finalHtml;
                }
            } else {
                settings.items.unshift({
                    id:
                        "rv-" +
                        Date.now() +
                        "-" +
                        Math.random().toString(36).slice(2, 5),
                    title,
                    tag,
                    pinned: false,
                    expanded: true,
                    html: finalHtml,
                    charKey: scope.charKey,
                    charName: scope.charName,
                    chatKey: scope.chatKey,
                    createdAt: Date.now()
                });
            }
            saveSettingsDebounced();
            $("#rv-comp-cancel").trigger("click");
            renderStream($("#ins-search-input").val() || "");
            $("#rv-dock-msg").text(`已留存底片：「${title}」`);
        });

    renderChipsUI();
}

jQuery(async () => {
    loadSettings();
    injectModal();
    bindTunerEvents();

    // 打开酒馆 1.2 秒后自动检查 GitHub 是否有新版本
    setTimeout(checkExtensionUpdateOnBoot, 1200);

    const ctx = getContext();
    if (ctx && ctx.eventSource && ctx.event_types) {
        const onMessageEvent = (messageId) => {
            const s = loadSettings();
            if (s.autoCapture === false) return;
            const currentCtx = getContext();
            const chat = (currentCtx && currentCtx.chat) || [];
            const idx =
                typeof messageId === "number" ? messageId : chat.length - 1;
            const msg = chat[idx];
            if (msg && !msg.is_user) {
                scanSingleChatMessage(msg, idx, true);
            }
        };
        ctx.eventSource.on(ctx.event_types.MESSAGE_RECEIVED, onMessageEvent);
        if (ctx.event_types.MESSAGE_UPDATED) {
            ctx.eventSource.on(
                ctx.event_types.MESSAGE_UPDATED,
                onMessageEvent
            );
        }
        // 在酒馆切换角色或切换聊天存档时，自动锁定回当前聊天专属视图
        if (ctx.event_types.CHAT_CHANGED) {
            ctx.eventSource.on(ctx.event_types.CHAT_CHANGED, () => {
                scopeMode = "chat";
                activeBranchFilter = "ALL";
                activeFilter = "ALL";
                if ($("#ins-theater-overlay").hasClass("active")) {
                    renderStream($("#ins-search-input").val() || "");
                }
            });
        }
    }

    if (!$(".ins-theater-ext-settings").length) {
        $("#extensions_settings").append(`
            <div class="ins-theater-ext-settings">
                <div class="inline-drawer">
                    <div class="inline-drawer-toggle inline-drawer-header">
                        <b>大梦初醒</b>
                        <div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div>
                    </div>
                    <div class="inline-drawer-content">
                        <input id="ins-open-btn" class="menu_button" type="button" value="打开 大梦初醒" />
                    </div>
                </div>
            </div>`);
    }

    if (!$("#ins-magic-menu-item").length) {
        $("#extensionsMenu").append(`
            <div id="ins-magic-menu-item" class="list-group-item flex-container flexGap5 interactable" title="打开 大梦初醒">
                <div class="fa-fw fa-solid fa-moon extensionsMenuExtensionButton"></div>
                <span>大梦初醒</span>
            </div>`);
    }

    const openDreamAwaken = () => {
        syncDeviceAndViewport();
        scopeMode = "chat";
        activeBranchFilter = "ALL";
        activeFilter = "ALL";
        $("#ins-search-input").val("");
        $("#ins-theater-overlay").addClass("active");
        // 先让弹窗顺滑弹出，下一帧再分帧渲染卡片流，杜绝点击唤起时的页面顿挫
        requestAnimationFrame(() => {
            renderStream("");
        });
    };

    $("#ins-open-btn").off("click").on("click", openDreamAwaken);
    $("#ins-magic-menu-item")
        .off("click")
        .on("click", function () {
            $("#extensionsMenu").hide();
            openDreamAwaken();
        });
});