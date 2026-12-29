(function (root) {
    "use strict";
    const clone = (value) => JSON.parse(JSON.stringify(value));
    const cents = (value) => Math.round(Number(value || 0) * 100);
    const money = (value) => Number(value || 0).toLocaleString("zh-CN", {
        minimumFractionDigits: 2, maximumFractionDigits: 2,
    });

    // 同一笔记录可能还改过利率或还款方式。只去掉本金，不丢失这些合同条件。
    function removePrincipal(loan, matches) {
        const result = clone(loan);
        const rows = result.prepaymentList || [];
        const changesType = rows.some(row => row.newType !== result.type);
        result.prepaymentList = rows.filter((row, index) => {
            if (!matches(row, index)) return true;
            if (row.newRate == null && !changesType) return false;
            row.repayment = 0;
            row.repaymentType = 2;
            return true;
        });
        result.prepayment = result.prepaymentList.length ? 1 : 0;
        return result;
    }

    function proposalLoan(loan, comparisonDate, proposal) {
        const result = removePrincipal(loan, row => row.prepaymentDate > comparisonDate && row.repayment > 0);
        if (proposal && Number(proposal.repayment) > 0)
            result.prepaymentList.push(clone(proposal));
        result.prepayment = result.prepaymentList.length ? 1 : 0;
        return result;
    }

    function comparisonSeries(scenarios, kind, comparisonDate) {
        return scenarios.filter((scenario) => scenario.available && scenario.plan).flatMap((scenario) => {
            const plan = scenario.plan;
            if (kind === "repayment") return plan.monthLoanList
                .filter((row) => row.dateFormat > comparisonDate &&
                    !(row.dateFormat === plan.payoffDate && Number(row.principal) === 0))
                .map((row) => ({ name: scenario.name, date: row.dateFormat, value: Number(row.repayment) }));
            // 期后预还可能已挂到前一账单的余额上，曲线改用真实日期的本金流水。
            const flows = new Map();
            function add(date, principal) {
                flows.set(date, (flows.get(date) || 0) + cents(principal));
            }
            plan.monthLoanList.forEach((row) => add(row.dateFormat, row.principal));
            (plan.appliedPrepayments || []).forEach((event) => add(event.prepaymentDate, event.repayment));
            let balance = cents(plan.loanAmount);
            const dates = Array.from(new Set([comparisonDate, ...flows.keys()])).sort();
            return dates.flatMap((date) => {
                balance -= flows.get(date) || 0;
                return date < comparisonDate ? [] : [{ name: scenario.name, date, value: balance / 100 }];
            });
        });
    }

    function createPlanner(options) {
        const doc = options.document,
            $ = (selector) => doc.querySelector(selector),
            today = options.today;
        let loan = null, revision = 0, pending = null, scenarios = [], comparisonDate,
            chart, chartKind = "repayment", goal, trialLoan;
        const edited = new Set();
        function element(tag, text, className) {
            const node = doc.createElement(tag);
            if (text !== undefined) node.textContent = text;
            if (className) node.className = className;
            return node;
        }
        function stop() {
            revision++;
            if (pending) pending.abort();
            pending = null;
        }
        function busy(value) {
            $("#compare-btn").disabled = value || !loan;
            $("#compare-btn").textContent = value ? "正在计算…" :
                goal ? "算算需要提前还多少" : "比较三种还法";
            $("#planning-form").setAttribute("aria-busy", String(value));
        }
        function clear() {
            stop();
            scenarios = [];
            ["#scenario-results", "#scenario-chart-section", "#goal-result", "#planning-error", "#same-payment"]
                .forEach((selector) => { $(selector).hidden = true; });
            $("#planning-status").textContent = "";
            busy(false);
        }
        function error(message) {
            $("#planning-error").textContent = message;
            $("#planning-error").hidden = false;
            $("#planning-error").focus();
        }
        function validate(ids) {
            for (const id of ids) {
                const input = $(id);
                if (!input.checkValidity()) {
                    const messages = {
                        "#planning-amount": "请按万元填大于 0 的金额，最多 6 位小数。比如 5 万元就填 5。",
                        "#target-payment": "请按元填写月供，不能小于 0，最多 2 位小数。",
                        "#planning-date": "提前还款日期最早可选 " + input.min,
                        "#target-payoff": "还清日期不能早于 " + input.min,
                    };
                    error(messages[id]);
                    (input.closest(".date-control")?.querySelector("button") || input).focus();
                    return false;
                }
            }
            return true;
        }
        function adopt(scenario) {
            const proposed = scenario.proposal;
            if (!loan || !proposed || Number(proposed.repayment) <= 0) return;
            const future = trialLoan.prepaymentList.filter(event =>
                event.prepaymentDate > comparisonDate && event.repayment > 0);
            if (future.length && !root.confirm("将替换以下提前还款金额，保留利率和还款方式变化。继续吗？" +
                future.map(event => "\n" + event.prepaymentDate + "  " + event.repayment + " 万元").join(""))) return;
            options.adopt(proposalLoan(trialLoan, comparisonDate, proposed), scenario);
        }
        function adoptButton(scenario) {
            const button = element("button", "采用并重算", "secondary-button");
            button.type = "button";
            button.onclick = () => adopt(scenario);
            return button;
        }
        function renderScenarios() {
            const host = $("#scenario-results"),
                [base, reduce, shorten] = scenarios,
                table = element("table", undefined, "comparison-table");
            host.replaceChildren();
            table.append(element("caption", base.nextPaymentDate
                ? "这次不提前还，" + base.nextPaymentDate + " 月供 " + money(base.nextMonthlyPayment) + " 元"
                : "比较提前还款后的变化"));
            const columns = [reduce, shorten];
            const head = element("tr");
            head.append(element("td", "单位：元"), element("th", "减少月供"), element("th", "早点还清"));
            table.append(head);
            function row(title, value, className) {
                const tr = element("tr", undefined, className);
                const label = element("th", title);
                label.scope = "row";
                tr.append(label);
                columns.forEach(scenario => {
                    const cell = element("td", scenario.available ? value(scenario) : "—");
                    tr.append(cell);
                });
                table.append(tr);
            }
            row("下期月供", item => item.nextPaymentDate ? money(item.nextMonthlyPayment) : "已结清");
            row("下期少还", item => {
                if (!item.nextPaymentDate) return "已结清";
                const delta = cents(base.nextMonthlyPayment) - cents(item.nextMonthlyPayment);
                return delta === 0 ? "不变" : (delta < 0 ? "多还 " : "") + money(Math.abs(delta) / 100);
            });
            row("提前还清", item => {
                const n = Math.abs(item.monthsSaved);
                if (!n) return item.payoffDate === base.payoffDate ? "时间不变" : item.payoffDate;
                return (item.monthsSaved < 0 ? "延后 " : "") +
                    (n >= 12 ? Math.floor(n / 12) + " 年 " : "") + (n % 12 ? n % 12 + " 个月" : "");
            });
            row("省下利息", item => (item.savedInterest < 0 ? "多付 " : "") +
                money(Math.abs(item.savedInterest)), "interest-difference");
            const actions = element("tr");
            actions.append(element("td"));
            columns.forEach(item => {
                const cell = element("td");
                cell.dataset.key = item.key;
                if (item.available && item.proposal) {
                    const button = adoptButton(item);
                    button.setAttribute("aria-label", "采用" + item.name + "并重算");
                    cell.append(button);
                }
                actions.append(cell);
            });
            table.append(actions);
            host.append(table);
            for (const item of columns) {
                if (!item.available) host.append(element("p", item.name + "：" + item.message, "field-hint"));
            }
            const detail = element("details", undefined, "comparison-detail");
            detail.append(element("summary", "查看还清日期和三种还法的明细"));
            const grid = element("div", undefined, "scenario-grid");
            for (const item of scenarios.filter(item => item.available)) {
                const card = element("article", undefined, "scenario-card");
                card.append(element("h4", item.key === "baseline" ? "这次不提前还" : item.name));
                const list = element("dl", undefined, "scenario-metrics");
                for (const [title, value] of [
                    [item.nextPaymentDate || "已结清", item.nextPaymentDate ? money(item.nextMonthlyPayment) + " 元" : "无后续月供"],
                    ["未来还需利息", money(item.futureInterest) + " 元"],
                    ["未来一年支出（含期间提前还款）", money(item.nextYearPayment) + " 元"],
                    ["预计还清日期", item.payoffDate],
                    ["剩余期数", item.remainingMonths + " 期"],
                ]) {
                    const pair = element("div");
                    pair.append(element("dt", title), element("dd", value));
                    list.append(pair);
                }
                card.append(list);
                grid.append(card);
            }
            detail.append(grid);
            host.append(detail);
            host.hidden = false;
            renderChart();
        }
        function renderChart() {
            const data = comparisonSeries(scenarios, chartKind, comparisonDate),
                section = $("#scenario-chart-section");
            section.hidden = !data.length;
            if (!data.length || !root.G2Plot) return;
            const config = {
                data, xField: "date", yField: "value", seriesField: "name",
                meta: { date: { type: "time" } },
                animation: false, smooth: false, autoFit: true,
                color: ["#71839e", "#1e57d4", "#ba670c"],
                legend: { position: "bottom", flipPage: false, maxHeightRatio: 0.35, itemName: { style: { fill: "#546987" } } },
                padding: "auto", appendPadding: [12, 12, 0, 0],
                xAxis: { tickCount: 4, label: { style: { fill: "#546987" }, formatter: (value) => {
                    const date = new Date(/^\d+$/.test(String(value)) ? Number(value) : value);
                    return Number.isNaN(date.getTime()) ? String(value).slice(0, 7) : date.toISOString().slice(0, 7);
                }, autoHide: true } },
                yAxis: { min: 0, label: { style: { fill: "#546987" }, formatter: (value) => Number(value) >= 10000
                    ? (Number(value) / 10000).toFixed(1) + "万" : String(value) } },
                tooltip: { formatter: (item) => ({ name: item.name, value: money(item.value) + " 元" }) },
                lineStyle: ({ name }) => ({ lineWidth: 2, lineDash: name === "不新增提前还款" ? [4, 4] : [] }),
            };
            if (chart) chart.update(config);
            else { chart = new root.G2Plot.Line("scenario-chart", config); chart.render(); }
        }
        function renderSolution(result) {
            const host = $("#goal-result");
            host.replaceChildren();
            if (result.available === false) {
                error(result.message || "该目标在当前条件下无法实现。");
                return;
            }
            const scenario = result.scenario;
            host.append(element("p", Number(result.repayment) === 0
                ? "当前计划已经满足目标" : "预计需要提前还本金"));
            host.append(element("strong", money(Number(result.repayment) * 10000) + " 元"));
            host.append(element("p", (scenario.nextPaymentDate
                ? scenario.nextPaymentDate + " 月供 " + money(scenario.nextMonthlyPayment) + " 元。"
                : "没有后续月供。") + "预计 " + scenario.payoffDate + " 还清。"));
            if (scenario.proposal && Number(result.repayment) > 0)
                host.append(adoptButton(scenario));
            host.append(element("p", "这是按当前条件估算的金额，可能比最低需要的金额略高。结清时当期利息另算，后续月供可能变化。", "field-hint"));
            host.hidden = false;
        }
        function askAboutPayment(date, amount) {
            if (date !== comparisonDate) return false;
            const choices = $("#replace-options");
            choices.replaceChildren();
            let count = 0;
            loan.prepaymentList.forEach((event, index) => {
                if (event.prepaymentDate !== date || !event.repayment ||
                    (!goal && Number(event.repayment) !== amount)) return;
                const button = element("button", "改算第 " + (index + 1) + " 笔（" + event.repayment + " 万元）", "secondary-button");
                button.type = "button";
                button.dataset.replace = index;
                button.onclick = () => run(index);
                choices.append(button);
                count++;
            });
            if (!count) return false;
            $("#same-question").textContent = "今天已经填过提前还款。这次是改算同一笔，还是再还一笔？";
            $("#new-payment").onclick = () => run(-1);
            $("#same-payment").hidden = false;
            $("#same-payment").focus();
            return true;
        }

        async function run(replaceIndex) {
            if (!loan || pending) return;
            clear();
            const mode = goal ? "solve" : "compare",
                ids = mode === "compare" ? ["#planning-date", "#planning-amount"]
                    : ["#planning-date", goal === "PAYMENT" ? "#target-payment" : "#target-payoff"];
            if (!validate(ids)) return;
            comparisonDate = today();
            const date = $("#planning-date").value, amount = Number($("#planning-amount").value);
            if (replaceIndex === undefined && askAboutPayment(date, amount)) return;
            trialLoan = replaceIndex >= 0 ? removePrincipal(loan, (_, i) => i === replaceIndex) : clone(loan);
            const controller = new AbortController(), token = revision;
            pending = controller;
            const body = { loan: trialLoan, comparisonDate, prepaymentDate: date };
            if (mode === "compare") body.repayment = amount;
            else {
                body.goal = goal;
                if (goal === "PAYMENT") body.targetPayment = Number($("#target-payment").value);
                else body.targetPayoffDate = $("#target-payoff").value;
            }
            busy(true);
            $("#planning-status").textContent = mode === "compare" ? "正在比较三种还款选择…" : "正在计算需要提前还多少钱…";
            try {
                const result = await options.request("/calculator/planning/" + mode, body, controller.signal);
                if (pending !== controller || token !== revision) return;
                if (mode === "compare") {
                    scenarios = result.scenarios;
                    renderScenarios();
                } else renderSolution(result);
                if (!$("#planning-error").hidden) {
                    $("#planning-status").textContent = "";
                    return;
                }
                $("#planning-status").textContent = date + (replaceIndex >= 0 ? " · 改算第 " + (replaceIndex + 1) + " 笔" : " · 新增试算") +
                    (mode === "compare" ? " " + amount + " 万元" : "");
                const output = mode === "compare" ? $("#scenario-results") : $("#goal-result");
                $("#planning-status").focus({ preventScroll: true });
                if (output.getBoundingClientRect().top > root.innerHeight * 0.55)
                    $("#planning-status").scrollIntoView({ block: "start" });
            } catch (failure) {
                if (failure.name !== "AbortError" && pending === controller && token === revision) {
                    error(failure.message);
                    $("#planning-status").textContent = "计算未完成，请调整条件后重试。";
                }
            } finally {
                if (pending === controller) { pending = null; busy(false); }
            }
        }
        function setLoan(value, plan) {
            clear();
            $("#planning").open = false;
            loan = clone(value);
            const now = today(), firstDate = value.firstPaymentDate;
            $("#planning-date").min = now > firstDate ? now : firstDate;
            if (!edited.has("planning-date") || $("#planning-date").value < $("#planning-date").min)
                $("#planning-date").value = $("#planning-date").min;
            const lastDate = plan.payoffDate || plan.monthLoanList[plan.monthLoanList.length - 1].dateFormat,
                next = plan.monthLoanList.find((row) => row.dateFormat > now &&
                    !(row.dateFormat === plan.payoffDate && Number(row.principal) === 0));
            if (!edited.has("target-payoff")) $("#target-payoff").value = lastDate;
            if (!edited.has("target-payment"))
                $("#target-payment").value = (Number(next?.repayment || 0) * 0.8).toFixed(2);
            $("#target-payoff").min = $("#planning-date").value;
            ["#planning-date", "#target-payoff"].forEach((id) => options.updateDate($(id)));
            const paid = value.prepaymentList.filter(row => row.prepaymentDate <= now && row.repayment > 0);
            const future = value.prepaymentList.filter(row => row.prepaymentDate > now && row.repayment > 0);
            const total = paid.reduce((sum, row) => sum + Math.round(row.repayment * 1000000), 0);
            $("#planning-context").textContent = (paid.length ? "已计入 " + paid.length + " 笔提前还款，共 " + total / 1000000 + " 万元。" : "") +
                (future.length ? "试算时不含已填的 " + future.length + " 笔未来提前还款。采用后会替换这些金额。" : "");
            busy(false);
        }
        function invalidate() {
            loan = null;
            clear();
            $("#planning-context").textContent = "贷款条件已修改，请先重新计算贷款方案。";
        }
        function showMode(nextGoal) {
            if (goal === nextGoal) return;
            goal = nextGoal;
            clear();
            $("#show-compare").setAttribute("aria-pressed", String(!goal));
            $("#show-goal").setAttribute("aria-pressed", String(goal === "PAYMENT"));
            $("#show-payoff").setAttribute("aria-pressed", String(goal === "PAYOFF"));
            $("#compare-amount").hidden = $("#planning-amount").disabled = Boolean(goal);
            $("#target-payment-field").hidden = $("#target-payment").disabled = goal !== "PAYMENT";
            $("#target-payoff-field").hidden = $("#target-payoff").disabled = goal !== "PAYOFF";
        }
        $("#planning").addEventListener("toggle", () => {
            if (!$("#planning").open && pending) clear();
        });
        $("#show-compare").onclick = () => showMode();
        $("#show-goal").onclick = () => showMode("PAYMENT");
        $("#show-payoff").onclick = () => showMode("PAYOFF");
        $("#planning-form").addEventListener("submit", (event) => { event.preventDefault(); run(); });
        $("#planning-form").addEventListener("input", (event) => {
            if (event?.target) edited.add(event.target.id);
            clear();
        });
        $("#planning-form").addEventListener("change", (event) => {
            edited.add(event.target.id);
            if (event.target.id === "planning-date") {
                $("#target-payoff").min = $("#planning-date").value;
                options.updateDate($("#target-payoff"));
            }
        });
        doc.querySelectorAll("[data-comparison-trend]").forEach((button) => {
            button.onclick = () => {
                chartKind = button.dataset.comparisonTrend;
                doc.querySelectorAll("[data-comparison-trend]").forEach((item) =>
                    item.setAttribute("aria-pressed", String(item === button)));
                renderChart();
            };
        });
        return { setLoan, invalidate };
    }

    const api = { proposalLoan, comparisonSeries, createPlanner };
    if (typeof module !== "undefined" && module.exports) module.exports = api;
    else root.MortgagePlanning = api;
})(typeof window === "undefined" ? globalThis : window);
