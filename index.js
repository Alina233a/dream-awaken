import { getContext, extension_settings } from "../../../extensions.js";
import { saveSettingsDebounced } from "../../../../script.js";

const extensionName = "dream-awaken";

const DEFAULT_HERO_BG =
    "https://images.unsplash.com/photo-1518709268805-4e9042af9f23?auto=format&fit=crop&w=1200&q=80";

function formatCodeDate(ts) {
    const d = ts ? new Date(ts) : new Date();
    return `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, "0")}.${String(d.getDate()).padStart(2, "0")}`;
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
            theme: "noir",
            heroBg: DEFAULT_HERO_BG,
            sortOrder: "newest",
            items: [
                {
                    id: "rv-1",
                    title: "破晓前的月台与末班电车",
                    tag: "银盐切片",
                    sourceNote: "SCENE // 35MM",
                    pinned: true,
                    expanded: true,
                    html: `
                    <div style="padding:18px 20px;background:#161615;color:#ecebe6;border-radius:14px;font-family:'PingFang SC',sans-serif;border:1px solid rgba(255,255,255,0.1);">
                        <div style="display:flex;justify-content:space-between;font-family:monospace;font-size:10px;letter-spacing:1.6px;color:#8e8c85;margin-bottom:10px;">
                            <span>FRAME // 001A · 35MM</span><span>04:12 AM</span>
                        </div>
                        <h4 style="margin:0 0 8px;font-family:'Songti SC',serif;font-size:16px;font-weight:600;color:#ffffff;letter-spacing:0.8px;">冷雾漫过站牌的第七分钟</h4>
                        <p style="margin:0 0 12px;font-size:13px;line-height:1.85;color:#c7c5be;">
                            耳机里漏出一点微弱的钢琴尾音，大衣领口挡住从铁轨尽头吹来的穿堂风。所有收藏进来的 HTML 剧场，都在独立沙盒里无损显影。
                        </p>
                        <div style="padding-top:9px;border-top:1px dashed rgba(255,255,255,0.14);display:flex;justify-content:space-between;font-family:monospace;font-size:10.5px;color:#8e8c85;">
                            <span>ISOLATED SANDBOX</span><span>REVERIE ARCHIVE</span>
                        </div>
                    </div>`,
                    createdAt: Date.now()
                },
                {
                    id: "rv-2",
                    title: "凌晨三点的语音备忘录",
                    tag: "私密频段",
                    sourceNote: "VOICE MEMO",
                    pinned: false,
                    expanded: false,
                    html: `
                    <div style="padding:15px;background:#f5f5f3;border:1px solid #e2e1dc;border-radius:14px;font-family:-apple-system,'PingFang SC',sans-serif;font-size:13px;color:#1b1b1a;">
                        <div style="font-family:monospace;font-size:10px;color:#8b8982;margin-bottom:10px;text-align:center;">RECORDING · 00:47" · |||l||l|l||</div>
                        <div style="background:#ffffff;padding:10px 13px;border-radius:13px 13px 13px 3px;max-width:84%;margin-bottom:8px;border:1px solid #e7e6e1;">刚才做了个梦，醒来第一反应是把这段对话留下来。</div>
                        <div style="background:#181817;color:#f5f4f0;padding:10px 13px;border-radius:13px 13px 3px 13px;max-width:84%;margin-left:auto;">已经收进暗房底片匣了。</div>
                    </div>`,
                    createdAt: Date.now() - 86400000
                }
            ]
        };
    }
    return extension_settings[extensionName];
}

function mountSandboxHtml(iframe, rawHtml) {
    const wrappedDoc = `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<style>
    *, *::before, *::after { box-sizing: border-box; }
    html, body { margin: 0; padding: 0; width: 100%; background: transparent; overflow-x: auto; overflow-y: hidden; word-break: break-word; }
    img, video, table { max-width: 100% !important; }
</style>
</head>
<body>${rawHtml || ""}</body>
</html>`;

    iframe.onload = () => {
        try {
            const doc = iframe.contentDocument || iframe.contentWindow.document;
            if (!doc || !doc.body) return;
            const sync = () => {
                const h = Math.max(doc.documentElement.scrollHeight, doc.body.scrollHeight);
                if (h > 0) iframe.style.height = `${h + 4}px`;
            };
            sync();
            setTimeout(sync, 120);
            if (window.ResizeObserver) new ResizeObserver(sync).observe(doc.body);
        } catch (e) {}
    };
    iframe.srcdoc = wrappedDoc;
}

let activeFilter = "ALL";
let editingId = null;

function openDarkroomViewer(item, codeLabel = "ARCHIVE") {
    $("#rv-vw-title").text(item.title || "无题底片");
    $("#rv-vw-meta").text(`${codeLabel} // ${item.tag || "切片"} · ${formatCodeDate(item.createdAt)}`);
    mountSandboxHtml(document.getElementById("rv-vw-frame"), item.html);
    $("#rv-viewer-mask").addClass("open");
}

function renderFilterChips(items) {
    const bar = $("#rv-tag-scroll");
    const tags = Array.from(new Set(items.map(i => i.tag || "未分类")));
    bar.empty();

    const allChip = $(`<button class="rv-filter-chip ${activeFilter === "ALL" ? "active" : ""}">ALL // ${String(items.length).padStart(2, "0")}</button>`);
    allChip.on("click", () => {
        activeFilter = "ALL";
        renderStream($("#ins-search-input").val() || "");
    });
    bar.append(allChip);

    tags.forEach(t => {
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

    // 统计面板更新
    const totalStr = String(rawItems.length).padStart(2, "0");
    const tagCountStr = String(new Set(rawItems.map(i => i.tag || "未分类")).size).padStart(2, "0");
    const pinCountStr = String(rawItems.filter(i => i.pinned).length).padStart(2, "0");

    $("#rv-hero-total").text(`RECORDS // ${totalStr}`);
    $("#rv-dock-count").text(`${totalStr} FRAMES`);
    $("#rv-m-total").text(totalStr);
    $("#rv-m-tags").text(tagCountStr);
    $("#rv-m-pins").text(pinCountStr);

    const anyExpanded = rawItems.some(i => i.expanded);
    $("#rv-fold-sub").text(anyExpanded ? "COLLAPSE ALL" : "EXPAND ALL");
    $("#rv-sort-sub").text(settings.sortOrder === "oldest" ? "OLDEST ↑" : "NEWEST ↓");

    renderFilterChips(rawItems);

    // 置顶优先 + 时间排序
    const sorted = [...rawItems].sort((a, b) => {
        if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
        return settings.sortOrder === "oldest"
            ? (a.createdAt || 0) - (b.createdAt || 0)
            : (b.createdAt || 0) - (a.createdAt || 0);
    });

    const filtered = sorted.filter(item => {
        const okTag = activeFilter === "ALL" || (item.tag || "未分类") === activeFilter;
        const okQ = !q ||
            (item.title || "").toLowerCase().includes(q) ||
            (item.tag || "").toLowerCase().includes(q) ||
            (item.sourceNote || "").toLowerCase().includes(q);
        return okTag && okQ;
    });

    listEl.empty();

    if (!filtered.length) {
        listEl.html(`<div class="rv-empty">暗房尚无匹配的银盐切片。<br><span style="font-size:11.5px;font-family:var(--rv-mono);">NO MATCHING FRAME IN VAULT</span></div>`);
        return;
    }

    filtered.forEach((item, idx) => {
        const serialNum = String(idx + 1).padStart(2, "0");
        const code = `FRAME.${String(rawItems.length - idx).padStart(3, "0")}`;
        const isExp = Boolean(item.expanded);
        const noteLabel = item.sourceNote || item.charName || "HTML FRAGMENT";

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
                            <span class="rv-pill-tag"></span>
                            ${item.pinned ? `<span class="rv-pin-badge">PINNED</span>` : ""}
                        </div>
                        <h4 class="rv-card-title"></h4>
                        <div class="rv-card-subline">
                            <span class="rv-note"></span>
                            <span>//</span>
                            <span>${formatCodeDate(item.createdAt)}</span>
                        </div>
                    </div>
                    <div class="rv-card-actions">
                        <button class="rv-act-icon pin-btn ${item.pinned ? "starred" : ""}" title="星标置顶">${item.pinned ? "★" : "☆"}</button>
                        <button class="rv-act-icon edit-btn" title="编辑底片">✎</button>
                        <button class="rv-act-pill view-btn" title="暗房全幅精读">▶ 显影</button>
                        <button class="rv-act-icon rv-act-del del-btn" title="移除底片">✕</button>
                    </div>
                </div>
                <div class="rv-sandbox-box">
                    <iframe class="ins-html-frame" sandbox="allow-same-origin" scrolling="no"></iframe>
                </div>
            </div>
        `);

        card.find(".rv-pill-tag").text(item.tag || "切片");
        card.find(".rv-card-title").text(item.title || "无题底片");
        card.find(".rv-note").text(noteLabel);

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
            editingId = item.id;
            $("#rv-comp-mode-label").text(`EDIT FRAME // ${code}`);
            $("#rv-inp-title").val(item.title || "");
            $("#rv-inp-tag").val(item.tag || "");
            $("#rv-inp-html").val(item.html || "");
            $("#rv-composer").addClass("open");
            $("#rv-tile-new").addClass("active");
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

    const modalHtml = `
        <div id="ins-theater-overlay" data-theme="${settings.theme || "noir"}">
            <div class="rv-frame">
                <!-- 1. 顶部精密状态栏 -->
                <div class="rv-topbar">
                    <div class="rv-signal-left">
                        <span class="rv-live-pill"><span class="rv-live-dot"></span>DARKROOM</span>
                        <span class="rv-coord-text">31°14'N · DREAM AWAKEN</span>
                    </div>
                    <div class="rv-top-actions">
                        <button class="rv-mini-pill-btn" id="rv-theme-btn" title="切换冷雾白昼 / 暗夜银盐">
                            <span id="rv-theme-txt">${settings.theme === "noir" ? "◐ NOIR" : "◑ MIST"}</span>
                        </button>
                        <button class="rv-icon-circle" id="ins-close-modal" title="关闭">✕</button>
                    </div>
                </div>

                <div class="rv-scroll">
                    <!-- 2. 银盐主视觉画报 -->
                    <div class="rv-editorial-hero">
                        <img id="rv-hero-img" class="rv-hero-backdrop" src="${settings.heroBg || DEFAULT_HERO_BG}" alt="" />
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
                                <span class="rv-serial-tag">SILVER HALIDE // OBSERVATORY</span>
                                <button class="rv-upload-chip" id="rv-change-bg">更换银盐底图</button>
                                <input type="file" id="rv-bg-file" accept="image/*" style="display:none;" />
                            </div>

                            <div class="rv-hero-main">
                                <h1 class="rv-en-display">Dream Awaken.</h1>
                                <div class="rv-cn-title-row">
                                    <span class="rv-cn-title">大梦初醒</span>
                                    <span class="rv-hz-meta">// ARCHIVE EDITION</span>
                                </div>
                                <p class="rv-poetic-line">所有未曾惊动白昼的吉光片羽，都在这卷银盐底片里静默显影。</p>
                            </div>

                            <div class="rv-hero-bottom-telemetry">
                                <span id="rv-hero-total">RECORDS // 00</span>
                                <span>SANDBOX ISOLATED · 35MM</span>
                            </div>
                        </div>
                    </div>

                    <!-- 3. 实用暗房四格控制台（手动显影 / 一键展收 / 排序 / 备份导出） -->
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

                    <!-- 手动录入 / 编辑 HTML 抽屉 -->
                    <div class="rv-composer-drawer" id="rv-composer">
                        <div class="rv-composer-head">
                            <span id="rv-comp-mode-label">MANUAL DEVELOPER // 手动录入 HTML 切片</span>
                            <button class="rv-act-icon" id="rv-comp-cancel">✕</button>
                        </div>
                        <div class="rv-composer-row">
                            <input type="text" id="rv-inp-title" class="rv-input-field" placeholder="底片标题（如：雨夜急诊室走廊）" />
                            <input type="text" id="rv-inp-tag" class="rv-input-field" placeholder="分类频段（如：小剧场 / 书信）" />
                        </div>
                        <textarea id="rv-inp-html" class="rv-textarea-field" placeholder="在此粘贴完整的 HTML 代码片段（支持带 <style> 的任意花哨排版）..."></textarea>
                        <div class="rv-composer-foot">
                            <button class="rv-roam-btn" id="rv-comp-save">✦ 显影留存</button>
                        </div>
                    </div>

                    <!-- 馆藏实时遥测 + 随机漫游 & 导入备份 -->
                    <div class="rv-telemetry-bar">
                        <div class="rv-metrics-group">
                            <span class="rv-metric-item">FRAMES <b id="rv-m-total">00</b></span>
                            <span class="rv-metric-sep">/</span>
                            <span class="rv-metric-item">TAGS <b id="rv-m-tags">00</b></span>
                            <span class="rv-metric-sep">/</span>
                            <span class="rv-metric-item">PINNED <b id="rv-m-pins">00</b></span>
                        </div>
                        <div class="rv-roam-actions">
                            <button class="rv-roam-btn" id="rv-btn-import" title="从 JSON 备份恢复底片">⤒ 导入</button>
                            <input type="file" id="rv-import-file" accept=".json,application/json" style="display:none;" />
                            <button class="rv-roam-btn" id="rv-btn-random">✦ 随机漫游</button>
                        </div>
                    </div>

                    <!-- 4. 分区切换与搜索 -->
                    <div class="rv-deck-bar">
                        <div class="rv-switch-group">
                            <button class="rv-switch-btn active" data-tab="favorites">已显影底片</button>
                            <button class="rv-switch-btn" data-tab="worldbook">世界书静默舱</button>
                        </div>
                        <div class="rv-search-pill" id="rv-search-wrap">
                            <span class="rv-search-ico">⌕</span>
                            <input type="text" id="ins-search-input" placeholder="检索底片标题或标签频段..." />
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

                <!-- 6. 底部悬浮状态舱 -->
                <div class="rv-bottom-capsule">
                    <div class="rv-cap-left">
                        <span class="rv-cap-badge">SANDBOX · ON</span>
                        <span class="rv-cap-status" id="rv-dock-msg">暗房就绪 · 点击卡片可原位展开显影</span>
                    </div>
                    <span class="rv-cap-right" id="rv-dock-count">00 FRAMES</span>
                </div>

                <!-- 7. 暗房独立观片窗 -->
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

    syncDeviceAndViewport();
    window.addEventListener("resize", syncDeviceAndViewport);
    if (window.visualViewport) {
        window.visualViewport.addEventListener("resize", syncDeviceAndViewport);
        window.visualViewport.addEventListener("scroll", syncDeviceAndViewport);
    }

    const closeModal = () => $("#ins-theater-overlay").removeClass("active");
    $("#ins-close-modal").on("click", closeModal);
    $("#ins-theater-overlay").on("click", function (e) {
        if (e.target === this) closeModal();
    });

    // 雾银 / 暗夜切换
    $("#rv-theme-btn").on("click", () => {
        const next = settings.theme === "noir" ? "mist" : "noir";
        settings.theme = next;
        $("#ins-theater-overlay").attr("data-theme", next);
        $("#rv-theme-txt").text(next === "noir" ? "◐ NOIR" : "◑ MIST");
        saveSettingsDebounced();
    });

    // 更换底图
    $("#rv-change-bg").on("click", () => $("#rv-bg-file").trigger("click"));
    $("#rv-bg-file").on("change", function (e) {
        const file = e.target.files && e.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = (ev) => {
            $("#rv-hero-img").attr("src", ev.target.result);
            settings.heroBg = ev.target.result;
            saveSettingsDebounced();
        };
        reader.readAsDataURL(file);
    });

    // 控制台 01：手动显影开关 & 保存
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
            $("#rv-comp-mode-label").text("MANUAL DEVELOPER // 手动录入 HTML 切片");
            $("#rv-inp-title, #rv-inp-tag, #rv-inp-html").val("");
            $("#rv-composer").addClass("open");
            $("#rv-tile-new").addClass("active");
        }
    });
    $("#rv-comp-cancel").on("click", closeComposer);

    $("#rv-comp-save").on("click", () => {
        const title = ($("#rv-inp-title").val() || "").trim() || "未命名银盐切片";
        const tag = ($("#rv-inp-tag").val() || "").trim() || "手记切片";
        const html = ($("#rv-inp-html").val() || "").trim();
        if (!html) {
            $("#rv-dock-msg").text("请先贴入需要显影的 HTML 内容");
            return;
        }
        if (editingId) {
            const target = settings.items.find(i => i.id === editingId);
            if (target) {
                target.title = title;
                target.tag = tag;
                target.html = html;
            }
        } else {
            settings.items.unshift({
                id: "rv-" + Date.now(),
                title,
                tag,
                sourceNote: "MANUAL // 35MM",
                pinned: false,
                expanded: true,
                html,
                createdAt: Date.now()
            });
        }
        saveSettingsDebounced();
        closeComposer();
        renderStream($("#ins-search-input").val() || "");
        $("#rv-dock-msg").text(`已留存底片：「${title}」`);
    });

    // 控制台 02：全部展开 / 折叠
    $("#rv-tile-fold").on("click", () => {
        const anyExp = (settings.items || []).some(i => i.expanded);
        (settings.items || []).forEach(i => { i.expanded = !anyExp; });
        saveSettingsDebounced();
        renderStream($("#ins-search-input").val() || "");
    });

    // 控制台 03：时间正倒序切换
    $("#rv-tile-sort").on("click", () => {
        settings.sortOrder = settings.sortOrder === "oldest" ? "newest" : "oldest";
        saveSettingsDebounced();
        renderStream($("#ins-search-input").val() || "");
    });

    // 控制台 04：一键导出 JSON 备份
    $("#rv-tile-export").on("click", () => {
        const payload = JSON.stringify(settings.items || [], null, 2);
        const blob = new Blob([payload], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `dream-awaken-backup-${formatCodeDate(Date.now())}.json`;
        a.click();
        URL.revokeObjectURL(url);
        $("#rv-dock-msg").text("已导出暗房馆藏 JSON 备份");
    });

    // 导入 JSON 恢复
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
                    $("#rv-dock-msg").text(`成功导入 ${parsed.length} 张底片`);
                }
            } catch (err) {
                $("#rv-dock-msg").text("JSON 文件格式有误，未能导入");
            }
        };
        reader.readAsText(file);
        e.target.value = "";
    });

    // 随机漫游抽选一张旧梦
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
        $("#rv-search-wrap").toggle(tab === "favorites");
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

jQuery(async () => {
    loadSettings();
    injectModal();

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
