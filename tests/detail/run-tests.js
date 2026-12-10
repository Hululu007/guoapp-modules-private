const fs = require("fs");
const path = require("path");
const vm = require("vm");
const { JSDOM } = require("jsdom");

function convert(node) {
  if (!node) {
    return null;
  }
  if (node.nodeType === 3) {
    return { text: node.data };
  }
  if (node.nodeType === 9) {
    return { tag: "#document", attrs: {}, children: Array.from(node.childNodes).map(convert).filter(Boolean) };
  }
  if (node.nodeType !== 1) {
    return null;
  }
  const attrs = {};
  for (const attr of Array.from(node.attributes)) {
    attrs[attr.name] = attr.value;
  }
  const children = Array.from(node.childNodes).map(convert).filter(Boolean);
  return { tag: node.tagName.toLowerCase(), attrs, children };
}

function parseHtml(html) {
  const dom = new JSDOM(html, { contentType: "text/html" });
  return convert(dom.window.document);
}

const root = __dirname;
const cases = [
  {
    name: "javboys",
    slug: "coco569-04",
    expect: {
      title: "COCO569-04",
      intro: "片商：CKオリジナル。演员：大周 Taishu、雄星 Yusei",
      categoryName: "CKオリジナル",
      duration: "",
      tags: ["CKオリジナル", "大周 Taishu", "雄星 Yusei"],
      descPrefix: "片商：CKオリジナル。演员：大周 Taishu、雄星 Yusei\n[解禁Special]",
      descIncludes: ["無我夢中でチンポをしゃぶり合い"],
      coverEndsWith: "cover.jpg",
    },
  },
  {
    name: "gaypornhot",
    slug: "dragon-rojo-milo-kleos",
    expect: {
      title: "Dragon Rojo & Milo Kleos",
      intro: "片商：OnlyFans。演员：Dragon Rojo、Milo Kleos",
      categoryName: "OnlyFans",
      duration: "32:18",
      tags: ["OnlyFans", "Dragon Rojo", "Milo Kleos"],
      descPrefix: "片商：OnlyFans。演员：Dragon Rojo、Milo Kleos\nMilo has the body of a Greek god",
      descIncludes: ["the passion is palpable and fiery"],
      coverEndsWith: "REGETY4EY43732.webp",
    },
  },
  {
    name: "netfuck",
    slug: "chxnos-txchxnos-4",
    expect: {
      title: "Chxnos @TxChxnos #4",
      intro: "片商：Onlyfans。演员：Chxnos @TxChxnos",
      categoryName: "Onlyfans",
      duration: "26:22",
      tags: ["Onlyfans", "Chxnos @TxChxnos"],
      descPrefix: "片商：Onlyfans。演员：Chxnos @TxChxnos",
      descIncludes: [],
      coverEndsWith: "chxnos.jpg",
    },
  },
];

let failures = 0;
function check(label, actual, expected) {
  const ok = actual === expected;
  if (!ok) {
    failures += 1;
    console.log("FAIL", label, "\n  actual:  ", JSON.stringify(actual), "\n  expected:", JSON.stringify(expected));
  } else {
    console.log("ok  ", label);
  }
}

for (const item of cases) {
  const source = fs.readFileSync(path.join(root, "..", "..", item.name, "main.js"), "utf8") + "\n;module.exports.__detailPage = detailPage;\n";
  const module = { exports: {} };
  const html = fs.readFileSync(path.join(root, "fixtures", item.name + ".html"), "utf8");
  const host = {
    source: item.name,
    fetchText: () => ({ body: html, url: "https://www." + item.name + ".com/" + item.slug + "/" }),
    parseHtml: parseHtml,
    resolveUrl: (base, rel) => new URL(rel, base).href,
    dramaId: (slug) => item.name + ":" + slug,
    chapterId: (slug, index) => item.name + ":" + slug + ":" + index,
    log: () => {},
    cacheGet: () => null,
    cacheSet: () => {},
    loadState: () => null,
    saveState: () => {},
  };
  const context = vm.createContext({ module, host, console });
  try {
    vm.runInContext(source, context, { filename: item.name + "/main.js" });
  } catch (error) {
    failures += 1;
    console.log("FAIL", item.name, "load:", error.message);
    continue;
  }
  let page;
  try {
    page = module.exports.__detailPage(item.slug);
  } catch (error) {
    failures += 1;
    console.log("FAIL", item.name, "detailPage:", error.message);
    continue;
  }
  const drama = page.drama;
  console.log("----", item.name);
  check(item.name + " title", drama.title, item.expect.title);
  check(item.name + " intro", drama.intro, item.expect.intro);
  check(item.name + " categoryName", drama.categoryName, item.expect.categoryName);
  check(item.name + " duration", drama.duration, item.expect.duration);
  check(item.name + " tags", JSON.stringify(drama.tags), JSON.stringify(item.expect.tags));
  check(item.name + " descPrefix", drama.desc.slice(0, item.expect.descPrefix.length), item.expect.descPrefix);
  for (const part of item.expect.descIncludes) {
    const hit = drama.desc.indexOf(part) >= 0;
    if (!hit) {
      failures += 1;
      console.log("FAIL", item.name + " desc missing:", part);
    }
  }
  check(item.name + " cover", drama.cover.endsWith(item.expect.coverEndsWith), true);
  // 相关影片卡片（正文区之外）里的分类/演员/时长不能串进来。
  check(item.name + " no related category", drama.tags.indexOf("Evil Studio") < 0, true);
  check(item.name + " no related actor", drama.tags.indexOf("Evil Actor") < 0, true);
  check(item.name + " no related duration", drama.duration === "05:00", false);
}

console.log(failures === 0 ? "\nALL PASS" : "\nFAILURES: " + failures);
process.exit(failures === 0 ? 0 : 1);
