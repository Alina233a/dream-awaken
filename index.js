import { getContext, extension_settings } from "../../../extensions.js";
import { saveSettingsDebounced } from "../../../../script.js";

const extensionName = "dream-awaken";

// 初始化默认配置
function loadSettings() {
    if (!extension_settings[extensionName]) {
        extension_settings[extensionName] = {
            items: [
                {
                    id: "demo-1",
                    title: "示例：大梦初醒的第一张卡片",
                    tag: "示例",
                    charName: "System",
                    html: `<div style="padding:16px;background:#fff;border:1px dashed #d6cfc7;border-radius:12px;font-family:sans-serif;color:#5a524c;">
                        <h4 style="margin:0 0 8px 0;color:#8c6d53;">🌙 大梦初醒</h4>
                        <p style="margin:0;font-size:13px;line-height:1.6;">这是一个通过 <b>iframe 沙盒</b> 渲染的 HTML 卡片，不会污染酒馆原本的排版。</p>
                    </div>`,
                    createdAt: Date.now()
                }
            ]
        };
    }
    return extension_settings[extensionName];
}

// 渲染卡片列表
function renderCards() {
    const settings = loadSettings();
    const listEl = $("#ins-card-list");
    const countEl = $("#ins-item-count");
    countEl.text(`${settings.items.length} 篇`);
    listEl.empty();

    if (settings.items.length === 0) {
        listEl.html(`<div class="ins-empty">这里还空着哦～<br>下一步我们就给聊天楼层加上自由收藏按钮。</div>`);
        return;
    }

    settings.items.forEach((item) => {
        const card = $(`
            <div class="ins-card" data-id="${item.id}">
                <div class="ins-card-header">
                    <div>
                        <span class="ins-tag">${item.tag || "日常"}</span>
                        <span class="ins-card-title">${item.title}</span>
                    </div>
                    <div class="ins-card-actions">
                        <button class="ins-mini-btn ins-btn-del" data-id="${item.id}">删除</button>
                    </div>
                </div>
                <iframe class="ins-html-frame" sandbox="allow-same-origin" scrolling="auto"></iframe>
            </div>
        `);

        const iframe = card.find("iframe")[0];
        iframe.srcdoc = item.html;
        listEl.append(card);
    });

    $(".ins-btn-del").off("click").on("click", function () {
        const id = $(this).data("id");
        settings.items = settings.items.filter(i => i.id !== id);
        saveSettingsDebounced();
        renderCards();
        toastr.info("已移除");
    });
}

// 注入弹窗 HTML
function injectModal() {
    if ($("#ins-theater-overlay").length) return;

    const modalHtml = `
        <div id="ins-theater-overlay">
            <div class="ins-modal">
                <div class="ins-header">
                    <div class="ins-title-wrap">
                        <span class="ins-title">🌙 大梦初醒</span>
                        <span class="ins-count" id="ins-item-count">0 篇</span>
                    </div>
                    <button class="ins-close-btn" id="ins-close-modal" title="关闭">✕</button>
                </div>
                <div class="ins-tabs">
                    <button class="ins-tab-btn active" data-tab="favorites">已留存</button>
                    <button class="ins-tab-btn" data-tab="worldbook">世界书（待接入）</button>
                </div>
                <div class="ins-body" id="ins-tab-favorites">
                    <div id="ins-card-list"></div>
                </div>
                <div class="ins-body" id="ins-tab-worldbook" style="display:none;">
                    <div class="ins-empty">
                        ✨ 下一步会在这里接入你的世界书：<br>
                        勾选条目后直接静默生成 HTML，不用在主聊天里隐藏楼层。
                    </div>
                </div>
            </div>
        </div>
    `;
    $("body").append(modalHtml);

    $("#ins-close-modal").on("click", () => $("#ins-theater-overlay").removeClass("active"));
    $("#ins-theater-overlay").on("click", function (e) {
        if (e.target === this) $(this).removeClass("active");
    });

    $(".ins-tab-btn").on("click", function () {
        $(".ins-tab-btn").removeClass("active");
        $(this).addClass("active");
        const tab = $(this).data("tab");
        $("#ins-tab-favorites").toggle(tab === "favorites");
        $("#ins-tab-worldbook").toggle(tab === "worldbook");
    });
}

jQuery(async () => {
    loadSettings();
    injectModal();

    // 1. 保留在顶部“扩展(积木)”面板里的入口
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

    // 2. 把入口加到聊天框左下角的“魔法棒(#extensionsMenu)”菜单里
    const menuHtml = `
        <div id="ins-magic-menu-item" class="list-group-item flex-container flexGap5 interactable" title="打开 大梦初醒">
            <div class="fa-fw fa-solid fa-moon extensionsMenuExtensionButton"></div>
            <span>大梦初醒</span>
        </div>`;
    $("#extensionsMenu").append(menuHtml);

    // 绑定打开弹窗的通用函数
    const openDreamAwaken = () => {
        renderCards();
        $("#ins-theater-overlay").addClass("active");
    };

    // 两个入口都绑定点击事件
    $("#ins-open-btn").on("click", openDreamAwaken);
    $("#ins-magic-menu-item").on("click", function () {
        // 点击后自动收起魔法棒菜单
        $("#extensionsMenu").hide();
        openDreamAwaken();
    });
});
