// L2 Human Understood
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import http from "node:http";
import os from "node:os";
import { execFile } from "node:child_process";

const ROOT = import.meta.dirname;
const BLOG_DIR = path.join(ROOT, "blog");
const templatesDir = path.join(ROOT, "_includes");
const JSON_PATH = path.join(BLOG_DIR, "bloglist.json");
const GITIGNORE_PATH = path.join(ROOT, ".gitignore");

const INDEX_PATH = path.join(ROOT, "index.html");
const CHROME_PATH = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const BIG_CARDS = ["1枚絵MV史の試論", "25年 日記", "26年前期 日記", "26年後期 日記", "Cosmic Standard font", "Omniverse Lifegame"];
const TWEET_ACCOUNTS = { hazuqu: "hazuqu", sian: "olime_sian", yimiru: "Ph_wa_Yimiru" };
const BSKY_ACCOUNTS = { yimiru: "ph-wa-yimiru.bsky.social" };
const TWEET_COUNT = 2;
const TWEET_TTL = 30 * 60 * 1000;const NITTER_INSTANCES = [
    "https://nitter.perennialte.ch",
    "https://xcancel.com",
    "https://nitter.poast.org",
    "https://nitter.tiekoetter.com",
    "https://nitter.space",
    "https://lightbrd.com",
    "https://nitter.privacydev.net",
    "https://nitter.net",
];

const SITE = "https://ideoaves.github.io";
const BLOG_URL = `${SITE}/blog/`;
const BLOG_TITLE = "Ideoaves のブログ";
const UNTITLED = /^(無題のファイル|Untitled)( \d+)?\.md$/;
const PRIVATE_NOTICE = '<p><span class="引用">この記事はプライベート公開中です</span></p>\n';

// parser.mjsを読み直す
let txt2html, renderArticleBody, escapeAttr, isAbsoluteUrl, plainText;
async function loadParser() {
    const url = pathToFileURL(path.join(ROOT, "parser.mjs")).href;
    ({ txt2html, renderArticleBody, escapeAttr, isAbsoluteUrl, plainText } = await import(`${url}?${Date.now()}`));
}

// CRLFとLF変換たちの装置
function readText(file) {
    return fs.readFileSync(file, "utf-8").replace(/\r\n|\r/g, "\n");
}
function writeText(file, text) {
    fs.writeFileSync(file, text.replace(/\r\n|\r|\n/g, "\r\n"), "utf-8");
}
// テンプレ読み込み装置
function template(name) {
    const [file, section] = name.split("#");
    const text = readText(path.join(templatesDir, file));
    if (!section) return text;
    const parts = text.split(/^<!-- (.+?) -->\n/m);
    return parts[parts.indexOf(section, 1) + 1] ?? "";
}
// 行頭の字下げ装置
function indentAt(text, at) {
    const lineStart = text.lastIndexOf("\n", at) + 1;
    const indent = text.slice(lineStart, at);
    return /^[ \t]*$/.test(indent) ? indent : "";
}

// templateのプレースホルダをその行の字下げに合わせてvalueで置き換える
function fillSlot(template, placeholder, value) {
    const at = template.indexOf(placeholder);
    if (at === -1) return template;
    const pad = indentAt(template, at);
    if (value === "") return template.split(`${pad}${placeholder}\n`).join("").split(placeholder).join("");
    const indented = value
        .split("\n")
        .map((line, i) => (i === 0 || line.trim() === "" ? line : pad + line))
        .join("\n");
    return template.split(placeholder).join(indented);
}

// md冒頭の設定読み
function readFrontMatter(text) {
    if (!text.startsWith("---\n")) return [{}, text];
    const end = text.indexOf("\n---\n", 4);
    if (end === -1) return [{}, text];
    const data = {};
    const lines = text.slice(4, end).split("\n");
    for (let i = 0; i < lines.length; i++) {
        const m = lines[i].match(/^([^:\s][^:]*):\s*(.*)$/);
        if (!m) continue;
        const key = m[1].trim();
        let value = m[2].trim();
        if (/^\|[-+]?$/.test(value)) {
            const buf = [];
            while (i + 1 < lines.length && (lines[i + 1].startsWith("  ") || lines[i + 1].trim() === "")) {
                buf.push(lines[++i].slice(2));
            }
            data[key] = buf.join("\n").replace(/\s+$/, "");
            continue;
        }
        if (value.startsWith('"') && value.endsWith('"')) value = value.slice(1, -1);
        data[key] =
            value === "true" ? true : value === "false" ? false : /^\d+$/.test(value) ? Number(value) : value;
    }
    return [data, text.slice(end + 5)];
}

// 日付:の自動補完
function stampDate(file, raw) {
    const stat = fs.statSync(file);
    const created = new Date((stat.birthtimeMs || stat.mtimeMs) + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const line = `日付: "${created}"\n` + (/^hide:/m.test(raw) ? "" : "hide: true\n");
    const end = raw.startsWith("---\n") ? raw.indexOf("\n---\n", 4) : -1;
    if (end === -1) return `---\n${line}---\n\n${raw}`;
    const head = raw.slice(4, end + 1);
    const filled = /^日付:.*\n/m.test(head) ? head.replace(/^日付:.*\n/m, line) : line + head;
    return raw.slice(0, 4) + filled + raw.slice(end + 1);
}

// [ithum ] OR 最初の画像をサムネとする。画像がなければYouTubeのサムネを使う
function coverImage(images) {
    return (images.find((img) => img.thumb) ?? images.find((img) => !img.video) ?? images[0])?.src ?? "";
}

// 冒頭n文字ぶんのサマリー
function summarize(bodyHtml, n) {
    const text = plainText(bodyHtml.replace(/<div class="目次">.*?<\/div>/gs, ""))
        .trim()
        .replace(/\s+/g, " ");
    return text.length > n ? text.slice(0, n) + "..." : text;
}

// XML用に"'"を追加したエスケープ装置
function escapeXml(text) {
    return escapeAttr(text).replaceAll("'", "&apos;");
}

// 日付をRSSのタイムスタンプに変換
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function rfc822(dateStr) {
    const d = new Date(`${dateStr}T00:00:00Z`);
    if (Number.isNaN(d.getTime())) return "";
    const dd = String(d.getUTCDate()).padStart(2, "0");
    return `${WEEKDAYS[d.getUTCDay()]}, ${dd} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()} 00:00:00 +0900`;
}

// frameに対する流し込み
function renderPage(inner, meta) {
    let html = template("frame.html");
    html = fillSlot(html, "<ページの中身>", inner.trim());
    html = fillSlot(html, "<フッター>", meta.footer ?? "");
    html = fillSlot(html, "<タイトル>", meta.title ? escapeAttr(meta.title) + " " : "");
    html = fillSlot(html, "<説明>", escapeAttr(meta.description ?? ""));
    html = fillSlot(html, "<SNSのタイトル>", escapeAttr(meta.title || "Ideoaves"));
    html = fillSlot(html, "<画像>", escapeAttr(meta.image || `${SITE}/img/icon.png`));
    html = fillSlot(html, "<ロゴclass>", meta.logo === false ? "" : meta.bigLogo ? "大きな ロゴ" : "ロゴ");
    html = fillSlot(html, "<headの追加>", meta.head ?? "");
    html = fillSlot(
        html,
        "<RSS用>",
        meta.rss ? `<link rel="alternate" type="application/rss+xml" title="${BLOG_TITLE}" href="/blog/rss.xml">` : "",
    );
    return html;
}

function makeCard(b, base = "") {
    const authors = b.author
        .split(/\s+/)
        .filter(Boolean)
        .map((author) => `${author}の記事`)
        .join(" ");
    let card = template("ブログ.html#ブログのカード").trimEnd();
    card = fillSlot(card, "<カードclass>", escapeAttr(authors ? `ブログ ${authors}` : "ブログ"));
    card = fillSlot(card, "<ブログURL>", escapeAttr(base + b.filename));
    card = fillSlot(card, "<サムネイル>", b.img ? `<img alt="" src="${escapeAttr(isAbsoluteUrl(b.img) ? b.img : base + b.img)}">` : "");
    card = fillSlot(card, "<タイトル>", b.title);
    card = fillSlot(card, "<日付>", b.date);
    card = fillSlot(card, "<サマリー>", b.img ? "" : `<div class="ブログの最初">${b.summary}<br></div>`);
    return card;
}

function readWorks() {
    const html = readText(path.join(ROOT, "works.html")).replaceAll("&amp;", "&");
    return html
        .split('<div class="マス">')
        .slice(1)
        .map((cell) => {
            const heading = cell.match(/<h2 id="([^"]*)">([\s\S]*?)<\/h2>/);
            const link = cell.match(/<a href="([^"]*)">([\s\S]*?)<\/a>/);
            const video = cell.match(/youtube\.com\/embed\/([^"?]+)/);
            const img = cell.match(/<img[^>]*src="([^"]*)"/)?.[1] ?? (video ? `https://img.youtube.com/vi/${video[1]}/hqdefault.jpg` : "");
            const text = plainText(cell.replace(/<h2[\s\S]*?<\/h2>|<div class="作った人たち">[\s\S]*?<\/div>/g, "")).trim().replace(/\s+/g, " ");
            return {
                author: "",
                filename: heading ? `works.html#${heading[1]}` : (link?.[1] ?? "works.html"),
                title: plainText(heading?.[2] ?? link?.[2] ?? ""),
                img,
                date: plainText(cell.match(/<div class="作った人たち">([\s\S]*?)<\/div>/)?.[1] ?? ""),
                summary: text.length > 100 ? text.slice(0, 100) + "..." : text,
            };
        });
}

function readNotes() {
    return fs
        .readdirSync(ROOT)
        .filter((name) => name.endsWith(".md") && !UNTITLED.test(name))
        .map((name) => [name.slice(0, -3), ...readFrontMatter(readText(path.join(ROOT, name)))])
        .filter(([, meta, content]) => meta.id && !meta.hide && content.trim())
        .map(([title, meta, content]) => ({
            title,
            meta,
            node: title.replace(/[\s"&<>]+/g, "-"),
            page: `${encodeURIComponent(title)}.html`,
            posts: content
                .split(/^---$/m)
                .map((post) => post.trim())
                .filter(Boolean)
                .map((post, i, all) => {
                    const { bodyHtml, links, urls } = txt2html("mokuzi=0\n" + post, false);
                    const single = all.length === 1;
                    return {
                        bodyHtml: bodyHtml.replaceAll('src="blog_img/', 'src="blog/blog_img/'),
                        links,
                        urls,
                        hash: single ? "" : `#独り言-${i}`,
                        title: single ? title : `${title}#${i}`,
                        label: single ? title : summarize(bodyHtml, 20) || title,
                    };
                }),
        }))
        .filter((note) => note.posts.length);
}

function noteNodes(notes) {
    const card = (note, post, attrs, heading = "") =>
        `<div class="地図のノード 地図のカード 独り言" ${attrs}><a href="${note.page}${post.hash}">${heading}<div class="独り言の本文">${post.bodyHtml.replace(/<\/?a\b[^>]*>/g, "")}</div></a></div>`;
    return notes
        .flatMap((note) => {
            const attrs = `id="${note.node}" data-ノード="${note.node}" data-つながり="${escapeAttr(note.meta.id)}"`;
            const heading = `<h1>${escapeAttr(note.title)}</h1>`;
            if (note.posts.length === 1) return [card(note, note.posts[0], attrs, heading)];
            return [
                `<div class="地図のノード" ${attrs} style="--幅:250px"><a href="${note.page}">${heading}</a></div>`,
                ...note.posts.map((post, i) => card(note, post, `data-ノード="${note.node}-${i}" data-つながり="${note.node}"`)).reverse(),
            ];
        })
        .join("\n\n\n");
}

async function nitterFeed(user, instances = NITTER_INSTANCES) {
    if (!instances.length) return "";
    const xml = await fetch(`${instances[0]}/${user}/rss`, { headers: { "User-Agent": "Mozilla/5.0" }, signal: AbortSignal.timeout(15000) })
        .then((res) => (res.ok ? res.text() : ""))
        .catch(() => "");
    return xml.includes("<item>") ? xml : nitterFeed(user, instances.slice(1));
}

function parseTweets(xml, user) {
    const tag = (item, name) => item.match(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`))?.[1] ?? "";
    return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)]
        .map((m) => m[1])
        .filter((item) => tag(item, "dc:creator").toLowerCase() === `@${user}`.toLowerCase() && !tag(item, "title").startsWith("R to @"))
        .map((item) => ({
            user,
            time: Date.parse(tag(item, "pubDate")),
            html: tag(item, "description")
                .replace(/^<!\[CDATA\[|\]\]>$/g, "")
                .replace(/<hr\s*\/?>[\s\S]*/, "")
                .replace(/<\/?a\b[^>]*>/g, "")
                .replace(/<br>\s*(Video|GIF)\s*<br>/g, "")
                .replace(/<img src="[^"]*?\/pic\/([^"]+)"[^>]*>/g, (_, pic) => {
                    const src = decodeURIComponent(pic).replace(/^orig\//, "");
                    return `<img alt="" src="${src.startsWith("http") ? src : `https://pbs.twimg.com/${src}`}">`;
                }),
            link: tag(item, "link").replace(/^https?:\/\/[^/]+/, "https://x.com").replace(/#m$/, ""),
        }));
}

async function bskyPosts(handle) {
    if (!handle) return [];
    const json = await fetch(`https://public.api.bsky.app/xrpc/app.bsky.feed.getAuthorFeed?actor=${handle}&limit=10&filter=posts_no_replies`, { signal: AbortSignal.timeout(15000) })
        .then((res) => (res.ok ? res.json() : {}))
        .catch(() => ({}));
    return (json.feed ?? [])
        .filter((f) => !f.reason)
        .map(({ post }) => {
            const media = post.embed?.media ?? post.embed;
            const pics = [...(media?.images ?? []).map((img) => [img.thumb, img.aspectRatio]), ...(media?.items ?? []).map((img) => [img.thumbnail, img.aspectRatio]), ...(media?.thumbnail ? [[media.thumbnail, media.aspectRatio]] : [])];
            return {
                user: handle,
                time: Date.parse(post.record.createdAt),
                html: `<p>${escapeXml(post.record.text).replace(/\n/g, "<br>")}</p>${pics.map(([src, size]) => `<img alt="" src="${src}"${size ? ` width="${size.width}" height="${size.height}"` : ""}>`).join("")}`,
                link: `https://bsky.app/profile/${handle}/post/${post.uri.split("/").pop()}`,
            };
        });
}

let tweetNodes = "";
let tweetsAt = 0;
let tweetFeeds = {};
let tweetChanged = false;
async function fetchTweets() {
    if (Date.now() - tweetsAt < TWEET_TTL) return;
    tweetsAt = Date.now();
    const owners = [...new Set([...Object.keys(TWEET_ACCOUNTS), ...Object.keys(BSKY_ACCOUNTS)])];
    const feeds = await Promise.all(
        owners.map(async (owner) => {
            const user = TWEET_ACCOUNTS[owner];
            const [xml, sky] = await Promise.all([user ? nitterFeed(user) : "", bskyPosts(BSKY_ACCOUNTS[owner])]);
            const posts = [...parseTweets(xml, user), ...sky].sort((a, b) => b.time - a.time).slice(0, TWEET_COUNT);
            return [owner, posts.length ? posts : (tweetFeeds[owner] ?? [])];
        }),
    );
    const linksOf = (list) => JSON.stringify(list.map(([owner, posts]) => [owner, posts.map((t) => t.link)]));
    if (Object.keys(tweetFeeds).length && linksOf(feeds) !== linksOf(Object.entries(tweetFeeds))) tweetChanged = true;
    tweetFeeds = Object.fromEntries(feeds);
    tweetNodes = feeds
        .flatMap(([owner, posts]) =>
            posts.map(
                (t, i) =>
                    `<div class="地図のノード 地図のカード ツイート" data-ノード="tweet-${owner}-${i}" data-つながり="${owner}" data-時刻="${t.time}"><a href="${t.link}"><div class="ツイートの見出し 小さい文字"><span>@${t.user}</span><span>${new Date(t.time).toLocaleDateString("ja-JP", { timeZone: "Asia/Tokyo", month: "2-digit", day: "2-digit" })}</span></div><div class="ツイートの本文">${t.html.replace(/(<img[^>]*>)([\s\S]*)/, (_, first, rest) => first + rest.replace(/<img[^>]*>/g, ""))}</div></a></div>`,
            ),
        )
        .join("\n\n\n");
    console.log(`ツイート取得：${feeds.map(([owner, posts]) => `${owner} ${posts.length}件`).join("、")}`);
}

function writeIndex(articlesSorted, notes) {
    const card = (id, html, owners, title) =>
        `<div class="地図のノード 地図のカード${BIG_CARDS.includes(title) ? " 大きいカード" : ""}" data-ノード="${id}" data-つながり="${owners.filter(Boolean).join(" ")}">${html}</div>`;
    const cards = [
        ...articlesSorted.map((b) => card(`card-${b.filename}`, makeCard(b, "blog/"), b.author.split(/\s+/), b.title)),
        ...readWorks().map((work, i) => card(`work-${i}`, makeCard(work), ["ようこそ"], work.title)),
    ].join("\n\n\n");

    const old = readText(path.join(ROOT, "old", "index.html"));
    const desktop = old.match(/<div class="デスクトップ">[\s\S]*?<\/script>/)?.[0] ?? "";
    const inner = `<div class="地図の外"><div class="地図">
<svg class="地図の線"></svg>
${template("main_nodes.html").trimEnd()}


${noteNodes(notes)}


${tweetNodes}


${cards}
</div></div>
${desktop}`;
    writeText(
        INDEX_PATH,
        renderPage(inner, {
            description: "表現をしています",
            logo: false,
            head: `${old.match(/<style>[\s\S]*?<\/style>/)?.[0] ?? ""}\n<script defer src="/nodemap.js"></script>`,
        }),
    );
    bakeLayout();
}

let bakeCount = 0;
function bakeLayout() {
    if (!fs.existsSync(CHROME_PATH)) return;
    const turn = ++bakeCount;
    const types = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".jpg": "image/jpeg", ".gif": "image/gif", ".svg": "image/svg+xml", ".webp": "image/webp", ".avif": "image/avif", ".ttf": "font/ttf" };
    const server = http.createServer((req, res) => {
        const file = path.join(ROOT, decodeURIComponent(new URL(req.url, "http://x").pathname));
        fs.readFile(file, (error, data) => {
            res.writeHead(error ? 404 : 200, { "Content-Type": types[path.extname(file)] ?? "application/octet-stream" });
            res.end(data);
        });
    });
    server.listen(0, () => {
        const url = `http://localhost:${server.address().port}/index.html?record`;
        const args = ["--headless=new", "--disable-gpu", `--user-data-dir=${path.join(os.tmpdir(), "ideoaves-bake")}`, "--window-size=1400,1000", "--virtual-time-budget=20000", "--dump-dom", url];
        execFile(CHROME_PATH, args, { maxBuffer: 64 * 1024 * 1024 }, (error, dom) => {
            server.close();
            if (error || turn !== bakeCount) return;
            const found = dom.match(/data-配置="([^"]*)"/);
            if (!found) return console.log("配置の焼き込みに失敗");
            const unescaped = found[1].replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&#39;/g, "'").replace(/&amp;/g, "&");
            const layout = JSON.parse(unescaped);
            const html = readText(INDEX_PATH)
                .replace('<div class="地図">', `<div class="地図 配置済み" style="width:${layout.width};height:${layout.height}">`)
                .replace('<svg class="地図の線"></svg>', `<svg class="地図の線" width="${parseFloat(layout.width)}" height="${parseFloat(layout.height)}">${layout.svg}</svg>`)
                .replace(/<div class="(地図のノード[^"]*)"([^>]*)>/g, (tag, cls, attrs) => {
                    const node = layout.nodes[attrs.match(/data-ノード="([^"]*)"/)?.[1]];
                    if (!node) return tag;
                    const style = attrs.match(/ style="([^"]*)"/)?.[1] ?? "";
                    const placed = `${style ? style + ";" : ""}left:${node.left};top:${node.top};${node.width ? `width:${node.width};` : ""}clip-path:path('${node.clip}')`;
                    return `<div class="${cls}${node.link ? " リンクのノード" : ""}"${attrs.replace(/ style="[^"]*"/, "")} style="${placed}" data-寸法="${node.size}">`;
                });
            writeText(INDEX_PATH, html);
            console.log("配置を焼き込み");
            if (!tweetChanged) return;
            tweetChanged = false;
            execFile("git", ["commit", "-m", "tweet", "index.html"], { cwd: ROOT }, (commitError) =>
                commitError ? console.log("tweetのcommitに失敗") : execFile("git", ["push"], { cwd: ROOT }, (pushError) => console.log(pushError ? "tweetのpushに失敗" : "tweetをpush")),
            );
        });
    });
}

// 本体
export function build() {
    let blogsData = {};
    try {
        blogsData = JSON.parse(readText(JSON_PATH));
    } catch {
        blogsData = {};
    }

    // 記事を読んで日付などを足して保存
    const articles = fs
        .readdirSync(BLOG_DIR)
        .filter((name) => name.endsWith(".md") && !UNTITLED.test(name))
        .map((filename) => {
            const file = path.join(BLOG_DIR, filename);
            let raw = readText(file);
            if (!readFrontMatter(raw)[0]["日付"]) {
                raw = stampDate(file, raw);
                writeText(file, raw);
                console.log(`  ${filename}: 日付とhideを書き足し。hideを消すと書き出`);
            }
            const [data, content] = readFrontMatter(raw);
            const isPrivate = data.hide === "private";
            const config = [];
            if (data.id) config.push(`id=${data.id}`);
            if (data.mokuzi !== undefined) config.push(`mokuzi=${data.mokuzi}`);
            return {
                filename,
                title: filename.slice(0, -3),
                date: String(data["日付"] ?? ""),
                head: data.head,
                hide: data.hide === true,
                private: isPrivate,
                text: config.map((line) => line + "\n").join("") + content.trim(),
            };
        });

    // 日付の順に
    articles.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));

    // 名前決めと固定
    function nextName(date, used, n = 1) {
        const name = n === 1 ? `${date}.html` : `${date}-${String(n).padStart(2, "0")}.html`;
        return used.has(name) ? nextName(date, used, n + 1) : name;
    }
    const previousNames = new Map(Object.values(blogsData).map((b) => [b.date, b.filename]));
    const usedNames = new Set();
    for (const a of articles) {
        const name = previousNames.get(a.date) ?? nextName(a.date, usedNames);
        a.outputFilename = name;
        usedNames.add(name);
    }
    for (const a of articles) a.parsed = txt2html(a.text, false);

    // json更新
    const list = {};
    for (const a of articles) {
        if (a.hide) continue;
        list[a.outputFilename] = {
            filename: a.outputFilename,
            md: a.filename,
            title: a.title,
            img: coverImage(a.parsed.images),
            summary: summarize(a.parsed.bodyHtml, 100),
            date: a.date,
            author: a.parsed.authorId,
            links: a.parsed.links,
            urls: a.parsed.urls,
            private: a.private,
        };
    }

    // link.htmlのhrefを作る
    const notes = readNotes();
    const noteList = Object.fromEntries(
        notes
            .flatMap((note) => [
                { filename: `../${note.page}`, title: note.title },
                ...note.posts.map(({ hash, title, label, links, urls }) => ({ filename: `../${note.page}${hash}`, title, label, links, urls })),
            ])
            .map((entry) => [entry.title, entry]),
    );
    const titleToFile = new Map([...Object.values(noteList), ...Object.values(list)].map((b) => [b.title, b.filename]));
    function nodeAnchor(node, base) {
        const file = titleToFile.get(node);
        const href = base + (file ?? `link.html?t=${encodeURIComponent(node)}`);
        return `<a class="${file ? "記事リンク" : "記事リンク 空リンク"}" href="${escapeAttr(href)}">`;
    }
    const resolveLinks = (html, base = "") =>
        html.replace(/<a class="記事リンク" data-記事="([^"]*)">/g, (whole, node) => nodeAnchor(node.replaceAll("&amp;", "&"), base));

    // 記事ページ
    for (const a of articles) {
        const bodyHtml = resolveLinks(a.parsed.bodyHtml);
        const cover = coverImage(a.parsed.images);
        const inner = fillSlot(
            fillSlot(
                template("ブログ.html#記事の枠").trimEnd(),
                "<ブログの中身>",
                renderArticleBody({ ...a.parsed, title: a.title, date: a.date, bodyHtml, notice: a.private ? PRIVATE_NOTICE : "" }),
            ),
            "<記事のタイトル>",
            escapeAttr(a.title),
        );
        writeText(
            path.join(BLOG_DIR, a.outputFilename),
            renderPage(inner, {
                title: a.title,
                description: summarize(bodyHtml, 20),
                head: a.head,
                image: !cover || isAbsoluteUrl(cover) ? cover : `${BLOG_URL}${cover}`,
                rss: true,
                footer: template("ブログ.html#承認欲求").trimEnd(),
            }),
        );
    }

    // 本文のないページ。
    writeText(
        path.join(BLOG_DIR, "link.html"),
        renderPage(fillSlot(template("ブログ.html#リンクの枠").trimEnd(), "<ブログの中身>", '<h1 class="リンクのタイトル"></h1>'), {
            title: "リンク",
            description: "リンクページ",
            rss: true,
        }),
    );

    // 新しい順の一覧とRSS。未来の日付はRSSに出さない, 並びが壊れて購読側に迷惑をかけるため。
    const sorted = Object.values(list).filter((b) => !b.private).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
    const todayJST = new Date(Date.now() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const cards = sorted.map((b) => makeCard(b)).join("\n");
    writeIndex(sorted, notes);
    writeText(
        path.join(BLOG_DIR, "index.html"),
        renderPage(fillSlot(template("ブログ.html#ブログの一覧").trimEnd(), "<記事カード>", cards), {
            title: "blogs",
            description: "Ideoavesのブログ",
            rss: true,
        }),
    );
    const feed = sorted.filter((b) => b.date <= todayJST);
    const items = feed
        .map((b) => {
            let item = template("ブログ.html#RSSの記事").trimEnd();
            item = fillSlot(item, "<タイトル>", escapeXml(b.title));
            item = fillSlot(item, "<URL>", escapeXml(`${BLOG_URL}${b.filename}`));
            item = fillSlot(item, "<日付>", rfc822(b.date));
            item = fillSlot(item, "<参加者>", b.author ? `<dc:creator>${escapeXml(b.author)}</dc:creator>` : "");
            item = fillSlot(item, "<サマリー>", escapeXml(b.summary));
            return item;
        })
        .join("\n");
    let rss = fillSlot(template("ブログ.html#RSS"), "<記事たち>", items);
    rss = fillSlot(rss, "<最終更新>", feed.length ? rfc822(feed[0].date) : "");
    writeText(path.join(BLOG_DIR, "rss.xml"), rss);

    writeText(JSON_PATH, JSON.stringify({ ...noteList, ...list }, null, 4) + "\n");

    // hideの記事とそこでしか使わない画像はHTMLは作り、gitには載せない
    const MARK = "# hide記事";
    const [hiddenImages, shownImages] = [true, false].map(
        (hide) =>
            new Set(
                articles
                    .filter((a) => a.hide === hide)
                    .flatMap((a) => a.parsed.images.map((img) => img.src))
                    .filter((src) => !isAbsoluteUrl(src)),
            ),
    );
    const drafts = [
        ...articles.filter((a) => a.hide).map((a) => `blog/${a.outputFilename}`),
        ...[...hiddenImages].filter((src) => !shownImages.has(src)).map((src) => `blog/${src}`),
    ];
    const kept = readText(GITIGNORE_PATH).split(MARK)[0].replace(/\s+$/, "");
    writeText(GITIGNORE_PATH, drafts.length ? `${kept}\n\n${MARK}\n${drafts.join("\n")}\n` : `${kept}\n`);

    for (const note of notes) {
        const posts = note.posts.map(
            (post) =>
                `<div class="独り言の記事"${post.hash ? ` id="${post.hash.slice(1)}"` : ""}>\n${resolveLinks(post.bodyHtml, "blog/")}\n<div class="関連記事" data-記事="${escapeAttr(post.title)}" hidden></div>\n</div>`,
        );
        writeText(
            path.join(ROOT, `${note.title}.html`),
            renderPage(`<h1>${escapeAttr(note.title)}</h1>\n${posts.join("\n<hr>\n")}`, { ...note.meta, title: note.title, rss: false }),
        );
    }

    console.log(
        `更新、いえい。（記事 ${articles.length} 本、RSS ${feed.length} 件）`,
    );
}

// ファイル監視　起動しておけば実質リアルタイム更新。
function watch() {
    let timer = null;
    const rebuild = () => {
        clearTimeout(timer);
        timer = setTimeout(async () => {
            try {
                await loadParser();
                await fetchTweets();
                build();
            } catch (e) {
                console.error(e.message);
            }
        }, 120);
    };
    for (const [dir, watchExt, recursive] of [
        [ROOT, /\.md$|^parser\.mjs$|^works\.html$/, true],
        [templatesDir, /\.(html|xml)$/, false],
    ]) {
        fs.watch(dir, { recursive }, (event, name) => {
            if (name && watchExt.test(name)) rebuild();
        });
    }
    setInterval(rebuild, TWEET_TTL);
    console.log("更新中");
}

await loadParser();
await fetchTweets();
build();
if (process.argv.includes("--watch")) watch();
