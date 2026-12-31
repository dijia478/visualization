// 与房贷页面共用本地服务和 Playwright。拦截排名接口，避免写入本机数据。
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { readFile } = require("node:fs/promises");
const { chromium } = require("playwright");

const url = process.env.WORK_COST_URL || "http://127.0.0.1:8080/workCost/index.html";
let browser;
before(async () => { browser = await chromium.launch({ channel: "chrome" }); });
after(async () => { await browser.close(); });

async function openPage(t, { width = 1280, height = 800, respond, reducedMotion = "reduce" } = {}) {
    const p = await browser.newPage({
        viewport: { width, height }, isMobile: width < 760, hasTouch: width < 760,
        reducedMotion, locale: "zh-CN", serviceWorkers: "block",
    });
    t.after(() => p.close());
    p.setDefaultTimeout(5000);
    const requests = [];
    const preparations = [];
    await p.route("**/workCost/**", route => {
        const request = route.request();
        if (!["fetch", "xhr"].includes(request.resourceType())) return route.continue();
        assert.equal(request.method(), "POST");
        const path = new URL(request.url()).pathname;
        if (path === "/workCost/save/visitor") {
            preparations.push(request);
            assert.equal(request.postData(), null);
            return route.fulfill({ json: { code: 200, data: true } });
        }
        assert.equal(path, "/workCost/save");
        assert.equal(request.headers()["x-workcost-prepared"], "1");
        requests.push(request);
        return respond ? respond(route) : route.abort();
    });
    await p.goto(url);
    return { p, requests, preparations };
}

async function reveal(p) {
    await p.click("#reveal");
    await p.waitForSelector("#revealed");
}

test("只在点击测算时出分，切换薪资单位无损，编辑和恢复示例都会清空画像", async t => {
    const { p, requests } = await openPage(t);
    assert.equal(await p.textContent("#result"), "");
    assert.equal(await p.innerText("#mode"), "待揭晓");
    assert.equal(await p.innerText("#reveal .reveal-label"), "开始测算");
    assert.match(await p.locator("#reveal .sprite").evaluate(el => getComputedStyle(el).backgroundImage),
        /work-scenes\.webp/);
    await reveal(p);
    assert.equal(await p.innerText("#result"), "60.35");
    assert.equal(await p.innerText("#hourly"), "¥54.55");
    assert.equal(await p.innerText("#portrait-title"), "职场平衡师");
    assert.deepEqual(await p.locator("#traits span").allTextContents(), ["九点开工", "劳逸结合", "双休党"]);
    assert.equal(await p.locator("#effects i").count(), 0);
    await p.click("#stage .close");
    await p.getByText("日薪", { exact: true }).click();
    assert.equal(await p.inputValue("#pay"), "545.45");
    await p.getByText("月薪", { exact: true }).click();
    assert.equal(await p.inputValue("#pay"), "12000");
    assert.equal(await p.innerText("#reveal .reveal-label"), "查看报告");
    await p.fill("#pay", "8800");
    await p.selectOption("#num6", "1.1");
    await p.selectOption("#num8", "0.95");
    assert.equal(await p.locator("#num7, #num12").count(), 0);
    assert.equal(await p.textContent("#result"), "");
    assert.doesNotMatch(await p.innerText("#report"), /60\.35|54\.85|职场平衡师/);
    await reveal(p);
    assert.equal(await p.innerText("#result"), "54.85");
    await p.click("#stage .close");
    await p.getByRole("button", { name: "恢复示例" }).click();
    assert.equal(await p.inputValue("#pay"), "12000");
    assert.equal(await p.innerText("#conversion"), "日薪 ¥545.45");
    assert.equal(await p.inputValue("#num6"), "1");
    assert.equal(await p.inputValue("#num8"), "1");
    assert.equal(await p.textContent("#result"), "");
    await reveal(p);
    assert.equal(await p.innerText("#result"), "60.35");
    assert.equal(requests.length, 0);
});

test("只改变上班时间，五档从早到晚得分依次升高，9 点为基准", async t => {
    const { p } = await openPage(t);
    const scores = [];
    for (const value of ["0.7", "0.8", "0.9", "1", "1.1"]) {
        await p.selectOption("#num10", value);
        assert.equal(await p.textContent("#result"), "");
        await reveal(p);
        scores.push(await p.innerText("#result"));
        await p.click("#stage .close");
    }
    assert.deepEqual(scores, ["56.60", "57.85", "59.10", "60.35", "61.60"]);
});

test("按百分制精确边界划档，非法时长不能测算，修正后可继续", async t => {
    const { p, requests } = await openPage(t);
    await p.getByText("日薪", { exact: true }).click();
    await p.fill("#pay", "226.40");
    await reveal(p);
    assert.equal(await p.innerText("#result"), "45.65");
    assert.equal(await p.innerText("#resultDesc"), "很惨");
    await p.click("#stage .close");
    await p.fill("#pay", "226.41");
    await reveal(p);
    assert.equal(await p.innerText("#result"), "46.00");
    assert.equal(await p.innerText("#resultDesc"), "一般");
    await p.click("#stage .close");
    await p.fill("#rest-hours", "10");
    await p.click("#reveal");
    assert.equal(await p.isVisible("#stage"), false);
    assert.equal(await p.textContent("#result"), "");
    assert.equal(await p.isDisabled("#rank"), true);
    assert.match(await p.innerText("#rest-error"), /不能超过/);
    await p.fill("#rest-hours", "2");
    await p.fill("#work-hours", "23.8");
    assert.match(await p.innerText("#commute-error"), /24/);
    await p.fill("#commute-hours", "0.2");
    await reveal(p);
    assert.equal(await p.innerText("#total"), "24 小时");
    assert.equal(await p.isEnabled("#rank"), true);
    assert.equal(requests.length, 0);
});

test("手机滑块、数字输入和底部测算按钮，画像随通勤和摸鱼时长变化", async t => {
    const { p, requests } = await openPage(t, { width: 375, height: 667 });
    await p.tap(".commute input[type=range]");
    assert.equal(await p.inputValue("#commute-hours"), "3");
    assert.equal(await p.innerText("#mobile-title"), "工作性价比");
    assert.equal(await p.innerText(".mobile-bar button"), "开始测算");
    await p.tap(".mobile-bar button");
    assert.equal(await p.innerText("#total"), "12 小时");
    assert.equal(await p.innerText("#result"), "52.05");
    assert.equal(await p.innerText("#portrait-title"), "通勤特种兵");
    const card = await p.locator(".prize").boundingBox();
    assert.ok(card.y >= 0 && card.y + card.height <= 667);
    await p.click("#stage .close");
    assert.equal(await p.innerText("#mobile-title"), "通勤特种兵");
    await p.fill("#work-hours", "8.5");
    assert.equal(await p.inputValue(".work input[type=range]"), "8.5");
    await p.tap(".mobile-bar button");
    assert.equal(await p.innerText("#total"), "11.5 小时");
    await p.click("#stage .close");
    await p.fill("#commute-hours", "1");
    await p.fill("#rest-hours", "3");
    await p.tap(".mobile-bar button");
    assert.equal(await p.innerText("#portrait-title"), "摸鱼大师");
    assert.equal(requests.length, 0);
});

test("按工作条件生成画像，同分也能有不同的称号、标签和插画", async t => {
    const { p, requests } = await openPage(t);
    const cases = [
        ["打工人天花板", "gold", { pay: 440000, "work-hours": 4, num6: 1.1, num8: 1.05, pressure: 1 }],
        ["打工界的锦鲤", "gold", { pay: 80000, "work-hours": 6 }],
        ["假期大富翁", "gold", { pay: 30000, num11: 1.2 }],
        ["零通勤锦鲤", "gold", { pay: 36000, "commute-hours": 0 }],
        ["高薪远征军", "gold", { pay: 75000, "commute-hours": 2, num10: 1.1 }],
        ["天选打工人", "gold", { pay: 36000 }],
        ["风雨通勤侠", "rain", { pay: 4000, "commute-hours": 2 }],
        ["加班小可怜", "rain", { pay: 4000, "work-hours": 10 }],
        ["周末失踪人口", "rain", { pay: 4000, num11: 0.7 }],
        ["早起小困包", "rain", { pay: 4000, num10: 0.8 }],
        ["职场小苦瓜", "rain", { pay: 4000 }],
        ["披星戴月侠", "commute", { "commute-hours": 2, "work-hours": 10 }],
        ["通勤特种兵", "commute", { "commute-hours": 2, "work-hours": 8, "rest-hours": 1.78 }],
        ["职场铁人", "tired", { "work-hours": 10, num11: 0.7 }],
        ["摸鱼大师", "chill", { "rest-hours": 3 }],
        ["工位钉子户", "tired", { "work-hours": 10 }],
        ["假期收藏家", "holiday", { num11: 1.2 }],
        ["休息日守护者", "tired", { num11: 0.7 }],
        ["赖床自由人", "home", { "commute-hours": 0, num10: 1.1 }],
        ["零通勤达人", "home", { "commute-hours": 0 }],
        ["晨光打卡王", "morning", { num10: 0.8 }],
        ["错峰上班王", "coffee", { num10: 1.1 }],
        ["神仙队友团", "team", { num8: 1.05 }],
        ["职场外交官", "tired", { num8: 0.95 }],
        ["下班先行者", "chill", { pay: 9500, "work-hours": 7 }],
        ["考证达人", "coffee", { num9: 1.1 }],
        ["满负荷选手", "tired", { "rest-hours": 0 }],
        ["工位享乐家", "chill", { pay: 15000 }],
        ["职场平衡师", "coffee", {}],
        ["咖啡续命师", "tired", { pay: 8800 }],
        ["居家躺赚王", "gold", { pay: 35000, remote: 100 }],
        ["人间富贵花", "gold", { pay: 30000, bonus: 4 }],
        ["拿命换钱型选手", "tired", { pay: 18000, pressure: -1, leader: -1 }],
        ["24小时在线客服", "tired", { contactFrequency: -1, after: 45 }],
        ["精神电量告急", "tired", { pressure: -1, leader: -1 }],
        ["潜力股选手", "team", { learning: 1, promotion: 1, raise: 1 }],
        ["行走的人工智能", "tired", { after: 90, "rest-hours": 0 }],
        ["居家办公达人", "home", { remote: 100 }],
        ["带薪摸鱼仙人", "chill", { flex: 1, "rest-hours": 3 }],
        ["六边形牛马", "commute", { trip: -1, outing: -1 }],
        ["职场修仙者", "tired", { after: 60 }],
        ["倒贴上班慈善家", "rain", { pay: 3000, expense: 3200 }],
        ["为爱发电选手", "rain", { pay: 3000, fare: 200, expense: 2800 }],
        ["居家加班钉子户", "tired", { remote: 100, after: 90 }],
        ["高薪耐力选手", "gold", { pay: 36000, "work-hours": 10, num11: 1.2 }],
        ["消息值班员", "tired", { contactFrequency: -1 }],
        ["行李箱常客", "commute", { trip: -1 }],
        ["高压闯关人", "tired", { pressure: -1 }],
        ["双栖办公人", "home", { remote: 80 }],
        ["午休保卫战士", "tired", { lunch: -1 }],
        ["下班断联王", "chill", { contactFrequency: 1, culture: 1 }],
        ["福利收藏家", "team", { perks: 3 }],
        ["年假规划师", "holiday", { leave: 12 }],
        ["职场省电模式", "tired", { leader: -1 }],
        ["综合优等生", "gold", { pay: 8000, "work-hours": 6, leader: 1, pressure: 1 }],
    ];
    for (const [title, mood, inputs] of cases) {
        await p.click("#reset-button");
        if (await p.evaluate(ids => ids.some(id => id === "perks" || document.getElementById(id).closest("details")),
            Object.keys(inputs))) {
            await p.locator(".depth label").last().click();
        }
        for (const [id, value] of Object.entries(inputs)) {
            if (id === "perks") {
                for (let i = 0; i < value; i++) await p.locator(".perks input").nth(i).check();
                continue;
            }
            const input = p.locator("#" + id);
            const select = await input.evaluate(el => {
                if (el.closest("details")) el.closest("details").open = true;
                return el.tagName === "SELECT";
            });
            if (select) await input.selectOption(String(value));
            else await input.fill(String(value));
        }
        await reveal(p);
        assert.equal(await p.innerText("#portrait-title"), title);
        assert.equal(await p.getAttribute("#stage", "data-mood"), mood);
        const tags = await p.locator("#traits span").allTextContents();
        assert.equal(tags.length, 3);
        assert.ok(tags.every(Boolean));
        if (title === "通勤特种兵" || title === "职场平衡师") {
            assert.equal(await p.innerText("#result"), "60.35");
            assert.equal(tags.includes("长途通勤"), title === "通勤特种兵");
        }
        await p.click("#stage .close");
    }
    assert.equal(requests.length, 0);
});

test("测算中可取消，再次测算时高分掉金币、低分下雨，保存画像不上传", async t => {
    const { p, requests } = await openPage(t, { reducedMotion: "no-preference" });
    await p.click("#reveal");
    assert.equal(await p.getAttribute("#stage", "data-mood"), "calculating");
    assert.equal(await p.innerText("#reveal-title"), "正在生成报告…");
    assert.equal(await p.isVisible("#revealed"), false);
    await p.keyboard.press("Escape");
    await p.fill("#pay", "36000");
    await reveal(p);
    assert.equal(await p.innerText("#result"), "69.10");
    assert.equal(await p.innerText("#portrait-title"), "天选打工人");
    assert.ok(await p.locator("#effects .coin").count() > 0);
    const pending = p.waitForEvent("download");
    await p.click("#poster");
    const image = await pending;
    assert.equal(image.suggestedFilename(), "打工人画像-天选打工人.png");
    const png = await readFile(await image.path());
    assert.equal(png.toString("ascii", 1, 4), "PNG");
    assert.equal(png.readUInt32BE(16), 1080);
    assert.equal(png.readUInt32BE(20), 1440);
    await p.click("#stage .close");
    await p.fill("#pay", "4000");
    await reveal(p);
    assert.equal(await p.innerText("#result"), "42.85");
    assert.equal(await p.innerText("#portrait-title"), "职场小苦瓜");
    assert.ok(await p.locator("#effects .drop").count() > 0);
    assert.equal(await p.locator("#effects .coin").count(), 0);
    assert.equal(requests.length, 0);
});

test("取消不提交，确认只发一次，迟到的排名只属于原输入", async t => {
    let finish;
    const { p, requests, preparations } = await openPage(t, { respond: route => {
        const data = { rank: 3, total: 8, percent: "62.50%" };
        finish = () => route.fulfill({ json: { code: 200, data } });
    } });
    await p.fill("#pay", "13200");
    await reveal(p);
    await p.click("#rank");
    assert.equal(await p.innerText("#consent-info"), "确认后将保存当前信息，参与全网排名。");
    assert.doesNotMatch(await p.innerText("#consent"), /IP|地址|日薪/i);
    await p.keyboard.press("Escape");
    assert.equal(requests.length, 0);
    await p.click("#rank");
    assert.equal(preparations.length, 0);
    const posted = p.waitForRequest(/workCost\/save$/);
    const ranking = p.waitForResponse(/workCost\/save$/);
    await p.click("#agree");
    await p.waitForSelector("#rank:disabled");
    assert.deepEqual((await posted).postDataJSON(), { reportScore: "61.75" });
    assert.equal(preparations.length, 1);
    await p.click("#stage .close");
    await p.fill("#pay", "15000");
    await reveal(p);
    await finish();
    await ranking;
    await p.waitForSelector("#rank:enabled");
    assert.equal(await p.innerText("#rank-status"), "");
    await p.click("#stage .close");
    await p.fill("#pay", "13200");
    await reveal(p);
    assert.match(await p.innerText("#rank-status"), /第 3 名.*8 人.*62.50%/);
    assert.equal(await p.isDisabled("#rank"), true);
    assert.deepEqual(requests.map(r => r.method()), ["POST"]);
});

test("校验未通过时展示原因，修改后可以重新测算并提交", async t => {
    const { p, requests } = await openPage(t, { respond: route => {
        const json = requests.length === 1 ? { code: 602, data: "参数不合法" }
            : { code: 200, data: { rank: 1, total: 1, percent: "0.00%" } };
        return route.fulfill({ json });
    } });
    await reveal(p);
    await p.click("#rank");
    await p.click("#agree");
    await p.getByText(/参数不合法/).waitFor();
    assert.equal(await p.isDisabled("#rank"), true);
    assert.equal(requests.length, 1);
    await p.click("#stage .close");
    await p.fill("#pay", "14000");
    await reveal(p);
    await p.click("#rank");
    await p.click("#agree");
    await p.getByText(/第一位上榜/).waitFor();
    assert.deepEqual(requests.map(r => r.method()), ["POST", "POST"]);
});

test("回执丢失时不自动重试，再次确认后提交相同内容", async t => {
    const { p, requests } = await openPage(t, { respond: route => {
        if (requests.length === 1) return route.abort();
        const data = { rank: 3, total: 4, percent: "25.00%" };
        return route.fulfill({ json: { code: 200, data } });
    } });
    await reveal(p);
    await p.click("#rank");
    await p.click("#agree");
    await p.getByText(/排名结果未确认/).waitFor();
    assert.equal(await p.isEnabled("#rank"), true);
    await p.click("#rank");
    assert.equal(requests.length, 1);
    await p.click("#agree");
    await p.getByText(/超过 25.00%/).waitFor();
    assert.equal(requests[0].postData(), requests[1].postData());
    assert.deepEqual(requests.map(r => r.method()), ["POST", "POST"]);
});

test("默认快速测算，空白深度同分；开销、休假和混合办公只折算一次", async t => {
    const { p, requests } = await openPage(t);
    assert.ok(await p.isChecked('[name=depth][value=quick]'));
    assert.equal(await p.isVisible("#deep-fields"), false);
    await reveal(p);
    const points = () => p.locator("#radar tspan").allTextContents();
    const initial = ["71", "60", "50", "55", "50"];
    assert.deepEqual(await points(), initial);
    assert.equal(await p.innerText("#report-mode"), "快速测算");
    assert.equal(await p.isVisible("#deepen"), true);
    assert.equal(await p.isVisible(".battery"), false);
    assert.equal(await p.innerText("#annual-commute"), "264 小时");
    await p.click("#deepen");
    assert.equal(await p.isVisible("#stage"), false);
    assert.equal(await p.isVisible("#deep-fields"), true);
    assert.equal(await p.innerText("#result"), "");
    await reveal(p);
    assert.equal(await p.innerText("#report-mode"), "深度测算");
    assert.equal(await p.isVisible("#deepen"), false);
    assert.equal(await p.isVisible(".battery"), true);
    assert.deepEqual(await points(), initial);
    assert.equal(await p.innerText("#result"), "60.35");
    await p.click("#stage .close");
    await p.click("#deep-shortcut button");
    for (const summary of (await p.locator("details summary").all()).slice(1)) await summary.click();
    for (const [id, value] of Object.entries({bonus: 2, allowance: 500, fare: 300, expense: 200, after: 30, leave: 12})) {
        await p.fill("#" + id, String(value));
    }
    for (const [id, value] of Object.entries({remote: 40, pressure: -1, leader: 1, learning: 1, promotion: 1, raise: 1})) {
        await p.selectOption("#" + id, String(value));
    }
    await p.getByText("包餐", { exact: true }).click();
    await p.getByText("健身", { exact: true }).click();
    assert.equal(await p.innerText("#result"), "");
    await reveal(p);
    // 月收入 12000 × 14 / 12，月均 21 天，每天在岗 9 小时 + 通勤 0.6 小时 + 加班 0.5 小时。
    assert.equal(await p.innerText("#breakdown"), "月均净收入 ¥14000 · 月均投入 212.1 小时");
    assert.equal(await p.innerText("#hourly"), "¥66.01");
    assert.equal(await p.innerText("#total"), "10.1 小时");
    assert.equal(await p.innerText("#annual-commute"), "151.2 小时");
    assert.equal(await p.innerText("#energy"), "44%");
    // 休息占 9.5 小时（含隐形加班）的 2 小时，舒适度为 35 + 19 + 6。
    assert.deepEqual(await points(), ["78", "64", "44", "60", "75"]);
    assert.equal(await p.innerText("#result"), "65.60");
    assert.match(await p.innerText("#insight"), /10.5 小时/);
    await p.click("#stage .close");
    await p.locator(".depth label").first().click();
    await reveal(p);
    assert.deepEqual(await points(), initial);
    assert.equal(await p.innerText("#result"), "60.35");
    await p.click("#stage .close");
    await p.locator(".depth label").last().click();
    assert.equal(await p.inputValue("#bonus"), "2");
    await p.click("#reset-button");
    assert.ok(await p.isChecked('[name=depth][value=quick]'));
    assert.equal(await p.inputValue("#bonus"), "");
    assert.equal(await p.locator(".perks input:checked").count(), 0);
    assert.equal(requests.length, 0);
});

test("折叠的错误能定位，切回快速会忽略，居家日免通勤，带薪休假不减日薪收入", async t => {
    const { p } = await openPage(t);
    await p.locator(".depth label").last().click();
    await p.fill("#bonus", "25");
    await p.locator("summary").first().click();
    await p.click("#reveal");
    assert.equal(await p.evaluate(() => document.activeElement.id), "bonus");
    assert.match(await p.innerText("#bonus-error"), /24/);
    await p.locator(".depth label").first().click();
    await reveal(p);
    assert.equal(await p.innerText("#result"), "60.35");
    await p.click("#stage .close");
    await p.locator(".depth label").last().click();
    await p.fill("#bonus", "");
    await p.selectOption("#num11", "1.1");
    await p.getByText("日薪", { exact: true }).click();
    assert.equal(await p.inputValue("#pay"), "600");
    await p.fill("#pay", "500");
    await p.locator("summary").nth(1).click();
    await p.fill("#leave", "12");
    await p.fill("#after", "900");
    await p.click("#reveal");
    assert.match(await p.innerText("#after-error"), /24/);
    await p.selectOption("#remote", "100");
    await reveal(p);
    assert.equal(await p.innerText("#total"), "24 小时");
    assert.equal(await p.innerText("#annual-commute"), "0 小时");
    assert.equal(await p.innerText("#breakdown"), "月均净收入 ¥10000 · 月均投入 456 小时");
});

test("手机窄屏能看清五个雷达数值，画像长按预览，深度参榜只上传分数", async t => {
    const { p, requests } = await openPage(t, { width: 320, height: 568, respond: route =>
        route.fulfill({ json: { code: 200, data: {rank: 1, total: 1, percent: "0.00%"} } }) });
    await p.locator(".depth label").last().tap();
    await p.tap("#deep-shortcut button");
    await p.fill("#bonus", "4");
    await p.tap(".mobile-bar button");
    assert.equal(await p.locator("#radar circle").count(), 5);
    assert.match(await p.getAttribute("#radar", "aria-label"), /收入回报.*时间自由.*精神状态.*工作舒适.*成长潜力/);
    assert.equal(await p.locator("#radar").evaluate(svg => {
        const frame = svg.getBoundingClientRect();
        return [...svg.querySelectorAll("text")].every(text => {
            const b = text.getBoundingClientRect();
            return b.left >= frame.left && b.right <= frame.right && b.top >= frame.top && b.bottom <= frame.bottom;
        });
    }), true);
    await p.tap("#poster");
    await p.waitForSelector("#preview img");
    assert.deepEqual(await p.locator("#preview img").evaluate(async el => {
        await el.decode();
        return [el.naturalWidth, el.naturalHeight];
    }), [1080, 1440]);
    await p.tap("#preview button");
    assert.equal(requests.length, 0);
    await p.tap("#rank");
    await p.tap("#agree");
    await p.getByText(/第一位上榜/).waitFor();
    assert.deepEqual(requests[0].postDataJSON(), { reportScore: await p.innerText("#result") });
    const close = await p.locator("#stage .close").boundingBox();
    assert.ok(close.y >= 0 && close.y + close.height <= 568);
    await p.tap("#stage .close");
    assert.equal(await p.isVisible("#stage"), false);
});

test("工资折算始终从最后手填的金额出发，切换单双休不改变评级", async t => {
    const { p } = await openPage(t);
    await p.fill("#pay", "9142");
    await reveal(p);
    assert.equal(await p.innerText("#result"), "55.80");
    await p.click("#stage .close");
    await p.getByText("日薪", {exact: true}).click();
    assert.equal(await p.inputValue("#pay"), "415.55");
    await p.selectOption("#num11", "0.7");
    assert.equal(await p.inputValue("#pay"), "351.62");
    await p.selectOption("#num11", "1");
    await p.getByText("月薪", {exact: true}).click();
    assert.equal(await p.inputValue("#pay"), "9142");
    await reveal(p);
    assert.equal(await p.innerText("#result"), "55.80");
    assert.equal(await p.innerText("#resultDesc"), "一般");
    await p.click("#stage .close");
    await p.getByText("日薪", {exact: true}).click();
    await p.fill("#pay", "500.01");
    await p.getByText("月薪", {exact: true}).click();
    await p.selectOption("#num11", "0.7");
    assert.equal(await p.inputValue("#pay"), "13000.26");
});

test("半分时薪按全年分钟舍入，全居家可不填通勤，恢复到岗需校验", async t => {
    const { p } = await openPage(t);
    await p.locator(".depth label").last().click();
    await p.locator("summary").nth(1).click();
    await p.fill("#pay", "10000");
    await p.fill("#work-hours", "8");
    await p.fill("#commute-hours", "2");
    await p.fill("#after", "40");
    await p.selectOption("#num11", "1.1");
    await reveal(p);
    assert.equal(await p.innerText("#hourly"), "¥46.88");
    await p.click("#stage .close");
    await p.fill("#after", "");
    await p.selectOption("#remote", "100");
    for (const value of ["", "0"]) {
        await p.fill("#commute-hours", value);
        await reveal(p);
        assert.equal(await p.innerText("#annual-commute"), "0 小时");
        assert.equal(await p.innerText("#hourly"), "¥62.50");
        assert.doesNotMatch(await p.innerText("#insight"), /省下/);
        await p.click("#stage .close");
    }
    await p.fill("#commute-hours", "24");
    await p.click("#reveal");
    assert.equal(await p.isVisible("#stage"), false);
    assert.match(await p.innerText("#commute-error"), /也可以留空/);
    await p.selectOption("#remote", "80");
    assert.match(await p.innerText("#commute-error"), /不能超过/);
    await p.fill("#commute-hours", "");
    await p.click("#reveal");
    assert.equal(await p.isVisible("#stage"), false);
});

test("工时标签、舒适度和时薪统一计入下班后的工作", async t => {
    const { p } = await openPage(t);
    await p.locator(".depth label").last().click();
    await p.locator("summary").nth(1).click();
    await p.fill("#pay", "16000");
    for (const [work, after] of [["7", "240"], ["11", "0"]]) {
        await p.fill("#work-hours", work);
        await p.fill("#after", after);
        await reveal(p);
        assert.equal(await p.innerText("#total"), "12 小时");
        assert.equal(await p.innerText("#hourly"), "¥60.61");
        assert.equal(await p.innerText("#result"), "55.85");
        assert.equal(await p.locator("#radar tspan").nth(3).textContent(), "51");
        assert.match(await p.innerText("#traits"), /超长待机/);
        assert.doesNotMatch(await p.innerText("#traits"), /短工时|劳逸结合/);
        await p.click("#stage .close");
    }
});

test("开销高于实际收入时优先给倒贴画像，正向感受和成长不能冲破等级上限", async t => {
    const { p } = await openPage(t, {width: 390, height: 844});
    await p.locator(".depth label").last().tap();
    await p.fill("#pay", "3000");
    await p.fill("#expense", "3200");
    await p.fill("#work-hours", "6");
    await p.fill("#commute-hours", "0");
    await p.selectOption("#num6", "1.1");
    await p.selectOption("#num8", "1.05");
    await p.locator("summary").nth(2).tap();
    await p.locator("summary").nth(3).tap();
    for (const id of ["leader","pressure","culture","contactFrequency","interest","learning","promotion",
        "raise","industry","resume","stability"]) {
        await p.selectOption("#" + id, "1");
    }
    await reveal(p);
    assert.equal(await p.innerText("#portrait-title"), "倒贴上班慈善家");
    assert.equal(await p.innerText("#resultDesc"), "倒贴上班");
    assert.equal(await p.innerText("#result"), "45.00");
    assert.equal(await p.innerText("#hourly"), "-¥1.52");
    assert.match(await p.innerText("#insight"), /2400/);
    assert.deepEqual(await p.locator("#radar tspan").allTextContents(), ["0","100","100","83","100"]);
    assert.equal(await p.getAttribute("#stage", "data-mood"), "rain");
    await p.tap("#stage .close");
    await p.fill("#bonus", "1");
    await reveal(p);
    assert.doesNotMatch(await p.innerText("#revealed"), /倒贴/);
    assert.match(await p.innerText("#breakdown"), /净收入 ¥50 /);
});

test("同一浏览器同时首次确认会依次提交，旧窗口能直接覆盖新成绩", async t => {
    const context = await browser.newContext({reducedMotion: "reduce"});
    t.after(() => context.close());
    context.setDefaultTimeout(5000);
    const events = [];
    let release;
    const gate = new Promise(resolve => { release = resolve; });
    await context.route(/\/workCost\/save/, async route => {
        if (route.request().url().endsWith("/visitor")) {
            events.push("prepare");
            if (events.length === 1) await gate;
            return route.fulfill({json: {code: 200, data: true}});
        }
        events.push(route.request().postDataJSON().reportScore);
        return route.fulfill({json: {code: 200, data: {rank: 1, total: 1, percent: "0.00%"}}});
    });
    const prepare = async value => {
        const page = await context.newPage();
        await page.goto(url);
        await page.fill("#pay", value);
        await reveal(page);
        await page.click("#rank");
        return page;
    };
    const a = await prepare("12000");
    const b = await prepare("16000");
    const started = a.waitForRequest(/save\/visitor$/);
    await a.click("#agree");
    await started;
    await b.click("#agree");
    release();
    await b.getByText(/第一位上榜/).waitFor();
    await a.waitForSelector("#rank:enabled");
    assert.deepEqual(events, ["prepare", "60.35", "prepare", "63.85"]);
    assert.equal(await a.innerText("#rank-status"), "");
    await a.click("#rank");
    await a.click("#agree");
    await a.getByText(/第一位上榜/).waitFor();
    await b.waitForSelector("#rank:enabled");
    assert.deepEqual(events.slice(4), ["prepare", "60.35"]);
});
