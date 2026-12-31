// 快速与深度共用一套百分制。快速模式只使用基础字段，未评估的感受和成长取中性值。
const WorkHealth = (() => {
    "use strict";

    const levels = [
        [0, "很惨"], [46, "一般"], [56, "不错"], [62, "很爽"],
        [68, "爽到爆"], [75, "神仙工作"], [85, "天花板"],
    ];
    const axes = ["收入回报", "时间自由", "精神状态", "工作舒适", "成长潜力"];
    const weights = [35, 25, 20, 10, 10];
    const workdays = {1.3: 16, 1.2: 18, 1.1: 20, 1: 22, 0.8: 24, 0.7: 26, 0.6: 28, 0.5: 30};
    const round = value => Math.round(value + 1e-9);
    const points = value => Math.min(100, Math.max(0, round(value)));
    const hours = value => Number(new Big(value).toFixed(2));

    function calculate(data) {
        const {monthly, num2: work, num3: commute, num4: rest, num6: environment, num8: team,
            num10: start, num11: schedule, bonus, allowance, fare, expense, after, leave, remote, flex,
            pressure, leader, culture, contactFrequency, interest, lunch, autonomy, trip, outing, perks,
            learning, promotion, raise, industry, resume, stability} = data;
        const days = new Big(workdays[schedule] * 12).minus(leave);
        // 用全年收入和全年分钟直接相除，避免循环小数在半分边界上向下偏移。
        const dailyCommute = new Big(commute).times(100 - remote).div(100);
        const workMinutes = new Big(work).times(60).plus(after);
        const worked = Number(workMinutes.div(60));
        const dailyMinutes = workMinutes.plus(dailyCommute.times(60));
        const annualMinutes = dailyMinutes.times(days);
        const monthHours = annualMinutes.div(720);
        const annualNet = new Big(monthly).times(new Big(bonus).plus(12))
            .plus(new Big(allowance).minus(fare).minus(expense).times(12));
        const net = annualNet.div(12);
        const loss = annualNet.lt(0);
        const hourly = annualNet.times(60).div(annualMinutes);
        const rate = Math.max(0, Number(hourly));

        // 历史记录按相同的基础项换算，见后端 LegacyWorkCostScore。
        const income = points(100 * rate ** 2 / (rate ** 2 + 35 ** 2));
        const time = points(60 + (220 - Number(monthHours)) / 2 + (start - 1) * 50 + flex * 10);
        const energy = points(50 + pressure * 16 + leader * 10 + culture * 8 + contactFrequency * 10 + interest * 6);
        const comfort = points(35 + Math.min(30, 90 * rest / worked) + (environment - 1) * 60 + (team - 1) * 240
            + lunch * 6 + autonomy * 8 + trip * 6 + outing * 5 + perks * 3);
        const growth = points(50 + (learning + promotion + raise + industry + resume + stability) * 50 / 6);
        const scores = [income, time, energy, comfort, growth];
        const weighted = scores.reduce((sum, value, i) => sum + value * weights[i], 0) / 100;
        const score = loss ? Math.min(45, weighted) : weighted;
        const level = levels.filter(([min]) => score >= min).length - 1;
        const annualCommute = hours(dailyCommute.times(days));
        const profile = WorkPortrait.describe({...data, worked, dailyCommute: Number(dailyCommute),
            income, energy, growth, loss, breakEven: annualNet.eq(0)}, level);
        return {
            ...profile, scores, result: score.toFixed(2), grade: loss ? "倒贴上班" : levels[level][1],
            total: hours(dailyMinutes.div(60)), hourly: hourly.toFixed(2), net: net.toFixed(2),
            annualCommute, monthHours: hours(monthHours), energy,
            insight: loss ? "工作开销超过收入，全年倒贴约 ¥" + annualNet.abs().toFixed(2) + "，综合分最高 45 分。"
                : insight(data, annualCommute, Number(days), energy, growth),
        };
    }

    function insight(data, commute, days, energy, growth) {
        if (data.after) return "下班后还要忙 " + hours(new Big(data.after).times(days).div(720)) + " 小时/月，已经计入真实时薪。";
        if (energy <= 30) return "精神电量有点低，试着给下班后的自己留一段免打扰时间。";
        if (data.fare + data.expense > 0) return "通勤和其他工作开销每年合计 ¥" +
            Number(new Big(data.fare).plus(data.expense).times(12).toFixed(2)) + "。";
        if (data.remote && data.num3) {
            return "居家办公每年帮你省下 " + hours(new Big(data.num3).times(days).times(data.remote).div(100)) + " 小时通勤。";
        }
        if (growth >= 75) return "成长潜力亮眼，记得把新技能和拿得出手的项目写进简历。";
        if (commute >= 8) return "年通勤相当于 " + hours(commute / 8) + " 个工作日（按 8 小时计）。";
        if (data.num2 >= 10) return "虽然通勤很短，但每天在岗已达 " + data.num2 + " 小时。";
        if (data.num11 <= 0.7) return "通勤时间很少，难得的休息日记得留给自己。";
        return "通勤几乎为零，早高峰与你擦肩而过。";
    }

    return {levels, axes, workdays, calculate};
})();
