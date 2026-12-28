# Pixiv 链接直接打开 Pixiv App

一个轻量、零依赖（`@grant none`）的移动端浏览器油猴脚本：在手机浏览器中点击或打开 Pixiv 链接（即使浏览器中 Pixiv 登录已失效并被重定向到登录页）时，直接唤起本地 Pixiv 客户端打开对应作品、画师或小说。

## 一键安装

在已安装脚本管理器（Tampermonkey / Violentmonkey / Stay / Userscripts 等）的手机浏览器中点击下方链接即可直接安装：

- **Raw 直链安装**：[点击安装 pixiv-open-in-app.user.js](https://raw.githubusercontent.com/yunfengy7-cpu/pixiv-open-in-app/main/pixiv-open-in-app.user.js)

> **Via / X 浏览器**等内置脚本功能的浏览器，可直接复制 [pixiv-open-in-app.user.js](./pixiv-open-in-app.user.js) 内容新建脚本保存。

## 功能特性

- **地址栏输入 `pidxxxxx` 直达 App**：直接在手机浏览器地址栏输入 `pid12345678`（无需空格或配置搜索引擎，也支持 `pid 12345678`、`pid:12345678`、`puid123456`、`pnid12345678`）回车，脚本会自动拦截默认搜索引擎（Google / Bing / 百度 / 夸克神马 / 搜狗 / 360 / DuckDuckGo / Brave / Yahoo / Yandex 等）并直接唤起 Pixiv App。
- **外部网页点击拦截**：在 X (Twitter)、SauceNAO、Google、Reddit 等任意网页点击 Pixiv 链接时，借由真实用户手势直接唤起 App，避免先加载网页或被浏览器策略拦截。
- **直接落地页自动跳转**：从微信、QQ、Telegram 等外部应用打开到手机浏览器的 Pixiv 链接，在 `document-start` 自动尝试唤起 App，并带有防循环冷却机制。
- **登录失效页自动解包**：当网页端登录失效自动跳到 `accounts.pixiv.net/login?return_to=...` 时，自动提取原始作品/画师/小说地址并直接跳转 App。
- **防拦截兜底悬浮条**：若部分浏览器拦截非手势自动外跳，页面底部会展示「打开 App」悬浮条，点击即可一键唤起；点击 `✕` 可在当前标签页留在网页版。
- **兼容官方与第三方客户端**：默认使用通用 `pixiv://` 协议，同时兼容 iOS/Android 官方 Pixiv App 以及 PixEz、Shaft 等第三方客户端；也可在配置中指定 Android 包名强制使用 Intent 唤起。
- **仅移动端生效**：默认开启 `MOBILE_ONLY: true`，同步到桌面浏览器时不会误触发。

## 支持的链接类型

| 类型 | 支持的网页链接示例 | 唤起协议 |
| --- | --- | --- |
| 插画 / 漫画 | `/artworks/{id}`、`/en/artworks/{id}`、`/i/{id}`、`member_illust.php?illust_id={id}` | `pixiv://illusts/{id}` |
| 画师主页 | `/users/{id}`、`/en/users/{id}/...`、`/u/{id}`、`member.php?id={id}` | `pixiv://users/{id}` |
| 小说 | `/novel/show.php?id={id}`、`/n/{id}` | `pixiv://novels/{id}` |
| 小说系列 | `/novel/series/{id}` | `pixiv://novel/series/{id}` |
| 漫画 / 插画系列 | `/user/{uid}/series/{sid}` | `pixiv://illusts/series/{sid}` |
| 标签 / 搜索 | `/tags/{tag}`、`search.php?word={tag}` | `pixiv://search?word={tag}` |
| 登录重定向页 | `accounts.pixiv.net/login?return_to=...` | 自动解包后按以上规则唤起 |

## 地址栏快捷指令

在手机浏览器地址栏直接输入以下格式并回车即可跳转：

| 目标 | 输入示例 | 唤起协议 |
| --- | --- | --- |
| 作品（PID） | `pid12345678`、`pid 12345678`、`pid:12345678`、`pixiv12345678` | `pixiv://illusts/12345678` |
| 画师（UID） | `puid123456`、`puid 123456`、`pixiv user 123456` | `pixiv://users/123456` |
| 小说（NID） | `pnid12345678`、`pnid 12345678`、`pixiv novel 12345678` | `pixiv://novels/12345678` |

## 常用配置项

在脚本顶部 `CONFIG` 对象中可按需调整：

```js
const CONFIG = {
  MOBILE_ONLY: true,              // 仅在手机/平板端生效
  AUTO_OPEN_ON_PIXIV_PAGE: true,  // 打开 Pixiv 网页时自动尝试唤起 App
  INTERCEPT_SEARCH_BAR_PID: true, // 在地址栏输入 pid12345678 时自动识别并唤起 App
  INTERCEPT_EXTERNAL_LINKS: true, // 在其他网页点击 Pixiv 链接时直接唤起 App
  SHOW_FLOATING_BUTTON: true,     // 在 Pixiv 网页底部显示一键唤起悬浮条
  ANDROID_PACKAGE: '',            // 留空使用 pixiv://；填 'jp.pxv.android' 强制用 Android Intent 唤起官方 App
  RETRY_COOLDOWN_MS: 8000,
  EXTERNAL_FALLBACK_DELAY_MS: 1200,
};
```

## 开源协议

[MIT](./LICENSE)
