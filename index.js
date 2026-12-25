import { getContext, extension_settings } from "../../../extensions.js";
import { saveSettingsDebounced } from "../../../../script.js";

const extensionName = "dream-awaken";

const MORANDI_TONES = ["oat", "rose", "sage", "mist", "lilac"];
function getTagTone(tag = "") {
    let hash = 0;
    for (let i = 0; i < tag.length; i++) {
        hash = tag.charCodeAt(i) + ((hash << 5) - hash);
    }
    return MORANDI_TONES[Math.abs(hash) % MORANDI_TONES.length];
}

function formatEditorialDate(ts) {
    if (!ts) return "2026.01.01";
    const d = new Date(ts);
    return `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, "0")}.${String(d.getDate()).padStart(2, "0")}`;
}

// 检测当前是手机还是电脑，并实时同步手机端真实可见区域高度（排除浏览器上下工具栏与软键盘遮挡）
function syncDeviceAndViewport() {
    const overlay = document.getElementById("ins-theater-overlay");
    if (!overlay) return;

    const uaMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent);
    const coarsePointer = window.matchMedia && window.matchMedia("(pointer: coarse)").matches;
    const narrowScreen = window.innerWidth <= 768;

    // 窄屏，或带触屏特征且屏幕宽度不超过平板竖屏时，判定为手机端布局
    const isMobile = narrowScreen || ((uaMobile || coarsePointer) && window.innerWidth <= 900);
    overlay.setAttribute("data-device", isMobile ? "mobile" : "desktop");

    const vv = window.visualViewport;
    const visibleHeight = vv ? vv.height : window.innerHeight;
    const offsetTop = vv ? vv.offsetTop : 0;

    overlay.style.setProperty("--da-vv-height", `${Math.round(visibleHeight)}px`);
    overlay.style.setProperty("--da-vv-top", `${Math.round(offsetTop)}px`);
}

function loadSettings() {
    if (!extension_settings[extensionName]) {
        extension_settings[extensionName] = {
            items: [
                {
                    id: "demo-1",
                    title: "初雪夜与热伯爵茶",
                    tag: "旧日手记",
                    charName: "Dream Awaken",
                    html: `
                    <div style="padding:18px 20px;background:linear-gradient(145deg,#fffdfa 0%,#f7f2eb 100%);border:1px solid #ebe3d8;border-radius:14px;font-family:'PingFang SC','Hiragino Sans GB',sans-serif;color:#463f3a;">
                        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;gap:8px;flex-wrap:wrap;">
                            <span style="font-size:11px;letter-spacing:1.8px;color:#a6988a;text-transform:uppercase;">SCENE FRAGMENT · 01</span>
                            <span style="font-size:11px;color:#b2a597;">23:40 PM</span>
                        </div>
                        <h4 style="margin:0 0 8px 0;font-family:'Songti SC','Noto Serif SC',serif;font-size:16.5px;font-weight:600;color:#2e2925;">窗台上的雾气与未寄出的信</h4>
                        <p style="margin:0 0 12px 0;font-size:13.5px;line-height:1.8;color:#5c534c;">
                            玻璃窗外落着细碎的雪，壁炉里的松木偶尔发出轻微的爆裂声。无论在电脑宽屏还是手机掌心浏览，沙盒画布都会自动贴合你当前可见的屏幕尺寸。
                        </p>
                        <div style="padding-top:10px;border-top:1px dashed #e2d9ce;font-size:12px;color:#998b7d;font-style:italic;">
                            “大梦初醒时，唯有纸页替你记得当时的温度。”
                        </div>
                    </div>`,
                    createdAt: Date.now()
                }
            ]
        };
    }
    return extension_settings[extensionName];
}

// 沙盒渲染：支持手机窄屏防横向撑爆 + 屏幕尺寸变化时自动重算卡片高度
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
        padding: 0;
        width: 100%;
        background: transparent;
        overflow-x: auto;
        overflow-y: hidden;
        word-break: break-word;
        -webkit-text-size-adjust: 100%;
    }
    img, video, table { max-width: 100% !important; }
    ::-webkit-scrollbar { width: 4px; height: 4px; }
    ::-webkit-scrollbar-thumb { background: rgba(150,135,120,0.25); border-radius: 99px; }
</style>
</head>
<body>${rawHtml || ""}</body>
</html>`;

    iframe.onload = () => {
        try {
            const doc = iframe.contentDocument || iframe.contentWindow.document;
            if (!doc || !doc.body) return;
            const updateHeight = () => {
                const h = Math.max(doc.documentElement.scrollHeight, doc.body.scrollHeight);
                if (h > 0) iframe.style.height = `${h + 4}px`;
            };
            updateHeight();
            setTimeout(updateHeight, 120);

            if (window.ResizeObserver) {
                const ro = new ResizeObserver(() => updateHeight());
                ro.observe(doc.body);
            }
        } catch (err) {
            // 跨域兜底
        }
    };
    iframe.srcdoc = wrappedDoc;
}

function renderCards(keyword = "") {
    const settings = loadSettings();
    const listEl = $("#ins-card-list");
    const countEl = $("#ins-item-count");

    const q = keyword.trim().toLowerCase();
    const allItems = settings.items || [];
    const filtered = q
        ? allItems.filter(item =>
            (item.title || "").toLowerCase().includes(q) ||
            (item.tag || "").toLowerCase().includes(q) ||
            (item.charName || "").toLowerCase().includes(q)
        )
        : allItems;

    countEl.text(`${allItems.length} 篇留存`);
    listEl.empty();

    if (filtered.length === 0) {
        listEl.html(`
            <div class="ins-empty">
                <div class="ins-empty-icon">
                    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
                        <path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20"/>
                    </svg>
                </div>
                <div class="ins-empty-title">${q ? "没有寻觅到相关旧梦" : "手记匣还是空的"}</div>
                <div class="ins-empty-desc">
                    ${q ? "换个关键词或标签试试看吧。" : "下一步我们将为聊天楼层注入书签按钮，<br>随时将你心动的小剧场片段装裱进这里。"}
                </div>
            </div>
        `);
        return;
    }

    filtered.forEach((item) => {
        const tagText = item.tag || "日常";
        const tone = getTagTone(tagText);
        const dateStr = formatEditorialDate(item.createdAt);
        const charLabel = item.charName ? item.charName : "珍藏片段";

        const card = $(`
            <div class="ins-card" data-id="${item.id}">
                <div class="ins-card-header">
                    <div class="ins-card-meta-left">
                        <span class="ins-tag" data-tone="${tone}"></span>
                        <span class="ins-card-title"></span>
                        <span class="ins-card-submeta">
                            <span class="ins-dot"></span>
                            <span class="ins-char-name"></span>
                            <span class="ins-dot"></span>
                            <span>${dateStr}</span>
                        </span>
                    </div>
                    <div class="ins-card-actions">
                        <button class="ins-icon-btn ins-btn-del" data-id="${item.id}" title="移除这篇手记">
                            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
                                <path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/>
                            </svg>
                        </button>
                    </div>
                </div>
                <div class="ins-frame-stage">
                    <iframe class="ins-html-frame" sandbox="allow-same-origin" scrolling="no"></iframe>
                </div>
            </div>
        `);

        card.find(".ins-tag").text(tagText);
        card.find(".ins-card-title").text(item.title || "无题之梦");
        card.find(".ins-char-name").text(charLabel);

        mountSandboxHtml(card.find("iframe")[0], item.html);
        listEl.append(card);
    });

    $(".ins-btn-del").off("click").on("click", function () {
        const id = $(this).data("id");
        settings.items = settings.items.filter(i => i.id !== id);
        saveSettingsDebounced();
        renderCards($("#ins-search-input").val() || "");
        if (window.toastr) toastr.info("已从手记匣移除");
    });
}

function injectModal() {
    if ($("#ins-theater-overlay").length) return;

    const modalHtml = `
        <div id="ins-theater-overlay">
            <div class="ins-modal">
                <div class="ins-mobile-grabber"></div>
                <div class="ins-top-shell">
                    <div class="ins-header">
                        <div class="ins-brand">
                            <div class="ins-moon-badge">
                                <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
                                    <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>
                                    <path d="M19 3v4"/><path d="M21 5h-4"/>
                                </svg>
                            </div>
                            <div class="ins-title-group">
                                <div class="ins-title-row">
                                    <span class="ins-title">大梦初醒</span>
                                    <span class="ins-count-pill" id="ins-item-count">0 篇留存</span>
                                </div>
                                <span class="ins-subtitle">DREAM AWAKEN · MEMORY ARCHIVE</span>
                            </div>
                        </div>
                        <button class="ins-close-btn" id="ins-close-modal" title="收起窗口">
                            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                                <path d="M18 6 6 18"/><path d="m6 6 12 12"/>
                            </svg>
                        </button>
                    </div>

                    <div class="ins-toolbar">
                        <div class="ins-segmented">
                            <button class="ins-tab-btn active" data-tab="favorites">已留存</button>
                            <button class="ins-tab-btn" data-tab="worldbook">世界书剧场</button>
                        </div>
                        <div class="ins-search-box" id="ins-search-wrap">
                            <span class="ins-search-icon">
                                <svg width="13.5" height="13.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                                    <circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>
                                </svg>
                            </span>
                            <input type="text" id="ins-search-input" class="ins-search-input" placeholder="检索标题、标签或角色..." />
                        </div>
                    </div>
                </div>

                <div class="ins-body" id="ins-tab-favorites">
                    <div id="ins-card-list"></div>
                </div>

                <div class="ins-body" id="ins-tab-worldbook" style="display:none;">
                    <div class="ins-empty">
                        <div class="ins-empty-icon">
                            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
                                <path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3Z"/>
                            </svg>
                        </div>
                        <div class="ins-empty-title">世界书静默小剧场 · 待启封</div>
                        <div class="ins-empty-desc">
                            即将接入酒馆 Lorebook 接口：<br>
                            勾选剧场模板后在后台静默生成 HTML，无需在主聊天隐藏楼层。
                        </div>
                    </div>
                </div>
            </div>
        </div>
    `;
    $("body").append(modalHtml);

    syncDeviceAndViewport();
    window.addEventListener("resize", syncDeviceAndViewport);
    window.addEventListener("orientationchange", syncDeviceAndViewport);
    if (window.visualViewport) {
        window.visualViewport.addEventListener("resize", syncDeviceAndViewport);
        window.visualViewport.addEventListener("scroll", syncDeviceAndViewport);
    }

    const closeModal = () => $("#ins-theater-overlay").removeClass("active");

    $("#ins-close-modal").on("click", closeModal);
    $("#ins-theater-overlay").on("click", function (e) {
        if (e.target === this) closeModal();
    });

    $(document).on("keydown.dreamAwaken", function (e) {
        if (e.key === "Escape" && $("#ins-theater-overlay").hasClass("active")) {
            closeModal();
        }
    });

    $(".ins-tab-btn").on("click", function () {
        $(".ins-tab-btn").removeClass("active");
        $(this).addClass("active");
        const tab = $(this).data("tab");
        $("#ins-tab-favorites").toggle(tab === "favorites");
        $("#ins-search-wrap").toggle(tab === "favorites");
        $("#ins-tab-worldbook").toggle(tab === "worldbook");
    });

    $("#ins-search-input").on("input", function () {
        renderCards($(this).val());
    });
}

jQuery(async () => {
    loadSettings();
    injectModal();

    if (!$(".ins-theater-ext-settings").length) {
        const settingsHtml = `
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
            </div>`;
        $("#extensions_settings").append(settingsHtml);
    }

    if (!$("#ins-magic-menu-item").length) {
        const menuHtml = `
            <div id="ins-magic-menu-item" class="list-group-item flex-container flexGap5 interactable" title="打开 大梦初醒">
                <div class="fa-fw fa-solid fa-moon extensionsMenuExtensionButton"></div>
                <span>大梦初醒</span>
            </div>`;
        $("#extensionsMenu").append(menuHtml);
    }

    const openDreamAwaken = () => {
        syncDeviceAndViewport();
        $("#ins-search-input").val("");
        renderCards();
        $("#ins-theater-overlay").addClass("active");
    };

    $("#ins-open-btn").off("click").on("click", openDreamAwaken);
    $("#ins-magic-menu-item").off("click").on("click", function () {
        $("#extensionsMenu").hide();
        openDreamAwaken();
    });
});
