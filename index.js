import { getContext, extension_settings } from "../../../extensions.js";
import { saveSettingsDebounced } from "../../../../script.js";

const extensionName = "dream-awaken";

// 纯代码生成柔和晨雾渐变 SVG 相纸（不依赖任何他人摄影素材，支持用户随时点击拍立得替换成自己的图）
const DEFAULT_POLAROID_SVG = `data:image/svg+xml;utf8,${encodeURIComponent(`
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 300">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#e9dfd3"/>
      <stop offset="55%" stop-color="#d5c4b3"/>
      <stop offset="100%" stop-color="#b8a391"/>
    </linearGradient>
  </defs>
  <rect width="300" height="300" fill="url(#g)"/>
  <circle cx="215" cy="88" r="34" fill="#fffaf3" opacity="0.72"/>
  <circle cx="228" cy="80" r="30" fill="url(#g)"/>
  <path d="M0 225 Q85 190 165 220 T300 205 L300 300 L0 300 Z" fill="#fffaf3" opacity="0.35"/>
  <path d="M0 248 Q110 218 205 245 T300 235 L300 300 L0 300 Z" fill="#fffaf3" opacity="0.5"/>
</svg>`)}`;

const LUCID_TEXTS = {
    deep: "沉梦未觉 · 万籁俱寂的枕边时刻",
    hazy: "半梦半醒 · 雾气漫过窗棂的余温",
    lucid: "大梦初醒 · 唯有纸页替你记得昨日"
};

const SCENTS = ["default", "rose", "sage", "amber"];
function pickScent(tag = "") {
    let h = 0;
    for (let i = 0; i < tag.length; i++) h = tag.charCodeAt(i) + ((h << 5) - h);
    return SCENTS[Math.abs(h) % SCENTS.length];
}

function formatDreamDate(ts) {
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
            polaroidImg: DEFAULT_POLAROID_SVG,
            ambience: "dawn",
            lucidity: "lucid",
            items: [
                {
                    id: "dream-1",
                    title: "壁炉松木与热伯爵茶",
                    tag: "白茶旧梦",
                    charName: "沈清晏",
                    open: true,
                    html: `
                    <div style="padding:18px 20px;background:linear-gradient(145deg,#fffdf9,#f6f0e8);border:1px solid #e6ddd2;border-radius:14px;font-family:'PingFang SC',sans-serif;color:#38322e;">
                        <div style="display:flex;justify-content:space-between;font-size:10.5px;letter-spacing:1.6px;color:#9e9183;margin-bottom:8px;">
                            <span>SOMNIUM SLICE · 01</span><span>23:45 PM</span>
                        </div>
                        <h4 style="margin:0 0 8px;font-family:'Songti SC',serif;font-size:16px;color:#26211e;">窗台上的薄雾与书签</h4>
                        <p style="margin:0 0 10px;font-size:13px;line-height:1.85;color:#574f48;">
                            松木在壁炉里偶尔发出轻微的声响，茶杯边缘还留着温热的水汽。所有收藏进来的小剧场 HTML 都会在这方独立沙盒画布中舒展，不与酒馆样式互相干扰。
                        </p>
                    </div>`,
                    createdAt: Date.now()
                },
                {
                    id: "dream-2",
                    title: "街角便利店的暖光",
                    tag: "琥珀夜话",
                    charName: "陆星辞",
                    open: false,
                    html: `
                    <div style="padding:14px;background:#f4f2ef;border-radius:14px;font-family:-apple-system,'PingFang SC',sans-serif;font-size:13px;">
                        <div style="background:#fff;color:#2e2a27;padding:10px 13px;border-radius:14px 14px 14px 4px;max-width:82%;margin-bottom:8px;">刚烤好的热可颂还剩最后一个，给你留着了。</div>
                        <div style="background:#8e7662;color:#fffdf9;padding:10px 13px;border-radius:14px 14px 4px 14px;max-width:82%;margin-left:auto;">等我五分钟，马上披外套下楼。</div>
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

let activeTagFilter = "ALL";

function renderTagRibbon(items) {
    const ribbon = $("#da-scent-ribbon");
    const tags = Array.from(new Set(items.map(i => i.tag || "日常")));
    ribbon.empty();

    const allBtn = $(`<button class="da-scent-chip ${activeTagFilter === "ALL" ? "active" : ""}">✦ 全部梦境</button>`);
    allBtn.on("click", () => {
        activeTagFilter = "ALL";
        renderSpecimens($("#ins-search-input").val() || "");
    });
    ribbon.append(allBtn);

    tags.forEach(t => {
        const chip = $(`<button class="da-scent-chip ${activeTagFilter === t ? "active" : ""}"></button>`);
        chip.text(`# ${t}`);
        chip.on("click", () => {
            activeTagFilter = t;
            renderSpecimens($("#ins-search-input").val() || "");
        });
        ribbon.append(chip);
    });
}

function renderSpecimens(keyword = "") {
    const settings = loadSettings();
    const allItems = settings.items || [];
    const listEl = $("#da-specimen-list");
    const q = keyword.trim().toLowerCase();

    $("#da-stat-total").text(String(allItems.length).padStart(2, "0"));
    const uniqueChars = new Set(allItems.map(i => i.charName).filter(Boolean)).size;
    $("#da-stat-chars").text(String(uniqueChars || 1).padStart(2, "0"));

    renderTagRibbon(allItems);

    const filtered = allItems.filter(item => {
        const matchTag = activeTagFilter === "ALL" || (item.tag || "日常") === activeTagFilter;
        const matchQ = !q ||
            (item.title || "").toLowerCase().includes(q) ||
            (item.tag || "").toLowerCase().includes(q) ||
            (item.charName || "").toLowerCase().includes(q);
        return matchTag && matchQ;
    });

    listEl.empty();

    if (!filtered.length) {
        listEl.html(`
            <div class="da-empty-state">
                <div style="font-family:var(--da-serif);font-size:16px;margin-bottom:6px;color:var(--da-ink);">枕边匣尚无此梦</div>
                <div style="font-size:12.5px;">换一枚香氛书签，或将聊天楼层中心动的小剧场收进这里。</div>
            </div>`);
        return;
    }

    filtered.forEach((item, index) => {
        const dreamNo = `DREAM №.${String(allItems.length - index).padStart(2, "0")}`;
        const tag = item.tag || "日常";
        const sealChar = (item.charName || "梦").slice(0, 1);
        const isOpen = Boolean(item.open);

        const card = $(`
            <div class="da-specimen-card ${isOpen ? "open" : ""}" data-scent="${pickScent(tag)}">
                <div class="da-specimen-head">
                    <div class="da-wax-seal"></div>
                    <div class="da-specimen-info">
                        <div class="da-specimen-topline">
                            <span class="da-dream-no">${dreamNo}</span>
                            <span class="da-tag-badge"></span>
                        </div>
                        <div class="da-specimen-title"></div>
                        <div class="da-specimen-sub"></div>
                    </div>
                    <div class="da-specimen-tools">
                        <button class="da-tool-btn lightbox-btn" title="放入显影灯箱精读">⤢</button>
                        <button class="da-tool-btn danger del-btn" title="抹去此页">✕</button>
                    </div>
                </div>
                <div class="da-specimen-canvas-wrap">
                    <iframe class="ins-html-frame" sandbox="allow-same-origin" scrolling="no"></iframe>
                </div>
            </div>
        `);

        card.find(".da-wax-seal").text(sealChar);
        card.find(".da-tag-badge").text(tag);
        card.find(".da-specimen-title").text(item.title || "无题旧梦");
        card.find(".da-specimen-sub").text(`入梦人：${item.charName || "未署名"} · ${formatDreamDate(item.createdAt)}`);

        const iframe = card.find("iframe")[0];
        if (isOpen) mountSandboxHtml(iframe, item.html);

        card.find(".da-specimen-head").on("click", (e) => {
            if ($(e.target).closest(".da-specimen-tools").length) return;
            item.open = !item.open;
            card.toggleClass("open", item.open);
            if (item.open && !iframe.srcdoc) mountSandboxHtml(iframe, item.html);
            saveSettingsDebounced();
        });

        card.find(".lightbox-btn").on("click", (e) => {
            e.stopPropagation();
            $("#da-lb-title").text(item.title || "无题旧梦");
            $("#da-lb-sub").text(`${dreamNo} · ${item.charName || "未署名"}`);
            mountSandboxHtml(document.getElementById("da-lb-frame"), item.html);
            $("#da-lightbox").addClass("open");
        });

        card.find(".del-btn").on("click", (e) => {
            e.stopPropagation();
            settings.items = settings.items.filter(x => x.id !== item.id);
            saveSettingsDebounced();
            renderSpecimens($("#ins-search-input").val() || "");
        });

        listEl.append(card);
    });
}

function injectModal() {
    if ($("#ins-theater-overlay").length) return;
    const settings = loadSettings();

    const modalHtml = `
        <div id="ins-theater-overlay" data-ambience="${settings.ambience || "dawn"}">
            <div class="da-atelier-window">
                <!-- 1. 原创星轨月相顶栏 -->
                <div class="da-masthead">
                    <div class="da-brand-cluster">
                        <div class="da-astrolabe-icon">
                            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6">
                                <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>
                                <circle cx="19" cy="5" r="1.5"/>
                            </svg>
                        </div>
                        <div class="da-brand-titles">
                            <span class="da-main-name">大梦初醒</span>
                            <span class="da-sub-motto">SOMNIUM ATELIER · 枕边造梦显影局</span>
                        </div>
                    </div>
                    <div class="da-head-controls">
                        <button class="da-ambience-pill" id="da-ambience-toggle" title="切换晨光纸本 / 夜读暖雾">
                            <span id="da-ambience-label">${settings.ambience === "dusk" ? "🕯 夜读" : "🌤 晨光"}</span>
                        </button>
                        <button class="da-close-circle" id="ins-close-modal" title="合上手账">✕</button>
                    </div>
                </div>

                <!-- 主手账滚动页 -->
                <div class="da-journal-scroll">
                    <!-- 2. 原创和纸胶带拍立得标本夹 -->
                    <div class="da-polaroid-stage">
                        <div class="da-polaroid-frame" id="da-polaroid-trigger" title="点击更换你的专属拍立得相纸">
                            <div class="da-washi-tape"></div>
                            <div class="da-polaroid-photo">
                                <img id="da-polaroid-img" src="${settings.polaroidImg || DEFAULT_POLAROID_SVG}" alt="polaroid" />
                            </div>
                            <div class="da-polaroid-caption">Tap to develop</div>
                            <input type="file" id="da-polaroid-file" accept="image/*" style="display:none;" />
                        </div>

                        <div class="da-prologue-box">
                            <span class="da-chapter-chip">PROLOGUE · 序章</span>
                            <h2 class="da-prologue-heading">浮生若梦，醒时留痕</h2>
                            <p class="da-prologue-verse">把散落在字里行间的吉光片羽，夹进不会褪色的棉纸相册里。</p>
                            <div class="da-stats-trio">
                                <div class="da-stat-cell">
                                    <span class="da-stat-val" id="da-stat-total">00</span>
                                    <span class="da-stat-key">拾梦切片</span>
                                </div>
                                <div class="da-stat-cell">
                                    <span class="da-stat-val" id="da-stat-chars">01</span>
                                    <span class="da-stat-key">入梦角色</span>
                                </div>
                                <div class="da-stat-cell">
                                    <span class="da-stat-val">沙盒</span>
                                    <span class="da-stat-key">纯净显影</span>
                                </div>
                            </div>
                        </div>
                    </div>

                    <!-- 3. 原创清醒度调频尺 -->
                    <div class="da-lucidity-bar">
                        <div class="da-lucid-left">
                            <span class="da-lucid-title">清醒刻度</span>
                            <div class="da-scale-track" id="da-lucid-track">
                                <button class="da-scale-node ${settings.lucidity === "deep" ? "active" : ""}" data-lv="deep">沉睡</button>
                                <button class="da-scale-node ${settings.lucidity === "hazy" ? "active" : ""}" data-lv="hazy">微醺</button>
                                <button class="da-scale-node ${(!settings.lucidity || settings.lucidity === "lucid") ? "active" : ""}" data-lv="lucid">初醒</button>
                            </div>
                        </div>
                        <span class="da-lucid-whisper" id="da-lucid-whisper">${LUCID_TEXTS[settings.lucidity || "lucid"]}</span>
                    </div>

                    <!-- 4. 分区胶囊与搜索框 -->
                    <div class="da-control-deck">
                        <div class="da-mode-tabs">
                            <button class="da-tab-pill active" data-tab="favorites">🔖 枕边标本匣</button>
                            <button class="da-tab-pill" data-tab="worldbook">✨ 织梦工坊（世界书）</button>
                        </div>
                        <div class="da-feather-search" id="da-search-wrap">
                            <span class="da-feather-icon">⌕</span>
                            <input type="text" id="ins-search-input" placeholder="寻觅梦境标题或入梦人..." />
                        </div>
                    </div>

                    <!-- 5A. 标本列表与香氛丝带筛 -->
                    <div id="ins-tab-favorites">
                        <div class="da-scent-ribbon" id="da-scent-ribbon"></div>
                        <div id="da-specimen-list"></div>
                    </div>

                    <!-- 5B. 世界书织梦工坊占位 -->
                    <div id="ins-tab-worldbook" style="display:none;">
                        <div class="da-empty-state">
                            <div style="font-family:var(--da-serif);font-size:16px;margin-bottom:6px;color:var(--da-ink);">织梦工坊 · 待启封</div>
                            <div style="font-size:12.5px;line-height:1.75;">
                                即将接入酒馆世界书（Lorebook）静默生成接口：<br>
                                选定条目后直接在匣内显影番外 HTML，不占用主聊天楼层。
                            </div>
                        </div>
                    </div>
                </div>

                <!-- 6. 原创梦境显影灯箱 -->
                <div class="da-lightbox" id="da-lightbox">
                    <div class="da-lightbox-sheet">
                        <div class="da-lightbox-bar">
                            <div>
                                <div style="font-family:var(--da-serif);font-size:16px;font-weight:600;" id="da-lb-title"></div>
                                <div style="font-size:11px;color:var(--da-ink-light);" id="da-lb-sub"></div>
                            </div>
                            <button class="da-close-circle" id="da-lb-close">✕</button>
                        </div>
                        <div class="da-lightbox-body">
                            <iframe id="da-lb-frame" class="ins-html-frame" sandbox="allow-same-origin" scrolling="no"></iframe>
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

    // 晨光 / 夜读双氛围切换
    $("#da-ambience-toggle").on("click", () => {
        const next = settings.ambience === "dusk" ? "dawn" : "dusk";
        settings.ambience = next;
        $("#ins-theater-overlay").attr("data-ambience", next);
        $("#da-ambience-label").text(next === "dusk" ? "🕯 夜读" : "🌤 晨光");
        saveSettingsDebounced();
    });

    // 拍立得相纸自由换图
    $("#da-polaroid-trigger").on("click", (e) => {
        if (e.target.id === "da-polaroid-file") return;
        $("#da-polaroid-file").trigger("click");
    });
    $("#da-polaroid-file").on("change", function (e) {
        const file = e.target.files && e.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = (ev) => {
            $("#da-polaroid-img").attr("src", ev.target.result);
            settings.polaroidImg = ev.target.result;
            saveSettingsDebounced();
        };
        reader.readAsDataURL(file);
    });

    // 清醒刻度交互
    $("#da-lucid-track").on("click", ".da-scale-node", function () {
        $(".da-scale-node").removeClass("active");
        $(this).addClass("active");
        const lv = $(this).data("lv");
        settings.lucidity = lv;
        $("#da-lucid-whisper").text(LUCID_TEXTS[lv]);
        saveSettingsDebounced();
    });

    // Tab 切换
    $(".da-tab-pill").on("click", function () {
        $(".da-tab-pill").removeClass("active");
        $(this).addClass("active");
        const tab = $(this).data("tab");
        $("#ins-tab-favorites").toggle(tab === "favorites");
        $("#da-search-wrap").toggle(tab === "favorites");
        $("#ins-tab-worldbook").toggle(tab === "worldbook");
    });

    // 灯箱关闭
    $("#da-lb-close").on("click", () => $("#da-lightbox").removeClass("open"));
    $("#da-lightbox").on("click", function (e) {
        if (e.target === this) $(this).removeClass("open");
    });

    $("#ins-search-input").on("input", function () {
        renderSpecimens($(this).val());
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
        activeTagFilter = "ALL";
        renderSpecimens();
        $("#ins-theater-overlay").addClass("active");
    };

    $("#ins-open-btn").off("click").on("click", openDreamAwaken);
    $("#ins-magic-menu-item").off("click").on("click", function () {
        $("#extensionsMenu").hide();
        openDreamAwaken();
    });
});
