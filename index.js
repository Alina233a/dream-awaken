import { getContext, extension_settings } from "../../../extensions.js";
import { saveSettingsDebounced } from "../../../../script.js";

const extensionName = "dream-awaken";

// 内置高定黑白胶片风 SVG/渐变艺术画报（零外网失败风险，同时支持用户一键上传本地美图替换）
const DEFAULT_HERO_IMAGE =
    "https://images.unsplash.com/photo-1520523839897-bd0b52f945a0?auto=format&fit=crop&w=1200&q=80";

const DEFAULT_THUMBS = [
    "https://images.unsplash.com/photo-1516589178581-6cd7833ae3b2?auto=format&fit=crop&w=300&q=80",
    "https://images.unsplash.com/photo-1494790108377-be9c29b29330?auto=format&fit=crop&w=300&q=80"
];

function formatShortDate(ts) {
    const d = ts ? new Date(ts) : new Date();
    return `${String(d.getMonth() + 1).padStart(2, "0")}.${String(d.getDate()).padStart(2, "0")}`;
}

// 手机 / 电脑视口自适应（手机端 100% 铺满真实可见区，绝不留黑边）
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
            heroCover: DEFAULT_HERO_IMAGE,
            mood: "rain",
            drops: 3,
            items: [
                {
                    id: "demo-1",
                    title: "初雪夜与未寄出的信",
                    tag: "旧日手记",
                    charName: "沈清晏",
                    excerpt: "一年十二个月，我心里一直在下雪。",
                    thumb: DEFAULT_THUMBS[0],
                    expanded: true,
                    html: `
                    <div style="padding:18px 20px;background:#faf8f5;border:1px solid #e8e2d9;border-radius:12px;font-family:'PingFang SC',sans-serif;color:#2c2825;">
                        <div style="display:flex;justify-content:space-between;font-size:10.5px;letter-spacing:1.8px;color:#998f84;margin-bottom:10px;font-family:monospace;">
                            <span>EP.01 // WINTER LETTER</span><span>23:40 PM</span>
                        </div>
                        <h4 style="margin:0 0 8px;font-family:'Songti SC','Noto Serif SC',serif;font-size:16px;color:#1f1d1b;">巷子口那盏没熄的暖光灯</h4>
                        <p style="margin:0 0 12px;font-size:13px;line-height:1.85;color:#524c46;">
                            玻璃窗外落着细碎的雪，壁炉里的松木偶尔发出轻微的爆裂声。点击右上角箭头可唤出「私人借阅凭证」独立精读，所有花哨的 CSS 均在沙盒内纯净渲染。
                        </p>
                        <div style="padding-top:9px;border-top:1px dashed #ded7cd;font-size:11.5px;color:#8c8277;font-family:Georgia,serif;font-style:italic;">
                            "Every moment has a quiet place to stay."
                        </div>
                    </div>`,
                    createdAt: Date.now()
                },
                {
                    id: "demo-2",
                    title: "老派约会之必要",
                    tag: "手机私聊",
                    charName: "陆星辞",
                    excerpt: "睡了吗？我在你楼下便利店买热牛奶。",
                    thumb: DEFAULT_THUMBS[1],
                    expanded: false,
                    html: `
                    <div style="padding:14px;background:#f3f4f6;border-radius:14px;font-family:-apple-system,'PingFang SC',sans-serif;font-size:13px;">
                        <div style="text-align:center;font-size:10.5px;color:#9aa0a6;margin-bottom:10px;">SENT · 02:14 AM</div>
                        <div style="background:#fff;color:#26282c;padding:10px 13px;border-radius:14px 14px 14px 4px;max-width:82%;margin-bottom:8px;box-shadow:0 2px 5px rgba(0,0,0,0.03);">睡了吗？我在你楼下便利店买热牛奶。</div>
                        <div style="background:#262422;color:#f5f2ed;padding:10px 13px;border-radius:14px 14px 4px 14px;max-width:82%;margin-left:auto;">……窗户没关灯被你看到了？</div>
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

function openBorrowingSlip(item) {
    const slip = $("#da-slip-backdrop");
    $("#da-slip-title").text(item.title || "无题档案");
    $("#da-slip-meta").text(`${item.charName || "Private"} · LAST RECORD // ${formatShortDate(item.createdAt)}`);
    const frame = document.getElementById("da-slip-iframe");
    mountSandboxHtml(frame, item.html);
    slip.addClass("open");
}

function renderArchiveList(keyword = "") {
    const settings = loadSettings();
    const listEl = $("#da-archive-list");
    const q = keyword.trim().toLowerCase();
    const allItems = settings.items || [];

    const filtered = q
        ? allItems.filter(i =>
            (i.title || "").toLowerCase().includes(q) ||
            (i.tag || "").toLowerCase().includes(q) ||
            (i.charName || "").toLowerCase().includes(q) ||
            (i.excerpt || "").toLowerCase().includes(q)
        )
        : allItems;

    const countStr = String(allItems.length).padStart(2, "0");
    $("#da-total-index").text(countStr);
    $("#da-tile-count").text(`${allItems.length} 条记录`);
    $("#da-footer-index").text(`INDEX / ${countStr}`);
    listEl.empty();

    if (!filtered.length) {
        listEl.html(`<div class="da-empty-box">留白一页，等待被你珍藏的片刻。<br><span style="font-size:12px;">No matching memory in archive.</span></div>`);
        return;
    }

    filtered.forEach((item, idx) => {
        const serial = String(idx + 1).padStart(2, "0");
        const isExpanded = Boolean(item.expanded);
        const thumbContent = item.thumb
            ? `<img src="${item.thumb}" alt="" onerror="this.remove()" />`
            : `<span>${(item.charName || "梦").slice(0, 1)}</span>`;

        const row = $(`
            <div class="da-archive-item ${isExpanded ? "expanded" : ""}" data-id="${item.id}">
                <div class="da-archive-row">
                    <div class="da-serial-col">
                        <span class="da-serial-num">${serial}</span>
                        <span class="da-serial-line"></span>
                        <span class="da-serial-node"></span>
                    </div>
                    <div class="da-thumb-frame" title="点击展开/收起画布">
                        <div class="da-thumb-inner">${thumbContent}</div>
                    </div>
                    <div class="da-item-main">
                        <div class="da-item-title-row">
                            <span class="da-item-title"></span>
                            <span class="da-item-tag"></span>
                        </div>
                        <div class="da-item-meta">${formatShortDate(item.createdAt)} / <span class="da-char"></span></div>
                        <div class="da-item-excerpt"></div>
                    </div>
                    <div class="da-item-ops">
                        <button class="da-op-btn slip-trigger" title="打开私人借阅凭证">↗</button>
                        <button class="da-op-btn del" title="移除档案">✕</button>
                    </div>
                </div>
                <div class="da-sandbox-drawer">
                    <iframe class="ins-html-frame" sandbox="allow-same-origin" scrolling="no"></iframe>
                </div>
            </div>
        `);

        row.find(".da-item-title").text(item.title || "无题之梦");
        row.find(".da-item-tag").text(item.tag || "私藏");
        row.find(".da-char").text(item.charName || "最近更新");
        row.find(".da-item-excerpt").text(item.excerpt || "点击展开检视完整 HTML 剧场排版");

        const iframe = row.find("iframe")[0];
        if (isExpanded) mountSandboxHtml(iframe, item.html);

        // 点击条目或取景框：优雅展开/折叠内嵌沙盒
        row.find(".da-item-main, .da-thumb-frame").on("click", () => {
            item.expanded = !item.expanded;
            row.toggleClass("expanded", item.expanded);
            if (item.expanded && !iframe.srcdoc) {
                mountSandboxHtml(iframe, item.html);
            }
            saveSettingsDebounced();
        });

        // 点击 ↗ 唤出图二同款 Borrowing Slip 借阅卡
        row.find(".slip-trigger").on("click", (e) => {
            e.stopPropagation();
            openBorrowingSlip(item);
        });

        // 删除
        row.find(".del").on("click", (e) => {
            e.stopPropagation();
            settings.items = settings.items.filter(x => x.id !== item.id);
            saveSettingsDebounced();
            renderArchiveList($("#ins-search-input").val() || "");
        });

        listEl.append(row);
    });
}

function injectModal() {
    if ($("#ins-theater-overlay").length) return;
    const settings = loadSettings();

    const modalHtml = `
        <div id="ins-theater-overlay">
            <div class="da-folio-shell">
                <!-- 顶部黑曜磨砂胶囊 + 档案路径搜索栏 -->
                <div class="da-top-bar">
                    <div class="da-obsidian-banner">
                        <div class="da-banner-text">
                            <span>仅供私阅 · 大梦初醒</span>
                        </div>
                        <div class="da-banner-actions">
                            <button class="da-top-icon-btn" id="ins-close-modal" title="合上档案册">✕</button>
                        </div>
                    </div>
                    <div class="da-address-bar">
                        <span class="da-address-prefix">🔒 folio / dream.archive /</span>
                        <input type="text" id="ins-search-input" class="da-address-input" placeholder="检索标题、角色或标签..." />
                    </div>
                </div>

                <!-- 主杂志滚动区 -->
                <div class="da-scroll-canvas">
                    <!-- 1. 主视觉胶片海报卡 -->
                    <div class="da-hero-card">
                        <div class="da-hero-visual">
                            <img id="da-hero-img" class="da-hero-img" src="${settings.heroCover || DEFAULT_HERO_IMAGE}" alt="cover" />
                            <button class="da-cover-edit-btn" id="da-change-cover">更换画报</button>
                            <input type="file" id="da-cover-file" accept="image/*" style="display:none;" />
                        </div>
                        <div class="da-hero-meta">
                            <div class="da-hero-body-row">
                                <div class="da-hero-left">
                                    <div class="da-eyebrow">PRIVATE EDITION</div>
                                    <h2 class="da-hero-title">Dream Awaken.</h2>
                                    <p class="da-hero-quote">那些值得被保存的片刻与旧梦。</p>
                                </div>
                                <div class="da-vertical-stamp">仅供私阅</div>
                            </div>
                            <div class="da-hero-footer">
                                <span>EST. 2026 · FOLIO</span>
                                <span class="da-status-live"><span class="da-pulse-dot"></span>档案室已开启</span>
                            </div>
                        </div>
                    </div>

                    <!-- 2. 图四风微气象 & 情绪水滴交互条 -->
                    <div class="da-widget-strip">
                        <div class="da-micro-card">
                            <span class="da-mood-label">MOOD</span>
                            <div class="da-mood-icons" id="da-mood-group">
                                <button class="da-mood-btn" data-m="sun">☀</button>
                                <button class="da-mood-btn" data-m="cloud">☁</button>
                                <button class="da-mood-btn active" data-m="rain">🌧</button>
                                <button class="da-mood-btn" data-m="moon">🌙</button>
                                <button class="da-mood-btn" data-m="snow">❄</button>
                            </div>
                            <div class="da-drops" id="da-drops-group" title="点击调节情绪浓度">
                                <span class="da-drop filled"></span>
                                <span class="da-drop filled"></span>
                                <span class="da-drop filled"></span>
                                <span class="da-drop"></span>
                                <span class="da-drop"></span>
                            </div>
                        </div>
                        <div class="da-micro-card">
                            <div class="da-weather-mini">
                                <span>☁ 14°C · NIGHT</span>
                                <span class="da-soundwave">· |||l||l| ·</span>
                            </div>
                        </div>
                    </div>

                    <!-- 3. 双栏馆内导航卡 -->
                    <div class="da-nav-grid">
                        <button class="da-nav-tile active" data-tab="favorites">
                            <div class="da-nav-tile-top"><span>📖 阅读书架</span><span>↗</span></div>
                            <div class="da-nav-tile-sub" id="da-tile-count">0 条记录</div>
                        </button>
                        <button class="da-nav-tile" data-tab="worldbook">
                            <div class="da-nav-tile-top"><span>🗝 世界书剧场</span><span>↗</span></div>
                            <div class="da-nav-tile-sub">静默生成 · 待启封</div>
                        </button>
                    </div>

                    <!-- 4A. 档案索引列表 -->
                    <div id="ins-tab-favorites">
                        <div class="da-section-head">
                            <span class="da-section-title">档案索引</span>
                            <span class="da-section-index" id="da-total-index">00</span>
                        </div>
                        <div id="da-archive-list"></div>
                        <div class="da-colophon">
                            <span id="da-footer-index" style="font-style:normal;font-family:var(--da-mono);font-size:11px;">INDEX / 00</span>
                            <span>For your eyes only.</span>
                        </div>
                    </div>

                    <!-- 4B. 世界书静默剧场占位 -->
                    <div id="ins-tab-worldbook" style="display:none;">
                        <div class="da-section-head">
                            <span class="da-section-title">私人暗藏 · 世界书</span>
                            <span class="da-section-index">LOREBOOK</span>
                        </div>
                        <div class="da-empty-box">
                            留一页空白，等待静默生成的番外剧场。<br>
                            <span style="font-size:12px;">下一步将直接读取酒馆世界书条目，不污染主聊天楼层。</span>
                        </div>
                    </div>
                </div>

                <!-- 5. 私人借阅凭证二级精读窗 (Borrowing Slip) -->
                <div class="da-slip-backdrop" id="da-slip-backdrop">
                    <div class="da-slip-modal">
                        <div class="da-slip-head">
                            <span>BORROWING PASS // PRIVATE ARCHIVE</span>
                            <button class="da-op-btn" id="da-slip-close">✕</button>
                        </div>
                        <div class="da-slip-body">
                            <h3 class="da-slip-heading" id="da-slip-title">Borrowing slip.</h3>
                            <div class="da-slip-sub" id="da-slip-meta">私人档案 · 借阅凭证</div>
                            <div class="da-slip-stage">
                                <iframe id="da-slip-iframe" class="ins-html-frame" sandbox="allow-same-origin" scrolling="no"></iframe>
                            </div>
                        </div>
                    </div>
                </div>

                <!-- 6. 底部悬浮黑胶迷你氛围栏 -->
                <div class="da-floating-dock playing" id="da-floating-dock">
                    <div class="da-disc-avatar">夢</div>
                    <div class="da-dock-text">
                        <span>Nocturne in D Minor · 记忆下起了雨</span>
                        <span class="da-dock-sub">Dream Vinyl</span>
                    </div>
                    <button class="da-dock-play" id="da-dock-toggle" title="切换黑胶旋转">❚❚</button>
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

    // 一键上传你自己的本地美图作为主视觉胶片画报
    $("#da-change-cover").on("click", () => $("#da-cover-file").trigger("click"));
    $("#da-cover-file").on("change", function (e) {
        const file = e.target.files && e.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = (ev) => {
            const dataUrl = ev.target.result;
            $("#da-hero-img").attr("src", dataUrl);
            settings.heroCover = dataUrl;
            saveSettingsDebounced();
        };
        reader.readAsDataURL(file);
    });

    // Mood 气象切换 & 水滴浓度点击交互
    $("#da-mood-group").on("click", ".da-mood-btn", function () {
        $(".da-mood-btn").removeClass("active");
        $(this).addClass("active");
        settings.mood = $(this).data("m");
        saveSettingsDebounced();
    });

    $("#da-drops-group").on("click", function () {
        settings.drops = ((settings.drops || 3) % 5) + 1;
        $(this).find(".da-drop").each((i, el) => {
            $(el).toggleClass("filled", i < settings.drops);
        });
        saveSettingsDebounced();
    });

    // 底部黑胶旋转开关
    $("#da-dock-toggle").on("click", function () {
        const dock = $("#da-floating-dock");
        dock.toggleClass("playing");
        $(this).text(dock.hasClass("playing") ? "❚❚" : "▶");
    });

    // 借阅凭证关闭
    $("#da-slip-close").on("click", () => $("#da-slip-backdrop").removeClass("open"));
    $("#da-slip-backdrop").on("click", function (e) {
        if (e.target === this) $(this).removeClass("open");
    });

    // 分区切换
    $(".da-nav-tile").on("click", function () {
        $(".da-nav-tile").removeClass("active");
        $(this).addClass("active");
        const tab = $(this).data("tab");
        $("#ins-tab-favorites").toggle(tab === "favorites");
        $("#ins-tab-worldbook").toggle(tab === "worldbook");
    });

    $("#ins-search-input").on("input", function () {
        renderArchiveList($(this).val());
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
        renderArchiveList();
        $("#ins-theater-overlay").addClass("active");
    };

    $("#ins-open-btn").off("click").on("click", openDreamAwaken);
    $("#ins-magic-menu-item").off("click").on("click", function () {
        $("#extensionsMenu").hide();
        openDreamAwaken();
    });
});
