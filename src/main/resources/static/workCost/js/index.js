(function () {
    "use strict";

    const byId = id => document.getElementById(id);
    const form = byId("calculator");
    const pay = byId("pay");
    const schedule = byId("num11");
    const deep = () => form.depth.value === "deep";
    for (const [min, title] of WorkHealth.levels) {
        const term = document.createElement("dt");
        term.textContent = min + " 分起";
        const name = document.createElement("dd");
        name.textContent = title;
        byId("levels").append(term, name);
    }

    // 只有手动编辑薪资才改变折算基准，不能从显示用的两位小数反推原始金额。
    let enteredUnit;
    let enteredAmount;
    const wages = {};
    function readWage() {
        enteredUnit = form.unit.value;
        enteredAmount = readNumber(pay);
        convertWage(false);
    }

    function convertWage(updateDisplay = true) {
        const days = WorkHealth.workdays[schedule.value];
        const cents = Math.round(enteredAmount * 100);
        if (enteredUnit === "monthly") {
            wages.monthly = enteredAmount;
            wages.daily = Math.round(cents / days) / 100;
        } else {
            wages.daily = enteredAmount;
            wages.monthly = cents * days / 100;
        }
        const amount = wages[form.unit.value];
        if (updateDisplay && Number.isFinite(amount)) pay.value = amount;
    }

    function readNumber(input) {
        const value = input.value.trim();
        return /^(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/.test(value) ? Number(value) : NaN;
    }

    function setError(input, message) {
        input.closest(".time-row, .pay-row").querySelector(".error").textContent = message;
        input.setAttribute("aria-invalid", Boolean(message));
    }

    // 滑块按 15 分钟调整，精确输入以右侧数字为准。
    function readHours(name, max, limitMessage, optional = false) {
        const input = byId(name + "-hours");
        const slider = input.closest(".time-row").querySelector("[type=range]");
        const hours = optional && !input.value.trim() ? 0 : readNumber(input);
        let message = "";
        if (!(hours >= 0 && hours <= 24)) message = "填 0 到 24 小时，最多两位小数";
        else if (hours > max) message = limitMessage;
        else if (name === "work" && hours === 0) message = "工作时长要大于 0";
        setError(input, message);
        if (name === "commute") slider.max = Math.min(24, Math.max(6, Math.ceil(hours || 0)));
        if (name === "rest") slider.max = Math.max(0.25, Math.floor((max || 24) * 4) / 4);
        slider.value = hours || 0;
        const progress = (slider.value - slider.min) / (slider.max - slider.min);
        slider.style.setProperty("--fill", progress * 100 + "%");
        return message ? NaN : hours;
    }

    function readInputs() {
        const monthly = form.unit.value === "monthly";
        const validPay = Number.isSafeInteger(Math.round(wages.monthly * 100));
        pay.setAttribute("aria-label", monthly ? "月薪（元）" : "日薪（元）");
        setError(pay, validPay ? "" : "请输入非负金额，最多两位小数");
        byId("conversion").textContent = !validPay ? "" : monthly
            ? "日薪 ¥" + wages.daily.toFixed(2)
            : "月薪 ¥" + wages.monthly.toFixed(2);

        byId("deep-shortcut").hidden = !deep();
        const data = WorkFields.read(deep(), readNumber);
        const work = readHours("work", 24);
        const home = data.remote === 100;
        byId("commute-hint").textContent = home ? "原往返（选填）" : "到岗日往返";
        const limit = Number((24 - work).toFixed(2));
        const commute = readHours("commute", limit, home ? "原通勤和在岗合计不能超过 24 小时，也可以留空"
            : "工作和通勤合计不能超过 24 小时", home);
        const rest = readHours("rest", work, "摸鱼不能超过工作时长");
        if (work + (home ? 0 : commute) + data.after / 60 > 24 + 1e-9) {
            byId("after-error").textContent = "在岗、通勤和额外加班合计不能超过 24 小时";
            byId("after").setAttribute("aria-invalid", "true");
        }
        if (form.querySelector('[aria-invalid="true"]')) return null;
        for (const select of form.querySelectorAll(".conditions select")) {
            data[select.id] = Number(select.value);
        }
        return {...data, monthly: wages.monthly, num2: work, num3: commute, num4: rest};
    }

    // 轴顶从正上方开始，顺时针排列。图上标出每个分值，触屏无需悬停。
    const center = [160, 113];
    function point(i, value) {
        const angle = i * Math.PI * 2 / 5;
        return [center[0] + Math.sin(angle) * value * .8, center[1] - Math.cos(angle) * value * .8];
    }
    const grid = byId("radar-grid");
    const rings = [20, 40, 60, 80, 100].map(scale =>
        '<polygon points="' + WorkHealth.axes.map((_, i) => point(i, scale)).join(" ") + '"/>');
    const lines = WorkHealth.axes.map((_, i) => '<path d="M' + center + 'L' + point(i, 100) + '"/>');
    grid.innerHTML = rings.join("") + lines.join("");

    function money(value) {
        return value.startsWith("-") ? "-¥" + value.slice(1) : "¥" + value;
    }

    function renderCheckup(data, result) {
        const {scores, energy} = result;
        const labels = [[160, 20], [282, 77], [249, 186], [71, 186], [38, 77]];
        const points = scores.map((score, i) => point(i, score));
        byId("radar-area").setAttribute("points", points.join(" "));
        byId("radar-points").innerHTML = WorkHealth.axes.map((name, i) => {
            const [x, y] = labels[i];
            const [cx, cy] = points[i];
            return '<circle cx="' + cx + '" cy="' + cy + '" r="3.5"/><text x="' + x + '" y="' + y + '">' +
                name + '<tspan ' + (i ? 'x="' + x + '" dy="19"' : 'dx="5"') + '>' + scores[i] + '</tspan></text>';
        }).join("");
        byId("radar").setAttribute("aria-label", "五维雷达图，" +
            WorkHealth.axes.map((name, i) => name + scores[i] + "分").join("，"));
        byId("report-mode").textContent = data.deep ? "深度测算" : "快速测算";
        byId("deepen").hidden = data.deep;
        byId("energy").parentElement.hidden = !data.deep;
        const neutral = !data.pressure && !data.leader && !data.contactFrequency && !data.interest && !data.culture;
        byId("battery-title").textContent = neutral ? "精神电量（默认）" : "精神电量";
        byId("energy").textContent = energy + "%";
        byId("charge").style.width = energy + "%";
        byId("energy").parentElement.style.color = energy <= 30 ? "var(--danger)" : "var(--mint)";
        byId("hourly").textContent = money(result.hourly);
        byId("total").textContent = result.total + " 小时";
        byId("annual-commute").textContent = result.annualCommute + " 小时";
        byId("insight").textContent = result.insight;
        byId("breakdown").textContent = "月均净收入 " + money(String(Number(result.net))) +
            " · 月均投入 " + result.monthHours + " 小时";
    }

    const stage = byId("stage");
    const revealed = byId("revealed");
    const rank = byId("rank");
    const consent = byId("consent");
    let report;
    let current;
    let revealTimer;
    let submission;

    function updateSummary() {
        byId("mode").textContent = report ? "已揭晓" : "待揭晓";
        byId("report-name").textContent = report ? report.name : "你是哪种打工人？";
        byId("report-hint").textContent = report ? "性价比 " + report.result + " 分 · " + report.grade
            : "生成专属画像、真实时薪和五维雷达图";
        byId("mobile-title").textContent = report ? report.name : "工作性价比";
        for (const button of document.querySelectorAll(".reveal-label")) {
            button.textContent = report ? "查看报告" : "开始测算";
        }
        for (const sprite of document.querySelectorAll(".sprite")) {
            sprite.style.backgroundImage = report ? 'url("' + report.image + '")' : "";
            sprite.style.backgroundPosition = report ? report.position : "";
        }
    }

    function clearReport() {
        report = null;
        current = null;
        revealed.hidden = byId("checkup").hidden = byId("actions").hidden = true;
        rank.disabled = true;
        byId("result").textContent = "";
        byId("rank-status").textContent = "";
        byId("poster-status").textContent = "";
        updateSummary();
    }

    form.addEventListener("input", event => {
        if (event.target.type === "range") {
            event.target.closest(".time-row").querySelector(".box input").value = event.target.value;
        }
        if (event.target === pay) readWage();
        if (event.target === schedule || event.target.name === "unit") convertWage();
        if (report && event.target.name !== "unit") clearReport();
        readInputs();
    });

    function showDetails() {
        form.querySelector("summary").focus({preventScroll: true});
        byId("deep-fields").scrollIntoView({block: "start"});
    }
    byId("deep-shortcut").querySelector("button").addEventListener("click", showDetails);
    byId("deepen").addEventListener("click", () => {
        closeReport();
        form.querySelector('[value="deep"]').click();
        showDetails();
    });

    function reset() {
        form.reset();
        for (const group of form.querySelectorAll("details")) group.open = group === form.querySelector("details");
        readWage();
        readInputs();
        clearReport();
    }
    byId("reset-button").addEventListener("click", reset);

    function reveal(data, result) {
        report = result;
        current = {reportScore: report.result};
        stage.dataset.mood = report.mood;
        stage.style.setProperty("--shine", report.color);
        byId("reveal-title").textContent = report.headline;
        byId("portrait-title").textContent = report.name;
        byId("comment").textContent = report.comment;
        byId("traits").replaceChildren(...report.traits.map(text => {
            const tag = document.createElement("span");
            tag.textContent = text;
            return tag;
        }));
        byId("result").textContent = report.result;
        byId("resultDesc").textContent = report.grade;
        renderCheckup(data, report);
        revealed.hidden = byId("checkup").hidden = byId("actions").hidden = false;
        updateSummary();
        renderRank();
        stage.querySelector(".prize").scrollTop = 0;
        WorkPortrait.celebrate(byId("effects"), report.mood);
    }

    form.addEventListener("submit", event => {
        event.preventDefault();
        if (stage.open) return;
        const data = readInputs();
        if (!data) {
            const invalid = form.querySelector('[aria-invalid="true"]');
            const group = invalid.closest("details");
            if (group) group.open = true;
            invalid.focus();
            invalid.scrollIntoView({block: "center"});
            return;
        }
        if (!report) {
            stage.dataset.mood = "calculating";
            stage.style.removeProperty("--shine");
            byId("reveal-title").textContent = "正在生成报告…";
        }
        stage.showModal();
        stage.querySelector(".prize").scrollTop = 0;
        if (report) return;
        const result = WorkHealth.calculate(data);
        if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
            reveal(data, result);
        } else {
            // 在扫描动画期间加载本次画像用到的图集。
            new Image().src = result.image;
            revealTimer = setTimeout(() => reveal(data, result), 900);
        }
    });
    function stopEffects() {
        clearTimeout(revealTimer);
        byId("effects").replaceChildren();
    }
    stage.addEventListener("cancel", stopEffects);
    function closeReport() {
        stopEffects();
        stage.close();
    }
    stage.querySelector(".close").addEventListener("click", closeReport);

    byId("poster").addEventListener("click", async () => {
        const portrait = report;
        try {
            const png = await WorkPortrait.poster(portrait);
            if (report !== portrait || !stage.open) return;
            if (matchMedia("(max-width: 760px)").matches || /MicroMessenger/i.test(navigator.userAgent)) {
                const preview = byId("preview");
                preview.querySelector("img").src = png;
                if (!preview.open) preview.showModal();
            } else {
                const link = document.createElement("a");
                link.download = "打工人画像-" + portrait.name + ".png";
                link.href = png;
                link.click();
            }
        } catch {
            if (report === portrait) byId("poster-status").textContent = "图片生成失败，请截图保存。";
        }
    });

    for (const id of ["rules", "contact"]) {
        byId(id + "-button").addEventListener("click", () => byId(id).showModal());
    }

    function renderRank() {
        if (!current) return;
        const same = submission && submission.body === JSON.stringify(current);
        const pending = submission && submission.pending;
        let reason = "";
        if (location.protocol === "file:") reason = "请通过本地服务打开页面参与排名";
        rank.disabled = Boolean(reason || pending || (same && !submission.canRetry));
        rank.querySelector("span").textContent = pending ? "正在提交…" : same ? submission.label : "参与全网排名";
        const status = byId("rank-status");
        status.textContent = same ? submission.message : reason;
        if (stage.open && status.textContent) status.scrollIntoView({block: "nearest"});
    }

    WorkRanking.onChange(() => {
        if (!submission || submission.pending) return;
        submission = null;
        renderRank();
    });

    rank.addEventListener("click", () => consent.showModal());
    byId("agree").addEventListener("click", async () => {
        if (!consent.open || rank.disabled) return;
        consent.close();
        const body = JSON.stringify(current);
        submission = {body, pending: true, message: ""};
        renderRank();
        try {
            const receipt = await WorkRanking.submit(body);
            if (receipt.code === 428) {
                submission.canRetry = true;
                submission.label = "重新提交";
                submission.message = "未上榜，请允许浏览器保存 Cookie 后重试。";
                return;
            }
            if (receipt.code === 602) {
                submission.label = "请修改输入";
                submission.message = "未参与排名：" + receipt.data;
                return;
            }
            if (receipt.code !== 200 || !receipt.data) throw new Error();
            const {rank, total, percent} = receipt.data;
            submission.label = "已参与排名";
            submission.message = total === 1 ? "你是第一位上榜的打工人！"
                : "全网第 " + rank + " 名 / 共 " + total + " 人 · 超过 " + percent + " 的打工人";
        } catch {
            submission.canRetry = true;
            submission.label = "重新提交";
            submission.message = "排名结果未确认，请在当前浏览器重试。";
        } finally {
            submission.pending = false;
            renderRank();
        }
    });

    const mobileBar = document.querySelector(".mobile-bar");
    new IntersectionObserver(([entry]) => {
        mobileBar.hidden = entry.intersectionRatio >= 0.9;
    }, {threshold: 0.9}).observe(document.querySelector("#reveal .primary"));
    byId("preview").addEventListener("close", () => byId("preview").querySelector("img").removeAttribute("src"));
    reset();
})();
