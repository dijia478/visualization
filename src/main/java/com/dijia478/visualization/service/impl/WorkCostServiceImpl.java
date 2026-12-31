package com.dijia478.visualization.service.impl;

import com.alibaba.fastjson2.JSON;
import com.alibaba.fastjson2.JSONException;
import com.alibaba.fastjson2.JSONObject;
import com.dijia478.visualization.bean.WorkCostDataDTO;
import com.dijia478.visualization.bean.WorkCostRankingVO;
import com.dijia478.visualization.service.WorkCostService;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.io.Resource;
import org.springframework.stereotype.Service;

import java.io.IOException;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;

/**
 * 单实例文件榜单。新成绩按浏览器标识覆盖，历史 IP 记录保留原分数。
 *
 * @author dijia478
 * @date 2023/09/26
 */
@Service
public class WorkCostServiceImpl implements WorkCostService {

    private static final int PERCENT_SCALE = 2;
    private static final BigDecimal ONE_HUNDRED = BigDecimal.valueOf(100);
    private static final String RESULT_KEY = "result";
    private static final String REPORT_SCORE_KEY = "reportScore";
    private final Resource dataFile;

    public WorkCostServiceImpl(@Value("classpath:workCostData.json") Resource dataFile) {
        this.dataFile = dataFile;
    }

    @Override
    public synchronized WorkCostRankingVO save(String visitorId, WorkCostDataDTO data) throws IOException {
        // 同一实例内串行读改写，避免两个请求读到相同旧文件后相互覆盖。
        Path path = dataFile.getFile().toPath();
        JSONObject entries = readEntries(path);
        boolean report = data.getReportScore() != null;
        BigDecimal score = report ? data.getReportScore() : new BigDecimal(data.getResult());
        entries.put(visitorId, report ? JSONObject.of(REPORT_SCORE_KEY, score) : JSONObject.from(data));
        WorkCostRankingVO ranking = rank(entries, score, report);

        // 在原目录写完再替换，写入失败时不截断已有榜单。
        Path temporary = Files.createTempFile(path.getParent(), "workCost-", ".tmp");
        try {
            Files.write(temporary, JSON.toJSONBytes(entries));
            Files.move(temporary, path, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
        } finally {
            Files.deleteIfExists(temporary);
        }
        return ranking;
    }

    private JSONObject readEntries(Path path) throws IOException {
        JSONObject entries = JSON.parseObject(Files.readAllBytes(path));
        if (entries == null) {
            throw new IOException("工作性价比数据文件内容为空");
        }
        return entries;
    }

    /** 新版提交按百分制比较，旧版提交只比较原始分。 */
    private BigDecimal comparableScore(JSONObject entries, String key, boolean report) {
        try {
            // 两种历史格式分别是 JSON 字符串和对象，均不修改原始明细。
            JSONObject row = entries.getJSONObject(key);
            if (row == null) {
                return null;
            }
            if (!report) {
                return row.getBigDecimal(RESULT_KEY);
            }
            BigDecimal score = row.getBigDecimal(REPORT_SCORE_KEY);
            return score == null ? LegacyWorkCostScore.calculate(row) : score;
        } catch (JSONException | NumberFormatException e) {
            // 单条损坏的旧记录原样保留，不参与比较。整个文件解析失败仍终止写入。
            return null;
        }
    }

    private WorkCostRankingVO rank(JSONObject entries, BigDecimal score, boolean report) {
        int total = 0;
        int lower = 0;
        int higher = 0;
        for (String key : entries.keySet()) {
            BigDecimal other = comparableScore(entries, key, report);
            if (other == null) {
                continue;
            }
            total++;
            int comparison = other.compareTo(score);
            if (comparison < 0) {
                lower++;
            } else if (comparison > 0) {
                higher++;
            }
        }

        // 排名在写入本次成绩后计算，至少包含本人。
        BigDecimal percent = BigDecimal.valueOf(lower).multiply(ONE_HUNDRED)
            .divide(BigDecimal.valueOf(total), PERCENT_SCALE, RoundingMode.HALF_UP);
        return new WorkCostRankingVO(higher + 1, total, percent.toPlainString() + "%");
    }
}
