const WorkPortrait = (() => {
    "use strict";

    // 两张图集都是三列两行。页面和分享图使用同一套插画、标签和评语。
    const portraits = "images/portraits.webp";
    const scenes = "images/work-scenes.webp";
    const themes = {
        rain: {image: portraits, tile: 1, color: "#9bd4ff", headline: "今日份暴雨"},
        tired: {image: portraits, tile: 2, color: "#c8b0ff"},
        coffee: {image: portraits, tile: 3, color: "#ffb991"},
        chill: {image: portraits, tile: 4, color: "#6ef5d1"},
        gold: {image: portraits, tile: 5, color: "#ffda65", headline: "金色传说"},
        commute: {image: scenes, tile: 1, color: "#85d5ff"},
        morning: {image: scenes, tile: 2, color: "#ffc586"},
        holiday: {image: scenes, tile: 3, color: "#72eedf"},
        home: {image: scenes, tile: 4, color: "#d4b3ff"},
        team: {image: scenes, tile: 5, color: "#8af5bc"},
    };

    const daysOff = {
        1.3: "寒暑假", 1.2: "上四休三", 1.1: "上二休一", 1: "双休党",
        0.8: "大小周", 0.7: "单休党", 0.6: "月休两天", 0.5: "全年无休",
    };

    // 优先展示最有辨识度的两项日常特点，最后留一项给休假制度。
    function describeTraits({worked: work, dailyCommute: commute, num4: rest, num8: team, num9: qualification,
        num10: start, num11: vacation, remote, after, contactFrequency, growth, energy, bonus,
        loss, breakEven, leave, trip, flex, perks, lunch, pressure, outing, relaxed}) {
        const tags = [];
        if (loss) tags.push("自费上班");
        if (breakEven) tags.push("收支打平");
        if (contactFrequency < 0) tags.push("随时待命");
        if (after > 0) tags.push("隐形加班");
        if (work >= 10) tags.push("超长待机");
        if (remote) tags.push(remote === 100 ? "居家办公" : "混合办公");
        if (trip < 0) tags.push("常驻出差");
        if (outing < 0) tags.push("周末团建");
        if (energy <= 30) tags.push("电量告急");
        else if (pressure < 0) tags.push("高压工作");
        if (growth >= 75) tags.push("成长加速");
        if (contactFrequency > 0 && !after) tags.push("下班免扰");
        if (flex > 0) tags.push("弹性打卡");
        if (leave >= 10) tags.push("年假充足");
        if (lunch < 0) tags.push("午休被打断");
        if (perks >= 3) tags.push("福利多多");
        if (bonus >= 3) tags.push("年终惊喜");
        if (commute === 0 && remote !== 100) tags.push("零通勤");
        else if (commute > 0 && commute <= 0.5) tags.push("短途通勤");
        else if (commute >= 2) tags.push("长途通勤");

        if (work <= 7) tags.push("短工时");
        if (rest * 3 >= work) tags.push("摸鱼自由");
        else if (rest * 10 <= work) tags.push("难得喘息");
        if (team > 1) tags.push("队友给力");
        else if (team < 1) tags.push("人际考验");
        if (qualification > 1) tags.push("证书门槛");
        if (start < 1) tags.push("早班选手");
        else if (start > 1) tags.push("错峰打卡");
        else tags.push("九点开工");
        if (commute > 1) tags.push("路途不短");
        else if (relaxed && rest >= 1) tags.push("劳逸结合");
        else tags.push("日常通勤");
        const schedule = vacation === 0.5 && leave > 0 ? "只休年假" : daysOff[vacation];
        return [tags[0], tags[1], schedule];
    }

    function describe(data, level) {
        const {worked: work, dailyCommute: commute, num4: rest, num8: team, num9: qualification,
            num10: start, num11: vacation} = data;

        const relaxed = work <= 9 && !data.after && vacation >= 1 && data.energy >= 50
            && data.contactFrequency >= 0 && data.pressure >= 0 && data.culture >= 0
            && data.trip >= 0 && data.outing >= 0 && data.lunch >= 0 && rest * 10 > work;
        const wellPaid = data.income >= 80;

        function profile(mood, name, comment) {
            const {image, tile, color, headline = "打工人画像"} = themes[mood];
            const column = tile % 3;
            const row = Math.floor(tile / 3);
            const position = (column * 50) + "% " + (row * 100) + "%";
            return {mood, name, comment, headline, color, image, column, row, position, traits: describeTraits({...data, relaxed})};
        }

        // 氛围由评级决定。称号优先匹配直接填写的收支、加班和工作状态。
        const mood = level === 0 ? "rain" : level >= 4 ? "gold" : "tired";
        if (data.loss) return profile("rain", "倒贴上班慈善家", "工资还没捂热，就得自己往里补钱。");
        if (data.breakEven) return profile(mood, "为爱发电选手", "收入刚好抵了开销，这个月攒下的是经验。");
        if (data.energy <= 25 && wellPaid) return profile(mood, "拿命换钱型选手", "余额在上涨，自己的电量也该充一充。");
        if (data.contactFrequency < 0 && data.after >= 30) return profile(mood, "24小时在线客服", "人下班了，消息提示音还在打卡。");
        if (data.energy <= 25) return profile(mood, "精神电量告急", "先把自己接上充电器，世界可以等一会儿。");
        if (data.remote === 100 && work >= 10) return profile(mood, "居家加班钉子户", "省下了通勤，电脑却陪你多坐了好几轮。");
        if (level >= 4) {
            if (!relaxed && wellPaid && (work >= 10 || data.after || data.pressure < 0 || data.energy < 50)) {
                return profile("gold", "高薪耐力选手", "回报够亮眼，工作也挺费电。");
            }
            if (!wellPaid) return profile("gold", "综合优等生", "算上时间和工作体验，综合成绩很亮眼。");
            if (data.remote === 100 && relaxed) return profile("gold", "居家躺赚王", "从床到工位只要三步，工资却一步到位。");
            if (data.bonus >= 3) return profile("gold", "人间富贵花", "年终奖到账那天，手机都在放烟花。");
            if (level === 6) return profile("gold", "打工人天花板", "五项加起来，这份工作可以拿来当范本了。");
            if (level === 5) return profile("gold", "打工界的锦鲤", "这份工作还招人吗？我有个朋友想问问。");
            if (vacation >= 1.2) return profile("gold", "假期大富翁", "钱包和行李箱，难得能一起鼓起来。");
            if (commute === 0) return profile("gold", "零通勤锦鲤", "路上一分钟没花，工资条却走在前面。");
            if (commute >= 2) return profile("gold", "高薪远征军", "路上确实辛苦，好在工资条够争气。");
            return profile("gold", "天选打工人", "这工位，金子做的吧？");
        }
        if (level === 0) {
            if (commute >= 2) return profile("rain", "风雨通勤侠", "人到工位了，工资还堵在路上。");
            if (work >= 10) return profile("rain", "加班小可怜", "今天的班太长，下班后的时间都快被挤没了。");
            if (vacation <= 0.7) return profile("rain", "周末失踪人口", "周末刚打了个招呼，周一就来敲门了。");
            if (start < 1) return profile("rain", "早起小困包", "赚到了清晨的阳光，欠了一枕头的觉。");
            return profile("rain", "职场小苦瓜", "这份班上得有点苦，先抱抱自己。");
        }

        if (data.after >= 90 && rest * 10 <= work) return profile("tired", "行走的人工智能", "白天处理需求，晚上还在后台运行。");
        if (data.trip < 0 && data.outing < 0) return profile("commute", "六边形牛马", "出差团建两不误，行李箱比你更熟悉周末。");
        if (data.after >= 60) return profile("tired", "职场修仙者", "下班打完卡，今天的工作还有加时赛。");
        if (data.contactFrequency < 0) return profile("tired", "消息值班员", "手机一震，心里就开始翻待办清单。");
        if (data.trip < 0) return profile("commute", "行李箱常客", "洗漱包都懒得拆了，下一趟又在路上。");
        if (commute >= 2 && work >= 10) return profile("commute", "披星戴月侠", "车厢和工位，轮流承包你的一天。");
        if (commute >= 2) return profile("commute", "通勤特种兵", "每次去上班，路上就得先闯一关。");
        if (work >= 10 && vacation <= 0.7) return profile("tired", "职场铁人", "就算是铁打的，也该给自己放个假。");
        if (work >= 10) return profile("tired", "工位钉子户", "椅子认得你，家里的沙发快忘了你。");
        if (data.pressure < 0) return profile("tired", "高压闯关人", "今日关卡有点难，给自己留个存档点。");
        if (data.growth >= 75) return profile("team", "潜力股选手", "经验条涨得飞快，下一站该轮到工资条了。");
        if (data.remote === 100) return profile("home", "居家办公达人", "通勤靠拖鞋，开会靠耳机。");
        if (data.remote > 0) return profile("home", "双栖办公人", "一张桌子在家里，另一张留给到岗日。");
        if (data.lunch < 0) return profile("tired", "午休保卫战士", "饭还没吃完，工作已经先醒了。");
        if (data.contactFrequency > 0 && !data.after && data.culture > 0) {
            return profile("chill", "下班断联王", "打卡之后，聊天列表终于只剩自己的生活。");
        }
        if (data.flex > 0 && rest * 3 >= work) return profile("chill", "带薪摸鱼仙人", "工时自己排，下午茶也在日程里。");
        if (rest * 3 >= work) return profile("chill", "摸鱼大师", "上班讲究张弛有度，你尤其擅长后半句。");
        if (data.perks >= 3) return profile("team", "福利收藏家", "工资条以外，公司还包揽了不少日常。");
        if (data.leave >= 10 && vacation >= 1) return profile("holiday", "年假规划师", "攒够两位数的假期，日历都好看了。");
        if (vacation >= 1.2) return profile("holiday", "假期收藏家", "别人还在盼放假，你已经在挑目的地。");
        if (vacation <= 0.7) return profile("tired", "休息日守护者", "难得放个假，谁也别动我的日历。");
        if (commute === 0 && start > 1) return profile("home", "赖床自由人", "闹钟响了，翻个身还能再睡一轮。");
        if (commute === 0) return profile("home", "零通勤达人", "别人还在赶路，你已经泡好第二杯茶。");
        if (start < 1) return profile("morning", "晨光打卡王", "太阳刚上班，你已经在和闹钟谈判了。");
        if (start > 1) return profile("coffee", "错峰上班王", "你的早高峰，可能只剩咖啡店的队伍。");
        if (team > 1) return profile("team", "神仙队友团", "遇到难题一回头，身边全是外援。");
        if (team < 1) return profile("tired", "职场外交官", "活儿能做完，群里的话还得再斟酌。");
        if (work <= 7 && !data.after) return profile("chill", "下班先行者", "今天的好时光，下班后还能赶上大半。");
        if (qualification > 1) return profile("coffee", "考证达人", "工牌只有一张，背后是好几摞复习资料。");
        if (rest * 10 <= work) return profile("tired", "满负荷选手", "咖啡放凉了，才想起还没喝第一口。");
        if (data.energy < 50 || data.culture < 0) return profile("tired", "职场省电模式", "今天先把电量留一点给下班后的自己。");
        if (level === 3 && relaxed) return profile("chill", "工位享乐家", "上班有回报，下班也有自己的时间。");
        if (level >= 2) return profile("coffee", "职场平衡师", "忙里找平衡，别忘了给自己也排个日程。");
        return profile("tired", "咖啡续命师", "工资撑起生活，咖啡撑起下午。");
    }

    function celebrate(container, mood) {
        if (!container.animate || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
        const rain = mood === "rain";
        const gold = mood === "gold";
        const count = rain ? 100 : gold ? 105 : 25;
        const colors = ["#ffda5b", "#fc887b", "#73f3d3", "#ba9eff", "#fff2bf"];
        for (let i = 0; i < count; i++) {
            const particle = document.createElement("i");
            const coin = gold && i % 4 === 0;
            particle.className = rain ? "drop" : coin ? "coin" : "confetti";
            if (!rain && !coin) particle.style.backgroundColor = colors[i % colors.length];
            particle.style.left = Math.random() * 100 + "%";
            container.append(particle);
            const drift = rain ? -12 : Math.random() * 28 - 14;
            const turn = rain ? 8 : Math.random() * 720 - 360;
            const motion = particle.animate([
                {transform: "translateY(-30px) rotate(" + (rain ? 8 : 0) + "deg)"},
                {transform: "translate(" + drift + "vw,105vh) rotate(" + turn + "deg)"},
            ], {
                duration: rain ? 650 + Math.random() * 250 : 1350 + Math.random() * 1250,
                easing: rain ? "linear" : "cubic-bezier(.23,.08,.74,.61)",
                delay: Math.random() * (gold ? 1400 : 560),
                iterations: rain ? 4 : 1,
            });
            motion.onfinish = () => particle.remove();
        }
    }

    // 分享图只带称号、评语、标签和分数，不展示具体工资、时长或排名。
    async function poster(report) {
        const sheet = new Image();
        const title = new Image();
        sheet.src = report.image;
        title.src = "images/title.svg";
        await Promise.all([sheet.decode(), title.decode()]);
        const canvas = document.createElement("canvas");
        canvas.width = 1080;
        canvas.height = 1440;
        const ctx = canvas.getContext("2d");
        const accent = report.color;
        ctx.fillStyle = "#10112c";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.strokeStyle = accent;
        ctx.lineWidth = 6;
        const roundedBox = (ctx.roundRect || ctx.rect).bind(ctx);
        roundedBox(34, 34, 1012, 1372, 44);
        ctx.stroke();
        ctx.drawImage(title, 260, 108, 560, 71);
        ctx.globalCompositeOperation = "lighten";
        const size = sheet.width / 3;
        ctx.drawImage(sheet, size * report.column, size * report.row, size, size, 260, 200, 560, 560);
        ctx.globalCompositeOperation = "source-over";
        ctx.textAlign = "center";
        function line(text, y, fontSize, color, weight = 700) {
            ctx.font = weight + " " + fontSize + "px -apple-system, BlinkMacSystemFont, 'PingFang SC', sans-serif";
            ctx.fillStyle = color;
            ctx.fillText(text, 540, y, 924);
        }
        line(report.name, 837, 88, accent);
        line(report.comment, 911, 39, "#ebebff", 500);
        report.traits.forEach((tag, i) => {
            const x = 260 + i * 280;
            ctx.beginPath();
            roundedBox(x - 124, 956, 248, 80, 22);
            ctx.fillStyle = accent + "20";
            ctx.fill();
            ctx.fillStyle = accent;
            ctx.font = "600 36px -apple-system, 'PingFang SC', sans-serif";
            ctx.fillText("#" + tag, x, 1009, 220);
        });
        ctx.beginPath();
        ctx.moveTo(150, 1083);
        ctx.lineTo(930, 1083);
        ctx.strokeStyle = "#373959";
        ctx.lineWidth = 3;
        ctx.stroke();
        line("工作性价比  " + report.result + " 分  ·  " + report.grade, 1204, 62, "#fff9ec");
        line("万户楼台  /  打工人性价比计算器", 1332, 34, "#bebed9", 500);

        return canvas.toDataURL("image/png");
    }

    return {describe, celebrate, poster};
})();
