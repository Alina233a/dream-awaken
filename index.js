import { getContext, extension_settings } from "../../../extensions.js";
import { saveSettingsDebounced } from "../../../../script.js";

const extensionName = "dream-awaken";

// 根据标签名自动映射莫兰迪色系胶囊
const MORANDI_TONES = ["oat", "rose", "sage", "mist", "lilac"];
function getTagTone(tag = "") {
    let hash = 0;
    for (let i = 0; i < tag.length; i++) {
        hash = tag.charCodeAt(i) + ((hash << 5) - hash);
    }
    return MORANDI_TONES[Math.abs(hash) % MORANDI_TONES.length];
}

// 格式化为手账感日期 (YYYY.MM.DD)
function formatEditorialDate(ts) {
    if (!ts) return "2026.01.01";
    const d = new Date(ts);
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const dd = String(d.getDate()).padStart(2, "0");
    return `${yyyy}.${mm}.${dd}`;
}

// 初始化默认配置（内置一张真正有 Ins 手账质感的示例卡片）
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
                    <div style="padding:22px 24px;background:linear-gradient(145deg,#fffdfa 0%,#f7f2eb 100%);border:1px solid #ebe3d8;border-radius:14px;font-family:'PingFang SC','Hiragino Sans GB',sans-serif;color:#463f3a;">
                        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
                            <span style="font-size:11px;letter-spacing:2px;color:#a6988a;text-transform:uppercase;">SCENE FRAGMENT · 01</span>
                            <span style="font-size:11px;color:#b2a597;">23:40 PM</span>
                        </div>
                        <h4 style="margin:0 0 10px 0;font-family:'Songti SC','Noto Serif SC',serif;font-size:17px;font-weight:600;color:#2e2925;letter-spacing:0.5px;">窗台上的雾气与未寄出的信</h4>
                        <p style="margin:0 0 14px 0;font-size:13.5px;line-height:1.85;color:#5c534c;">
                            玻璃窗外落着细碎的雪，壁炉里的松木偶尔发出轻微的爆裂声。这张卡片运行在独立的 <b>iframe 沙盒画布</b> 中——无论多么花哨的剧场 CSS 排版，都会在这里原汁原味地舒展，不惊扰酒馆原本的界面。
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

// 为沙盒 iframe 包装零边距样式并自动撑开高度，彻底告别丑陋的双层滚动条
function mountSandboxHtml(iframe, rawHtml) {
    const wrappedDoc = `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<style>
    html, body {
        margin: 0;
        padding: 0;
        background: transparent;
        overflow-x: hidden;
    }
    ::-webkit-scrollbar { width: 4px; height: 4px; }
    ::-webkit-scrollbar-thumb { background: rgba(150,135,120,0.25); border-radius: 99px; }
</style>
</head>
<body>${rawHtml || ""}</body>
</html>`;

    iframe.onload = () => {
        try {
            const doc = iframe.contentDocument || iframe.contentWindow.document;
            if (!doc) return;
            const updateHeight = () => {
                const h = Math.max(
                    doc.documentElement.scrollHeight,
                    doc.body ? doc.body.scrollHeight : 0
                );
                if (h > 0) iframe.style.height = `${Math.min(h + 4, 680)}px`;
            };
            updateHeight();
            setTimeout(updateHeight, 120);
        } catch (err) {
            // 若遇到跨域资源则退回默认最小高度
        }
    };
    iframe.srcdoc = wrappedDoc;
}

// 渲染卡片列表（支持关键词与标签即时过滤）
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
                    <iframe class="ins-html-frame" sandbox="allow-same-origin" scrolling="auto"></iframe>
                </div>
            </div>
        `);

        // 使用 text() 安全注入标题与标签，防止特殊符号破坏 DOM
        card.find(".ins-tag").text(tagText);
        card.find(".ins-card-title").text(item.title || "无题之梦");
        card.find(".ins-char-name").text(charLabel);

        const iframe = card.find("iframe")[0];
        mountSandboxHtml(iframe, item.html);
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

// 注入 Ins 杂志风主弹窗
function injectModal() {
    if ($("#ins-theater-overlay").length) return;

    const modalHtml = `
        <div id="ins-theater-overlay">
            <div class="ins-modal">
                <div class="ins-top-shell">
                    <div class="ins-header">
                        <div class="ins-brand">
                            <div class="ins-moon-badge">
                                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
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

    const closeModal = () => $("#ins-theater-overlay").removeClass("active");

    $("#ins-close-modal").on("click", closeModal);
    $("#ins-theater-overlay").on("click", function (e) {
        if (e.target === this) closeModal();
    });

    // 支持按 ESC 优雅关闭
    $(document).on("keydown.dreamAwaken", function (e) {
        if (e.key === "Escape" && $("#ins-theater-overlay").hasClass("active")) {
            closeModal();
        }
    });

    // 切换分段导航
    $(".ins-tab-btn").on("click", function () {
        $(".ins-tab-btn").removeClass("active");
        $(this).addClass("active");
        const tab = $(this).data("tab");
        $("#ins-tab-favorites").toggle(tab === "favorites");
        $("#ins-search-wrap").toggle(tab === "favorites");
        $("#ins-tab-worldbook").toggle(tab === "worldbook");
    });

    // 实时搜索过滤
    $("#ins-search-input").on("input", function () {
        renderCards($(this).val());
    });
}

jQuery(async () => {
    loadSettings();
    injectModal();

    // 1. 顶部“扩展(积木)”面板折叠入口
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

    // 2. 聊天框左下角“魔法棒(#extensionsMenu)”菜单入口
    if (!$("#ins-magic-menu-item").length) {
        const menuHtml = `
            <div id="ins-magic-menu-item" class="list-group-item flex-container flexGap5 interactable" title="打开 大梦初醒">
                <div class="fa-fw fa-solid fa-moon extensionsMenuExtensionButton"></div>
                <span>大梦初醒</span>
            </div>`;
        $("#extensionsMenu").append(menuHtml);
    }

    const openDreamAwaken = () => {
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
