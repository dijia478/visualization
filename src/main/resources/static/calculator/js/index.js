(function () {
    "use strict";
    const $ = (selector) => document.querySelector(selector);
    const form = $("#form1"),
        list = $("#prepayment-list");
    let nextPlan = 0,
        revision = 0,
        currentResult = null,
        currentTrend = "monthly",
        previewRequest = null,
        calculationRequest = null,
        planner = null,
        initialRateEdited = false,
        lastSubmission = null,
        confirmedAmount = null,
        previewTimer;
    const money = (value) =>
        Number(value || 0).toLocaleString("zh-CN", {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
        });
    const numeric = (id) => Number($("#" + id).value);
    function choice(name, root = document) {
        return root.querySelector('[data-choice="' + name + '"] input:checked').value;
    }
    function checkChoice(name, value, root = document) {
        root.querySelector('[data-choice="' + name + '"] input[value="' + value + '"]').checked = true;
    }
    function fieldError(input, message) {
        const control =
            input.type === "date"
                ? input
                      .closest(".date-control")
                      ?.querySelector(".date-picker-trigger") || input
                : input;
        control.setAttribute("aria-invalid", "true");
        const note = document.createElement("p");
        note.className = "field-error";
        note.id = input.id + "-error";
        note.textContent = message;
        const description = control.getAttribute("aria-describedby") || "";
        control.setAttribute("aria-describedby", (description + " " + note.id).trim());
        input.closest(".field").append(note);
    }
    function revealField(input) {
        for (let parent = input.parentElement; parent; parent = parent.parentElement) {
            if (parent.tagName === "DETAILS") parent.open = true;
        }
    }
    function clearErrors() {
        form.querySelectorAll(".field-error").forEach((node) => node.remove());
        form.querySelectorAll("[aria-invalid]").forEach((node) => {
            node.removeAttribute("aria-invalid");
            const hint = node.getAttribute("aria-describedby").split(" ").filter(id => !id.endsWith("-error"));
            if (hint.length) node.setAttribute("aria-describedby", hint.join(" "));
            else node.removeAttribute("aria-describedby");
        });
        $("#errorMsg").hidden = true;
        $("#errorMsg").replaceChildren();
    }
    function showError(message, invalid = []) {
        const box = $("#errorMsg");
        box.replaceChildren();
        const title = document.createElement("strong");
        title.textContent = message;
        box.append(title);
        if (invalid.length) {
            const links = document.createElement("ul");
            invalid.forEach(({ input, message }) => {
                const li = document.createElement("li"),
                    a = document.createElement("a");
                a.href = "#" + input.id;
                a.textContent = message;
                a.onclick = (event) => {
                    event.preventDefault();
                    revealField(input);
                    const control =
                        input.type === "date"
                            ? input
                                  .closest(".date-control")
                                  ?.querySelector(".date-picker-trigger") ||
                              input
                            : input;
                    control.focus();
                };
                li.append(a);
                links.append(li);
            });
            box.append(links);
        }
        box.hidden = false;
        box.focus();
    }
    function validate() {
        clearErrors();
        const invalid = [];
        form.querySelectorAll("input").forEach((input) => {
            if (
                input.disabled ||
                input.readOnly ||
                input.type === "radio" ||
                input.type === "checkbox"
            )
                return;
            if (!input.checkValidity()) {
                const messages = {
                    amount: "请按万元填写正整数，比如 100 万元就填 100。",
                    year: "贷款年限请填 1 到 30 之间的整数。",
                    rate: "请填写最初的年利率，范围 0% 到 30%，最多 3 位小数。",
                    firstPaymentDate: "请选择第一次扣款的日期。",
                    repayment: "提前还款金额按万元填，不能小于 0，最多 6 位小数。",
                    newRate: "手动利率请填 0% 到 30%，最多 3 位小数。",
                    prepaymentDate: "请选择提前还款日期。",
                };
                const row = input.closest(".prepayment-card");
                const message = (row ? "第 " + row.querySelector(".plan-number").textContent + " 笔 · " : "") +
                    (messages[input.name] || "请检查这一项。");
                revealField(input);
                invalid.push({ input, message });
                fieldError(input, message);
            }
        });
        if (invalid.length) {
            showError("请检查以下贷款条件", invalid);
            return false;
        }
        // 元误填成万元时让用户选择，不静默换算或限制大额贷款。
        const amount = numeric("amount");
        if (amount >= 10000 && confirmedAmount !== amount) {
            const converted = amount / 10000;
            const canConvert = Number.isInteger(converted);
            showError(canConvert ? "这里的单位是万元。你想填的是哪一个金额？" :
                "贷款金额按整万元填写。请检查数字和单位。");
            const box = $("#errorMsg");
            if (canConvert) {
                const convert = document.createElement("button");
                convert.type = "button";
                convert.id = "convert-amount";
                convert.className = "secondary-button";
                convert.textContent = "改为 " + converted + " 万元";
                convert.onclick = () => {
                    $("#amount").value = converted;
                    $("#amount").dispatchEvent(new Event("input", { bubbles: true }));
                    confirmedAmount = converted;
                    $("#amount").focus();
                };
                box.append(convert);
            }
            const keep = document.createElement("button");
            keep.type = "button";
            keep.className = "secondary-button";
            keep.textContent = "确认按 " + amount + " 万元计算";
            keep.onclick = () => {
                confirmedAmount = amount;
                calculate(true);
            };
            box.append(keep);
            return false;
        }
        return true;
    }
    function paymentRows() {
        return Array.from(list.children, row => ({
            prepaymentDate: row.querySelector("[name=prepaymentDate]").value,
            repayment: row.querySelector("[name=repayment]").valueAsNumber,
            newRate: choice("rateSource", row) === "auto" ? null : row.querySelector("[name=newRate]").valueAsNumber,
            newType: Number(choice("newType", row)),
            repaymentType: Number(choice("repaymentType", row)),
        }));
    }
    function payload() {
        const prepaymentList = $("#prepayment-enabled").checked ? paymentRows() : [];
        return {
            amount: numeric("amount"),
            year: numeric("year"),
            rate: numeric("rate"),
            type: Number($("[name=type]:checked").value),
            firstPaymentDate: $("#firstPaymentDate").value,
            rateAdjustmentDay: Number(choice("rateAdjustmentDay")),
            firstHouse: 1,
            prepayment: prepaymentList.length ? 1 : 0,
            prepaymentList,
            rateMode: choice("rateMode"),
            repricingInterestMode: "SPLIT_30_360",
            repricingMonths: Number(choice("repricingMonths")),
            lprSpreadBp: null,
            loanDate: null,
            repricingAnchorDate: null,
            applyHistoricalRateAdjustments: true,
        };
    }
    async function request(url, data, signal) {
        const response = await fetch(url, {
            method: data === undefined ? "GET" : "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(data),
            signal,
        });
        if (!response.ok) throw new Error("服务暂时无法完成计算，请稍后重试。");
        let body;
        try {
            body = await response.json();
        } catch (error) {
            throw new Error("暂时没有收到结果，请稍后再算一次。");
        }
        if (body.code === 702) throw new Error("提前还款金额超过剩余本金。请检查金额单位，10 万元填 10。");
        if (body.code !== 200)
            throw new Error(
                typeof body.data === "string" && body.code === 602
                    ? body.data
                    : body.message || "请检查贷款条件后重试。",
            );
        return body.data;
    }
    function markChanged() {
        revision++;
        if (planner) planner.invalidate();
        $("#download-btn").disabled = true;
        if (calculationRequest) {
            calculationRequest.abort();
            calculationRequest = null;
            setBusy(false);
        }
        currentResult = null;
        lastSubmission = null;
        if (!$(".results-panel").hidden) {
            $("#result-content").hidden = true;
            $("#recalculate").hidden = false;
            $("#result-status").textContent = "贷款信息有变化，请重新计算";
            $("#result-status").classList.add("stale");
            $(".button-label").textContent = "重新计算";
        }
        clearErrors();
        updateNavigation();
        clearTimeout(previewTimer);
        if (previewRequest) {
            previewRequest.abort();
            previewRequest = null;
        }
        list.querySelectorAll(".prepayment-card").forEach((row) => {
            if (choice("rateSource", row) === "auto") {
                row.querySelector("[name=newRate]").value = "";
                row.querySelector(".rate-hint").textContent = "填写完整后会自动估算。";
            }
        });
        updateLabels();
        previewTimer = setTimeout(previewRates, 350);
    }
    function setBusy(busy) {
        $("#submit-btn").disabled = busy;
        $("#recalculate").disabled = busy;
        $(".button-label").textContent = busy ? "正在计算…" : $("#recalculate").hidden ? "查看月供" : "重新计算";
        $(".results-panel").setAttribute("aria-busy", String(busy));
    }
    function setRateSource(row) {
        const manual = choice("rateSource", row) === "manual";
        const input = row.querySelector("[name=newRate]");
        input.readOnly = !manual;
        input.required = manual;
        row.querySelector(".rate-hint").textContent = manual
            ? "请填写银行当时实际执行的年利率"
            : "根据贷款条件与本地 LPR 历史计算";
    }
    function bindAmount(input) {
        const field = input.closest(".field");
        const choices = field.querySelector(".quick-amounts");
        if (choices) {
            [5, 10, 20, 30].forEach(value => {
                const button = document.createElement("button");
                button.type = "button";
                button.textContent = value + " 万";
                button.value = value;
                button.onclick = () => {
                    input.value = value;
                    input.dispatchEvent(new Event("input", { bubbles: true }));
                };
                choices.append(button);
            });
        }
        function update() {
            const value = input.valueAsNumber;
            const hint = field.querySelector(".amount-hint");
            if (input.id === "amount" && !input.validity.valid) {
                hint.textContent = "请填整万元，至少 1 万元。";
            } else {
                hint.textContent = Number.isFinite(value) && value >= 0
                    ? "合 " + (value * 10000).toLocaleString("zh-CN", { maximumFractionDigits: 2 }) + " 元"
                    : "请按万元填写";
            }
            choices?.querySelectorAll("button").forEach(button =>
                button.setAttribute("aria-pressed", String(Number(button.value) === value)));
        }
        input.addEventListener("input", update);
        update();
    }
    function updateLabels() {
        $("#method-summary").textContent = $("[name=type]:checked").value === "2" ? "等额本金" : "等额本息";
        const months = Number(choice("repricingMonths"));
        const day = choice("rateAdjustmentDay") === "1" ? "1 月 1 日" : "放款对应日";
        $("#rate-summary").textContent = choice("rateMode") === "FIXED" ? "固定利率" :
            "随 LPR · " + (months === 12 ? "每年" + day : day + "起每" + months + "个月");
        const today = window.MortgageDatePicker.today();
        Array.from(list.children).forEach(row => {
            const rate = row.querySelector("[name=newRate]");
            const method = choice("newType", row) === "1" ? "等额本息" : "等额本金";
            const conditions = (rate.value ? rate.value + "%" : rate.readOnly ? "自动" : "手填") + " · " + method;
            row.querySelector(".plan-summary").textContent = conditions;
            const date = row.querySelector("[name=prepaymentDate]").value;
            const amount = row.querySelector("[name=repayment]");
            const strategy = choice("repaymentType", row) === "1" ? "缩短期限" : "月供减少";
            const state = date > today ? "计划还" : date === today ? "今天还" : "已还";
            row.querySelector(".plan-amount").textContent = !amount.validity.valid ? "待填金额" :
                amount.valueAsNumber === 0 ? "仅调整条件" : state + " " + amount.value + " 万元";
            row.querySelector(".plan-state").textContent = date + " · " +
                (amount.valueAsNumber === 0 ? conditions : strategy);
        });
    }
    function addPlan(event) {
        const row = $(
                "#prepayment-template",
            ).content.firstElementChild.cloneNode(true),
            id = ++nextPlan;
        // 每笔记录独立分组，避免修改某一笔时取消另一笔的选择。
        row.querySelectorAll("[data-choice]").forEach(group => {
            for (const radio of group.querySelectorAll("input"))
                radio.name = "plan-" + id + "-" + group.dataset.choice;
        });
        row.querySelectorAll('input:not([type="radio"])').forEach((input) => {
            input.id = "plan-" + id + "-" + input.name;
            const label = row.querySelector('[data-for="' + input.name + '"]');
            if (label) label.htmlFor = input.id;
        });
        checkChoice("newType", event?.newType ?? $("[name=type]:checked").value, row);
        const today = window.MortgageDatePicker.today();
        const first = $("#firstPaymentDate").value;
        row.querySelector("[name=prepaymentDate]").value = event?.prepaymentDate ?? (first > today ? first : today);
        row.open = !event;
        if (event) {
            row.querySelector("[name=repayment]").value = event.repayment;
            checkChoice("repaymentType", event.repaymentType, row);
            checkChoice("rateSource", event.newRate == null ? "auto" : "manual", row);
            row.querySelector("[name=newRate]").value = event.newRate ?? "";
            setRateSource(row);
        }
        bindAmount(row.querySelector("[name=repayment]"));
        row.querySelector(".next-plan").onclick = appendPlan;
        row.querySelector(".close-plan").onclick = () => {
            row.open = false;
            row.querySelector("summary").focus();
        };
        row.querySelector(".remove-plan").onclick = () => {
            row.remove();
            renumber();
            if (!list.children.length) {
                $("#prepayment-enabled").checked = false;
                togglePrepayment();
            }
            markChanged();
            $("#addPrepaymentBtn").focus();
        };
        row.querySelector('[data-choice="rateSource"]').onchange = () => setRateSource(row);
        list.append(row);
        window.MortgageDatePicker.enhance(
            row.querySelector("[name=prepaymentDate]"),
        );
        renumber();
        return row;
    }
    function renumber() {
        $("#record-count").textContent = list.children.length + " 笔";
        Array.from(list.children).forEach(
            (row, i) =>
                (row.querySelector(".plan-number").textContent = String(
                    i + 1,
                ).padStart(2, "0")),
        );
    }
    function togglePrepayment() {
        const hasRecords = list.children.length > 0;
        const enabled = $("#prepayment-enabled").checked;
        $("#prepayment-options").hidden = !hasRecords;
        list.hidden = !enabled;
        $("#addPrepaymentBtn").hidden = hasRecords && !enabled;
        $("#prepay-intro").hidden = hasRecords;
        $("#add-label").textContent = hasRecords ? "＋ 再加一笔" : "＋ 添加";
        list.querySelectorAll("input").forEach(
            (input) => (input.disabled = !enabled),
        );
    }
    function toggleFloating() {
        const fixed = choice("rateMode") === "FIXED";
        $("#floating-fields").hidden = fixed;
        $("#floating-fields")
            .querySelectorAll("input")
            .forEach((input) => (input.disabled = fixed));
    }
    function applyAutomaticRates(values) {
        Array.from(list.children).forEach((row, i) => {
            if (choice("rateSource", row) === "auto" && values[i]) {
                row.querySelector("[name=newRate]").value = Number(
                    values[i].newRate,
                ).toFixed(3);
                row.querySelector(".rate-hint").textContent =
                    "与银行不同时，可切换为手动填写。";
            }
        });
        updateLabels();
    }
    async function previewRates() {
        const hasAutomaticRate =
            $("#prepayment-enabled").checked &&
            Array.from(list.children).some(row => choice("rateSource", row) === "auto");
        if (!hasAutomaticRate) return;
        if (
            Array.from(form.querySelectorAll("input")).some(
                (input) =>
                    !input.disabled && !input.readOnly && !input.validity.valid,
            )
        )
            return;
        const data = payload();
        if (
            !data.amount ||
            !data.year ||
            !data.firstPaymentDate ||
            data.prepaymentList.some((p) => !p.prepaymentDate)
        )
            return;
        const seq = revision,
            controller = new AbortController();
        previewRequest = controller;
        try {
            const preview = await request(
                "/calculator/ratePreview",
                data,
                controller.signal,
            );
            if (seq !== revision || previewRequest !== controller) return;
            applyAutomaticRates(preview.prepaymentRates || []);
        } catch (error) {
            if (
                error.name !== "AbortError" &&
                seq === revision &&
                previewRequest === controller
            )
                list.querySelectorAll(".rate-hint").forEach((node) => {
                    const row = node.closest(".prepayment-card");
                    if (choice("rateSource", row) === "auto")
                        node.textContent = row.querySelector("[name=newRate]").value
                            ? "更新失败 · 显示上次利率；计算时重试，也可手动填写。"
                            : "暂时查不到利率，计算时会重试，也可以手填。";
                });
        } finally {
            if (previewRequest === controller) previewRequest = null;
        }
    }
    function applyResult(data, submitted) {
        currentResult = data;
        const first = data.monthLoanList[0],
            last = data.monthLoanList[data.monthLoanList.length - 1],
            currentDate = window.MortgageDatePicker.today(),
            currentMonth = currentDate.slice(0, 7),
            current = data.monthLoanList.find(
                (row) => row.dateFormat.slice(0, 7) === currentMonth
                    && !(row.dateFormat === data.payoffDate && Number(row.principal) === 0),
            );
        const payoffDate = data.payoffDate || (data.appliedPrepayments || [])
            .filter(
                (event) =>
                    Number(event.effectiveMonth) ===
                    data.monthLoanList.length + 1,
            )
            .reduce(
                (date, event) =>
                    event.prepaymentDate > date ? event.prepaymentDate : date,
                last.dateFormat,
            ),
            paidOff = payoffDate <= currentDate,
            remainingMonths =
                (Number(payoffDate.slice(0, 4)) - Number(currentDate.slice(0, 4))) * 12 +
                Number(payoffDate.slice(5, 7)) - Number(currentDate.slice(5, 7));
        const notStarted = !paidOff && first.dateFormat > currentDate;
        $("#payment-caption").textContent = notStarted ? "预计首期月供" : "当前月供";
        $("#monthly-payment").textContent = money(notStarted ? first.repayment :
            !paidOff && current ? current.repayment : 0);
        $("#payoff-date").textContent =
            payoffDate.slice(0, 7).replace("-", " 年 ") + " 月";
        $("#payoff-remaining").textContent = paidOff
            ? "（已还清）"
            : "（还剩" + Math.floor(remainingMonths / 12) + "年" + remainingMonths % 12 + "个月）";
        $("#duration-summary").textContent =
            "共 " +
            data.monthLoanList.length +
            " 期 · " +
            (submitted.type === 1 ? "等额本息" : "等额本金");
        $("#loan-summary").textContent =
            submitted.amount +
            " 万元 / " +
            submitted.year +
            " 年 / 初始年利率 " +
            submitted.rate +
            "%";
        if (paidOff) {
            $("#loan-summary").textContent = "已还清 · 最后还款 " + payoffDate;
        } else if (notStarted || !current) {
            $("#loan-summary").textContent =
                first.dateFormat > currentDate
                    ? "尚未开始还款 · 首次还款 " + first.dateFormat
                    : "本月无月供 · 计划于 " + payoffDate + " 结清";
        }
        $("#total-payment").textContent =
            (Number(data.totalRepayment) / 10000).toFixed(2) + " 万";
        $("#total-interest").textContent =
            (Number(data.totalInterest) / 10000).toFixed(2) + " 万";
        const paidRows = data.monthLoanList.filter(
                (row) => row.dateFormat <= currentDate,
            ),
            // 按分汇总；期后预还在API中挂前一还款期，必须单独按实际日期计入。
            paidPayment =
                paidRows.reduce(
                    (total, row) => total + Math.round(Number(row.repayment) * 100),
                    0,
                ) +
                (data.appliedPrepayments || [])
                    .filter((event) => event.prepaymentDate <= currentDate)
                    .reduce(
                        (total, event) => total + Math.round(Number(event.repayment) * 100),
                        0,
                    ),
            paidInterest = paidRows.reduce(
                (total, row) => total + Math.round(Number(row.interest) * 100),
                0,
            ),
            paidPrincipal = paidPayment - paidInterest,
            remainingPrincipal = Math.round(Number(data.loanAmount) * 100) - paidPrincipal;
        $("#paid-payment").textContent = (paidPayment / 1000000).toFixed(2) + " 万";
        $("#paid-interest").textContent = (paidInterest / 1000000).toFixed(2) + " 万";
        $("#paid-principal").textContent = (paidPrincipal / 1000000).toFixed(2) + " 万";
        $("#remaining-principal").textContent = money(remainingPrincipal / 100) + " 元";
        $("#balance-amount").textContent = remainingPrincipal >= 1000000 ?
            "约 " + (remainingPrincipal / 1000000).toFixed(2) + " 万元" : money(remainingPrincipal / 100) + " 元";
        const prepayments = (data.appliedPrepayments || []).filter(event => event.repayment > 0);
        $("#paid-note").textContent = "截至 " + currentDate +
            (prepayments.some(event => event.prepaymentDate <= currentDate) ? " · 含提前还款" : "");
        $("#savings-card").hidden = !prepayments.length;
        const baselineInterest = Number(data.originalTotalInterest),
            saved = Math.round((baselineInterest - Number(data.totalInterest)) * 100) / 100,
            savingsRatio = baselineInterest > 0
                ? (Math.abs(saved) / baselineInterest * 100).toFixed(1) + "%"
                : "";
        $("#savings-card").dataset.state = saved > 0 ? "positive" : saved < 0 ? "negative" : "neutral";
        $("#savings-title").textContent = saved < 0 ? "所有提前还款预计多付利息" : "所有提前还款预计共省利息";
        $("#saved-interest").textContent = money(Math.abs(saved));
        $("#savings-change").textContent = saved > 0
            ? "利息减少 " + savingsRatio
            : saved < 0
              ? "利息增加 " + savingsRatio
              : "暂未减少利息";
        $("#baseline-interest").textContent = (baselineInterest / 10000).toFixed(2) + " 万";
        $("#planned-interest").textContent = (Number(data.totalInterest) / 10000).toFixed(2) + " 万";
        $("#savings-note").textContent = saved === 0
            ? "当前方案与未提前还款方案的预计利息相同"
            : "按相同利率与还款方式比较全期利息";
        $("#interest-ratio").textContent =
            "利息占总还款 " +
            (data.totalRepayment > 0
                ? (data.totalInterest / data.totalRepayment) * 100
                : 0
            ).toFixed(1) +
            "%";
        $("#schedule-count").textContent = "共 " + data.monthLoanList.length + " 期 · 单位：元";
        $("#result-status").textContent = "按计划估算 · " + currentDate;
        $("#recalculate").hidden = true;
        $(".results-panel").hidden = false;
        $("#result-content").hidden = false;
        $("#result-status").classList.remove("stale");
        $("#download-btn").disabled = false;
        MortgageCharts.render(data, currentTrend);
        applyAutomaticRates(data.appliedPrepayments || []);
        if (planner) planner.setLoan(submitted, data);
        lastSubmission = submitted;
    }
    async function calculate(scrollToResult = false, adopted = null) {
        if (calculationRequest || !validate()) return;
        clearTimeout(previewTimer);
        if (previewRequest) {
            previewRequest.abort();
            previewRequest = null;
        }
        const controller = new AbortController(),
            seq = revision,
            submitted = payload();
        calculationRequest = controller;
        setBusy(true);
        try {
            const data = await request(
                "/calculator/prepaymentCalculator",
                submitted,
                controller.signal,
            );
            if (seq !== revision || calculationRequest !== controller) return;
            if (!data.monthLoanList?.length)
                throw new Error("未生成还款计划，请检查贷款条件。");
            applyResult(data, submitted);
            for (const row of list.children) row.open = false;
            if (adopted) {
                $("#adopted-result").textContent = "已采用“" + adopted.name + "”试算，" +
                    (adopted.nextPaymentDate ? adopted.nextPaymentDate + " 月供 " + money(adopted.nextMonthlyPayment) + " 元" : "预计 " + adopted.payoffDate + " 还清");
            }
            $("#adopted-result").hidden = !adopted;
            if ($("#remember-loan").checked) remember(submitted);
            updateNavigation();
            if (scrollToResult) {
                const overview = $(".overview-card").getBoundingClientRect();
                if (mobile.matches || adopted || overview.top < 0 || overview.bottom > window.innerHeight) {
                    const title = $("#results-title");
                    title.focus({ preventScroll: true });
                    title.scrollIntoView({ block: "start" });
                }
            }
        } catch (error) {
            if (
                error.name !== "AbortError" &&
                seq === revision &&
                calculationRequest === controller
            ) {
                showError(error instanceof TypeError ? "暂时无法计算，请稍后重试。" : error.message);
                $("#result-status").textContent = currentResult ? "计算失败 · 上次结果" : "请检查填写的信息";
            }
        } finally {
            if (calculationRequest === controller) {
                calculationRequest = null;
                setBusy(false);
            }
        }
    }
    function selectTrend(button) {
        currentTrend = button.dataset.trend;
        document.querySelectorAll("[data-trend]").forEach((item) => {
            item.setAttribute("aria-selected", String(item === button));
            item.tabIndex = item === button ? 0 : -1;
        });
        $("#trend-chart").setAttribute("aria-labelledby", button.id);
        MortgageCharts.trend(currentTrend);
    }
    form.addEventListener("submit", (event) => {
        event.preventDefault();
        calculate(true);
    });
    form.addEventListener("input", (event) => {
        if (event.target.id === "rate") initialRateEdited = true;
        if (event.target.id === "amount") confirmedAmount = null;
        if (
            event.target.type !== "checkbox" &&
            event.target.type !== "radio"
        )
            markChanged();
    });
    form.addEventListener("change", (event) => {
        if (event.target.id === "remember-loan") return;
        if (event.target.id === "prepayment-enabled") togglePrepayment();
        if (event.target.name === "rateMode") toggleFloating();
        if (
            event.target.type === "checkbox" ||
            event.target.type === "radio"
        )
            markChanged();
    });
    function appendPlan() {
        for (const previous of list.children) previous.open = false;
        const row = addPlan();
        $("#prepayment-enabled").checked = true;
        togglePrepayment();
        markChanged();
        row.querySelector(".date-picker-trigger").focus({ preventScroll: true });
        row.scrollIntoView({ block: "nearest" });
    }
    $("#addPrepaymentBtn").onclick = appendPlan;
    document.querySelectorAll("[data-trend]").forEach((button) => {
        button.onclick = () => selectTrend(button);
        button.onkeydown = (event) => {
            if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key))
                return;
            event.preventDefault();
            const tabs = Array.from(document.querySelectorAll("[data-trend]")),
                index = tabs.indexOf(button),
                next =
                    event.key === "Home"
                        ? 0
                        : event.key === "End"
                          ? tabs.length - 1
                          : (index +
                                (event.key === "ArrowRight" ? 1 : -1) +
                                tabs.length) %
                            tabs.length;
            tabs[next].focus();
            selectTrend(tabs[next]);
        };
    });
    $(".monthly-breakdown").addEventListener("toggle", (event) => {
        if (event.target.open) MortgageCharts.breakdown();
    });
    const mobile = window.matchMedia("(max-width: 767px)");
    $("#download-btn").onclick = () => MortgageCharts.exportCsv();
    function setTableMode(showText) {
        $("#accessible-table").hidden = !showText;
        $("#schedule-table").hidden = showText;
        $("#table-mode").textContent = showText
            ? "切换为交互表格"
            : mobile.matches ? "切换为逐期明细" : "切换为文本表格";
        $("#table-mode").setAttribute("aria-pressed", String(showText));
        if (currentResult) MortgageCharts.setView(MortgageCharts.getViewInfo().view);
    }
    $("#table-mode").onclick = () =>
        setTableMode($("#accessible-table").hidden);
    function selectSchedule(view) {
        MortgageCharts.setView(view);
        document.querySelectorAll("[data-schedule-view]").forEach((button) =>
            button.setAttribute("aria-pressed", String(button.dataset.scheduleView === view)));
    }
    document.querySelectorAll("[data-schedule-view]").forEach((button) => {
        button.onclick = () => selectSchedule(button.dataset.scheduleView);
    });
    $("#jump-current").onclick = () => {
        MortgageCharts.jumpToCurrent();
    };
    document.querySelectorAll("[data-trend-range]").forEach((button) => {
        button.onclick = () => {
            MortgageCharts.setRange(button.dataset.trendRange);
            document.querySelectorAll("[data-trend-range]").forEach((item) =>
                item.setAttribute("aria-pressed", String(item === button)));
        };
    });
    setTableMode(false);
    mobile.addEventListener?.("change", () =>
        setTableMode($("#table-mode").getAttribute("aria-pressed") === "true"));
    toggleFloating();

    function restorePayments(value) {
        list.replaceChildren();
        (value.excludedPrepayments || value.prepaymentList).forEach(addPlan);
        $("#prepayment-enabled").checked = value.prepaymentList.length > 0;
        togglePrepayment();
    }
    function adoptPlanning(value, scenario) {
        if (list.children.length && !$("#prepayment-enabled").checked &&
            !window.confirm("采用新方案会替换未计入计算的 " + list.children.length + " 笔记录。继续吗？")) return;
        restorePayments(value);
        markChanged();
        calculate(true, scenario);
    }
    function remember(value) {
        const status = $("#memory-status");
        try {
            if (!value) {
                window.LoanMemory.clear(window.localStorage);
                status.textContent = "已清除这台设备保存的信息。";
                return;
            }
            // 取消计入仅影响计算，单独保留已填完整的记录。
            if (list.children.length && !$("#prepayment-enabled").checked)
                value = { ...value, excludedPrepayments: paymentRows() };
            const saved = window.LoanMemory.save(window.localStorage, value);
            const skipped = list.children.length - (saved.excludedPrepayments || saved.prepaymentList).length;
            status.textContent = skipped ? "贷款信息已保存，" + skipped + " 笔未填完整的记录未保存。" : "已保存在此设备。取消勾选即可清除。";
        } catch (error) {
            $("#remember-loan").checked = !value;
            status.textContent = value ? "浏览器未能保存，下次需要重新填写。" :
                "未能清除。请在浏览器中清除此网站的数据。";
        }
    }
    $("#remember-loan").onchange = event => {
        if (event.target.checked && !lastSubmission)
            $("#memory-status").textContent = "计算成功后保存在此设备。";
        else remember(event.target.checked ? lastSubmission : null);
    };
    $("#clear-loan").onclick = () => {
        if (!window.confirm("清除本机保存的贷款信息和本页所有填写内容，恢复初始示例？")) return;
        try {
            window.LoanMemory.clear(window.localStorage);
        } catch (error) {
            if ($("#remember-loan").checked) {
                $("#memory-status").textContent = "未能清除，请在浏览器中清除此网站的数据。";
                return;
            }
        }
        form.reset();
        window.location.reload();
    };

    function updateNavigation() {
        $(".mobile-actions").hidden = !mobile.matches || !currentResult ||
            form.getBoundingClientRect().bottom >= window.innerHeight * 0.55;
    }
    if (window.MortgagePlanning) planner = window.MortgagePlanning.createPlanner({
        document,
        request,
        today: () => window.MortgageDatePicker.today(),
        updateDate: (input) => window.MortgageDatePicker.updateTrigger(input),
        adopt: adoptPlanning,
    });
    async function initializeDefaults() {
        window.addEventListener("scroll", updateNavigation, { passive: true });
        window.addEventListener("resize", updateNavigation);
        $("#planning").addEventListener("toggle", () => {
            if (mobile.matches && $("#planning").open)
                $("#planning").scrollIntoView({ block: "nearest" });
        });
        $(".mobile-actions a[href='#planning-title']").onclick = (event) => {
            event.preventDefault();
            $("#planning").open = true;
            $("#planning-title").focus({ preventScroll: true });
            $("#planning").scrollIntoView({ block: "start" });
        };
        bindAmount($("#planning-amount"));
        let saved;
        try {
            saved = window.LoanMemory.load(window.localStorage);
        } catch (error) {
            $("#memory-status").textContent = "当前浏览器未开启本机存储。";
        }
        if (saved) {
            for (const key of ["amount", "year", "rate", "firstPaymentDate"])
                $("#" + key).value = saved[key];
            for (const key of ["rateMode", "rateAdjustmentDay", "repricingMonths"])
                checkChoice(key, saved[key]);
            $('[name=type][value="' + saved.type + '"]').checked = true;
            confirmedAmount = saved.amount;
            toggleFloating();
            restorePayments(saved);
            $("#remember-loan").checked = true;
            window.MortgageDatePicker.updateTrigger($("#firstPaymentDate"));
            bindAmount($("#amount"));
            updateLabels();
            calculate();
            return;
        }
        bindAmount($("#amount"));
        updateLabels();
        $("#firstPaymentDate").value = window.MortgageDatePicker.today();
        window.MortgageDatePicker.updateTrigger($("#firstPaymentDate"));
        try {
            const defaults = await request("/calculator/defaults");
            // 未保存贷款时只填入默认值，不覆盖用户在等待期间手填的利率。
            if (!initialRateEdited) $("#rate").value = defaults.annualRate;
            $("#rate").removeAttribute("placeholder");
            if (revision !== 0) previewRates();
        } catch (error) {
            $("#rate").placeholder = "请填写执行利率";
            if (!initialRateEdited)
                showError("未能读取默认利率，请填写初始年利率后计算。");
        }
    }
    initializeDefaults();
})();
