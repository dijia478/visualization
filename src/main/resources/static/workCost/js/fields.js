// 深度选项按主题折叠。0 是未补充信息时的默认值。
const WorkFields = (() => {
    "use strict";

    const fields = document.getElementById("deep-fields");
    const numbers = [
        ["income", "bonus", "年终奖", "个月", 24],
        ["income", "allowance", "每月补贴", "元"],
        ["income", "fare", "每月通勤费", "元"],
        ["income", "expense", "其他工作开销", "元"],
        ["schedule", "after", "每日隐形加班", "分钟", 1440],
        ["schedule", "leave", "每年实休年假", "天", 60],
    ];
    const choices = {
        schedule: [
            ["remote", "居家办公占比", "全部到岗", "20%", "40%", "60%", "80%", "全部居家"],
            ["flex", "上下班时间", "严格打卡", "固定上下班", "自由安排"],
            ["lunch", "午休自由度", "经常被打断", "一般", "自由休息"],
            ["trip", "出差频率", "经常出差", "偶尔出差", "几乎没有"],
        ],
        feeling: [
            ["pressure", "工作压力", "喘不过气", "还行", "轻松应对"],
            ["leader", "直属领导", "反复折腾", "一般", "信任支持"],
            ["autonomy", "工作自主权", "处处审批", "一般", "自己做主"],
            ["culture", "加班氛围", "不敢先走", "一般", "鼓励准点走"],
            ["contactFrequency", "下班后消息", "随时待命", "偶尔联系", "基本免打扰"],
            ["interest", "工作兴趣", "提不起劲", "一般", "乐在其中"],
            ["outing", "周末团建", "经常占用", "偶尔参加", "从不占用"],
        ],
        growth: [
            ["learning", "技能提升", "重复劳动", "一般", "持续进步"],
            ["promotion", "晋升机会", "希望渺茫", "一般", "路径清晰"],
            ["raise", "涨薪机会", "很少涨薪", "一般", "稳定涨薪"],
            ["industry", "行业前景", "走下坡路", "平稳", "快速发展"],
            ["resume", "简历加分", "帮助不大", "一般", "很有分量"],
            ["stability", "岗位稳定性", "经常变动", "一般", "很稳定"],
        ],
    };

    function addLabel(group, title) {
        const label = document.createElement("label");
        label.textContent = title;
        document.getElementById(group + "-fields").append(label);
        return label;
    }

    for (const [group, id, title, unit] of numbers) {
        const label = addLabel(group, title);
        label.innerHTML += '<span class="box"><input inputmode="decimal" placeholder="0" id="' + id +
            '" aria-describedby="' + id + '-error"><span>' + unit +
            '</span></span><span class="error" id="' + id + '-error"></span>';
    }
    for (const [group, items] of Object.entries(choices)) {
        for (const [id, title, ...options] of items) {
            const select = document.createElement("select");
            select.id = id;
            options.forEach((text, i) => {
                const value = id === "remote" ? i * 20 : i - 1;
                select.add(new Option(text, value, value === 0, value === 0));
            });
            addLabel(group, title).append(select);
        }
    }

    function read(deep, readNumber) {
        fields.hidden = fields.disabled = !deep;
        const data = {deep, perks: deep ? fields.querySelectorAll(":checked[type=checkbox]").length : 0};
        for (const select of fields.querySelectorAll("select")) {
            data[select.id] = deep ? Number(select.value) : Number(select.querySelector("[selected]").value);
        }
        for (const [, id, , , max] of numbers) {
            const input = document.getElementById(id);
            const value = deep && input.value.trim() ? readNumber(input) : 0;
            const invalid = !Number.isSafeInteger(Math.round(value * 100)) || value > max;
            document.getElementById(id + "-error").textContent = !invalid ? "" : max
                ? "填 0 到 " + max + "，最多两位小数" : "请输入非负金额，最多两位小数";
            input.setAttribute("aria-invalid", invalid);
            data[id] = invalid ? NaN : value;
        }
        return data;
    }
    return {read};
})();
