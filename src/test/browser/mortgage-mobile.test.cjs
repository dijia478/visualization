// 使用已启动的本地服务和 Playwright。MORTGAGE_URL 可指定其他端口。
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { chromium } = require("playwright");

const url = process.env.MORTGAGE_URL || "http://127.0.0.1:8080/calculator/index.html";
let browser;
before(async () => { browser = await chromium.launch({ channel: "chrome" }); });
after(async () => { await browser.close(); });

async function mobile(t, width = 390, height = 844) {
    const page = await browser.newPage({
        viewport: { width, height }, isMobile: true, hasTouch: true,
        reducedMotion: "reduce", timezoneId: "Asia/Shanghai", locale: "zh-CN",
    });
    t.after(() => page.close());
    page.setDefaultTimeout(5000);
    await page.clock.setFixedTime(new Date("2026-11-03T12:00:00+08:00"));
    await page.goto(url);
    await page.waitForFunction(() => document.querySelector("#rate").value !== "");
    return page;
}

async function calculate(page, trigger = "#submit-btn") {
    const result = page.waitForResponse(r => r.url().endsWith("/prepaymentCalculator"));
    await page.tap(trigger);
    const response = await (await result).json();
    assert.equal(response.code, 200);
    await page.waitForFunction(() => !document.querySelector("#download-btn").disabled);
    return response.data;
}

async function assertAddVisible(page) {
    // 先测未滚动时的实际命中位置，避免自动滚动把遮挡问题掩盖掉。
    const visible = await page.locator("#addPrepaymentBtn").evaluate(el => {
        const r = el.getBoundingClientRect();
        const bar = document.querySelector(".form-actions").getBoundingClientRect();
        return scrollY === 0 && r.top >= 0 && r.height >= 44 &&
            r.bottom <= Math.min(innerHeight, bar.top) &&
            el.contains(document.elementFromPoint(r.right - 36, r.top + r.height / 2));
    });
    assert.ok(visible, page.viewportSize().width + "px 首屏应能直接点到添加按钮");
}

test("首次填写和勾选记住贷款信息不触发计算，点击查看月供后才保存并显示结果", async t => {
    const p = await mobile(t);
    assert.equal(await p.inputValue("#firstPaymentDate"), "2026-11-03");
    assert.equal(await p.isVisible(".results-guide"), false);
    assert.equal(await p.isVisible("#results-title"), false);
    assert.equal(await p.isVisible("#result-content"), false);
    const requests = [];
    p.on("request", r => { if (r.url().endsWith("/prepaymentCalculator")) requests.push(r.postDataJSON()); });
    await p.fill("#amount", "125");
    await p.tap("#remember-loan");
    assert.equal(await p.evaluate(() => window.LoanMemory.load(localStorage)), null);
    assert.equal(await p.innerText("#submit-btn"), "查看月供");
    assert.equal(await p.isVisible("#result-status"), false);
    assert.equal(await p.isVisible(".mobile-actions"), false);
    assert.equal(requests.length, 0);
    const plan = await calculate(p);
    assert.deepEqual(requests.map(r => r.amount), [125]);
    assert.equal(plan.loanAmount, 1250000);
    assert.equal(await p.isVisible("#monthly-payment"), true);
    assert.equal(await p.evaluate(() => window.LoanMemory.load(localStorage).amount), 125);
});

test("手机首屏可直接添加多笔提前还款，入口不被计算按钮挡住", async t => {
    for (const [width, height] of [[320, 568], [375, 667], [380, 680], [390, 844], [430, 932]]) {
        const p = await mobile(t, width, height);
        const entry = p.locator("#addPrepaymentBtn");
        await assertAddVisible(p);
        assert.match(await entry.innerText(), /提前还款[\s\S]*多笔/);
        await entry.tap();
        assert.equal(await p.inputValue("[name=repayment]"), "");
        await p.fill("[name=repayment]", "5");
        assert.match(await entry.innerText(), /再加一笔/);
        await p.tap(".prepayment-card[open] .next-plan");
        assert.equal(await p.locator(".prepayment-card").count(), 2);
        assert.equal(await p.locator(".prepayment-card[open]").count(), 1);
        await p.evaluate(() => scrollTo(0, 0));
        await assertAddVisible(p);
        const heading = await p.locator("#prepayment-options").boundingBox();
        const button = await entry.boundingBox();
        assert.ok(button.y < heading.y + heading.height, "再加一笔应与记录笔数同行");
        assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), width);
    }
});

test("修改还款方式后，摘要、提前还款默认值、实际计算和本机恢复一致", async t => {
    const p = await mobile(t, 375, 667);
    assert.equal(await p.isVisible(".segmented"), false);
    await p.tap(".method-settings summary");
    await p.tap('.segmented [name="type"][value="2"]');
    assert.match(await p.innerText(".method-settings summary"), /等额本金/);
    await p.tap("#addPrepaymentBtn");
    assert.equal(await p.inputValue('[name="plan-1-newType"]:checked'), "2");
    await p.fill("[name=repayment]", "5");
    await p.tap("#addPrepaymentBtn");
    await p.fill("#plan-2-repayment", "7");
    await p.locator(".prepayment-heading").first().tap();
    await p.locator(".remove-plan").first().tap();
    await p.tap("#addPrepaymentBtn");
    await p.fill("#plan-3-repayment", "8");
    await p.tap("#remember-loan");
    const result = await calculate(p);
    assert.equal(result.type, 2);
    assert.deepEqual(result.appliedPrepayments.map(row => row.repayment), [70000, 80000]);
    assert.deepEqual(await p.locator(".plan-number").allTextContents(), ["01", "02"]);
    await p.reload();
    await p.waitForSelector("#download-btn:enabled");
    assert.match(await p.innerText(".method-settings summary"), /等额本金/);
    assert.equal(await p.inputValue("#plan-1-repayment"), "7");
    assert.equal(await p.inputValue("#plan-2-repayment"), "8");
    assert.equal(await p.inputValue('[name="plan-2-newType"]:checked'), "2");
    await p.evaluate(() => scrollTo(0, 0));
    await assertAddVisible(p);
    assert.equal(await p.innerText("#record-count"), "2 笔");
});

test("查月供时不混入试算输入，展开和收起试算不改变原方案", async t => {
    const p = await mobile(t);
    const loan = await calculate(p);
    assert.equal(loan.appliedPrepayments.length, 0);
    assert.equal(await p.isVisible("#planning-form"), false);
    assert.equal(await p.isVisible("#savings-card"), false);
    assert.match(await p.innerText("#paid-summary"), /2026-11-03/);
    assert.match(await p.innerText("#total-summary"), /总利息/);
    const payment = await p.innerText("#monthly-payment");
    await p.tap("#planning-title");
    assert.equal(await p.isVisible("#planning-form"), true);
    await p.fill("#planning-amount", "23");
    await p.tap("#planning-title");
    assert.equal(await p.isVisible("#planning-form"), false);
    assert.equal(await p.innerText("#monthly-payment"), payment);
    await p.tap(".mobile-actions a[href='#planning-title']");
    assert.equal(await p.inputValue("#planning-amount"), "23");
    assert.equal(await p.isVisible("#planning-amount"), true);
});

test("添加记录不预填还款金额，空白记录不能当成已还款提交", async t => {
    const p = await mobile(t);
    await p.tap("#addPrepaymentBtn");
    assert.equal(await p.inputValue("[name=repayment]"), "");
    await p.tap("#submit-btn");
    await p.waitForSelector("[name=repayment][aria-invalid=true]");
    await p.tap(".remove-plan");
    const loan = await calculate(p);
    assert.equal(loan.appliedPrepayments.length, 0);
});

test("提前还款和调息选项在原位直接点选，窄屏下不截字、不被底栏遮挡", async t => {
    for (const [width, height] of [[320, 568], [440, 850]]) {
        const p = await mobile(t, width, height);
        await p.tap("#addPrepaymentBtn");
        await p.tap(".extra-conditions summary");
        await p.tap(".rate-settings summary");
        assert.equal(await p.locator("#form1 select:visible").count(), 0, "不能再弹出系统下拉菜单");
        for (const [name, count] of [
            ["还款后怎么变？", 2], ["执行年利率", 2], ["之后的还款方式", 2],
            ["利率方式", 2], ["哪天调利率", 2], ["多久调一次", 3],
        ]) {
            const group = p.getByRole("group", { name, exact: true });
            const radios = group.getByRole("radio");
            assert.equal(await radios.count(), count, name);
            await group.evaluate(el => el.scrollIntoView({ block: "center" }));
            const usable = await radios.evaluateAll(inputs => inputs.every(input => {
                const label = input.labels[0];
                const r = label.getBoundingClientRect();
                const bar = document.querySelector(".form-actions").getBoundingClientRect();
                return r.width >= 44 && r.height >= 48 && r.top >= 0 && r.bottom <= bar.top &&
                    r.left >= 0 && r.right <= innerWidth && label.scrollWidth <= label.clientWidth &&
                    label.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
            }));
            assert.ok(usable, width + "px 下应能点到并看全" + name);
        }
    }
});

test("新记录默认月供减少，切换缩短期限后新增和恢复不覆盖之前的选择", async t => {
    const p = await mobile(t, 320, 568);
    await p.tap("#addPrepaymentBtn");
    const first = p.locator(".prepayment-card").first();
    assert.equal(await first.locator(".strategy input:checked").inputValue(), "2");
    assert.deepEqual(await first.locator(".strategy label > span").allInnerTexts(),
        ["缩短期限\n月供不变", "月供减少\n期限不变"]);
    await p.fill("#plan-1-repayment", "10");
    await first.getByRole("radio", { name: /缩短期限/ }).tap();
    await first.locator(".next-plan").tap();
    assert.equal(await p.locator(".prepayment-card").nth(1).locator(".strategy input:checked").inputValue(), "2");
    await p.fill("#plan-2-repayment", "5");
    await p.tap("#remember-loan");
    const request = p.waitForRequest(r => r.url().endsWith("/prepaymentCalculator"));
    await calculate(p);
    assert.deepEqual((await request).postDataJSON().prepaymentList.map(row => row.repaymentType), [1, 2]);
    await p.reload();
    await p.waitForSelector("#download-btn:enabled");
    assert.deepEqual(await p.locator(".strategy input:checked").evaluateAll(inputs => inputs.map(i => i.value)), ["1", "2"]);
    assert.match(await first.innerText(".plan-state"), /缩短期限/);
    assert.match(await p.locator(".prepayment-card").nth(1).innerText(".plan-state"), /月供减少/);
});

test("多笔提前还款各自选策略、利率和还款方式，调息选择随计算保存并恢复", async t => {
    const p = await mobile(t);
    await p.tap(".rate-settings summary");
    await p.getByRole("radio", { name: "放款对应日" }).tap();
    await p.getByRole("radio", { name: "每 6 个月" }).tap();
    await p.getByRole("radio", { name: "固定利率" }).tap();
    assert.equal(await p.isVisible("#floating-fields"), false);
    await p.getByRole("radio", { name: "跟着 LPR 调整" }).tap();
    await p.tap("#addPrepaymentBtn");
    await p.fill("#plan-1-repayment", "10");
    const first = p.locator(".prepayment-card").first();
    const second = p.locator(".prepayment-card").nth(1);
    await first.getByRole("radio", { name: /缩短期限/ }).tap();
    await first.getByRole("radio", { name: /月供减少/ }).tap();
    await first.locator(".extra-conditions summary").tap();
    await first.getByRole("radio", { name: "手动填写" }).tap();
    await p.fill("#plan-1-newRate", "3.2");
    await first.getByRole("radio", { name: "等额本金" }).tap();
    await p.tap("#addPrepaymentBtn");
    await p.fill("#plan-2-repayment", "5");
    await second.locator(".extra-conditions summary").tap();
    assert.ok(await second.getByRole("radio", { name: /月供减少/ }).isChecked());
    await second.getByRole("radio", { name: /缩短期限/ }).tap();
    assert.ok(await second.getByRole("radio", { name: "自动计算" }).isChecked());
    assert.ok(await second.getByRole("radio", { name: "等额本息" }).isChecked());
    await p.tap("#remember-loan");
    const request = p.waitForRequest(r => r.url().endsWith("/prepaymentCalculator"));
    const result = await calculate(p);
    const data = (await request).postDataJSON();
    assert.equal(data.rateMode, "LPR");
    assert.equal(data.rateAdjustmentDay, 2);
    assert.equal(data.repricingMonths, 6);
    assert.deepEqual(data.prepaymentList.map(r => [r.repaymentType, r.newType, r.newRate]),
        [[2, 2, 3.2], [1, 1, null]]);
    assert.deepEqual(result.appliedPrepayments.map(r => r.repayment), [100000, 50000]);
    await p.reload();
    await p.waitForSelector("#download-btn:enabled");
    await p.tap(".rate-settings summary");
    assert.ok(await p.getByRole("radio", { name: "每 6 个月" }).isChecked());
    assert.ok(await p.getByRole("radio", { name: "放款对应日" }).isChecked());
    await first.locator(".prepayment-heading").tap();
    await first.locator(".extra-conditions summary").tap();
    assert.ok(await first.getByRole("radio", { name: /月供减少/ }).isChecked());
    assert.ok(await first.getByRole("radio", { name: "手动填写" }).isChecked());
    assert.ok(await first.getByRole("radio", { name: "等额本金" }).isChecked());
});

test("只改利率的零元记录收起后显示实际条件，不能显示为缩短期限", async t => {
    const p = await mobile(t);
    await p.tap("#addPrepaymentBtn");
    await p.fill("[name=repayment]", "0");
    await p.tap(".extra-conditions summary");
    await p.getByRole("radio", { name: "手动填写" }).tap();
    await p.fill("[name=newRate]", "3.1");
    await p.tap(".close-plan");
    const summary = await p.innerText(".prepayment-heading");
    assert.match(summary, /仅调整条件/);
    assert.match(summary, /3\.1%/);
    assert.doesNotMatch(summary, /缩短期限|减少月供|月供减少/);
    const loan = await calculate(p);
    assert.equal(loan.appliedPrepayments[0].repayment, 0);
    assert.equal(await p.isVisible("#savings-card"), false);
});

test("多笔记录收起后能核对金额，排除再启用保留记录，出错能找到对应输入框", async t => {
    const p = await mobile(t, 320);
    await p.tap("#addPrepaymentBtn");
    await p.fill("[name=repayment]", "8");
    await p.tap(".extra-conditions summary");
    await p.getByRole("radio", { name: "手动填写" }).tap();
    await p.tap(".extra-conditions summary");
    await p.tap("#addPrepaymentBtn");
    await p.fill("#plan-2-repayment", "5");
    assert.equal(await p.isVisible("#plan-1-repayment"), false);
    assert.match(await p.innerText(".prepayment-heading >> nth=0"), /8 万/);
    await p.tap("#submit-btn");
    await p.waitForSelector("#plan-1-newRate:visible");
    await p.fill("#plan-1-newRate", "3.2");
    await p.tap("#prepayment-enabled");
    assert.equal((await calculate(p)).appliedPrepayments.length, 0);
    await p.tap("#prepayment-enabled");
    const loan = await calculate(p);
    assert.deepEqual(loan.appliedPrepayments.map(a => a.repayment), [80000, 50000]);
    assert.equal(await p.locator(".prepayment-card[open]").count(), 0);
    await p.locator(".prepayment-heading").first().tap();
    assert.equal(await p.inputValue("#plan-1-newRate"), "3.2");
    assert.equal(await p.isVisible("#plan-1-repayment"), true);
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), 320);
});

test("取消计入后重算和刷新，保留已填记录但不提交，采用试算前确认替换", async t => {
    const p = await mobile(t);
    await p.tap("#addPrepaymentBtn");
    await p.fill("[name=repayment]", "8");
    await p.getByRole("radio", { name: /缩短期限/ }).tap();
    await p.tap("#remember-loan");
    await calculate(p);
    await p.tap("#prepayment-enabled");
    assert.equal((await calculate(p)).appliedPrepayments.length, 0);
    const request = p.waitForRequest(r => r.url().endsWith("/prepaymentCalculator"));
    await p.reload();
    await p.waitForSelector("#download-btn:enabled");
    assert.deepEqual((await request).postDataJSON().prepaymentList, []);
    assert.equal(await p.isVisible("#prepayment-enabled"), true);
    assert.equal(await p.isChecked("#prepayment-enabled"), false);
    await p.tap("#planning-title");
    await p.tap("#compare-btn");
    const apply = '[data-key="reduce"] button';
    p.once("dialog", dialog => dialog.dismiss());
    await p.tap(apply);
    assert.equal(await p.inputValue("[name=repayment]"), "8");
    await p.tap("#prepayment-enabled");
    assert.equal(await p.inputValue(".strategy input:checked"), "1");
    assert.equal((await calculate(p)).appliedPrepayments[0].repayment, 80000);
    await p.tap("#prepayment-enabled");
    await calculate(p);
    await p.tap("#planning-title");
    await p.tap("#compare-btn");
    p.once("dialog", dialog => dialog.accept());
    const adopted = await calculate(p, apply);
    assert.deepEqual(adopted.appliedPrepayments.map(row => row.repayment), [100000]);
    assert.ok(await p.isChecked("#prepayment-enabled"));
    assert.equal(await p.inputValue(".strategy input:checked"), "2");
});

test("未填完的记录不计入计算，也不能被保存成零元调息", async t => {
    const p = await mobile(t);
    await p.tap("#addPrepaymentBtn");
    await p.fill("[name=repayment]", "5");
    await p.tap("#addPrepaymentBtn");
    await p.tap("#prepayment-enabled");
    await p.tap("#remember-loan");
    await calculate(p);
    assert.match(await p.innerText("#memory-status"), /未保存/);
    await p.reload();
    await p.waitForSelector("#download-btn:enabled");
    assert.equal(await p.locator(".prepayment-card").count(), 1);
    assert.equal(await p.inputValue("[name=repayment]"), "5");
    assert.equal(await p.isChecked("#prepayment-enabled"), false);
});

test("有同日同额记录时先问是否同一笔，两个选择分别算一笔和两笔", async t => {
    const p = await mobile(t);
    await p.tap("#addPrepaymentBtn");
    await p.fill('[name="repayment"]', "10");
    await calculate(p);
    let requests = 0;
    p.on("request", r => { if (r.url().endsWith("/planning/compare")) requests++; });
    await p.tap("#planning-title");
    await p.tap("#compare-btn");
    await p.locator("#same-payment:visible, #scenario-results:visible").first().waitFor();
    assert.equal(requests, 0, "不应直接把今天的 10 万再算一遍");
    await p.tap("#same-payment [data-replace]");
    const once = await calculate(p, '[data-key="reduce"] button');
    assert.deepEqual(once.appliedPrepayments.map(row => row.repayment), [100000]);
    await p.tap("#planning-title");
    await p.tap("#compare-btn");
    await p.tap("#new-payment");
    const twice = await calculate(p, '[data-key="reduce"] button');
    assert.deepEqual(twice.appliedPrepayments.map(row => row.repayment), [100000, 100000]);
});

test("在目标月供输入框按回车和点计算都应按目标反推", async t => {
    const p = await mobile(t);
    await calculate(p);
    await p.tap("#planning-title");
    await p.tap("#show-goal");
    await p.fill("#target-payment", "3000");
    const request = p.waitForRequest(r => r.url().includes("/planning/"));
    await p.press("#target-payment", "Enter");
    const req = await request;
    assert.equal(new URL(req.url()).pathname, "/calculator/planning/solve");
    assert.equal(req.postDataJSON().targetPayment, 3000);
    await p.locator("#goal-result:visible").waitFor();
    const first = await p.innerText("#goal-result");
    await p.fill("#target-payment", "3000");
    await p.tap("#planning-form button[type=submit]:visible");
    await p.locator("#goal-result:visible").waitFor();
    assert.equal(await p.innerText("#goal-result"), first);
});

test("以元误填大额本金时先提示单位，确认换算才计算", async t => {
    const p = await mobile(t);
    const requests = [];
    p.on("request", r => { if (r.url().endsWith("/prepaymentCalculator")) requests.push(r.postDataJSON()); });
    await p.fill("#amount", "1500000");
    await p.tap("#submit-btn");
    await p.locator("#errorMsg:visible, #download-btn:enabled").first().waitFor();
    assert.equal(requests.length, 0);
    await p.tap("#convert-amount");
    assert.equal((await calculate(p)).loanAmount, 1500000);
    assert.equal(requests[0].amount, 150);
});

test("修改输入后不展示旧月供和旧明细，复算后恢复", async t => {
    const p = await mobile(t);
    await calculate(p);
    assert.ok(await p.isVisible("#schedule-table canvas"));
    await p.fill("#amount", "150");
    assert.equal(await p.innerText("#submit-btn"), "重新计算");
    assert.equal(await p.isVisible("#monthly-payment"), false);
    assert.equal(await p.isVisible("#accessible-table"), false);
    assert.equal(await p.isVisible("#schedule-table"), false);
    await calculate(p);
    assert.equal(await p.isVisible("#monthly-payment"), true);
    assert.match(await p.innerText("#loan-summary"), /150 万元/);
});

test("贷款本金按整万元递增，拒绝小数和非正数，提前还款仍精确到分", async t => {
    const p = await mobile(t);
    await p.focus("#amount");
    await p.press("#amount", "ArrowUp");
    assert.equal(await p.inputValue("#amount"), "101");
    assert.equal(await p.getAttribute("#amount", "inputmode"), "numeric");
    let requests = 0;
    p.on("request", r => { if (r.url().endsWith("/prepaymentCalculator")) requests++; });
    for (const amount of ["100.000001", "86.5", "0", "-1"]) {
        await p.fill("#amount", amount);
        await p.tap("#submit-btn");
        assert.match(await p.innerText("#amount-error"), /正整数/);
    }
    assert.equal(requests, 0);
    await p.fill("#amount", "86");
    await p.tap("#addPrepaymentBtn");
    await p.fill('[name="repayment"]', "10.000001");
    const result = await calculate(p);
    assert.equal(result.loanAmount, 860000);
    assert.equal(result.appliedPrepayments[0].repayment, 100000.01);
});

test("大额输入换算后若含小数，不提供无效的换算按钮", async t => {
    const p = await mobile(t);
    await p.fill("#amount", "865000");
    await p.tap("#submit-btn");
    await p.waitForSelector("#errorMsg:visible");
    assert.equal(await p.isVisible("#convert-amount"), false);
    assert.match(await p.innerText("#errorMsg"), /整万/);
});

test("还款尚未开始时展示第一笔应还金额和日期", async t => {
    const p = await mobile(t);
    await p.tap("#firstPaymentDate-trigger");
    await p.tap("#date-picker-next");
    await p.tap("#date-picker-confirm");
    const plan = await calculate(p);
    const first = plan.monthLoanList[0];
    assert.equal(await p.innerText("#monthly-payment"), first.repayment.toLocaleString("zh-CN", { minimumFractionDigits: 2 }));
    assert.match(await p.innerText("#payment-caption"), /首期/);
    assert.ok((await p.innerText("#loan-summary")).includes(first.dateFormat));
});

async function chooseDate(page, field, value) {
    const [year, month] = value.split("-").map(Number);
    await page.tap(field + "-trigger");
    await page.tap("#date-picker-year");
    await page.tap("#date-picker-year-" + year);
    await page.tap("#date-picker-month");
    await page.tap("#date-picker-month-" + month);
    await page.tap('[data-iso="' + value + '"]');
    await page.tap("#date-picker-confirm");
    assert.equal(await page.inputValue(field), value);
}

test("本机记忆默认关闭，开关不清空结果，恢复和清除只影响本计算器", async t => {
    const p = await mobile(t);
    const saved = () => p.evaluate(() => window.LoanMemory.load(localStorage));
    assert.equal(await saved(), null);
    await p.evaluate(() => localStorage.setItem("unrelated", "keep"));
    await p.fill("#amount", "86");
    await p.tap(".rate-settings summary");
    await p.getByRole("radio", { name: "固定利率" }).tap();
    await p.tap("#addPrepaymentBtn");
    await p.tap('.prepayment-card .quick-amounts [value="5"]');
    await p.tap(".extra-conditions summary");
    await p.getByRole("radio", { name: "手动填写" }).tap();
    await p.fill("[name=newRate]", "3.2");
    await calculate(p);
    assert.equal(await saved(), null);
    await p.tap("#remember-loan");
    assert.equal((await saved()).amount, 86);
    assert.equal(await p.isVisible("#monthly-payment"), true);
    await p.fill("#amount", "88");
    assert.equal((await saved()).amount, 86);
    await calculate(p);
    const requests = [];
    p.on("request", r => { if (r.url().endsWith("/prepaymentCalculator")) requests.push(r.postDataJSON()); });
    await p.reload();
    await p.waitForSelector("#download-btn:enabled");
    assert.deepEqual(requests.map(r => r.amount), [88]);
    assert.match(await p.innerText("#loan-summary"), /88 万元/);
    assert.equal(await p.inputValue("#amount"), "88");
    assert.equal(await p.inputValue('[name="rateMode"]:checked'), "FIXED");
    assert.equal(await p.isVisible("[name=repayment]"), false);
    assert.match(await p.innerText(".prepayment-heading"), /5 万/);
    assert.equal(await p.inputValue("[name=repayment]"), "5");
    assert.equal(await p.inputValue("[name=newRate]"), "3.2");
    await p.tap("#remember-loan");
    assert.equal(await saved(), null);
    assert.equal(await p.isVisible("#monthly-payment"), true);
    await p.tap("#remember-loan");
    p.once("dialog", dialog => dialog.accept());
    await Promise.all([p.waitForEvent("load"), p.tap("#clear-loan")]);
    await p.waitForFunction(() => document.querySelector("#rate").value !== "");
    assert.deepEqual(requests.map(r => r.amount), [88], "清空后不应再自动计算默认方案");
    assert.equal(await p.isVisible("#result-content"), false);
    assert.equal(await saved(), null);
    assert.equal(await p.inputValue("#amount"), "100");
    assert.equal(await p.evaluate(() => localStorage.getItem("unrelated")), "keep");
});

test("两笔历史还款后，试算、按目标反推及采用未来方案均与明细一致", async t => {
    const p = await mobile(t, 320);
    await p.fill("#amount", "150");
    await chooseDate(p, "#firstPaymentDate", "2021-02-01");
    await p.fill("#rate", "4.95");
    await p.tap("#addPrepaymentBtn");
    for (const [n, date, amount] of [[1, "2024-04-18", "18"], [2, "2025-12-12", "12"]]) {
        if (n === 2) await p.tap("#addPrepaymentBtn");
        await chooseDate(p, "#plan-" + n + "-prepaymentDate", date);
        await p.fill("#plan-" + n + "-repayment", amount);
        assert.ok(await p.getByRole("radio", { name: /月供减少/ }).isChecked());
    }
    await calculate(p);
    assert.equal(await p.innerText("#monthly-payment"), "5,195.02");
    assert.equal(await p.isVisible("#savings-card"), true);
    assert.match(await p.innerText("#paid-summary"), /含提前还款/);
    await p.tap(".mobile-actions a[href='#planning-title']");
    await chooseDate(p, "#planning-date", "2026-11-20");
    await p.tap('#compare-amount .quick-amounts [value="20"]');
    await p.tap("#compare-btn");
    await p.waitForSelector("#scenario-results:visible");
    const comparison = await p.innerText(".comparison-table");
    for (const value of ["4,205.46", "989.56", "6 年 3 个月", "86,972.20", "190,880.21"])
        assert.ok(comparison.includes(value), value);
    assert.ok(await p.locator(".interest-difference").evaluate(el => el.offsetHeight < 55), "小屏的省息金额和单位应在同一行");
    await p.tap("#show-goal");
    await p.fill("#target-payment", "4000");
    await p.press("#target-payment", "Enter");
    await p.waitForSelector("#goal-result:visible");
    assert.match(await p.innerText("#goal-result"), /241,523\.73/);
    await p.tap("#show-payoff");
    await chooseDate(p, "#target-payoff", "2044-10-01");
    await p.tap("#compare-btn");
    await p.waitForSelector("#goal-result:visible");
    assert.match(await p.innerText("#goal-result"), /2044-10-01/);
    await p.tap("#show-compare");
    await p.tap("#compare-btn");
    const adopted = await calculate(p, '[data-key="reduce"] button');
    assert.equal(adopted.appliedPrepayments.length, 3);
    assert.equal(await p.innerText("#monthly-payment"), "5,195.02");
    assert.match(await p.innerText("#adopted-result"), /2026-12-01 月供 4,205\.46/);
    assert.equal(await p.innerText("#remaining-principal"), "1,048,195.67 元");
    await p.tap(".mobile-actions a[href='#schedule']");
    assert.ok(await p.isVisible("#schedule-table canvas"));
    await p.tap("#table-mode");
    await p.tap('[data-schedule-view="events"]');
    await p.tap("#jump-current");
    assert.equal(await p.getAttribute(".bill-row[data-current]", "data-date"), "2026-11-01");
    await p.tap(".bill-row[data-current] summary");
    await p.waitForSelector(".bill-row[data-current] .bill-fields");
    assert.match(await p.innerText(".bill-row[data-current]"), /1,048,195\.67/);
    assert.match(await p.innerText('.bill-row[data-date="2026-11-20"]'), /848,195\.67/);
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), 320);
});

test("贷款期内跨过 2059 年的提前还款可以从试算采用并在刷新后恢复", async t => {
    const p = await mobile(t);
    await chooseDate(p, "#firstPaymentDate", "2035-12-29");
    await p.tap("#remember-loan");
    await calculate(p);
    await p.tap("#planning-title");
    await chooseDate(p, "#planning-date", "2060-12-29");
    await p.tap("#compare-btn");
    await p.tap('[data-key="reduce"] button');
    await p.waitForSelector("#adopted-result:visible, #errorMsg:visible");
    assert.ok(await p.isVisible("#adopted-result"), await p.innerText("#errorMsg"));
    await p.reload();
    await p.waitForSelector("#download-btn:enabled");
    assert.equal(await p.inputValue("[name=prepaymentDate]"), "2060-12-29");
    assert.equal(await p.inputValue(".strategy input:checked"), "2");
});

test("贷款尚未开始时，新增的提前还款默认选首个可还日期", async t => {
    const p = await mobile(t);
    await chooseDate(p, "#firstPaymentDate", "2027-01-28");
    await p.tap("#addPrepaymentBtn");
    assert.equal(await p.inputValue("[name=prepaymentDate]"), "2027-01-28");
    await p.fill("[name=repayment]", "10");
    const data = await calculate(p);
    assert.equal(data.appliedPrepayments[0].prepaymentDate, "2027-01-28");
});

test("小屏日期弹框的七列与星期对齐，日期点击区不重叠", async t => {
    const p = await mobile(t, 320, 568);
    await p.tap("#addPrepaymentBtn");
    await p.tap("#plan-1-prepaymentDate-trigger");
    for (const width of [320, 360, 390]) {
        await p.setViewportSize({ width, height: 568 });
        await p.waitForFunction(w => innerWidth === w, width);
        const aligned = await p.locator("#date-picker-grid").evaluate(grid => {
            const weekdays = document.querySelectorAll(".date-picker-weekdays span");
            const cells = Array.from(grid.children, el => el.getBoundingClientRect());
            return cells.every((cell, i) => {
                const column = i % 7;
                const day = weekdays[column].getBoundingClientRect();
                return (column === 0 || cells[i - 1].right <= cell.left) &&
                    Math.abs(cell.left + cell.width / 2 - day.left - day.width / 2) < 0.5 &&
                    cell.width >= 44 && cell.height >= 44;
            });
        });
        assert.ok(aligned, width + "px 下星期与日期应逐列对齐且能独立点选");
    }
    await p.tap('[data-iso="2026-11-07"]');
    await p.tap("#date-picker-confirm");
    assert.equal(await p.inputValue("#plan-1-prepaymentDate"), "2026-11-07");
});

test("窄屏首屏日期和结果页比较按钮不能被底栏截住", async t => {
    const p = await mobile(t, 320, 660);
    const expectAbove = (field, bar) => p.waitForFunction(([a, b]) => {
        const control = document.querySelector(a).getBoundingClientRect();
        const bottom = document.querySelector(b).getBoundingClientRect();
        return control.height && bottom.height && control.top >= 0 && control.bottom <= bottom.top;
    }, [field, bar]);
    await expectAbove("#firstPaymentDate-trigger", ".form-actions");
    await calculate(p);
    await p.tap("#planning-title");
    // details 展开后浏览器才派发 toggle 并滚动，等待控件实际进入可点击区域。
    await expectAbove("#compare-btn", ".mobile-actions");
    await p.tap(".mobile-actions a[href='#form1']");
    await p.setViewportSize({width: 390, height: 844});
    await p.waitForFunction(() => innerWidth === 390);
    await calculate(p);
    await p.waitForSelector(".mobile-actions:visible");
    await p.tap("#planning-title");
    await expectAbove("#compare-btn", ".mobile-actions");
});

test("手机默认显示交互表格和横滑提示，切换视图或转屏时保留手动选择", async t => {
    const p = await mobile(t);
    await calculate(p);
    assert.ok(await p.isVisible("#schedule-table canvas"), "手机应默认打开交互表格");
    assert.match(await p.innerText("#table-mode"), /切换为逐期明细/);
    const hint = p.locator("#table-scroll-hint");
    assert.equal(await hint.isVisible(), true);
    assert.match(await hint.innerText(), /右侧.*向左滑/);
    await p.tap('[data-schedule-view="annual"]');
    assert.equal(await hint.isVisible(), false);
    await p.tap('[data-schedule-view="all"]');
    assert.equal(await hint.isVisible(), true);
    await p.tap("#table-mode");
    assert.equal(await hint.isVisible(), false);
    assert.ok(await p.isVisible(".bill-row summary"));
    await p.setViewportSize({ width: 844, height: 390 });
    await p.waitForSelector("#accessible-table tbody tr");
    await p.tap("#table-mode");
    await p.setViewportSize({ width: 390, height: 844 });
    await p.waitForSelector("#schedule-table canvas:visible");
    assert.equal(await hint.isVisible(), true);
});

test("在较矮的窗口滚到表单底部后首次计算，月供应完整显示在屏幕内", async t => {
    const p = await browser.newPage({ viewport: { width: 1024, height: 660 } });
    t.after(() => p.close());
    await p.goto(url);
    await p.waitForFunction(() => document.querySelector("#rate").value !== "");
    await p.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
    await p.click("#submit-btn");
    await p.waitForSelector("#monthly-payment:visible");
    const box = await p.locator("#monthly-payment").boundingBox();
    assert.ok(box.y >= 0 && box.y + box.height <= p.viewportSize().height, "月供位置 " + box.y);
});

test("桌面交互表格和文本表格切换、走势、年度汇总与完整导出", async t => {
    const p = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    t.after(() => p.close());
    p.setDefaultTimeout(5000);
    const errors = [];
    p.on("pageerror", error => errors.push(error.message));
    const requests = [];
    p.on("request", r => { if (r.url().endsWith("/prepaymentCalculator")) requests.push(r.postDataJSON()); });
    const defaults = p.waitForResponse(r => r.url().endsWith("/calculator/defaults"));
    await p.goto(url);
    await p.waitForFunction(() => document.querySelector("#rate").value !== "");
    assert.equal(await p.inputValue("#amount"), "100");
    assert.equal(await p.inputValue("#year"), "30");
    assert.equal(Number(await p.inputValue("#rate")), (await (await defaults).json()).data.annualRate);
    assert.equal(requests.length, 0, "未保存贷款信息时不能自动请求还款计划");
    assert.equal(await p.isVisible(".results-guide"), true);
    assert.equal(await p.isVisible("#result-content"), false);
    assert.equal(await p.isVisible("#recalculate"), false);
    await p.getByRole("button", { name: "查看月供" }).click();
    await p.waitForSelector("#schedule-table canvas");
    assert.equal(await p.isVisible(".results-guide"), false);
    assert.deepEqual(requests.map(r => r.amount), [100]);
    const hint = p.locator("#table-scroll-hint");
    assert.equal(await hint.isVisible(), true);
    assert.match(await hint.innerText(), /右侧.*横向滚动/);
    await p.locator("#schedule-table canvas").hover();
    await p.mouse.wheel(2500, 0);
    await p.waitForFunction(() => document.querySelector("#table-scroll-hint").textContent.includes("最右侧"));
    await p.mouse.wheel(-2500, 0);
    await p.waitForFunction(() => document.querySelector("#table-scroll-hint").textContent.includes("右侧还有"));
    await p.click(".rate-settings summary");
    const anniversary = p.getByRole("radio", { name: "放款对应日" });
    await anniversary.click();
    assert.ok(await anniversary.isChecked());
    const fits = await anniversary.evaluate(input => {
        const label = input.labels[0].querySelector("span");
        const style = getComputedStyle(label);
        const ctx = document.createElement("canvas").getContext("2d");
        ctx.font = style.font;
        const width = label.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
        return ctx.measureText(label.textContent).width <= width;
    });
    assert.ok(fits, "放款对应日应能完整显示");
    await p.click("#submit-btn");
    await p.waitForSelector("#download-btn:enabled");
    await p.click("#jump-current");
    await p.click("#table-mode");
    assert.equal(await hint.isVisible(), false);
    assert.equal(await p.locator("#accessible-table tbody tr[data-current]").count(), 1);
    await p.click('[data-schedule-view="annual"]');
    await p.locator(".schedule-year summary").first().click();
    const download = p.waitForEvent("download");
    await p.click("#download-btn");
    const file = await download;
    const csv = require("node:fs").readFileSync(await file.path(), "utf8");
    assert.match(csv, /期数 \/ 日期.*当月还款.*剩余本金/);
    assert.match(csv, /"360（\d{4}-\d{2}-\d{2}）"/);
    await p.click("#jump-current");
    await p.click("#table-mode");
    await p.click("#jump-current");
    await p.click("#tab-cumulative");
    await p.click('[data-trend-range="year"]');
    await p.click(".monthly-breakdown summary");
    for (const id of ["schedule-table", "trend-chart", "composition-chart", "comparison-chart", "breakdown-chart"])
        await p.waitForSelector("#" + id + " canvas");
    assert.deepEqual(errors, []);
});
