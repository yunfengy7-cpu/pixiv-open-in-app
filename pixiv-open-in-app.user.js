// ==UserScript==
// @name         Pixiv 链接直接打开 Pixiv App
// @name:en      Open Pixiv Links in Pixiv App
// @namespace    https://github.com/yunfengy7-cpu/pixiv-open-in-app
// @version      1.1.0
// @description  在手机浏览器中点击/打开 Pixiv 链接（含登录失效跳转页），或在地址栏直接输入 pid12345678 时，直接唤起 Pixiv 客户端打开对应作品/画师/小说，并提供一键唤起悬浮按钮作为兜底。
// @author       yunfengy7-cpu
// @license      MIT
// @homepageURL  https://github.com/yunfengy7-cpu/pixiv-open-in-app
// @supportURL   https://github.com/yunfengy7-cpu/pixiv-open-in-app/issues
// @downloadURL  https://raw.githubusercontent.com/yunfengy7-cpu/pixiv-open-in-app/main/pixiv-open-in-app.user.js
// @updateURL    https://raw.githubusercontent.com/yunfengy7-cpu/pixiv-open-in-app/main/pixiv-open-in-app.user.js
// @match        *://*/*
// @run-at       document-start
// @grant        none
// ==/UserScript==

(function () {
  'use strict';

  /**
   * 用户配置区
   */
  const CONFIG = {
    // 仅在手机/平板端生效（避免同步脚本到电脑浏览器时误触发）
    MOBILE_ONLY: true,
    // 打开 Pixiv 网页时是否自动尝试唤起 App
    AUTO_OPEN_ON_PIXIV_PAGE: true,
    // 在地址栏直接输入 pid12345678（触发默认搜索引擎）时，自动识别并唤起 Pixiv App
    INTERCEPT_SEARCH_BAR_PID: true,
    // 在其他网页（如 X/Twitter、SauceNAO、Google、Reddit 等）点击 Pixiv 链接时直接唤起 App
    INTERCEPT_EXTERNAL_LINKS: true,
    // 在 Pixiv 网页底部显示“在 Pixiv App 中打开”悬浮按钮（浏览器拦截自动跳转时可一键唤起）
    SHOW_FLOATING_BUTTON: true,
    // 【可选·仅 Android】指定要唤起的客户端包名：
    // - 留空 ''（推荐）：使用通用的 pixiv:// 协议，同时兼容官方 Pixiv、PixEz、Shaft 等客户端，以及 iOS
    // - 填写 'jp.pxv.android'：强制用 Android Intent 唤起官方 Pixiv App
    // - 填写 'com.perol.asdpl.play.pixivez'：强制唤起 PixEz（Google Play 版）
    ANDROID_PACKAGE: '',
    // 自动跳转防循环冷却时间（毫秒）
    RETRY_COOLDOWN_MS: 8000,
    // 点击外部 Pixiv 链接后，若未成功切出浏览器，多久后提示网页兜底按钮（毫秒）
    EXTERNAL_FALLBACK_DELAY_MS: 1200,
  };

  const STORAGE_STAY_KEY = '__pixiv_app_stay_web__';
  const STORAGE_LAST_JUMP_KEY = '__pixiv_app_last_jump__';

  const ua = navigator.userAgent || '';
  const isAndroid = /Android/i.test(ua);
  const isIOS =
    /iPhone|iPad|iPod/i.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isMobile = isAndroid || isIOS || /Mobile|Tablet|HarmonyOS/i.test(ua);

  if (CONFIG.MOBILE_ONLY && !isMobile) {
    return;
  }

  /**
   * 判断是否为支持处理的 Pixiv 域名
   */
  function isPixivContentHost(hostname) {
    const host = (hostname || '').toLowerCase();
    return host === 'pixiv.net' || host === 'www.pixiv.net' || host === 'touch.pixiv.net';
  }

  function isPixivAccountHost(hostname) {
    return (hostname || '').toLowerCase() === 'accounts.pixiv.net';
  }

  function isPixivHost(hostname) {
    return isPixivContentHost(hostname) || isPixivAccountHost(hostname);
  }

  /**
   * 将网页 URL 转换为最终要唤起 App 的协议链接
   */
  function buildAppUrl(schemeUrl, canonicalWebUrl) {
    if (isAndroid && CONFIG.ANDROID_PACKAGE) {
      const stripped = canonicalWebUrl.replace(/^https?:\/\//i, '');
      const fallback = encodeURIComponent(canonicalWebUrl);
      return (
        `intent://${stripped}` +
        `#Intent;scheme=https;package=${CONFIG.ANDROID_PACKAGE};` +
        `S.browser_fallback_url=${fallback};end`
      );
    }
    return schemeUrl;
  }

  /**
   * 解析 Pixiv 链接，提取目标类型与对应 App Deep Link
   * 支持：
   * - 作品：/artworks/{id}、/en/artworks/{id}、/i/{id}、/member_illust.php?illust_id={id}
   * - 画师：/users/{id}、/en/users/{id}/...、/u/{id}、/member.php?id={id}、/member_illust.php?id={id}
   * - 小说：/novel/show.php?id={id}、/n/{id}
   * - 系列：/novel/series/{id}、/user/{uid}/series/{sid}
   * - 标签/搜索：/tags/{tag}、/search.php?word={tag}
   * - 登录失效跳转页：accounts.pixiv.net/login?return_to=...
   */
  function parsePixivUrl(rawUrl, depth = 0, baseUrl = location.href) {
    if (!rawUrl || depth > 2) return null;

    let url;
    try {
      url = new URL(rawUrl, baseUrl);
    } catch {
      return null;
    }

    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      return null;
    }

    // 处理登录失效后重定向到 accounts.pixiv.net/login?return_to=... 的情况
    if (isPixivAccountHost(url.hostname)) {
      const returnTo = url.searchParams.get('return_to');
      if (returnTo) {
        const inner = parsePixivUrl(returnTo, depth + 1, 'https://www.pixiv.net/');
        if (inner) {
          return {
            ...inner,
            fromLoginRedirect: true,
          };
        }
      }
      return null;
    }

    if (!isPixivContentHost(url.hostname)) {
      return null;
    }

    // 显式要求留在网页版
    if (url.searchParams.get('stay_web') === '1') {
      return null;
    }

    // 去除语言前缀（如 /en, /ja, /zh, /zh-cn, /ko）
    const rawPath = url.pathname || '/';
    const normalizedPath = rawPath.replace(/^\/[a-z]{2}(?:-[a-z]{2})?(?=\/|$)/i, '') || '/';

    // 排除站内跳转/接口/登出/设置等非内容页
    if (/^\/(jump\.php|logout\.php|rpc\/|ajax\/|oauth|setting_)/i.test(normalizedPath)) {
      return null;
    }

    let match;

    // 1. 插画 / 漫画作品：/artworks/12345678 或 /i/12345678
    match = normalizedPath.match(/^\/(?:artworks|i|illust)\/(\d+)(?:\/|$)/i);
    if (match) {
      const id = match[1];
      const canonical = `https://www.pixiv.net/artworks/${id}`;
      return {
        type: 'illust',
        id,
        label: `作品 #${id}`,
        schemeUrl: `pixiv://illusts/${id}`,
        appUrl: buildAppUrl(`pixiv://illusts/${id}`, canonical),
        webUrl: canonical,
      };
    }

    // 1b. 旧版作品/画师链接：/member_illust.php?illust_id=12345678 或 ?id=123456
    if (/^\/member_illust\.php$/i.test(normalizedPath)) {
      const illustId = url.searchParams.get('illust_id');
      if (illustId && /^\d+$/.test(illustId)) {
        const canonical = `https://www.pixiv.net/artworks/${illustId}`;
        return {
          type: 'illust',
          id: illustId,
          label: `作品 #${illustId}`,
          schemeUrl: `pixiv://illusts/${illustId}`,
          appUrl: buildAppUrl(`pixiv://illusts/${illustId}`, canonical),
          webUrl: canonical,
        };
      }
      const userId = url.searchParams.get('id');
      if (userId && /^\d+$/.test(userId)) {
        const canonical = `https://www.pixiv.net/users/${userId}`;
        return {
          type: 'user',
          id: userId,
          label: `画师 #${userId}`,
          schemeUrl: `pixiv://users/${userId}`,
          appUrl: buildAppUrl(`pixiv://users/${userId}`, canonical),
          webUrl: canonical,
        };
      }
    }

    // 2. 小说：/novel/show.php?id=12345678 或 /n/12345678
    if (/^\/novel\/show\.php$/i.test(normalizedPath)) {
      const novelId = url.searchParams.get('id');
      if (novelId && /^\d+$/.test(novelId)) {
        const canonical = `https://www.pixiv.net/novel/show.php?id=${novelId}`;
        return {
          type: 'novel',
          id: novelId,
          label: `小说 #${novelId}`,
          schemeUrl: `pixiv://novels/${novelId}`,
          appUrl: buildAppUrl(`pixiv://novels/${novelId}`, canonical),
          webUrl: canonical,
        };
      }
    }
    match = normalizedPath.match(/^\/n\/(\d+)(?:\/|$)/i);
    if (match) {
      const id = match[1];
      const canonical = `https://www.pixiv.net/novel/show.php?id=${id}`;
      return {
        type: 'novel',
        id,
        label: `小说 #${id}`,
        schemeUrl: `pixiv://novels/${id}`,
        appUrl: buildAppUrl(`pixiv://novels/${id}`, canonical),
        webUrl: canonical,
      };
    }

    // 3. 小说系列：/novel/series/123456
    match = normalizedPath.match(/^\/novel\/series\/(\d+)(?:\/|$)/i);
    if (match) {
      const id = match[1];
      const canonical = `https://www.pixiv.net/novel/series/${id}`;
      return {
        type: 'novel_series',
        id,
        label: `小说系列 #${id}`,
        schemeUrl: `pixiv://novel/series/${id}`,
        appUrl: buildAppUrl(`pixiv://novel/series/${id}`, canonical),
        webUrl: canonical,
      };
    }

    // 4. 漫画/插画系列：/user/{uid}/series/{sid}
    match = normalizedPath.match(/^\/user\/(\d+)\/series\/(\d+)(?:\/|$)/i);
    if (match) {
      const uid = match[1];
      const sid = match[2];
      const canonical = `https://www.pixiv.net/user/${uid}/series/${sid}`;
      return {
        type: 'illust_series',
        id: sid,
        label: `系列 #${sid}`,
        schemeUrl: `pixiv://illusts/series/${sid}`,
        appUrl: buildAppUrl(`pixiv://illusts/series/${sid}`, canonical),
        webUrl: canonical,
      };
    }

    // 5. 画师主页：/users/123456 或 /u/123456 或 /member.php?id=123456
    match = normalizedPath.match(/^\/(?:users|u)\/(\d+)(?:\/|$)/i);
    if (match) {
      const id = match[1];
      const canonical = `https://www.pixiv.net/users/${id}`;
      return {
        type: 'user',
        id,
        label: `画师 #${id}`,
        schemeUrl: `pixiv://users/${id}`,
        appUrl: buildAppUrl(`pixiv://users/${id}`, canonical),
        webUrl: canonical,
      };
    }
    if (/^\/member\.php$/i.test(normalizedPath)) {
      const userId = url.searchParams.get('id');
      if (userId && /^\d+$/.test(userId)) {
        const canonical = `https://www.pixiv.net/users/${userId}`;
        return {
          type: 'user',
          id: userId,
          label: `画师 #${userId}`,
          schemeUrl: `pixiv://users/${userId}`,
          appUrl: buildAppUrl(`pixiv://users/${userId}`, canonical),
          webUrl: canonical,
        };
      }
    }

    // 6. 标签 / 搜索：/tags/{tag} 或 /search.php?word={tag}
    match = normalizedPath.match(/^\/tags\/([^/]+)(?:\/|$)/i);
    if (match) {
      let tag = match[1];
      try {
        tag = decodeURIComponent(tag);
      } catch {
        // ignore decode error
      }
      const canonical = `https://www.pixiv.net/tags/${encodeURIComponent(tag)}/artworks`;
      const scheme = `pixiv://search?word=${encodeURIComponent(tag)}`;
      return {
        type: 'tag',
        id: tag,
        label: `标签「${tag}」`,
        schemeUrl: scheme,
        appUrl: buildAppUrl(scheme, canonical),
        webUrl: canonical,
      };
    }
    if (/^\/search\.php$/i.test(normalizedPath)) {
      const word = url.searchParams.get('word');
      if (word) {
        const canonical = `https://www.pixiv.net/tags/${encodeURIComponent(word)}/artworks`;
        const scheme = `pixiv://search?word=${encodeURIComponent(word)}`;
        return {
          type: 'tag',
          id: word,
          label: `搜索「${word}」`,
          schemeUrl: scheme,
          appUrl: buildAppUrl(scheme, canonical),
          webUrl: canonical,
        };
      }
    }

    return null;
  }

  /**
   * 从主流搜索引擎结果页 URL 中提取搜索词（用于识别地址栏直接输入 pid12345678）
   */
  const SEARCH_ENGINES = [
    { host: /(^|\.)google\.[a-z.]+$/i, path: /^\/search\b/i, params: ['q'] },
    { host: /(^|\.)bing\.com$/i, path: /^\/search\b/i, params: ['q'] },
    { host: /(^|\.)baidu\.com$/i, path: /\/s$/i, params: ['wd', 'word'] },
    { host: /(^|\.)duckduckgo\.com$/i, path: /^\/(?:html\/)?$/i, params: ['q'] },
    { host: /^search\.brave\.com$/i, path: /^\/search\b/i, params: ['q'] },
    { host: /(^|\.)startpage\.com$/i, path: /\/search\b/i, params: ['q', 'query'] },
    { host: /^search\.yahoo\.[a-z.]+$/i, path: /^\/search\b/i, params: ['p'] },
    { host: /(^|\.)(yandex\.[a-z.]+|ya\.ru)$/i, path: /^\/search\b/i, params: ['text'] },
    { host: /(^|\.)ecosia\.org$/i, path: /^\/search\b/i, params: ['q'] },
    { host: /^kagi\.com$/i, path: /^\/search\b/i, params: ['q'] },
    { host: /(^|\.)sogou\.com$/i, path: /^\/(web|sogou)\b/i, params: ['keyword', 'query'] },
    { host: /(^|\.)so\.com$/i, path: /^\/s\b/i, params: ['q'] },
    { host: /(^|\.)sm\.cn$/i, path: /^\/s\b/i, params: ['q'] },
  ];

  function isSupportedSearchHost(hostname) {
    const host = (hostname || '').toLowerCase();
    return SEARCH_ENGINES.some((engine) => engine.host.test(host));
  }

  function extractSearchQuery(url) {
    const host = (url.hostname || '').toLowerCase();
    const pathname = url.pathname || '/';
    for (const engine of SEARCH_ENGINES) {
      if (engine.host.test(host) && engine.path.test(pathname)) {
        for (const param of engine.params) {
          const val = url.searchParams.get(param);
          if (val && val.trim()) {
            return val.trim();
          }
        }
      }
    }
    return null;
  }

  /**
   * 解析地址栏快捷指令：
   * - pid12345678 / pid 12345678 / pid:12345678 / pixiv12345678 -> 作品
   * - puid123456 / pixiv user 123456 -> 画师
   * - pnid12345678 / pixiv novel 12345678 -> 小说
   */
  function parsePidCommand(query) {
    const text = (query || '').trim();
    if (!text) return null;

    let match = text.match(/^(?:pid|pixiv)\s*[:：=#-]?\s*(\d{5,11})$/i);
    if (match) {
      const id = match[1];
      const canonical = `https://www.pixiv.net/artworks/${id}`;
      return {
        type: 'illust',
        id,
        label: `作品 #${id}`,
        schemeUrl: `pixiv://illusts/${id}`,
        appUrl: buildAppUrl(`pixiv://illusts/${id}`, canonical),
        webUrl: canonical,
        fromSearchBar: true,
      };
    }

    match = text.match(/^(?:puid|pixiv\s*(?:u|uid|user))\s*[:：=#-]?\s*(\d{1,11})$/i);
    if (match) {
      const id = match[1];
      const canonical = `https://www.pixiv.net/users/${id}`;
      return {
        type: 'user',
        id,
        label: `画师 #${id}`,
        schemeUrl: `pixiv://users/${id}`,
        appUrl: buildAppUrl(`pixiv://users/${id}`, canonical),
        webUrl: canonical,
        fromSearchBar: true,
      };
    }

    match = text.match(/^(?:pnid|pixiv\s*(?:n|nid|novel))\s*[:：=#-]?\s*(\d{1,11})$/i);
    if (match) {
      const id = match[1];
      const canonical = `https://www.pixiv.net/novel/show.php?id=${id}`;
      return {
        type: 'novel',
        id,
        label: `小说 #${id}`,
        schemeUrl: `pixiv://novels/${id}`,
        appUrl: buildAppUrl(`pixiv://novels/${id}`, canonical),
        webUrl: canonical,
        fromSearchBar: true,
      };
    }

    return null;
  }

  function parseSearchBarPidUrl(rawUrl) {
    if (!CONFIG.INTERCEPT_SEARCH_BAR_PID || !rawUrl) return null;
    let url;
    try {
      url = new URL(rawUrl, location.href);
    } catch {
      return null;
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      return null;
    }
    const query = extractSearchQuery(url);
    return query ? parsePidCommand(query) : null;
  }

  /**
   * 尝试唤起 Pixiv App
   */
  function openPixivApp(target) {
    if (!target || !target.appUrl) return;
    try {
      window.location.href = target.appUrl;
    } catch {
      // 兜底：通过临时 <a> 标签触发
      const a = document.createElement('a');
      a.href = target.appUrl;
      a.style.display = 'none';
      (document.body || document.documentElement).appendChild(a);
      a.click();
      a.remove();
    }
  }

  /**
   * 判断本标签页是否选择了“留在网页版”
   */
  function isStayingOnWeb() {
    try {
      return sessionStorage.getItem(STORAGE_STAY_KEY) === '1';
    } catch {
      return false;
    }
  }

  function setStayingOnWeb(flag) {
    try {
      if (flag) {
        sessionStorage.setItem(STORAGE_STAY_KEY, '1');
      } else {
        sessionStorage.removeItem(STORAGE_STAY_KEY);
      }
    } catch {
      // ignore storage errors
    }
  }

  /**
   * 防止从 App 切回浏览器时反复死循环跳转
   */
  function shouldAutoJump(target) {
    if (target.fromSearchBar) {
      if (!CONFIG.INTERCEPT_SEARCH_BAR_PID) return false;
    } else {
      if (!CONFIG.AUTO_OPEN_ON_PIXIV_PAGE) return false;
      if (isStayingOnWeb()) return false;
    }
    try {
      const raw = sessionStorage.getItem(STORAGE_LAST_JUMP_KEY);
      if (raw) {
        const prev = JSON.parse(raw);
        if (
          prev &&
          prev.appUrl === target.appUrl &&
          Date.now() - prev.time < CONFIG.RETRY_COOLDOWN_MS
        ) {
          return false;
        }
      }
      sessionStorage.setItem(
        STORAGE_LAST_JUMP_KEY,
        JSON.stringify({ appUrl: target.appUrl, time: Date.now() })
      );
    } catch {
      // ignore storage errors
    }
    return true;
  }

  /**
   * 在页面底部显示轻提示 / 兜底悬浮条（使用 Shadow DOM 避免被原页面样式影响）
   */
  let currentHostEl = null;

  function removeFloatingBar() {
    if (currentHostEl && currentHostEl.parentNode) {
      currentHostEl.parentNode.removeChild(currentHostEl);
    }
    currentHostEl = null;
  }

  function mountFloatingBar(target, options = {}) {
    if (!CONFIG.SHOW_FLOATING_BUTTON && !options.forceShow) return;
    const render = () => {
      if (!document.body) return;
      removeFloatingBar();

      const host = document.createElement('div');
      host.id = '__pixiv_open_app_host__';
      host.style.cssText =
        'position:fixed;left:0;right:0;bottom:calc(16px + env(safe-area-inset-bottom, 0px));' +
        'z-index:2147483647;display:flex;justify-content:center;pointer-events:none;padding:0 12px;';

      const shadow = host.attachShadow ? host.attachShadow({ mode: 'open' }) : host;
      const wrapper = document.createElement('div');
      wrapper.style.cssText =
        'pointer-events:auto;display:flex;align-items:center;gap:8px;max-width:460px;width:100%;' +
        'background:rgba(20,24,33,0.94);color:#fff;border-radius:14px;padding:10px 12px;' +
        'box-shadow:0 8px 24px rgba(0,0,0,0.32);backdrop-filter:blur(10px);' +
        'font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;font-size:14px;';

      const info = document.createElement('div');
      info.style.cssText = 'flex:1;min-width:0;line-height:1.35;';

      const title = document.createElement('div');
      title.textContent = options.titleText || `在 Pixiv App 中打开`;
      title.style.cssText = 'font-weight:600;font-size:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;';

      const sub = document.createElement('div');
      sub.textContent =
        options.subText ||
        (target.fromSearchBar
          ? `已识别地址栏指令 → ${target.label}`
          : target.fromLoginRedirect
          ? `检测到登录跳转，已提取 ${target.label}`
          : target.label);
      sub.style.cssText = 'font-size:12px;color:rgba(255,255,255,0.72);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;';

      info.appendChild(title);
      info.appendChild(sub);

      const openBtn = document.createElement('a');
      openBtn.href = target.appUrl;
      openBtn.textContent = options.primaryText || '打开 App';
      openBtn.style.cssText =
        'flex-shrink:0;background:#0096fa;color:#fff;text-decoration:none;font-weight:600;' +
        'padding:8px 14px;border-radius:10px;font-size:13px;white-space:nowrap;';
      openBtn.addEventListener('click', () => {
        setStayingOnWeb(false);
      });

      wrapper.appendChild(info);
      wrapper.appendChild(openBtn);

      if (options.webFallbackUrl) {
        const webBtn = document.createElement('a');
        webBtn.href = options.webFallbackUrl;
        webBtn.textContent = '网页打开';
        webBtn.style.cssText =
          'flex-shrink:0;background:rgba(255,255,255,0.14);color:#fff;text-decoration:none;' +
          'padding:8px 10px;border-radius:10px;font-size:12px;white-space:nowrap;';
        webBtn.addEventListener('click', () => {
          removeFloatingBar();
        });
        wrapper.appendChild(webBtn);
      }

      const closeBtn = document.createElement('button');
      closeBtn.type = 'button';
      closeBtn.textContent = '✕';
      closeBtn.setAttribute('aria-label', '关闭');
      closeBtn.style.cssText =
        'flex-shrink:0;background:transparent;border:none;color:rgba(255,255,255,0.68);' +
        'font-size:16px;padding:4px 6px;cursor:pointer;line-height:1;';
      closeBtn.addEventListener('click', () => {
        if (isPixivHost(location.hostname)) {
          setStayingOnWeb(true);
        }
        removeFloatingBar();
      });
      wrapper.appendChild(closeBtn);

      shadow.appendChild(wrapper);
      document.body.appendChild(host);
      currentHostEl = host;

      if (options.autoDismissMs) {
        setTimeout(() => {
          if (currentHostEl === host) {
            removeFloatingBar();
          }
        }, options.autoDismissMs);
      }
    };

    if (document.body) {
      render();
    } else {
      document.addEventListener('DOMContentLoaded', render, { once: true });
    }
  }

  /**
   * 场景 1：当前页面本身是 Pixiv（含登录跳转页），或由地址栏输入 pidxxxxx 触发的搜索引擎页
   */
  function handleCurrentPage() {
    let target = null;
    if (isPixivHost(location.hostname)) {
      target = parsePixivUrl(location.href);
    } else if (CONFIG.INTERCEPT_SEARCH_BAR_PID && isSupportedSearchHost(location.hostname)) {
      target = parseSearchBarPidUrl(location.href);
    }

    if (!target) {
      removeFloatingBar();
      return;
    }

    if (shouldAutoJump(target)) {
      openPixivApp(target);
    }

    // 无论自动跳转是否被浏览器策略拦截，都渲染底部一键唤起悬浮条作为兜底
    if (target.fromSearchBar) {
      const stayUrl = new URL(target.webUrl);
      stayUrl.searchParams.set('stay_web', '1');
      mountFloatingBar(target, {
        forceShow: true,
        webFallbackUrl: stayUrl.toString(),
      });
    } else {
      mountFloatingBar(target);
    }
  }

  function findClosestAnchor(event) {
    if (typeof event.composedPath === 'function') {
      for (const node of event.composedPath()) {
        if (node && node.tagName === 'A' && node.href) {
          return node;
        }
      }
    }
    const el =
      event.target && event.target.nodeType === 1
        ? event.target
        : event.target && event.target.parentElement;
    return el && typeof el.closest === 'function' ? el.closest('a[href]') : null;
  }

  /**
   * 场景 2：在任意网页中点击指向 Pixiv 的链接（拥有真实用户手势，最稳定不易被拦截）
   */
  function setupLinkClickInterceptor() {
    document.addEventListener(
      'click',
      (event) => {
        if (event.defaultPrevented || event.button !== 0) return;
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;

        // 忽略脚本自身悬浮条里的点击
        if (currentHostEl && event.composedPath && event.composedPath().includes(currentHostEl)) {
          return;
        }

        const anchor = findClosestAnchor(event);
        if (!anchor) return;

        const onPixiv = isPixivHost(location.hostname);
        if (onPixiv && isStayingOnWeb()) return;
        if (!onPixiv && !CONFIG.INTERCEPT_EXTERNAL_LINKS) return;

        const target = parsePixivUrl(anchor.href);
        if (!target) return;

        event.preventDefault();
        event.stopPropagation();

        let pageHidden = false;
        const onVisibilityChange = () => {
          if (document.hidden) {
            pageHidden = true;
          }
        };
        document.addEventListener('visibilitychange', onVisibilityChange);

        openPixivApp(target);

        // 如果未成功切到 App（例如未安装或被拦截），短暂延迟后弹出兜底操作条
        setTimeout(() => {
          document.removeEventListener('visibilitychange', onVisibilityChange);
          if (!pageHidden && !document.hidden) {
            const stayUrl = new URL(target.webUrl);
            stayUrl.searchParams.set('stay_web', '1');
            mountFloatingBar(target, {
              forceShow: true,
              titleText: '未能自动唤起 Pixiv App',
              subText: `可点右侧重试，或改用网页打开 ${target.label}`,
              primaryText: '重试 App',
              webFallbackUrl: stayUrl.toString(),
              autoDismissMs: 10000,
            });
          }
        }, CONFIG.EXTERNAL_FALLBACK_DELAY_MS);
      },
      true
    );
  }

  /**
   * 监听 Pixiv / 搜索引擎 SPA 单页路由切换
   */
  function watchSpaNavigation() {
    if (!isPixivHost(location.hostname) && !isSupportedSearchHost(location.hostname)) return;

    let lastHref = location.href;
    const onUrlChange = () => {
      if (location.href === lastHref) return;
      lastHref = location.href;
      handleCurrentPage();
    };

    const wrapHistory = (method) => {
      const orig = history[method];
      if (typeof orig !== 'function') return;
      history[method] = function (...args) {
        const ret = orig.apply(this, args);
        onUrlChange();
        return ret;
      };
    };

    wrapHistory('pushState');
    wrapHistory('replaceState');
    window.addEventListener('popstate', onUrlChange);
  }

  // 启动
  handleCurrentPage();
  setupLinkClickInterceptor();
  watchSpaNavigation();
})();
