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

function formatCodeDate(ts) {
    const d = ts ? new Date(ts) : new Date();
    return `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, "0")}.${String(d.getDate()).padStart(2, "0")}`;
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

function syncDeviceAndViewport() {
    const overlay = document.getElementById("ins-theater-overlay");
    if (!overlay) return;

    const uaMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent);
    const coarse = window.matchMedia && window.matchMedia("(pointer: coarse)").matches;
    const isMobile = window.innerWidth <= 768 || ((uaMobile || coarse) && window.innerWidth <= 900);

    overlay.setAttribute("data-device", isMobile ? "mobile" : "desktop");

    const vv = window.visualViewport;
    overlay.style.setProperty("--da-vv-height", `${Math.round(vv ? vv.height : window.innerHeight)}px`);
    overlay.style.setProperty("--da-vv-top", `${Math.round(vv ? vv.offsetTop : 0)}px`);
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
            items: [
                {
                    id: "rv-demo-1",
                    title: "冷雾漫过站牌的第七分钟",
                    tag: "",
                    pinned: false,
                    expanded: true,
                    html: `
                    <div style="max-width:306px;margin:10px auto;padding:16px 18px;background:#161615;color:#ecebe6;border-radius:14px;font-family:'PingFang SC',sans-serif;border:1px solid rgba(255,255,255,0.1);">
                        <div style="display:flex;justify-content:space-between;font-family:monospace;font-size:10px;letter-spacing:1.4px;color:#8e8c85;margin-bottom:8px;">
                            <span>FRAME // 001A</span><span>04:12 AM</span>
                        </div>
                        <h4 style="margin:0 0 8px;font-family:'Songti SC',serif;font-size:15.5px;font-weight:600;color:#ffffff;">冷雾漫过站牌的第七分钟</h4>
                        <p style="margin:0;font-size:12.5px;line-height:1.8;color:#c7c5be;">
                            可在上方「⚙ 捕获规则」填入你自己使用的标签名开启自动收录；点击搜索框左侧的切换图标可自由切换列表与正方形橱窗视图。
                        </p>
                    </div>`,
                    createdAt: Date.now()
                }
            ]
        };
    }
    const s = extension_settings[extensionName];
    if (s.theme === "noir") s.theme = "night";
    if (s.theme === "mist") s.theme = "day";
    if (!THEME_META[s.theme]) s.theme = "night";
    if (s.viewLayout !== "grid" && s.viewLayout !== "list") s.viewLayout = "list";
    if (!s.heroBgs) {
        s.heroBgs = { ...DEFAULT_HERO_BGS };
        if (s.heroBg) s.heroBgs.night = s.heroBg;
    }
    if (typeof s.autoCapture !== "boolean") s.autoCapture = true;
    if (!Array.isArray(s.watchTags)) s.watchTags = [];
    if (!Array.isArray(s.detailKeywords)) s.detailKeywords = [];
    if (!Array.isArray(s.capturedHashes)) s.capturedHashes = [];
    return s;
}

function getHeroForTheme(settings, themeKey) {
    return (settings.heroBgs && settings.heroBgs[themeKey]) || DEFAULT_HERO_BGS[themeKey] || DEFAULT_HERO_BGS.day;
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
            const doc = iframe.contentDocument || iframe.contentWindow.document;
            if (!doc || !doc.body) return;
            const sync = () => {
                iframe.style.height = "auto";
                const h = Math.max(doc.documentElement.scrollHeight, doc.body.scrollHeight);
                if (h > 0) iframe.style.height = `${h + 6}px`;
            };
            sync();
            setTimeout(sync, 120);
            doc.addEventListener("toggle", () => { sync(); setTimeout(sync, 60); }, true);
            doc.addEventListener("click", () => setTimeout(sync, 80));
            if (window.ResizeObserver) new ResizeObserver(sync).observe(doc.body);
        } catch (e) {}
    };
    iframe.srcdoc = wrappedDoc;
}

function mountSquareSandboxHtml(iframe, rawHtml, onZoomClick) {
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
            const doc = iframe.contentDocument || iframe.contentWindow.document;
            if (!doc) return;
            const fitScale = () => {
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
            if (window.ResizeObserver) new ResizeObserver(fitScale).observe(iframe);

            if (typeof onZoomClick === "function") {
                doc.addEventListener("click", (ev) => {
                    if (ev.target.closest("summary, details, a, button, input")) return;
                    onZoomClick();
                });
            }
        } catch (e) {}
    };
    iframe.srcdoc = wrappedDoc;
}

let activeFilter = "ALL";
let editingId = null;

function openDarkroomViewer(item, codeLabel = "ARCHIVE") {
    $("#rv-vw-title").text(item.title || "无题底片");
    const cleanTag = (item.tag || "").trim();
    const tagPart = cleanTag ? ` // #${cleanTag}` : "";
    $("#rv-vw-meta").text(`${codeLabel}${tagPart} · ${formatCodeDate(item.createdAt)}`);
    mountSandboxHtml(document.getElementById("rv-vw-frame"), item.html);
    $("#rv-viewer-mask").addClass("open");
}

function renderFilterChips(items) {
    const bar = $("#rv-tag-scroll");
    const userTags = Array.from(new Set(items.map(i => (i.tag || "").trim()).filter(Boolean)));
    if (activeFilter !== "ALL" && !userTags.includes(activeFilter)) {
        activeFilter = "ALL";
    }
    bar.empty();

    if (userTags.length === 0) {
        bar.hide();
        return;
    }

    bar.css("display", "flex");
    const allChip = $(`<button class="rv-filter-chip ${activeFilter === "ALL" ? "active" : ""}">ALL // ${String(items.length).padStart(2, "0")}</button>`);
    allChip.on("click", () => {
        activeFilter = "ALL";
        renderStream($("#ins-search-input").val() || "");
    });
    bar.append(allChip);

    userTags.forEach(t => {
        const chip = $(`<button class="rv-filter-chip ${activeFilter === t ? "active" : ""}"></button>`);
        chip.text(`# ${t}`);
        chip.on("click", () => {
            activeFilter = t;
            renderStream($("#ins-search-input").val() || "");
        });
        bar.append(chip);
    });
}

function renderStream(keyword = "") {
    const settings = loadSettings();
    const rawItems = settings.items || [];
    const listEl = $("#rv-card-stream");
    const q = keyword.trim().toLowerCase();
    const isGrid = settings.viewLayout === "grid";

    const totalStr = String(rawItems.length).padStart(2, "0");
    const userTags = Array.from(new Set(rawItems.map(i => (i.tag || "").trim()).filter(Boolean)));
    const tagCountStr = String(userTags.length).padStart(2, "0");
    const pinCountStr = String(rawItems.filter(i => i.pinned).length).padStart(2, "0");

    $("#rv-hero-total").text(`RECORDS // ${totalStr}`);
    $("#rv-dock-count").text(`${totalStr} FRAMES`);
    $("#rv-m-total").text(totalStr);
    $("#rv-m-tags").text(tagCountStr);
    $("#rv-m-pins").text(pinCountStr);

    const anyExpanded = rawItems.some(i => i.expanded);
    $("#rv-fold-sub").text(anyExpanded ? "COLLAPSE ALL" : "EXPAND ALL");
    $("#rv-sort-sub").text(settings.sortOrder === "oldest" ? "OLDEST ↑" : "NEWEST ↓");

    $("#rv-view-list").toggleClass("active", !isGrid);
    $("#rv-view-grid").toggleClass("active", isGrid);

    renderFilterChips(rawItems);

    const sorted = [...rawItems].sort((a, b) => {
        if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
        return settings.sortOrder === "oldest"
            ? (a.createdAt || 0) - (b.createdAt || 0)
            : (b.createdAt || 0) - (a.createdAt || 0);
    });

    const filtered = sorted.filter(item => {
        const cleanTag = (item.tag || "").trim();
        const okTag = activeFilter === "ALL" || cleanTag === activeFilter;
        const okQ = !q ||
            (item.title || "").toLowerCase().includes(q) ||
            cleanTag.toLowerCase().includes(q);
        return okTag && okQ;
    });

    listEl.toggleClass("grid-mode", isGrid);
    listEl.empty();

    if (!filtered.length) {
        listEl.removeClass("grid-mode");
        listEl.html(`<div class="rv-empty">尚无匹配的梦境切片。<br><span style="font-size:11.5px;font-family:var(--rv-mono);">NO MATCHING FRAME IN VAULT</span></div>`);
        return;
    }

    filtered.forEach((item, idx) => {
        const serialNum = String(idx + 1).padStart(2, "0");
        const code = `FRAME.${String(rawItems.length - idx).padStart(3, "0")}`;
        const cleanTag = (item.tag || "").trim();

        const triggerEdit = () => {
            editingId = item.id;
            $("#rv-comp-mode-label").text(`EDIT FRAME // ${code}（可手动添加自定义标签）`);
            $("#rv-inp-title").val(item.title || "");
            $("#rv-inp-tag").val(cleanTag);
            $("#rv-inp-html").val(item.html || "");
            $("#rv-composer").addClass("open");
            $("#rv-tile-new").addClass("active");
        };

        if (isGrid) {
            const sq = $(`
                <div class="rv-square-item ${item.pinned ? "pinned" : ""}">
                    <div class="rv-sq-top">
                        <h4 class="rv-sq-title"></h4>
                        <div class="rv-sq-tools">
                            <button class="rv-act-icon pin-btn ${item.pinned ? "starred" : ""}" title="星标置顶">${item.pinned ? "★" : "☆"}</button>
                            <button class="rv-act-icon edit-btn" title="改名或手动加标签">✎</button>
                            <button class="rv-act-icon rv-act-del del-btn" title="移除底片">✕</button>
                        </div>
                    </div>
                    <div class="rv-sq-stage">
                        <iframe class="rv-sq-iframe" sandbox="allow-same-origin"></iframe>
                        <button type="button" class="rv-sq-zoom-btn" title="全幅放大精读">⤢ 放大显影</button>
                    </div>
                    ${cleanTag ? `<div class="rv-sq-tag-row"><span class="rv-pill-tag"></span></div>` : ""}
                </div>
            `);

            sq.find(".rv-sq-title").text(item.title || "无题底片").attr("title", item.title || "");
            if (cleanTag) sq.find(".rv-pill-tag").text(`# ${cleanTag}`);

            const doZoom = () => openDarkroomViewer(item, code);
            mountSquareSandboxHtml(sq.find("iframe")[0], item.html, doZoom);

            sq.find(".rv-sq-zoom-btn").on("click", (e) => {
                e.stopPropagation();
                doZoom();
            });
            sq.find(".rv-sq-stage").on("click", doZoom);

            sq.find(".pin-btn").on("click", (e) => {
                e.stopPropagation();
                item.pinned = !item.pinned;
                saveSettingsDebounced();
                renderStream($("#ins-search-input").val() || "");
            });
            sq.find(".edit-btn").on("click", (e) => {
                e.stopPropagation();
                triggerEdit();
            });
            sq.find(".del-btn").on("click", (e) => {
                e.stopPropagation();
                settings.items = settings.items.filter(x => x.id !== item.id);
                saveSettingsDebounced();
                renderStream($("#ins-search-input").val() || "");
            });

            listEl.append(sq);
            return;
        }

        const isExp = Boolean(item.expanded);
        const card = $(`
            <div class="rv-film-card ${isExp ? "expanded" : ""} ${item.pinned ? "pinned" : ""}">
                <div class="rv-card-head">
                    <div class="rv-index-spine">
                        <span class="rv-index-num">${serialNum}</span>
                        <span class="rv-index-sprocket">35MM</span>
                    </div>
                    <div class="rv-card-body-meta">
                        <div class="rv-card-eyebrow">
                            <span class="rv-frame-code">${code}</span>
                            ${cleanTag ? `<span class="rv-pill-tag"></span>` : ""}
                            ${item.pinned ? `<span class="rv-pin-badge">PINNED</span>` : ""}
                        </div>
                        <h4 class="rv-card-title"></h4>
                        <div class="rv-card-subline">
                            <span>${formatCodeDate(item.createdAt)}</span>
                        </div>
                    </div>
                    <div class="rv-card-actions">
                        <button class="rv-act-icon pin-btn ${item.pinned ? "starred" : ""}" title="星标置顶">${item.pinned ? "★" : "☆"}</button>
                        <button class="rv-act-icon edit-btn" title="改名或手动加标签">✎</button>
                        <button class="rv-act-pill view-btn" title="全幅精读">▶ 显影</button>
                        <button class="rv-act-icon rv-act-del del-btn" title="移除底片">✕</button>
                    </div>
                </div>
                <div class="rv-sandbox-box">
                    <iframe class="ins-html-frame" sandbox="allow-same-origin" scrolling="no"></iframe>
                </div>
            </div>
        `);

        if (cleanTag) card.find(".rv-pill-tag").text(`# ${cleanTag}`);
        card.find(".rv-card-title").text(item.title || "无题底片");

        const iframe = card.find("iframe")[0];
        if (isExp) mountSandboxHtml(iframe, item.html);

        card.find(".rv-card-head").on("click", (e) => {
            if ($(e.target).closest(".rv-card-actions").length) return;
            item.expanded = !item.expanded;
            card.toggleClass("expanded", item.expanded);
            if (item.expanded && !iframe.srcdoc) mountSandboxHtml(iframe, item.html);
            saveSettingsDebounced();
        });

        card.find(".pin-btn").on("click", (e) => {
            e.stopPropagation();
            item.pinned = !item.pinned;
            saveSettingsDebounced();
            renderStream($("#ins-search-input").val() || "");
        });

        card.find(".edit-btn").on("click", (e) => {
            e.stopPropagation();
            triggerEdit();
        });

        card.find(".view-btn").on("click", (e) => {
            e.stopPropagation();
            openDarkroomViewer(item, code);
        });

        card.find(".del-btn").on("click", (e) => {
            e.stopPropagation();
            settings.items = settings.items.filter(x => x.id !== item.id);
            saveSettingsDebounced();
            renderStream($("#ins-search-input").val() || "");
        });

        listEl.append(card);
    });
}

function injectModal() {
    if ($("#ins-theater-overlay").length) return;
    const settings = loadSettings();
    const curTheme = settings.theme || "night";

    const themeOptionsHtml = Object.entries(THEME_META).map(([k, v]) => `
        <button class="rv-theme-option ${k === curTheme ? "selected" : ""}" data-t="${k}">
            <span class="rv-opt-left"><span>${v.icon}</span><span>${v.label}</span></span>
            <span class="rv-opt-check">✓</span>
        </button>
    `).join("");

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
                    <button class="da-upd-btn" id="da-upd-later">稍后再说</button>
                    <button class="da-upd-btn primary" id="da-upd-confirm">✦ 立即更新并刷新</button>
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
                            <button class="rv-mini-pill-btn" id="rv-theme-trigger" title="选择界面视觉主题">
                                <span id="rv-theme-txt">${THEME_META[curTheme].short}</span>
                                <span class="rv-theme-caret">▾</span>
                            </button>
                            <div class="rv-theme-menu" id="rv-theme-menu">
                                ${themeOptionsHtml}
                            </div>
                        </div>
                        <button class="rv-icon-circle" id="ins-close-modal" title="关闭">✕</button>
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
                        <button class="rv-console-tile" id="rv-tile-new">
                            <div class="rv-tile-top"><span>01 // INPUT</span><span>＋</span></div>
                            <div class="rv-tile-title">手动显影</div>
                            <div class="rv-tile-sub">PASTE HTML</div>
                        </button>
                        <button class="rv-console-tile" id="rv-tile-fold">
                            <div class="rv-tile-top"><span>02 // VIEW</span><span>⇕</span></div>
                            <div class="rv-tile-title">全部展收</div>
                            <div class="rv-tile-sub" id="rv-fold-sub">EXPAND ALL</div>
                        </button>
                        <button class="rv-console-tile" id="rv-tile-sort">
                            <div class="rv-tile-top"><span>03 // ORDER</span><span>⇅</span></div>
                            <div class="rv-tile-title">时间轴序</div>
                            <div class="rv-tile-sub" id="rv-sort-sub">NEWEST ↓</div>
                        </button>
                        <button class="rv-console-tile" id="rv-tile-export">
                            <div class="rv-tile-top"><span>04 // VAULT</span><span>⤓</span></div>
                            <div class="rv-tile-title">导出备份</div>
                            <div class="rv-tile-sub">JSON ARCHIVE</div>
                        </button>
                    </div>

                    <div class="rv-composer-drawer" id="rv-composer">
                        <div class="rv-composer-head">
                            <span id="rv-comp-mode-label">MANUAL DEVELOPER // 手动录入或编辑底片</span>
                            <button class="rv-act-icon" id="rv-comp-cancel">✕</button>
                        </div>
                        <div class="rv-composer-row">
                            <input type="text" id="rv-inp-title" class="rv-input-field" placeholder="标题（留空则自动采用 HTML 内置标题）" />
                            <input type="text" id="rv-inp-tag" class="rv-input-field" placeholder="自定义标签（选填，默认不加任何标签）" />
                        </div>
                        <textarea id="rv-inp-html" class="rv-textarea-field" placeholder="在此粘贴完整的 HTML 代码片段（支持带 <style> 的任意排版）..."></textarea>
                        <div class="rv-composer-foot">
                            <button class="rv-roam-btn" id="rv-comp-save">✦ 显影留存</button>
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
                            <button class="rv-roam-btn" id="rv-btn-tuner" title="设置自动识别规则">⚙ 捕获规则</button>
                            <button class="rv-roam-btn" id="rv-btn-import" title="从 JSON 备份恢复底片">⤒ 导入</button>
                            <input type="file" id="rv-import-file" accept=".json,application/json" style="display:none;" />
                            <button class="rv-roam-btn" id="rv-btn-random">✦ 随机漫游</button>
                        </div>
                    </div>

                    <div class="rv-tuner-drawer" id="rv-tuner-drawer">
                        <div class="rv-tuner-head">
                            <div class="rv-tuner-title-group">
                                <span class="rv-tuner-eyebrow">TAG SNIFFER // 自动捕获规则（由你自由定义）</span>
                                <span class="rv-tuner-desc">按你自己使用的预设格式填写即可；捕获后直接采用 HTML 内置标题，绝不自动乱加分类标签</span>
                            </div>
                            <div class="rv-tuner-controls">
                                <button class="rv-auto-switch ${settings.autoCapture !== false ? "on" : ""}" id="rv-auto-switch">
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
                            <span class="rv-tuner-tip">说明：两种方式任选你用到的填写即可，敲回车生成胶囊；点击右侧可扫描当前聊天</span>
                            <button class="rv-roam-btn" id="rv-btn-scan-chat">⟳ 扫描当前聊天</button>
                        </div>
                    </div>

                    <div class="rv-deck-bar">
                        <div class="rv-switch-group">
                            <button class="rv-switch-btn active" data-tab="favorites">已显影底片</button>
                            <button class="rv-switch-btn" data-tab="worldbook">世界书静默舱</button>
                        </div>
                        <div class="rv-deck-right" id="rv-search-wrap">
                            <div class="rv-layout-toggle" title="切换保留方式：列表展开式 / 正方形双列橱窗式">
                                <button class="rv-layout-btn ${settings.viewLayout !== "grid" ? "active" : ""}" id="rv-view-list" title="列表展开式（默认）">
                                    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round">
                                        <line x1="2.5" y1="4" x2="13.5" y2="4"/>
                                        <line x1="2.5" y1="8" x2="13.5" y2="8"/>
                                        <line x1="2.5" y1="12" x2="13.5" y2="12"/>
                                    </svg>
                                </button>
                                <button class="rv-layout-btn ${settings.viewLayout === "grid" ? "active" : ""}" id="rv-view-grid" title="正方形双列橱窗式">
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
                        <span class="rv-cap-status" id="rv-dock-msg">大梦初醒已就绪 · 支持列表与正方橱窗双视图切换</span>
                    </div>
                    <span class="rv-cap-right" id="rv-dock-count">00 FRAMES</span>
                </div>

                <div class="rv-viewer-mask" id="rv-viewer-mask">
                    <div class="rv-viewer-dialog">
                        <div class="rv-viewer-head">
                            <div>
                                <div style="font-family:var(--rv-serif);font-size:16px;font-weight:600;" id="rv-vw-title"></div>
                                <div style="font-family:var(--rv-mono);font-size:10.5px;color:var(--rv-ink-muted);" id="rv-vw-meta"></div>
                            </div>
                            <button class="rv-icon-circle" id="rv-vw-close">✕</button>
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
    $("#rv-poetic-quote").text(settings.heroQuote || "所有未曾惊动白昼的吉光片羽，都在这页旧梦里静默显影。");

    syncDeviceAndViewport();
    window.addEventListener("resize", syncDeviceAndViewport);
    if (window.visualViewport) {
        window.visualViewport.addEventListener("resize", syncDeviceAndViewport);
        window.visualViewport.addEventListener("scroll", syncDeviceAndViewport);
    }

    const closeModal = () => {
        $("#rv-theme-wrap").removeClass("open");
        $("#ins-theater-overlay").removeClass("active");
    };
    $("#ins-close-modal").on("click", closeModal);
    $("#ins-theater-overlay").on("click", function (e) {
        if (e.target === this) closeModal();
    });

    $("#da-upd-later").on("click", () => $("#da-update-center-mask").removeClass("open"));

    $("#rv-view-list").on("click", () => {
        settings.viewLayout = "list";
        saveSettingsDebounced();
        renderStream($("#ins-search-input").val() || "");
    });
    $("#rv-view-grid").on("click", () => {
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
        if ($(e.target).closest("#rv-poetic-quote").length || e.target.id === "rv-bg-file") return;
        $("#rv-bg-file").trigger("click");
    });

    $("#rv-poetic-quote").on("keydown", function (e) {
        if (e.key === "Enter") {
            e.preventDefault();
            this.blur();
        }
    }).on("blur", function () {
        const txt = ($(this).text() || "").trim() || "所有未曾惊动白昼的吉光片羽，都在这页旧梦里静默显影。";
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
            $("#rv-comp-mode-label").text("MANUAL DEVELOPER // 手动录入底片（标签选填，默认留空）");
            $("#rv-inp-title, #rv-inp-tag, #rv-inp-html").val("");
            $("#rv-composer").addClass("open");
            $("#rv-tile-new").addClass("active");
        }
    });
    $("#rv-comp-cancel").on("click", closeComposer);

    $("#rv-tile-fold").on("click", () => {
        const anyExp = (settings.items || []).some(i => i.expanded);
        (settings.items || []).forEach(i => { i.expanded = !anyExp; });
        saveSettingsDebounced();
        renderStream($("#ins-search-input").val() || "");
    });

    $("#rv-tile-sort").on("click", () => {
        settings.sortOrder = settings.sortOrder === "oldest" ? "newest" : "oldest";
        saveSettingsDebounced();
        renderStream($("#ins-search-input").val() || "");
    });

    $("#rv-tile-export").on("click", () => {
        const payload = JSON.stringify(settings.items || [], null, 2);
        const blob = new Blob([payload], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `dream-awaken-backup-${formatCodeDate(Date.now())}.json`;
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
                    settings.items = [...parsed, ...(settings.items || [])];
                    saveSettingsDebounced();
                    renderStream();
                }
            } catch (err) {}
        };
        reader.readAsText(file);
        e.target.value = "";
    });

    $("#rv-btn-random").on("click", () => {
        const arr = settings.items || [];
        if (!arr.length) return;
        const pick = arr[Math.floor(Math.random() * arr.length)];
        openDarkroomViewer(pick, "RANDOM ROAM");
    });

    $(".rv-switch-btn").on("click", function () {
        $(".rv-switch-btn").removeClass("active");
        $(this).addClass("active");
        const tab = $(this).data("tab");
        $("#ins-tab-favorites").toggle(tab === "favorites");
        $("#rv-search-wrap").css("display", tab === "favorites" ? "flex" : "none");
        $("#ins-tab-worldbook").toggle(tab === "worldbook");
    });

    $("#rv-vw-close").on("click", () => $("#rv-viewer-mask").removeClass("open"));
    $("#rv-viewer-mask").on("click", function (e) {
        if (e.target === this) $(this).removeClass("open");
    });

    $("#ins-search-input").on("input", function () {
        renderStream($(this).val());
    });
}

// ================= 开屏自动检查 GitHub 更新 + 屏幕正中央一键更新并自动刷新 =================
function compareSemver(vRemote, vLocal) {
    const a = String(vRemote || "0").replace(/^v/i, "").split(".").map(n => parseInt(n, 10) || 0);
    const b = String(vLocal || "0").replace(/^v/i, "").split(".").map(n => parseInt(n, 10) || 0);
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
        const diff = (a[i] || 0) - (b[i] || 0);
        if (diff !== 0) return diff;
    }
    return 0;
}

function parseGithubRawManifestUrls(homePage) {
    if (!homePage || typeof homePage !== "string" || homePage.includes("你的")) return [];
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

    const headers = typeof getRequestHeaders === "function"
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
        // 若用户在本地直接建文件夹而非通过 Git 克隆安装，给出友好引导并照样提供刷新
        btn.prop("disabled", false).text("立即刷新页面");
        $("#da-upd-desc").text("提示：若你不是通过酒馆 Git 链接安装的，请先在扩展面板点一次更新；若已同步文件，直接点下方按钮即可刷新生效。");
        btn.off("click").on("click", () => window.location.reload());
    }
}

async function checkExtensionUpdateOnBoot() {
    try {
        const localUrl = new URL("manifest.json", CURRENT_EXT_DIR_URL).href + `?t=${Date.now()}`;
        const localResp = await fetch(localUrl);
        if (!localResp.ok) return;
        const localManifest = await localResp.json();
        const localVer = localManifest.version || "1.0.0";

        const rawUrls = parseGithubRawManifestUrls(localManifest.homePage || "");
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
            // 有新版本：直接在酒馆屏幕正中央弹出高定更新弹窗！
            $("#da-upd-old").text(`v${localVer.replace(/^v/i, "")}`);
            $("#da-upd-new").text(`v${remoteVer.replace(/^v/i, "")}`);
            $("#da-upd-confirm").off("click").on("click", performOneClickExtensionUpdate);
            $("#da-update-center-mask").addClass("open");
        } else {
            // 已是最新版：顶部浮现轻巧的检查完毕胶囊，2.6 秒后自动收起
            $("#da-check-toast-sub").text(`当前 v${localVer.replace(/^v/i, "")} 已是最新版`);
            const toast = $("#da-check-toast");
            toast.addClass("show");
            setTimeout(() => toast.removeClass("show"), 2600);
        }
    } catch (err) {
        // 离线或网络波动时静默跳过，绝不影响酒馆正常使用
    }
}

// ================= 核心嗅探引擎 =================
function extractSnippetsFromMessage(rawText, settings) {
    const results = [];
    if (!rawText || typeof rawText !== "string") return results;

    const cleaned = rawText.replace(/```(?:html|xml)?\s*([\s\S]*?)```/gi, "$1");

    (settings.watchTags || []).forEach(rawTag => {
        const tag = String(rawTag || "").trim();
        if (!tag) return;
        const safe = tag.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        const reg = new RegExp(`<${safe}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${safe}>`, "gi");
        let m;
        while ((m = reg.exec(cleaned)) !== null) {
            const inner = (m[1] || "").trim();
            if (inner) results.push({ html: inner });
        }
    });

    const kws = (settings.detailKeywords || []).map(k => String(k || "").trim()).filter(Boolean);
    if (kws.length) {
        const detReg = /<details(?:\s[^>]*)?>[\s\S]*?<\/details>/gi;
        let dm;
        while ((dm = detReg.exec(cleaned)) !== null) {
            const block = dm[0].trim();
            if (results.some(r => r.html.includes(block))) continue;
            const sumMatch = block.match(/<summary(?:\s[^>]*)?>([\s\S]*?)<\/summary>/i);
            const sumText = sumMatch ? sumMatch[1].replace(/<[^>]+>/g, "").trim() : "";
            const hit = kws.find(kw => sumText.toLowerCase().includes(kw.toLowerCase()));
            if (hit) results.push({ html: block });
        }
    }
    return results;
}

function deriveSmartTitle(html) {
    const tmp = document.createElement("div");
    tmp.innerHTML = html;
    tmp.querySelectorAll("style, script, pre, svg").forEach(n => n.remove());

    const heading = tmp.querySelector("h1, h2, h3, h4, h5, strong, b, summary");
    if (heading && heading.textContent.trim()) {
        return heading.textContent.trim().replace(/^[▸▶•·\s]+/, "").slice(0, 32);
    }
    const candidates = Array.from(tmp.querySelectorAll("span, div, p"));
    for (const el of candidates) {
        if (el.children.length > 0) continue;
        const txt = (el.textContent || "").trim();
        if (!txt || txt.length < 2) continue;
        if (/^\d{1,2}[:月./]\d{1,2}/.test(txt)) continue;
        return txt.slice(0, 32);
    }
    return (tmp.textContent || "").trim().replace(/\s+/g, " ").slice(0, 28) || "未命名小剧场";
}

function makeSnippetHash(html) {
    const str = html.replace(/\s+/g, "");
    let h = 5381;
    for (let i = 0; i < str.length; i++) h = ((h << 5) + h) ^ str.charCodeAt(i);
    return "h_" + (h >>> 0).toString(36) + "_" + str.length;
}

function scanSingleChatMessage(msgObj, notify = true) {
    const settings = loadSettings();
    if (!msgObj || !msgObj.mes) return 0;

    const found = extractSnippetsFromMessage(msgObj.mes, settings);
    if (!found.length) return 0;

    let addedCount = 0;
    found.forEach(f => {
        const hash = makeSnippetHash(f.html);
        if (settings.capturedHashes.includes(hash) || (settings.items || []).some(i => i.html === f.html)) {
            return;
        }
        settings.items.unshift({
            id: "rv-" + Date.now() + "-" + Math.random().toString(36).slice(2, 6),
            title: deriveSmartTitle(f.html),
            tag: "",
            pinned: false,
            expanded: true,
            html: f.html,
            createdAt: Date.now()
        });
        settings.capturedHashes.push(hash);
        if (settings.capturedHashes.length > 500) settings.capturedHashes.shift();
        addedCount++;
    });

    if (addedCount > 0) {
        saveSettingsDebounced();
        if ($("#ins-theater-overlay").hasClass("active")) {
            renderStream($("#ins-search-input").val() || "");
        }
        if (notify && window.toastr) {
            toastr.success(`已自动收入 ${addedCount} 篇小剧场至「大梦初醒」`);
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
                const pill = $(`<span class="rv-token-pill"><span class="t-txt"></span><button class="rv-token-del" title="移除">×</button></span>`);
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
        renderWell("#rv-well-details", "detailKeywords", "#rv-add-det-inp", false);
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
            if ((e.key === "Enter" || e.key === "," || e.key === "，") && clean) {
                e.preventDefault();
                if (!settings[arrKey].includes(clean)) {
                    settings[arrKey].push(clean);
                    saveSettingsDebounced();
                }
                $(this).val("");
                renderChipsUI();
            } else if (e.key === "Backspace" && !$(this).val() && settings[arrKey].length) {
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
        $("#rv-auto-txt").text(settings.autoCapture ? "AUTO · ON" : "AUTO · OFF");
        saveSettingsDebounced();
    });

    $("#rv-btn-scan-chat").on("click", () => {
        if (!(settings.watchTags || []).length && !(settings.detailKeywords || []).length) {
            $("#rv-dock-msg").text("请先在上方输入框添加至少一个你要识别的标签或标题词");
            if (window.toastr) toastr.warning("请先填写你要识别的标签名");
            return;
        }
        const ctx = getContext();
        const chat = (ctx && ctx.chat) || [];
        let totalAdded = 0;
        chat.forEach(msg => {
            totalAdded += scanSingleChatMessage(msg, false);
        });
        renderStream($("#ins-search-input").val() || "");
        $("#rv-dock-msg").text(totalAdded > 0 ? `扫描完毕：新收录 ${totalAdded} 张剧场底片` : "扫描完毕：当前聊天暂无未收录的匹配片段");
        if (window.toastr) toastr.info(totalAdded > 0 ? `新收录 ${totalAdded} 篇小剧场` : "暂无新的匹配片段");
    });

    $("#rv-comp-save").off("click").on("click", () => {
        const rawHtml = ($("#rv-inp-html").val() || "").trim();
        if (!rawHtml) {
            $("#rv-dock-msg").text("请先贴入需要显影的 HTML 内容");
            return;
        }
        const extracted = extractSnippetsFromMessage(rawHtml, settings);
        const finalHtml = extracted.length ? extracted[0].html : rawHtml;

        const title = ($("#rv-inp-title").val() || "").trim() || deriveSmartTitle(finalHtml);
        const tag = ($("#rv-inp-tag").val() || "").trim();

        if (editingId) {
            const target = settings.items.find(i => i.id === editingId);
            if (target) { target.title = title; target.tag = tag; target.html = finalHtml; }
        } else {
            settings.items.unshift({
                id: "rv-" + Date.now(),
                title,
                tag,
                pinned: false,
                expanded: true,
                html: finalHtml,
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
            const idx = typeof messageId === "number" ? messageId : chat.length - 1;
            const msg = chat[idx];
            if (msg && !msg.is_user) {
                scanSingleChatMessage(msg, true);
            }
        };
        ctx.eventSource.on(ctx.event_types.MESSAGE_RECEIVED, onMessageEvent);
        if (ctx.event_types.MESSAGE_UPDATED) {
            ctx.eventSource.on(ctx.event_types.MESSAGE_UPDATED, onMessageEvent);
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
        $("#ins-search-input").val("");
        activeFilter = "ALL";
        renderStream();
        $("#ins-theater-overlay").addClass("active");
    };

    $("#ins-open-btn").off("click").on("click", openDreamAwaken);
    $("#ins-magic-menu-item").off("click").on("click", function () {
        $("#extensionsMenu").hide();
        openDreamAwaken();
    });
});
