const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const { runInNewContext } = require("node:vm");

function chartsFor(data, date = "2026-10-22", mobile = true) {
    const nodes = new Map(), plots = new Map();
    function element(tag) {
        return { tagName: tag, children: [], dataset: {}, hidden: false, attributes: {}, textContent: "", clientWidth: 0,
            append(...items) { this.children.push(...items); },
            replaceChildren(...items) { this.children = items; },
            setAttribute(key, value) { this.attributes[key] = value; },
            getAttribute(key) { return this.attributes[key]; },
            insertRow() { const item = element("tr"); this.append(item); return item; },
            insertCell() { const item = element("td"); this.append(item); return item; },
            createTHead() { const item = element("thead"); this.append(item); return item; },
            createTBody() { const item = element("tbody"); this.append(item); return item; },
            click() {}, scrollIntoView() { this.scrolled = true; },
        };
    }
    function node(id) { if (!nodes.has(id)) nodes.set(id, element("div")); return nodes.get(id); }
    class Plot {
        constructor(id, options) { this.options = options; plots.set(id, this); }
        render() {}
        update(options) { this.options = options; }
        changeData(data) { this.options.data = data; }
    }
    const sandbox = {
        window: { matchMedia: () => ({ matches: mobile }), MortgageDatePicker: { today: () => date } },
        document: { createElement: element, getElementById: node, querySelector: () => ({ open: false }), querySelectorAll: () => [] },
        G2Plot: { Line: Plot, Pie: Plot, Bar: Plot },
    };
    for (const file of ["schedule.js", "charts.js"]) runInNewContext(readFileSync(join(__dirname, "../../main/resources/static/calculator/js", file), "utf8"), sandbox);
    sandbox.window.MortgageCharts.render(data, "monthly");
    const textOf = (item) => item.textContent + item.children.map(textOf).join(" ");
    return { api: sandbox.window.MortgageCharts, node, plots, textOf };
}
const row = (month, date, principal, interest) => ({ month, dateFormat: date, principal, interest, repayment: principal + interest, annualRate: 3.5 });
function plan() { return {
    loanAmount: 20000, totalInterest: 1000, totalRepayment: 21000, originalTotalInterest: 1200,
    monthLoanList: [row(1, "2026-09-27", 1000, 300), row(2, "2026-10-27", 1000, 280), row(3, "2027-10-27", 1000, 200)],
    appliedPrepayments: [{ prepaymentDate: "2026-10-04", repayment: 5000 }],
    rateChanges: [{ effectiveDate: "2026-10-01", effectiveMonth: 2, annualRate: 3.5, reason: "LPR_REPRICING" }],
}; }

test("默认完整明细，近期卡片仍按实际日期显示提前还本并保留文本表格选择", () => {
    const host = chartsFor(plan());
    assert.equal(host.api.getViewInfo().view, "all");
    assert.equal(host.node("schedule-summary").hidden, true);
    assert.equal(host.node("schedule-table").hidden, false);
    host.api.setView("recent");
    assert.equal(host.node("schedule-table").hidden, true);
    assert.equal(host.node("accessible-table").hidden, true);
    assert.equal(host.node("schedule-summary").hidden, false);
    const text = host.textOf(host.node("schedule-summary"));
    assert.match(text, /2026 年 10 月/);
    assert.match(text, /6,280\.00/);
    assert.match(text, /5,000\.00/);
    assert.doesNotMatch(text, /2026 年 09 月/);
    host.node("table-mode").setAttribute("aria-pressed", "true");
    host.api.setView("all");
    assert.equal(host.node("schedule-summary").hidden, true);
    assert.equal(host.node("accessible-table").hidden, false);
    assert.equal(host.node("schedule-table").hidden, true);
    host.api.setView("annual");
    assert.equal(host.node("accessible-table").hidden, true);
    assert.match(host.textOf(host.node("schedule-summary")), /年末剩余本金/);
    assert.match(host.api.getViewInfo().note, /实际还款日期/);
    host.api.jumpToCurrent();
    assert.equal(host.api.getViewInfo().view, "all");
    assert.equal(host.node("accessible-table").hidden, false);
    assert.equal(host.node("schedule-summary").hidden, true);
});

test("从关键变动回到本月时定位完整明细中当月账单，不能定位到同月调息或预还", () => {
    const data = plan();
    data.appliedPrepayments[0].effectiveMonth = 2;
    const host = chartsFor(data);
    host.node("table-mode").setAttribute("aria-pressed", "true");
    host.api.setView("events");
    host.api.jumpToCurrent();
    assert.equal(host.api.getViewInfo().view, "all");
    const rows = host.node("accessible-table").children;
    const bill = rows.find(item => item.dataset.date === "2026-10-27");
    assert.ok(bill);
    assert.equal(bill.tagName, "details");
    assert.equal(bill.children[0].tagName, "summary");
    assert.equal(bill.children[0].scrolled, true);
    assert.match(host.textOf(bill.children[0]), /本月.*1,280\.00/);
    assert.match(host.textOf(host.node("accessible-table")), /LPR 重定价.*提前还款.*5,000\.00/);
});

test("手机展开逐期明细时按还款日显示余额和累计，稍后的提前还款不倒算到前一期", () => {
    const data = plan();
    data.appliedPrepayments[0].effectiveMonth = 2;
    Object.assign(data.monthLoanList[0], {
        remainPrincipal: 14000, totalPrincipal: 6000, totalRepayment: 6300,
        interestSegments: [{ days: 10, annualRate: 3.6, interest: 100 }, { days: 20, annualRate: 3.5, interest: 200 }],
    });
    const host = chartsFor(data);
    host.node("table-mode").setAttribute("aria-pressed", "true");
    host.api.setView("all");
    const bills = host.node("accessible-table").children.filter(n => n.dataset.date);
    assert.deepEqual(bills.map(n => n.dataset.date), ["2026-09-27", "2026-10-01", "2026-10-04", "2026-10-27", "2027-10-27"]);
    const bill = bills[0];
    bill.open = true;
    bill.ontoggle();
    const text = host.textOf(bill);
    for (const label of ["2026-09-27", "其中本金", "其中利息", "剩余贷款", "剩余利息", "累计已还总额", "累计已还利息", "执行年利率", "当期计息"])
        assert.ok(text.includes(label), label);
    assert.match(text, /剩余本金.*19,000\.00/);
    assert.match(text, /累计已还本金.*1,000\.00/);
    assert.match(text, /10天 × 3\.600% = 100\.00；20天 × 3\.500% = 200\.00/);
    assert.doesNotMatch(text, /14,000\.00|6,300\.00/);
});

test("电脑文本表格保留所有列和期后余额，回到本月按账单定位", () => {
    const data = plan();
    data.monthLoanList[0].remainPrincipal = 14000;
    const host = chartsFor(data, "2026-10-22", false);
    host.node("table-mode").setAttribute("aria-pressed", "true");
    host.api.setView("all");
    host.api.jumpToCurrent();
    const table = host.node("accessible-table").children[0];
    assert.equal(table.tagName, "table");
    const rows = table.children[1].children;
    assert.equal(rows[1].children.length, 12);
    assert.equal(rows[1].children[5].textContent, "14000.00");
    assert.equal(rows.find(item => item.scrolled).children[0].textContent, "2（2026-10-27）");
});

test("按月定位忽略非账单的调息行，还款尚未开始时显示首期，已结束时显示末期", () => {
    const data = plan();
    data.rateChanges.push({ effectiveDate: "2026-08-31", effectiveMonth: 1, annualRate: 3.7 });
    for (const [date, text, target] of [
        ["2026-08-30", "查看首期", "2026-09-27"],
        ["2028-01-01", "查看末期", "2027-10-27"],
    ]) {
        const host = chartsFor(data, date);
        host.node("table-mode").setAttribute("aria-pressed", "true");
        host.api.setView("all");
        assert.equal(host.node("jump-current").textContent, text);
        host.api.jumpToCurrent();
        const item = host.node("accessible-table").children.find(row => row.dataset.date === target);
        assert.equal(item.children[0].scrolled, true);
        assert.doesNotMatch(host.textOf(item), /本月/);
    }
});

test("零利率的提前结清没有结清利息行，回到本月定位实际还本日", () => {
    const data = {
        loanAmount: 20000, totalInterest: 0, totalRepayment: 20000, originalTotalInterest: 0,
        payoffDate: "2026-10-04", rateChanges: [],
        monthLoanList: [row(1, "2026-09-27", 1000, 0)],
        appliedPrepayments: [{ prepaymentDate: "2026-10-04", repayment: 19000, effectiveMonth: 2 }],
    };
    const host = chartsFor(data);
    host.node("table-mode").setAttribute("aria-pressed", "true");
    host.api.setView("all");
    host.api.jumpToCurrent();
    const event = host.node("accessible-table").children.find(item => item.dataset.date === data.payoffDate);
    assert.equal(event.children[0].scrolled, true);
    assert.match(host.textOf(event), /提前还款.*19,000\.00.*0\.00/);
});

test("手机中同日两笔还本分列，结清利息与还本分开，余额均为当日末的余额", () => {
    const host = chartsFor({
        loanAmount: 20000, totalInterest: 320, totalRepayment: 20320, originalTotalInterest: 1200,
        payoffDate: "2026-10-04", rateChanges: [],
        monthLoanList: [row(1, "2026-09-27", 1000, 300), row(2, "2026-10-04", 0, 20)],
        appliedPrepayments: [
            { prepaymentDate: "2026-10-01", repayment: 0, effectiveMonth: 2 },
            { prepaymentDate: "2026-10-04", repayment: 9000, effectiveMonth: 2 },
            { prepaymentDate: "2026-10-04", repayment: 10000, effectiveMonth: 2 },
        ],
    });
    host.node("table-mode").setAttribute("aria-pressed", "true");
    host.api.setView("all");
    const items = host.node("accessible-table").children.filter(item => item.dataset.event);
    assert.deepEqual(items.map(item => item.dataset.event), ["prepayment", "prepayment", "settlement", "total"]);
    for (const [index, amount] of ["9,000.00", "10,000.00", "20.00"].entries()) {
        const summary = items[index].children[0];
        assert.equal(summary.children[1].textContent, amount);
        assert.equal(summary.children[2].textContent, "0.00");
    }
    assert.match(host.textOf(items[2]), /结清利息/);
});

test("趋势以实际日期为横轴并标注今天和事件，切换范围会刷新图表配置", () => {
    const host = chartsFor(plan());
    const initial = host.plots.get("trend-chart").options;
    assert.equal(initial.xField, "date");
    assert.equal(initial.meta.date.type, "time");
    assert.ok(initial.annotations.some(annotation => annotation.text?.content === "今天"));
    assert.equal(initial.annotations.some(annotation => annotation.start[0] === "2026-10-04"), false);
    host.api.setRange("year");
    const future = host.plots.get("trend-chart").options;
    assert.equal(future.data.length, 3);
    assert.equal(future.data[0].date, "2026-10-27");
    // G2Plot只向formatter传递tooltip.fields中的字段，不能直接用原始数据假装库调用。
    const formatterInput = Object.fromEntries((future.tooltip.fields || ["date", "value", "name"])
        .map(field => [field, future.data[0][field]]));
    const tooltip = future.tooltip.formatter(formatterInput);
    assert.match(tooltip.name, /第2期.*未来计划/);
    assert.doesNotMatch(tooltip.name, /undefined/);
    host.api.setRange("five");
    assert.equal(host.plots.get("trend-chart").options.data.length, 6);
    assert.equal(host.plots.get("composition-chart").options.data[1].name, "总利息");
    assert.match(host.textOf(host.node("timeline-list")), /较上期少付 ¥ 20\.00/);
});

test("事件标记可点选且只高亮所选事件，提供日期、利率及账单变化说明", () => {
    const host = chartsFor(plan()), events = host.node("trend-event-list");
    assert.equal(events.children.length, 2);
    assert.match(host.textOf(events), /2026-10-01.*LPR 重定价/);
    assert.match(host.textOf(events), /2026-10-04.*提前还款/);
    events.children[1].onclick();
    const options = host.plots.get("trend-chart").options;
    assert.equal(options.annotations.filter(item => item.start[0] === "2026-10-04").length, 1);
    assert.equal(options.annotations.filter(item => item.start[0] === "2026-10-01").length, 0);
    assert.ok(options.annotations.some(item => item.text?.content === "提前还款" && item.text.autoRotate === false));
    assert.match(host.textOf(host.node("trend-event-detail")), /2026-10-04.*提前还款.*5,000\.00/);
    assert.match(host.textOf(host.node("trend-event-detail")), /首期账单.*2026-10-27/);
    host.api.setRange("year");
    assert.equal(host.node("trend-event-controls").hidden, true);
    assert.equal(host.plots.get("trend-chart").options.annotations.some(item => item.start[0] === "2026-10-04"), false);
});

test("时间轴及事件视图展示真实生效日，结清利息不会作为预还后的月供", () => {
    const data = plan();
    data.payoffDate = "2026-10-20";
    data.appliedPrepayments.push({ prepaymentDate: "2026-10-20", repayment: 14000 });
    data.monthLoanList = [data.monthLoanList[0], row(2, "2026-10-20", 0, 28)];
    const host = chartsFor(data);
    host.api.setView("events");
    const text = host.textOf(host.node("schedule-summary"));
    assert.match(text, /2026-10-01.*LPR 重定价/);
    assert.match(text, /2026-10-20.*提前还款/);
    assert.doesNotMatch(text, /首期账单.*28\.00/);
    assert.match(host.textOf(host.node("timeline-list")), /预计还清/);
    assert.match(host.api.getViewInfo().note, /历史金额按计划测算/);
});

test("余额与累计趋势包含实际预还当日，提前结清利息不显示成正常月供", () => {
    const data = {
        loanAmount: 20000, totalInterest: 330, totalRepayment: 20330, originalTotalInterest: 400,
        payoffDate: "2026-02-20",
        monthLoanList: [
            { ...row(1, "2026-01-15", 1000, 200), remainPrincipal: 14000, totalPrincipal: 6000 },
            row(2, "2026-02-15", 1000, 100), row(3, "2026-02-20", 0, 30),
        ],
        appliedPrepayments: [
            { prepaymentDate: "2026-01-25", repayment: 5000 },
            { prepaymentDate: "2026-02-20", repayment: 13000 },
        ],
    };
    const host = chartsFor(data, "2026-01-22");
    assert.equal(host.plots.get("trend-chart").options.data.some(point => point.date === "2026-02-20"), false);
    host.api.trend("remaining");
    let options = host.plots.get("trend-chart").options;
    assert.equal(options.stepType, "hv");
    const principal = options.data.filter(point => point.name === "剩余本金");
    assert.deepEqual(Array.from(principal, point => [point.date, point.value]), [
        ["2026-01-15", 19000], ["2026-01-25", 14000], ["2026-02-15", 13000], ["2026-02-20", 0],
    ]);
    assert.match(options.tooltip.formatter(principal[1]).name, /提前还款/);
    host.api.trend("cumulative");
    options = host.plots.get("trend-chart").options;
    const paid = options.data.filter(point => point.name === "累计已还总额");
    assert.deepEqual(Array.from(paid, point => [point.date, point.value]), [
        ["2026-01-15", 1200], ["2026-01-25", 6200], ["2026-02-15", 7300], ["2026-02-20", 20330],
    ]);
    host.api.setRange("year");
    assert.ok(host.plots.get("trend-chart").options.data.some(point => point.date === "2026-01-25"));
    assert.match(host.textOf(host.node("timeline-list")), /结清利息.*30\.00/);
});

test("已结束计划末尾若只有调息记录，查看末期仍定位到最后一笔实际还款", () => {
    const data = plan();
    data.appliedPrepayments.push({ prepaymentDate: "2027-10-28", repayment: 0, effectiveMonth: 4 });
    const host = chartsFor(data, "2027-12-01");
    host.node("table-mode").setAttribute("aria-pressed", "true");
    host.api.setView("all");
    host.api.jumpToCurrent();
    const last = host.node("accessible-table").children.find(item => item.dataset.date === "2027-10-27");
    assert.equal(last.children[0].scrolled, true);
});
